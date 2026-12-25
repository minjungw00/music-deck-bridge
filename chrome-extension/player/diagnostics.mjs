import { sameOwner } from './state.mjs';
import { transportButton } from './dom.mjs';

export function createDiagnostics(type, held) {
  let snapshot, fault = null, input = null;
  const exceptionName = value => ['Error', 'TypeError', 'ReferenceError', 'NotAllowedError',
    'InvalidStateError', 'SecurityError', 'AbortError', 'NotSupportedError'].includes(value) ? value : 'Other';
  const info = {
    phase: 'prepare',
    observe(state) { snapshot = state; return state; },
    capture(state) {
      // Capture primitives before a site error can clear media/selection.
      input = { state: state.state, apiReady: state.apiReady, mediaReady: state.media?.readyState,
        mediaPaused: state.media?.paused,
        hasTrack: Boolean(state.key), action: info.phase, api: state.apiSource,
        userActive: globalThis.navigator?.userActivation?.isActive ?? null,
        userEverActive: globalThis.navigator?.userActivation?.hasBeenActive ?? null };
    },
    recordFault(source, code, exception, phase = info.phase) {
      fault = { source, phase, code: Number.isInteger(code) && code >= 0 && code <= 999 ? code : null,
        exception: exception ? exceptionName(exception) : null };
    },
    trace() { return { held, state: snapshot?.state ?? null,
      inputState: input?.state ?? null, inputAction: input?.action ?? null }; },
    failure(reason, startupAttempts, readinessRetries) {
      let buttonState = null, buttonCount = null, disabledBy = null;
      try {
        const match = transportButton(type);
        buttonState = match.status;
        buttonCount = match.count;
        disabledBy = match.disabledBy;
      } catch { /* A site exception must not prevent reporting the original fault. */ }
      return { ok: false, reason, diagnostic: {
        phase: info.phase, source: fault?.source || 'observation', errorPhase: fault?.phase || info.phase,
        code: fault?.code ?? null, exception: fault?.exception ?? null,
        state: [-1, 0, 1, 2, 3, 5].includes(snapshot?.state) ? snapshot.state : null,
        apiReady: snapshot?.apiReady === true,
        mediaReady: [0, 1, 2, 3, 4].includes(snapshot?.media?.readyState) ? snapshot.media.readyState : null,
        mediaPaused: snapshot?.media?.paused ?? null,
        hasTrack: Boolean(snapshot?.key), playable: snapshot?.playable !== false,
        inputState: [-1, 0, 1, 2, 3, 5].includes(input?.state) ? input.state : null,
        inputApiReady: input?.apiReady ?? null,
        inputMediaReady: [0, 1, 2, 3, 4].includes(input?.mediaReady) ? input.mediaReady : null,
        inputMediaPaused: input?.mediaPaused ?? null,
        inputHasTrack: input?.hasTrack ?? null,
        inputAction: input?.action ?? null, inputApi: input?.api ?? null,
        inputUserActive: input?.userActive ?? null, inputUserEverActive: input?.userEverActive ?? null,
        startupAttempts, readinessRetries,
        button: buttonState, buttonCount, disabledBy, queue: snapshot?.queue ?? null,
        queueReady: snapshot?.queueReady ?? null,
      } };
    },
  };
  return info;
}

export function createPlayerEvents(diagnostic, navigation) {
  let blocked = false, failed = false, seeked = false, source, media;
  const onBlocked = () => { blocked = true; };
  const onError = event => {
    failed = true;
    diagnostic.recordFault('site-event', typeof event === 'number' ? event : event?.data);
  };
  const onSeeked = () => { seeked = true; };
  return {
    get subscribed() { return Boolean(source); },
    get seeked() { return seeked; },
    subscribe(state) {
      source = state;
      diagnostic.phase = 'subscribe';
      source.api?.addEventListener?.('onAutoplayBlocked', onBlocked);
      source.api?.addEventListener?.('onError', onError);
    },
    watchSeek(value) {
      media = value;
      media?.addEventListener?.('seeked', onSeeked);
    },
    reject(error, phase = 'play-api') {
      diagnostic.recordFault(phase === 'pause-api' ? 'pause-rejection' : 'play-rejection', null, error?.name, phase);
      if (phase === 'play-api' && error?.name === 'NotAllowedError') blocked = true;
      else failed = true;
    },
    failure(state) {
      // Navigation may change the song and index, never the player that
      // received the preparatory Play or the navigation click.
      if (navigation && source && !sameOwner(source, state)) return 'player-changed';
      if (blocked) return 'autoplay-blocked';
      if (failed) return 'player-error';
      if (state.media?.error) {
        diagnostic.recordFault('media', state.media.error.code);
        return 'player-error';
      }
      return null;
    },
    cleanup() {
      source?.api?.removeEventListener?.('onAutoplayBlocked', onBlocked);
      source?.api?.removeEventListener?.('onError', onError);
      media?.removeEventListener?.('seeked', onSeeked);
    },
  };
}
