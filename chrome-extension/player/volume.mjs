import { activeBar, mediaFor, isVolumeSlider } from './dom.mjs';
import { isMini } from './miniplayer.mjs';
import { ticks, deadlineGuard } from './timing.mjs';
import { mediaMuteState, muteSnapshot, consistentMuteSnapshot, volumeRoutes } from './volume-routes.mjs';

// Runs in the page's MAIN world: Polymer slider properties belong to the site,
// and are not visible through the content script's isolated DOM wrappers.
export async function controlPlayerVolume(player, request) {
  const { type, amount, dispatchBy, originTime, moreVolume } = request;
  const beforeDeadline = deadlineGuard(request.pageClock);
  const inTime = (until = Infinity) => ticks() < until && beforeDeadline(dispatchBy || Infinity) &&
    (!player.guarded || player.matches(player.read()));
  if ((originTime && originTime !== globalThis.performance?.timeOrigin) || !inTime()) return { ok: false };
  const bar = activeBar();
  if (!bar) return { ok: false, retry: type === 'mute' };
  const mini = isMini(bar);
  const routes = volumeRoutes(bar);
  const { controller, control, level } = routes;
  const slot = Symbol.for('music-deck-bridge.volume');
  const owner = routes.before?.media || bar;
  const saved = owner[slot];
  const trace = request.trace ? {
    before: control?.displayed, beforeMuted: mediaFor(bar)?.muted, writes: 0, action: 'blocked',
  } : null;
  const result = trace ? { trace } : {};
  result.ok = await (type === 'mute' ? toggleMute() : adjustVolume());
  if (trace && activeBar() === bar) {
    trace.after = volumeControl()?.displayed;
    trace.afterMuted = mediaFor(bar)?.muted;
  }
  return result;

  async function toggleMute() {
    const { before, route, status } = routes;
    if (!before || saved?.restoring || !inTime()) return false;
    if (request.initialMuted !== undefined && request.initialMuted !== before.muted) {
      result.reason = 'command-superseded';
      return false;
    }
    const { button } = route;
    const muting = !before.muted;
    // The media element identifies an unmute attempt even when the API
    // disagrees. Only an enabled, consistent target may receive input.
    let entry = !muting && saved && sameMute(saved, before) ? saved : null;
    if (!entry) saved?.cancel();
    if (!muting) {
      entry ??= watch(before, null);
      entry.restoring = true;
    } else if (status === 'enabled' && before.complete && control?.displayed > 0 && control.displayed <= 100 &&
        (!mini || confirmed(control, control.displayed))) {
      entry = watch(before, control.displayed);
    }
    const restore = !muting && canRestore(entry, before);
    // Keep the site percentage and the mute flag separate. On a known
    // controller this also works when a redraw has removed the range.
    const direct = controller && routes.volumeStatus === 'enabled' && control &&
      (restore ? entry.controller === controller && (level == null || level === entry.value) :
        level > 0 && confirmed(control, muting ? level : 0));
    const target = restore ? entry.value : level;

    // Keep the content script's volume queue ordered through a delayed
    // transition. Never repeat a click or write after a newer user input.
    // A replacement slider and the site's second rounding can arrive in
    // separate renders. Use the remaining dispatch budget for both. The
    // local cap also bounds startup commands with a longer sender lifetime.
    const until = ticks() + (muting ? 350 : 1000);
    const waitForSlider = restore && !direct && !mini && sliderConfirmation(entry.value, button, until);
    function samePlayer(state) {
      return state?.media === before.media && state.api === before.api &&
        activeBar() === bar;
    }
    let keep = false;
    let renderedSince;
    try {
      if (status !== 'enabled') {
        result.diagnostic = { button: status, buttonCount: route.count, disabledBy: route.disabledBy };
        // Retrying a rejected unmute could toggle a later manual unmute
        // back on. Only an initial mute waiting for its control may retry.
        if (muting && route.status !== 'enabled' && !(status === 'hidden' && before.media.readyState > 0)) result.retry = true;
        else result.reason = 'player-not-ready';
        return false;
      }
      if (!inTime(until)) return false;
      if (trace) {
        trace.action = muting ? 'mute' : 'unmute';
        if (restore) trace.target = entry.value;
      }
      if (direct) {
        if (trace) trace.writes++;
        controller.updateVolume(target, muting);
      } else if (routes.compact) return false;
      else if (button) button.click();
      else if (muting) before.api.mute();
      else before.api.unMute();
      while ((!entry || owner[slot] === entry) && inTime(until)) {
        if (entry?.sawUnmute && before.media.muted) break;
        const after = before.media.muted === muting && consistentMuteSnapshot(bar);
        if (after) {
          if (!samePlayer(after)) return false;
          if (muting) {
            keep = canRestore(entry, after);
            break;
          }
          entry.sawUnmute = true;
          if (waitForSlider && canRestore(entry, after)) {
            if (!waitForSlider()) break;
          } else if (rendered(after, restore)) {
            // Without a correction to monitor, still allow a site rollback
            // to surface before releasing the next relative input.
            renderedSince ??= ticks();
            if (ticks() - renderedSince >= 100) break;
          } else renderedSince = undefined;
        } else renderedSince = undefined;
        await wait();
      }
      const final = consistentMuteSnapshot(bar);
      if (!samePlayer(final) || final.muted !== muting) return false;
      if (muting) return !direct || sameMute(before, final);
      if (restore && owner[slot] === entry) {
        if (canRestore(entry, final)) return confirmed(volumeControl(), entry.value);
        if (mini || direct) return false;
      }
      return rendered(final, restore);
    } finally {
      // Both ignored and rolled-back clicks leave the player muted. Only an
      // uninterrupted mute may retain its exact level for an explicit retry.
      if (!muting && owner[slot] === entry && before.media.muted && samePlayer(mediaMuteState(bar))) {
        entry.restoring = false;
        entry.unmuteFailed = true;
        if (entry.sawUnmute || !sameMute(entry, muteSnapshot(bar))) entry.value = null;
        keep = true;
      }
      if (entry && !keep) entry.cancel();
    }
  }

  function volumeControl() {
    const current = volumeRoutes(bar);
    if (controller && (controller !== current.controller || current.volumeStatus !== 'enabled')) return null;
    if (routes.compact && !current.compact) return null;
    return current.control;
  }
  function confirmed(active, value) {
    return active?.current === value && active.displayed === value;
  }
  function rendered(state, restoring = false) {
    const active = volumeControl();
    // A compact player can have a mute control but no slider at all.
    if (!active) return !control && !restoring;
    return confirmed(active, active.current) && active.current >= 0 && active.current <= 100 &&
      (active.current > 0 || (state.volume === 0 && !(state.gain > 0)));
  }

  function writeVolume({ slider }, next) {
    if (trace) trace.writes++;
    if (controller) {
      controller.updateVolume(next);
      return;
    }
    // A slider's 5-point step would round away the dial's 1–4 point steps.
    slider.step = 1;
    slider.value = next;
    // Only input updates the native range's accessible value and gradient.
    const event = new Event(mini ? 'input' : 'change', { bubbles: true });
    if (saved) saved.ownInput = event;
    try { slider.dispatchEvent(event); }
    finally { if (saved) delete saved.ownInput; }
  }

  async function adjustVolume() {
    if (!['volume_delta', 'volume_set'].includes(type) || !Number.isFinite(amount)) return false;
    if (routes.volumeStatus !== 'enabled') {
      result.diagnostic = { button: routes.volumeStatus };
      if (routes.volumeStatus === 'missing') result.retry = true;
      else result.reason = 'player-not-ready';
      return false;
    }
    // An ignored change can leave our property assignment in place. Use the
    // percentage published to the Deck as the base for the next dial step.
    const base = control.displayed;
    if (!Number.isFinite(base) || base < 0 || base > 100) return false;
    const next = Math.max(0, Math.min(100, type === 'volume_set' ? amount : base + amount));
    const initial = mediaMuteState(bar);
    if (type === 'volume_delta') {
      if (saved?.restoring) return false;
      if (saved?.unmuteFailed && initial.muted) {
        const current = consistentMuteSnapshot(bar);
        if (saved.media === initial.media && saved.source === initial.media.currentSrc &&
            !(saved.track && current?.track && saved.track !== current.track)) return false;
        saved.cancel();
      }
      // A late zero after unmute is not a usable base. A deliberate mute
      // or a genuine zero level can still be raised from zero.
      if (base === 0) {
        const state = consistentMuteSnapshot(bar);
        if (!state || (!state.muted && !rendered(state))) return false;
      }
    } else if (saved?.restoring) saved.cancel();
    const expectUnmuted = next > 0 && (!!controller || (!initial.muted && !initial.apiMuted));
    if (!inTime()) return false;
    if (trace) {
      trace.action = 'adjust';
      trace.target = next;
    }
    // A muted zero can hide a nonzero gain. Rewriting that zero would
    // discard the remembered percentage without changing the display.
    if (next === 0 && confirmed(control, 0) && initial.muted && initial.apiMuted !== false) return true;
    let accepted = false;
    try {
      writeVolume(control, next);
      accepted = await confirmAdjustment(initial, next, expectUnmuted);
      return accepted;
    } finally {
      // Keep the original percentage only for an ignored write during
      // the same mute. Never re-arm a snapshot cancelled by user input.
      if (saved && owner[slot] === saved) {
        const current = consistentMuteSnapshot(bar);
        if (accepted || activeBar() !== bar || !current?.muted || !sameMute(saved, current) ||
            volumeControl()?.displayed !== base) saved.cancel();
      }
    }
  }
  function wait(ms = 16, allowNext = false) {
    const id = request.volumeWaitId;
    if (!id) return new Promise(resolve => setTimeout(resolve, ms));
    return new Promise(resolve => {
      const start = ticks();
      const checkEvent = 'mdb-volume-check-' + id;
      const nextEvent = 'mdb-volume-' + id;
      let timer;
      function finish() {
        clearTimeout(timer);
        window.removeEventListener(checkEvent, check);
        if (allowNext) window.removeEventListener(nextEvent, next);
        resolve();
      }
      function check() {
        if (ticks() - start >= ms) finish();
      }
      function next() {
        // Only a queued adjustment can shorten the rollback wait. The
        // worker's timer alone cannot shorten either settling interval.
        ms = 16;
        clearTimeout(timer);
        const remaining = ms - (ticks() - start);
        if (remaining <= 0) finish();
        else timer = setTimeout(finish, remaining);
      }
      window.addEventListener(checkEvent, check);
      if (allowNext) window.addEventListener(nextEvent, next);
      timer = setTimeout(finish, ms);
    });
  }

  async function confirmAdjustment(initial, next, expectUnmuted) {
    // Check each step before advancing a queued dial burst. Wait for
    // delayed rollback on the last step only. Never retry a write.
    const until = ticks() + 120;
    await wait(moreVolume ? 16 : 100, !moreVolume);
    do {
      if (activeBar() !== bar) return false;
      const after = mediaMuteState(bar);
      if (after.media !== initial.media || after.api !== initial.api) return false;
      if (confirmed(volumeControl(), next) && !(expectUnmuted && (after.muted || after.apiMuted))) return true;
      if (!inTime(until)) break;
      await wait();
    } while (inTime(until));
    return false;
  }

  function canRestore(entry, state) {
    return entry?.value > 0 && state?.complete && sameMute(entry, state);
  }
  function sameMute(a, b) {
    return a.media === b?.media && a.api === b.api && a.track === b.track &&
      a.source === b.source && a.gain === b.gain && a.volume === b.volume;
  }

  function watch(before, value) {
    const observer = new AbortController();
    const entry = owner[slot] = { ...before, value, controller, cancel() {
      observer.abort();
      if (owner[slot] === entry) delete owner[slot];
    } };
    const options = { signal: observer.signal };
    // The compact menu can replace the slider while muted.
    const cancelOnInput = event => {
      if (event !== entry.ownInput && event.composedPath().some(isVolumeSlider)) {
        entry.cancel();
      }
    };
    for (const name of ['input', 'pointerdown', 'keydown']) {
      (bar.ownerDocument || bar).addEventListener(name, cancelOnInput, { ...options, capture: true });
    }
    before.media.addEventListener('emptied', entry.cancel, options);
    before.media.addEventListener('volumechange', () => {
      const { muted, volume } = before.media;
      if (!entry.restoring) {
        if (!muted || volume !== before.volume) entry.cancel();
        return;
      }
      // Revoke permission to write the old level without dropping the
      // in-flight guard before we know whether the site stayed unmuted.
      if (volume !== before.volume || (entry.sawUnmute && muted)) entry.value = null;
      if (!muted) entry.sawUnmute = true;
    }, options);
    return entry;
  }

  function sliderConfirmation(value, button, until) {
    let stableSince = null;
    let rounded;
    let writes = 0;
    return function waitForSlider() {
      const active = volumeControl();
      if (active?.current === value) {
        if (!confirmed(active, value)) {
          stableSince = null;
          return true;
        }
        stableSince ??= ticks();
        // A second render can follow several hundred ms after the first
        // apparent success. Hold the volume queue while another correction
        // is possible. Never schedule a write after returning to the caller.
        const settleMs = writes < 2 ? 500 : 140;
        return ticks() - stableSince < settleMs;
      }
      stableSince = null;
      // A visible button normally renders a positive value after unmute.
      // The closed compact menu's API can leave the desktop mute's zero
      // indefinitely, even after the original gain is confirmed above.
      if (!active || active.current < 0 || (button && active.current === 0)) return true;
      // Music can render the rounded value again after handling change.
      // Allow one repeat of that value, never chase unrelated changes.
      rounded ??= active.current;
      if (active.current !== rounded || writes >= 2 || !inTime(until)) return false;
      writeVolume(active, value);
      writes++;
      return true;
    };
  }
}
