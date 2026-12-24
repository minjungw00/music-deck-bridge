'use strict';
(function (root) {
  const { mergePlaybackObservation, normalizeTrackIdentity, createTrackMemory } = root.MusicDeckTrackIdentity;
  function createPlayerSyncService({ chrome, client, browserChannel, pageControls, lastPlayer }) {
    const identities = lastPlayer?.identities ?? createTrackMemory();
    const { post, pairedToken } = client;
    const { playerPlayback } = pageControls;
    const removedTabs = new Set(), tabs = new Map();
    let lastForegroundTime = 0;
    const idle = { paired: false, commands: [] };
    const pairedIdle = { paired: true, commands: [], idle: true };
    function synchronize(type, state, sender) {
      const source = sender.tab;
      if (removedTabs.has(source.id)) return Promise.resolve(idle);
      if (type === 'listen') return listen(source.id);
      let tab = tabs.get(source.id);
      if (!tab) {
        tab = { pending: new Set(), latest: null, publication: null, closed: false };
        tabs.set(source.id, tab);
      }
      const input = { revision: identities.begin(), captured: sender.frameId === 0 && state?.trackConfirmed === true };
      tab.latest = input;
      // Commit the visible title even if MAIN enrichment loses a closing tab.
      if (input.captured) void lastPlayer?.observe(source, state, true);
      const request = syncTrack(tab, input, state, sender);
      tab.pending.add(request);
      return request.finally(() => { tab.pending.delete(request); });
    }
    async function listen(tabId) {
      const token = await pairedToken();
      if (!token || removedTabs.has(tabId)) return idle;
      // The modern browser channel carries every input. Keeping a separate
      // long poll per tab can exhaust Chrome's per-origin HTTP connection pool.
      // A 404 from older plugins enables the legacy tab channel instead.
      if (client.blocked() || browserChannel.available !== false) return pairedIdle;
      return forward('/listen', { token, clientId: tabId }, 15500);
    }
    async function readForeground() {
      if (!chrome.tabs?.query) return undefined;
      const clock = globalThis.performance;
      const time = clock ? clock.timeOrigin + clock.now() : Date.now();
      const observedAt = lastForegroundTime = Math.max(time, lastForegroundTime + 0.001);
      try {
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true, url: 'https://music.youtube.com/*' });
        return { tabId: Number.isSafeInteger(tab?.id) && tab.id >= 0 ? tab.id : null, observedAt };
      } catch { return undefined; }
    }
    async function syncTrack(tab, input, state, { tab: source, frameId, documentId }) {
      const token = await pairedToken();
      const bridge = !!token && !client.blocked();
      let foreground;
      if (frameId === 0 && (bridge || state?.title)) {
        const readingForeground = readForeground();
        try {
          const observed = await chrome.scripting.executeScript({ target: { tabId: source.id, frameIds: [0] },
            world: 'MAIN', func: playerPlayback, args: ['state'] });
          if (documentId && observed[0]?.documentId && documentId !== observed[0].documentId) return pairedIdle;
          if (observed[0]?.result) {
            const merged = mergePlaybackObservation(state, observed[0].result);
            if (!merged) {
              // Keep the current bridge view during disagreement. If the tab
              // closes first, it can still save the visible selection alone.
              if (bridge && input.captured && state.title) {
                const { title, artist, trackId, playlistId, cover, coverFallback, standalone } = state;
                input.closeSnapshot = { token, browserCommands: browserChannel.available !== false, clientId: source.id,
                  state: { title, artist, trackId, playlistId, cover, coverFallback, standalone, trackConfirmed: true } };
              }
              foreground = await readingForeground;
              if (foreground && input.captured && tab.latest === input && !tab.closed) {
                void lastPlayer?.observe(source, state, true, foreground);
              }
              return token ? pairedIdle : idle;
            }
            state = merged;
          }
        } catch { /* Keep the DOM snapshot if the page is navigating. */ }
        foreground = await readingForeground;
        if (tab.latest === input && !tab.closed && state?.title) {
          const identity = await identities.observe(source.id, documentId ?? state.pageId,
            normalizeTrackIdentity(state), input.revision, state.pageId);
          if (identity.retainedPlayerId) state = { ...state, playerTrackId: identity.playerTrackId, retainedPlayerId: true };
        }
        if (tab.latest === input && !tab.closed) void lastPlayer?.observe(source, state, false, foreground);
      }
      if (!bridge) return token ? pairedIdle : idle;
      const send = () => {
        if (client.blocked() || tab.latest !== input || (tab.closed && !input.captured)) return pairedIdle;
        return forward('/sync', { token, clientId: source.id, browserCommands: browserChannel.available !== false,
          state: { ...state, workerId: browserChannel.workerId }, ...(foreground && { foreground }) });
      };
      // Documents in the same tab can overlap during navigation or pagehide.
      // Finish an in-flight publication before sending its replacement.
      const publication = tab.publication ? tab.publication.then(send, send) : Promise.resolve(send());
      tab.publication = publication;
      try { return await publication; }
      finally { if (tab.publication === publication) tab.publication = null; }
    }
    async function forward(route, body, timeout) {
      const result = await post(route, body, timeout);
      void browserChannel.start();
      return { paired: true, commands: result.commands || [], idle: result.idle === true };
    }
    function onRemoved(tabId) {
      removedTabs.add(tabId);
      if (removedTabs.size > 1024) removedTabs.delete(removedTabs.values().next().value);
      const tab = tabs.get(tabId);
      if (tab) tab.closed = true;
      identities.remove(tabId);
      lastPlayer?.remove(tabId);
      void (async () => {
        if (tab) await Promise.allSettled(tab.pending);
        tabs.delete(tabId);
        const token = await pairedToken();
        if (!token) return;
        const snapshot = tab?.latest?.closeSnapshot;
        if (snapshot?.token === token && !client.blocked()) {
          try { await post('/sync', snapshot); } catch { /* Still remove the closed player. */ }
        }
        await post('/player-closed', { token, clientId: tabId });
      })().catch(() => {});
    }
    return { synchronize, onRemoved };
  }
  root.MusicDeckPlayerSyncService = Object.freeze({ create: createPlayerSyncService });
})(globalThis);
