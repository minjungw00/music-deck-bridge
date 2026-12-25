'use strict';
(function (root) {
  const { matchesTarget, targetFields, isStandaloneCommand, isRatingCommand, isQueueControl } = root.MusicDeckCommandPolicy;
  const { normalizeControlIssues, knownTrackId, restorableTrackId, normalizeTrackId, createTrackMemory } = root.MusicDeckTrackIdentity;
  function createLocalPlayer({ chrome, pageControls, tabCommands, lastPlayer,
    now = root.MusicDeckCommandPolicy.ticks, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    const leases = new Map();
    const identities = lastPlayer?.identities ?? createTrackMemory();
    let sequence = 0;
    let opening = null, resuming = null;
    async function snapshot(tab, revision, retry = true) {
      if (!Number.isInteger(tab.id) || tab.discarded || tab.frozen) return null;
      const target = { tabId: tab.id, frameIds: [0] };
      const read = () => chrome.scripting.executeScript({ target, world: 'ISOLATED', func: () =>
        globalThis.MusicDeckContentMetadata?.create({ document, window, location, navigator }).current() || null });
      let isolated = (await read())[0];
      if (!isolated?.result) {
        await chrome.scripting.executeScript({ target, world: 'ISOLATED', files: ['artwork-policy.js', 'content/metadata.js'] });
        isolated = (await read())[0];
      }
      const data = isolated?.result;
      if (!data) return null;
      const observed = await chrome.scripting.executeScript({ target, world: 'MAIN',
        func: pageControls.playerPlayback, args: ['state'] });
      if (isolated.documentId && observed[0]?.documentId && isolated.documentId !== observed[0].documentId) return null;
      const documentId = isolated.documentId ?? observed[0]?.documentId ?? data.pageId;
      const state = await identities.observe(tab.id, documentId, data, revision, observed[0]?.result);
      // A concurrent periodic sync may have overtaken this read. Retry the
      // observation once, before selecting a tab or dispatching any input.
      if (!state && retry) return snapshot(tab, identities.begin(), false);
      if (!state || !data.title) return { pending: true };
      const record = root.MusicDeckLastPlayer.normalize(state);
      if (!record) return null;
      return { ...record, ...(state.trackEpoch && { trackEpoch: state.trackEpoch }), ...normalizeControlIssues(state.controlIssues), pageId: data.pageId,
        id: String(tab.id), playing: state.playing === true,
        standalone: state.standalone === true, activeTab: tab.active === true };
    }
    async function check() {
      if (!chrome.tabs?.query || !chrome.scripting?.executeScript) return { ok: true, active: false, mode: 'local' };
      const revision = identities.begin();
      const tabs = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
      const results = await Promise.allSettled(tabs.map(tab => snapshot(tab, revision)));
      const snapshots = results.filter(result => result.status === 'fulfilled' && result.value).map(result => result.value);
      const players = snapshots.filter(player => !player.pending);
      players.sort((a, b) => Number(b.standalone) - Number(a.standalone) || Number(b.playing) - Number(a.playing) ||
        Number(b.activeTab) - Number(a.activeTab));
      const player = players[0] || null;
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
        const ok = await tabCommands.perform({ type: 'open',
          preferredTabId: selected.player ? Number(selected.player.id) : undefined });
        return { ok };
      })().finally(() => { opening = null; });
      return opening;
    }
    function unavailable(command, player) {
      if (isRatingCommand(command) && (!knownTrackId(player) || player.rating === null)) return 'player-not-ready';
      if (command === 'repeat' && player.repeatMode === null) return 'repeat-unavailable';
      if (command === 'shuffle' && player.shuffleEnabled === null) return 'shuffle-unavailable';
      return '';
    }
    async function control(input, savedId = '') {
      const { command, amount, playerId, trackKey } = input;
      if (!isStandaloneCommand(command, amount)) return { ok: false, reason: 'invalid-command' };
      if (isRatingCommand(command) && !normalizeTrackId(trackKey) && !normalizeTrackId(input.playerTrackId)) {
        return { ok: false, reason: 'player-not-ready' };
      }
      const started = now();
      const matches = (result, target) => result.player?.id === String(playerId) && result.player?.key === trackKey &&
        (!savedId || (restorableTrackId(result.player) === savedId && target.trackEpoch &&
          target.trackEpoch === result.player.trackEpoch)) && matchesTarget(command, target, result.player);
      const selected = await check();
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
          amount, issuedAt: Date.now() - (now() - started), source: 'standalone', preferredTabId: tabId, pageId: selected.player.pageId, playerKey: trackKey, nativeLaunched: !!savedId && command === 'toggle',
          ...(savedId && { savedTrackId: savedId, trackEpoch: selected.player.trackEpoch }),
          ...targetFields(command, selected.player), ...(isRatingCommand(command) ? { trackKey } : {}), expiresAt: Date.now() + 30000 },
        async confirm => {
          // The dispatcher polls between steps and requests confirmation
          // before activation and each delivery. Only those boundaries need
          // a fresh tab scan. The ordinary dispatch deadline still applies.
          if (!confirm || matches(await check(), selected.player)) return true;
          diagnostic.reason = 'player-changed'; return false;
        }, diagnostic);
        return { ok, ...(ok && diagnostic.queueReordered && { queueReordered: true }),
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
      function sameSong(candidate) {
        if (restorableTrackId(candidate) !== videoId) return false;
        // The restored player can gain or lose its watch URL.
        if (Boolean(saved.trackId) === Boolean(candidate.trackId) && candidate.key !== trackKey) return false;
        return !isQueueControl(command) || matchesTarget(command, saved, candidate);
      }
      let { player, identityPending } = await check();
      if (identityPending || (player && !sameSong(player))) return { ok: false, reason: 'player-changed' };
      const restoring = !player;
      if (restoring) {
        resuming ??= tabCommands.perform({ type: 'open', videoId, playlistId: saved.playlistId }).finally(() => { resuming = null; });
        if (!await resuming) return { ok: false, reason: 'player-unavailable' };
        ({ player } = await check());
      }
      const deadline = now() + 10000;
      let reason = 'player-changed';
      let restoringPlayer;
      while (now() < deadline) {
        const current = await lastPlayer.get();
        if (restoring && player) {
          restoringPlayer ??= player;
          if (player.id !== restoringPlayer.id || player.pageId !== restoringPlayer.pageId ||
              identities.restoreStatus(Number(player.id), videoId) === 'changed') {
            return { ok: false, reason: 'player-changed' };
          }
        }
        // A URL-less loading record can only belong to this request if it
        // came from the same document. Never persist a provisional API ID.
        const pendingPage = restoring && !current?.trackId && current?.pageId && current.pageId === player?.pageId;
        // Display-only records omit queue metadata without a URL. Use the
        // live document for this comparison and recheck both on confirmation.
        if (current?.displayOnly && (current.trackId === videoId || pendingPage) &&
            (!isQueueControl(command) || matchesTarget(command, saved, pendingPage ? player : current))) {
          reason = 'player-not-ready';
        } else if (!sameSong(current)) {
          return { ok: false, reason: 'player-changed' };
        } else if (sameSong(player)) {
          reason = unavailable(command, player);
          if (!reason) return control({ command, amount, playerId: player.id, trackKey: player.key,
            trackEpoch: player.trackEpoch, ...targetFields(command, player) }, videoId);
        }
        await wait(150);
        ({ player } = await check());
      }
      return { ok: false, reason };
    }
    return { check, open, control, savedControl, controlling: tabId => leases.has(tabId) };
  }
  root.MusicDeckLocalPlayer = Object.freeze({ create: createLocalPlayer });
})(globalThis);
