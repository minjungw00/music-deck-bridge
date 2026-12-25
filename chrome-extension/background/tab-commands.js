'use strict';
(function (root) {
  const { targetFields, ticks, receiveBudget, resolveTab, isBrowserCommand, isQueueControl, isRatingCommand, isVolumeCommand, isVolumeAdjustment, dispatchBudget } = root.MusicDeckCommandPolicy;
  const { normalizePlaylistId, normalizeTrackId, restorableTrackId } = root.MusicDeckTrackIdentity;
  const MUSIC_URL = 'https://music.youtube.com/';
  const savedDeckTarget = command => command.source === 'deck' && command.preferredTabId == null &&
    !command.pageId && !command.playerKey && !command.trackEpoch;

  function createTabCommandExecutor({ chrome, contentScripts, lastPlayer, blocked = () => false }) {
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
      replacements.set(removed, { added, at: ticks() });
      if (replacements.size > 64) replacements.delete(replacements.keys().next().value);
    }
    async function performBrowserCommand(command, stillPaired = async () => true, diagnostic = {}, onAccepted = () => {}) {
      if (!isBrowserCommand(command?.type)) return false;
      const budget = receiveBudget(command);
      const type = command.type;
      const group = isRatingCommand(type) ? 'rating' : isVolumeCommand(type) ? 'volume' :
        isQueueControl(type) ? type : null;
      const restoring = pending.get('saved-rating');
      const followsRestore = group === 'rating' && (savedDeckTarget(command) ||
        (restoring && restoring.tabId === command.preferredTabId));
      const live = group && Number.isInteger(command.preferredTabId) && !command.nativeLaunched &&
        !command.startup && !command.queueStartup;
      const key = followsRestore ? 'saved-rating' : live ? [command.preferredTabId, command.pageId, group].join('/') : null;
      let released = false;
      function release() {
        if (released) return;
        released = true;
        onAccepted();
      }
      const slot = key ? {} : null;
      const run = () => execute(command, stillPaired, diagnostic, release, budget, slot);
      if (!key) return run();
      const prior = pending.get(key);
      if (prior) {
        slot.tabId = prior.tabId;
        prior.moreVolume = isVolumeAdjustment(type);
        release();
      }
      slot.result = prior ? prior.result.then(run, run) : run();
      pending.set(key, slot);
      try { return await slot.result; }
      finally { if (pending.get(key) === slot) pending.delete(key); }
    }
    async function execute(command, stillPaired, diagnostic, onAccepted, budget, group) {
      const { current, deadlines, issued, expiresAt } = budget;
      const start = current();
      const origin = ['deck', 'popup', 'standalone'].includes(command.source) ? command.source : 'unknown';
      function recordFailure(type, result) {
        diagnostics.saveFailure(type, { ...result, origin, queueMs: Math.min(60000, Math.max(0, start - issued)),
          elapsedMs: Math.min(60000, Math.max(0, current() - issued)) });
      }
      const failed = reason => { diagnostic.reason = reason; return false; };
      const traceId = development && command.type === 'toggle' && /^[a-f0-9]{24}$/.test(command.id) ? command.id : null;
      diagnostics.recordTrace(traceId, 'extension-received');
      const queueStartup = isQueueControl(command.type) && command.queueStartup === true;
      // Only a Deck rating captured without a live player may cross from
      // a watch URL to an API-only player or back during restoration.
      const savedDeck = savedDeckTarget(command);
      const restoringRating = savedDeck && isRatingCommand(command.type);
      let deadline = expiresAt;
      let retries = 0, lastRetry;
      const retryLater = () => wait(Math.min(200, Math.max(0, deadline - current())));
      // A loading tab can hold the next browser poll until the first player
      // receipt. Recheck authorization during retries to keep contact live.
      let checkInAt = start + 1500;
      async function allowed(confirm = false) {
        const now = current();
        if (blocked() || now >= deadline) return false;
        if (confirm || now >= checkInAt) {
          confirm = true;
          checkInAt = now + 1500;
        }
        return await stillPaired(confirm) && !blocked() && current() < deadline;
      }
      const denied = () => {
        const reason = blocked() ? 'protocol-incompatible' : ['bridge-unavailable', 'player-changed'].includes(diagnostic.reason) ? diagnostic.reason :
          current() >= deadline ? 'command-timeout' : 'authorization-lost';
        // The last observation is authoritative when time runs out before
        // a readiness retry can send an input. A first dispatch timeout is distinct.
        if (reason === 'command-timeout' && diagnostic.reason === 'player-not-ready') return notReady();
        recordFailure(command.type, { reason });
        return failed(reason);
      };
      if (!await allowed()) return denied();
      const tabs = await chrome.tabs.query({ url: MUSIC_URL + '*' });
      const replacement = replacements.get(command.preferredTabId);
      const decision = resolveTab(command, tabs, replacement && ticks() - replacement.at < 45000
        ? replacement.added : undefined);
      let tab = decision.tab;
      let pageId = decision.waking || decision.create ? undefined : command.pageId;
      function changedDocument() {
        recordFailure(command.type, { reason: 'player-changed', diagnostic: { documentChanged: true } });
        return failed('player-changed');
      }
      if (decision.error === 'player-changed') return changedDocument();
      if (decision.error) {
        recordFailure(command.type, { reason: decision.error });
        return failed(decision.error);
      }
      // Check before opening or activating anything. The new tab can replace
      // the saved record, so it cannot prove what was selected at capture.
      if (restoringRating || (savedDeck && queueStartup && command.playlistId)) {
        const saved = await lastPlayer.get();
        const id = normalizeTrackId(command.trackKey) || normalizeTrackId(command.playerTrackId);
        if (!saved || saved.displayOnly || (restoringRating
          ? !id || restorableTrackId(saved) !== id
          : saved.playlistId !== command.playlistId)) {
          recordFailure(command.type, { reason: 'player-changed' });
          return failed('player-changed');
        }
      }
      let opened = command.nativeLaunched === true;
      if (!tab) {
        if (!await allowed(true)) return denied();
        const videoId = command.type === 'open' ? normalizeTrackId(command.videoId) : '';
        const list = normalizePlaylistId(command.playlistId);
        const url = videoId ? `${MUSIC_URL}watch?v=${videoId}${list ? `&list=${list}` : ''}` : MUSIC_URL;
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
          if ((command.restoredTab || decision.waking) && !currentPage) return changedDocument();
          if (pageId && currentPage !== pageId) return changedDocument();
          if (typeof currentPage === 'string') pageId = currentPage;
        } catch { diagnostic.reason = 'injection-unavailable'; await retryLater(); continue; }
        if (command.refreshPlayer) {
          if (!command.pageId || !command.playerKey) return failed('player-not-ready');
          const refreshed = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-refresh', pageId,
            ...deadlines(deadline) }, { frameId: 0 }).catch(() => null);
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
          const { trackKey } = command;
          result = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-command', id: command.id, pageId,
            ...deadlines(deadline), dispatchOnly: true, command: {
              type,
              amount: command.amount, trackKey, ...targetFields(type, command),
              ...(restoringRating && { restoringRating: true }),
              ...(command.source === 'standalone' && command.savedTrackId && {
                savedTrackId: command.savedTrackId, trackEpoch: command.trackEpoch,
              }),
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
              id: command.id, expiresAt: deadlines(deadline).expiresAt }, { frameId: 0 });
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
        // The tab and document are now pinned and no click was made.
        // Keep this rating in order while allowing transport and volume
        // through the browser poll during the metadata wait.
        if (restoringRating && pageId) {
          group.tabId = tab.id;
          onAccepted();
        }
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
