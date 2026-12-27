import { resolveBar, hidden, disabled, collapsed, ownsMenu, queueRoute, songLabels, apiFor, mediaFor } from './dom.mjs';
import { siteQueue, queueMode } from './site.mjs';
import { observe, sameOwner, samePlayer } from './state.mjs';
import { ticks, deadlineGuard, wait } from './timing.mjs';
import { compactMode } from './compact.mjs';

export function readQueueControl(command, details = {}, scope = resolveBar()) {
  const route = observe(() => queueRoute(command, details, scope));
  if (route === undefined) details.button = 'missing';
  // Opening an expansion menu requires a paint that hidden tabs may never
  // get. Prefer a verified queue shortcut before touching that menu.
  if (route === null || route?.opener) {
    return observe(() => compactMode(command, scope.bar, details, route)) ?? route;
  }
  return route;
}

function confirmedMode(type, before) {
  const { bar, site } = before;
  if (site) {
    // A button may still display the previous value after a successful
    // write. Only trust the queue which also supplied the starting state.
    const current = siteQueue(apiFor(bar), mediaFor(bar));
    if (current?.controller === site.controller && current.queue === site.queue) {
      return queueMode(type, current.modes);
    }
  } else {
    const after = readQueueControl(type);
    if (after?.owner === before.owner) return after.mode;
  }
}
function queueItems(route, previous) {
  try {
    // A miniplayer exposes the queue through its verified controller,
    // while a classic bar can own it directly.
    const queue = route.site?.queue ?? route.owner.queue;
    if (previous && queue !== previous.queue) return null;
    const items = queue?.getItems?.();
    if (!Array.isArray(items) || items.length < 2 || items.length > 2048) return null;
    // getItems may allocate new wrappers on every read. Unidentified
    // items must retain their object identity to count as a reordering.
    const order = items.map(item => item?.playlistPanelVideoRenderer?.videoId ??
      item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer?.videoId ??
      item?.videoId ?? item);
    return { queue, order };
  } catch { return null; }
}
function reordered(before, after) {
  if (!after || before.length !== after.length || before.every((item, i) => item === after[i])) return false;
  const counts = new Map();
  for (const item of before) counts.set(item, (counts.get(item) || 0) + 1);
  for (const item of after) {
    if (!counts.get(item)) return false;
    counts.set(item, counts.get(item) - 1);
  }
  return true;
}
// Without a playlist ID or an API song ID, keep a conservative
// fallback while the compact menu opens.
function pendingTrack(bar) {
  const id = new URLSearchParams(globalThis.location?.search).get('v');
  return { id: /^[\w-]{11}$/.test(id || '') ? id : '',
    ...songLabels(bar) };
}
function samePendingTrack(target, current) {
  const before = target.pendingTrack;
  const after = pendingTrack(current.bar);
  if (before.id !== after.id || before.title !== after.title || before.artist !== after.artist ||
      target.media !== current.media) return false;
  if (current.videoId && before.id) return current.videoId === before.id;
  return target.key === current.key;
}
// A visible player can finish layout on the next frame. A minimized
// player may never paint, so keep a timer and cancel whichever loses.
function waitForMenuFrame() {
  if (typeof requestAnimationFrame !== 'function') return wait();
  return new Promise(resolve => {
    const frame = requestAnimationFrame(() => { clearTimeout(timer); resolve(); });
    const timer = setTimeout(() => { cancelAnimationFrame(frame); resolve(); }, 80);
  });
}
function watchMenuClose(menu, interrupt) {
  const observer = new MutationObserver(records => {
    // Reconstruct each transition backwards. Open, close and reopen
    // can all occur in one render before the next readiness check.
    let hidden = menu.hidden, aria = menu.getAttribute('aria-hidden') === 'true';
    for (const change of records.reverse()) {
      const closed = hidden || aria;
      if (change.attributeName === 'hidden') hidden = change.oldValue !== null;
      else aria = change.oldValue === 'true';
      if (closed && !hidden && !aria) return interrupt();
    }
  });
  observer.observe(menu, { attributes: true, attributeOldValue: true, attributeFilter: ['hidden', 'aria-hidden'] });
  return observer;
}
function currentPlaylist() {
  return globalThis.location ? new URLSearchParams(location.search).get('list') || '' : '';
}
export function scheduleQueueChange(player, control, { type, playlistId, expiresAt, dispatchBy, queueStartup, pageClock }) {
  // Both commands share one menu. Bind the target now but read the mode
  // only once any earlier transaction has finished cleaning up.
  const beforeDeadline = deadlineGuard(pageClock);
  const target = player.read();
  target.playlistId = playlistId ?? currentPlaylist();
  if (!target.playlistId && !target.videoId) target.pendingTrack = pendingTrack(target.bar);
  // Latch departures even while waiting behind another menu operation.
  // MAIN may also run without an isolated selection on older receivers.
  const observePlaylist = () => {
    if (currentPlaylist() !== target.playlistId) target.changed = true;
  };
  const events = player.guarded ? [] : [
    [globalThis.navigation, 'currententrychange'], [globalThis, 'popstate'], [document, 'yt-navigate-finish'],
  ];
  for (const [source, name] of events) source?.addEventListener?.(name, observePlaylist);
  const next = (control.menuDispatch || Promise.resolve())
    .then(changeQueueControl)
    .finally(() => {
      for (const [source, name] of events) source?.removeEventListener?.(name, observePlaylist);
    });
  control.menuDispatch = next.catch(() => {});
  return next;

  async function changeQueueControl() {
    const expires = Number(expiresAt) || Infinity;
    const dispatchLimit = Math.min(expires, dispatchBy || Infinity);
    const diagnostic = {};
    const changed = { ok: false, reason: 'player-changed' };
    const samePlaylist = () => !target.changed && target.playlistId === currentPlaylist();
    if (!samePlaylist()) return changed;
    const before = readQueueControl(type, diagnostic);
    const unavailable = { ok: false, reason: `${type}-unavailable`, diagnostic };
    const timeout = { ok: false, reason: 'command-timeout' };
    if (!beforeDeadline(dispatchLimit)) return timeout;
    if (!before) {
      if (queueStartup && (diagnostic.button === 'missing' || !target.ready)) unavailable.retry = true;
      return unavailable;
    }
    const { bar, button, opener, menu, owner, mode } = before;
    const matches = (confirmedInput = false) => {
      const current = player.read();
      if (!player.matches(current) || !samePlaylist() || current.bar !== bar || !current.playable) return false;
      // The playlist owns its modes across automatic song changes. A saved
      // input still has the independent song check in player.matches.
      if (target.playlistId) return sameOwner(target, current);
      if (target.pendingTrack && !samePendingTrack(target, current)) return false;
      const moved = confirmedInput && type === 'shuffle' && target.key && target.key === current.key;
      return samePlayer(moved ? { ...target, index: undefined } : target, current);
    };
    if (!target.playable || !matches()) return changed;
    let interrupted = false, dispatched = false;
    const interrupt = () => { interrupted = true; };
    const onInput = event => { if (event.isTrusted) interrupt(); };
    const listeners = opener ? new AbortController() : null;
    let menuObserver;
    try {
      if (opener) {
        const options = { capture: true, signal: listeners.signal };
        for (const name of ['pointerdown', 'keydown', 'wheel', 'click', 'pagehide']) {
          window.addEventListener(name, onInput, options);
        }
        window.addEventListener('resize', interrupt, options);
        const until = ticks() + 480;
        menuObserver = watchMenuClose(menu, interrupt);
        if (!beforeDeadline(dispatchLimit)) return timeout;
        opener.click();
        // Only the first probe needs a frame. Keep slow openings bounded
        // without repeatedly reading the entire player on every repaint.
        await waitForMenuFrame();
        for (;;) {
          if (!beforeDeadline(dispatchLimit)) return timeout;
          if (interrupted || !matches() || !button.isConnected || !menu.contains(button) ||
              !ownsMenu(before)) return changed;
          if (collapsed(menu) || hidden(button)) {
            if (ticks() >= until || disabled(button)) return unavailable;
            await wait();
            continue;
          }
          const route = readQueueControl(type, diagnostic);
          if (route?.owner !== owner || route.button !== button || route.mode !== mode ||
              route.menu !== menu) return unavailable;
          break;
        }
      }
      // Some player variants shuffle locally without retaining an on/off mode.
      const initial = type === 'shuffle' && !mode ? queueItems(before) : null;
      if (!matches()) return changed;
      if (!beforeDeadline(dispatchLimit)) return timeout;
      dispatched = true;
      if (before.invoke) before.invoke();
      else button.click();
      const deadline = ticks() + 1200;
      while (beforeDeadline(expires)) {
        if (!matches(true)) return changed;
        const after = observe(() => confirmedMode(type, before));
        if (after != null) {
          if (after !== mode) return { ok: true };
          if (initial && reordered(initial.order, queueItems(before, initial)?.order)) {
            return { ok: true, queueReordered: true };
          }
        }
        // A throttled timer can wake after the observation budget. Take
        // that last reading, but never extend the sender's hard deadline.
        if (ticks() >= deadline) break;
        await wait();
      }
      return beforeDeadline(expires) ? { ok: false, reason: 'playback-unconfirmed' } : timeout;
    } finally {
      menuObserver?.disconnect();
      listeners?.abort();
      if (opener && !interrupted && matches(dispatched) && ownsMenu(before) && !hidden(menu) &&
          beforeDeadline(dispatched ? expires : dispatchLimit)) {
        try { opener.click(); } catch { /* Cleanup cannot change the command result. */ }
      }
    }
  }
}
