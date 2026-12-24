'use strict';
(function (root) {
  const { isBrowserCommand, isQueueControl, isRatingCommand, isVolumeCommand, isVolumeAdjustment, dispatchBudget } = root.MusicDeckCommandPolicy;
  const { normalizeTrackId } = root.MusicDeckTrackIdentity;
  const MUSIC_URL = 'https://music.youtube.com/';

  function createTabCommandExecutor({ chrome, contentScripts, blocked = () => false }) {
    const diagnostics = root.MusicDeckCommandDiagnostics.create();
    const development = (globalThis.MusicDeckBuildVersion || chrome.runtime.getManifest?.().version_name)?.endsWith('-dev');
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    // Playback ordering is owned by the MAIN player queue. Serialize only
    // related controls here, so a missing rating cannot hold up Pause.
    const pending = new Map();
    // An outstanding poll can still target the ID that Chromium discarded.
    // A replacement event alone is insufficient (e.g. prerender activation).
    const replacements = new Map();
    function onReplaced(added, removed) {
      replacements.set(removed, { added, at: Date.now() });
      if (replacements.size > 64) replacements.delete(replacements.keys().next().value);
    }
    function discardedTarget(command, tabs) {
      if (command.source !== 'deck' || command.playerKey || command.trackKey ||
          isRatingCommand(command.type) || isQueueControl(command.type) || command.type === 'open') return;
      const id = command.preferredTabId;
      const direct = tabs.find(tab => tab.id === id);
      if (direct) return direct.discarded ? direct : undefined;
      // No queued Deck request outlives its 45-second startup allowance.
      const replacement = replacements.get(id);
      if (replacement && Date.now() - replacement.at < 45000) {
        return tabs.find(tab => tab.id === replacement.added && tab.discarded);
      }
    }
    async function performBrowserCommand(command, stillPaired = async () => true, diagnostic = {}, onAccepted = () => {}) {
      if (!isBrowserCommand(command?.type)) return false;
      const received = Date.now();
      const type = command.type;
      const group = isRatingCommand(type) ? 'rating' : isVolumeCommand(type) ? 'volume' :
        isQueueControl(type) ? type : null;
      const key = group && Number.isInteger(command.preferredTabId) && !command.nativeLaunched &&
        !command.startup && !command.queueStartup ? [command.preferredTabId, command.pageId, group].join('/') : null;
      let released = false;
      function release() {
        if (released) return;
        released = true;
        onAccepted();
      }
      const slot = key ? {} : null;
      const run = () => execute(command, stillPaired, diagnostic, release, received, slot);
      if (!key) return run();
      const prior = pending.get(key);
      if (prior) {
        prior.moreVolume = isVolumeAdjustment(type);
        release();
      }
      slot.result = prior ? prior.result.then(run, run) : run();
      pending.set(key, slot);
      try { return await slot.result; }
      finally { if (pending.get(key) === slot) pending.delete(key); }
    }
    async function execute(command, stillPaired, diagnostic, onAccepted, received, group) {
      const start = Date.now();
      const issued = Number.isFinite(command.issuedAt) ? Math.min(received, command.issuedAt) : received;
      const origin = ['deck', 'popup', 'standalone'].includes(command.source) ? command.source : 'unknown';
      function recordFailure(type, result) {
        diagnostics.saveFailure(type, { ...result, origin, queueMs: Math.min(60000, Math.max(0, start - issued)),
          elapsedMs: Math.min(60000, Math.max(0, Date.now() - issued)) });
      }
      const failed = reason => { diagnostic.reason = reason; return false; };
      const traceId = development && command.type === 'toggle' && /^[a-f0-9]{24}$/.test(command.id) ? command.id : null;
      diagnostics.recordTrace(traceId, 'extension-received');
      const queueStartup = isQueueControl(command.type) && command.queueStartup === true;
      const expiresAt = Math.min(Number(command.expiresAt) || received + 30000, received + 30000);
      let deadline = expiresAt;
      const retryLater = () => wait(Math.min(200, Math.max(0, deadline - Date.now())));
      // A loading tab can hold the next browser poll until the first player
      // receipt. Recheck authorization during retries to keep contact live.
      let checkInAt = start + 1500;
      async function allowed(confirm = false) {
        const now = Date.now();
        if (blocked() || now >= deadline) return false;
        if (confirm || now >= checkInAt) {
          confirm = true;
          checkInAt = now + 1500;
        }
        return await stillPaired(confirm) && !blocked() && Date.now() < deadline;
      }
      const denied = () => {
        const reason = blocked() ? 'protocol-incompatible' : ['bridge-unavailable', 'player-changed'].includes(diagnostic.reason) ? diagnostic.reason :
          Date.now() >= deadline ? 'command-timeout' : 'authorization-lost';
        recordFailure(command.type, { reason });
        return failed(reason);
      };
      if (!await allowed()) return denied();
      const query = () => chrome.tabs.query({ url: MUSIC_URL + '*' });
      const select = tabs => tabs.find(tab => tab.id === command.preferredTabId) || tabs.find(tab => tab.active) || tabs[0];
      const tabs = await query();
      const waking = discardedTarget(command, tabs);
      let tab = waking || select(tabs);
      // A closed tab can still be in the bridge snapshot when a new Deck
      // input intentionally opens Music. Pin the newly created page on injection.
      let pageId = tab && !waking ? command.pageId : undefined;
      function changedDocument() {
        recordFailure(command.type, { reason: 'player-changed', diagnostic: { documentChanged: true } });
        return failed('player-changed');
      }
      if (!waking && (pageId || command.restoredTab) && (!tab || tab.id !== command.preferredTabId)) return changedDocument();
      if (command.playerKey && (!tab || tab.id !== command.preferredTabId)) return failed('player-changed');
      let opened = command.nativeLaunched === true;
      if (!tab) {
        if (!await allowed(true)) return denied();
        const videoId = command.type === 'open' ? normalizeTrackId(command.videoId) : '';
        const url = videoId ? `${MUSIC_URL}watch?v=${videoId}` : MUSIC_URL;
        tab = await chrome.tabs.create({ url, active: true });
        opened = true;
      }
      const resuming = tab.discarded || tab.frozen || tab.status === 'loading';
      if (command.type === 'open' || resuming) {
        if (!await allowed(true)) return denied();
        await chrome.tabs.update(tab.id, { active: true });
        if (Number.isInteger(tab.windowId)) await chrome.windows.update(tab.windowId, { focused: true });
        if (command.type === 'open') return true;
      }
      if (!opened && !resuming && !queueStartup && !command.startup) {
        deadline = Math.min(expiresAt, issued + dispatchBudget(command.type));
        if (group) onAccepted();
      }
      let retries = 0, lastRetry;
      function notReady() {
        recordFailure(command.type, { reason: 'player-not-ready', diagnostic: {
          phase: 'prepare', source: 'observation', ...lastRetry, readinessRetries: retries } });
        return failed('player-not-ready');
      }
      while (await allowed()) {
        // Injection can fail harmlessly while a tab is loading. Do not retry an
        // ambiguously delivered input. Missing receivers and explicit not-ready
        // replies are safe to retry because neither has performed the input.
        try {
          const injected = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [0] },
            files: contentScripts, world: 'ISOLATED' });
          const currentPage = injected?.[0]?.result;
          if ((command.restoredTab || waking) && !currentPage) return changedDocument();
          if (pageId && currentPage !== pageId) return changedDocument();
          if (typeof currentPage === 'string') pageId = currentPage;
        } catch { diagnostic.reason = 'injection-unavailable'; await retryLater(); continue; }
        if (command.refreshPlayer) {
          if (!command.pageId || !command.playerKey) return failed('player-not-ready');
          const refreshed = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-refresh', pageId,
            expiresAt, dispatchBy: deadline }, { frameId: 0 }).catch(() => null);
          if (!refreshed?.ok) return failed(refreshed?.reason || 'player-not-ready');
        }
        // Recheck the selected tab and track after any forced publication.
        if (!await allowed(true)) return denied();
        // A worker restart alone does not mean that Music was reloaded.
        const restored = command.restoredTab && command.resumeFromPageId && command.resumeFromPageId !== pageId;
        const type = command.type === 'toggle' && (opened || restored) ? 'play' : command.type;
        let result;
        let accepted = false;
        try {
          const trackKey = !opened && (!resuming || command.pageId) ? command.trackKey : undefined;
          result = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-command', id: command.id, pageId,
            expiresAt, dispatchBy: deadline, dispatchOnly: true, command: {
              type,
              amount: command.amount, trackKey, allowCurrentTrack: !trackKey,
              ...(group?.moreVolume && isVolumeAdjustment(type) && { moreVolume: true }),
              ...(command.playerKey ? { playerKey: command.playerKey } : {}),
              ...(queueStartup ? { queueStartup: true } : {}),
              ...(traceId ? { trace: true } : {}),
            } }, { frameId: 0 });
          if (result?.pending) {
            // Receipt starts an ordered MAIN-world dispatch operation. Keep its
            // final ACK separate so the listener can receive later controls.
            accepted = true;
            diagnostics.recordTrace(traceId, 'player-received', { type });
            onAccepted();
            result = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-command-result', pageId,
              id: command.id, expiresAt }, { frameId: 0 });
          }
        } catch (error) {
          // A new tab can navigate between injection and messaging. Chrome's
          // missing-receiver error guarantees that this input was not delivered.
          // A closed/lost reply after delivery remains ambiguous and is not retried.
          if (!accepted && String(error?.message).includes('Receiving end does not exist')) {
            diagnostic.reason = 'receiver-unavailable';
            await retryLater();
            continue;
          }
          if (accepted) recordFailure(command.type, { reason: 'delivery-uncertain',
            diagnostic: { phase: 'result', source: 'result-transport' } });
          return failed('delivery-uncertain');
        }
        diagnostics.recordResult(traceId, type, result);
        if (result?.ok) {
          if (type === 'shuffle' && result.queueReordered === true) diagnostic.queueReordered = true;
          return true;
        }
        if (result?.retry !== true) {
          recordFailure(command.type, result);
          return failed(result?.reason || 'player-rejected');
        }
        lastRetry = result.diagnostic;
        // Older content may ask us to retry even after accepting navigation.
        // Its preparatory Play may have run. Never send it to a new document.
        if (accepted) return notReady();
        retries++;
        diagnostic.reason = 'player-not-ready';
        await retryLater();
      }
      if (diagnostic.reason === 'player-not-ready') return notReady();
      const reason = diagnostic.reason || 'command-timeout';
      recordFailure(command.type, { reason });
      return failed(reason);
    }

    return { perform: performBrowserCommand, onReplaced,
      get lastFailure() { return diagnostics.lastFailure; },
      get playbackTrace() { return diagnostics.playbackTrace; } };
  }

  root.MusicDeckTabCommands = Object.freeze({ create: createTabCommandExecutor, MUSIC_URL });
})(globalThis);
