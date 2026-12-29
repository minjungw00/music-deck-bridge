'use strict';
(function (root) {
  const { matchesTarget, matchesLivePlayer, targetFields, isStandaloneCommand, isRatingCommand, isQueueControl } = root.MusicDeckCommandPolicy;
  const { normalizeControlIssues, knownTrackId, restorableTrackId, normalizeTrackId, restoreArtist, artistStatus } = root.MusicDeckTrackIdentity;
  function createLocalPlayer({ chrome, pageControls, tabCommands, lastPlayer,
    now = root.MusicDeckCommandPolicy.ticks, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    const leases = new Map();
    const identities = lastPlayer?.identities ?? root.MusicDeckTrackMemory.create();
    let sequence = 0;
    let opening = null, resuming = null;
    async function snapshot(tab, revision, createdForQueue, retry = true) {
      if (!Number.isInteger(tab.id) || tab.discarded || tab.frozen) return null;
      const target = { tabId: tab.id, frameIds: [0] };
      const read = () => chrome.scripting.executeScript({ target, world: 'ISOLATED', func: () => {
        const reader = globalThis.MusicDeckContentMetadata?.create({ document, window, location, navigator });
        return reader ? { ...reader.current(), firstEpoch: reader.playlist.firstEpoch } : null;
      } });
      let isolated = (await read())[0];
      if (!isolated?.result) {
        await chrome.scripting.executeScript({ target, world: 'ISOLATED', files: ['artwork-policy.js', 'content/player-reader.js'] });
        isolated = (await read())[0];
      }
      if (!isolated?.result) return null;
      const { firstEpoch, ...data } = isolated.result;
      const observed = await chrome.scripting.executeScript({ target, world: 'MAIN',
        func: pageControls.playerPlayback, args: [{ type: 'state' }] });
      if (isolated.documentId && observed[0]?.documentId && isolated.documentId !== observed[0].documentId) return null;
      const documentId = isolated.documentId ?? observed[0]?.documentId ?? data.pageId;
      const state = await identities.observe(tab.id, documentId, data, revision, observed[0]?.result);
      // A concurrent periodic sync may have overtaken this read. Retry the
      // observation once, before selecting a tab or dispatching any input.
      if (!state && retry) return snapshot(tab, identities.begin(), createdForQueue, false);
      const binding = { pageId: data.pageId, id: String(tab.id), playlistEpoch: data.playlistEpoch,
        ...(state?.trackEpoch && { trackEpoch: state.trackEpoch }) };
      if (createdForQueue && firstEpoch !== binding.playlistEpoch) return { lost: true };
      if (!state || !data.title) return { pending: true, ...binding };
      const record = root.MusicDeckLastPlayer.normalize(state);
      if (!record) return null;
      return { ...record, ...binding, ...normalizeControlIssues(state.controlIssues), playing: state.playing === true,
        standalone: state.standalone === true, activeTab: tab.active === true };
    }
    async function check(target, forPlaylist = false) {
      if (!chrome.tabs?.query || !chrome.scripting?.executeScript) return { ok: true, active: false, mode: 'local' };
      const revision = identities.begin();
      const tabs = await root.MusicDeckTabCommands.musicTabs(chrome);
      if (!tabs) return { ok: false, reason: 'site-access-required' };
      if (Number.isInteger(target?.tabId)) {
        const status = await root.MusicDeckTabCommands.tabStatus(chrome.tabs, tabs, target);
        if (status === 'loading') return { identityPending: true };
        if (status === 'lost') return { lost: true };
      }
      const results = await Promise.allSettled(tabs.map(tab => snapshot(tab, revision,
        target?.queue && target.createdTab && target.tabId === tab.id)));
      const snapshots = results.filter(result => result.status === 'fulfilled' && result.value).map(result => result.value);
      if (snapshots.some(item => item.lost)) return { lost: true };
      const players = snapshots.filter(player => !player.pending);
      players.sort((a, b) => Number(b.standalone) - Number(a.standalone) || Number(b.playing) - Number(a.playing) ||
        Number(b.activeTab) - Number(a.activeTab));
      const player = players[0] || null;
      if (forPlaylist && player && players.some(other => other.playing && other !== player &&
          restorableTrackId(other) !== restorableTrackId(player))) return { reason: 'player-changed' };
      if (target) {
        const selected = player || snapshots.find(item => Number(item.id) === target.tabId);
        if (selected) {
          target.tabId ??= Number(selected.id);
          target.pageId ??= selected.pageId;
          if (target.tabId !== Number(selected.id) || target.pageId !== selected.pageId) return { lost: true };
          if (target.queue) {
            target.playlistEpoch ??= selected.playlistEpoch;
            if (target.playlistEpoch !== selected.playlistEpoch) return { lost: true };
          }
        }
      }
      const pending = !player && snapshots.some(result => result.pending);
      const saved = player ? null : await lastPlayer?.get();
      return { ok: true, active: !!player, mode: 'local', popupControls: true, popupVolume: true, popupQueueControls: true,
        player, savedPlayer: pending && !saved?.displayOnly ? null : saved, ...(pending && { identityPending: true }),
        standalone: player?.standalone === true, coverStatus: player?.coverKey ? 'ready' : 'missing' };
    }
    function open() {
      // Coalesce simultaneous clicks across popups; Open never dispatches playback.
      if (!opening) opening = (async () => {
        const selected = await check();
        if (selected.reason) return selected;
        const diagnostic = {};
        const ok = await tabCommands.perform({ type: 'open',
          preferredTabId: selected.player ? Number(selected.player.id) : undefined }, undefined, diagnostic);
        return { ok, ...(!ok && diagnostic.reason && { reason: diagnostic.reason }) };
      })().finally(() => { opening = null; });
      return opening;
    }
    function unavailable(command, player) {
      if (isRatingCommand(command) && (!knownTrackId(player) || player.rating === null)) return 'player-not-ready';
      if (command === 'repeat' && player.repeatMode === null) return 'repeat-unavailable';
      if (command === 'shuffle' && player.shuffleEnabled === null) return 'shuffle-unavailable';
      return '';
    }
    // Playlist requests have a separate, live-only entry point. Never pass
    // caller-specified tab management or edit options to the dispatcher.
    let playlistBusy = false;
    async function playlist(input) {
      const { mode, id, expected } = input;
      const { playlistPolicy } = root.MusicDeckCommandPolicy;
      if (!['list', 'play', 'toggle', 'save'].includes(mode) ||
          (mode !== 'list' && !/^PL./.test(root.MusicDeckTrackIdentity.normalizePlaylistId(id))) ||
          (mode === 'toggle' && !playlistPolicy.validExpectation(expected))) {
        return { ok: false, reason: 'invalid-command' };
      }
      if (playlistBusy || !input.trackEpoch || !(normalizeTrackId(input.playerTrackId) || normalizeTrackId(input.trackKey))) {
        return { ok: false, reason: 'player-not-ready' };
      }
      playlistBusy = true;
      try {
        const request = { mode, ...(mode !== 'list' && { id }), ...(mode === 'toggle' && { expected }),
          ...(mode === 'save' && { reportResult: true }) };
        return await control({ ...input, command: 'playlist' }, undefined, request);
      } finally { playlistBusy = false; }
    }
    async function control(input, binding, request) {
      const savedId = binding?.videoId;
      const { command, amount, playerId, trackKey } = input;
      if (!request && !isStandaloneCommand(command, amount)) return { ok: false, reason: 'invalid-command' };
      if (isRatingCommand(command) && !normalizeTrackId(trackKey) && !normalizeTrackId(input.playerTrackId)) {
        return { ok: false, reason: 'player-not-ready' };
      }
      const started = now();
      const matches = (result, target) => result.player?.id === String(playerId) &&
        (!request || (result.player.pageId && restorableTrackId(result.player) &&
          (!target.pageId || result.player.pageId === target.pageId))) &&
        matchesLivePlayer(command, target, trackKey, result.player) &&
        (!savedId || (result.player.key === trackKey && restorableTrackId(result.player) === savedId && target.trackEpoch &&
          target.trackEpoch === result.player.trackEpoch));
      const selected = await check(binding, !!request);
      if (selected.reason) return { ok: false, reason: selected.reason };
      if (!matches(selected, input)) return { ok: false, reason: 'player-changed' };
      const reason = unavailable(command, selected.player);
      if (reason) return { ok: false, reason };
      const tabId = Number(playerId);
      leases.set(tabId, (leases.get(tabId) || 0) + 1);
      const diagnostic = {};
      try {
        // No listener, token, HTTP request or extra server is used for local controls.
        // Reuse the exact same bounded dispatch/confirmation engine as bridge inputs.
        const ok = await tabCommands.perform({ id: `popup-local-${Date.now()}-${++sequence}`, type: command,
          amount, issuedAt: Date.now() - (now() - started), source: request ? 'popup' : 'standalone',
          ...(request && { playlist: request }),
          preferredTabId: tabId, pageId: selected.player.pageId, playerKey: trackKey, nativeLaunched: !!savedId && command === 'toggle',
          ...(savedId && { savedTrackId: savedId, trackEpoch: selected.player.trackEpoch }),
          ...targetFields(command, selected.player), ...(isRatingCommand(command) ? { trackKey } : {}), expiresAt: Date.now() + 30000 },
        async confirm => {
          // The dispatcher polls between steps and requests confirmation
          // before activation and each delivery. Only those boundaries need
          // a fresh tab scan. The ordinary dispatch deadline still applies.
          if (!confirm) return true;
          const current = await check(binding, !!request);
          if (matches(current, selected.player)) return true;
          diagnostic.reason = current.reason || 'player-changed'; return false;
        }, diagnostic);
        return { ok, ...(ok && request && { playlist: diagnostic.playlist }),
          ...(ok && diagnostic.queueReordered && { queueReordered: true }),
          ...(!ok ? { reason: diagnostic.reason || 'command-failed' } : {}) };
      } finally {
        const remaining = leases.get(tabId) - 1;
        if (remaining) leases.set(tabId, remaining); else leases.delete(tabId);
      }
    }
    async function savedControl(input) {
      const { command, amount, trackKey } = input;
      if (!isStandaloneCommand(command, amount)) return { ok: false, reason: 'invalid-command' };
      const saved = await lastPlayer?.get();
      if (!saved || saved.key !== trackKey || !matchesTarget(command, input, saved)) return { ok: false, reason: 'player-changed' };
      const videoId = restorableTrackId(saved);
      if (!videoId) return { ok: false, reason: 'player-not-ready' };
      const displayedId = normalizeTrackId(trackKey) || normalizeTrackId(input.playerTrackId);
      if (displayedId !== videoId) return { ok: false, reason: 'player-changed' };
      const changed = { ok: false, reason: 'player-changed' };
      const artist = restoreArtist(input, saved);
      if (artist === null) return changed;
      const sameQueue = candidate => !isQueueControl(command) || matchesTarget(command, saved, candidate);
      function songStatus(candidate) {
        if (!candidate || candidate.displayOnly) return 'waiting';
        if (restorableTrackId(candidate) !== videoId || !sameQueue(candidate)) return 'changed';
        // API-only keys contain both labels. Allow a missing byline to
        // fill in without weakening the title or the independently read ID.
        if (!saved.trackId && !candidate.trackId && candidate.title !== saved.title) return 'changed';
        return artistStatus(artist, candidate.artist);
      }
      const target = { videoId, queue: isQueueControl(command) };
      let selection = await check(target);
      if (selection.reason) return selection;
      if (selection.lost || selection.identityPending) return changed;
      const initialEpoch = selection.player?.trackEpoch;
      const restoring = !selection.player;
      if (!restoring && !initialEpoch) return changed;
      if (restoring) {
        const opened = {};
        resuming ??= tabCommands.perform({ type: 'open', videoId, playlistId: saved.playlistId }, undefined, opened)
          .then(ok => ok ? opened : { ok, reason: opened.reason || 'player-unavailable' }).finally(() => { resuming = null; });
        const result = await resuming;
        if (result.reason) return result;
        target.tabId = result.openedTabId;
        target.createdTab = result.createdTab;
        selection = await check(target);
      }
      const deadline = now() + 10000;
      let reason = 'player-not-ready';
      while (now() < deadline) {
        if (selection.reason) return selection;
        const { player, lost } = selection;
        if (lost) return changed;
        const current = await lastPlayer.get();
        const live = songStatus(player);
        if (!current || live === 'changed' || (!restoring && !player)) return changed;
        const status = player || target.pageId
          ? identities.restoreStatus(target.tabId, videoId, artist, initialEpoch) : 'waiting';
        if (status === 'changed') return changed;
        // A URL-less loading record can only belong to this request if it
        // came from the same document. Never persist a provisional API ID.
        const pendingPage = restoring && !current.trackId && current.pageId && current.pageId === target.pageId;
        if (current.displayOnly) {
          if ((current.trackId !== videoId && !pendingPage) || !sameQueue(pendingPage ? player : current)) return changed;
        } else {
          const stored = songStatus(current);
          if (stored === 'changed') return changed;
          if (status === 'ready' && live === 'ready' && stored === 'ready') {
            reason = unavailable(command, player);
            if (!reason) return control({ command, amount, playerId: player.id, trackKey: player.key,
              trackEpoch: player.trackEpoch, ...targetFields(command, player) }, target);
          }
        }
        await wait(150);
        selection = await check(target);
      }
      return { ok: false, reason };
    }
    return { check, open, control, playlist, savedControl, controlling: tabId => leases.has(tabId) };
  }
  root.MusicDeckLocalPlayer = Object.freeze({ create: createLocalPlayer });
})(globalThis);
