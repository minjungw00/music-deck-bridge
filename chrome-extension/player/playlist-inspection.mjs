import { adShowing, chooseControl, compactClassic, disabled, hidden, usable } from './dom.mjs';
import { ticks } from './timing.mjs';

// Leave room in the worker's one-second inspection timeout for injection
// and player controls. The worker timing out cannot stop a page-side loop.
const scanBudgetMs = 500;
const maxTracks = 5000;

// A snapshot of UI the tester opened. A popup can belong to another song
// or library row. None of these observations authorizes a click.
// Music makes the layout inert behind its popup. Only the layout that
// owned our trigger may still supply read-only song and shelf evidence.
// All clickable controls continue to use the normal visibility checks.
export function readable(node, backdrop) {
  if (!backdrop?.inert || node.closest('[inert]') !== backdrop) return !hidden(node);
  return node.isConnected && !node.closest('[hidden], [aria-hidden="true"]') &&
    !backdrop.parentElement?.closest('[inert]') &&
    node.checkVisibility?.({ visibilityProperty: true }) !== false && node.getClientRects().length > 0;
}

export function visible(root, selector, backdrop) {
  return [...root.querySelectorAll(selector)].filter(node => readable(node, backdrop));
}

export const model = element => element.polymerController?.data ?? element.data;

// Expanding the mobile player changes /playlist to /watch and hides both
// transport bars. Only the main panel owns the song, never the queue below.
export function expandedPanel({ eligible, all }) {
  if (eligible || !all?.length || location.pathname !== '/watch' ||
      !all.every(bar => bar.matches?.('ytmusic-player-bar[is-mweb-player-bar-modernization-enabled]') &&
        getComputedStyle(bar).visibility === 'hidden')) return;
  const movies = document.querySelectorAll('#movie_player');
  const panel = movies.length === 1 && movies[0].closest('ytmusic-player-page #main-panel');
  const layout = panel && panel.closest('ytmusic-app-layout');
  if (!layout || !all.every(bar => layout.contains(bar)) || !readable(panel)) return;
  if (expandedTitle(panel)) return panel;
}

export function expandedTitle(panel, backdrop) {
  const labels = visible(panel, '.content-info-wrapper > .title', backdrop);
  if (labels.length === 1) return labels[0].textContent.replace(/\s+/g, ' ').trim();
}

const validId = value => typeof value === 'string' && /^[\w-]{1,180}$/.test(value);

function label(item) {
  return (item.getAttribute('aria-label') || item.querySelector('.text')?.textContent ||
    item.textContent || '').trim().replace(/\s+/g, ' ');
}

export function currentVideo(state) {
  if (state.bar && state.videoId && state.videoTitle !== null && state.responseMatches && !adShowing()) {
    return state.videoId;
  }
}

export function playlistMenu(bar, videoId) {
  const expanded = bar?.id === 'main-panel';
  const buttonsInBar = !expanded && bar?.querySelectorAll('ytmusic-menu-renderer.menu button, .menu[role="button"]');
  const direct = chooseControl([...(buttonsInBar || [])]);
  if (!videoId || !['hidden', 'missing'].includes(direct.status) || (!expanded && !compactClassic(bar))) return direct;
  const layout = bar.closest('ytmusic-app-layout');
  // The full mobile player exposes a separate menu next to the cover.
  // The queue below it also has menus, sometimes for this very same song.
  if (!layout) return direct;
  const panels = visible(layout, 'ytmusic-player-page #main-panel > ytmusic-menu-renderer.context-menu-button');
  if (panels.length > 1 || (expanded && panels[0]?.parentElement !== bar)) return direct;
  const folded = bar.querySelectorAll('.middle-controls-buttons > ytmusic-menu-renderer.menu');
  const menu = panels[0] || (folded.length === 1 && folded[0]);
  if (!menu) return direct;
  const items = model(menu)?.items;
  if (!Array.isArray(items)) return direct;
  const saves = items.map(item => item?.menuNavigationItemRenderer?.navigationEndpoint?.addToPlaylistEndpoint).filter(Boolean);
  if (saves.length !== 1 || saves[0].videoId !== videoId) return direct;
  const buttons = [...menu.querySelectorAll('button')];
  if (panels.length) return chooseControl(buttons);
  // Only the classic mobile CSS fold is allowed to hide the trigger.
  const [button] = buttons;
  if (direct.count !== 1 || buttons.length !== 1 || disabled(button) ||
      button.closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]') ||
      getComputedStyle(menu).display !== 'none' || getComputedStyle(menu.parentElement).display !== 'none') return direct;
  for (let node = button; node !== bar; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.visibility !== 'visible' || (style.display === 'none' && node !== menu && node !== menu.parentElement)) return direct;
  }
  return { status: 'enabled', button, count: 1 };
}

