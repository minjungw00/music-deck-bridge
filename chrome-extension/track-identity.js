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
  // A new URL can lead both the API and the player bar. Do not bind the
  // previous title to the destination, even when the API ID arrives first.
  function resolveTransition(previous, snapshot, observation) {
    const merged = mergePlaybackObservation(snapshot, observation);
    const url = normalizeTrackId(snapshot.trackId);
    const api = normalizeTrackId(observation?.observedTrackId);
    const priorId = knownTrackId(previous);
    const pending = previous?.pendingId;
    if (!merged) return { pendingId: url, state: null };
    // A cancelled navigation may remove the URL key or return to the
    // original URL. A missing API reading alone cannot resolve a conflict.
    const destination = url || (pending && (api || pending));
    const changed = destination && priorId && destination !== priorId;
    if (changed || pending) {
      const title = normalizeText(snapshot.title);
      const stale = changed && title === previous.title && title !== normalizeText(observation?.observedTitle);
      if (api !== destination || stale) return { pendingId: destination, state: null };
    }
    return { state: merged };
  }

  // Only the extension's isolated world can access this copy. It survives
  // worker suspension and disappears with the document. An old injection
  // cannot seed a new document even if the browser reuses its tab ID.
  function pageGuard(pageId, record) {
    if (window.__MUSIC_DECK_BRIDGE_PAGE__ !== pageId) return null;
    if (record) window.__MUSIC_DECK_BRIDGE_GUARD__ = record;
    return window.__MUSIC_DECK_BRIDGE_GUARD__ || null;
  }

  function createTrackMemory(readSaved, scripting) {
    const entries = new Map();
    async function access(tabId, pageId, record) {
      const [result] = await scripting.executeScript({ target: { tabId, frameIds: [0] },
        world: 'ISOLATED', func: pageGuard, args: [pageId, record ?? null] });
      return result?.result;
    }
    let revision = 0, cleared = 0;
    async function observe(tabId, documentId, snapshot, started, observation) {
      if (!snapshot?.title) return mergePlaybackObservation(snapshot, observation);
      const { pageId } = snapshot;
      const remember = scripting && pageId;
      let stored;
      if (remember && entries.get(tabId)?.record.documentId !== documentId) {
        try { stored = await access(tabId, pageId); }
        catch { return null; }
      }
      const saved = readSaved && pageId && !entries.has(tabId) && !stored && !knownTrackId(snapshot)
        ? await readSaved() : null;
      const entry = entries.get(tabId);
      const last = entry?.record.documentId === documentId ? entry?.record : stored;
      const previous = last ? (last.documentId === documentId ? last : null) :
        (pageId && saved?.pageId === pageId ? saved : null);
      const { state, pendingId } = resolveTransition(previous, snapshot, observation);
      const identity = state && retainPlayerId(normalizeTrackIdentity(state), previous);
      if (started > cleared && started > (entry?.revision ?? 0)) {
        const { title, artist, trackId, playerTrackId } = identity || previous || {};
        const record = { documentId, title, artist, trackId, playerTrackId, pendingId };
        const next = { record, revision: started };
        entries.set(tabId, next);
        if (remember && (entry?.unsaved || JSON.stringify(record) !== JSON.stringify(last))) {
          next.unsaved = true;
          try { next.unsaved = !await access(tabId, pageId, record); }
          catch { /* Navigation can remove the document after MAIN returns. */ }
        }
      }
      return identity?.retainedPlayerId ? { ...state, playerTrackId: identity.playerTrackId, retainedPlayerId: true } : state;
    }
    return { begin: () => ++revision, observe, remove: id => entries.delete(id),
      clear() { cleared = revision; entries.clear(); },
      pending: (id, page) => {
        const record = entries.get(id)?.record;
        return record?.documentId === page && !!record?.pendingId;
      } };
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
    const { observedTrackId, observedTitle, ...playback } = observation;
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
