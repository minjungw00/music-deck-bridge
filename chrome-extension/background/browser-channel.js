'use strict';
(function (root) {
  const { musicTabs } = root.MusicDeckTabCommands;
  function createBrowserChannel({ chrome, client, tabCommands }) {
    const { post, pairedToken } = client;
    // Ephemeral and local to this worker. A poll retry keeps the same ID.
    const workerId = globalThis.crypto?.randomUUID?.();
    let browserListening = false;
    let browserRetryTimer = null;
    let browserChannelAvailable = null;

    // A local token can survive server-side revocation. Confirm access and
    // any track binding immediately before dispatch, then check the token again.
    async function stillPaired(token, command, diagnostic, confirm) {
      if (await pairedToken() !== token) return false;
      if (confirm) {
        try {
          const status = await post('/status', { token });
          if (command.playerKey && (status.player?.id !== String(command.preferredTabId) ||
              !root.MusicDeckCommandPolicy.matchesLivePlayer(command.type, command, command.playerKey, status.player))) {
            diagnostic.reason = 'player-changed';
            return false;
          }
        } catch (error) {
          diagnostic.reason = error.httpStatus === 401 ? 'authorization-lost' : 'bridge-unavailable';
          return false;
        }
      }
      return await pairedToken() === token;
    }

    async function executeCommand(token, command, release) {
      const diagnostic = {};
      const authorize = confirm => stillPaired(token, command, diagnostic, confirm);
      let ok = false;
      try {
        ok = await tabCommands.perform(command, authorize, diagnostic, release);
      } catch { diagnostic.reason = 'browser-api-failed'; }
      try {
        if (await pairedToken() !== token) return;
        await post('/browser-result', { token, id: command.id, ok,
          ...(ok && diagnostic.queueReordered && { queueReordered: true }),
          ...(!ok && { reason: diagnostic.reason, controlIssue: diagnostic.controlIssue }) });
      } finally {
        // An early failure may never produce a dispatch receipt.
        release();
      }
    }

    async function startBrowserListener() {
      if (browserListening || !chrome.tabs?.query) return;
      if (browserRetryTimer) clearTimeout(browserRetryTimer);
      browserRetryTimer = null;
      browserListening = true;
      let listeningToken;
      let retry = false;
      let retryDelay = 1000;
      const active = new Set();
      let executionFailure;
      try {
        while (true) {
          if (executionFailure) throw executionFailure;
          const token = await pairedToken();
          listeningToken = token;
          if (!token) {
            // Notify only about missing credentials; this never authenticates or
            // deletes the plugin's stored pair. It also suppresses blind launching.
            await post('/status', { token: '' }).catch(() => {});
            return;
          }
          let result;
          try {
            const tabs = await musicTabs(chrome);
            result = await post('/browser-listen', { token, workerId,
              siteAccess: tabs !== null, ...(tabs && { clientIds: tabs.map(tab => tab.id) }),
              ...root.MusicDeckProtocol.browserCapabilities }, 15500);
          }
          catch (error) {
            if (error.httpStatus === 404) browserChannelAvailable = false;
            throw error;
          }
          browserChannelAvailable = true;
          if (!Array.isArray(result.commands)) return;
          // Re-pairing/unpairing must invalidate already received browser commands.
          if (await pairedToken() !== token) continue;
          for (const command of result.commands) {
            let release;
            const accepted = new Promise(resolve => { release = resolve; });
            const execution = executeCommand(token, command, release);
            active.add(execution);
            void execution.then(() => active.delete(execution), error => {
              executionFailure = error; active.delete(execution);
            });
            // Startup keeps tab selection ordered. Live auxiliary controls
            // release the poll once queued, playback after the player receipt.
            await accepted;
          }
        }
      } catch (error) {
        // Host restart/temporary network failure must not leave a running browser
        // disconnected until the next one-minute maintenance alarm.
        retry = Boolean(error.compatibility) || !error.httpStatus || error.httpStatus >= 500;
        if (error.compatibility) retryDelay = 5000;
      }
      finally {
        await Promise.allSettled(active);
        browserListening = false;
        const token = await pairedToken().catch(() => '');
        if (token && token !== listeningToken) void startBrowserListener();
        else if (token && retry) browserRetryTimer = setTimeout(() => { void startBrowserListener(); }, retryDelay);
      }
    }

    async function refreshAccess() {
      // Wake the authenticated long poll without interrupting delivered commands.
      const token = await pairedToken();
      if (token && browserListening) await post('/status', { token, refreshAccess: true });
      else if (token) void startBrowserListener();
    }
    return { start: startBrowserListener, workerId, refreshAccess,
      get lastFailure() { return tabCommands.lastFailure; },
      get playbackTrace() { return tabCommands.playbackTrace; },
      get available() { return browserChannelAvailable; } };
  }
  root.MusicDeckBrowserChannel = Object.freeze({ create: createBrowserChannel });
})(globalThis);