export function menuItems(menu) {
  // In Korean the queue label also contains "재생목록에 추가".
  const items = visible(menu, 'ytmusic-menu-service-item-renderer, ytmusic-menu-navigation-item-renderer').filter(usable);
  const save = items.filter(item => ['재생목록에 저장', 'Save to playlist', 'Add to playlist'].includes(label(item)));
  return { items, save };
}

function inspectMenu(menu, videoId) {
  const { items, save } = menuItems(menu);
  const queue = items.filter(item => ['현재 재생목록에 추가', 'Add to queue'].includes(label(item)));
  const summary = { saveItems: save.length, queueItems: queue.length,
    saveTarget: save.length > 1 ? 'ambiguous' : 'unknown' };
  if (save.length === 1 && videoId) {
    const target = model(save[0])?.navigationEndpoint?.addToPlaylistEndpoint?.videoId;
    if (typeof target === 'string' && /^[\w-]{11}$/.test(target)) {
      summary.saveTarget = target === videoId ? 'match' : 'different';
    }
  }
  return summary;
}

function linkIds(row, path, key, backdrop) {
  const ids = [];
  for (const link of visible(row, 'a[href]', backdrop)) {
    let url;
    try { url = new URL(link.href, location.href); } catch { continue; }
    if (url.origin === 'https://music.youtube.com' && url.pathname === path) ids.push(...url.searchParams.getAll(key));
  }
  return ids;
}

function identity(candidates) {
  const present = candidates.filter(value => value != null);
  const ids = new Set(present.filter(validId));
  const conflict = ids.size > 1 || present.some(value => !validId(value));
  return { id: conflict ? undefined : ids.values().next().value, conflict };
}

function frequencies(ids) {
  const counts = new Map();
  for (const id of ids) if (validId(id)) counts.set(id, (counts.get(id) || 0) + 1);
  return counts;
}

export function playlistRows(dialog) {
  const options = visible(dialog, 'ytmusic-playlist-add-to-option-renderer');
  const rows = options.map(option => {
    const data = model(option);
    return { option, data, ...identity([data?.playlistId, option.data?.playlistId,
      option.getAttribute('playlist-id'), option.getAttribute('data-playlist-id'), ...linkIds(option, '/playlist', 'list')]) };
  });
  const ids = frequencies(rows.map(row => row.id));
  const playlists = model(dialog)?.playlists;
  const listed = Array.isArray(playlists) ?
    frequencies(playlists.map(item => item?.playlistAddToOptionRenderer?.playlistId)) : null;
  const linked = id => ids.get(id) === 1 && listed?.get(id) === 1;
  return { options, rows, ids, playlists, listed, linked };
}

function inspectChooser(dialog, pageId) {
  const { options, rows, ids, playlists, listed, linked } = playlistRows(dialog);
  const selector = '[aria-checked="true"], [aria-checked="false"], [aria-pressed="true"], [aria-pressed="false"]';
  return {
    options: options.length,
    listedOptions: listed ? playlists.length : null,
    modelIds: rows.filter(row => validId(row.data?.playlistId)).length,
    distinctIds: ids.size,
    conflictingIds: rows.filter(row => row.conflict).length,
    repeatedIds: [...ids.values()].filter(count => count > 1).length,
    // Match by ID across redraws and sorting. Neither a title nor an index
    // proves that an option belongs to the current chooser.
    linkedOptions: listed ? rows.filter(({ id }) => linked(id)).length : null,
    ...(pageId && listed && { pageLinked: linked(pageId) }),
    // These are counts of possible signals. Missing signals and unchecked
    // controls cannot prove the song is absent.
    membershipSignals: rows.filter(row => ['ALL', 'NONE', 'SOME'].includes(row.data?.containsSelectedVideos)).length,
    selectionSignals: options.filter(option => option.matches(selector) || visible(option, selector).length > 0).length,
  };
}

