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
  async function barKey(page, title) {
    const data = new TextEncoder().encode(JSON.stringify([page, title]));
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
    const steps = progress(previous?.progress, missed.progress);
    if (previous?.phase === 'unreadable') {
      return { ...missed, sawApi, titlesById, requiresTitle: [...pending], progress: steps };
    }
    const candidate = { ...previous?.candidate, sawApi };
    const barKeys = { ...previous?.barKeys };
    for (const id of missed.requiresTitle) delete barKeys[id];
    return { phase: 'unreadable', confirmed: previous?.confirmed, candidate, progress: steps,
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

  // The bar, URL and player can each advance several times before the
  // others catch up. Retain their independent observations until agreement.
  // Repetition and gaps cannot advance either side. The two ID sources
  // describe the same songs, so count an ID only once across both.
  function progress(previous, incoming) {
    const combine = key => [...new Set([...(previous?.[key] ?? []), ...incoming[key]].filter(Boolean))];
    return { ids: combine('ids'), labels: combine('labels') };
  }

  function transition(previous, { url, api }, labelKey) {
    const started = url || api || previous?.confirmed || previous?.progress?.ids.length;
    return progress(previous?.progress, { ids: [url, api], labels: started ? [labelKey] : [] });
  }

  function aligned(steps, previous, { title, api, url }, labelKey) {
    const last = previous?.confirmed;
    const ids = steps.ids.filter(id => id !== last?.id);
    const labels = steps.labels.filter(label => label !== last?.labelKey);
    // Existing evidence for another observed ID rules out a stale title
    // even if an extra placeholder made the number of changes look right.
    const others = ids.filter(id => id !== api).map(id => {
      const known = previous?.titlesById?.find(pair => pair.id === id);
      if (known) return known.title === title;
      const key = previous?.barKeys?.[id];
      return key ? key === labelKey : null;
    });
    if (others.includes(true)) return false;
    if (previous?.barKeys?.[api] === labelKey || ids.length === labels.length) return true;

    // Startup placeholders are not transitions. A single watch ID may
    // acquire its title, or a stable watch label may wait for the API.
    if (!last && url === api && steps.ids[0] === api && (ids.length === 1 || labels.length === 1)) return true;

    if (labels.length > ids.length) return false;
    // An earlier ID with independent title evidence can be ruled out
    // instead of treating its missing title as another pending change.
    return others.every(match => match === false);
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
    const steps = transition(previous, candidate, labelKey);
    const needsTitle = !known && (requiresTitle.includes(api) || !aligned(steps, previous, candidate, labelKey));
    const phase = classifyTrack(last, candidate, known, needsTitle, mismatch);
    if (known && priorKey) {
      barKeys = { ...barKeys };
      delete barKeys[api];
    } else if (!known && phase === 'confirmed' && !priorKey) {
      barKeys = { ...barKeys, [api]: labelKey };
    }
    const evidence = { ...rememberTitle(titlesById, requiresTitle, known, phase), barKeys };
    if (phase !== 'confirmed') {
      candidate.sawApi = !!api || previous?.candidate?.sawApi === true;
      return { phase, confirmed: last, candidate, progress: steps, ...evidence };
    }
    const same = previous?.phase === 'confirmed' && last?.id === api && last.title === title && last.artist === artist;
    const confirmed = { id: api, title, artist, labelKey, epoch: same ? last.epoch : nextEpoch() };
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
        const { id, title, artist, labelKey } = record.confirmed ?? {};
        pages[page] = { ...record, phase: 'unresolved', confirmed: id ? { id, title, artist, labelKey } : null };
      } else delete pages[page];
      if (Object.keys(pages).length) await session.set({ [key(tab)]: pages });
      else await session.remove(key(tab));
    }
    return { read, update, remove: tab => session.remove(key(tab)) };
  }

  function createTrackMemory(readSaved, scripting, tabs, session) {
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
      // Register the observation before any read or digest can yield.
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
      const saved = readSaved && pageId && !current(entries.get(tabId), documentId) &&
        (!remember || stored === null) && !knownTrackId(snapshot)
        ? await readSaved() : null;
      const id = normalizeTrackId(observation?.observedTrackId);
      const label = normalizeText(snapshot?.title);
      const cached = current(entries.get(tabId), documentId)?.confirmed;
      const page = pageId ?? documentId;
      let labelKey;
      if (label && snapshot?.trackConfirmed !== false) {
        labelKey = cached?.title === label && cached.labelKey || await barKey(page, label);
      }
      const savedKey = saved && saved.pageId === pageId && knownTrackId(saved) ? await barKey(page, saved.title) : null;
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
        const title = playerTitle(observation);
        const evidence = rememberTitle(missed?.titlesById ?? [], missed?.requiresTitle ?? [],
          id && title && { id, title }, 'unreadable');
        const steps = transition(missed, { api: id, url: normalizeTrackId(snapshot?.trackId) }, labelKey);
        const record = { documentId, phase: 'unreadable', sawApi: !!id || missed?.sawApi === true,
          progress: steps, ...evidence };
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
      // A stored identity is a constraint for the original document only.
      if (!previous && pageId && saved?.pageId === pageId && knownTrackId(saved)) {
        previous = { confirmed: { id: knownTrackId(saved), title: saved.title, artist: saved.artist, labelKey: savedKey } };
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
