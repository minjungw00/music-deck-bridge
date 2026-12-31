'use strict';
const { playlistPolicy } = require('../../../chrome-extension/command-policy.js');
const { restorableTrackId } = require('../../../chrome-extension/track-identity.js');
const { sameDestination, playlistLookup } = require('../domain/playlists.cjs');

const REFRESH_MS = 30000;

function finishRead(record, result, time) {
  if (playlistPolicy.observedMembership(result)) {
    record.status = result;
    record.failures = 0;
    record.nextReadAt = time + REFRESH_MS;
    return;
  }
  // Only the reads are retried. A missing receipt never authorizes a write.
  if (record.status === 'pending') {
    const next = playlistPolicy.rechecks.next(record.attempt, result);
    if (next) {
      record.attempt = next.attempt;
      record.nextReadAt = time + next.delay;
      return;
    }
    record.status = 'unknown';
  }
  record.status ||= 'unknown';
  record.failures = Math.min((record.failures || 0) + 1, 5);
  record.nextReadAt = time + REFRESH_MS * 2 ** Math.max(0, record.failures - 2);
}

function clearFeedback(item) {
  clearTimeout(item.playlistTimer);
  delete item.playlistTimer;
  delete item.playlistFeedback;
}

// A result belongs to an uninterrupted song in one document and pairing.
function membershipContext({ session, players }, preset) {
  if (!preset || !session?.paired) return { issue: 'unpaired' };
  const access = session.access;
  if (preset.browser !== access.browser) return { issue: 'browser' };
  if (access.blocked || !session.extensionOnline()) return { issue: 'connection' };
  const [tab, state] = players.selected() || [];
  if (!state) return { issue: 'player' };
  if (players.playlistConflict?.(tab, state)) return { issue: 'conflict' };
  const video = restorableTrackId(state);
  if (!state.pageId || !state.trackEpoch || !video || !state.title) return { issue: 'track' };
  return { target: JSON.stringify([access.generation, access.contactEpoch, preset.browser, preset.id,
    tab, state.pageId, state.trackEpoch, video]) };
}

function membershipTarget(runtime, preset) {
  return membershipContext(runtime, preset).target;
}

function displayedMembership(item, target) {
  return target && item.playlistStatusTarget === target
    ? playlistPolicy.toggleExpectation(item.playlistStatus) : 'unknown';
}

function displayStatus(result) {
  return result.status === 'unknown' && result.partialMatch === true ? 'found' : result.status;
}