function declaredTrackCount(backdrop) {
  const headers = visible(document, 'ytmusic-responsive-header-renderer', backdrop);
  if (headers.length !== 1) return null;
  const subtitles = visible(headers[0], '.second-subtitle', backdrop);
  if (subtitles.length !== 1) return null;
  const matches = subtitles[0].textContent.split('•')
    .map(part => /^(?:트랙\s*([\d,]+)개|([\d,]+)\s+(?:songs?|tracks?))$/i.exec(part.trim()))
    .filter(Boolean);
  if (matches.length !== 1) return null;
  const number = matches[0][1] || matches[0][2];
  if (!/^(?:0|[1-9]\d{0,3}|[1-9],\d{3})$/.test(number)) return null;
  const total = Number(number.replace(',', ''));
  return total <= maxTracks ? total : null;
}

function continuation(shelf, data, contents, backdrop) {
  const marker = visible(shelf, 'ytmusic-continuation-item-renderer, yt-continuation-item-renderer, yt-next-continuation', backdrop);
  return marker.length > 0 || Boolean(data?.continuations?.length) ||
    Boolean(contents?.some(item => item?.continuationItemRenderer != null));
}

// A freshly loaded empty playlist can omit contents. Require both the
// site's empty-state model and its rendered message, never loading gaps.
function explicitEmpty(shelf, data, backdrop) {
  if (data.contents !== undefined || !data.emptyState?.messageRenderer?.subtext?.messageSubtextRenderer ||
      shelf.querySelector('ytmusic-responsive-list-item-renderer')) return false;
  const messages = visible(shelf, '#empty-state-message > ytmusic-message-renderer > .subtext', backdrop);
  return messages.length === 1 && !!messages[0].textContent.trim();
}

// Loading can advance ahead of rendering. Compare the sequences including
// duplicates. Alignment is local evidence only, never permission to save.
function inspectCoverage(shelf, tracks, videoId, backdrop) {
  const data = model(shelf);
  // Music can omit contents for a verified empty shelf even while the
  // header still has the pre-removal count. Alignment still requires zero.
  const contents = Array.isArray(data?.contents) ? data.contents :
    data?.playlistId && explicitEmpty(shelf, data, backdrop) ? [] : null;
  const declaredTracks = declaredTrackCount(backdrop);
  const hasContinuation = continuation(shelf, data, contents, backdrop);
  const ids = contents?.filter(item => item?.musicResponsiveListItemRenderer)
    .map(item => item.musicResponsiveListItemRenderer.playlistItemData?.videoId);
  let coverage = 'unknown';
  if (hasContinuation || (declaredTracks && (tracks.length < declaredTracks || ids?.length < declaredTracks))) {
    coverage = 'partial';
  } else if (declaredTracks !== null && data?.playlistId && contents?.length === declaredTracks &&
      ids.length === declaredTracks && tracks.length === declaredTracks &&
      tracks.every((id, index) => id && id === ids[index])) {
    coverage = 'aligned';
  }
  return { coverage, declaredTracks, hasContinuation, modelTracks: ids?.length ?? null,
    modelTrackMatches: videoId && ids ? ids.filter(id => id === videoId).length : null };
}

