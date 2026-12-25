import { resolveBar, hidden, disabled, disabledBy, usable, collapsed } from './dom.mjs';
import { observe, sameOwner, samePlayer } from './state.mjs';
import { ticks, deadlineGuard, wait } from './timing.mjs';

export function readQueueControl(command, details = {}, scope = resolveBar()) {
  const route = observe(() => queueRoute(command, details, scope));
  if (route === undefined) details.button = 'missing';
  return route;
}
function queueRoute(command, details, { bar, ambiguous }) {
  const buttons = [...(bar?.querySelectorAll(`yt-icon-button.${command}, #expand-${command}`) || [])];
  const visible = buttons.filter(item => !hidden(item));
  details.buttonCount = buttons.length;
  details.button = ambiguous ? 'ambiguous' : buttons.length ? 'hidden' : 'missing';
  for (const button of visible.length ? visible : buttons) {
    const nested = button.closest('ytmusic-player-controls');
    const owner = nested && (command === 'repeat' ? nested.repeatMode != null : nested.shuffleOn != null)
      ? nested : bar;
    const locked = [bar, nested].some(item => command === 'repeat' ? item?.isRepeatButtonDisabled === true :
      item?.isShuffleDisabled === true || item?.isShuffleButtonDisabled === true);
    const menu = button.closest('#expanding-menu, ytmusic-player-expanding-menu');
    let opener;
    if (!visible.length) {
      if (!collapsed(menu) || button.id !== 'expand-' + command || button.hidden ||
          button.closest('[inert]') || button.closest('[hidden], [aria-hidden="true"]') !== menu) continue;
      opener = bar.querySelector('.expand-button');
      if (!opener || hidden(opener)) continue;
    }
    const lock = disabledBy(button) || (opener && disabledBy(opener));
    if (locked || lock) {
      details.button = 'disabled';
      details.disabledBy = locked || lock === 'button' ? 'button' : 'ancestor';
      continue;
    }
    const mode = command === 'repeat' ? owner.repeatMode : shuffleMode(owner, button);
    details.button = 'enabled';
    details.disabledBy = null;
    if (command === 'repeat' ? ['NONE', 'ALL', 'ONE'].includes(mode) : typeof mode === 'boolean') {
      return { bar, owner, button, mode, menu, opener };
    }
  }
  return null;
}
function shuffleMode(owner, button) {
  const pressed = button.getAttribute('aria-pressed') ?? button.querySelector?.('button')?.getAttribute('aria-pressed');
  if (pressed === 'true' || pressed === 'false') return pressed === 'true';
  return owner.shuffleOn;
}
function queueItems(owner) {
  try {
    const items = owner.queue?.getItems?.();
    if (!Array.isArray(items) || items.length < 2 || items.length > 2048) return null;
    // getItems may allocate new wrappers on every read. Unidentified
    // items must retain their object identity to count as a reordering.
    return items.map(item => item?.playlistPanelVideoRenderer?.videoId ??
      item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer?.videoId ??
      item?.videoId ?? item);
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
  const text = selector => bar?.querySelector(selector)?.textContent?.trim() || '';
  const id = new URLSearchParams(globalThis.location?.search).get('v');
  return { id: /^[\w-]{11}$/.test(id || '') ? id : '',
    title: text('.title.ytmusic-player-bar') || text('.title'), byline: text('.byline').replace(/\s+/g, ' ').split(/ •(?: |$)/, 1)[0] };
}
function samePendingTrack(target, current) {
  const before = target.pendingTrack;
  const after = pendingTrack(current.bar);
  if (before.id !== after.id || before.title !== after.title || before.byline !== after.byline ||
      target.media !== current.media) return false;
  if (current.videoId && before.id) return current.videoId === before.id;
  return target.key === current.key;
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
export function scheduleQueueChange(player, control, { type, playlistId, expiresAt, dispatchBy, queueStartup }) {
  // Both commands share one menu. Bind the target now but read the mode
  // only once any earlier transaction has finished cleaning up.
  const beforeDeadline = deadlineGuard();
  const target = player.read();
  target.playlistId = playlistId ?? currentPlaylist();
  if (!target.playlistId && !target.videoId) target.pendingTrack = pendingTrack(target.bar);
  // Latch departures even while waiting behind another menu operation.
  // MAIN may also run without an isolated selection on older receivers.
  const observe = () => {
    if (currentPlaylist() !== target.playlistId) target.changed = true;
  };
  const events = player.guarded ? [] : [
    [globalThis.navigation, 'currententrychange'], [globalThis, 'popstate'], [document, 'yt-navigate-finish'],
  ];
  for (const [source, name] of events) source?.addEventListener?.(name, observe);
  const next = (control.menuDispatch || Promise.resolve())
    .then(changeQueueControl)
    .finally(() => {
      for (const [source, name] of events) source?.removeEventListener?.(name, observe);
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
        // Give the site a render turn. Never toggle the opener to retry.
        for (;;) {
          await wait();
          if (!beforeDeadline(dispatchLimit)) return timeout;
          if (interrupted || !matches() || !button.isConnected || !menu.contains(button) ||
              !bar.contains(menu) || bar.querySelector('.expand-button') !== opener || !usable(opener)) return changed;
          if (collapsed(menu) || hidden(button)) {
            if (ticks() < until && !disabled(button)) continue;
            return unavailable;
          }
          const route = readQueueControl(type, diagnostic);
          if (route?.owner !== owner || route.button !== button || route.mode !== mode ||
              route.menu !== menu) return unavailable;
          break;
        }
      }
      // Some player variants shuffle locally without retaining an on/off mode.
      const order = type === 'shuffle' && !mode ? queueItems(owner) : null;
      if (!matches()) return changed;
      if (!beforeDeadline(dispatchLimit)) return timeout;
      dispatched = true;
      button.click();
      const deadline = ticks() + 1200;
      while (ticks() < deadline && beforeDeadline(expires)) {
        if (!matches(true)) return changed;
        const after = readQueueControl(type);
        if (after?.owner === owner) {
          if (after.mode !== mode) return { ok: true };
          if (order && reordered(order, queueItems(owner))) return { ok: true, queueReordered: true };
        }
        await wait();
      }
      return beforeDeadline(expires) ? { ok: false, reason: 'playback-unconfirmed' } : timeout;
    } finally {
      menuObserver?.disconnect();
      listeners?.abort();
      if (opener && !interrupted && matches(dispatched) && bar.contains(menu) && !hidden(menu) &&
          bar.querySelector('.expand-button') === opener && usable(opener) &&
          beforeDeadline(dispatched ? expires : dispatchLimit)) {
        try { opener.click(); } catch { /* Cleanup cannot change the command result. */ }
      }
    }
  }
}
