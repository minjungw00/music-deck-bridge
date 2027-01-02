'use strict';
const { playlistPolicy } = require('../../../chrome-extension/command-policy.js');
const { restorableTrackId } = require('../../../chrome-extension/track-identity.js');
const { sameDestination, playlistLookup } = require('../domain/playlists.cjs');

const REFRESH_MS = 30000;

function allowsMore(lookup, previous) {
  return (lookup?.temporaryTab && !previous?.temporaryTab) ||
    (lookup?.temporaryWindow && !previous?.temporaryWindow);
}

function finishRead(record, result, time, elapsed) {
  if (playlistPolicy.observedMembership(result)) {
    record.status = result;
    record.failures = 0;
    record.nextReadAt = time + REFRESH_MS;
    return;
  }
  // Only the reads are retried. A missing receipt never authorizes a write.
  if (record.status === 'pending') {
    const next = playlistPolicy.rechecks.next(record.attempt, result, record.before, elapsed);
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

function selectedSong(players) {
  const [tab, state] = players.selected() || [];
  if (!state) return { issue: 'player' };
  if (players.playlistConflict?.(tab, state)) return { issue: 'conflict' };
  const video = restorableTrackId(state);
  if (!state.pageId || !state.trackEpoch || !video || !state.title) return { issue: 'track' };
  return { tab, pageId: state.pageId, trackEpoch: state.trackEpoch, video };
}

// Resolve lazily so a display without matching keys never selects a player.
// Share only within a synchronous paint. Presses and receipts resolve afresh.
function createMembershipResolver({ session, players }) {
  let access, song;
  return preset => {
    if (!preset || !session?.paired) return { issue: 'unpaired' };
    access ??= session.access;
    if (preset.browser !== access.browser) return { issue: 'browser' };
    song ??= access.blocked || !session.extensionOnline() ? { issue: 'connection' } : selectedSong(players);
    if (song.issue) return song;
    return { target: JSON.stringify([access.generation, access.contactEpoch, preset.browser, preset.id,
      song.tab, song.pageId, song.trackEpoch, song.video]) };
  };
}

function membershipContext(runtime, preset) {
  return createMembershipResolver(runtime)(preset);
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
      const { attempt, delay } = playlistPolicy.rechecks.first(before);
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
      if (!playlistLookup(item)) continue;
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
    if (!target || ![...displayed.values()].some(item => playlistLookup(item) && item.playlistStatusTarget === target &&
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
  function read(target, { id, browser }, lookup) {
    const { commands } = current();
    const record = records.get(target);
    if (record?.pending) return record.pending;
    if (commands.playlistBusy) return { status: 'unknown', issue: 'busy' };
    let status, issue;
    const started = now();
    const pending = commands.request('playlist', 0, {
      playlist: { mode: 'membership', id, browser, ...lookup },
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
        record.lastLookup = lookup;
        const finished = now();
        finishRead(record, result, finished, finished - started);
        onChange();
      }
      return { status: result, ...(ok && issue && { issue }) };
    });
    if (record) record.pending = pending;
    return pending;
  }

  function updateKey(item, target, commands, active) {
    if (item.playlistFeedback && item.playlistFeedbackTarget !== target) {
      clearFeedback(item);
    }
    item.playlistStatus = 'unknown';
    item.playlistStatusTarget = target;
    if (!target || !commands.playlistMembershipAvailable) return;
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
    if (!record || record.commands !== commands) {
      const { id, browser } = item.settings.playlistDestination;
      record = { id, browser, commands, nextReadAt: 0 };
      records.set(target, record);
    }
    item.playlistStatus = record.status || 'waiting';
    return record;
  }

  function visibleDestinations(runtime) {
    const resolve = createMembershipResolver(runtime);
    const active = new Set(), visible = new Map();
    for (const item of displayed.values()) {
      const lookup = playlistLookup(item);
      if (!lookup) {
        delete item.playlistStatus;
        delete item.playlistStatusTarget;
        continue;
      }
      const { target } = resolve(item.settings.playlistDestination);
      const record = updateKey(item, target, runtime.commands, active);
      if (!record) continue;
      if (!visible.has(target)) visible.set(target, { target, record, keys: [] });
      const entry = visible.get(target);
      entry.keys.push(item);
      // Routine polls of an observed song never open temporary tabs.
      if (!playlistPolicy.observedMembership(record.status) && allowsMore(lookup, entry.lookup)) {
        entry.lookup = lookup;
      }
    }
    for (const key of records.keys()) if (!active.has(key)) records.delete(key);
    return visible;
  }

  // Each completed read schedules a paint for the next waiting destination.
  function refresh() {
    const runtime = current();
    const visible = visibleDestinations(runtime);
    let next;
    for (const entry of visible.values()) {
      const { record } = entry;
      // A newly enabled key can resolve a previous open-tab miss immediately.
      if (record.status === 'unknown' && allowsMore(entry.lookup, record.lastLookup)) record.nextReadAt = 0;
      if (record.pending || now() < record.nextReadAt) continue;
      if (!next || record.nextReadAt < next.record.nextReadAt) next = entry;
    }
    if (next && !runtime.commands.playlistBusy) void read(next.target, next.record, next.lookup);
    for (const { record, keys } of visible.values()) {
      if (record.pending && (!record.status || record.status === 'unknown')) {
        for (const item of keys) item.playlistStatus = 'checking';
      }
    }
  }
  return { refresh, invalidate, applyResult, read, destinations, observe, release };
}

module.exports = { createPlaylistMonitor, membershipContext, membershipTarget, displayedMembership, displayStatus, clearFeedback };
