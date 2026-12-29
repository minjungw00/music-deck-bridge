'use strict';
const { restorableTrackId } = require('../../../chrome-extension/track-identity.js');
const { sameDestination } = require('../domain/playlists.cjs');
const { actionName } = require('../domain/actions.cjs');

const REFRESH_MS = 30000;

function clearFeedback(item) {
  clearTimeout(item.playlistTimer);
  delete item.playlistTimer;
  delete item.playlistFeedback;
}

function automatic(item) {
  return actionName(item.action) === 'playlist' && (item.settings.playlistAutoCheck === true || item.settings.playlistToggle === true) &&
    Boolean(item.settings.playlistDestination?.id);
}

// A result belongs to an uninterrupted song in one document and pairing.
function membershipTarget({ session, players }, preset) {
  if (!preset || !session?.paired || !session.extensionOnline()) return;
  const access = session.access;
  const [tab, state] = players.selected() || [];
  const video = state && restorableTrackId(state);
  if (preset.browser !== access.browser || access.blocked || !state?.pageId || !state.trackEpoch ||
      !video || !state.title || players.playlistConflict?.(tab, state)) return;
  return JSON.stringify([access.generation, access.contactEpoch, preset.browser, preset.id,
    tab, state.pageId, state.trackEpoch, video]);
}

function displayedMembership(item, target) {
  return target && item.playlistStatusTarget === target && ['present', 'absent'].includes(item.playlistStatus)
    ? item.playlistStatus : 'unknown';
}

function displayStatus(result) {
  return result.status === 'unknown' && result.partialMatch === true ? 'found' : result.status;
}

function createPlaylistMonitor({ displayed, current, onChange, now }) {
  const records = new Map();

  function invalidate(preset) {
    for (const [target, record] of records) {
      if (!preset || sameDestination(record, preset)) records.delete(target);
    }
    for (const item of displayed.values()) {
      if (item.membership && (!preset || sameDestination(item.settings.playlistDestination, preset))) delete item.membership;
    }
  }

  // The open playlist may still show the pre-edit rows. Keep a confirmed
  // receipt for one display interval only. Presses always scan the site.
  function confirm(target, { id, browser }, result) {
    const status = ['removed', 'absent'].includes(result) ? 'absent' :
      ['saved', 'exists', 'present'].includes(result) ? 'present' :
      ['found', 'duplicate'].includes(result) ? result : null;
    if (!status) return;
    records.set(target, { id, browser, commands: current().commands, status, until: now() + REFRESH_MS });
  }

  // Manual checks bypass cached results but can join an outstanding read.
  function read(target, { id, browser }) {
    const { commands } = current();
    const record = records.get(target);
    if (record?.pending) return record.pending;
    let status;
    const pending = commands.request('playlist', 0, {
      playlist: { mode: 'membership', id, browser }, onPlaylist: result => { status = displayStatus(result); },
    }).then(ok => {
      const result = ok && status ? status : 'unknown';
      if (record && records.get(target) === record) {
        record.pending = null;
        record.status = result;
        record.until = now() + REFRESH_MS;
        onChange();
      }
      return result;
    });
    if (record) record.pending = pending;
    return pending;
  }

  // Use the regular display refresh. Only visible presets participate, and
  // each completed read schedules a paint for the next waiting destination.
  function refresh() {
    const runtime = current();
    const active = new Set();
    let next;
    for (const item of displayed.values()) {
      if (!automatic(item)) {
        delete item.playlistStatus;
        delete item.playlistStatusTarget;
        continue;
      }
      const preset = item.settings.playlistDestination;
      const target = membershipTarget(runtime, preset);
      if (item.playlistFeedback && item.playlistFeedbackTarget !== target) {
        clearFeedback(item);
      }
      item.playlistStatus = 'unknown';
      item.playlistStatusTarget = target;
      if (!target || !runtime.commands.playlistMembershipAvailable) continue;
      active.add(target);
      if (item.playlistBusy) continue;
      if (item.playlistFeedback) {
        // Only a paint can change the expected direction. A second press
        // between a browser receipt and this frame still sees the old key.
        if (item.playlistFeedback === 'saved') item.playlistStatus = 'present';
        if (item.playlistFeedback === 'removed') item.playlistStatus = 'absent';
        continue;
      }
      let record = records.get(target);
      if (!record || record.commands !== runtime.commands) {
        record = { id: preset.id, browser: preset.browser, commands: runtime.commands, until: 0 };
        records.set(target, record);
      }
      item.playlistStatus = record.status || 'checking';
      if (!record.pending && now() >= record.until && (!next || record.until < next.record.until)) {
        next = { target, record };
      }
    }
    for (const key of records.keys()) if (!active.has(key)) records.delete(key);
    if (next && !runtime.commands.playlistBusy) void read(next.target, next.record);
  }
  return { refresh, invalidate, confirm, read };
}

module.exports = { createPlaylistMonitor, membershipTarget, displayedMembership, displayStatus, automatic, clearFeedback };
