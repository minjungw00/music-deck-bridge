'use strict';
(function (root) {
  const { isBrowserCommand, isQueueControl } = root.MusicDeckCommandPolicy;
  const { normalizeTrackId } = root.MusicDeckTrackIdentity;
  const MUSIC_URL = 'https://music.youtube.com/';

  function createTabCommandExecutor({ chrome, contentScripts, blocked = () => false }) {
    let lastFailure = null;
    const playbackTrace = [];
    const development = (globalThis.MusicDeckBuildVersion || chrome.runtime.getManifest?.().version_name)?.endsWith('-dev');
    const actions = ['play-button', 'play-api', 'pause-api', 'navigate-button'];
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
    function recordFailure(type, result) {
      if (!['player-error', 'player-not-ready', 'playback-unconfirmed', 'autoplay-blocked', 'delivery-uncertain',
        'player-changed', 'repeat-unavailable', 'shuffle-unavailable', 'receiver-unavailable', 'injection-unavailable', 'command-timeout'].includes(result?.reason)) return;
      const data = result.diagnostic || {};
      // Retain only bounded enums/numbers/booleans, never page text, IDs,
      // exception messages, URLs, playback metadata or credentials.
      lastFailure = Object.freeze({ command: type, reason: result.reason, observedAt: Date.now(),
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
    async function performBrowserCommand(command, stillPaired = async () => true, diagnostic = {}, onAccepted = () => {}) {
      const failed = reason => { diagnostic.reason = reason; return false; };
      if (!isBrowserCommand(command?.type)) return false;
      const traceId = development && command.type === 'toggle' && /^[a-f0-9]{24}$/.test(command.id) ? command.id : null;
      recordTrace(traceId, 'extension-received');
      const queueStartup = isQueueControl(command.type) && command.queueStartup === true;
      const deadline = Math.min(Number(command.expiresAt) || Date.now() + 30000, Date.now() + 30000);
      const allowed = async (confirm = false) => !blocked() && Date.now() < deadline && await stillPaired(confirm) && !blocked() && Date.now() < deadline;
      const denied = () => failed(blocked() ? 'protocol-incompatible' : ['bridge-unavailable', 'player-changed'].includes(diagnostic.reason) ? diagnostic.reason :
        Date.now() >= deadline ? 'command-timeout' : 'authorization-lost');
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
        } catch { diagnostic.reason = 'injection-unavailable'; await wait(200); continue; }
        if (!await allowed(true)) return denied();
        let result;
        let accepted = false;
        try {
          const trackKey = !opened && (!resuming || command.pageId) ? command.trackKey : undefined;
          result = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-command', id: command.id, pageId,
            expiresAt: deadline, dispatchOnly: true, command: {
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
              id: command.id, expiresAt: deadline }, { frameId: 0 });
          }
        } catch (error) {
          // A new tab can navigate between injection and messaging. Chrome's
          // missing-receiver error guarantees that this input was not delivered.
          // A closed/lost reply after delivery remains ambiguous and is not retried.
          if (!accepted && String(error?.message).includes('Receiving end does not exist')) {
            diagnostic.reason = 'receiver-unavailable';
            await wait(200);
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
        if (result?.ok) return true;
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
        await wait(200);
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
