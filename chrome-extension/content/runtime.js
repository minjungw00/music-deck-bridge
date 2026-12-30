'use strict';
(function (root) {
  function startContentRuntime({ chrome, document, events, current, activeBar, isVolumeSlider, onPlaylistChange, createCommands, pageId }) {
    let active = true;
    const command = createCommands({ isActive: () => active, scheduleSync });
    const browserRequests = new Map();
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      if (!['bridge-command', 'bridge-toggle', 'bridge-command-result', 'bridge-refresh', 'bridge-guard', 'bridge-volume-next', 'bridge-volume-check'].includes(message?.type) ||
          sender.id !== chrome.runtime.id || sender.tab || !active) return;
      if (message.pageId && message.pageId !== pageId) {
        respond({ ok: false, reason: 'player-changed', diagnostic: { documentChanged: true } });
        return false;
      }
      if (message.type === 'bridge-volume-next' || message.type === 'bridge-volume-check') {
        const ok = !!message.pageId && typeof message.volumeWaitId === 'string' && /^[a-f0-9-]{36}$/.test(message.volumeWaitId);
        const prefix = message.type === 'bridge-volume-next' ? 'mdb-volume-' : 'mdb-volume-check-';
        if (ok) events.dispatchEvent(new Event(prefix + message.volumeWaitId));
        respond({ ok });
        return false;
      }
      if (message.type === 'bridge-guard') {
        const ok = Boolean(pageId && message.pageId === pageId && message.record?.phase);
        if (ok) root.window.__MUSIC_DECK_BRIDGE_GUARD__ = message.record;
        respond({ ok });
        return false;
      }
      const now = root.MusicDeckContentMetadata.pageNow(message.pageClock);
      if (Number.isFinite(message.expiresAt) && now >= message.expiresAt) {
        respond({ ok: false }); return false;
      }
      if (message.type !== 'bridge-command-result' && now >= message.dispatchBy) {
        respond({ ok: false, reason: 'command-timeout' }); return false;
      }
      if (message.type === 'bridge-refresh') {
        const state = current();
        if (!message.pageId || !state.trackConfirmed) {
          respond({ ok: false, reason: 'player-not-ready' }); return false;
        }
        // A background tab's periodic timer may have been throttled. Publish
        // only the observation here, never a playback input.
        chrome.runtime.sendMessage({ type: 'sync', state })
          .then(result => respond({ ok: active && result?.paired === true && !result.idle }))
          .catch(() => respond({ ok: false }));
        return true;
      }
      const input = message.type === 'bridge-toggle' ? { type: 'toggle' } : message.command;
      const id = typeof message.id === 'string' ? message.id : null;
      let request = id && browserRequests.get(id);
      const forgetRetry = result => {
        if (result.retry && browserRequests.get(id) === request) browserRequests.delete(id);
      };
      if (message.type === 'bridge-command-result') {
        if (!request) {
          respond({ ok: false, reason: 'playback-unconfirmed', diagnostic: { phase: 'result', source: 'missing-result' } });
          return false;
        }
        if (!request.result) {
          request.result = request.receipt.then(dispatched => dispatched.pending ?
            command({ type: 'playback-result', pending: dispatched.pending }) : dispatched)
            .catch(() => ({ ok: false, reason: 'playback-unconfirmed', diagnostic: { phase: 'result', source: 'result-transport' } }));
          request.result.then(forgetRetry);
        }
        request.result.then(respond);
        return true;
      }
      if (!request) {
        const receipt = command({ ...input, pageClock: message.pageClock, dispatchBy: message.dispatchBy,
          expiresAt: message.expiresAt, dispatchOnly: Boolean(id) && message.dispatchOnly === true })
          .catch(() => ({ ok: false }));
        request = { receipt, result: null };
        if (id) {
          browserRequests.set(id, request);
          receipt.then(forgetRetry);
          while (browserRequests.size > 100) browserRequests.delete(browserRequests.keys().next().value);
        }
      }
      request.receipt.then(respond);
      return true;
    });
    let listenerGeneration = 0;
    let parked = false;
    let inFlight = false;
    let resync = false;
    let syncTimer = null;
    let styleOnly = false;
    let lastSnapshot;
    const { ticks } = root.MusicDeckCommandPolicy;
    let lastRead = -Infinity;
    let submittedTrack = '';
    const selection = state => state.trackConfirmed ? JSON.stringify([state.trackId, state.title, state.artist]) : '';
    const metadataKey = state => JSON.stringify({ ...state, positionSeconds: null });
    async function synchronize(fromStyle = false) {
      if (!active || inFlight) return;
      // A heartbeat can satisfy an already queued DOM read. It must still
      // collect MAIN-only evidence even if the visible labels haven't moved.
      if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
      inFlight = true;
      lastRead = ticks();
      try {
        if (observer) observePlayerBar(activeBar());
        const state = current();
        if (fromStyle && lastSnapshot && metadataKey(state) === metadataKey(lastSnapshot)) return;
        submittedTrack = selection(state);
        const result = await chrome.runtime.sendMessage({ type: 'sync', state });
        lastSnapshot = state;
        // The regular heartbeat detects a replacement worker or an older
        // plugin. A running legacy poll is never duplicated or cancelled.
        if (active && parked && !result?.browserCommands) void listen();
        if (active && result?.paired && Array.isArray(result.commands)) {
          for (const c of result.commands) void command(c).catch(() => {});
        }
      } catch { /* Service worker or PWA restarting. */ }
      finally {
        inFlight = false;
        if (resync) { resync = false; scheduleSync(0); }
      }
    }
    function scheduleSync(delay=80, fromStyle = false) {
      if (!active) return;
      if (syncTimer) {
        if (!fromStyle) styleOnly = false;
        return;
      }
      styleOnly = fromStyle;
      const elapsed = ticks() - lastRead;
      syncTimer = setTimeout(() => {
        syncTimer = null;
        if (inFlight) resync = true;
        else void synchronize(styleOnly);
      }, Math.max(delay, 90 - elapsed));
    }
    // Independent one-shot long-poll. A command wakes this immediately instead
    // of waiting for the next periodic metadata update.
    async function listen() {
      parked = false;
      const generation = ++listenerGeneration;
      while (active && generation === listenerGeneration) {
        try {
          const response = await chrome.runtime.sendMessage({ type: 'listen' });
          if (!active || generation !== listenerGeneration) return;
          if (response?.paired && Array.isArray(response.commands)) {
            for (const c of response.commands) void command(c).catch(() => {});
            if (response.browserCommands === true) { parked = true; return; }
            if (response.commands.length) continue;
            if (response.idle) await new Promise(resolve => setTimeout(resolve, 300));
          } else if (!response?.paired) {
            await new Promise(resolve => setTimeout(resolve, 750));
          }
        } catch {
          if (active) await new Promise(resolve => setTimeout(resolve, 750));
        }
      }
    }
    let clock = null;
    // DOM mutations request a fresh snapshot. They carry no command
    // authority and need no mutation history or label reconstruction.
    // A missing player resolves to undefined. Use null for a disconnected observer.
    let observedBar = null;
    const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(records => {
      if (observedBar || activeBar()) scheduleSync(40, records.length > 0 &&
        records.every(record => record.type === 'attributes' && record.attributeName === 'style'));
    });
    function observePlayerBar(bar) {
      if (bar === observedBar) return;
      observer.disconnect();
      if (bar) observer.observe(bar, { childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'aria-hidden', 'inert', 'src', 'title', 'aria-label', 'style', 'aria-valuenow', 'aria-pressed', 'like-status',
          'aria-disabled', 'disabled', 'hidden', 'icon', 'shuffle-on'] });
      // Observe direct replacement without watching mutations across the whole site.
      if (bar?.parentElement) observer.observe(bar.parentElement, { childList: true });
      if (!bar && document.body) observer.observe(document.body, { childList: true, subtree: true });
      observedBar = bar;
    }
    function startSynchronization() {
      clock = setInterval(synchronize, 800);
      void synchronize();
      void listen();
    }
    onPlaylistChange?.(() => scheduleSync(20));
    document.addEventListener('volumechange', () => scheduleSync(60), true);
    document.addEventListener('change', event => {
      if (isVolumeSlider(event.target)) scheduleSync(60);
    }, true);
    document.addEventListener('play', () => scheduleSync(60), true);
    document.addEventListener('pause', () => scheduleSync(60), true);
    document.addEventListener('seeked', () => scheduleSync(60), true);
    document.addEventListener('ended', () => scheduleSync(60), true);
    events.addEventListener('pagehide', () => {
      // The page can close before an already scheduled title update runs.
      try {
        const state = current();
        const track = selection(state);
        if (track && track !== submittedTrack) void chrome.runtime.sendMessage({ type: 'sync', state }).catch(() => {});
      } catch { /* The extension context can already be gone during shutdown. */ }
      active = false;
      listenerGeneration++;
      observer?.disconnect();
      observedBar = null;
      clearInterval(clock);
      clearTimeout(syncTimer);
      syncTimer = null;
    });
    // Back/forward cache and background-tab activation may resume a suspended page.
    events.addEventListener('pageshow', event => {
      if (event.persisted && !active) {
        active = true;
        startSynchronization();
      }
    });
    events.addEventListener('resize', () => scheduleSync(40));
    events.addEventListener('focus', () => scheduleSync(20));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) scheduleSync(20);
    });
    startSynchronization();
  }
  root.MusicDeckContentRuntime = Object.freeze({ start: startContentRuntime });
})(globalThis);
