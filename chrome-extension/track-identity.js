'use strict';
// Shared by the isolated content scripts, Chrome worker and Stream Deck bridge.
(function (root) {
  const normalizeTrackId = value => typeof value === 'string' && /^[\w-]{11}$/.test(value) ? value : '';
  const normalizePlaylistId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,180}$/.test(value) ? value : '';
  const normalizeText = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 180) : '';
  function normalizeTrackIdentity(state) {
    const trackId = normalizeTrackId(state?.trackId);
    const playlistId = normalizePlaylistId(state?.playlistId);
    const playerTrackId = !trackId && normalizeTrackId(state?.playerTrackId);
    return { title: normalizeText(state?.title), artist: normalizeText(state?.artist), trackId,
      ...(playerTrackId && { playerTrackId }), ...(playlistId && { playlistId }),
      ...(state?.displayOnly === true && { displayOnly: true }),
      ...(playerTrackId && state.retainedPlayerId === true && { retainedPlayerId: true }) };
  }
  // Snapshots are normalized at their boundary. Don't trim an already-clipped
  // title again: its last character can be a space used in existing wire keys.
  function trackKey({ title, artist, trackId }) {
    return trackId || JSON.stringify([title, artist]);
  }
  function knownTrackId(state) {
    if (state?.displayOnly) return '';
    return normalizeTrackId(state?.trackId) || normalizeTrackId(state?.playerTrackId);
  }
  function restorableTrackId(state) {
    return state?.displayOnly || state?.retainedPlayerId ? '' : knownTrackId(state) || normalizeTrackId(state?.key);
  }
  // Keep a known ID as a constraint across URL or playlist changes. Never
  // invent a URL key or carry a playlist over to the new observation.
  function retainPlayerId(state, previous) {
    if (!state?.title || state.displayOnly || state.trackId || state.playerTrackId) return state;
    const id = knownTrackId(previous);
    if (!id || state.title !== previous.title || state.artist !== previous.artist) return state;
    return { ...state, playerTrackId: id, retainedPlayerId: true };
  }
  // Sync and standalone popup reads overlap. Order them at the start of
  // each read, and keep only the last identity for each open document.
  function createTrackMemory(readSaved) {
    const entries = new Map();
    let revision = 0, cleared = 0;
    async function observe(tabId, documentId, identity, started, pageId) {
      // After a worker restart the content script still has its random
      // page ID. Never seed a different document from matching labels.
      const saved = readSaved && pageId && !entries.has(tabId) && !knownTrackId(identity) ? await readSaved() : null;
      const previous = entries.get(tabId);
      const fallback = previous ? (previous.documentId === documentId ? previous : null) :
        (pageId && saved?.pageId === pageId ? saved : null);
      const current = retainPlayerId(identity, fallback);
      if (started > cleared && started > (previous?.revision ?? 0)) {
        const { title, artist, trackId, playerTrackId } = current;
        entries.set(tabId, { documentId, title, artist, trackId, playerTrackId, revision: started });
      }
      return current;
    }
    return { begin: () => ++revision, observe, remove: id => entries.delete(id),
      clear() { cleared = revision; entries.clear(); } };
  }
  // Only live snapshots carry control availability. Ignore arbitrary page data
  // and keep a deterministic order for the registry's change signature.
  function normalizeControlIssues(issues, ratings = issues) {
    const result = {};
    for (const key of ['prev', 'next', 'toggle', 'mute', 'volume', 'repeat', 'shuffle', 'like', 'dislike']) {
      const source = key === 'like' || key === 'dislike' ? ratings : issues;
      const value = source?.[key];
      if (['hidden', 'disabled', 'missing', 'ambiguous'].includes(value)) result[key] = value;
    }
    return Object.keys(result).length ? { controlIssues: result } : {};
  }
  function unreadableVolume(issue) {
    // A disabled slider can still publish a valid percentage.
    return issue === 'ambiguous' || issue === 'hidden' || issue === 'missing';
  }
  function observedVolume(state) {
    return unreadableVolume(state.controlIssues?.volume) ? null : state.volume;
  }
  function mergePlaybackObservation(snapshot, observation) {
    if (!observation) return snapshot;
    const { observedTrackId, ...playback } = observation;
    const capturedId = normalizeTrackId(snapshot?.trackId);
    const playerId = normalizeTrackId(observedTrackId);
    if (capturedId && playerId && capturedId !== playerId) return null;
    const merged = { ...snapshot, ...playback };
    // The isolated reader can only reconstruct the URL or title key.
    // Keep the API ID separately so ratings can check both identities.
    if (!capturedId && playerId) merged.playerTrackId = playerId;
    delete merged.controlIssues;
    Object.assign(merged, normalizeControlIssues(playback.controlIssues, snapshot?.controlIssues ?? null));
    // The bar may have changed between the isolated slider read and MAIN's layout check.
    if (merged.volume != null) merged.volume = observedVolume(merged);
    return merged;
  }
  const api = Object.freeze({ normalizePlaylistId, normalizeTrackId, normalizeTrackIdentity, trackKey, knownTrackId, restorableTrackId, retainPlayerId, createTrackMemory, normalizeControlIssues,
    unreadableVolume, observedVolume, mergePlaybackObservation });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckTrackIdentity = api;
})(globalThis);
