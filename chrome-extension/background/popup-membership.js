'use strict';
(function (root) {
  const { playlistPolicy } = root.MusicDeckCommandPolicy;
  const { normalizeTrackId } = root.MusicDeckTrackIdentity;
  const lifetime = 5 * 60 * 1000;
  const maxLists = 8;
  const partialGrace = 1000;
  const lookupMs = playlistPolicy.timing({ mode: 'membership', temporaryTab: true }).dispatchMs;

  // Each panel owns its indexes. Track lists never go to the popup.
  // Open tabs always take precedence over a snapshot of a closed list.
  function create({ chrome, tabs, busy, wait, publishMembership, onRecheck, now = () => performance.now() }) {
    const panels = new Map();
    let pending = Promise.resolve(), generation = 0;

    function forget(cache, id) {
      clearTimeout(cache.get(id)?.timer);
      cache.delete(id);
    }
    function clear(cache) {
      for (const id of cache.keys()) forget(cache, id);
    }
    function remember(cache, id, tracks) {
      if (!Array.isArray(tracks) || tracks.length > 5000 || !tracks.every(normalizeTrackId)) return;
      const counts = new Map();
      for (const key of tracks) counts.set(key, (counts.get(key) || 0) + 1);
      if (cache.size >= maxLists) forget(cache, cache.keys().next().value);
      const timer = setTimeout(() => cache.delete(id), lifetime);
      cache.set(id, { counts, timer, expires: now() + lifetime });
    }

    async function read(cache, id, videoId, current, command, job) {
      if (!current()) return;
      const cached = () => {
        const item = cache?.get(id);
        if (!item || now() >= item.expires) return;
        const count = item.counts.get(videoId) || 0;
        return { cached: true, status: !count ? 'absent' : count === 1 ? 'present' : 'duplicate' };
      };
      const execution = command
        ? { ...command, cached, allowed: confirm => current() && command.allowed(confirm) }
        : { allowed: current, budget: { current: now }, deadline: now() + lookupMs, cached };
      const clock = execution.budget.current;
      async function inspect(tabId, options) {
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId, frameIds: [0] }, world: 'MAIN', func: root.MusicDeckPageControls.playerPlayback,
          args: [{ type: 'popup-membership', id, videoId, ...options }],
        });
        return frame?.result;
      }

      async function verifySave(tabId, end, { saveId, ageMs }) {
        const fresh = () => tabs.withPopupList(id, execution, scan, { tabId, end });
        const first = await fresh();
        if (first?.status !== 'absent') return first;
        // A single negative can still be the pre-save list. Only after
        // the guard interval can two independently loaded copies and the
        // same original document agree that the song is now absent.
        if (!current() || clock() >= end) return;
        if (!saveId || !Number.isFinite(ageMs) || ageMs < playlistPolicy.editGuardMs) {
          execution.reportIssue?.('incomplete');
          return;
        }
        const second = await fresh();
        if (second?.status !== 'absent') return second;
        const stillOpen = async () => current() && clock() < end && await tabs.playlistTab(id) === tabId &&
          await execution.allowed(true) && current() && clock() < end;
        if (!await stillOpen()) return;
        const final = await inspect(tabId, { verifyAbsentFor: saveId });
        if (await stillOpen()) return { status: playlistPolicy.readStatus(final?.status) };
      }

      async function scan({ tabId, valid, end, temporary, matchesPair }) {
        if (cache) forget(cache, id);
        const matches = matchesPair || (async () => await tabs.playlistTab(id, execution.reportIssue) === tabId);
        const includeTracks = !!cache && !matchesPair;
        let progress, shape, nextScan = 0, headerUntil;
        while (current() && valid() && clock() < end) {
          if (!await matches() || !current()) return;
          if (tabs.isRefreshing(tabId)) { await wait(250); continue; }
          // Even with identical counts, re-read the rows at least once
          // per grace period and on the final attempt before the deadline.
          const skipShape = clock() < Math.min(nextScan, progress?.until ?? end, end - 250) ? shape : undefined;
          const checkSaveCount = temporary && !matchesPair && !!job.waiting;
          const result = await inspect(tabId, { includeTracks, skipShape, checkSaveCount });
          // A persistent Deck tab can still have stale rows after both
          // automatic reloads. Never open another copy from a temporary read.
          if (!temporary && !matchesPair && result?.staleSave && current() && clock() < end) {
            return verifySave(tabId, end, result);
          }
          if (result?.unchanged) { await wait(250); continue; }
          shape = result?.shape;
          nextScan = clock() + partialGrace;
          // The row can arrive before Music updates the total. Give the
          // header a chance to settle, then let the already queued reader
          // use a fresh document. This scan supplies no membership evidence.
          if (checkSaveCount && result?.staleSaveCount) {
            headerUntil ??= nextScan;
            if (clock() >= headerUntil && job.waiting()) return;
          } else headerUntil = undefined;
          // Music can publish the total before the rows. Allow a short
          // pause between batches, bounded by the original tab deadline.
          if (result?.partial && result.status !== 'duplicate') {
            const time = clock();
            if (!progress || result.trackRows > progress.rows || result.modelTracks > progress.model) {
              progress = { rows: result.trackRows, model: result.modelTracks, until: time + partialGrace };
            }
            if (time < progress.until && time + 250 < end) {
              await wait(250);
              continue;
            }
          }
          if (result?.partial || (result && result.status !== 'unknown')) {
            if (!await matches() || !valid() || !current()) return;
            const status = playlistPolicy.readStatus(result.status, result.partial ? 'absent' : undefined);
            if (status === 'unknown') execution.reportIssue?.('incomplete');
            if (includeTracks && !result.partial) remember(cache, id, result.tracks);
            return { status };
          }
          await wait(250);
        }
        if (current() && valid()) execution.reportIssue?.('incomplete');
      }
      return tabs.withPopupList(id, execution, scan);
    }

    // One temporary list at a time. A simultaneous Deck and popup check
    // may share a fresh result for the exact player, song and destination.
    let queued;
    function enqueue(cache, query, current, command) {
      const { id, videoId } = query;
      const key = query.trackEpoch && playlistPolicy.membershipKey(query);
      const previous = queued;
      const job = { key, deck: Boolean(command), afterSave: query.before === 'absent' };
      const paired = key && previous?.key === key && previous.deck !== job.deck;
      if (paired && (previous.afterSave || job.afterSave)) {
        previous.waiting = () => current() && (!command || command.budget.current() < tabs.loadDeadline(command.deadline));
      }
      queued = job;
      pending = pending.then(async result => {
        if (!current()) return;
        if (paired && !result?.cached && playlistPolicy.observedMembership(result?.status)) return result;
        if (command && !await command.allowed(true)) return;
        const fresh = await read(cache, id, videoId, current, command, job);
        return current() ? fresh : undefined;
      }).catch(() => null).finally(() => { if (queued === job) queued = undefined; });
      return pending;
    }

    chrome.runtime.onConnect.addListener(port => {
      if (port.name !== 'popup-membership' || port.sender?.tab ||
          port.sender?.url !== chrome.runtime.getURL('popup.html')) return;
      const cache = new Map();
      panels.set(port, cache);
      let latest = 0;
      port.onDisconnect.addListener(() => {
        latest++;
        clear(cache);
        panels.delete(port);
      });
      port.onMessage.addListener(message => {
        const issued = ++latest, version = generation;
        const { id, videoId, seq, playerId, trackEpoch } = message || {};
        if (!Number.isSafeInteger(seq) || !playlistPolicy.validDestination(id) || !normalizeTrackId(videoId)) return;
        const current = () => issued === latest && version === generation && !busy();
        // Serialize even across panel reopenings. A manual command waits only
        // for the cancelled read to release its tab, never for a full scan.
        // Never reuse or cache the pre-edit rows between verification attempts.
        const retry = playlistPolicy.definiteMembership(message.before);
        const started = now();
        void enqueue(retry ? null : cache, message, current).then(result => {
          // A preempted read has no result. Leave its row eligible for resume.
          if (!current()) return;
          const status = playlistPolicy.readStatus(result?.status, retry ? message.before : undefined);
          if (retry) onRecheck?.(message, status, now() - started);
          if (!result?.cached && status !== 'unknown') publishMembership?.({ playerId, trackEpoch, videoId, id, status });
          try { port.postMessage({ seq, status }); } catch { /* closed */ }
        });
      });
    });
    return {
      async readDeck(query, execution) {
        const version = generation;
        const current = () => version === generation && !busy() && execution.budget.current() < execution.deadline;
        const result = await enqueue(null, query, current, execution);
        return current() ? playlistPolicy.readStatus(result?.status) : 'unknown';
      },
      observe(update) {
        if (!playlistPolicy.observedMembership(update.status)) return;
        for (const [port, cache] of panels) {
          forget(cache, update.id);
          try { port.postMessage({ update }); } catch { /* closed */ }
        }
      },
      pause(request) {
        generation++;
        for (const cache of panels.values()) {
          if (request.mode === 'choose') clear(cache);
          else if (playlistPolicy.edits(request.mode)) forget(cache, request.id);
        }
        return pending;
      },
      resume(id, receipt) {
        for (const port of panels.keys()) {
          try { port.postMessage({ resume: true, id, ...(receipt && { receipt }) }); } catch { /* closed */ }
        }
      },
    };
  }
  root.MusicDeckPopupMembership = Object.freeze({ create });
})(globalThis);
