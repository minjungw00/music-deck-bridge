'use strict';
const { createCommandPoll } = require('./command-poll.cjs');
const crypto = require('node:crypto');
const { dispatchBudget, isBrowserCommand, isRatingCommand, isQueueControl: queueControl } =
  require('../../../chrome-extension/command-policy.js');
const { PLAYER_STALE_MS, trackKey } = require('../domain/player-state.cjs');
const { createLegacyCommandChannel } = require('./legacy-command-channel.cjs');
const { ACTION_NAMES, actionName } = require('../domain/actions.cjs');
const COMMAND_ERRORS = new Set(['pairing-required', 'extension-unavailable', 'command-timeout',
  'authorization-lost', 'injection-unavailable', 'receiver-unavailable', 'delivery-uncertain',
  'player-rejected', 'player-not-ready', 'browser-api-failed', 'bridge-unavailable', 'command-failed',
  'autoplay-blocked', 'player-error', 'playback-unconfirmed', 'command-superseded', 'protocol-incompatible',
  'invalid-protocol', 'player-changed', 'repeat-update-required', 'repeat-unavailable',
  'shuffle-update-required', 'shuffle-unavailable']);

// A channel port supplies reply(data, status) and onClose(callback); no HTTP objects enter this service.
function createCommandService({ getSession, selectedEntry, launch, log, history, tracePlayback = false,
  now = Date.now, newId = () => crypto.randomBytes(12).toString('hex'),
  setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout }) {
  const legacy = createLegacyCommandChannel({ getSession, selectedEntry, now, setTimeout, clearTimeout });
  let browserWaiter = null;
  const browserRequests = new Map();
  let nativeLaunchStarted = false;
  let nativeTabPending = false;
  let nativeLaunchTimer = null;
  let browserChannel = 'unknown';
  let browserRepeat = false;
  let browserShuffle = false;
  let browserRefresh = false;
  const stale = state => now() - state?.lastMediaSyncAt >= PLAYER_STALE_MS;
  const canRefresh = state => Boolean(browserRefresh && state?.title && state.pageId);
  let lastCommandError = '';
  // The displayed action instance, not its UUID or an old recycled context,
  // owns the inspector result. Popup requests have no displayed action.
  let actionResults = new WeakMap();
  let latestRequest = 0;
  const supports = type => type === 'repeat' ? browserRepeat : browserShuffle;
  function playbackTrace(request, stage, result) {
    if (tracePlayback && request.type === 'toggle') {
      log(`Playback trace ${JSON.stringify({ id: request.id, stage, ...(result ? { result } : {}) })}`);
    }
  }
  function canLaunch(session) {
    if (session.blocked || session.pairingRequired) return false;
    let needed = false;
    for (const request of browserRequests.values()) {
      if (request.state === 'delivered') return false;
      if (!request.popup && (request.queueStartup || !queueControl(request.type))) needed = true;
    }
    return needed;
  }
  function stopLaunchTimer() {
    clearTimeout(nativeLaunchTimer);
    nativeLaunchTimer = null;
  }
  function resetLaunch() {
    stopLaunchTimer();
    nativeLaunchStarted = false;
    nativeTabPending = false;
  }
  function scheduleNativeLaunch() {
    const initial = getSession();
    if (nativeLaunchStarted || nativeLaunchTimer || !canLaunch(initial)) return;
    nativeLaunchTimer = setTimeout(async () => {
      nativeLaunchTimer = null;
      // A poll or a pairing change may have arrived during the launch delay.
      const session = getSession();
      if (!canLaunch(session)) return;
      nativeLaunchStarted = true;
      nativeTabPending = true;
      const requests = [...browserRequests.values()];
      try {
        await launch({ openMusic: !session.paired, ...(session.browser && { browser: session.browser }) });
        // Without credentials only opening is possible; never bypass PIN pairing.
        if (!session.paired && getSession().generation === session.generation) for (const request of requests) request.finish(request.type === 'open');
      } catch (error) {
        log(`Browser launch failed: ${error.message}`);
        for (const request of requests) request.finish(false);
      }
    }, initial.paired ? 2000 : 0);
  }
  function flushBrowserRequest() {
    if (getSession().blocked) return;
    const pending = [...browserRequests.values()];
    const request = browserWaiter?.concurrent ? pending.find(item => item.state === 'queued') : pending[0];
    if (!browserWaiter || !request || request.state === 'delivered') return;
    // The browser poll has reconciled closed tabs, including those that could
    // not report their closure before Chrome exited. Keep the track binding
    // if the original tab is still present after a brief polling gap.
    const selected = request.queueStartup ? selectedEntry() : null;
    const selectedTabId = selected ? Number(selected[0]) : null;
    const queueStartup = request.queueStartup && (!request.playerKey ||
      !(browserWaiter.clientIds?.includes(request.preferredTabId) ?? (selectedTabId === request.preferredTabId)));
    if (queueControl(request.type) && (!supports(request.type) || (queueStartup && !browserWaiter.queueStartup))) {
      return request.finish(false, `${request.type}-update-required`);
    }
    if (browserWaiter.concurrent && pending.filter(item => item.state === 'delivered').length >= 8) return;
    // A browser launch may have been triggered with a stale last tab. Treat
    // the entire batch queued before the first empty poll as startup inputs.
    if (nativeTabPending && browserWaiter.clientIds?.length === 0) {
      for (const item of pending) {
        if (item.state === 'queued' && !item.popup) item.startup = true;
      }
    }
    if (!request.startup && !queueStartup && request.pageId &&
        now() - request.issuedAt >= dispatchBudget(request.type)) {
      return request.finish(false, 'command-timeout');
    }
    const preferredTabId = queueStartup ? selectedTabId : request.preferredTabId;
    const playerKey = queueStartup ? undefined : request.playerKey;
    const refreshPlayer = Boolean(playerKey && request.refreshPlayer);
    if (refreshPlayer && (!browserRefresh || !request.pageId)) return request.finish(false, 'player-not-ready');
    request.state = 'delivered';
    playbackTrace(request, 'bridge-delivered');
    stopLaunchTimer();
    browserWaiter.reply({ commands: [{ id: request.id, type: request.type, amount: request.amount,
      issuedAt: request.issuedAt, source: request.popup ? 'popup' : 'deck',
      ...(request.startup && { startup: true }),
      expiresAt: request.expiresAt, nativeLaunched: nativeTabPending,
      ...(request.pageId && !queueStartup && !request.startup ? { pageId: request.pageId } : {}),
      preferredTabId, ...(request.trackKey ? { trackKey: request.trackKey } : {}),
      ...(refreshPlayer && { refreshPlayer }),
      ...(playerKey ? { playerKey } : {}), ...(queueStartup ? { queueStartup: true } : {}) }] });
    nativeTabPending = false;
  }
  function listenForBrowser(channel, { concurrent = false, repeat = false, shuffle = false, queueStartup = false, refreshPlayer = false, clientIds } = {}) {
    // One paired extension profile owns the browser-wide channel, even with no tabs.
    browserChannel = 'negotiated';
    browserRepeat = repeat;
    browserShuffle = shuffle;
    browserRefresh = refreshPlayer;
    browserWaiter?.reply({ commands: [] });
    const poll = createCommandPoll(channel, () => { browserWaiter = null; }, { setTimeout, clearTimeout });
    browserWaiter = { concurrent, clientIds, queueStartup, reply: poll.reply };
    poll.start();
    flushBrowserRequest();
  }
  function queueError(type, state) {
    if (browserChannel === 'negotiated' && !supports(type)) return `${type}-update-required`;
    const available = type === 'repeat' ? Boolean(state?.repeatMode) : typeof state?.shuffleEnabled === 'boolean';
    return supports(type) && (stale(state) ? canRefresh(state) : available) ? '' : `${type}-unavailable`;
  }
  async function requestPlayerCommand(type, amount = 0, { playerKey, action } = {}) {
    if (!isBrowserCommand(type)) return false;
    const session = getSession();
    const popup = Boolean(playerKey);
    const source = !popup && actionName(action?.action || '');
    const deck = ACTION_NAMES.includes(source);
    const result = { error: '' };
    let issue;
    function recordFailure(error) {
      // A session reset also settles pending requests. Those cancellations
      // must not replace a real failure from another browser.
      const current = getSession();
      if (deck && current.paired && session.generation === current.generation) {
        const unavailable = ['player-rejected', 'player-not-ready', 'repeat-unavailable', 'shuffle-unavailable'].includes(error);
        if (issue && unavailable) result.controlIssue = issue;
        result.recovery = history?.fail({ at: now(), action: source, command: type, error,
          ...(issue && unavailable && { controlIssue: issue }),
          updateRequired: current.updateRequired }, amount);
      }
      return error;
    }
    if (session.pairingRequired) { lastCommandError = recordFailure('pairing-required'); return false; }
    if (session.blocked) { lastCommandError = recordFailure(session.errorCode); return false; }
    if (action) actionResults.set(action, result);
    const entry = selectedEntry();
    const confirmRecovery = history?.begin(type, entry, deck, amount);
    const state = entry?.[1];
    const control = type === 'volume_delta' || type === 'volume_set' ? 'volume' : type;
    if (state?.title && !stale(state)) issue = state.controlIssues?.[control];
    if (popup && stale(state) && !canRefresh(state)) {
      result.error = 'player-not-ready';
      return false;
    }
    const isQueue = queueControl(type);
    const queueStartup = isQueue && !playerKey && (!state?.title || !browserWaiter);
    if (isQueue) {
      const error = queueStartup ? (session.paired ? '' : 'pairing-required') : queueError(type, state);
      if (error) { result.error = lastCommandError = recordFailure(error); return false; }
      if (state?.title) playerKey = trackKey(state);
    }
    // Keep existing controls available when paired with a legacy extension.
    if (type !== 'open' && !isQueue && browserChannel === 'unknown' && entry && !playerKey) {
      const accepted = legacy.add(type, amount);
      if (!accepted) result.error = recordFailure('command-failed');
      return accepted;
    }
    if (type === 'open') {
      const existing = [...browserRequests.values()].find(request => request.type === 'open');
      if (existing) {
        if (action) actionResults.set(action, existing.result);
        return existing.promise;
      }
    }
    if (browserRequests.size >= 60) { result.error = recordFailure('command-failed'); return false; }
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const issuedAt = now();
    const timeout = isQueue && !queueStartup ? 4000 : 45000;
    const request = {
      id: newId(), type, amount, promise, result, state: 'queued', order: ++latestRequest,
      popup, issuedAt, startup: !state?.title && !popup,
      expiresAt: issuedAt + timeout, preferredTabId: entry ? Number(entry[0]) : null,
      // Capture the page on input, never from a later poll after a reload.
      pageId: type !== 'open' && state?.title ? state.pageId : undefined,
      playerKey, queueStartup, refreshPlayer: stale(state),
      trackKey: isRatingCommand(type) && state?.title ? trackKey(state) : null,
      finish(ok, reason = 'command-failed') {
        if (!['queued', 'delivered'].includes(request.state)) return;
        request.state = reason === 'command-superseded' ? 'cancelled' : ok ? 'succeeded' :
          ['command-timeout', 'extension-unavailable'].includes(reason) ? 'expired' : 'failed';
        const failure = COMMAND_ERRORS.has(reason) ? reason : 'command-failed';
        playbackTrace(request, 'bridge-result', ok ? 'ok' : failure);
        if (reason !== 'command-superseded') {
          result.error = ok ? '' : recordFailure(failure);
          if (ok) confirmRecovery?.();
          if (request.order === latestRequest) lastCommandError = result.error;
        }
        if (!ok && reason !== 'command-superseded') log(`Browser command ${type} failed: ${failure}`);
        clearTimeout(request.timer);
        browserRequests.delete(request.id);
        resolve(reason === 'command-superseded' ? null : ok);
        if (!browserRequests.size) resetLaunch();
        flushBrowserRequest();
        scheduleNativeLaunch();
      },
    };
    request.timer = setTimeout(() => request.finish(false,
      request.state === 'delivered' ? 'command-timeout' : 'extension-unavailable'), timeout);
    browserRequests.set(request.id, request);
    playbackTrace(request, 'bridge-queued');
    flushBrowserRequest();
    scheduleNativeLaunch();
    return promise;
  }

  function cancel(message = { error: 'Pairing revoked' }, status = 401, reason = 'command-failed') {
    browserWaiter?.reply(message, status);
    resetLaunch();
    const pending = [...browserRequests.values()];
    browserRequests.clear();
    for (const request of pending) request.finish(false, reason);
    browserChannel = 'unknown';
    browserRepeat = false;
    browserShuffle = false;
    browserRefresh = false;
    legacy.cancel(message, status);
  }
  return {
    request: requestPlayerCommand, addLegacy: legacy.add, dispatch: legacy.dispatch,
    listen: legacy.listen, listenBrowser: listenForBrowser,
    // A modern extension can publish its first player before opening its poll.
    expectBrowserChannel() { if (browserChannel === 'unknown') browserChannel = 'announced'; },
    errorFor(action) {
      const session = getSession();
      if (session.blocked) return session.errorCode;
      if (session.pairingRequired) return 'pairing-required';
      const result = actionResults.get(action);
      return result?.recovery?.recovered ? '' : result?.error || '';
    },
    controlIssueFor(action) {
      const result = actionResults.get(action);
      return result?.recovery?.recovered ? undefined : result?.controlIssue;
    },
    queueReorderedFor(action) { return actionResults.get(action)?.queueReordered === true; },
    get lastError() { return lastCommandError; },
    get repeatError() { return queueError('repeat', selectedEntry()?.[1]); },
    get shuffleError() { return queueError('shuffle', selectedEntry()?.[1]); },
    clearProtocolError() {
      if (['protocol-incompatible', 'invalid-protocol'].includes(lastCommandError)) lastCommandError = '';
    },
    get canRefreshPlayer() { return canRefresh(selectedEntry()?.[1]); },
    get browserPolling() { return Boolean(browserWaiter); },
    get polling() { return Boolean(browserWaiter) || legacy.polling; },
    cancelDeck() {
      history?.cancelPlaybackCheck();
      // Detach the whole batch before finishing any item, since finish can dispatch the next one.
      const pending = [...browserRequests.values()].filter(request => !request.popup);
      for (const request of pending) browserRequests.delete(request.id);
      resetLaunch();
      legacy.clearQueue();
      for (const request of pending) request.finish(false, 'command-superseded');
    },
    reset() { cancel(); actionResults = new WeakMap(); lastCommandError = ''; history?.reset(); },
    block(compatibility) {
      actionResults = new WeakMap();
      cancel({ error: 'Incompatible bridge protocol', errorCode: compatibility.errorCode, compatibility }, 409, compatibility.errorCode);
      lastCommandError = compatibility.errorCode;
    },
    missingCredentials() {
      if (![...browserRequests.values()].some(request => request.state === 'delivered')) {
        for (const request of [...browserRequests.values()]) request.finish(false, 'pairing-required');
      }
    },
    acknowledge(id, ok, reason, queueReordered) {
      const request = browserRequests.get(id);
      if (request?.state !== 'delivered') return;
      if (request.type === 'shuffle' && ok === true && queueReordered === true) request.result.queueReordered = true;
      request.finish(ok === true, reason);
    },
    removePlayer: legacy.removePlayer,
    notifyPortChange() {
      browserWaiter?.reply({ commands: [] });
      legacy.notifyPortChange();
    },
  };
}
module.exports = { createCommandService };