export function inspectShelf(pageId, videoId, onAligned, backdrop) {
  const start = ticks();
  const stopped = scanStopped => ({ scanStopped, coverage: 'unknown', scanMs: Math.round(ticks() - start) });
  const shelves = visible(document, 'ytmusic-playlist-shelf-renderer', backdrop);
  if (shelves.length !== 1) return;
  const [shelf] = shelves;
  const owner = identity([pageId, model(shelf)?.playlistId, shelf.data?.playlistId]);
  if (owner.conflict) return;
  const rows = shelf.querySelectorAll('ytmusic-responsive-list-item-renderer');
  // The model may also include one continuation item.
  const contents = model(shelf)?.contents;
  if (rows.length > maxTracks || (Array.isArray(contents) && contents.length > maxTracks &&
      (contents.length > maxTracks + 1 || !contents.some(item => item?.continuationItemRenderer)))) {
    return stopped('size');
  }
  const tracks = [], rendered = [];
  for (const row of rows) {
    if (ticks() - start >= scanBudgetMs) return stopped('timeout');
    if (!readable(row, backdrop)) continue;
    rendered.push(row);
    const { id } = identity([model(row)?.playlistItemData?.videoId, row.data?.playlistItemData?.videoId,
      ...linkIds(row, '/watch', 'v', backdrop)]);
    tracks.push(id?.length === 11 ? id : undefined);
  }
  const counts = frequencies(tracks);
  const coverage = inspectCoverage(shelf, tracks, videoId, backdrop);
  if (coverage.coverage === 'partial' && counts.has(videoId)) {
    coverage.partialStatus = partialMembership(pageId, videoId, shelf, tracks, rendered);
  }
  const elapsed = ticks() - start;
  if (elapsed >= scanBudgetMs) return stopped('timeout');
  if (coverage.coverage === 'aligned') onAligned?.({ shelf, tracks, counts, rendered });
  return { ...coverage, scanMs: Math.round(elapsed),
    trackRows: tracks.length, identifiedTracks: tracks.filter(Boolean).length,
    repeatedTrackIds: [...counts.values()].filter(count => count > 1).length,
    currentTrackMatches: videoId ? counts.get(videoId) || 0 : null };
}

// A save from a different player tab can leave this document showing the
// pre-click list. Until it catches up or reloads, don't repeat the edit.
const unsettled = Symbol.for('music-deck-bridge.playlist-edits');

// A partial list proves only a lower bound. Require the same ordered rows
// and distinct occurrence IDs so a redraw cannot look like a duplicate.
function partialMembership(id, videoId, shelf, tracks, rendered) {
  const edits = window[unsettled];
  if (edits?.id === id && edits.songs.get(videoId)?.before === 'present') return 'unknown';
  const data = model(shelf);
  if (data?.playlistId !== id || !Array.isArray(data.contents)) return 'unknown';
  const items = data.contents.filter(row => row?.musicResponsiveListItemRenderer);
  if (items.length !== tracks.length) return 'unknown';
  const entries = new Set();
  for (const [i, track] of tracks.entries()) {
    const item = items[i].musicResponsiveListItemRenderer.playlistItemData;
    if (!track || item?.videoId !== track) return 'unknown';
    if (track !== videoId) continue;
    const entry = item.playlistSetVideoId;
    const row = model(rendered[i])?.playlistItemData;
    if (typeof entry !== 'string' || !entry || entry === 'to_be_updated_by_client' ||
        row?.videoId !== track || row.playlistSetVideoId !== entry || entries.has(entry)) return 'unknown';
    entries.add(entry);
  }
  return entries.size > 1 ? 'duplicate' : 'found';
}

export function expectPlaylistChange({ id, videoId, before, confirmedSave, removedEntry }) {
  if (location.pathname !== '/playlist' || new URLSearchParams(location.search).get('list') !== id) return;
  if (window[unsettled]?.id !== id) window[unsettled] = { id, songs: new Map() };
  window[unsettled].songs.set(videoId, { before, confirmedSave, removedEntry });
}

export function awaitingSavedRow({ id, videoId, covered }) {
  const edits = window[unsettled];
  const pending = edits?.id === id && edits.songs.get(videoId);
  if (pending?.confirmedSave) return true;
  // In a covered window even the notification can miss the receipt
  // deadline. A pending Add and a mismatched count justify a fresh read
  // on a later Remove press, never a successful receipt or an edit.
  if (!covered || !document.hidden || pending?.before !== 'absent') return false;
  const list = inspectShelf(id, videoId);
  return list?.coverage === 'partial' && !list.hasContinuation && list.declaredTracks > list.trackRows &&
    list.trackRows === list.modelTracks && list.currentTrackMatches === 0 && list.modelTrackMatches === 0;
}

