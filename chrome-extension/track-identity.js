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
  // A confirmed bar title can rule out a different label for that ID.
  // Only a player title can corroborate an otherwise ambiguous change.
  const TITLE_LIMIT = 8;
  function playerTitle(observation) {
    const raw = observation?.observedTitle;
    return typeof raw === 'string' ? normalizeText(raw.replace(/\s+/g, ' ')) : '';
  }

  // A queue may never supply API titles. Keep a comparison value for each
  // accepted bar label independently of the bounded API title cache.
  async function barKey(page, id, title) {
    const data = new TextEncoder().encode(JSON.stringify([page, id, title]));
    const digest = await root.crypto.subtle.digest('SHA-256', data);
    return btoa(String.fromCharCode(...new Uint8Array(digest)));
  }

  function rememberTitle(titlesById, requiresTitle, pair, phase) {
    if (!pair) return { titlesById, requiresTitle };
    const { id } = pair;
    const pending = new Set(requiresTitle);
    if (phase === 'confirmed') pending.delete(id);
    else pending.add(id);
    const titles = retainTitle(titlesById, pending, pair);
    return { titlesById: titles, requiresTitle: [...pending] };
  }

  function retainTitle(titlesById, pending, pair) {
    const titles = [pair, ...titlesById.filter(entry => entry.id !== pair.id)];
    if (titles.length > TITLE_LIMIT) {
      const oldest = titles.findLastIndex(entry => !pending.has(entry.id));
      const [evicted] = titles.splice(oldest > 0 ? oldest : TITLE_LIMIT, 1);
      pending.add(evicted.id);
    }
    return titles;
  }

  // A failed read may coincide with the only observation of a new title.
  // Merge those observations into the recovered guard, oldest first.
  function recoverEvidence(previous, missed) {
    let titlesById = (previous?.titlesById ?? []).filter(entry => !missed.requiresTitle.includes(entry.id));
    const pending = new Set([...(previous?.requiresTitle ?? []), ...missed.requiresTitle]);
    for (const pair of missed.titlesById.toReversed()) {
      titlesById = retainTitle(titlesById, pending, pair);
    }
    const sawApi = missed.sawApi || previous?.sawApi === true || previous?.candidate?.sawApi === true;
    if (previous?.phase === 'unreadable') {
      return { ...previous, ...missed, sawApi, titlesById, requiresTitle: [...pending] };
    }
    const candidate = { ...previous?.candidate, sawApi };
    if (missed.crossing) {
      const pair = titlesById.find(entry => entry.id === missed.crossing.api);
      const pending = pendingLabel(previous, missed.crossing, pair);
      if (pending) candidate.pendingLabel = pending;
    }
    const barKeys = { ...previous?.barKeys };
    for (const id of missed.requiresTitle) delete barKeys[id];
    return { phase: 'unreadable', confirmed: previous?.confirmed, candidate,
      titlesById, requiresTitle: [...pending], barKeys };
  }

  // Title, location and player data can change in any order. Compare each
  // observation to the last accepted pair, never to the last partial read.
  function classifyTrack(confirmed, { title, url, api }, pair, needsTitle, barMismatch) {
    if (!title && !url && !api) return 'empty';
    if (url && api && url !== api) return 'conflicted';
    if (title && pair && title !== pair.title) return 'conflicted';
    if (!title || !api) return confirmed ? 'unresolved' : 'observing';
    if (barMismatch) return 'transitioning';
    if (needsTitle && !pair) return 'unresolved';
    if (confirmed && !pair) {
      const newId = api !== confirmed.id;
      const newTitle = title !== confirmed.title;
      // Without a player title, a change on just one side is ambiguous.
      if (newId !== newTitle) return newId ? 'unresolved' : 'transitioning';
    }
    return 'confirmed';
  }

  // A title seen while the URL and player are catching up can rule out
  // a second skip. It never confirms a song or enters the title history.
  function pendingLabel(previous, { title, url, api }, known, barMismatch) {
    const pending = previous?.candidate?.pendingLabel;
    if (!title || pending?.title === title) return pending;
    const last = previous?.confirmed;
    if (title === last?.title) return pending;
    const ids = new Set([url, api].filter(id => id && id !== last?.id));
    if (ids.size !== 1) return;
    const [id] = ids;
    if (id === api && (barMismatch || (known && known.title !== title))) return;
    return { id, title };
  }

  function resolveTrack(previous, snapshot, observation, labelKey, nextEpoch) {
    const { title, artist, trackId: url } = normalizeTrackIdentity(snapshot);
    const api = normalizeTrackId(observation?.observedTrackId);
    const { titlesById = [], requiresTitle = [] } = previous ?? {};
    const direct = playerTitle(observation);
    const known = api && (direct ? { id: api, title: direct } : titlesById.find(entry => entry.id === api));
    const candidate = { title: snapshot?.trackConfirmed === false ? '' : title, url, api };
    const last = previous?.confirmed;
    let barKeys = previous?.barKeys ?? {};
    const priorKey = barKeys[api];
    const mismatch = !known && priorKey && priorKey !== labelKey;
    const pending = pendingLabel(previous, candidate, known, mismatch);
    const skipped = pending?.title === candidate.title && pending.id !== api;
    const phase = classifyTrack(last, candidate, known, requiresTitle.includes(api) || skipped, mismatch);
    if (known && priorKey) {
      barKeys = { ...barKeys };
      delete barKeys[api];
    } else if (!known && phase === 'confirmed' && !priorKey) {
      barKeys = { ...barKeys, [api]: labelKey };
    }
    const evidence = { ...rememberTitle(titlesById, requiresTitle, known, phase), barKeys };
    if (phase !== 'confirmed') {
      if (pending) candidate.pendingLabel = pending;
      candidate.sawApi = !!api || previous?.candidate?.sawApi === true;
      return { phase, confirmed: last, candidate, ...evidence };
    }
    const same = previous?.phase === 'confirmed' && last?.id === api && last.title === title && last.artist === artist;
    const confirmed = { id: api, title, artist, epoch: same ? last.epoch : nextEpoch() };
    return { phase, confirmed, ...evidence };
  }

  function projectTrack(decision, snapshot, observation) {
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

  function createTrackMemory(readSaved, scripting, tabs, session) {
    const entries = new Map();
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
      const saved = readSaved && pageId && !current(entries.get(tabId), documentId) &&
        (!remember || stored === null) && !knownTrackId(snapshot)
        ? await readSaved() : null;
      const id = normalizeTrackId(observation?.observedTrackId);
      const label = normalizeText(snapshot?.title);
      const cached = current(entries.get(tabId), documentId);
      let labelKey;
      if (id && label && !playerTitle(observation) && snapshot?.trackConfirmed !== false) {
        // The last confirmed pair already has an exact title to compare.
        if (cached?.confirmed?.id === id && cached.barKeys?.[id]) {
          if (cached.confirmed.title === label) labelKey = cached.barKeys[id];
        } else {
          labelKey = await barKey(pageId ?? documentId, id, label);
        }
      }
      const entry = entries.get(tabId);
      if (started <= cleared || started <= (entry?.revision ?? 0)) return null;
      const last = current(entry, documentId) ?? stored;
      let missed = interrupted?.phase === 'unreadable' ? interrupted : null;
      if (entry?.record.phase === 'unreadable' && entry.record.documentId === documentId) {
        missed = missed ? recoverEvidence(missed, entry.record) : entry.record;
      }
      if (remember && last === undefined) {
        // Supersede late responses without writing over the page's evidence.
        // The next observation retries the read, including on a returning tab.
        const title = playerTitle(observation);
        const evidence = rememberTitle(missed?.titlesById ?? [], missed?.requiresTitle ?? [],
          id && title && { id, title }, 'unreadable');
        // Resolve discrepant IDs against the last confirmation only once
        // the page is readable again. Never infer a bar title from a gap.
        const url = normalizeTrackId(snapshot?.trackId);
        const crossing = label && snapshot?.trackConfirmed !== false && url && url !== id
          ? { title: label, url, api: id } : missed?.crossing;
        const record = { documentId, phase: 'unreadable', sawApi: !!id || missed?.sawApi === true,
          ...(crossing && { crossing }), ...evidence };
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
        return entries.get(tabId) === next ? projectTrack(record, snapshot, observation) : null;
      }
      let previous = last?.documentId === documentId ? last : null;
      // A stored identity is a constraint for the original document only.
      if (!previous && pageId && saved?.pageId === pageId && knownTrackId(saved)) {
        previous = { confirmed: { id: knownTrackId(saved), title: saved.title, artist: saved.artist } };
      }
      if (missed) previous = recoverEvidence(previous, missed);
      const decision = resolveTrack(previous, snapshot, observation, labelKey,
        () => root.crypto?.randomUUID?.() || String(started));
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
      if (entries.get(tabId) !== next) return null;
      return projectTrack(next.unsaved ? { phase: 'unresolved' } : decision, snapshot, observation);
    }
    async function remove(id) {
      const entry = entries.get(id);
      entries.delete(id);
      if (!recovery) return;
      if (entry?.write) await entry.write;
      try { await recovery.remove(id); }
      catch { /* The browser may already be shutting down. */ }
    }
    return { begin: () => ++revision, observe, remove,
      clear() { cleared = revision; entries.clear(); },
      loadingUrl(id, page) {
        const entry = entries.get(id);
        const record = entry?.record;
        if (entry?.unsaved || record?.documentId !== page || record?.phase !== 'observing') return '';
        return record.candidate.sawApi ? '' : record.candidate.url;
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
  const api = Object.freeze({ normalizePlaylistId, normalizeTrackId, normalizeTrackIdentity, trackKey, knownTrackId, restorableTrackId, retainPlayerId, createTrackMemory, normalizeControlIssues,
    unreadableVolume, observedVolume, mergePlaybackObservation });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckTrackIdentity = api;
})(globalThis);
