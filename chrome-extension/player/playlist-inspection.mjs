import { adShowing, chooseControl, hidden, usable } from './dom.mjs';

// A snapshot of UI the tester opened. A popup can belong to another song
// or library row. None of these observations authorizes a click.
function visible(root, selector) {
  return [...root.querySelectorAll(selector)].filter(node => !hidden(node));
}

const model = element => element.polymerController?.data ?? element.data;
const validId = value => typeof value === 'string' && /^[\w-]{1,180}$/.test(value);

function label(item) {
  return (item.getAttribute('aria-label') || item.querySelector('.text')?.textContent ||
    item.textContent || '').trim().replace(/\s+/g, ' ');
}

function inspectMenu(menu, state) {
  // In Korean the queue label also contains "재생목록에 추가".
  const items = visible(menu, 'ytmusic-menu-service-item-renderer, ytmusic-menu-navigation-item-renderer').filter(usable);
  const save = items.filter(item => ['재생목록에 저장', 'Save to playlist', 'Add to playlist'].includes(label(item)));
  const queue = items.filter(item => ['현재 재생목록에 추가', 'Add to queue'].includes(label(item)));
  const summary = { saveItems: save.length, queueItems: queue.length,
    saveTarget: save.length > 1 ? 'ambiguous' : 'unknown' };
  if (save.length === 1 && state.bar && state.videoId && state.videoTitle !== null && state.responseMatches && !adShowing()) {
    const target = model(save[0])?.navigationEndpoint?.addToPlaylistEndpoint?.videoId;
    if (typeof target === 'string' && /^[\w-]{11}$/.test(target)) {
      summary.saveTarget = target === state.videoId ? 'match' : 'different';
    }
  }
  return summary;
}

function optionIdentity(option, data) {
  const candidates = [data?.playlistId, option.data?.playlistId,
    option.getAttribute('playlist-id'), option.getAttribute('data-playlist-id')];
  for (const link of visible(option, 'a[href]')) {
    let url;
    try { url = new URL(link.href, location.href); } catch { continue; }
    if (url.origin === 'https://music.youtube.com' && url.pathname === '/playlist') {
      candidates.push(...url.searchParams.getAll('list'));
    }
  }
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

function inspectChooser(dialog) {
  const options = visible(dialog, 'ytmusic-playlist-add-to-option-renderer');
  const rows = options.map(option => {
    const data = model(option);
    return { data, ...optionIdentity(option, data) };
  });
  const ids = frequencies(rows.map(row => row.id));
  const playlists = model(dialog)?.playlists;
  const listed = Array.isArray(playlists) ?
    frequencies(playlists.map(item => item?.playlistAddToOptionRenderer?.playlistId)) : null;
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
    linkedOptions: listed ? rows.filter(({ id }) => ids.get(id) === 1 && listed.get(id) === 1).length : null,
    // These are counts of possible signals. Missing signals and unchecked
    // controls cannot prove the song is absent.
    membershipSignals: rows.filter(row => ['ALL', 'NONE', 'SOME'].includes(row.data?.containsSelectedVideos)).length,
    selectionSignals: options.filter(option => option.matches(selector) || visible(option, selector).length > 0).length,
  };
}

export function inspectPlaylist({ bar, ambiguous }, state) {
  const menuButton = ambiguous ? 'ambiguous' : chooseControl([
    ...(bar?.querySelectorAll('ytmusic-menu-renderer.menu button, .menu[role="button"]') || []),
  ]).status;
  const menus = visible(document, 'ytmusic-menu-popup-renderer');
  const dialogs = visible(document, 'ytmusic-add-to-playlist-renderer');
  return { menuButton, menus: menus.length, dialogs: dialogs.length,
    ...(menus.length === 1 && inspectMenu(menus[0], state)),
    ...(dialogs.length === 1 && inspectChooser(dialogs[0])) };
}
