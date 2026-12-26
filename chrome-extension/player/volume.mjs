import { activeBar, mediaFor, apiFor, muteControl, volumeControlTarget, displayedVolume, isVolumeSlider } from './dom.mjs';
import { isMini } from './miniplayer.mjs';
import { ticks, deadlineGuard } from './timing.mjs';

// The native range may pass a percentage straight to setVolume, bypassing
// Music's volume curve. The site's keyboard handler uses the player controller
// even when no classic bar exists. Its compiler prefix varies by client build.
function miniVolumeController(bar) {
  const host = apiFor(bar)?.closest?.('ytmusic-player');
  const owner = host?.polymerController || host;
  if (!owner?.playerApi) return;
  const matches = Object.keys(owner)
    .filter(key => /^(?:JSC\$\d+_)?playerController$/.test(key))
    .map(key => owner[key])
    .filter(item => item?.playerApi === owner.playerApi && typeof item.updateVolume === 'function');
  if (matches.length === 1) return matches[0];
}

function supportsMute(api) {
  return typeof api?.mute === 'function' && typeof api?.unMute === 'function';
}
function muteState(bar) {
  const media = mediaFor(bar);
  const api = apiFor(bar);
  let apiMuted;
  try { apiMuted = api?.isMuted?.(); } catch { /* optional */ }
  return { media, api, muted: media?.muted, apiMuted };
}

// The slider and player use different scales. Capture the exact UI value,
// never infer a percentage from the media gain or the player's integer.
function readMute(bar) {
  const state = muteState(bar);
  if (typeof state.muted !== 'boolean') return null;
  const { media, api } = state;
  state.source = media.currentSrc;
  state.volume = media.volume;
  // A visible button can still be verified from the media element alone.
  // Only a complete player observation permits writing a saved percentage.
  state.conflict = typeof state.apiMuted === 'boolean' && state.apiMuted !== state.muted;
  try {
    state.track = api?.getVideoData?.()?.video_id;
    state.gain = api?.getVolume?.();
  } catch { /* optional */ }
  state.complete = state.apiMuted === state.muted && Boolean(state.track) &&
    Number.isFinite(state.gain) && Number.isFinite(state.volume);
  return state;
}
function muteObservation(bar) {
  const state = readMute(bar);
  return state?.conflict ? null : state;
}
// Snapshot and input resolve the same route. Never bypass a disabled
// button via the API just because the compact layout hides it.
export function muteTarget(bar) {
  const route = muteControl(bar);
  const before = readMute(bar);
  let status = route.status;
  if (status === 'enabled') {
    if (!before || before.conflict) status = 'missing';
    else if (route.compact && (!before.complete || !before.media.readyState || !supportsMute(before.api))) {
      status = 'hidden';
    }
  }
  return { route, before, status };
}

