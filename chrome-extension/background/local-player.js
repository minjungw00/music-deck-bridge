'use strict';
(function (root) {
  const { matchesTarget, targetFields, isStandaloneCommand, isRatingCommand, isQueueControl } = root.MusicDeckCommandPolicy;
  const { mergePlaybackObservation, normalizeControlIssues, knownTrackId, retainPlayerId } = root.MusicDeckTrackIdentity;
  function createLocalPlayer({ chrome, pageControls, tabCommands, lastPlayer,
    now = root.MusicDeckCommandPolicy.ticks, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
    const leases = new Map();
    const identities = new Map();
    let sequence = 0, readSequence = 0, published = 0;
    let opening = null, resuming = null;
    async function snapshot(tab) {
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
      if (!data?.title) return null;
      const observed = await chrome.scripting.executeScript({ target, world: 'MAIN',
        func: pageControls.playerPlayback, args: ['state'] });
      if (isolated.documentId && observed[0]?.documentId && isolated.documentId !== observed[0].documentId) return null;
      const state = mergePlaybackObservation(data, observed[0]?.result);
      if (!state) return null;
      const record = root.MusicDeckLastPlayer.normalize(state);
      if (!record) return null;
      return { documentId: isolated.documentId ?? observed[0]?.documentId ?? data.pageId,
        player: { ...record, ...normalizeControlIssues(state.controlIssues), pageId: data.pageId,
          id: String(tab.id), playing: state.playing === true,
          standalone: state.standalone === true, activeTab: tab.active === true } };
    }
    async function check() {
      if (!chrome.tabs?.query || !chrome.scripting?.executeScript) return { ok: true, active: false, mode: 'local' };
      const revision = ++readSequence;
      const tabs = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
      const results = await Promise.allSettled(tabs.map(tab => snapshot(tab)));
      const players = [];
      // Keep each open tab's identity across missing bars and focus changes.
      // A late read must not overwrite a newer observation.
      const current = revision > published;
      if (current) {
        published = revision;
        const open = new Set(tabs.map(tab => String(tab.id)));
        for (const id of identities.keys()) if (!open.has(id)) identities.delete(id);
      }
      for (const result of results) {
        if (result.status !== 'fulfilled' || !result.value) continue;
        const { documentId, player: candidate } = result.value;
        const previous = identities.get(candidate.id);
        const player = retainPlayerId(candidate, previous?.documentId === documentId ? previous : null);
        players.push(player);
        if (current) {
          const { title, artist, trackId, playerTrackId } = player;
          identities.set(player.id, { documentId, title, artist, trackId, playerTrackId });
        }
      }
      players.sort((a, b) => Number(b.standalone) - Number(a.standalone) || Number(b.playing) - Number(a.playing) ||
        Number(b.activeTab) - Number(a.activeTab));
      const player = players[0] || null;
      return { ok: true, active: !!player, mode: 'local', popupControls: true, popupVolume: true, popupQueueControls: true,
        player, savedPlayer: player ? null : await lastPlayer?.get(),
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
      if (isRatingCommand(command) && player.rating === null) return 'player-not-ready';
      if (command === 'repeat' && player.repeatMode === null) return 'repeat-unavailable';
      if (command === 'shuffle' && player.shuffleEnabled === null) return 'shuffle-unavailable';
      return '';
    }
    async function control(input, playFromSaved = false) {
      const { command, amount, playerId, trackKey } = input;
      if (!isStandaloneCommand(command, amount)) return { ok: false, reason: 'invalid-command' };
      const started = now();
      const matches = (result, target) => result.player?.id === String(playerId) && result.player?.key === trackKey &&
        matchesTarget(command, target, result.player);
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
          amount, issuedAt: Date.now() - (now() - started), source: 'standalone', preferredTabId: tabId, pageId: selected.player.pageId, playerKey: trackKey, nativeLaunched: playFromSaved && command === 'toggle',
          ...targetFields(command, selected.player), ...(isRatingCommand(command) ? { trackKey } : {}), expiresAt: Date.now() + 30000 },
        async () => {
          if (matches(await check(), selected.player)) return true;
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
      const videoId = knownTrackId(saved);
      function sameSong(candidate) {
        if (!candidate || (videoId && knownTrackId(candidate) !== videoId)) return false;
        // Opening a saved API song as watch?v= changes its wire key. Rebind
        // only after the saved ID matches, keeping any queue constraint.
        const promoted = saved.playerTrackId && candidate.trackId === videoId;
        if (!promoted && candidate.key !== trackKey) return false;
        return !isQueueControl(command) || matchesTarget(command, saved, candidate);
      }
      let { player } = await check();
      if (player && !sameSong(player)) return { ok: false, reason: 'player-changed' };
      if (!player) {
        resuming ??= tabCommands.perform({ type: 'open', videoId, playlistId: saved.playlistId }).finally(() => { resuming = null; });
        if (!await resuming) return { ok: false, reason: 'player-unavailable' };
      }
      const deadline = now() + 10000;
      let reason = 'player-changed';
      while (now() < deadline) {
        if (!sameSong(await lastPlayer.get())) return { ok: false, reason: 'player-changed' };
        if (sameSong(player)) {
          reason = unavailable(command, player);
          if (!reason) return control({ command, amount, playerId: player.id, trackKey: player.key, ...targetFields(command, player) }, true);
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
