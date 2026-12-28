'use strict';
const { EXTENSION_ONLINE_MS } = require('./session-service.cjs');
const { controlIssue } = require('../../../chrome-extension/track-identity.js');
const { dispatchBudget } = require('../../../chrome-extension/command-policy.js');

function validToggleResult(expected, status) {
  if (['duplicate', 'unknown'].includes(status)) return true;
  if (['present', 'absent'].includes(status)) return status !== expected;
  if (expected === 'present') return status === 'removed' || status === 'requested';
  return expected === 'absent' && ['saved', 'exists', 'requested'].includes(status);
}

// Waiting inputs may cross one contact gap. A delivered input can only
// complete, time out or detach for a late ACK. It never returns to the queue.
function createCommandLifecycle({ getSession, listening, now, setTimeout, clearTimeout, startup, pending }) {
  const detached = new Map();
  const unsent = request => request.state === 'queued' || request.state === 'waiting';
  function deliver(request) {
    if (!unsent(request)) return false;
    request.state = 'delivered';
    clearTimeout(request.dispatchTimer);
    return true;
  }
  function finish(request, ok, reason) {
    if (!unsent(request) && !['delivered', 'detached'].includes(request.state)) return;
    clearTimeout(request.timer);
    clearTimeout(request.dispatchTimer);
    if (detached.delete(request.id)) {
      request.state = ok ? 'succeeded' : 'cancelled';
      request.resolve(ok ? true : null);
      return;
    }
    request.state = reason === 'command-superseded' ? 'cancelled' : ok ? 'succeeded' :
      ['command-timeout', 'extension-unavailable'].includes(reason) ? 'expired' : 'failed';
    pending.delete(request.id);
    if (!pending.size) startup.reset();
    request.onResult(ok, reason);
    request.resolve(reason === 'command-superseded' ? null : ok);
  }
  function cancel(reason, deckOnly = false) {
    const include = item => !deckOnly || !item.target.popup;
    startup.reset();
    for (const item of detached.values()) if (include(item)) item.finish(false, 'command-superseded');
    // A result can trigger a flush. Remove the entire batch before settling.
    const batch = [...pending.values()].filter(include);
    for (const item of batch) pending.delete(item.id);
    for (const item of batch) item.finish(false, reason);
  }
  // A final ACK or sync can extend grace only for inputs still within
  // their own live dispatch window when that contact arrived.
  function graceUntil(request, contactUntil) {
    const latest = request.issuedAt + dispatchBudget(request.type, request.playlist?.mode) + EXTENSION_ONLINE_MS;
    return contactUntil <= latest ? Math.max(request.gapUntil, contactUntil) : request.gapUntil;
  }
  function disconnect() {
    const batch = [...pending.values()];
    const delivered = batch.some(item => item.state === 'delivered');
    if (!delivered && !batch.some(item => item.state === 'waiting')) return;
    startup.reset();
    if (delivered) {
      for (const old of detached.values()) old.finish(false, 'command-superseded');
      pending.clear();
    }
    // A delayed callback may run before its siblings have observed the
    // final contact. Judge the whole batch against one snapshot.
    const { contactUntil } = getSession();
    const at = now();
    let firstFresh;
    for (const item of batch) {
      if (item.state === 'delivered') {
        item.state = 'detached';
        detached.set(item.id, item);
      } else if (item.state === 'waiting') {
        item.duplicateOf = undefined;
        // Allow timer jitter, never a suspended or overdue input.
        if (at > graceUntil(item, contactUntil) + 250) {
          item.finish(false, 'command-timeout');
          continue;
        }
        clearTimeout(item.dispatchTimer);
        item.live = false;
        item.state = 'queued';
        pending.set(item.id, item);
        firstFresh ??= item;
      } else if (delivered) item.finish(false, 'command-superseded');
    }
    return firstFresh;
  }
  function watchDeliveryGap(request, cold) {
    const budget = dispatchBudget(request.type, request.playlist?.mode);
    const grace = request.gapUntil - request.issuedAt;
    function check() {
      if (!unsent(request)) return;
      const session = getSession();
      if (!listening() && request.state === 'waiting') {
        request.gapUntil = graceUntil(request, session.contactUntil);
        const delay = request.gapUntil - now();
        if (delay > 0) {
          request.dispatchTimer = setTimeout(check, delay);
          return;
        }
      }
      if (!listening() && request.state === 'waiting' && !session.online && !session.pairingRequired && !session.blocked) {
        // The timer that fired first may belong to an expired input.
        const firstFresh = disconnect();
        if (firstFresh) startup.schedule(now() - firstFresh.issuedAt);
        return;
      }
      request.state = 'queued';
      if (cold || request.duplicateOf) return;
      const remaining = budget - (now() - request.issuedAt);
      if (remaining <= 0) request.finish(false, 'command-timeout');
      else request.dispatchTimer = setTimeout(check, remaining);
    }
    if (grace > 0 || !cold) request.dispatchTimer = setTimeout(check, grace > 0 ? grace : budget);
  }
  function enqueue(request, timeout, watch, cold) {
    const { duplicateOf } = request;
    request.state = request.gapUntil ? 'waiting' : 'queued';
    request.finish = (ok, reason = 'command-failed') => finish(request, ok, reason);
    pending.set(request.id, request);
    request.timer = setTimeout(() => request.finish(false,
      request.state === 'delivered' ? 'command-timeout' : 'extension-unavailable'), timeout);
    // A duplicate Open follows its original until a disconnect separates them.
    if (duplicateOf) duplicateOf.promise.then(ok => {
      if (request.duplicateOf && unsent(request)) {
        request.finish(ok, ok === null ? 'command-superseded' : duplicateOf.result.error);
      }
    });
    if (watch) watchDeliveryGap(request, cold);
  }
  function acknowledge(id, ok, reason, queueReordered, issue, playlist) {
    const request = pending.get(id) ?? detached.get(id);
    if (!request || !['delivered', 'detached'].includes(request.state)) return;
    if (request.type === 'playlist' && ok === true && request.state === 'delivered') {
      const mode = request.playlist.mode;
      const valid = mode === 'list' ? playlist?.status === 'list' && Array.isArray(playlist.options) :
        mode === 'choose' ? playlist?.status === 'choose' :
        mode === 'membership' ? ['present', 'absent', 'duplicate', 'unknown'].includes(playlist?.status) :
        mode === 'play' ? ['playing', 'requested'].includes(playlist?.status) :
        mode === 'toggle' ? validToggleResult(request.playlist.expected, playlist?.status) :
        mode === 'remove' ? ['removed', 'requested'].includes(playlist?.status) :
        ['requested', 'saved', 'exists'].includes(playlist?.status);
      if (!valid) return request.finish(false, 'delivery-uncertain');
      request.onPlaylist?.(playlist);
    }
    if (request.type === 'shuffle' && ok === true && queueReordered === true) request.result.queueReordered = true;
    if (ok !== true) request.issue = controlIssue(issue);
    request.finish(ok === true, reason);
  }
  return { enqueue, unsent, deliver, disconnect, cancel, acknowledge };
}
module.exports = { createCommandLifecycle };
