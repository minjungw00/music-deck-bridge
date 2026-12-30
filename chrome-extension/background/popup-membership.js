'use strict';
(function (root) {
  const { normalizeTrackId, normalizePlaylistId } = root.MusicDeckTrackIdentity;
  const lifetime = 5 * 60 * 1000;
  const maxLists = 8;
  const partialGrace = 1000;

  // Each panel owns its indexes. Track lists never go to the popup.
  // Open tabs always take precedence over a snapshot of a closed list.
  function create({ chrome, tabs, busy, wait, publishMembership, now = () => performance.now() }) {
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

    async function read(cache, id, videoId, current) {
      if (!current()) return;
      const cached = () => {
        const item = cache.get(id);
        if (!item || now() >= item.expires) return;
        const count = item.counts.get(videoId) || 0;
        return { cached: true, status: !count ? 'absent' : count === 1 ? 'present' : 'duplicate' };
      };
      const execution = { allowed: current, budget: { current: now }, deadline: now() + 8000, cached };
      return tabs.withPopupList(id, execution, async ({ tabId, valid, end }) => {
        forget(cache, id);
        let progress;
        while (current() && valid() && now() < end) {
          if (await tabs.playlistTab(id) !== tabId || !current()) return;
          if (tabs.isRefreshing(tabId)) { await wait(250); continue; }
          const [frame] = await chrome.scripting.executeScript({
            target: { tabId, frameIds: [0] }, world: 'MAIN', func: root.MusicDeckPageControls.playerPlayback,
            args: [{ type: 'popup-membership', id, videoId }],
          });
          const result = frame?.result;
          // Music can publish the total before the rows. Allow a short
          // pause between batches, bounded by the original tab deadline.
          if (result?.partial && result.status !== 'duplicate') {
            const time = now();
            if (!progress || result.trackRows > progress.rows || result.modelTracks > progress.model) {
              progress = { rows: result.trackRows, model: result.modelTracks, until: time + partialGrace };
            }
            if (time < progress.until && time + 250 < end) {
              await wait(250);
              continue;
            }
          }
          if (result?.partial || (result && result.status !== 'unknown')) {
            if (await tabs.playlistTab(id) !== tabId || !valid() || !current()) return;
            if (!result.partial) remember(cache, id, result.tracks);
            return { status: result.status };
          }
          await wait(250);
        }
      });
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
        if (!Number.isSafeInteger(seq) || !/^PL./.test(normalizePlaylistId(id)) || !normalizeTrackId(videoId)) return;
        const current = () => issued === latest && version === generation && !busy();
        // Serialize even across panel reopenings. A manual command waits only
        // for the cancelled read to release its tab, never for a full scan.
        pending = pending.then(async () => {
          const result = await read(cache, id, videoId, current).catch(() => null);
          // A preempted read has no result. Leave its row eligible for resume.
          if (!current()) return;
          const status = ['present', 'absent', 'duplicate', 'found'].includes(result?.status)
            ? result.status : 'unknown';
          if (!result?.cached && status !== 'unknown') publishMembership?.({ playerId, trackEpoch, videoId, id, status });
          try { port.postMessage({ seq, status }); } catch { /* closed */ }
        });
      });
    });
    return {
      pause(request) {
        generation++;
        for (const cache of panels.values()) {
          if (request.mode === 'choose') clear(cache);
          else if (['save', 'remove', 'toggle'].includes(request.mode)) forget(cache, request.id);
        }
        return pending;
      },
      resume(id) {
        for (const port of panels.keys()) {
          try { port.postMessage({ resume: true, id }); } catch { /* closed */ }
        }
      },
    };
  }
  root.MusicDeckPopupMembership = Object.freeze({ create });
})(globalThis);
