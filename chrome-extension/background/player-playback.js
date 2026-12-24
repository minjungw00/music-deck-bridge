'use strict';
(function (root) {
  // Chrome serializes this function into MAIN. All helpers must stay inside it;
  // the worker module only publishes its entry point, never page data.
  async function playerPlayback(type, expiresAt, dispatchOnly = false, queueStartup = false, trace = false,
    dispatchBy, originTime) {
    // Also guard frame-based injection on browsers without a document target.
    if (originTime && originTime !== globalThis.performance?.timeOrigin) {
      return { ok: false, reason: 'player-changed', diagnostic: { documentChanged: true } };
    }
    if (dispatchBy && Date.now() >= dispatchBy) return { ok: false, reason: 'command-timeout' };
    const key = Symbol.for('music-deck-bridge.playback');
    const control = globalThis[key] ||= { sequence: 0, latest: 0, interrupt: 0,
      dispatch: Promise.resolve(), results: new Map() };
    if (type === 'result') return await readCompletion(expiresAt);
    if (type === 'state') {
      const state = readPlayer();
      const playbackConfirmed = state.playable && started(state);
      return { observedTrackId: state.videoId,
        playing: state.playing, playbackConfirmed, muted: state.muted,
        repeatMode: readQueueControl('repeat')?.mode ?? null, shuffleEnabled: readQueueControl('shuffle')?.mode ?? null,
        ...playbackTime(state) };
    }
    if (type === 'repeat' || type === 'shuffle') return await changeQueueControl();
    if (!['play', 'toggle', 'next', 'prev'].includes(type)) return { ok: false };

    const navigation = type === 'next' || type === 'prev';
    const selector = type === 'next' ? '.next-button' : type === 'prev' ? '.previous-button' : '.play-pause-button';
    const actionButton = () => findButton(selector).button;
    let readinessRetries = 0, waitingPlayer = null;
    const request = registerRequest();
    const { preceding, epoch } = request;
    let sequence;
    const expires = Number(expiresAt) || Infinity;
    let deadline = Math.min(expires, dispatchBy || Infinity, Date.now() + (dispatchOnly ? 30000 : 10000));
    const diagnostic = createDiagnostics();
    const events = createPlayerEvents();
    const recovery = createStartupRecovery();

    const operation = complete();
    const completion = request.result = trace ? operation.then(result => ({ ...result, trace: diagnostic.trace() })) : operation;
    if (!dispatchOnly) return await completion;
    return retainCompletion();

    function read() { return diagnostic.observe(readPlayer()); }
    function failure(reason) { return diagnostic.failure(reason, recovery.attempts); }
    function samePlayer(target, state) {
      if (target.api !== state.api || (Number.isInteger(target.index) && target.index !== state.index)) return false;
      if (!target.key || target.key === state.key) return true;
      // A cued player can expose its video ID only after playback starts.
      return !target.videoId && Boolean(state.videoId) && target.media === state.media &&
        target.key === target.mediaSource && target.mediaSource === state.mediaSource;
    }
    function playbackScopeError(state) {
      const target = request.target ?? preceding?.target;
      if (!target) return null;
      if (epoch !== control.playbackEpoch) return 'command-superseded';
      return samePlayer(target, state) ? null : 'player-changed';
    }
    function started(state) {
      return Number.isFinite(state.state) ? state.state === 1 : state.playing && state.media?.readyState >= 2;
    }
    function hidden(element) {
      return element.hidden || element.closest?.('[hidden], [inert], [aria-hidden="true"]') ||
        (element.checkVisibility ? !element.checkVisibility({ visibilityProperty: true }) :
          element.getClientRects?.().length === 0);
    }
    function disabledBy(element) {
      const aria = element.getAttribute('aria-disabled');
      if (element.disabled || element.hasAttribute?.('disabled') || aria === 'true') return 'button';
      if (element.closest?.('[disabled]')) return 'ancestor';
      const owner = element.closest?.('[aria-disabled="true"]');
      if (!owner) return null;
      if (owner.localName !== 'ytmusic-player-bar' || owner.parentElement?.closest('[aria-disabled="true"]')) return 'ancestor';
      return aria === 'false' ? null : 'bar';
    }
    function disabled(element) { return Boolean(disabledBy(element)); }
    function usable(button) { return button && !hidden(button) && !disabled(button); }
    function findButton(selector) {
      const path = 'ytmusic-player-bar ' + selector;
      const matches = [...document.querySelectorAll(path)];
      const visible = matches.filter(item => !hidden(item));
      const button = visible.find(item => !disabled(item));
      const lock = !button && visible.length ? disabledBy(visible[0]) : null;
      return { button, count: matches.length, disabledBy: lock === 'bar' ? 'ancestor' : lock,
        barOnly: lock === 'bar' && visible.length === 1,
        status: button ? 'enabled' : visible.length ? 'disabled' : matches.length ? 'hidden' : 'missing' };
    }
    function readQueueControl(command, details = {}) {
      const repeat = command === 'repeat';
      const owners = document.querySelectorAll('ytmusic-player-bar, ytmusic-player-controls');
      details.button = 'missing';
      details.buttonCount = 0;
      for (const owner of owners) {
        const buttons = [...owner.querySelectorAll(`yt-icon-button.${command}`)];
        details.buttonCount += buttons.length;
        const locked = repeat ? owner.isRepeatButtonDisabled === true :
          owner.isShuffleDisabled === true || owner.isShuffleButtonDisabled === true;
        for (const button of buttons) {
          if (hidden(button)) {
            if (details.button === 'missing') details.button = 'hidden';
            continue;
          }
          const lock = disabledBy(button);
          if (locked || lock) {
            details.button = 'disabled';
            details.disabledBy = locked || lock === 'button' ? 'button' : 'ancestor';
            continue;
          }
          details.disabledBy = null;
          details.button = 'enabled';
          const mode = repeat ? owner.repeatMode : shuffleMode(owner, button);
          if (repeat ? ['NONE', 'ALL', 'ONE'].includes(mode) : typeof mode === 'boolean') return { owner, button, mode };
        }
      }
      return null;
    }
    function shuffleMode(owner, button) {
      const pressed = button.getAttribute('aria-pressed') ?? button.querySelector?.('button')?.getAttribute('aria-pressed');
      if (pressed === 'true' || pressed === 'false') return pressed === 'true';
      return owner.shuffleOn;
    }
    function queueItems(owner) {
      try {
        const items = owner.queue?.getItems?.();
        if (!Array.isArray(items) || items.length < 2 || items.length > 2048) return null;
        // getItems may allocate new wrappers on every read. Unidentified
        // items must retain their object identity to count as a reordering.
        return items.map(item => item?.playlistPanelVideoRenderer?.videoId ??
          item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer?.videoId ??
          item?.videoId ?? item);
      } catch { return null; }
    }
    function reordered(before, after) {
      if (!after || before.length !== after.length || before.every((item, i) => item === after[i])) return false;
      const counts = new Map();
      for (const item of before) counts.set(item, (counts.get(item) || 0) + 1);
      for (const item of after) {
        if (!counts.get(item)) return false;
        counts.set(item, counts.get(item) - 1);
      }
      return true;
    }
    async function changeQueueControl() {
      const deadline = Math.min(Number(expiresAt) || Infinity, Date.now() + 1200);
      const diagnostic = {};
      const before = readQueueControl(type, diagnostic);
      if (Date.now() >= deadline) return { ok: false, reason: `${type}-unavailable` };
      if (!before) return { ok: false, reason: `${type}-unavailable`, diagnostic, ...(queueStartup ? { retry: true } : {}) };
      // Some player variants shuffle locally without retaining an on/off mode.
      const order = type === 'shuffle' && !before.mode ? queueItems(before.owner) : null;
      before.button.click();
      while (Date.now() < deadline) {
        const after = readQueueControl(type);
        if (after?.owner === before.owner) {
          if (after.mode !== before.mode) return { ok: true };
          if (order && reordered(order, queueItems(after.owner))) return { ok: true, queueReordered: true };
        }
        await wait();
      }
      return { ok: false, reason: 'playback-unconfirmed' };
    }
    function playButton() { return findButton('.play-pause-button').button; }
    function canStart(state) {
      // CUED can precede loaded media/metadata; an initialized API alone cannot.
      return state.playable && state.queueReady && state.apiReady && state.state === 5 && usable(playButton());
    }
    function canRecoverStartup(state) {
      return state.ready && state.state === -1 && !(state.media?.readyState > 0) &&
        /^[\w-]{11}$/.test(state.key) && typeof state.api?.playVideo === 'function';
    }
    function canPauseDuringBuffering(state) {
      return type === 'toggle' && state.state === 3 &&
        /^[\w-]{11}$/.test(state.key) && typeof state.api?.pauseVideo === 'function';
    }
    function wait() { return new Promise(resolve => setTimeout(resolve, 80)); }
    function error(state) { return superseded() ? 'command-superseded' : events.failure(state); }

    async function requestPlay(state, initializing = false) {
      if (!state.ready && canStart(state)) {
        diagnostic.phase = 'play-button'; diagnostic.capture(state); playButton().click(); return true;
      }
      if (typeof state.api?.playVideo === 'function') {
        if (initializing && canRecoverStartup(state)) recovery.arm(state);
        diagnostic.phase = 'play-api';
        diagnostic.capture(state);
        // Observe playback itself; a site's promise need not settle at startup.
        state.api.playVideo()?.catch?.(error => events.reject(error));
        return true;
      }
      const button = playButton();
      if (!usable(button)) return false;
      diagnostic.phase = 'play-button';
      diagnostic.capture(state);
      button.click(); return true;
    }

    function requestPause(state) {
      diagnostic.phase = 'pause-api';
      diagnostic.capture(state);
      state.api.pauseVideo()?.catch?.(error => events.reject(error, 'pause-api'));
    }

    // Never bootstrap navigation or guess a toggle from stale media.
    function canUsePlaybackApi(state) {
      if (navigation || !state.ready || !state.apiReady ||
          !/^[\w-]{11}$/.test(state.videoId) || !(state.media?.readyState >= 2) ||
          state.media.ended || state.media.error || state.media.paused !== !state.playing ||
          ![-1, 1, 2].includes(state.state)) return false;
      try {
        if (document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting') ||
            state.api.getAdState?.() > 0) return false;
        return typeof state.api[state.playing ? 'pauseVideo' : 'playVideo'] === 'function';
      } catch { return false; }
    }

    function waitForButton(state, primed = false) {
      // Stay in this document with the original sequence. Never return a
      // re-dispatchable request after a preparatory Play.
      if (navigation && started(state)) waitingPlayer = state;
      if (primed && !dispatchOnly) return { result: failure('player-not-ready') };
      return { result: { ok: false, retry: true } };
    }

    // Check the same target and deadline both before and after waiting for
    // readiness. Keep the final check and the input on the same event turn.
    function dispatchError(state) {
      return playbackScopeError(state) || error(state) || (Date.now() >= deadline ? 'command-timeout' : null);
    }
    function readyForInput(state) {
      return state.ready && (!navigation || started(state));
    }
    function beginConfirmation() {
      deadline = Math.min(expires, Date.now() + 10000);
      diagnostic.phase = 'confirm';
    }
    function playbackInput(state, explicitApi, bufferingPause) {
      // The toggle button may still show the previous state for held inputs.
      const heldReady = preceding && state.ready;
      if (bufferingPause || ((heldReady || explicitApi) && state.playing && typeof state.api?.pauseVideo === 'function')) {
        return 'pause-api';
      }
      const startupPlay = !navigation && state.ready && state.state === -1 && !(state.media?.readyState > 0);
      if ((heldReady || startupPlay || explicitApi) && !state.playing && typeof state.api?.playVideo === 'function') {
        return 'play-api';
      }
      return navigation ? 'navigate-button' : state.playing ? 'pause-button' : 'play-button';
    }

    async function prepareAndDispatch() {
      let before = read();
      const initialError = dispatchError(before);
      if (initialError) return { result: failure(initialError) };
      if (!before.ready && !dispatchOnly && !canStart(before)) return { result: { ok: false, retry: true } };
      if (waitingPlayer) {
        if (!samePlayer(waitingPlayer, before)) return { result: failure('player-changed') };
        if (!before.playing) return { result: failure('command-superseded') };
      }
      // Only initialization occupies the queue. Later Play/Pause interrupts
      // undispatched navigation at the next bounded observation tick.
      let primed = false;
      while (!readyForInput(before)) {
        const readinessError = error(before);
        if (readinessError) return { result: failure(readinessError) };
        if (Date.now() >= deadline) return { result: failure('player-not-ready') };
        if (!navigation && canStart(before)) break;
        if ((before.ready || canStart(before)) && navigation && !before.playing && !primed) {
          if (!usable(actionButton())) return waitForButton(before);
          events.subscribe(before);
          if (!await requestPlay(before, true) && !dispatchOnly) return { result: { ok: false, retry: true } };
          diagnostic.phase = 'prepare';
          primed = true;
        }
        before = read();
        const startupError = error(before);
        if (startupError) return { result: failure(startupError) };
        if (readyForInput(before)) break;
        await recovery.step(before);
        diagnostic.phase = 'prepare';
        readinessRetries++;
        await wait(); before = read();
      }
      const finalError = dispatchError(before);
      if (finalError) return { result: failure(finalError) };
      if (!navigation) request.target = before;
      recovery.clear();
      if (type === 'play' && before.playing) {
        if (started(before)) return { result: { ok: true } };
        // A new tab may already have requested playback and still be buffering.
        events.subscribe(before);
        control.latest = sequence;
        beginConfirmation();
        return { before };
      }
      const match = findButton(selector);
      const button = match.button;
      // The button can lag behind playback. When the API and media agree,
      // send one explicit Pause without risking a second toggle.
      const pausePlaying = button && before.state === 1 && before.playing;
      const explicitApi = (pausePlaying || (!button && match.barOnly)) && canUsePlaybackApi(before);
      if (!button && !explicitApi) return waitForButton(before, primed);
      if (!events.subscribed) events.subscribe(before);
      events.watchSeek(before.media);
      control.latest = sequence;
      const bufferingPause = canPauseDuringBuffering(before);
      const input = playbackInput(before, explicitApi, bufferingPause);
      if (input === 'pause-api') requestPause(before);
      else if (input === 'play-api') await requestPlay(before, true);
      else {
        diagnostic.phase = input;
        diagnostic.capture(before);
        button.click();
      }
      beginConfirmation();
      return { before, bufferingPause };
    }

    async function confirm(before, recoverBufferedPause) {
      const observe = navigation ? observeNavigation(before) : observePlayback(before, recoverBufferedPause);
      while (Date.now() < deadline) {
        const after = read();
        const reason = error(after);
        if (reason) return failure(reason);
        const result = await observe(after);
        if (result) return result;
        await wait();
      }
      return failure('playback-unconfirmed');
    }

    function autoplayDenied(media) {
      try {
        const policy = globalThis.navigator?.getAutoplayPolicy?.(media);
        return policy === 'disallowed' || (policy === 'allowed-muted' && !media.muted && media.volume > 0);
      } catch { return false; }
    }

    function observePlayback(before, recoverBufferedPause) {
      const policyCheckAt = Date.now() + 650;
      const desiredPlaying = type === 'play' || !before.playing;
      return async after => {
        if (desiredPlaying ? started(after) : !after.playing) {
          if (!samePlayer(request.target, after)) return failure('player-changed');
          request.target = after;
          return { ok: true };
        }
        // Give the site its normal click first. Some Firefox players silently
        // stay unstarted instead of reporting onAutoplayBlocked.
        if (desiredPlaying && Date.now() >= policyCheckAt && after.media === before.media &&
            after.media?.paused && after.media.readyState >= 2 && [-1, 2, 5].includes(after.state) &&
            samePlayer(before, after) && autoplayDenied(after.media)) return failure('autoplay-blocked');
        if (recoverBufferedPause) {
          if (control.sequence !== sequence || after.api !== before.api || after.key !== before.key || after.index !== before.index) {
            recoverBufferedPause = false;
          } else if (after.ready && started(after)) {
            // Retry an ignored buffering Pause once after the same track starts.
            recoverBufferedPause = false;
            requestPause(after);
          }
        }
        await recovery.step(after);
        diagnostic.phase = 'confirm';
      };
    }

    function observeNavigation(before) {
      let navigated = false, destinationRecoveryStarted = false, observedPlaying = false;
      const played = new Set();
      return async after => {
        navigated ||= Boolean((before.key && after.key && before.key !== after.key) ||
          (Number.isInteger(before.index) && Number.isInteger(after.index) && before.index !== after.index) ||
          (before.key === after.key && type === 'prev' && after.time < 2 && (after.time < before.time || events.seeked)));
        if (navigated && started(after)) return { ok: true };
        // An unconfirmed same-track restart can leave us observing a playing
        // track for seconds. A later site Pause is not a failed startup.
        observedPlaying ||= started(after);
        if (observedPlaying && !after.playing && samePlayer(before, after)) return failure('command-superseded');
        // A same-item restart can omit a seek event. Recovery and navigation
        // confirmation use separate evidence.
        const target = JSON.stringify([after.key, after.index]);
        if (!after.playing && after.ready && !played.has(target) && played.size < 2) {
          const recoverDestination = navigated && !destinationRecoveryStarted && canRecoverStartup(after);
          if (await requestPlay(after, recoverDestination)) {
            played.add(target);
            if (recoverDestination) destinationRecoveryStarted = true;
          }
          diagnostic.phase = 'confirm';
        }
        await recovery.step(after);
        diagnostic.phase = 'confirm';
      };
    }

    // Receipts identify caller-visible results. Dispatch order only advances
    // when an input is admitted to the shared queue.
    function registerRequest() {
      const receipt = control.receipt = (control.receipt ?? control.sequence) + 1;
      const preceding = type === 'toggle' ? control.playback : null;
      if (type !== 'toggle') control.playbackEpoch = (control.playbackEpoch ?? 0) + 1;
      const next = { receipt, preceding, epoch: control.playbackEpoch, result: null, target: null, done: false };
      control.playback = navigation ? null : next;
      return next;
    }

    function retainCompletion() {
      control.results.set(request.receipt, request.result);
      while (control.results.size > 100) control.results.delete(control.results.keys().next().value);
      return { ok: true, pending: request.receipt };
    }

    async function readCompletion(receipt) {
      const result = control.results.get(receipt);
      if (!result) return { ok: false, reason: 'playback-unconfirmed', diagnostic: { phase: 'result', source: 'missing-result' } };
      try { return await result; }
      finally { control.results.delete(receipt); }
    }

    function releaseRequest() {
      request.done = true;
      if (control.playback !== request) return;
      let active = preceding;
      while (active?.done) active = active.preceding;
      control.playback = active;
    }

    async function waitForPreceding() {
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - Date.now())); });
      try { return await Promise.race([preceding.result, timeout]); }
      finally { clearTimeout(timer); }
    }

    function superseded() { return control.latest > sequence || (navigation && control.interrupt > sequence); }

    async function complete() {
      try {
        // Held toggles acknowledge receipt without entering the ordered input
        // queue or interrupting the preceding input's bounded recovery.
        if (preceding) {
          const previous = await waitForPreceding();
          if (!previous || Date.now() >= deadline) return failure('command-timeout');
          if (epoch !== control.playbackEpoch) return failure('command-superseded');
          if (!previous.ok) return failure(previous.reason === 'player-changed' ? 'player-changed' : 'command-superseded');
        }
        let dispatched = await enqueueDispatch();
        // A disabled button is a safe pre-dispatch retry. Keep the same receipt
        // and let other operations use the dispatch queue while it becomes ready.
        while (dispatchOnly && dispatched.result?.retry === true) {
          readinessRetries++;
          await wait();
          if (Date.now() >= deadline) return failure('player-not-ready');
          dispatched = await enqueueDispatch();
        }
        return dispatched.result || await confirm(dispatched.before, dispatched.bufferingPause);
      } catch (error) {
        diagnostic.recordFault('exception', null, error?.name);
        return failure(error?.name === 'NotAllowedError' && diagnostic.phase !== 'pause-api' ? 'autoplay-blocked' : 'player-error');
      } finally {
        releaseRequest();
        events.cleanup();
      }
    }

    function enqueueDispatch() {
      if (sequence === undefined) {
        sequence = ++control.sequence;
        if (!navigation) control.interrupt = sequence;
      }
      const dispatch = control.dispatch.then(prepareAndDispatch);
      control.dispatch = dispatch.then(() => {}, () => {});
      return dispatch;
    }

    function createStartupRecovery() {
      let target = null, attempts = 0;
      return {
        get attempts() { return attempts; },
        arm(state) {
          target = { api: state.api, key: state.key, index: state.index, nextAt: Date.now() + 1000 };
          attempts = 1;
        },
        clear() { target = null; },
        async step(state) {
          if (!target) return;
          // Progress/selection changes permanently cancel this input's recovery.
          if (!canRecoverStartup(state) || state.api !== target.api || state.key !== target.key ||
              state.index !== target.index || !usable(playButton()) || error(state) ||
              control.interrupt > sequence || (!navigation && control.sequence > sequence) ||
              Date.now() >= deadline || attempts >= 4) {
            target = null; return;
          }
          if (Date.now() < target.nextAt) return;
          attempts++;
          target.nextAt = Date.now() + attempts * 1000;
          // Explicit Play is idempotent; never repeat Toggle or navigation.
          await requestPlay(state);
        },
      };
    }

    function createPlayerEvents() {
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

    function createDiagnostics() {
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
        trace() { return { held: Boolean(preceding), state: snapshot?.state ?? null,
          inputState: input?.state ?? null, inputAction: input?.action ?? null }; },
        failure(reason, startupAttempts) {
          let buttonState = null, buttonCount = null, disabledBy = null;
          try {
            const match = findButton(selector);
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

    function playbackTime({ ready, playable, api, media, position }) {
      if (!ready || !playable || !Number.isFinite(position) || position < 0) return null;
      let duration;
      try { duration = api?.getDuration?.(); } catch { /* Use the media element instead. */ }
      if (!Number.isFinite(duration) || duration <= 0) duration = media?.duration;
      return Number.isFinite(duration) && duration > 0 ? { positionSeconds: position, durationSeconds: duration } : null;
    }

    function readPlayer() {
      const bar = document.querySelector('ytmusic-player-bar');
      const barApi = bar?.playerApi;
      const api = [barApi, document.querySelector('#movie_player')]
        .find(item => typeof item?.getPlayerState === 'function');
      const apiSource = !api ? 'none' : api === barApi ? 'player-bar' : 'movie-player';
      const all = [...document.querySelectorAll('video, audio')];
      const media = all.find(item => item.readyState > 0 && !item.paused) ||
        all.find(item => item.readyState > 0 && Number.isFinite(item.duration)) || all[0];
      // Optional observations must not invalidate unrelated controls. A failed
      // readiness or playability check still blocks input.
      function observe(read, fallback) {
        try { return read(); } catch { return fallback; }
      }
      const state = observe(() => api?.getPlayerState());
      const videoId = observe(() => api?.getVideoData?.()?.video_id) || '';
      const muted = observe(() => api?.isMuted?.());
      const time = observe(() => api?.getCurrentTime?.());
      const apiReady = Boolean(api && Number.isFinite(state) &&
        observe(() => typeof api.isReady !== 'function' || api.isReady(), false));
      const status = observe(() => api?.getPlayerResponse?.()?.playabilityStatus?.status, 'ERROR');
      const playable = !status || status === 'OK';
      const playing = Number.isFinite(state) ? state === 1 || state === 3 :
        Boolean(media && !media.paused && !media.ended);
      let queue = 'unknown';
      try {
        if (typeof bar?.queue?.getItems === 'function') queue = bar.queue.getItems()?.length ? 'ready' : 'empty';
      } catch { queue = 'error'; }
      const index = observe(() => bar?.queue?.getCurrentItemIndex?.());
      const queueReady = queue === 'ready' || queue === 'unknown';
      const loaded = api ? apiReady && Boolean(videoId || media?.readyState > 0) : media?.readyState > 0;
      // A known, loaded track can be paused or resumed without a queue.
      // Navigation and initial cueing still require a usable queue.
      const currentTrack = (type === 'toggle' || type === 'play') &&
        (playing || (media?.readyState >= 2 && (!api || state === 2)));
      const ready = Boolean(playable && loaded && (queueReady || currentTrack));
      const position = Number.isFinite(time) ? time : media?.currentTime;
      const mediaSource = media?.currentSrc || media?.src || '';
      return { api, apiSource, media, mediaSource, ready, apiReady, queueReady, queue, playable, playing, state, index,
        videoId: typeof videoId === 'string' && /^[\w-]{11}$/.test(videoId) ? videoId : '',
        muted: typeof muted === 'boolean' ? muted : Boolean(media?.muted),
        key: videoId || mediaSource,
        time: position || 0, position };
    }
  }

  root.MusicDeckPlayerPlayback = Object.freeze({ run: playerPlayback });
})(globalThis);
