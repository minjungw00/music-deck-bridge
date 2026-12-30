'use strict';
(function (root) {
  const { playlistPolicy } = root.MusicDeckCommandPolicy;
  function createPlayerSyncService({ chrome, client, browserChannel, pageControls, lastPlayer, temporarySelection, readOpenList }) {
    const identities = lastPlayer?.identities ?? root.MusicDeckTrackMemory.create(chrome.scripting, chrome.tabs, chrome.storage?.session);
    const { post, pairedToken } = client;
    const { playerPlayback } = pageControls;
    const removedTabs = new Set(), tabs = new Map(), closing = new Set(), unacknowledged = new Set();
    const popups = new Set();
    // Only the selected, paired player receives visible Deck destinations.
    // Keep these in the worker, never in the content-script reply.
    let selected;
    function publishMembership({ playerId, trackEpoch, videoId, id, status }) {
      const tab = tabs.get(Number(playerId));
      const watch = tab?.watch;
      if (!watch || selected !== tab || tab.closed || !watch.ids.has(id) || watch.trackEpoch !== trackEpoch ||
          watch.videoId !== videoId || !playlistPolicy.observedMembership(status)) return;
      const { token, pageId } = watch;
      const issued = performance.now();
      // Preserve observation order without delaying the popup or retrying an edit.
      tab.updates = (tab.updates || Promise.resolve()).then(async () => {
        if (await pairedToken() !== token || tab.closed || client.blocked() || selected !== tab ||
            tab.watch?.pageId !== pageId || tab.watch?.trackEpoch !== trackEpoch || tab.watch.videoId !== videoId ||
            !tab.watch.ids.has(id) || performance.now() - issued > 2000) return;
        await post('/playlist-membership', { token, clientId: String(playerId), pageId, trackEpoch, videoId, id, status }, 1200);
      }).catch(() => {});
    }
    function watchedList(url, token) {
      if (!readOpenList || !url || !token || selected?.watch?.token !== token) return;
      const location = new URL(url);
      const ids = location.searchParams.getAll('list');
      if (location.pathname === '/playlist' && ids.length === 1 && selected.watch.ids.has(ids[0])) return ids[0];
    }
    // Use the existing player heartbeat as a change hint. Only a single,
    // already loaded destination may supply evidence for the selected song.
    async function inspectChange(tab, tabId, page, id, shape, watch) {
      if (!id || !shape || !watch) { tab.shape = undefined; return; }
      // Reloading a list can replace a song without changing its length.
      const signature = JSON.stringify([page, id, watch.playerId, watch.trackEpoch, shape]);
      if (tab.shape === signature || tab.inspecting) return;
      tab.inspecting = true;
      try {
        const status = await readOpenList(tabId, id, watch.videoId);
        if (!status || tab.closed || tab.latest?.page !== page || selected?.watch?.token !== watch.token ||
            selected.watch.trackEpoch !== watch.trackEpoch) return;
        tab.shape = signature;
        publishMembership({ ...watch, id, status });
      } finally { tab.inspecting = false; }
    }
    chrome.runtime?.onConnect?.addListener(port => {
      if (port.name !== 'player-updates' || port.sender?.tab ||
          port.sender?.url !== chrome.runtime.getURL('popup.html')) return;
      popups.add(port);
      port.onDisconnect.addListener(() => popups.delete(port));
    });
    function notifyControlChange(tab, id, state) {
      if (!popups.size) { tab.controls = undefined; return; }
      // Ignore heartbeat and progress updates. Only the plugin can choose
      // the active player, so send a refresh hint, never a player snapshot.
      const controls = root.MusicDeckPlayerFields.controlSignature(state);
      if (tab.controls === controls) return;
      tab.controls = controls;
      for (const port of popups) {
        try { port.postMessage(id); }
        catch { popups.delete(port); }
      }
    }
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
      const input = { revision: identities.begin(), captured: sender.frameId === 0 && state?.trackConfirmed === true,
        page };
      tab.latest = input;
      // Commit the visible title even if MAIN enrichment loses a closing tab.
      if (input.captured) {
        input.pendingDisplay = displaySnapshot(state);
        const pending = identities.pending(source.id, page);
        const loading = identities.loadingUrl(source.id, page);
        // Preserve a matching startup URL during each read. It remains
        // display-only, and a different URL or a conflict revokes it.
        const provisional = pending && !(loading && loading === state.trackId) ? input.pendingDisplay : state;
        void lastPlayer?.observe(source, provisional, true);
      }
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
        // Keep publishing both players, but don't let our own temporary
        // menu activation change the user's priority between paused songs.
        if (tab && temporarySelection?.(tab)) return undefined;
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
        const watch = selected?.watch;
        const list = bridge && watchedList(source.url, token);
        let observation;
        try {
          const [result] = await chrome.scripting.executeScript({ target: { tabId: source.id, frameIds: [0] },
            world: 'MAIN', func: playerPlayback, args: [{ type: 'state', ...(list && { watchPlaylist: true }) }] });
          if (documentId && result?.documentId && documentId !== result.documentId) return pairedIdle;
          observation = result?.result;
        } catch { /* A tab can close between the two reads. */ }
        foreground = await readingForeground;
        if (tab.latest !== input) return pairedIdle;
        void inspectChange(tab, source.id, input.page, list, observation?.playlistShape, watch).catch(() => {});
        const merged = await identities.observe(source.id, input.page, state, input.revision, observation);
        if (tab.latest !== input) return pairedIdle;
        state = tab.closed && (!merged || merged.displayOnly) ? input.pendingDisplay : merged;
        if (!state) return pairedIdle;
        if (!tab.closed) {
          input.pendingDisplay = null;
          // Keep only an unopposed startup URL in the local loading record.
          // It lets an already accepted restore wait, never start a new one.
          const loading = identities.loadingUrl(source.id, input.page);
          const saved = loading ? { ...state, trackId: loading } : state;
          void lastPlayer?.observe(source, saved, false, foreground);
        }
      }
      const inactive = token ? pairedIdle : idle;
      const send = async () => {
        if (tab.latest !== input || tab.retiring || (tab.closed && !input.captured)) return inactive;
        // A different tab may have become the saved selection while the
        // final read or a preceding publication was still pending.
        if (tab.finishClose && !tab.finishClose(state)) return inactive;
        if (!bridge || client.blocked()) return inactive;
        // A closed, playing tab still outranks a paused successor in the
        // plugin until /player-closed arrives. Drain only requests already
        // sent to the plugin. Superseded page reads must not hold this up.
        if (input.captured && closing.size) {
          const others = [...closing].filter(other => other !== tab);
          if (others.length) await Promise.all(others.map(retire));
          if (tab.latest !== input || tab.retiring || client.blocked()) return inactive;
        }
        const snapshot = { state: { ...state, workerId: browserChannel.workerId }, ...(foreground && { foreground }) };
        tab.inFlight = forward('/sync', { token, clientId: source.id, browserCommands: browserChannel.available !== false,
          playlistUpdates: true, ...snapshot }, undefined, result => {
          if (result.selected) selected = tab;
          else if (selected === tab) selected = undefined;
          tab.watch = result.selected && Array.isArray(result.playlistKeys) && state.trackEpoch && {
            token, playerId: source.id, pageId: state.pageId, trackEpoch: state.trackEpoch,
            videoId: root.MusicDeckTrackIdentity.restorableTrackId(state), ids: new Set(result.playlistKeys),
          };
        });
        try {
          const result = await tab.inFlight;
          if (!tab.closed) notifyControlChange(tab, source.id, state);
          return result;
        }
        catch (error) {
          if (input.captured) input.failed = { token, snapshot };
          throw error;
        }
        finally { tab.inFlight = null; }
      };
      // Documents in the same tab can overlap during navigation or pagehide.
      // Finish an in-flight publication before sending its replacement.
      if (!bridge) return send();
      const publication = tab.publication ? tab.publication.then(send, send) : Promise.resolve(send());
      tab.publication = publication;
      try { return await publication; }
      finally { if (tab.publication === publication) tab.publication = null; }
    }
    async function publish(route, body, timeout) {
      if (unacknowledged.size) body.closedClientIds = [...unacknowledged];
      const result = await post(route, body, timeout);
      if (body.closedClientIds && result.retired === true) {
        for (const id of body.closedClientIds) unacknowledged.delete(id);
      }
      return result;
    }
    async function forward(route, body, timeout, observe) {
      const result = route === '/sync' ? await publish(route, body, timeout) : await post(route, body, timeout);
      observe?.(result);
      void browserChannel.start();
      return { paired: true, commands: result.commands || [], idle: result.idle === true };
    }
    function retire(tab) {
      return tab.retiring ??= (async () => {
        if (tab.inFlight) await Promise.allSettled([tab.inFlight]);
        // Only retirement is idempotent. Never replay a /sync response
        // carrying commands or wait indefinitely for a broken close route.
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const token = await pairedToken();
            if (!token) return;
            // Recover only the final selected snapshot, under its original
            // pairing. Closing cannot dequeue a command or revive the tab.
            const failed = tab.latest?.failed;
            const final = failed?.token === token && tab.finishClose?.(failed.snapshot.state);
            await publish('/player-closed', { token, clientId: tab.id, ...(final && failed.snapshot) }, 1000);
            return;
          } catch (error) {
            if (error?.compatibility || error?.httpStatus === 401) break;
          }
        }
        if (removedTabs.has(tab.id)) unacknowledged.add(tab.id);
      })().finally(() => closing.delete(tab));
    }
    function onRemoved(tabId) {
      if (removedTabs.has(tabId)) return;
      removedTabs.add(tabId);
      if (removedTabs.size > 1024) {
        const oldest = removedTabs.values().next().value;
        removedTabs.delete(oldest);
        unacknowledged.delete(oldest);
      }
      const tab = tabs.get(tabId) ?? { pending: [] };
      if (selected === tab) selected = undefined;
      tab.id = tabId;
      tab.closed = true;
      tab.finishClose = lastPlayer?.remove(tabId, tab.latest?.pendingDisplay);
      closing.add(tab);
      void (async () => {
        await Promise.allSettled(tab.pending);
        identities.remove(tabId);
        tabs.delete(tabId);
        await retire(tab);
      })().catch(() => {});
    }
    return { synchronize, onRemoved, publishMembership };
  }
  root.MusicDeckPlayerSyncService = Object.freeze({ create: createPlayerSyncService });
})(globalThis);
