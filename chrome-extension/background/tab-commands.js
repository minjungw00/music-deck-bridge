'use strict';
(function (root) {
  const { isBrowserCommand, isQueueControl, isRatingCommand, isVolumeAdjustment, dispatchBudget } = root.MusicDeckCommandPolicy;
  const { normalizeTrackId } = root.MusicDeckTrackIdentity;
  const MUSIC_URL = 'https://music.youtube.com/';

  function createTabCommandExecutor({ chrome, contentScripts, blocked = () => false }) {
    let lastFailure = null;
    const playbackTrace = [];
    const development = (globalThis.MusicDeckBuildVersion || chrome.runtime.getManifest?.().version_name)?.endsWith('-dev');
    const actions = ['play-button', 'pause-button', 'play-api', 'pause-api', 'navigate-button'];
    const phases = ['prepare', 'subscribe', ...actions, 'confirm', 'dispatch', 'result'];
    const faultSources = ['observation', 'site-event', 'media', 'play-rejection', 'pause-rejection', 'exception',
      'missing-result', 'script-execution', 'result-transport'];
    const exceptions = ['Error', 'TypeError', 'ReferenceError', 'NotAllowedError', 'InvalidStateError',
      'SecurityError', 'AbortError', 'NotSupportedError', 'Other'];
    const traceReasons = new Set(['command-superseded', 'command-timeout', 'player-changed', 'player-not-ready',
      'playback-unconfirmed', 'autoplay-blocked', 'player-error']);
    function recordTrace(id, stage, fields = {}) {
      if (!id) return;
      const entry = Object.freeze({ id, stage, ...fields });
      playbackTrace.push(entry);
      if (playbackTrace.length > 48) playbackTrace.shift();
      console.info?.('Music Deck Bridge playback trace:', JSON.stringify(entry));
    }
    function saveFailure(type, result) {
      if (!['player-error', 'player-not-ready', 'playback-unconfirmed', 'autoplay-blocked', 'delivery-uncertain',
        'command-superseded', 'player-changed', 'repeat-unavailable', 'shuffle-unavailable', 'receiver-unavailable', 'injection-unavailable', 'command-timeout'].includes(result?.reason)) return;
      const data = result.diagnostic || {};
      // Retain only bounded enums/numbers/booleans, never page text, IDs,
      // exception messages, URLs, playback metadata or credentials.
      lastFailure = Object.freeze({ command: type, reason: result.reason, observedAt: Date.now(),
        origin: result.origin, queueMs: result.queueMs, elapsedMs: result.elapsedMs,
        documentChanged: data.documentChanged === true,
        phase: phases.includes(data.phase) ? data.phase : null,
        source: faultSources.includes(data.source) ? data.source : null,
        errorPhase: phases.includes(data.errorPhase) ? data.errorPhase : null,
        code: Number.isInteger(data.code) && data.code >= 0 && data.code <= 999 ? data.code : null,
        exception: exceptions.includes(data.exception) ? data.exception : null,
        state: [-1, 0, 1, 2, 3, 5].includes(data.state) ? data.state : null,
        apiReady: typeof data.apiReady === 'boolean' ? data.apiReady : null,
        mediaReady: [0, 1, 2, 3, 4].includes(data.mediaReady) ? data.mediaReady : null,
        mediaPaused: typeof data.mediaPaused === 'boolean' ? data.mediaPaused : null,
        hasTrack: typeof data.hasTrack === 'boolean' ? data.hasTrack : null,
        playable: typeof data.playable === 'boolean' ? data.playable : null,
        inputState: [-1, 0, 1, 2, 3, 5].includes(data.inputState) ? data.inputState : null,
        inputApiReady: typeof data.inputApiReady === 'boolean' ? data.inputApiReady : null,
        inputMediaReady: [0, 1, 2, 3, 4].includes(data.inputMediaReady) ? data.inputMediaReady : null,
        inputMediaPaused: typeof data.inputMediaPaused === 'boolean' ? data.inputMediaPaused : null,
        inputHasTrack: typeof data.inputHasTrack === 'boolean' ? data.inputHasTrack : null,
        inputAction: actions.includes(data.inputAction) ? data.inputAction : null,
        inputApi: ['none', 'player-bar', 'movie-player'].includes(data.inputApi) ? data.inputApi : null,
        inputUserActive: typeof data.inputUserActive === 'boolean' ? data.inputUserActive : null,
        inputUserEverActive: typeof data.inputUserEverActive === 'boolean' ? data.inputUserEverActive : null,
        disabledBy: ['button', 'ancestor'].includes(data.disabledBy) ? data.disabledBy : null,
        buttonCount: Number.isInteger(data.buttonCount) && data.buttonCount >= 0 ? Math.min(100, data.buttonCount) : null,
        queue: ['ready', 'empty', 'error', 'unknown'].includes(data.queue) ? data.queue : null,
        button: ['missing', 'hidden', 'disabled', 'enabled'].includes(data.button) ? data.button : null,
        queueReady: typeof data.queueReady === 'boolean' ? data.queueReady : null,
        readinessRetries: Number.isInteger(data.readinessRetries) && data.readinessRetries >= 0 && data.readinessRetries <= 1000
          ? data.readinessRetries : null,
        startupAttempts: Number.isInteger(data.startupAttempts) && data.startupAttempts >= 0 && data.startupAttempts <= 4
          ? data.startupAttempts : null });
      console.warn('Music Deck Bridge playback diagnostic:', JSON.stringify(lastFailure));
    }
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    // Playback ordering is owned by the MAIN player queue. Serialize only
    // related controls here, so a missing rating cannot hold up Pause.
    const pending = new Map();
    async function performBrowserCommand(command, stillPaired = async () => true, diagnostic = {}, onAccepted = () => {}) {
      if (!isBrowserCommand(command?.type)) return false;
      const received = Date.now();
      const type = command.type;
      const group = isRatingCommand(type) ? 'rating' : isVolumeAdjustment(type) || type === 'mute' ? 'volume' :
        isQueueControl(type) ? type : null;
      const key = group && Number.isInteger(command.preferredTabId) && !command.nativeLaunched &&
        !command.startup && !command.queueStartup ? [command.preferredTabId, command.pageId, group].join('/') : null;
      let released = false;
      function release() {
        if (released) return;
        released = true;
        onAccepted();
      }
      const run = () => execute(command, stillPaired, diagnostic, release, received, key);
      if (!key) return run();
      const prior = pending.get(key);
      if (prior) release();
      const operation = prior ? prior.then(run, run) : run();
      pending.set(key, operation);
      try { return await operation; }
      finally { if (pending.get(key) === operation) pending.delete(key); }
    }
    async function execute(command, stillPaired, diagnostic, onAccepted, received, group) {
      const start = Date.now();
      const issued = Number.isFinite(command.issuedAt) ? Math.min(received, command.issuedAt) : received;
      const origin = ['deck', 'popup', 'standalone'].includes(command.source) ? command.source : 'unknown';
      function recordFailure(type, result) {
        saveFailure(type, { ...result, origin, queueMs: Math.min(60000, Math.max(0, start - issued)),
          elapsedMs: Math.min(60000, Math.max(0, Date.now() - issued)) });
      }
      const failed = reason => { diagnostic.reason = reason; return false; };
      const traceId = development && command.type === 'toggle' && /^[a-f0-9]{24}$/.test(command.id) ? command.id : null;
      recordTrace(traceId, 'extension-received');
      const queueStartup = isQueueControl(command.type) && command.queueStartup === true;
      const expiresAt = Math.min(Number(command.expiresAt) || received + 30000, received + 30000);
      let deadline = expiresAt;
      const retryLater = () => wait(Math.min(200, Math.max(0, deadline - Date.now())));
      const allowed = async (confirm = false) => !blocked() && Date.now() < deadline && await stillPaired(confirm) && !blocked() && Date.now() < deadline;
      const denied = () => {
        const reason = blocked() ? 'protocol-incompatible' : ['bridge-unavailable', 'player-changed'].includes(diagnostic.reason) ? diagnostic.reason :
          Date.now() >= deadline ? 'command-timeout' : 'authorization-lost';
        recordFailure(command.type, { reason });
        return failed(reason);
      };
      if (!await allowed()) return denied();
      const query = () => chrome.tabs.query({ url: MUSIC_URL + '*' });
      const select = tabs => tabs.find(tab => tab.id === command.preferredTabId) || tabs.find(tab => tab.active) || tabs[0];
      let tab = select(await query());
      // A closed tab can still be in the bridge snapshot when a new Deck
      // input intentionally opens Music. Pin the newly created page on injection.
      let pageId = tab ? command.pageId : undefined;
      function changedDocument() {
        recordFailure(command.type, { reason: 'player-changed', diagnostic: { documentChanged: true } });
        return failed('player-changed');
      }
      if (pageId && tab?.id !== command.preferredTabId) return changedDocument();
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
      const type = command.type === 'toggle' && opened ? 'play' : command.type;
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
        let result;
        let accepted = false;
        try {
          const trackKey = !opened && (!resuming || command.pageId) ? command.trackKey : undefined;
          result = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-command', id: command.id, pageId,
            expiresAt, dispatchBy: deadline, dispatchOnly: true, command: {
              type,
              amount: command.amount, trackKey, allowCurrentTrack: !trackKey,
              ...(command.playerKey ? { playerKey: command.playerKey } : {}),
              ...(queueStartup ? { queueStartup: true } : {}),
              ...(traceId ? { trace: true } : {}),
            } }, { frameId: 0 });
          if (result?.pending) {
            // Receipt starts an ordered MAIN-world dispatch operation. Keep its
            // final ACK separate so the listener can receive later controls.
            accepted = true;
            recordTrace(traceId, 'player-received', { type });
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
        if (traceId) {
          const observation = result?.trace;
          const states = [-1, 0, 1, 2, 3, 5];
          recordTrace(traceId, 'player-result', { type, held: typeof observation?.held === 'boolean' ? observation.held : null,
            result: result?.ok ? 'ok' : result?.retry ? 'retry' : traceReasons.has(result?.reason) ? result.reason : 'failed',
            inputState: states.includes(observation?.inputState) ? observation.inputState : null,
            state: states.includes(observation?.state) ? observation.state : null,
            inputAction: actions.includes(observation?.inputAction) ? observation.inputAction : null });
        }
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

    return { perform: performBrowserCommand,
      get lastFailure() { return lastFailure; },
      get playbackTrace() { return playbackTrace.slice(); } };
  }

  root.MusicDeckTabCommands = Object.freeze({ create: createTabCommandExecutor, MUSIC_URL });
})(globalThis);
