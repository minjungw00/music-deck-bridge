'use strict';
(function (root) {
  const { playlistPolicy } = root.MusicDeckCommandPolicy;
  const { normalizeTrackId } = root.MusicDeckTrackIdentity;
  const lifetime = 5 * 60 * 1000;
  const maxLists = 8;
  const pollingMs = 250;
  const renderGraceMs = 1000;
  const lookupMs = playlistPolicy.timing({ mode: 'membership', temporaryTab: true }).dispatchMs;

  // Each panel owns its indexes. Track lists never go to the popup.
  // Open tabs always take precedence over a snapshot of a closed list.
  function createPanelCache(now) {
    const lists = new Map();
    function lookup(id, videoId) {
      const item = lists.get(id);
      if (!item || now() >= item.expires) return;
      const count = item.counts.get(videoId) || 0;
      return { cached: true, status: !count ? 'absent' : count === 1 ? 'present' : 'duplicate' };
    }
    function forget(id) {
      clearTimeout(lists.get(id)?.timer);
      lists.delete(id);
    }
    function clear() {
      for (const id of lists.keys()) forget(id);
    }
    function remember(id, tracks) {
      if (!Array.isArray(tracks) || tracks.length > 5000 || !tracks.every(normalizeTrackId)) return;
      const counts = new Map();
      for (const key of tracks) counts.set(key, (counts.get(key) || 0) + 1);
      if (lists.size >= maxLists) forget(lists.keys().next().value);
      const timer = setTimeout(() => lists.delete(id), lifetime);
      lists.set(id, { counts, timer, expires: now() + lifetime });
    }
    return { lookup, remember, forget, clear };
  }

  // A schedule belongs to one document. It decides when to inspect again,
  // never whether an observation is safe to display or use for an edit.
  function createScanSchedule(clock, end) {
    let progress, shape, nextScan = 0, headerUntil;
    function skipShape() {
      // Re-read identical rows at least once per grace period and on
      // the final attempt, even for a large playlist.
      if (clock() < Math.min(nextScan, progress?.until ?? end, end - pollingMs)) return shape;
    }
    function after(result, waiting) {
      if (result?.unchanged) return 'wait';
      shape = result?.shape;
      nextScan = clock() + renderGraceMs;
      // Count from the first mismatch, even if the second reader arrives
      // later. Only yield while that reader can still load a fresh copy.
      if (result?.staleSaveCount) {
        headerUntil ??= nextScan;
        if (clock() >= headerUntil && waiting && waiting()) return 'yield';
      } else headerUntil = undefined;

      // Total ahead of the rows: allow another batch to render. Only
      // actual progress renews the grace period within this deadline.
      if (result?.partial && result.status !== 'duplicate') {
        const time = clock();
        if (!progress || result.trackRows > progress.rows || result.modelTracks > progress.model) {
          progress = { rows: result.trackRows, model: result.modelTracks, until: time + renderGraceMs };
        }
        if (time < progress.until && time + pollingMs < end) return 'wait';
      }
      return result && (result.partial || result.status !== 'unknown') ? 'finish' : 'wait';
    }
    return { skipShape, after };
  }

  function create({ chrome, tabs, busy, wait, publishMembership, onRecheck, openAfter, now = () => performance.now() }) {
    const panels = new Map();
    let pending = Promise.resolve(), generation = 0;

    async function read(job) {
      const { id, videoId, cache, current, command } = job;
      if (!current()) return;
      const cached = () => cache?.lookup(id, videoId);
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
        cache?.forget(id);
        const matches = matchesPair || (async () => await tabs.playlistTab(id, execution.reportIssue) === tabId);
        const includeTracks = !!cache && !matchesPair;
        const schedule = createScanSchedule(clock, end);
        while (current() && valid() && clock() < end) {
          if (!await matches() || !current()) return;
          if (tabs.isRefreshing(tabId)) { await wait(pollingMs); continue; }
          const checkSaveCount = temporary && !matchesPair && (job.afterSave || !!job.waiting);
          const result = await inspect(tabId, { includeTracks, skipShape: schedule.skipShape(), checkSaveCount });
          // A persistent Deck tab can still have stale rows after both
          // automatic reloads. Never open another copy from a temporary read.
          if (!temporary && !matchesPair && result?.staleSave && current() && clock() < end) {
            return verifySave(tabId, end, result);
          }
          const step = schedule.after(result, checkSaveCount && job.waiting);
          if (step === 'yield') return;
          if (step === 'wait') { await wait(pollingMs); continue; }
          if (!await matches() || !valid() || !current()) return;
          const status = playlistPolicy.readStatus(result.status, result.partial ? 'absent' : undefined);
          if (status === 'unknown') execution.reportIssue?.('incomplete');
          if (includeTracks && !result.partial) cache.remember(id, result.tracks);
          return { status };
        }
        if (current() && valid()) execution.reportIssue?.('incomplete');
      }
      return tabs.withPopupList(id, execution, scan);
    }

    // One temporary list at a time. A simultaneous Deck and popup check
    // may share a fresh result for the exact player, song and destination.
    let queued;
    async function enqueue(cache, query, current, command) {
      const key = query.trackEpoch && playlistPolicy.membershipKey(query);
      // Wait outside the queue. A manual command can interrupt immediately
      // and open lists remain eligible for the normal early check.
      const earliest = key && openAfter?.(key);
      if (earliest > now() && await tabs.playlistTab(query.id) == null) {
        await wait(Math.max(0, earliest - now()));
      }
      if (!current()) return;
      const previous = queued;
      const job = { key, id: query.id, videoId: query.videoId, cache, current, command, afterSave: query.before === 'absent' };
      const paired = key && previous?.key === key && Boolean(previous.command) !== Boolean(command);
      if (paired && (previous.afterSave || job.afterSave)) {
        previous.waiting = () => current() && (!command || command.budget.current() < tabs.loadDeadline(command.deadline));
      }
      queued = job;
      pending = pending.then(async result => {
        if (!current()) return;
        if (paired && !result?.cached && playlistPolicy.observedMembership(result?.status)) return result;
        if (command && !await command.allowed(true)) return;
        const fresh = await read(job);
        return current() ? fresh : undefined;
      }).catch(() => null).finally(() => { if (queued === job) queued = undefined; });
      return pending;
    }

    chrome.runtime.onConnect.addListener(port => {
      if (port.name !== 'popup-membership' || port.sender?.tab ||
          port.sender?.url !== chrome.runtime.getURL('popup.html')) return;
      const cache = createPanelCache(now);
      panels.set(port, cache);
      let latest = 0;
      port.onDisconnect.addListener(() => {
        latest++;
        cache.clear();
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
          cache.forget(update.id);
          try { port.postMessage({ update }); } catch { /* closed */ }
        }
      },
      pause(request) {
        generation++;
        for (const cache of panels.values()) {
          if (request.mode === 'choose') cache.clear();
          else if (playlistPolicy.edits(request.mode)) cache.forget(request.id);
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