function membershipStatus(id, videoId, count) {
  const status = count === 0 ? 'absent' : count === 1 ? 'present' : 'duplicate';
  const edits = window[unsettled];
  if (edits?.id === id) {
    if (edits.songs.get(videoId)?.before === status) return 'unknown';
    edits.songs.delete(videoId);
  }
  return status;
}

export function inspectToggle(id, videoId, backdrop, recoverEdit) {
  const lists = new URLSearchParams(location.search).getAll('list');
  if (location.pathname !== '/playlist' || lists.length !== 1 || lists[0] !== id) return 'unknown';
  const edits = window[unsettled];
  const pending = edits?.id === id ? edits.songs.get(videoId) : undefined;
  const { shelf, stale, staleCount } = inspectAfterRemoval(id, videoId, pending?.removedEntry, backdrop);
  // A hidden list can retain a removed row or just its header count.
  // Only the initial inspection of a separate tab may request a fresh read.
  if (recoverEdit && pending?.removedEntry && (stale || staleCount)) return recoverEdit();
  if (shelf?.coverage !== 'aligned') return shelf?.partialStatus ?? 'unknown';
  const status = membershipStatus(id, videoId, shelf.currentTrackMatches);
  if (recoverEdit && status === 'unknown' && !shelf.currentTrackMatches && pending?.confirmedSave) {
    return recoverEdit();
  }
  return status;
}

// Only the exact occurrence Music confirmed removing can be stale.
// A replacement or second copy of the same song must still prevent a save.
export function inspectAfterRemoval(id, videoId, removed, backdrop) {
  let stale = false;
  const checkEntry = ({ shelf, rendered, tracks, counts }) => {
    if (counts.get(videoId) !== 1) return;
    const i = tracks.indexOf(videoId);
    const item = model(shelf).contents[i].musicResponsiveListItemRenderer.playlistItemData;
    stale = item.playlistSetVideoId === removed && model(rendered[i])?.playlistItemData?.playlistSetVideoId === removed;
  };
  const shelf = inspectShelf(id, videoId, removed ? checkEntry : undefined, backdrop);
  const staleCount = shelf?.coverage === 'partial' && !shelf.hasContinuation &&
    shelf.declaredTracks === shelf.trackRows + 1 && shelf.modelTracks === shelf.trackRows &&
    shelf.currentTrackMatches === 0 && shelf.modelTrackMatches === 0;
  return { shelf, stale, staleCount };
}

// A single positive match is enough to skip an Add, even in a long
// playlist. Never infer absence or authorize removal from partial rows.
export function containsTrack(id, videoId, backdrop) {
  const lists = new URLSearchParams(location.search).getAll('list');
  if (location.pathname !== '/playlist' || lists.length !== 1 || lists[0] !== id) return false;
  const edits = window[unsettled];
  const pending = edits?.id === id && edits.songs.get(videoId);
  const { shelf, stale } = inspectAfterRemoval(id, videoId, pending?.removedEntry, backdrop);
  if (stale) return false;
  if (shelf?.currentTrackMatches > 0 || shelf?.modelTrackMatches > 0) {
    if (pending?.before === 'absent' && shelf.coverage === 'aligned') edits.songs.delete(videoId);
    return true;
  }
  // Only a confirmed save can suppress an ordinary Add on stale rows.
  // A dispatched but unconfirmed click still leaves membership unknown.
  return pending?.confirmedSave === true;
}

// Each playlist document keeps at most one verified index. It is only a
// display hint. Neither a save nor a removal uses it to authorize a click.
const membership = Symbol.for('music-deck-bridge.playlist-membership');
const indexLifetime = 30000;