function createPlaylistMonitor({ displayed, current, onChange, now }) {
  const records = new Map();

  function invalidate(preset, keepObservationFor) {
    for (const [target, record] of records) {
      // With no prior observation, retry after feedback (the press may
      // just have opened a managed tab). Never restore a retired record.
      if (target === keepObservationFor && (record.status === 'pending' || playlistPolicy.observedMembership(record.status))) continue;
      if (!preset || sameDestination(record, preset)) records.delete(target);
    }
    for (const item of displayed.values()) {
      if (item.membership && (!preset || sameDestination(item.settings.playlistDestination, preset))) delete item.membership;
    }
  }

  // Only the display keeps the last known result for this song and preset.
  // A toggle always inspects the live list before committing an edit.
  function applyResult(target, { id, browser }, result, source, before) {
    const previous = records.get(target);
    const status = playlistPolicy.membershipAfter(result, previous?.status);
    if (result === 'requested' || result === 'edit-uncertain') {
      if (previous?.status === 'pending' && previous.before === before) return;
      const { attempt, delay } = playlistPolicy.rechecks.first;
      records.set(target, { id, browser, commands: current().commands, status: 'pending', before,
        attempt, nextReadAt: now() + delay });
    } else if (status !== 'unknown') {
      records.set(target, { id, browser, commands: current().commands, status, nextReadAt: now() + REFRESH_MS });
    }
    // A duplicate warning from Add is not a fresh inspection of the list.
    // Keep a sibling's question mark read-only until its feedback expires.
    for (const item of displayed.values()) {
      if (result === 'exists' && item.playlistFeedback === 'unknown') continue;
      if (item !== source && !item.playlistBusy && item.playlistFeedbackTarget === target) clearFeedback(item);
    }
  }

  function destinations() {
    const runtime = current();
    const ids = new Set();
    for (const item of displayed.values()) {
      if (playlistLookup(item) === 'off') continue;
      const preset = item.settings.playlistDestination;
      if (preset.browser === runtime.session.access.browser && playlistPolicy.validDestination(preset.id)) ids.add(preset.id);
    }
    return [...ids];
  }

  // A profile switch may remove and recreate a key between two paints.
  // Do not inherit a receipt from the last instance of a hidden preset.
  function release(target) {
    if (!target) return;
    for (const item of displayed.values()) if (item.playlistStatusTarget === target) return;
    records.delete(target);
  }

  // A browser observation replaces only the matching display record. It
  // never sends a command or changes the direction of an unpainted key.
  function observe({ clientId, pageId, trackEpoch, videoId, id, status, before, alreadyListed }) {
    const runtime = current();
    const [tab, state] = runtime.players.selected() || [];
    if (!runtime.commands.playlistMembershipAvailable || tab !== clientId || !state ||
        state.pageId !== pageId || state.trackEpoch !== trackEpoch || restorableTrackId(state) !== videoId ||
        !playlistPolicy.validMembershipUpdate(status) || !playlistPolicy.validDestination(id)) return false;
    const preset = { id, browser: runtime.session.access.browser };
    const target = membershipTarget(runtime, preset);
    if (!target || ![...displayed.values()].some(item => playlistLookup(item) !== 'off' && item.playlistStatusTarget === target &&
        sameDestination(item.settings.playlistDestination, preset))) return false;
    const record = records.get(target);
    if (record?.status === 'pending' && record.before === status) return true;
    const result = alreadyListed === true && status === 'present' ? 'exists' : status;
    invalidate(preset, target);
    applyResult(target, preset, result, undefined, playlistPolicy.definiteMembership(before) ? before : undefined);
    onChange();
    return true;
  }

  // Manual checks bypass cached results but can join an outstanding read.
  function read(target, { id, browser }, temporaryTab = false, temporaryWindow = false) {
    const { commands } = current();
    const record = records.get(target);
    if (record?.pending) return record.pending;
    if (commands.playlistBusy) return { status: 'unknown', issue: 'busy' };
    let status, issue;
    const pending = commands.request('playlist', 0, {
      playlist: { mode: 'membership', id, browser, ...(temporaryTab && { temporaryTab: true }),
        ...(temporaryTab && temporaryWindow && { temporaryWindow: true }) },
      onPlaylist: result => {
        status = displayStatus(result);
        if (status === 'unknown' && ['closed', 'multiple', 'incomplete'].includes(result.issue)) issue = result.issue;
      },
    }).then(ok => {
      const before = record?.status === 'pending' ? record.before : undefined;
      const result = ok ? playlistPolicy.readStatus(status, before) : 'unknown';
      if (record && records.get(target) === record) {
        record.pending = null;
        // The popup may have closed its lookup tab. A failed or inconclusive
        // read schedules another check, but supplies no new display evidence.
        record.checkedTemporary = temporaryTab;
        record.checkedWindow = temporaryTab && temporaryWindow;
        finishRead(record, result, now());
        onChange();
      }
      return { status: result, ...(ok && issue && { issue }) };
    });
    if (record) record.pending = pending;
    return pending;
  }

  function updateKey(item, runtime, active, lookup) {
    if (lookup === 'off') {
      delete item.playlistStatus;
      delete item.playlistStatusTarget;
      return;
    }
    const preset = item.settings.playlistDestination;
    const target = membershipTarget(runtime, preset);
    if (item.playlistFeedback && item.playlistFeedbackTarget !== target) {
      clearFeedback(item);
    }
    item.playlistStatus = 'unknown';
    item.playlistStatusTarget = target;
    if (!target || !runtime.commands.playlistMembershipAvailable) return;
    active.add(target);
    if (item.playlistBusy) return;
    if (item.playlistFeedback) {
      // Only a paint can change the expected direction. A second press
      // between a browser receipt and this frame still sees the old key.
      if (item.playlistFeedback === 'saved') item.playlistStatus = 'present';
      if (item.playlistFeedback === 'removed') item.playlistStatus = 'absent';
      return;
    }
    let record = records.get(target);
    if (!record || record.commands !== runtime.commands) {
      record = { id: preset.id, browser: preset.browser, commands: runtime.commands, nextReadAt: 0 };
      records.set(target, record);
    }
    item.playlistStatus = record.status || 'waiting';
    return record;
  }

  // Use the regular display refresh. Only visible presets participate, and
  // each completed read schedules a paint for the next waiting destination.
  function refresh() {
    const runtime = current();
    const active = new Set(), visible = new Map();
    let next;
    for (const item of displayed.values()) {
      const lookup = playlistLookup(item);
      const record = updateKey(item, runtime, active, lookup);
      if (!record) continue;
      const target = item.playlistStatusTarget;
      if (!visible.has(target)) visible.set(target, { target, record, keys: [], temporary: false });
      const entry = visible.get(target);
      entry.keys.push(item);
      // Routine polls of an observed song never open temporary tabs.
      if (lookup === 'temporary' && !playlistPolicy.observedMembership(record.status)) {
        entry.temporary = true;
        entry.window ||= item.settings.playlistTemporaryWindow === true;
      }
    }
    for (const key of records.keys()) if (!active.has(key)) records.delete(key);
    for (const entry of visible.values()) {
      const { record } = entry;
      // A newly enabled key can resolve a previous open-tab miss immediately.
      if (entry.temporary && record.status === 'unknown' &&
          (!record.checkedTemporary || (entry.window && !record.checkedWindow))) record.nextReadAt = 0;
      if (record.pending || now() < record.nextReadAt) continue;
      if (!next || record.nextReadAt < next.record.nextReadAt) next = entry;
    }
    if (next && !runtime.commands.playlistBusy) void read(next.target, next.record, next.temporary, next.window);
    for (const { record, keys } of visible.values()) {
      if (record.pending && (!record.status || record.status === 'unknown')) {
        for (const item of keys) item.playlistStatus = 'checking';
      }
    }
  }
  return { refresh, invalidate, applyResult, read, destinations, observe, release };
}

module.exports = { createPlaylistMonitor, membershipContext, membershipTarget, displayedMembership, displayStatus, clearFeedback };
