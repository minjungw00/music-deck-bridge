import { readPlayer } from './state.mjs';

export function selectionActive(checkId) {
  return Boolean(checkId) && !window.dispatchEvent(new Event(checkId, { cancelable: true }));
}
export function matchesTitle({ title, checkId }, player) {
  if (!title || !player.bar || player.videoTitle === null) return false;
  const label = player.bar.querySelector('.title.ytmusic-player-bar') || player.bar.querySelector('.title');
  const visible = label?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 180);
  const apiTitle = player.videoTitle.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 180);
  return title === visible && (apiTitle ? title === apiTitle : Boolean(checkId));
}

// Each injection owns its selection. Only deliberate track navigation
// releases a saved song after the final synchronous target check.
export function createPlayer(type, selection) {
  // The watch URL can keep a restore waiting. Only a live selection
  // with the original confirmation can authorize its input.
  function matchesSelection(state) {
    if (!selection) return true;
    if (!selection.trackId) return (type === 'repeat' || type === 'shuffle') &&
      (!selection.queueTrackId || state.videoId === selection.queueTrackId) && selectionActive(selection.checkId);
    const urlId = new URL(location.href).searchParams.get('v');
    return state.videoId === selection.trackId && (!urlId || urlId === state.videoId) &&
      matchesTitle(selection, state) && selectionActive(selection.checkId);
  }
  return {
    read: scope => readPlayer(type, selection, scope),
    matches: matchesSelection,
    get guarded() { return Boolean(selection); },
    release() { selection = null; },
  };
}
