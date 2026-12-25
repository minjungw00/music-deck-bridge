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
  // Only titles supplied with their own player ID count as evidence. The
  // bar and the URL may each advance or repeat independently of playback.
  const TITLE_LIMIT = 8;
  function titleEvidence(id, observation) {
    if (!id) return;
    const raw = observation?.observedTitle;
    // A conflict must replace cached evidence. An absent reading must not.
    if (raw === null) return { id, title: null };
    const title = typeof raw === 'string' ? normalizeText(raw.replace(/\s+/g, ' ')) : '';
    if (title) return { id, title };
  }

  function retainTitle(titles, pair) {
    const next = [pair, ...titles.filter(entry => entry.id !== pair.id)];
    if (next.length > TITLE_LIMIT) {
      // Prefer keeping unresolved corrections through unrelated detours.
      const oldest = next.findLastIndex(entry => !entry.pending);
      next.splice(oldest > 0 ? oldest : TITLE_LIMIT, 1);
    }
    return next;
  }

  // A failed page read may coincide with the only observation of a new
  // title. If corrections overflowed, none of the older copy is trustworthy.
  function recoverEvidence(previous, missed) {
    let titlesById = missed.overflow ? [] : previous?.titlesById ?? [];
    let overflow = missed.overflow || previous?.overflow;
    for (const pair of missed.titlesById.toReversed()) {
      if (titlesById.length === TITLE_LIMIT && !titlesById.some(entry => entry.id === pair.id)) overflow = true;
      titlesById = retainTitle(titlesById, pair);
    }
    const sawApi = missed.candidate.sawApi || previous?.candidate?.sawApi === true;
    return { documentId: missed.documentId, phase: 'unreadable', confirmed: previous?.confirmed,
      candidate: { sawApi }, titlesById, overflow };
  }

  function classifyTrack(confirmed, { title, url, api }, known) {
    if (!title && !url && !api) return 'empty';
    if (url && api && url !== api) return 'conflicted';
    if (known?.title === null || (title && known && title !== known.title)) return 'conflicted';
    if (!title || !api) return confirmed ? 'unresolved' : 'observing';
    return known?.title ? 'confirmed' : 'unresolved';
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

  function resolveTrack(previous, snapshot, observation, nextEpoch) {
    const { title, artist, trackId: url } = normalizeTrackIdentity(snapshot);
    const api = normalizeTrackId(observation?.observedTrackId);
    const titles = previous?.titlesById ?? [];
    const known = titleEvidence(api, observation) ?? titles.find(entry => entry.id === api);
    const candidate = { title: snapshot?.trackConfirmed === false ? '' : title, url, api };
    const last = previous?.confirmed;
    const phase = classifyTrack(last, candidate, known);
    const titlesById = known ? retainTitle(titles, { ...known, pending: phase !== 'confirmed' }) : titles;
    const continuous = phase === 'confirmed' && previous?.phase === 'confirmed' &&
      last?.id === api && last.title === title;
    const same = continuous && last.artist === artist;
    // The first byline may arrive after confirmation. It can complete the
    // startup selection, but must still invalidate live inputs for the old key.
    const priorArtist = last?.artist || previous?.candidate?.artist;
    const prior = previous?.startupId;
    const id = url || api;
    const revoked = (last && !continuous) || (priorArtist && priorArtist !== artist) ||
      phase === 'conflicted' || previous?.phase === 'unreadable' ||
      prior === null || (prior && prior !== id);
    const startupId = revoked ? null : id;
    if (phase !== 'confirmed') {
      if (artist && !revoked) candidate.artist = artist;
      candidate.sawApi = !!api || previous?.candidate?.sawApi === true;
      return { phase, startupId, confirmed: last, candidate, titlesById };
    }
    const confirmed = { id: api, title, artist, epoch: same ? last.epoch : nextEpoch() };
    // Preserve only the direct transition from an empty credit to its
    // first value. Live commands still require the exact current epoch.
    if (same && last.beforeArtist) confirmed.beforeArtist = last.beforeArtist;
    else if (continuous && !last.artist && artist) confirmed.beforeArtist = last.epoch;
    return { phase, startupId, confirmed, titlesById };
  }

  // The isolated reader observes URL and label changes immediately.
  // The player API can also advance alone, even with identical labels and
  // no confirmed song. Carry that departure until the next document signal.
  function observedId(record) {
    return record?.phase === 'confirmed' ? record.confirmed.id : record?.candidate?.api;
  }
  function queueEpoch(snapshot, record) {
    const epoch = snapshot.queueEpoch;
    return epoch && record?.queue?.visible === epoch ? record.queue.epoch : epoch;
  }
  function bindQueue(previous, decision, snapshot, nextEpoch) {
    const visible = snapshot?.queueEpoch;
    if (!visible) return;
    const before = observedId(previous);
    const changed = before && before !== observedId(decision);
    const epoch = changed ? nextEpoch() : queueEpoch(snapshot, previous);
    if (epoch !== visible) decision.queue = { visible, epoch };
  }

  function projectTrack(decision, snapshot, observation) {
    if (snapshot?.queueEpoch) snapshot = { ...snapshot, queueEpoch: queueEpoch(snapshot, decision) };
    // Transport, volume and queue controls belong to the player. Only
    // confirmed identity may authorize ratings and saved-track restores.
    if (decision.phase === 'confirmed') {
      return { ...mergePlaybackObservation(snapshot, observation), trackEpoch: decision.confirmed.epoch };
    }
    const merged = mergePlaybackObservation(snapshot, observation, false);
    const { trackId, playerTrackId, retainedPlayerId, trackEpoch, ...live } = merged;
    // At startup a queue can already respond before Music identifies its
    // first song. Its observed modes can be displayed without a restore ID.
    const startup = decision.phase === 'observing' && !decision.candidate.sawApi && !decision.candidate.url;
    return { ...live, displayOnly: true, rating: null, ...(startup && { queueOnly: true }) };
  }

  // Only the extension's isolated world can access this copy. It survives
  // worker suspension and disappears with the document. An old injection
  // cannot seed a new document even if the browser reuses its tab ID.
  function pageGuard(pageId, record) {
    if (window.__MUSIC_DECK_BRIDGE_PAGE__ !== pageId) return null;
    if (record) {
      window.__MUSIC_DECK_BRIDGE_GUARD__ = record;
      return { saved: true };
    }
    // Only a matching page can explicitly report an empty guard.
    return { record: window.__MUSIC_DECK_BRIDGE_GUARD__ ?? null };
  }

  // Storage.session outlives a worker but stays off disk. A failed write
  // supersedes the old page copy until that page acknowledges a new one.
  function recoveryStore(session) {
    const key = tab => 'pendingTrackGuards.' + tab;
    async function read(tab) {
      const name = key(tab);
      return (await session.get(name))[name] ?? {};
    }
    async function update(tab, page, record) {
      const pages = await read(tab);
      if (record?.phase === 'unreadable') {
        // A partial read has no authority to replace either the page guard
        // or a complete recovery record from a failed write.
        const prior = pages[page];
        pages[page] = prior ? { ...prior, ...recoverEvidence(prior, record), phase: prior.phase } : record;
      } else if (record) {
        // Recovery data constrains a new decision. It cannot reauthorize
        // an input issued before the interruption.
        const { id, title, artist } = record.confirmed ?? {};
        pages[page] = { ...record, phase: 'unresolved', confirmed: id ? { id, title, artist } : null };
      } else delete pages[page];
      if (Object.keys(pages).length) await session.set({ [key(tab)]: pages });
      else await session.remove(key(tab));
    }
    return { read, update, remove: tab => session.remove(key(tab)) };
  }

  function createTrackMemory(scripting, tabs, session) {
    const entries = new Map(), latest = new Map();
    const recovery = session && recoveryStore(session);
    async function access(tabId, pageId, record) {
      const [result] = await scripting.executeScript({ target: { tabId, frameIds: [0] },
        world: 'ISOLATED', func: pageGuard, args: [pageId, record ?? null] });
      if (!result?.error) return record ? result?.result?.saved === true : result?.result?.record;
    }
    async function save(tabId, pageId, entry) {
      const { record } = entry;
      try {
        if (await access(tabId, pageId, record)) return true;
      } catch { /* The content script may still be reachable by message. */ }
      if (!tabs || entries.get(tabId) !== entry) return false;
      // Use the same isolated document copy so a new worker cannot read a
      // stale confirmation after an injection failure. Never replay a command.
      try {
        const reply = await tabs.sendMessage(tabId, { type: 'bridge-guard', pageId, record }, { frameId: 0 });
        return reply?.ok === true;
      } catch { return false; }
    }
    function current(entry, documentId) {
      const record = entry?.record;
      return record && record.documentId === documentId && record.phase !== 'unreadable' ? record : null;
    }
    let revision = 0, cleared = 0;
    async function observe(tabId, documentId, snapshot, started, observation) {
      // Register the observation before any read can yield.
      // Older work may contribute evidence, but cannot publish its target.
      if (started <= cleared || started <= (latest.get(tabId) ?? 0)) return null;
      latest.set(tabId, started);
      const pageId = snapshot?.pageId;
      const remember = scripting && pageId;
      let stored, interrupted;
      const initial = entries.get(tabId);
      if (remember && !current(initial, documentId)) {
        try {
          if (initial?.write) await initial.write;
          if (recovery) interrupted = (await recovery.read(tabId))[pageId];
          // Missed observations supplement the page. Only a failed write
          // leaves a complete replacement for its older contents.
          stored = interrupted && interrupted.phase !== 'unreadable' ? interrupted : await access(tabId, pageId);
        }
        catch { /* Missing results and rejected injections both require a later read. */ }
      }
      const entry = entries.get(tabId);
      if (started <= cleared || !latest.has(tabId) || started <= (entry?.revision ?? 0)) return null;
      const last = current(entry, documentId) ?? stored;
      let missed = interrupted?.phase === 'unreadable' ? interrupted : null;
      if (entry?.record.phase === 'unreadable' && entry.record.documentId === documentId) {
        missed = missed ? recoverEvidence(missed, entry.record) : entry.record;
      }
      if (remember && last === undefined) {
        // Supersede late responses without writing over the page's evidence.
        // The next observation retries the read, including on a returning tab.
        const id = normalizeTrackId(observation?.observedTrackId);
        const pair = titleEvidence(id, observation);
        const record = recoverEvidence(missed, { documentId, candidate: { sawApi: !!id },
          titlesById: pair ? [{ ...pair, pending: true }] : [] });
        const next = { record, revision: started, unsaved: true };
        entries.set(tabId, next);
        if (recovery) {
          next.write = (async () => {
            if (entry?.write) await entry.write;
            try {
              await recovery.update(tabId, pageId, record);
              next.recovering = true;
            } catch { /* Keep the missed evidence in memory until storage recovers. */ }
          })();
          await next.write;
          delete next.write;
        }
        return latest.get(tabId) === started ? projectTrack(record, snapshot, observation) : null;
      }
      let previous = last?.documentId === documentId ? last : null;
      if (missed) previous = recoverEvidence(previous, missed);
      const nextEpoch = () => root.crypto?.randomUUID?.() || String(started);
      const decision = resolveTrack(previous, snapshot, observation, nextEpoch);
      bindQueue(previous, decision, snapshot, nextEpoch);
      const record = { documentId, ...decision };
      const next = { record, revision: started, recovering: Boolean(interrupted) };
      entries.set(tabId, next);
      if (remember && (interrupted || entry?.unsaved || JSON.stringify(record) !== JSON.stringify(last))) {
        // Injections from a popup and a sync can finish out of order. Keep
        // the page's restart copy in the same order as the worker decisions.
        next.unsaved = true;
        next.write = (async () => {
          if (entry?.write) await entry.write;
          // Carry pending cleanup through superseded writes as well.
          if (entry?.record.documentId === documentId && entry?.recovering) next.recovering = true;
          if (entries.get(tabId) !== next) return;
          try {
            // A restart during cleanup will still read the session first.
            // Keep that copy current until the page has acknowledged it.
            if (next.recovering) await recovery.update(tabId, pageId, record);
            if (!await save(tabId, pageId, next)) {
              if (recovery && !next.recovering) {
                await recovery.update(tabId, pageId, record);
                next.recovering = true;
              }
              return;
            }
            if (next.recovering) await recovery.update(tabId, pageId, null);
            next.recovering = false;
            next.unsaved = false;
          } catch { /* Retry a failed session write or cleanup on the next observation. */ }
        })();
        await next.write;
        delete next.write;
      }
      if (latest.get(tabId) !== started) return null;
      return projectTrack(next.unsaved ? { phase: 'unresolved' } : decision, snapshot, observation);
    }
    async function remove(id) {
      const entry = entries.get(id);
      entries.delete(id);
      latest.delete(id);
      if (!recovery) return;
      if (entry?.write) await entry.write;
      try { await recovery.remove(id); }
      catch { /* The browser may already be shutting down. */ }
    }
    return { begin: () => ++revision, observe, remove,
      clear() { cleared = revision; entries.clear(); latest.clear(); },
      restoreStatus(tabId, trackId, artist, initialEpoch) {
        const entry = entries.get(tabId);
        return entry?.unsaved ? 'changed' : restoreStatus(entry?.record, trackId, artist, initialEpoch);
      },
      loadingUrl(id, page) {
        const entry = entries.get(id);
        const record = entry?.record;
        if (entry?.unsaved || record?.documentId !== page || !record?.candidate || !record.startupId) return '';
        return record.candidate.url;
      },
      pending: (id, page) => {
        const entry = entries.get(id);
        return entry && entry.record.documentId === page && (entry.unsaved || entry.record.phase !== 'confirmed');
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
  function mergePlaybackObservation(snapshot, observation, requireMatch = true) {
    if (!observation) return snapshot;
    const { observedTrackId, observedTitle, ...playback } = observation;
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
  const api = Object.freeze({ observedId, queueEpoch, normalizePlaylistId, normalizeTrackId, normalizeTrackIdentity, trackKey, knownTrackId, restorableTrackId, retainPlayerId, createTrackMemory, normalizeControlIssues,
    restoreArtist, artistStatus, restoreStatus, unreadableVolume, observedVolume, mergePlaybackObservation });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckTrackIdentity = api;
})(globalThis);
