'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const { createCommandPoll } = require('./command-poll.cjs');
const { createBrowserLaunch } = require('./browser-launch.cjs');
const { createCommandLifecycle } = require('./command-lifecycle.cjs');
const crypto = require('node:crypto');
const { dispatchBudget, canRestoreTab, isBrowserCommand, isRatingCommand, isVolumeCommand, isVolumeAdjustment, isQueueControl } =
  require('../../../chrome-extension/command-policy.js');
const { captureTarget, restoringPlayer, restoreBatch, deliveryPlan } = require('../domain/command-target.cjs');
const { isPlayerStale } = require('../domain/player-state.cjs');
const { createLegacyCommandChannel } = require('./legacy-command-channel.cjs');
const { ACTION_NAMES, actionName } = require('../domain/actions.cjs');
const COMMAND_ERRORS = new Set(['target-ambiguous', 'target-update-required', 'pairing-required', 'extension-unavailable', 'command-timeout',
  'authorization-lost', 'injection-unavailable', 'receiver-unavailable', 'delivery-uncertain',
  'player-rejected', 'player-not-ready', 'site-access-required', 'browser-api-failed', 'bridge-unavailable', 'command-failed',
  'autoplay-blocked', 'player-error', 'playback-unconfirmed', 'command-superseded', 'protocol-incompatible',
  'invalid-protocol', 'player-changed', 'repeat-update-required', 'repeat-unavailable',
  'shuffle-update-required', 'shuffle-unavailable']);

