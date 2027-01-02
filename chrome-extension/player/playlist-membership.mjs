import { expectPlaylistChange, inspectShelf, matchesShelf, model, pendingEdits, playlistShape } from './playlist-inspection.mjs';
import { ticks } from './timing.mjs';

export function atPlaylist(id) {
  const lists = new URLSearchParams(location.search).getAll('list');
  return location.pathname === '/playlist' && lists.length === 1 && lists[0] === id;
}

export function awaitingSavedRow({ id, videoId, covered }) {
  const pending = pendingEdits(id)?.get(videoId);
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
  const edits = pendingEdits(id);
  if (edits?.get(videoId)?.before === status) return 'unknown';
  edits?.delete(videoId);
  return status;
}

function staleSave(pending, shelf) {
  return pending?.before === 'absent' && shelf && !shelf.hasContinuation && !shelf.scanStopped &&
    (shelf.staleSaveCount || (shelf.trackRows === shelf.modelTracks && shelf.currentTrackMatches === 0 &&
      shelf.modelTrackMatches === 0 && (shelf.coverage === 'aligned' || shelf.declaredTracks === shelf.trackRows + 1)));
}

export function inspectToggle(id, videoId, backdrop, recoverEdit, expected) {
  if (!atPlaylist(id)) return 'unknown';
  const pending = pendingEdits(id)?.get(videoId);
  const { shelf, stale, staleCount } = inspectAfterRemoval(id, videoId, pending?.removedEntry, backdrop);
  // Only the initial inspection of a separate tab may request a fresh read.
  if (recoverEdit && pending?.removedEntry && (stale || staleCount)) return recoverEdit();
  // A separate read may have verified an Add whose toast never arrived.
  // Only an explicit Remove indication merits a new browse in this case.
  if (recoverEdit && (pending?.confirmedSave || expected === 'present') && staleSave(pending, shelf)) {
    return recoverEdit();
  }
  if (shelf?.coverage !== 'aligned') return shelf?.partialStatus ?? 'unknown';
  return membershipStatus(id, videoId, shelf.currentTrackMatches);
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
  if (!atPlaylist(id)) return false;
  const edits = pendingEdits(id);
  const pending = edits?.get(videoId);
  const { shelf, stale } = inspectAfterRemoval(id, videoId, pending?.removedEntry, backdrop);
  if (stale) return false;
  if (shelf?.currentTrackMatches > 0 || shelf?.modelTrackMatches > 0) {
    if (pending?.before === 'absent' && shelf.coverage === 'aligned') edits.delete(videoId);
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
export function popupMembership({ id, videoId, includeTracks, skipShape, verifyAbsentFor, checkSaveCount }) {
  if (!atPlaylist(id)) return;
  const pending = pendingEdits(id)?.get(videoId);
  if (verifyAbsentFor && (pending?.before !== 'absent' || pending.nonce !== verifyAbsentFor)) return;
  if (skipShape && playlistShape() === skipShape) return { unchanged: true };
  let status = 'unknown', snapshot;
  const result = inspectShelf(id, videoId, ({ counts, tracks }) => {
    status = membershipStatus(id, videoId, counts.get(videoId) || 0);
    if (includeTracks && !pendingEdits(id)?.size) snapshot = tracks;
  }, undefined, checkSaveCount);
  if (status === 'unknown' && staleSave(pending, result)) {
    if (result.coverage === 'aligned') {
      // Never release a replacement guard, or use a partial list to
      // infer absence. A subsequent press still scans the live rows.
      if (verifyAbsentFor) {
        pendingEdits(id).delete(videoId);
        return { status: 'absent' };
      }
      // An already open Music tab may predate the extension update.
      pending.nonce ??= crypto.randomUUID();
      pending.since ??= ticks();
      return { status, staleSave: true, saveId: pending.nonce, ageMs: ticks() - pending.since };
    }
    return { status, staleSave: true };
  }
  // A fresh temporary document has no local receipt. A trailing header
  // can change how long to wait, never which action the key offers.
  if (checkSaveCount && result?.staleSaveCount) return { status: 'unknown', staleSaveCount: true };
  // Keep short lists responsive when rows change in place. Only defer
  // expensive retries, never use a count as evidence of membership.
  const expensive = result?.trackRows >= 250 || result?.scanStopped === 'timeout';
  const shape = expensive && status === 'unknown' ? playlistShape() : undefined;
  if (result?.coverage === 'partial') {
    return { status: result.partialStatus ?? 'unknown', partial: true, shape,
      trackRows: result.trackRows, modelTracks: result.modelTracks };
  }
  return { status, tracks: snapshot, shape };
}

export function inspectMembership({ id, videoId, revision, change }) {
  if (!atPlaylist(id) ||
      !/^PL[\w-]{1,178}$/.test(id) || !/^[\w-]{11}$/.test(videoId) || !revision) return 'unknown';
  // Reloads can return pre-save rows even without a notification. Preserve
  // uncertainty for this specific request without treating it as a match.
  const pendingSave = change?.before === 'absent' && change.nonce;
  if (change && (pendingSave || change.confirmedSave || change.removedEntry) && !pendingEdits(id)?.has(videoId)) {
    expectPlaylistChange({ ...change, id, videoId });
  }
  const cached = window[membership];
  if (cached && cached.id === id && cached.revision === revision && cached.valid()) {
    return cached.lookup(videoId);
  }
  cached?.clear();
  let status = 'unknown';
  const result = inspectShelf(id, videoId, index => {
    const started = ticks();
    const lookup = video => membershipStatus(id, video, index.counts.get(video) || 0);
    status = lookup(videoId);
    // Recheck the empty state on every read.
    if (index.tracks.length) rememberIndex(id, revision, index, lookup, started);
  });
  return result?.partialStatus ?? status;
}

function rememberIndex(id, revision, index, lookup, started) {
  const valid = () => ticks() - started < indexLifetime && !observer.takeRecords().length &&
    matchesShelf(id, index);
  const clear = () => {
    observer.disconnect();
    clearTimeout(timer);
    window.removeEventListener('pagehide', clear);
    document.removeEventListener('yt-navigate-start', clear);
    if (window[membership]?.clear === clear) delete window[membership];
  };
  const observer = new MutationObserver(clear);
  observer.observe(index.shelf, { subtree: true, childList: true, attributes: true,
    attributeFilter: ['href', 'hidden', 'aria-hidden', 'inert', 'class', 'style'] });
  const timer = setTimeout(clear, indexLifetime);
  window.addEventListener('pagehide', clear);
  document.addEventListener('yt-navigate-start', clear);
  window[membership] = { id, revision, valid, lookup, clear };
}
