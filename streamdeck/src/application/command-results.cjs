'use strict';
const { isVolumeAdjustment } = require('../../../chrome-extension/command-policy.js');
const { ACTION_NAMES, actionName } = require('../domain/actions.cjs');

const COMMAND_ERRORS = new Set(['target-ambiguous', 'target-update-required', 'pairing-required', 'extension-unavailable', 'command-timeout',
  'authorization-lost', 'injection-unavailable', 'receiver-unavailable', 'delivery-uncertain',
  'player-rejected', 'player-not-ready', 'site-access-required', 'browser-api-failed', 'bridge-unavailable', 'command-failed',
  'autoplay-blocked', 'player-error', 'playback-unconfirmed', 'command-superseded', 'protocol-incompatible',
  'invalid-protocol', 'player-changed', 'repeat-update-required', 'repeat-unavailable',
  'shuffle-update-required', 'shuffle-unavailable']);

// The inspector follows the displayed action instance. The browser status
// follows the latest queued input. Deck history spans browser sessions.
function createCommandResults({ getSession, history, wallNow, log, trace }) {
  let actions = new WeakMap();
  let latest;
  let lastError = '';

  function bind(action, result) {
    if (action) actions.set(action, result);
  }

  function begin(type, amount, { session, popup, action, readOnly }) {
    const source = !popup && actionName(action?.action || '');
    const deck = ACTION_NAMES.includes(source);
    const result = { error: '' };
    if (!session.pairingRequired && !session.blocked) bind(action, result);
    let issue, confirmRecovery;

    function capture(entry, stale) {
      if (!readOnly) confirmRecovery = history?.begin(type, entry, deck, amount);
      const state = entry?.[1];
      const control = isVolumeAdjustment(type) ? 'volume' : type;
      if (state?.title && !stale) issue = state.controlIssues?.[control];
    }

    function failAction(error, observedIssue = issue) {
      result.error = error;
      if (!deck) return false;
      // A session reset settles outstanding requests. Their cancellations
      // must not replace a failure from another browser.
      const current = getSession();
      if (!current.paired || session.generation !== current.generation) return false;
      const unavailable = ['player-rejected', 'player-not-ready', 'repeat-unavailable', 'shuffle-unavailable'].includes(error);
      if (observedIssue && unavailable) result.controlIssue = observedIssue;
      result.recovery = history?.fail({ at: wallNow(), action: source, command: type, error,
        ...(result.controlIssue && { controlIssue: result.controlIssue }),
        updateRequired: current.updateRequired }, amount);
      return false;
    }

    function reject(error) {
      if (!readOnly) lastError = error;
      return failAction(error);
    }

    function finish(request, ok, reason) {
      const failure = COMMAND_ERRORS.has(reason) ? reason : 'command-failed';
      trace(request, 'bridge-result', ok ? 'ok' : failure);
      if (request.duplicateOf) {
        Object.assign(result, request.duplicateOf.result);
        if (latest === result && ok !== null) lastError = result.error;
      } else if (reason !== 'command-superseded') {
        if (ok) confirmRecovery?.();
        else failAction(failure, request.issue);
        if (latest === result) lastError = result.error;
        if (!ok) log(`Browser command ${type} failed: ${failure}`);
      }
    }

    function queued() {
      if (!readOnly) latest = result;
      return result;
    }
    return { capture, failAction, reject, queued, finish };
  }

  function activeResult(action) {
    const result = actions.get(action);
    return result?.recovery?.recovered ? undefined : result;
  }

  return {
    begin, bind,
    clear(error = '') {
      actions = new WeakMap();
      latest = undefined;
      lastError = error;
    },
    get lastError() { return lastError; },
    errorFor(action) {
      const session = getSession();
      if (session.blocked) return session.errorCode;
      if (session.pairingRequired) return 'pairing-required';
      return activeResult(action)?.error || '';
    },
    controlIssueFor: action => activeResult(action)?.controlIssue,
    queueReorderedFor: action => actions.get(action)?.queueReordered === true,
    confirmSiteAccess() {
      history?.confirmSiteAccess();
      if (lastError === 'site-access-required') lastError = '';
    },
    clearProtocolError() {
      if (['protocol-incompatible', 'invalid-protocol'].includes(lastError)) lastError = '';
    },
  };
}

module.exports = { createCommandResults };
