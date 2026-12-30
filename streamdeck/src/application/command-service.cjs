'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const { createCommandPoll } = require('./command-poll.cjs');
const { createBrowserLaunch } = require('./browser-launch.cjs');
const { createCommandLifecycle } = require('./command-lifecycle.cjs');
const crypto = require('node:crypto');
const { playlistPolicy, dispatchBudget, canRestoreTab, isBrowserCommand, isRatingCommand, isVolumeCommand, isQueueControl } =
  require('../../../chrome-extension/command-policy.js');
const { restorableTrackId } = require('../../../chrome-extension/track-identity.js');
const { captureTarget, restoringPlayer, restoreBatch, deliveryPlan } = require('../domain/command-target.cjs');
const { trackKey, isPlayerStale } = require('../domain/player-state.cjs');
const { createLegacyCommandChannel } = require('./legacy-command-channel.cjs');
const { createCommandResults } = require('./command-results.cjs');

// Includes time to receive the acknowledgment after browser dispatch.
function requestTimeout(type, playlist, queueStartup) {
  if (type === 'playlist' && playlist.mode === 'membership' && playlist.temporaryTab === true) return 10000;
  if (type === 'playlist') return playlistPolicy.edits(playlist.mode) ? 11000 : 6000;
  if (isQueueControl(type) && !queueStartup) return 4000;
  return 45000;
}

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
  const results = createCommandResults({ getSession, history, wallNow, log, trace: playbackTrace });
  const supports = type => browserChannel?.[type];
  // After sleep, overdue callbacks may run in any order. A long wall gap
  // also closes the request on systems whose monotonic clock stops in sleep.
  function expired(request) {
    return now() >= request.expiresAt || wallNow() >= request.wallLimit;
  }
  function playbackTrace(request, stage, result) {
    if (tracePlayback && (request.type === 'toggle' || isVolumeCommand(request.type))) {
      const { id, type, dialTicks, amount } = request;
      const trace = { id, stage, type };
      if (stage === 'bridge-queued' && type === 'volume_delta' && Number.isSafeInteger(dialTicks)) {
        trace.dialTicks = dialTicks;
        trace.amount = amount;
      }
      if (result) trace.result = result;
      log(`Playback trace ${JSON.stringify(trace)}`);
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
        now() - request.issuedAt >= dispatchBudget(request.type, request.playlist?.mode, request.playlist?.temporaryTab)) {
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
    const pollWaitMs = Math.max(0, at - browserWaiter.started);
    browserWaiter.reply({ commands: [{ id: request.id, type: request.type, amount: request.amount, pollWaitMs,
      ...plan.fields, ...(request.playlist && { playlist: { ...request.playlist, reportResult: true } }),
      issuedAt: sent - (at - request.issuedAt), expiresAt: sent + remainingMs, remainingMs, nativeLaunched,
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
    if (capabilities.siteAccess === true) results.confirmSiteAccess();
    const source = { clientIds, workerId, restarted };
    restoreBatch(browserRequests.values(), source, startup.tabPending);
    const restoring = restoringPlayer(source, previous?.restoring, selectedEntry);
    browserChannel = { ...capabilities, negotiated: true, connectionId, restoring };
    const poll = createCommandPoll(channel, interrupted => {
      browserWaiter = null;
      if (interrupted && capabilities.concurrent) lifecycle.disconnect();
    }, { setTimeout, clearTimeout });
    browserWaiter = { ...capabilities, clientIds, restarted, started: now(), reply: poll.reply, onDelivery: channel.onDelivery };
    poll.start();
    flushBrowserRequest();
  }
  function queueError(type, state) {
    if (browserChannel?.negotiated && !supports(type)) return `${type}-update-required`;
    const available = type === 'repeat' ? Boolean(state?.repeatMode) : typeof state?.shuffleEnabled === 'boolean';
    return supports(type) && (stale(state) ? canRefresh(state) : available) ? '' : `${type}-unavailable`;
  }

  function playlistError(playlist, { popup, session, state, playerStale }) {
    const mode = playlist?.mode;
    if (popup || !session.paired || !session.online) return 'player-not-ready';
    if (!playlistPolicy.validMode(mode) || (mode === 'toggle' && !playlistPolicy.validExpectation(playlist.expected))) {
      return 'command-failed';
    }
    if (!playlistPolicy.supported(mode, browserChannel)) return 'target-update-required';
    if (playlistPolicy.requiresDestination(mode) &&
        (playlist.browser !== session.browser || !playlistPolicy.validDestination(playlist.id))) return 'player-changed';
    if (mode !== 'play' && (!state?.pageId || !state.trackEpoch || !restorableTrackId(state) ||
        !state.title || (playerStale && !canRefresh(state)))) return 'player-not-ready';
  }

  // Reads yield to every pending playlist command. A key press may pass
  // a background read, but never another key press or an open chooser.
  function playlistBusy(mode) {
    for (const item of browserRequests.values()) {
      if (item.type !== 'playlist') continue;
      if (mode === 'membership' || item.playlist.mode !== 'membership') return true;
    }
    return false;
  }

  async function requestPlayerCommand(type, amount = 0, { playerKey, action, dialTicks, playlist, onPlaylist } = {}) {
    if (!isBrowserCommand(type)) return false;
    const session = getSession();
    const popup = Boolean(playerKey);
    const readOnly = type === 'playlist' && playlist?.mode === 'membership';
    const feedback = results.begin(type, amount, { session, popup, action, readOnly });
    if (session.pairingRequired) return feedback.reject('pairing-required');
    if (session.blocked) return feedback.reject(session.errorCode);
    // Only a live poll can report a current denial. Never cache it across
    // disconnects, or a closed browser could no longer be launched.
    if (browserWaiter?.siteAccess === false) return feedback.reject('site-access-required');
    const entry = selectedEntry();
    const state = entry?.[1];
    const playerStale = stale(state);
    feedback.capture(entry, playerStale);
    if (popup && playerStale && !canRefresh(state)) return feedback.failAction('player-not-ready');
    if (type === 'playlist') {
      const error = playlistError(playlist, { popup, session, state, playerStale });
      if (error) return feedback.reject(error);
      if (playlistBusy(playlist.mode)) return false;
      if (playlist.mode !== 'play') playerKey = trackKey(state);
    } else playlist = undefined;
    const isQueue = isQueueControl(type);
    const target = captureTarget(type, entry, { popup, playerKey, savedTrack, stale: playerStale, listening: !!browserWaiter });
    if (isRatingCommand(type) && !target.trackKey) return feedback.reject('player-not-ready');
    const { pageId, queueStartup } = target;
    if (isQueue) {
      const error = queueStartup ? (session.paired ? '' : 'pairing-required') : queueError(type, state);
      if (error) return feedback.reject(error);
    }
    // Keep existing controls available when paired with a legacy extension.
    if (type !== 'open' && !isQueue && !browserChannel && entry && !playerKey) {
      const accepted = legacy.add(type, amount);
      if (!accepted) feedback.failAction('command-failed');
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
        results.bind(action, existing.result);
        return existing.promise;
      }
    }
    if (browserRequests.size >= 60) return feedback.failAction('command-failed');
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const issuedAt = now();
    const restoredTab = pageId && !popup && canRestoreTab(type) && browserChannel?.restoring === state;
    const cold = restoredTab || (!popup && !state?.title && waiting.some(item => item.route !== 'live'));
    const timeout = requestTimeout(type, playlist, queueStartup);
    const request = {
      id: newId(), type, amount, dialTicks, playlist, onPlaylist, promise, resolve, result: feedback.queued(),
      target, issuedAt, duplicateOf, gapUntil,
      route: restoredTab ? 'restored' : target.cold && type !== 'playlist' ? 'startup' : 'live',
      restoredId: restoredTab ? target.tabId : undefined,
      live: type === 'playlist' || (waiting.length > 0 && !cold),
      expiresAt: issuedAt + timeout, wallLimit: wallNow() + 45000,
      onResult(ok, reason) {
        feedback.finish(request, ok, reason);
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
    errorFor: results.errorFor, controlIssueFor: results.controlIssueFor, queueReorderedFor: results.queueReorderedFor,
    get lastError() { return results.lastError; },
    get repeatError() { return queueError('repeat', selectedEntry()?.[1]); },
    get shuffleError() { return queueError('shuffle', selectedEntry()?.[1]); },
    clearProtocolError: results.clearProtocolError,
    get canRefreshPlayer() { return canRefresh(selectedEntry()?.[1]); },
    get playlistMembershipAvailable() {
      return playlistPolicy.supported('membership', browserChannel) && browserWaiter?.siteAccess !== false;
    },
    get playlistBusy() { return playlistBusy('membership'); },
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
    reset() { cancel(); results.clear(); history?.reset(); },
    block(compatibility) {
      cancel({ error: 'Incompatible bridge protocol', errorCode: compatibility.errorCode, compatibility }, 409, compatibility.errorCode);
      results.clear(compatibility.errorCode);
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