// Only the extension's read-only popup worker receives the bounded ID list.
// A partial shelf or pending edit cannot establish absence for another song.
export function popupMembership({ id, videoId }) {
  const lists = new URLSearchParams(location.search).getAll('list');
  if (location.pathname !== '/playlist' || lists.length !== 1 || lists[0] !== id) return;
  let status = 'unknown', snapshot;
  const result = inspectShelf(id, videoId, ({ counts, tracks }) => {
    status = membershipStatus(id, videoId, counts.get(videoId) || 0);
    const pending = window[unsettled];
    if (pending?.id !== id || !pending.songs.size) snapshot = tracks;
  });
  if (result?.coverage === 'partial') {
    return { status: result.partialStatus ?? 'unknown', partial: true,
      trackRows: result.trackRows, modelTracks: result.modelTracks };
  }
  return { status, tracks: snapshot };
}

export function inspectMembership({ id, videoId, revision }) {
  const lists = new URLSearchParams(location.search).getAll('list');
  if (location.pathname !== '/playlist' || lists.length !== 1 || lists[0] !== id ||
      !/^PL[\w-]{1,178}$/.test(id) || !/^[\w-]{11}$/.test(videoId) || !revision) return 'unknown';
  const cached = window[membership];
  if (cached && cached.id === id && cached.revision === revision && cached.valid()) {
    return cached.lookup(videoId);
  }
  cached?.clear();
  let status = 'unknown';
  const result = inspectShelf(id, videoId, ({ shelf, tracks, counts, rendered }) => {
    const started = ticks();
    const lookup = video => membershipStatus(id, video, counts.get(video) || 0);
    status = lookup(videoId);
    if (!tracks.length) return; // Recheck the empty state on every read.
    const valid = () => {
      const data = model(shelf);
      const items = data?.contents;
      const shelves = visible(document, 'ytmusic-playlist-shelf-renderer');
      // Polymer can update item data before replacing the rendered rows.
      return ticks() - started < indexLifetime && !observer.takeRecords().length &&
        shelves.length === 1 && shelves[0] === shelf && data?.playlistId === id &&
        (!shelf.data?.playlistId || shelf.data.playlistId === id) &&
        declaredTrackCount() === tracks.length && Array.isArray(items) && items.length === tracks.length &&
        !continuation(shelf, data, items) && tracks.every((track, i) => {
          const row = rendered[i];
          const other = row.data?.playlistItemData?.videoId;
          return items[i]?.musicResponsiveListItemRenderer?.playlistItemData?.videoId === track &&
            model(row)?.playlistItemData?.videoId === track && (other == null || other === track);
        });
    };
    const clear = () => {
      observer.disconnect();
      clearTimeout(timer);
      window.removeEventListener('pagehide', clear);
      document.removeEventListener('yt-navigate-start', clear);
      if (window[membership]?.clear === clear) delete window[membership];
    };
    const observer = new MutationObserver(clear);
    observer.observe(shelf, { subtree: true, childList: true, attributes: true,
      attributeFilter: ['href', 'hidden', 'aria-hidden', 'inert', 'class', 'style'] });
    const timer = setTimeout(clear, indexLifetime);
    window.addEventListener('pagehide', clear);
    document.addEventListener('yt-navigate-start', clear);
    window[membership] = { id, revision, valid, lookup, clear };
  });
  return result?.partialStatus ?? status;
}

export function inspectPlaylist(scope, state) {
  const { ambiguous } = scope;
  const bar = scope.bar || expandedPanel(scope);
  const videoId = currentVideo({ ...state, bar });
  const menuButton = ambiguous ? 'ambiguous' : playlistMenu(bar, videoId).status;
  const menus = visible(document, 'ytmusic-menu-popup-renderer');
  const dialogs = visible(document, 'ytmusic-add-to-playlist-renderer');
  const lists = location.pathname === '/playlist' ? new URLSearchParams(location.search).getAll('list') : [];
  const pageId = lists.length === 1 && validId(lists[0]) ? lists[0] : null;
  return { menuButton, menus: menus.length, dialogs: dialogs.length,
    ...(menus.length === 1 && inspectMenu(menus[0], videoId)),
    ...(dialogs.length === 1 && inspectChooser(dialogs[0], pageId)),
    ...(pageId && { pageHidden: document.hidden, ...inspectShelf(pageId, videoId) }) };
}
