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
  // A newer observation may fill an empty credit but cannot replace one
  // captured by the sender or a preceding request for this selection.
  function restoreArtist(input, saved, prior) {
    let captured = input.savedArtist;
    if (!normalizeTrackId(input.trackKey)) {
      let labels;
      try { labels = JSON.parse(input.trackKey); } catch { return null; }
      if (!Array.isArray(labels) || labels.length !== 2 || labels[0] !== saved.title ||
          typeof labels[1] !== 'string' || (captured && labels[1] && captured !== labels[1])) return null;
      captured ||= labels[1];
    }
    const expected = captured || prior || saved.artist || '';
    if (typeof expected !== 'string' || expected.length > 180 ||
        (prior && prior !== expected) || (saved.artist && saved.artist !== expected)) return null;
    return expected;
  }

  function artistStatus(expected, actual) {
    if (!expected || expected === actual) return 'ready';
    return actual ? 'changed' : 'waiting';
  }

  // A new document starts at its first song. A saved input finding an
  // already open player starts at that observation, including after a skip.
  function restoreStatus(record, id, artist, initialEpoch) {
    if (!id || !record) return 'changed';
    const confirmed = record.phase === 'confirmed';
    if (initialEpoch) {
      if (!confirmed || (initialEpoch !== record.confirmed.epoch &&
          initialEpoch !== record.confirmed.beforeArtist)) return 'changed';
    } else if (record.startupId == null || (record.startupId && record.startupId !== id)) return 'changed';
    const status = artistStatus(artist, (confirmed ? record.confirmed : record.candidate)?.artist);
    if (status === 'changed' || (confirmed && record.confirmed.id !== id)) return 'changed';
    return confirmed ? status : 'waiting';
  }

  function observedId(record) {
    return record?.phase === 'confirmed' ? record.confirmed.id : record?.candidate?.api;
  }

  // Only live snapshots carry control availability. Ignore arbitrary page data
  // and keep a deterministic order for the registry's change signature.
  function controlIssue(value) {
    return ['hidden', 'disabled', 'missing', 'ambiguous'].includes(value) ? value : undefined;
  }
  function normalizeControlIssues(issues, ratings = issues) {
    const result = {};
    for (const key of ['prev', 'next', 'toggle', 'mute', 'volume', 'repeat', 'shuffle', 'like', 'dislike']) {
      const source = key === 'like' || key === 'dislike' ? ratings : issues;
      const value = controlIssue(source?.[key]);
      if (value) result[key] = value;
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
  function mergePlaybackObservation(snapshot, observation, requireMatch = true) {
    if (!observation) return snapshot;
    const { observedTrackId, observedTitle, handlerRating, ...playback } = observation;
    const capturedId = normalizeTrackId(snapshot?.trackId);
    const playerId = normalizeTrackId(observedTrackId);
    if (requireMatch && capturedId && playerId && capturedId !== playerId) return null;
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
  const api = Object.freeze({ observedId, normalizePlaylistId, normalizeTrackId, normalizeTrackIdentity, trackKey, knownTrackId, restorableTrackId, retainPlayerId, normalizeText, controlIssue, normalizeControlIssues,
    restoreArtist, artistStatus, restoreStatus, unreadableVolume, observedVolume, mergePlaybackObservation });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckTrackIdentity = api;
})(globalThis);
