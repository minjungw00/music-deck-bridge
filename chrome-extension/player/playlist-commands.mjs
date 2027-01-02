import { coveredRemoval } from './playlist-covered.mjs';
import { chooseControl, usable } from './dom.mjs';
import { inspectShelf, model, visible } from './playlist-inspection.mjs';
import { atPlaylist, awaitingSavedRow, inspectAfterRemoval, inspectToggle } from './playlist-membership.mjs';
import { readPlayer } from './state.mjs';
import { pageNow } from './timing.mjs';

// Use the same navigation events as the site's playlist and play buttons.
// Never accept a URL, command object or list of edits from the inspector.
function navigate(endpoint) {
  const app = document.querySelector('ytmusic-app');
  if (!app) return false;
  app.dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint } }));
  return true;
}

export async function playPlaylist(request) {
  const { id, pageClock, dispatchBy } = request;
  if (request.phase !== 'prepare' || !navigate({ watchPlaylistEndpoint: { playlistId: id } })) {
    return { ok: false, reason: 'player-rejected' };
  }
  const end = Math.min(dispatchBy, pageNow(pageClock) + 2500);
  while (pageNow(pageClock) < end) {
    const state = readPlayer('state');
    const query = new URLSearchParams(location.search);
    const watch = location.pathname === '/watch' && query.get('v') === state.videoId && query.get('list');
    const current = state.api?.getPlaylistId?.() || watch;
    if (current === id && state.state === 1 && state.videoId && state.responseMatches) {
      return { ok: true, status: 'playing' };
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return { ok: true, status: 'requested' };
}

function browsePlaylist(id) {
  const browseEndpoint = { browseId: 'VL' + id, browseEndpointContextSupportedConfigs: {
    browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_PLAYLIST' },
  } };
  return navigate({ browseEndpoint });
}

const playlistOverlays = 'ytmusic-menu-popup-renderer, ytmusic-add-to-playlist-renderer, [role="dialog"]';

// A separate tab can lag behind a confirmed edit. Ask Music for this
// same list once. A receipt alone never identifies a row.
export async function readEditedPlaylist({ id, videoId, dispatchBy, pageClock }) {
  const end = Math.min(dispatchBy, pageNow(pageClock) + 2500);
  const controller = new AbortController();
  const { signal } = controller;
  const stop = () => controller.abort();
  const ready = () => !signal.aborted && !document.hasFocus() && atPlaylist(id) &&
    pageNow(pageClock) < end && !visible(document, playlistOverlays).length;
  if (!ready()) return 'unknown';
  for (const event of ['pointerdown', 'keydown', 'wheel', 'popstate', 'pagehide']) {
    window.addEventListener(event, stop, { capture: true, signal });
  }
  try {
    cancelPlaylistRefresh();
    if (!browsePlaylist(id)) return 'unknown';
    while (ready()) {
      await new Promise(resolve => setTimeout(resolve, 150));
      if (!ready()) break;
      const status = inspectToggle(id, videoId);
      if (status !== 'unknown' && status !== 'found') return status;
    }
    return 'unknown';
  } finally {
    stop();
  }
}

// A covered Music window can update the rows and the header independently.
// Re-read the same playlist once, only in the document that did the edit.
const refresh = Symbol.for('music-deck-bridge.playlist-refresh');

export function cancelPlaylistRefresh() {
  window[refresh]?.abort();
}

export function refreshCoveredPlaylist({ id, videoId, dispatchBy, pageClock }, removedEntry) {
  if (!document.hidden || !atPlaylist(id)) return;
  cancelPlaylistRefresh();
  const controller = new AbortController();
  const { signal } = controller;
  window[refresh] = controller;
  const stop = () => controller.abort();
  for (const event of ['pointerdown', 'keydown', 'visibilitychange', 'yt-navigate-start']) {
    document.addEventListener(event, stop, { capture: true, signal });
  }
  window.addEventListener('popstate', stop, { signal });
  const timer = setTimeout(() => {
    stop();
    if (!document.hidden || !atPlaylist(id) || pageNow(pageClock) >= dispatchBy ||
        visible(document, playlistOverlays).length) return;
    const { stale, staleCount } = inspectAfterRemoval(id, videoId, removedEntry);
    if ((stale || staleCount) && pageNow(pageClock) < dispatchBy) browsePlaylist(id);
  }, 500);
  signal.addEventListener('abort', () => {
    clearTimeout(timer);
    delete window[refresh];
  }, { once: true });
}

const itemSelector = 'ytmusic-responsive-list-item-renderer';
function findRow({ id, videoId }, backdrop) {
  const shelves = visible(document, 'ytmusic-playlist-shelf-renderer', backdrop);
  if (shelves.length !== 1) return;
  const [shelf] = shelves;
  const data = model(shelf);
  if (data?.playlistId !== id || !Array.isArray(data.contents) ||
      (shelf.data?.playlistId && shelf.data.playlistId !== id)) return;
  const matches = data.contents.map(item => item.musicResponsiveListItemRenderer?.playlistItemData)
    .filter(item => item?.videoId === videoId);
  if (!matches.length) return { shelf };
  // A set ID identifies one occurrence. Never issue a bulk removal by video ID.
  const setId = matches[0].playlistSetVideoId;
  if (matches.length !== 1 || typeof setId !== 'string' || !setId || setId === 'to_be_updated_by_client') return null;
  const rows = visible(shelf, itemSelector, backdrop).filter(row => model(row)?.playlistItemData?.videoId === videoId);
  if (!rows.length) return;
  if (rows.length !== 1 || model(rows[0]).playlistItemData.playlistSetVideoId !== setId) return null;
  const [row] = rows;
  for (const link of row.querySelectorAll('a[href]')) {
    const url = new URL(link.href, location.href);
    if (url.pathname === '/watch' && url.searchParams.getAll('v').some(value => value !== videoId)) return null;
  }
  return { row, setId, shelf };
}

function matchesRemoval(endpoint, request, setId) {
  const edit = endpoint?.playlistEditEndpoint;
  if (edit?.playlistId !== request.id || !Array.isArray(edit.actions) || edit.actions.length !== 1) return false;
  const [action] = edit.actions;
  return action?.action === 'ACTION_REMOVE_VIDEO' && action.setVideoId === setId &&
    (action.removedVideoId == null || action.removedVideoId === request.videoId);
}

function removalControl(menu, request, setId) {
  const items = visible(menu, 'ytmusic-menu-service-item-renderer').filter(item =>
    matchesRemoval(model(item)?.serviceEndpoint, request, setId));
  return items.length === 1 && usable(items[0]) ? items[0] : null;
}

export async function prepareRemoval(task, request, waitFor, menus, valid) {
  const { id } = request;
  // Music can update the count after a save but leave the open list empty.
  // Reopen that destination once via in-app navigation, never reload the
  // player or repeat the edit. Ambiguous rows still stop preparation.
  const reopen = !request.toggle && atPlaylist(id) && awaitingSavedRow(request);
  const existing = reopen && findRow(request);
  if (existing === null) return false;
  if (!atPlaylist(id) || (reopen && !existing?.row)) {
    if (!valid()) return false;
    if (!browsePlaylist(id)) return false;
    // Opening the destination folds the expanded player back into its
    // transport bar. Wait for the same movie in the same layout before
    // binding to the bar. No row is considered during this transition.
    if (task.bar?.id === 'main-panel' && !request.toggle) {
      const layout = task.bar.closest('ytmusic-app-layout');
      const bar = await waitFor(() => {
        const current = readPlayer('state');
        if (!layout || current.api !== task.api || current.videoId !== request.videoId) return null;
        if (!atPlaylist(id) || !current.bar) return;
        return current.bar.closest('ytmusic-app-layout') === layout ? current.bar : null;
      }, { navigating: true });
      if (!bar) return false;
      task.bar = bar;
    } else if (!await waitFor(() => atPlaylist(id) || undefined)) return false;
  }
  let last;
  const target = await waitFor(() => {
    if (!atPlaylist(id) || menus().length) return null;
    const found = findRow(request);
    if (!found || found.row) return found;
    const { shelf } = found;
    const more = model(shelf).continuations?.length || shelf.querySelector(
      'ytmusic-continuation-item-renderer, yt-continuation-item-renderer, yt-next-continuation');
    if (!more) return !reopen && model(shelf).contents.length ? null : undefined;
    const row = [...shelf.querySelectorAll(itemSelector)].at(-1);
    if (row && row !== last) {
      last = row;
      row.scrollIntoView({ block: 'end' });
    }
  });
  if (!target?.row || !valid() || (request.visibleMenu && document.hidden)) return false;
  // The renderer also owns the inline Like and Dislike buttons. Only
  // the overflow trigger sits outside that group, even on narrow rows.
  const overflow = () => chooseControl([...target.row.querySelectorAll('ytmusic-menu-renderer.menu button')]
    .filter(button => !button.closest('#top-level-buttons')));
  if (request.covered && (document.hidden || request.minimizedList)) {
    // A new app-only window can paint the complete shelf before the row
    // menu is bound. Wait for that same occurrence, never a replacement.
    const end = Math.min(request.dispatchBy, pageNow(request.pageClock) + 1200);
    const findCommand = () => {
      const item = model(target.row)?.playlistItemData;
      if (pageNow(request.pageClock) >= end || !atPlaylist(id) || menus().length ||
          !target.row.isConnected || !target.shelf.contains(target.row) ||
          item?.videoId !== request.videoId || item.playlistSetVideoId !== target.setId) return null;
      const { button, status } = overflow();
      if (!button) return status === 'missing' ? undefined : null;
      Object.assign(task, target);
      task.layout = button.closest('ytmusic-app-layout');
      return coveredRemoval(button, endpoint => matchesRemoval(endpoint, request, target.setId));
    };
    task.covered = request.minimizedList ? await waitFor(findCommand) : findCommand();
    return !!task.covered;
  }
  const { button: trigger } = overflow();
  if (!trigger) return false;
  task.layout = trigger.closest('ytmusic-app-layout');
  trigger.click();
  task.waitingForMenu = true;
  const menu = await waitFor(() => menus()[0]);
  task.waitingForMenu = false;
  if (!menu || menus().length !== 1) return false;
  task.dismiss = () => {
    if (!task.interrupted && menus()[0] === menu && trigger.getAttribute('aria-expanded') === 'true' &&
        usable(trigger)) trigger.click();
  };
  if (!atPlaylist(id)) return false;
  const button = await waitFor(() => {
    const open = menus();
    if (!atPlaylist(id) || open.length !== 1 || open[0] !== menu) return null;
    const items = visible(menu, 'ytmusic-menu-service-item-renderer');
    if (!items.some(item => model(item)?.serviceEndpoint?.playlistEditEndpoint)) return;
    return removalControl(menu, request, target.setId);
  });
  if (!button) return false;
  Object.assign(task, { menu, button, ...target });
  return true;
}

export function sameRemoval(task, request, menus) {
  if (!atPlaylist(request.id)) return false;
  const found = findRow(request, task.layout);
  return found?.row === task.row && found.shelf === task.shelf && found.setId === task.setId &&
    (task.covered ? !menus.length && task.covered.valid() :
      menus.length === 1 && menus[0] === task.menu && removalControl(task.menu, request, task.setId) === task.button);
}

// A hidden toast alone says nothing about the outcome. Accept only the
// same complete shelf minus the single occurrence verified before the click.
export function removalEvidence(task, { id, videoId }) {
  let remaining;
  inspectShelf(id, videoId, ({ shelf, tracks, rendered, counts }) => {
    if (shelf === task.shelf && counts.get(videoId) === 1 && rendered[tracks.indexOf(videoId)] === task.row) {
      remaining = tracks.filter(track => track !== videoId);
    }
  }, task.layout);
  if (!remaining) return;
  return () => {
    if (!atPlaylist(id) || (remaining.length && model(task.shelf)?.contents?.length !== remaining.length)) return false;
    let confirmed = false;
    inspectShelf(id, videoId, ({ shelf, tracks }) => {
      confirmed = shelf === task.shelf && tracks.length === remaining.length &&
        tracks.every((track, index) => track === remaining[index]);
    });
    return confirmed;
  };
}
