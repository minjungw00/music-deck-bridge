'use strict';
(function (root) {
  const states = [-1, 0, 1, 2, 3, 5];
  const mediaStates = [0, 1, 2, 3, 4];
  const actions = ['play-button', 'pause-button', 'play-api', 'pause-api', 'navigate-button'];
  const phases = ['prepare', 'subscribe', ...actions, 'confirm', 'dispatch', 'result'];
  const faultSources = ['observation', 'site-event', 'media', 'play-rejection', 'pause-rejection', 'exception',
    'missing-result', 'script-execution', 'result-transport'];
  const exceptions = ['Error', 'TypeError', 'ReferenceError', 'NotAllowedError', 'InvalidStateError',
    'SecurityError', 'AbortError', 'NotSupportedError', 'Other'];
  const traceReasons = new Set(['command-superseded', 'command-timeout', 'player-changed', 'player-not-ready',
    'playback-unconfirmed', 'autoplay-blocked', 'player-error']);
  const failureReasons = new Set([...traceReasons, 'site-access-required', 'target-ambiguous', 'delivery-uncertain', 'repeat-unavailable',
    'shuffle-unavailable', 'receiver-unavailable', 'injection-unavailable']);

  const flag = value => typeof value === 'boolean' ? value : null;
  const allowed = (value, choices) => choices.includes(value) ? value : null;
  const count = (value, max) => Number.isInteger(value) && value >= 0 && value <= max ? value : null;

  // Keep paired and standalone diagnostics independent, even in one worker.
  function create() {
    let lastFailure = null;
    const playbackTrace = [];
    function recordTrace(id, stage, fields = {}) {
      if (!id) return;
      const entry = Object.freeze({ id, stage, ...fields });
      playbackTrace.push(entry);
      if (playbackTrace.length > 48) playbackTrace.shift();
      console.info?.('Music Deck Bridge playback trace:', JSON.stringify(entry));
    }
    function saveFailure(type, result) {
      if (!failureReasons.has(result?.reason)) return;
      const data = result.diagnostic || {};
      // Retain only bounded enums/numbers/booleans, never page text, IDs,
      // exception messages, URLs, playback metadata or credentials.
      lastFailure = Object.freeze({ command: type, reason: result.reason, observedAt: Date.now(),
        origin: result.origin, queueMs: result.queueMs, elapsedMs: result.elapsedMs,
        documentChanged: data.documentChanged === true,
        phase: allowed(data.phase, phases),
        source: allowed(data.source, faultSources),
        errorPhase: allowed(data.errorPhase, phases),
        code: count(data.code, 999),
        exception: allowed(data.exception, exceptions),
        state: allowed(data.state, states),
        apiReady: flag(data.apiReady),
        mediaReady: allowed(data.mediaReady, mediaStates),
        mediaPaused: flag(data.mediaPaused),
        hasTrack: flag(data.hasTrack),
        playable: flag(data.playable),
        inputState: allowed(data.inputState, states),
        inputApiReady: flag(data.inputApiReady),
        inputMediaReady: allowed(data.inputMediaReady, mediaStates),
        inputMediaPaused: flag(data.inputMediaPaused),
        inputHasTrack: flag(data.inputHasTrack),
        inputAction: allowed(data.inputAction, actions),
        inputApi: allowed(data.inputApi, ['none', 'player-bar', 'movie-player']),
        inputUserActive: flag(data.inputUserActive),
        inputUserEverActive: flag(data.inputUserEverActive),
        disabledBy: allowed(data.disabledBy, ['button', 'ancestor']),
        buttonCount: Number.isInteger(data.buttonCount) && data.buttonCount >= 0 ? Math.min(100, data.buttonCount) : null,
        queue: allowed(data.queue, ['ready', 'empty', 'error', 'unknown']),
        button: allowed(data.button, ['missing', 'hidden', 'disabled', 'enabled', 'ambiguous']),
        queueReady: flag(data.queueReady),
        readinessRetries: count(data.readinessRetries, 1000),
        startupAttempts: count(data.startupAttempts, 4) });
      console.warn('Music Deck Bridge playback diagnostic:', JSON.stringify(lastFailure));
    }
    function recordResult(traceId, type, result) {
      if (!traceId) return;
      const observation = result?.trace;
      const outcome = result?.ok ? 'ok' : result?.retry ? 'retry' : traceReasons.has(result?.reason) ? result.reason : 'failed';
      if (root.MusicDeckCommandPolicy.isVolumeCommand(type)) {
        recordTrace(traceId, 'volume-result', { type, result: outcome,
          action: allowed(observation?.action, ['mute', 'unmute', 'adjust', 'blocked']),
          beforeMuted: flag(observation?.beforeMuted), afterMuted: flag(observation?.afterMuted),
          before: count(observation?.before, 100), after: count(observation?.after, 100),
          target: count(observation?.target, 100), writes: count(observation?.writes, 2) });
        return;
      }
      recordTrace(traceId, 'player-result', { type, held: flag(observation?.held),
        result: outcome,
        inputState: allowed(observation?.inputState, states),
        state: allowed(observation?.state, states),
        inputAction: allowed(observation?.inputAction, actions) });
    }
    return { recordTrace, recordResult, saveFailure,
      get lastFailure() { return lastFailure; },
      get playbackTrace() { return playbackTrace.slice(); } };
  }
  root.MusicDeckCommandDiagnostics = Object.freeze({ create });
})(globalThis);