// Runs in the page's MAIN world: Polymer slider properties belong to the site,
// and are not visible through the content script's isolated DOM wrappers.
export async function controlPlayerVolume(player, request) {
  const { type, amount, dispatchBy, originTime, moreVolume } = request;
  const beforeDeadline = deadlineGuard();
  const inTime = (until = Infinity) => ticks() < until && beforeDeadline(dispatchBy || Infinity) &&
    (!player.guarded || player.matches(player.read()));
  if ((originTime && originTime !== globalThis.performance?.timeOrigin) || !inTime()) return { ok: false };
  const bar = activeBar();
  if (!bar) return { ok: false, retry: type === 'mute' };
  const mini = isMini(bar);
  const controller = mini && miniVolumeController(bar);
  const slot = Symbol.for('music-deck-bridge.volume');
  const control = volumeControl();
  const saved = bar[slot];
  const wait = (ms = 16) => new Promise(resolve => setTimeout(resolve, ms));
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
    const { before, route, status } = muteTarget(bar);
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
    // A mini unmute click can round the level AND change gain. Restore in
    // one site operation instead of clicking first and correcting later.
    const direct = restore && controller && entry.controller === controller && !!control;

    // Keep the content script's volume queue ordered through a delayed
    // transition. Never repeat a click or write after a newer user input.
    // A replacement slider and the site's second rounding can arrive in
    // separate renders. Use the remaining dispatch budget for both. The
    // local cap also bounds startup commands with a longer sender lifetime.
    const until = ticks() + (muting ? 350 : 1000);
    const waitForSlider = restore && !mini && sliderConfirmation(entry.value, button, until);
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
      if (direct) writeVolume(control, entry.value);
      else if (button) button.click();
      else if (muting) before.api.mute();
      else before.api.unMute();
      while ((!entry || bar[slot] === entry) && inTime(until)) {
        if (entry?.sawUnmute && before.media.muted) break;
        const after = before.media.muted === muting && muteObservation(bar);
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
      const final = muteObservation(bar);
      if (!samePlayer(final) || final.muted !== muting) return false;
      if (muting) return true;
      if (restore && bar[slot] === entry) {
        if (canRestore(entry, final)) return confirmed(volumeControl(), entry.value);
        if (mini) return false;
      }
      return rendered(final, restore);
    } finally {
      // Both ignored and rolled-back clicks leave the player muted. Only an
      // uninterrupted mute may retain its exact level for an explicit retry.
      if (!muting && bar[slot] === entry && before.media.muted && samePlayer(muteState(bar))) {
        entry.restoring = false;
        entry.unmuteFailed = true;
        if (entry.sawUnmute || !sameMute(entry, readMute(bar))) entry.value = null;
        keep = true;
      }
      if (entry && !keep) entry.cancel();
    }
  }

  function volumeControl() {
    const { button: slider } = volumeControlTarget(bar);
    const current = Number(slider?.value);
    if (!slider || !Number.isFinite(current)) return null;
    return { slider, current, displayed: displayedVolume(slider) };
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
    if (!['volume_delta', 'volume_set'].includes(type) || !Number.isFinite(amount) || !control) return false;
    // An ignored change can leave our property assignment in place. Use the
    // percentage published to the Deck as the base for the next dial step.
    const base = control.displayed;
    if (!Number.isFinite(base) || base < 0 || base > 100) return false;
    const next = Math.max(0, Math.min(100, type === 'volume_set' ? amount : base + amount));
    const initial = muteState(bar);
    if (type === 'volume_delta') {
      if (saved?.restoring) return false;
      if (saved?.unmuteFailed && initial.muted) {
        const current = muteObservation(bar);
        if (saved.media === initial.media && saved.source === initial.media.currentSrc &&
            !(saved.track && current?.track && saved.track !== current.track)) return false;
        saved.cancel();
      }
      // A late zero after unmute is not a usable base. A deliberate mute
      // or a genuine zero level can still be raised from zero.
      if (base === 0) {
        const state = muteObservation(bar);
        if (!state || (!state.muted && !rendered(state))) return false;
      }
    } else if (saved?.restoring) saved.cancel();
    const expectUnmuted = next > 0 && !initial.muted && !initial.apiMuted;
    if (!inTime()) return false;
    if (trace) {
      trace.action = 'adjust';
      trace.target = next;
    }
    // A muted zero can hide a nonzero gain. Rewriting that zero would
    // discard the remembered percentage without changing the display.
    if (next === 0 && confirmed(control, 0) && initial.muted && initial.apiMuted !== false) return true;
    // If the two scales visibly disagree, a raw range write could make
    // even a volume-down command louder. Wait for the site handler.
    if (mini && !controller) {
      const state = readMute(bar);
      if (state?.conflict || (Number.isFinite(state?.gain) && !state.muted && state.gain !== base)) return false;
    }
    let accepted = false;
    try {
      writeVolume(control, next);
      accepted = await confirmAdjustment(initial, next, expectUnmuted);
      return accepted;
    } finally {
      // Keep the original percentage only for an ignored write during
      // the same mute. Never re-arm a snapshot cancelled by user input.
      if (saved && bar[slot] === saved) {
        const current = muteObservation(bar);
        if (accepted || activeBar() !== bar || !current?.muted || !sameMute(saved, current) ||
            volumeControl()?.displayed !== base) saved.cancel();
      }
    }
  }
  async function confirmAdjustment(initial, next, expectUnmuted) {
    // Check each step before advancing a queued dial burst. Wait for
    // delayed rollback on the last step only. Never retry a write.
    const until = ticks() + 120;
    await wait(moreVolume ? 16 : 100);
    do {
      if (activeBar() !== bar) return false;
      const after = muteState(bar);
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
    const entry = bar[slot] = { ...before, value, controller, cancel() {
      observer.abort();
      if (bar[slot] === entry) delete bar[slot];
    } };
    const options = { signal: observer.signal };
    // The compact menu can replace the slider while muted.
    const cancelOnInput = event => {
      if (event !== entry.ownInput && event.composedPath().some(isVolumeSlider)) {
        entry.cancel();
      }
    };
    for (const name of ['input', 'pointerdown', 'keydown']) {
      bar.addEventListener(name, cancelOnInput, { ...options, capture: true });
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
