'use strict';
(function (root) {
  const STORAGE_KEY = 'lastTrack';
  const { normalizeVolume, normalizePlayerControls } = root.MusicDeckPlayerFields;
  const { normalizeTrackIdentity, trackKey, retainPlayerId, createTrackMemory, observedVolume } = root.MusicDeckTrackIdentity;
  const { acceptForeground, choosePlayer, LIVE_MS } = root.MusicDeckPlayerPriority;
  function normalize(state) {
    const identity = normalizeTrackIdentity(state);
    if (!identity.title) return null;
    const source = state.coverKey || state.cover;
    const coverKey = typeof source === 'string' && source.length <= 4096 ? root.MusicDeckArtworkPolicy.parse(source)?.href || '' : '';
    const pageId = typeof state.pageId === 'string' && /^[a-f0-9-]{36}$/.test(state.pageId) ? state.pageId : '';
    return { key: trackKey(identity), ...identity, coverKey, ...(pageId && { pageId }),
      volume: normalizeVolume(observedVolume(state)), muted: state.muted === true, ...normalizePlayerControls(state) };
  }

  function createObservations(now) {
    const players = new Map();
    let foreground, selectedId;
    function observe(id, state, provisional, focus) {
      if (!Number.isInteger(id)) return;
      foreground = acceptForeground(foreground, focus);
      const entry = players.get(id);
      const previous = entry?.pageId === state?.pageId ? entry?.record : null;
      const record = retainPlayerId(normalize(state), previous);
      const sameSong = !record?.displayOnly && previous?.key === record?.key && previous?.playerTrackId === record?.playerTrackId;
      if (!record || !(state.trackConfirmed || (state.playbackConfirmed ?? state.playing) || sameSong)) {
        players.delete(id);
        return;
      }
      const seen = now();
      const sameQueue = previous?.playlistId === record.playlistId;
      if (provisional && previous && previous.key === record.key && sameQueue &&
          previous.title === record.title && previous.artist === record.artist) {
        entry.seen = seen;
      } else {
        // An unverified label has the same status with or without a URL.
        // Strip queue fields only after comparing against the prior record.
        if ((provisional || record.displayOnly) && !record.trackId) {
          delete record.playlistId;
          record.rating = null;
          if (!state.queueOnly) record.repeatMode = record.shuffleEnabled = null;
        } else if (sameSong) {
          for (const field of ['rating', 'repeatMode', 'shuffleEnabled', 'volume', 'coverKey']) {
            if (!sameQueue && (field === 'repeatMode' || field === 'shuffleEnabled')) continue;
            if (record[field] == null || record[field] === '') record[field] = previous[field];
          }
        }
        players.set(id, { record, provisional, seen, pageId: state.pageId, standalone: state.standalone === true, playing: state.playing === true });
      }
      for (const [tabId, player] of players) if (seen - player.seen >= LIVE_MS) players.delete(tabId);
      const selected = choosePlayer(players, foreground?.tabId, selectedId);
      selectedId = selected?.[0];
      return selected?.[1];
    }
    function remove(id) {
      return players.delete(id) && selectedId === id;
    }
    return { observe, remove, clear() {
      players.clear(); foreground = selectedId = undefined;
    } };
  }

  function create({ storage, scripting, tabs, session, ready, now = Date.now }) {
    const identities = createTrackMemory(scripting, tabs, session);
    const observations = createObservations(now);
    let latest, written, reading, writing, clearing;
    let selectionRevision = 0;
    async function get() {
      if (latest !== undefined) return latest;
      reading ??= ready.then(() => storage.get(STORAGE_KEY)).then(data => {
        if (latest === undefined) latest = written = normalize(data[STORAGE_KEY]);
        return latest;
      }).catch(() => latest || null).finally(() => { reading = null; });
      return reading;
    }
    function persist() {
      if (clearing) return clearing.then(persist);
      if (writing || latest === written) return writing;
      writing = ready.then(async () => {
        while (!clearing && latest !== written) {
          const record = latest;
          if (record) await storage.set({ [STORAGE_KEY]: record });
          else await storage.remove(STORAGE_KEY);
          written = record;
        }
      }).then(() => {
        writing = null;
        if (!clearing && latest !== written) return persist();
      }, error => {
        writing = null;
        throw error;
      });
      return writing;
    }
    async function observe(tab, state, provisional = false, foreground) {
      const selection = observations.observe(tab.id, state, provisional, foreground);
      if (!selection) return;
      let selected = selection.record;
      const revision = ++selectionRevision;
      // A restarted worker can see the song before its slider is mounted.
      // Only the saved record may inherit a percentage, never a live snapshot.
      if (selected.volume === null || (!selected.trackId && !selected.playerTrackId)) {
        // A successful empty read sets latest to null. On failure it stays
        // undefined. Retry once, then defer writing until the next observation.
        for (let attempt = 0; attempt < 2 && latest === undefined; attempt++) {
          await get();
          if (selectionRevision !== revision) return;
        }
        if (latest === undefined) return;
        // Only the same content-script instance can recover an ID after a
        // worker restart. Identical labels do not link different documents.
        if (selected.pageId && selected.pageId === latest?.pageId) selected = retainPlayerId(selected, latest);
        if (!selected.displayOnly || selected.trackId) {
          if (selected.volume === null && latest?.key === selected.key && latest.playerTrackId === selected.playerTrackId &&
              latest.volume !== null) {
            selected = { ...selected, volume: latest.volume };
          }
        }
      }
      // Apply this after same-page recovery. A retained ID can constrain
      // later reads, but cannot authorize a new restore.
      if (selection.provisional) selected = { ...selected, displayOnly: true };
      return replace(selected);
    }
    function replace(selected) {
      if (JSON.stringify(selected) !== JSON.stringify(latest)) latest = selected;
      return persist()?.catch(() => { /* A subsequent observation can retry the write. */ });
    }
    function remove(id, pendingDisplay) {
      if (!observations.remove(id)) return () => false;
      // Block saved commands immediately, including while the last read is
      // still pending. Never add the closed player back to live candidates.
      if (pendingDisplay) {
        selectionRevision++;
        void replace(normalize(pendingDisplay));
      }
      const revision = selectionRevision;
      return function finishClose(state) {
        if (revision !== selectionRevision) return false;
        if (pendingDisplay) void replace(normalize(state));
        return true;
      };
    }
    function clear() {
      selectionRevision++;
      observations.clear();
      identities.clear();
      latest = null;
      // Block new writes until deletion finishes and report a failure to Unpair.
      clearing ??= Promise.resolve(writing).catch(() => {}).then(async () => {
        await ready;
        await storage.remove(STORAGE_KEY);
        written = null;
      }).finally(() => { clearing = null; });
      return clearing;
    }
    return { get, observe, identities, remove, clear };
  }
  root.MusicDeckLastPlayer = Object.freeze({ create, normalize });
})(globalThis);
