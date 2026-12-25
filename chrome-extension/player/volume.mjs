import { activeBar, mediaFor, apiFor, muteControl, volumeControlTarget } from './dom.mjs';
import { ticks, deadlineGuard } from './timing.mjs';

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
function muteObservation(bar) {
  const state = muteState(bar);
  if (typeof state.muted !== 'boolean') return null;
  const { media, api } = state;
  state.source = media.currentSrc;
  state.volume = media.volume;
  // A visible button can still be verified from the media element alone.
  // Only a complete player observation permits writing a saved percentage.
  if (typeof state.apiMuted === 'boolean' && state.apiMuted !== state.muted) return null;
  try {
    state.track = api?.getVideoData?.()?.video_id;
    state.gain = api?.getVolume?.();
  } catch { /* optional */ }
  state.complete = state.apiMuted === state.muted && Boolean(state.track) &&
    Number.isFinite(state.gain) && Number.isFinite(state.volume);
  return state;
}
// Snapshot and input resolve the same route. Never bypass a disabled
// button via the API just because the compact layout hides it.
export function muteTarget(bar) {
  const route = muteControl(bar);
  if (route.status !== 'enabled') return route;
  const before = muteObservation(bar);
  if (!before) return { status: 'missing' };
  if (route.compact && (!before.complete || !before.media.readyState || !supportsMute(before.api))) {
    return { status: 'hidden' };
  }
  return { ...route, before };
}

// Runs in the page's MAIN world: Polymer slider properties belong to the site,
// and are not visible through the content script's isolated DOM wrappers.
export async function controlPlayerVolume(player, { type, amount, dispatchBy, originTime, moreVolume }) {
  const beforeDeadline = deadlineGuard();
  const inTime = (until = Infinity) => ticks() < until && beforeDeadline(dispatchBy || Infinity) &&
    (!player.guarded || player.matches(player.read()));
  if ((originTime && originTime !== globalThis.performance?.timeOrigin) || !inTime()) return false;
  const bar = activeBar();
  if (!bar) return false;
  const slot = Symbol.for('music-deck-bridge.volume');
  const control = volumeControl();
  const saved = bar[slot];
  const wait = (ms = 16) => new Promise(resolve => setTimeout(resolve, ms));
  if (type !== 'mute') return adjustVolume();

  const target = muteTarget(bar);
  if (target.status !== 'enabled' || !inTime()) return false;
  const { before, button } = target;
  const muting = !before.muted;
  const restore = saved && !saved.restoring && matches(saved, before) && !muting;
  if (restore) saved.restoring = true;
  else saved?.cancel();
  const canRemember = muting && before.complete && control?.displayed > 0 && control.displayed <= 100;
  const entry = canRemember ? remember(before) : restore && saved;

  // Keep the content script's volume queue ordered through a delayed
  // transition. Never repeat a click or write after a newer user input.
  // A replacement slider and the site's second rounding can arrive in
  // separate renders. Use the remaining dispatch budget for both. The
  // local cap also bounds startup commands with a longer sender lifetime.
  const until = ticks() + (restore ? 1000 : 350);
  const waitForSlider = restore && sliderConfirmation(entry.value, button, until);
  function samePlayer(state) {
    return state?.media === before.media && state.api === before.api &&
      activeBar() === bar;
  }
  let keep = false;
  try {
    if (!inTime(until)) return false;
    if (button) button.click();
    else if (muting) before.api.mute();
    else before.api.unMute();
    while ((!entry || bar[slot] === entry) && inTime(until)) {
      const after = before.media.muted === muting && muteObservation(bar);
      if (after) {
        if (!samePlayer(after)) return false;
        if (!entry || !matches(entry, after)) break;
        if (muting) {
          keep = true;
          break;
        }
        entry.sawUnmute = true;
        if (!waitForSlider()) break;
      }
      await wait();
    }
    const final = muteObservation(bar);
    if (restore && bar[slot] === entry && matches(entry, final) &&
        !confirmed(volumeControl(), entry.value)) return false;
    return samePlayer(final) && final.muted === muting;
  } finally {
    // An ignored click leaves the original mute in effect. Only an explicit
    // subsequent command may retry it, while the same mute is still intact.
    if (restore && bar[slot] === entry && !entry.sawUnmute && before.media.muted) {
      const current = muteObservation(bar);
      if (samePlayer(current) && matches(entry, current)) {
        entry.restoring = false;
        keep = true;
      }
    }
    if (entry && !keep) entry.cancel();
  }

  function volumeControl() {
    const { button: slider } = volumeControlTarget(bar);
    const current = Number(slider?.value);
    if (!slider || !Number.isFinite(current)) return null;
    const aria = slider.getAttribute('aria-valuenow');
    const displayed = aria == null || aria === '' ? null : Number(aria);
    return { slider, current, displayed };
  }
  function confirmed(active, value) {
    return active?.current === value && active.displayed === value;
  }

  function writeVolume({ slider }, next) {
    // A slider's 5-point step would round away the dial's 1–4 point steps.
    slider.step = 1;
    slider.value = next;
    // Use the same handler as a mouse/keyboard change. The site owns its volume
    // curve, saved volume, mute state and both desktop/compact slider displays.
    slider.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function adjustVolume() {
    if (!['volume_delta', 'volume_set'].includes(type) || !Number.isFinite(amount) || !control) return false;
    if (saved?.restoring) saved.cancel();
    // An ignored change can leave our property assignment in place. Use the
    // percentage published to the Deck as the base for the next dial step.
    const base = control.displayed;
    if (!Number.isFinite(base) || base < 0 || base > 100) return false;
    const next = Math.max(0, Math.min(100, type === 'volume_set' ? amount : base + amount));
    const initial = muteState(bar);
    const expectUnmuted = next > 0 && !initial.muted && !initial.apiMuted;
    if (!inTime()) return false;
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
      if (saved && bar[slot] === saved) {
        const current = muteObservation(bar);
        if (accepted || activeBar() !== bar || !current?.muted || !matches(saved, current) ||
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

  function matches(a, b) {
    return b?.complete && a.media === b.media && a.api === b.api && a.track === b.track &&
      a.source === b.source && a.gain === b.gain && a.volume === b.volume;
  }

  function remember(before) {
    const controller = new AbortController();
    const entry = bar[slot] = { ...before, value: control.displayed, cancel() {
      controller.abort();
      if (bar[slot] === entry) delete bar[slot];
    } };
    const options = { signal: controller.signal };
    // The compact menu can replace the slider while muted.
    const cancelOnInput = event => {
      if (event.composedPath().some(item => item.id === 'volume-slider' || item.id === 'expand-volume-slider')) {
        entry.cancel();
      }
    };
    for (const name of ['input', 'pointerdown', 'keydown']) {
      bar.addEventListener(name, cancelOnInput, { ...options, capture: true });
    }
    before.media.addEventListener('emptied', entry.cancel, options);
    before.media.addEventListener('volumechange', () => {
      if (before.media.volume !== before.volume || (!before.media.muted && !entry.restoring)) entry.cancel();
      else if (!before.media.muted) entry.sawUnmute = true;
      else if (entry.sawUnmute) entry.cancel();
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
