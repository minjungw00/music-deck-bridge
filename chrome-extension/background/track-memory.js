'use strict';
// Worker-only continuity for live ratings and saved-song restoration.
(function (root) {
  const { normalizeText, normalizeTrackId, normalizeTrackIdentity, mergePlaybackObservation, restoreStatus } =
    typeof module === 'object' && module.exports ? require('../track-identity.js') : root.MusicDeckTrackIdentity;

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

  function resolveTrack(previous, snapshot, observation, nextEpoch) {
    const { title, artist, trackId: url } = normalizeTrackIdentity(snapshot);
    const api = normalizeTrackId(observation?.observedTrackId);
    const titles = previous?.titlesById ?? [];
    const known = titleEvidence(api, observation) ?? titles.find(entry => entry.id === api);
    const visible = snapshot?.trackConfirmed === false ? '' : title;
    const last = previous?.confirmed;
    const phase = classifyTrack(last, { title: visible, url, api }, known);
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
      const candidate = { url, api, sawApi: !!api || previous?.candidate?.sawApi === true };
      if (artist && !revoked) candidate.artist = artist;
      return { phase, startupId, confirmed: last, candidate, titlesById };
    }
    const confirmed = { id: api, title, artist, epoch: same ? last.epoch : nextEpoch() };
    // Preserve only the direct transition from an empty credit to its
    // first value. Live commands still require the exact current epoch.
    if (same && last.beforeArtist) confirmed.beforeArtist = last.beforeArtist;
    else if (continuous && !last.artist && artist) confirmed.beforeArtist = last.epoch;
    return { phase, startupId, confirmed, titlesById };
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
    // Only the first read after a worker restart or an interrupted read
    // needs the session and page copies. An explicit null is an empty page.
    async function load(tabId, pageId, entry) {
      let interrupted;
      try {
        if (entry?.write) await entry.write;
        if (recovery) interrupted = (await recovery.read(tabId))[pageId];
        const stored = interrupted && interrupted.phase !== 'unreadable' ? interrupted : await access(tabId, pageId);
        return { stored, interrupted };
      } catch { return { interrupted }; }
    }

    // A partial observation can revoke stale evidence but cannot authorize
    // a command. Do not overwrite a page that could not be read.
    function missedReading(documentId, missed, observation) {
      const id = normalizeTrackId(observation?.observedTrackId);
      const pair = titleEvidence(id, observation);
      return recoverEvidence(missed, { documentId, candidate: { sawApi: !!id },
        titlesById: pair ? [{ ...pair, pending: true }] : [] });
    }

    async function persist(tabId, pageId, entry, next) {
      const { record } = next;
      if (entry?.write) await entry.write;
      try {
        if (record.phase === 'unreadable') {
          await recovery.update(tabId, pageId, record);
          next.recovering = true;
          return;
        }
        // A superseding write inherits responsibility for clearing the
        // session copy once the page has acknowledged the new record.
        if (entry?.record.documentId === record.documentId && entry?.recovering) next.recovering = true;
        if (entries.get(tabId) !== next) return;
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
      } catch { /* Keep the in-memory record and retry on the next observation. */ }
    }

    let revision = 0, cleared = 0;
    async function observe(tabId, documentId, snapshot, started, observation) {
      // Older work may contribute evidence, but cannot publish its target.
      if (started <= cleared || started <= (latest.get(tabId) ?? 0)) return null;
      latest.set(tabId, started);
      const pageId = snapshot?.pageId;
      const remember = scripting && pageId;
      const initial = entries.get(tabId);
      const { stored, interrupted } = remember && !current(initial, documentId)
        ? await load(tabId, pageId, initial) : {};
      const entry = entries.get(tabId);
      if (started <= cleared || !latest.has(tabId) || started <= (entry?.revision ?? 0)) return null;
      const last = current(entry, documentId) ?? stored;
      let missed = interrupted?.phase === 'unreadable' ? interrupted : null;
      if (entry?.record.phase === 'unreadable' && entry.record.documentId === documentId) {
        missed = missed ? recoverEvidence(missed, entry.record) : entry.record;
      }

      const unreadable = remember && last === undefined;
      let record;
      if (unreadable) {
        record = missedReading(documentId, missed, observation);
      } else {
        const previous = last?.documentId === documentId ? last : null;
        const evidence = missed ? recoverEvidence(previous, missed) : previous;
        const nextEpoch = () => root.crypto?.randomUUID?.() || String(started);
        record = { documentId, ...resolveTrack(evidence, snapshot, observation, nextEpoch) };
      }

      const next = { record, revision: started, recovering: Boolean(interrupted), unsaved: Boolean(unreadable) };
      entries.set(tabId, next);
      const needsWrite = unreadable ? recovery : remember &&
        (interrupted || entry?.unsaved || JSON.stringify(record) !== JSON.stringify(last));
      if (needsWrite) {
        next.unsaved = true;
        next.write = persist(tabId, pageId, entry, next);
        await next.write;
        delete next.write;
      }
      if (latest.get(tabId) !== started) return null;
      return projectTrack(next.unsaved ? { phase: 'unresolved' } : record, snapshot, observation);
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

  const api = Object.freeze({ create: createTrackMemory });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckTrackMemory = api;
})(globalThis);
