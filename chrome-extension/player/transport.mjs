import { findButton, resolveBar, usable } from './dom.mjs';
import { sameOwner, samePlayer, started, canUsePlaybackApi } from './state.mjs';
import { ticks, wait } from './timing.mjs';
import { createDiagnostics } from './diagnostics.mjs';

export async function readCompletion(control, receipt) {
  const result = control.results.get(receipt);
  if (!result) return { ok: false, reason: 'playback-unconfirmed', diagnostic: { phase: 'result', source: 'missing-result' } };
  try { return await result; }
  finally { control.results.delete(receipt); }
}

export async function transport(player, control, { type, expiresAt, dispatchBy, dispatchOnly, trace }) {
  const navigation = type === 'next' || type === 'prev';
  const selector = type === 'next' ? '.next-button' : type === 'prev' ? '.previous-button' : '.play-pause-button';
  const actionButton = () => findButton(selector).button;
  let readinessRetries = 0, waitingPlayer = null;
  const pausedBeforeNavigation = navigationPauseGuard();
  const request = registerRequest();
  const { preceding, epoch } = request;
  let sequence;
  const expires = Number(expiresAt) || Infinity;
  const tickStart = ticks(), wallStart = Date.now();
  const currentTime = () => Date.now() - wallStart >= 30000 ? Infinity : wallStart + (ticks() - tickStart);
  let deadline = Math.min(expires, dispatchBy || Infinity, currentTime() + (dispatchOnly ? 30000 : 10000));
  const diagnostic = createDiagnostics(selector, Boolean(preceding));
  const events = createPlayerEvents();
  const recovery = createStartupRecovery();

  const operation = complete();
  const completion = request.result = trace ? operation.then(result => ({ ...result, trace: diagnostic.trace() })) : operation;
  // Keep the saved command's isolated listener alive through readiness
  // waits and any preparatory Play. Live inputs retain split receipts.
  if (!dispatchOnly || player.guarded) return await completion;
  return retainCompletion();

  function read() { return diagnostic.observe(player.read()); }
  function failure(reason) { return diagnostic.failure(reason, recovery.attempts, readinessRetries); }
  function playbackScopeError(state) {
    const target = request.target ?? preceding?.target;
    if (!target) return null;
    if (epoch !== control.playbackEpoch) return 'command-superseded';
    return samePlayer(target, state) ? null : 'player-changed';
  }
  // The site can report UNSTARTED for a paused, loaded track. Require
  // continuity with observed playback/buffering in this phase so that
  // a fresh cue or a changed destination can still start.
  function navigationPauseGuard(origin) {
    let active;
    return state => {
      if (state.playing) active = state;
      if (!active) return false;
      // Only buffering on the original selection after a navigation click
      // can precede a new, initially paused destination.
      if (state.state === 2) {
        const changed = (active.videoId && state.videoId && active.videoId !== state.videoId) ||
          (Number.isInteger(active.index) && Number.isInteger(state.index) && active.index !== state.index);
        return !(origin && active.state === 3 && samePlayer(origin, active) && changed);
      }
      return state.state === -1 && state.mediaPaused && state.media?.readyState >= 2 && !state.media.ended &&
        state.media === active.media && state.mediaSource && state.mediaSource === active.mediaSource &&
        samePlayer(active, state);
    };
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
  function error(state) {
    if (superseded()) return 'command-superseded';
    if (resolveBar().ambiguous || !player.matches(state)) return 'player-changed';
    return events.failure(state);
  }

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

  function waitForButton(state, primed = false) {
    // Stay in this document with the original sequence. Never return a
    // re-dispatchable request after a preparatory Play.
    if (state.ready && findButton(selector).status === 'hidden') return { result: failure('player-not-ready') };
    if (navigation && started(state)) waitingPlayer = state;
    if (primed && !dispatchOnly) return { result: failure('player-not-ready') };
    return { result: { ok: false, retry: true } };
  }

  // Check the same target and deadline both before and after waiting for
  // readiness. Keep the final check and the input on the same event turn.
  function dispatchError(state) {
    return playbackScopeError(state) || error(state) || (currentTime() >= deadline ? 'command-timeout' : null);
  }
  function readyForInput(state) {
    return state.ready && (!navigation || started(state));
  }
  function beginConfirmation() {
    deadline = Math.min(expires, currentTime() + 10000);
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
      if (currentTime() >= deadline) return { result: failure('player-not-ready') };
      if (!navigation && canStart(before)) break;
      // A site Pause has no Deck sequence number. Never prime a player
      // that was already playing or buffering while this input waited.
      if (navigation && pausedBeforeNavigation(before)) {
        return { result: failure('command-superseded') };
      }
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
      if (navigation && pausedBeforeNavigation(before)) return { result: failure('command-superseded') };
      await recovery.step(before);
      diagnostic.phase = 'prepare';
      readinessRetries++;
      await wait(); before = read();
    }
    return dispatchPrepared(before, primed);
  }

  async function dispatchPrepared(before, primed) {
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
    const explicitApi = (pausePlaying || (!button && match.barOnly)) && canUsePlaybackApi(before, type);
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
      // Navigation deliberately leaves the original track at this point.
      if (navigation) player.release();
      button.click();
    }
    beginConfirmation();
    return { before, bufferingPause };
  }

  async function confirm(before, recoverBufferedPause) {
    const observe = navigation ? observeNavigation(before) : observePlayback(before, recoverBufferedPause);
    while (currentTime() < deadline) {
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
    const policyCheckAt = currentTime() + 650;
    const desiredPlaying = type === 'play' || !before.playing;
    let pausedSince;
    function confirmedPause(after) {
      if (!after.api) return after.mediaPaused === true && !after.media.ended;
      if (after.state === 2) return true;
      // Some loaded players expose -1 for both initial and paused media.
      // Require an actual playing-to-paused transition on the same source.
      // A temporary loss of state during buffering cannot qualify.
      if (before.state !== 1 || before.mediaPaused !== false || !before.mediaSource ||
          after.state !== -1 || !after.apiReady || after.media !== before.media ||
          after.mediaSource !== before.mediaSource || !after.mediaPaused ||
          after.media.readyState < 2 || after.media.ended || !samePlayer(before, after)) {
        pausedSince = undefined;
        return false;
      }
      pausedSince ??= ticks();
      return ticks() - pausedSince >= 240;
    }
    return async after => {
      if (desiredPlaying ? started(after) : confirmedPause(after)) {
        if (!samePlayer(request.target, after)) return failure('player-changed');
        request.target = after;
        return { ok: true };
      }
      // Give the site its normal click first. Some Firefox players silently
      // stay unstarted instead of reporting onAutoplayBlocked.
      if (desiredPlaying && currentTime() >= policyCheckAt && after.media === before.media &&
          after.media?.paused && after.media.readyState >= 2 && [-1, 2, 5].includes(after.state) &&
          samePlayer(before, after) && autoplayDenied(after.media)) return failure('autoplay-blocked');
      if (recoverBufferedPause) {
        if (control.sequence !== sequence || !sameOwner(before, after) || after.key !== before.key || after.index !== before.index) {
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
    const pausedAfterNavigation = navigationPauseGuard(before);
    const played = new Set();
    return async after => {
      navigated ||= Boolean((before.key && after.key && before.key !== after.key) ||
        (Number.isInteger(before.index) && Number.isInteger(after.index) && before.index !== after.index) ||
        (before.key === after.key && type === 'prev' && after.time < 2 && (after.time < before.time || events.seeked)));
      if (navigated && started(after)) return { ok: true };
      // An unconfirmed same-track restart can leave us observing a playing
      // track for seconds. A later site Pause is not a failed startup.
      observedPlaying ||= started(after);
      if (pausedAfterNavigation(after) || (observedPlaying && !after.playing && samePlayer(before, after))) {
        return failure('command-superseded');
      }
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

  function releaseRequest() {
    request.done = true;
    if (control.playback !== request) return;
    let active = preceding;
    while (active?.done) active = active.preceding;
    control.playback = active;
  }

  async function waitForPreceding() {
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - currentTime())); });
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
        if (!previous || currentTime() >= deadline) return failure('command-timeout');
        if (epoch !== control.playbackEpoch) return failure('command-superseded');
        if (!previous.ok) return failure(previous.reason === 'player-changed' ? 'player-changed' : 'command-superseded');
      }
      let dispatched = await enqueueDispatch();
      // A disabled button is a safe pre-dispatch retry. Keep the same receipt
      // and let other operations use the dispatch queue while it becomes ready.
      while (dispatchOnly && dispatched.result?.retry === true) {
        readinessRetries++;
        await wait();
        if (currentTime() >= deadline) return failure('player-not-ready');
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
        target = { bar: state.bar, api: state.api, key: state.key, index: state.index, nextAt: currentTime() + 1000 };
        attempts = 1;
      },
      clear() { target = null; },
      async step(state) {
        if (!target) return;
        // Progress/selection changes permanently cancel this input's recovery.
        if (!canRecoverStartup(state) || !sameOwner(target, state) || state.key !== target.key ||
            state.index !== target.index || !usable(playButton()) || error(state) ||
            control.interrupt > sequence || (!navigation && control.sequence > sequence) ||
            currentTime() >= deadline || attempts >= 4) {
          target = null; return;
        }
        if (currentTime() < target.nextAt) return;
        attempts++;
        target.nextAt = currentTime() + attempts * 1000;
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
}