// A channel port supplies reply(data, status) and onClose(callback); no HTTP objects enter this service.
function createCommandService({ getSession, selectedEntry, savedTrack = () => null, launch, log, history, tracePlayback = false,
  now = monotonicNow, wallNow = now === monotonicNow ? Date.now : now,
  newId = () => crypto.randomBytes(12).toString('hex'),
  setTimeout = globalThis.setTimeout, clearTimeout = globalThis.clearTimeout }) {
  const legacy = createLegacyCommandChannel({ getSession, selectedEntry, now, setTimeout, clearTimeout });
  let browserWaiter = null;
  const browserRequests = new Map();
  const startup = createBrowserLaunch({ getSession, launch, log, setTimeout, clearTimeout, expired, requests: browserRequests });
  const lifecycle = createCommandLifecycle({ getSession, listening: () => Boolean(browserWaiter), now,
    setTimeout, clearTimeout, startup, pending: browserRequests });
  // Capabilities survive gaps between polls, but never a session reset.
  let browserChannel = null;
  const stale = state => isPlayerStale(state, now());
  const canRefresh = state => Boolean(browserChannel?.refreshPlayer && state?.title && state.pageId);
  let lastCommandError = '';
  // The displayed action instance, not its UUID or an old recycled context,
  // owns the inspector result. Popup requests have no displayed action.
  let actionResults = new WeakMap();
  let latestRequest = 0;
  const supports = type => browserChannel?.[type];
  // After sleep, overdue callbacks may run in any order. A long wall gap
  // also closes the request on systems whose monotonic clock stops in sleep.
  function expired(request) {
    return now() >= request.expiresAt || wallNow() >= request.wallLimit;
  }
  function playbackTrace(request, stage, result) {
    if (tracePlayback && (request.type === 'toggle' || isVolumeCommand(request.type))) {
      log(`Playback trace ${JSON.stringify({ id: request.id, stage, type: request.type, ...(result ? { result } : {}) })}`);
    }
  }
  function flushBrowserRequest() {
    if (getSession().blocked) return;
    const pending = [...browserRequests.values()];
    const request = browserWaiter?.concurrent ? pending.find(item => lifecycle.unsent(item) && !item.duplicateOf) : pending[0];
    if (!browserWaiter || !request || request.state === 'delivered' || request.duplicateOf) return;
    if (expired(request)) return request.finish(false, 'command-timeout');
    if (browserWaiter.siteAccess === false) return request.finish(false, 'site-access-required');
    const plan = deliveryPlan(request, browserWaiter, selectedEntry);
    if (plan.error) return request.finish(false, plan.error);
    if (browserWaiter.concurrent && pending.filter(item => item.state === 'delivered').length >= 8) return;
    if (plan.live &&
        now() - request.issuedAt >= dispatchBudget(request.type)) {
      return request.finish(false, 'command-timeout');
    }
    const at = now(), sent = wallNow();
    const remainingMs = request.expiresAt - at;
    if (!lifecycle.deliver(request)) return;
    playbackTrace(request, 'bridge-delivered');
    const nativeLaunched = startup.consumeLaunch();
    const checkResume = !nativeLaunched && browserWaiter.restarted && request.route === 'restored' && request.type === 'toggle';
    // An idle long poll can outlive the contact grace period. Count from
    // delivery while the channel is still attached.
    browserWaiter.onDelivery?.();
    browserWaiter.reply({ commands: [{ id: request.id, type: request.type, amount: request.amount,
      ...plan.fields, issuedAt: sent - (at - request.issuedAt), expiresAt: sent + remainingMs, remainingMs, nativeLaunched,
      ...(checkResume && { resumeFromPageId: request.target.pageId }) }] });
  }
  function listenForBrowser(channel, { clientIds, workerId, ...capabilities } = {}) {
    const previous = browserChannel;
    // Worker IDs are strings. Peers without them use the numeric contact
    // epoch, so switching between the two also starts a new connection.
    const connectionId = workerId ?? getSession().contactEpoch;
    browserWaiter?.reply({ commands: [] });
    const restarted = previous?.concurrent && connectionId !== previous.connectionId;
    if (restarted) lifecycle.disconnect();
    // A poll gap or a legacy peer omitting the field cannot prove a grant.
    if (capabilities.siteAccess === true) {
      history?.confirmSiteAccess();
      if (lastCommandError === 'site-access-required') lastCommandError = '';
    }
    const source = { clientIds, workerId, restarted };
    restoreBatch(browserRequests.values(), source, startup.tabPending);
    const restoring = restoringPlayer(source, previous?.restoring, selectedEntry);
    browserChannel = { ...capabilities, negotiated: true, connectionId, restoring };
    const poll = createCommandPoll(channel, interrupted => {
      browserWaiter = null;
      if (interrupted && capabilities.concurrent) lifecycle.disconnect();
    }, { setTimeout, clearTimeout });
    browserWaiter = { ...capabilities, clientIds, restarted, reply: poll.reply, onDelivery: channel.onDelivery };
    poll.start();
    flushBrowserRequest();
  }
  function queueError(type, state) {
    if (browserChannel?.negotiated && !supports(type)) return `${type}-update-required`;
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
    function recordFailure(error, observedIssue = issue) {
      // A session reset also settles pending requests. Those cancellations
      // must not replace a real failure from another browser.
      const current = getSession();
      if (deck && current.paired && session.generation === current.generation) {
        const unavailable = ['player-rejected', 'player-not-ready', 'repeat-unavailable', 'shuffle-unavailable'].includes(error);
        if (observedIssue && unavailable) result.controlIssue = observedIssue;
        result.recovery = history?.fail({ at: wallNow(), action: source, command: type, error,
          ...(result.controlIssue && { controlIssue: result.controlIssue }),
          updateRequired: current.updateRequired }, amount);
      }
      return error;
    }
    if (session.pairingRequired) { lastCommandError = recordFailure('pairing-required'); return false; }
    if (session.blocked) { lastCommandError = recordFailure(session.errorCode); return false; }
    if (action) actionResults.set(action, result);
    // Only a live poll can report a current denial. Never cache it across
    // disconnects, or a closed browser could no longer be launched.
    if (browserWaiter?.siteAccess === false) {
      result.error = lastCommandError = recordFailure('site-access-required');
      return false;
    }
    const entry = selectedEntry();
    const confirmRecovery = history?.begin(type, entry, deck, amount);
    const state = entry?.[1];
    const control = isVolumeAdjustment(type) ? 'volume' : type;
    if (state?.title && !stale(state)) issue = state.controlIssues?.[control];
    if (popup && stale(state) && !canRefresh(state)) {
      result.error = 'player-not-ready';
      return false;
    }
    const isQueue = isQueueControl(type);
    const target = captureTarget(type, entry, { popup, playerKey, savedTrack, stale: stale(state), listening: !!browserWaiter });
    if (isRatingCommand(type) && !target.trackKey) {
      result.error = lastCommandError = recordFailure('player-not-ready');
      return false;
    }
    const { pageId, queueStartup } = target;
    if (isQueue) {
      const error = queueStartup ? (session.paired ? '' : 'pairing-required') : queueError(type, state);
      if (error) { result.error = lastCommandError = recordFailure(error); return false; }
    }
    // Keep existing controls available when paired with a legacy extension.
    if (type !== 'open' && !isQueue && !browserChannel && entry && !playerKey) {
      const accepted = legacy.add(type, amount);
      if (!accepted) result.error = recordFailure('command-failed');
      return accepted;
    }
    // A browser can exit after delivery but before opening its next poll.
    // A fresh input during the contact grace period gets one bounded check.
    if (!popup && !browserWaiter && browserChannel?.concurrent && session.online === false) lifecycle.disconnect();
    const pending = [...browserRequests.values()];
    // Inputs either side of the last ACK are waiting for the same poll.
    // Keep their own dispatch deadlines, but share the launch decision.
    const waiting = pending.filter(item => item.state === 'delivered' || item.state === 'waiting');
    const gapUntil = !popup && !browserWaiter && browserChannel?.concurrent && waiting.length &&
      session.contactUntil > now() ? session.contactUntil : 0;
    let duplicateOf;
    if (type === 'open') {
      const existing = pending.findLast(request => request.type === 'open');
      if (existing && gapUntil && existing.state === 'delivered') duplicateOf = existing;
      else if (existing) {
        if (action) actionResults.set(action, existing.result);
        return existing.promise;
      }
    }
    if (browserRequests.size >= 60) { result.error = recordFailure('command-failed'); return false; }
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const issuedAt = now();
    const restoredTab = pageId && !popup && canRestoreTab(type) && browserChannel?.restoring === state;
    const cold = restoredTab || (!popup && !state?.title && waiting.some(item => item.route !== 'live'));
    const timeout = isQueue && !queueStartup ? 4000 : 45000;
    const request = {
      id: newId(), type, amount, promise, resolve, result, order: ++latestRequest,
      target, issuedAt, duplicateOf, gapUntil,
      route: restoredTab ? 'restored' : target.cold ? 'startup' : 'live',
      restoredId: restoredTab ? target.tabId : undefined,
      live: waiting.length > 0 && !cold,
      expiresAt: issuedAt + timeout, wallLimit: wallNow() + 45000,
      onResult(ok, reason) {
        const failure = COMMAND_ERRORS.has(reason) ? reason : 'command-failed';
        playbackTrace(request, 'bridge-result', ok ? 'ok' : failure);
        if (request.duplicateOf) {
          Object.assign(result, request.duplicateOf.result);
          if (request.order === latestRequest && ok !== null) lastCommandError = result.error;
        } else if (reason !== 'command-superseded') {
          result.error = ok ? '' : recordFailure(failure, request.issue);
          if (ok) confirmRecovery?.();
          if (request.order === latestRequest) lastCommandError = result.error;
          if (!ok) log(`Browser command ${type} failed: ${failure}`);
        }
        flushBrowserRequest();
      },
    };
    lifecycle.enqueue(request, timeout, waiting.length > 0, cold);
    playbackTrace(request, 'bridge-queued');
    flushBrowserRequest();
    startup.schedule();
    return promise;
  }

  function cancel(message = { error: 'Pairing revoked' }, status = 401, reason = 'command-failed') {
    browserWaiter?.reply(message, status);
    lifecycle.cancel(reason);
    browserChannel = null;
    legacy.cancel(message, status);
  }
  return {
    request: requestPlayerCommand, addLegacy: legacy.add, dispatch: legacy.dispatch,
    listen: legacy.listen, listenBrowser: listenForBrowser,
    // A modern extension can publish its first player before opening its poll.
    expectBrowserChannel() { browserChannel ??= { negotiated: false }; },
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
    get siteAccessRequired() { return browserWaiter?.siteAccess === false; },
    refreshBrowserPoll() { browserWaiter?.reply({ commands: [] }); },
    get browserPolling() { return Boolean(browserWaiter); },
    get polling() { return Boolean(browserWaiter) || legacy.polling; },
    cancelDeck() {
      history?.cancelPlaybackCheck();
      lifecycle.cancel('command-superseded', true);
      legacy.clearQueue();
    },
    shutdown() { cancel({ error: 'Bridge unavailable' }, 503, 'command-superseded'); },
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
    acknowledge: lifecycle.acknowledge,
    removePlayer: legacy.removePlayer,
    notifyPortChange() {
      browserWaiter?.reply({ commands: [] });
      legacy.notifyPortChange();
    },
  };
}
module.exports = { createCommandService };
