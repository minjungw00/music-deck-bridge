'use strict';
(function (root) {
  const { mergePlaybackObservation, normalizeTrackIdentity, normalizeTrackId, createTrackMemory } = root.MusicDeckTrackIdentity;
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
      const page = sender.documentId ?? state?.pageId;
      const disputed = tab.conflict && tab.conflict.page === page && tab.conflict.trackId === state?.trackId;
      const input = { revision: identities.begin(), captured: sender.frameId === 0 && state?.trackConfirmed === true,
        page, disputed };
      tab.latest = input;
      // Commit the visible title even if MAIN enrichment loses a closing tab.
      if (input.captured) void lastPlayer?.observe(source, disputed ? displaySnapshot(state) : state, true);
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
    function displaySnapshot({ title, artist, cover, coverFallback, standalone, pageId }) {
      return { title, artist, cover, coverFallback, standalone, pageId, trackConfirmed: true, displayOnly: true };
    }
    async function syncTrack(tab, input, state, { tab: source, frameId, documentId }) {
      const token = await pairedToken();
      const bridge = !!token && !client.blocked();
      let foreground;
      if (frameId === 0 && (bridge || state?.title)) {
        const readingForeground = readForeground();
        let observation;
        try {
          const [result] = await chrome.scripting.executeScript({ target: { tabId: source.id, frameIds: [0] },
            world: 'MAIN', func: playerPlayback, args: ['state'] });
          if (documentId && result?.documentId && documentId !== result.documentId) return pairedIdle;
          observation = result?.result;
        } catch { /* A tab can close between the two reads. */ }
        foreground = await readingForeground;
        const merged = mergePlaybackObservation(state, observation);
        const conflict = merged === null || (input.disputed && !normalizeTrackId(observation?.observedTrackId));
        if (tab.latest === input) tab.conflict = conflict ? { page: input.page, trackId: state?.trackId } : null;
        if (conflict) {
          // Do not pair the visible title with either disputed ID. Keep the
          // live bridge selection until agreement or a display-only close.
          if (input.captured && state.title) {
            const display = displaySnapshot(state);
            if (bridge) input.closeSnapshot = { token, browserCommands: browserChannel.available !== false,
              clientId: source.id, state: display };
            if (tab.latest === input && !tab.closed) void lastPlayer?.observe(source, display, false, foreground);
          }
          return token ? pairedIdle : idle;
        }
        state = !observation && input.captured ? displaySnapshot(state) : merged;
        if (tab.latest === input && !tab.closed && state?.title) {
          const identity = await identities.observe(source.id, input.page,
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
