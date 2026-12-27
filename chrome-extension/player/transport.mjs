import { transportButton, resolveBar, usable } from './dom.mjs';
import { sameOwner, samePlayer, started, transportRoute } from './state.mjs';
import { ticks, wait } from './timing.mjs';
import { createDiagnostics, createPlayerEvents } from './diagnostics.mjs';
import { registerPlayback } from './playback-order.mjs';
import { navigationPauseGuard, observePlayback, observeNavigation, canRecoverStartup } from './confirmation.mjs';

export async function transport(player, control, { type, expiresAt, dispatchBy, dispatchOnly, trace }) {
  const order = registerPlayback(control, type);
  const { navigation, held } = order;
  const actionButton = () => transportButton(type).button;
  let readinessRetries = 0, waitingPlayer = null;
  const pausedBeforeNavigation = navigationPauseGuard();
  const expires = Number(expiresAt) || Infinity;
  const tickStart = ticks(), wallStart = Date.now();
  const currentTime = () => Date.now() - wallStart >= 30000 ? Infinity : wallStart + (ticks() - tickStart);
  let deadline = Math.min(expires, dispatchBy || Infinity, currentTime() + (dispatchOnly ? 30000 : 10000));
  const diagnostic = createDiagnostics(type, held);
  const events = createPlayerEvents(diagnostic, navigation);
  const recovery = createStartupRecovery();

  const operation = complete();
  const result = trace ? operation.then(value => ({ ...value, trace: diagnostic.trace() })) : operation;
  return order.publish(result, dispatchOnly && !player.guarded);

  function read() { return diagnostic.observe(player.read()); }
  function failure(reason) { return diagnostic.failure(reason, recovery.attempts, readinessRetries); }
  function playButton() { return transportButton('toggle').button; }
  function canStart(state) {
    // CUED can precede loaded media/metadata; an initialized API alone cannot.
    return state.playable && state.queueReady && state.apiReady && state.state === 5 && usable(playButton());
  }
  function error(state) {
    if (order.superseded()) return 'command-superseded';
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
    if (state.ready && transportButton(type).status === 'hidden') return { result: failure('player-not-ready') };
    if (navigation && started(state)) waitingPlayer = state;
    if (primed && !dispatchOnly) return { result: failure('player-not-ready') };
    return { result: { ok: false, retry: true } };
  }

  // Check the same target and deadline both before and after waiting for
  // readiness. Keep the final check and the input on the same event turn.
  function pendingError(state) {
    // Bind only on this input's own turn, never while an earlier toggle
    // is running. Startup without an established player has no direction yet.
    if (type === 'toggle' && (state.ready || (state.key && [1, 2].includes(state.state)))) {
      waitingPlayer ??= state;
    }
    if (!waitingPlayer) return null;
    if (!samePlayer(waitingPlayer, state)) return 'player-changed';
    return state.playing !== waitingPlayer.playing ? 'command-superseded' : null;
  }
  function dispatchError(state) {
    return order.scopeError(state) || error(state) || pendingError(state) ||
      (currentTime() >= deadline ? 'command-timeout' : null);
  }
  function readyForInput(state) {
    return state.ready && (!navigation || started(state));
  }
  function beginConfirmation() {
    deadline = Math.min(expires, currentTime() + 10000);
    diagnostic.phase = 'confirm';
  }
  async function prepareAndDispatch() {
    let primed = false;
    let state = read();
    const reason = dispatchError(state);
    if (reason) return { result: failure(reason) };
    if (!state.ready && !dispatchOnly && !canStart(state)) return { result: { ok: false, retry: true } };
    // Consume each observation once. An explicit site Pause always wins
    // before preparation or recovery could issue another Play.
    while (!readyForInput(state)) {
      const stopped = error(state) || pendingError(state);
      if (stopped) return { result: failure(stopped) };
      if (currentTime() >= deadline) return { result: failure('player-not-ready') };
      if (!navigation && canStart(state)) break;
      if (navigation && pausedBeforeNavigation(state)) return { result: failure('command-superseded') };
      if (navigation && !primed && !state.playing && (state.ready || canStart(state))) {
        if (type === 'prev') {
          const route = transportRoute(type, state);
          if (route.invoke || route.boundary) break;
        }
        if (!usable(actionButton())) return waitForButton(state);
        events.subscribe(state);
        if (!await requestPlay(state, true) && !dispatchOnly) return { result: { ok: false, retry: true } };
        diagnostic.phase = 'prepare';
        primed = true;
        state = read();
        continue;
      }
      await recovery.step(state);
      diagnostic.phase = 'prepare';
      readinessRetries++;
      await wait();
      state = read();
    }
    return dispatchPrepared(state, primed);
  }

  async function dispatchPrepared(before, primed) {
    const finalError = dispatchError(before);
    if (finalError) return { result: failure(finalError) };
    order.bind(before);
    recovery.clear();
    if (type === 'play' && before.playing) {
      if (started(before)) return { result: { ok: true } };
      // A new tab may already have requested playback and still be buffering.
      events.subscribe(before);
      order.dispatched();
      beginConfirmation();
      return { before };
    }
    const { status, button, input, bufferingPause, invoke, boundary, destination } = transportRoute(type, before, held);
    if (boundary) return { result: failure('player-not-ready') };
    if (status !== 'enabled') return waitForButton(before, primed);
    if (!events.subscribed) events.subscribe(before);
    events.watchSeek(before.media);
    order.dispatched();
    if (input === 'pause-api') requestPause(before);
    else if (input === 'play-api') await requestPlay(before, true);
    else {
      diagnostic.phase = input;
      diagnostic.capture(before);
      // Navigation deliberately leaves the original track at this point.
      if (navigation) player.release();
      if (invoke) invoke();
      else button.click();
    }
    beginConfirmation();
    return { before, bufferingPause, destination };
  }

  async function confirm({ before, bufferingPause, destination }) {
    const observe = navigation ? observeNavigation(type, before, destination) : observePlayback(type, before, bufferingPause, currentTime);
    while (currentTime() < deadline) {
      const after = read();
      const reason = error(after);
      if (reason) return failure(reason);
      const action = observe(after, { seeked: events.seeked, latest: order.isLatest(),
        canPlay: () => typeof after.api?.playVideo === 'function' || usable(playButton()) });
      if (action === 'confirmed') {
        order.bind(after);
        return { ok: true };
      }
      if (action === 'pause') requestPause(after);
      else if (action === 'play' || action === 'start') await requestPlay(after, action === 'start');
      else if (action) return failure(action);
      diagnostic.phase = 'confirm';
      await recovery.step(after);
      diagnostic.phase = 'confirm';
      await wait();
    }
    return failure('playback-unconfirmed');
  }

  async function complete() {
    try {
      if (held) {
        const stopped = await order.waitForTurn(deadline, currentTime);
        if (stopped) return failure(stopped);
      }
      let dispatched = await order.enqueue(prepareAndDispatch);
      // A disabled button is a safe pre-dispatch retry. Keep the same receipt
      // and let other operations use the dispatch queue while it becomes ready.
      while (dispatchOnly && dispatched.result?.retry === true) {
        readinessRetries++;
        await wait();
        if (currentTime() >= deadline) return failure('player-not-ready');
        dispatched = await order.enqueue(prepareAndDispatch);
      }
      return dispatched.result || await confirm(dispatched);
    } catch (error) {
      diagnostic.recordFault('exception', null, error?.name);
      return failure(error?.name === 'NotAllowedError' && diagnostic.phase !== 'pause-api' ? 'autoplay-blocked' : 'player-error');
    } finally {
      order.release();
      events.cleanup();
    }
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
            !order.canRecover() ||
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

}
