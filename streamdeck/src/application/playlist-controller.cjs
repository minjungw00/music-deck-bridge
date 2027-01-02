'use strict';
const { playlistPolicy } = require('../../../chrome-extension/command-policy.js');
const { actionName } = require('../domain/actions.cjs');
const { playlistModes, playlistKeySettings, playlistLookup, dialSelection, destination, sameDestination,
  playlistRequest } = require('../domain/playlists.cjs');
const { membershipTarget, displayedMembership, displayStatus, clearFeedback } = require('./playlist-membership.cjs');

function resetPlaylistState(item, settings) {
  if (sameDestination(item.settings.playlistDestination, settings.playlistDestination) &&
      item.settings.playlistToggle === settings.playlistToggle &&
      (!item.playlistCursor || settings.playlistLibrary?.options?.some(row => row.id === item.playlistCursor))) return;
  delete item.playlistCursor;
  delete item.membership;
  delete item.playlistStatusTarget;
  clearFeedback(item);
}

function createPlaylistController({ displayed, current, monitor, onChange }) {
  function rotate(context, ticks) {
    const item = displayed.get(context);
    const next = item && dialSelection(item, ticks);
    if (!next) return;
    item.playlistCursor = next.id;
    clearFeedback(item);
    onChange();
  }

  async function press(context, kind) {
    const item = displayed.get(context);
    if (!item || item.playlistBusy || actionName(item.action) !== kind) return;
    const { commands } = current();
    const selected = destination(item);
    const { toggle } = playlistKeySettings(kind, item.settings);
    const mode = toggle ? 'toggle' : playlistModes.get(kind);
    const editing = playlistPolicy.edits(mode);
    const target = editing && selected ? membershipTarget(current(), selected) : undefined;
    const expected = toggle && displayedMembership(item, target);
    const playlist = playlistRequest(mode, selected, item, expected);
    // A manual chooser has no bound destination or membership receipt.
    if (editing && !target) monitor.invalidate(selected);
    clearFeedback(item);
    item.playlistFeedbackTarget = target;
    item.playlistBusy = true;
    item.playlistFeedback = 'working';
    onChange();
    let status;
    const ok = playlist ? await commands.request('playlist', 0,
      { action: item, playlist, onPlaylist: result => { status = displayStatus(result); } }) : false;
    item.playlistBusy = false;
    const sameTrack = !editing || target === membershipTarget(current(), selected);
    if (target && sameTrack && commands === current().commands) {
      // The inspection can stop before an edit or find an existing song.
      const retain = ok && ['unknown', 'exists', 'requested'].includes(status);
      monitor.invalidate(selected, retain ? target : undefined);
    }
    if (displayed.get(context) !== item) return;
    if (commands !== current().commands || ok === null || !sameDestination(destination(item), selected) ||
        (!sameTrack && playlistLookup(item))) {
      clearFeedback(item);
      onChange();
      return;
    }
    if (ok && target && sameTrack && status !== 'unknown') {
      monitor.applyResult(target, selected, status, item, playlistPolicy.beforeEdit(playlist));
      if (playlistPolicy.definiteMembership(status)) {
        // A mismatch refreshed the key without editing the list.
        clearFeedback(item);
        onChange();
        return;
      }
    }
    // A native showAlert would cover the key's own failure glyph.
    item.playlistFeedback = ok ? status : 'failed';
    onChange();
    // Feedback blocks the monitor for this key. Hand an unconfirmed edit
    // back to its pending indicator in time for the first scheduled read.
    const feedbackMs = ok && status === 'requested' && target && playlistLookup(item)
      ? playlistPolicy.rechecks.first(playlistPolicy.beforeEdit(playlist)).delay : 2000;
    item.playlistTimer = setTimeout(() => {
      if (displayed.get(context) !== item || item.playlistBusy) return;
      clearFeedback(item);
      onChange();
    }, feedbackMs);
    item.playlistTimer.unref?.();
  }

  return { press, rotate };
}

module.exports = { createPlaylistController, resetPlaylistState };
