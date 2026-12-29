'use strict';
const { playlistPolicy } = require('../../../chrome-extension/command-policy.js');
const { actionName } = require('../domain/actions.cjs');
const { playlistModes, dialSelection, destination, sameDestination, playlistRequest } = require('../domain/playlists.cjs');
const { membershipTarget, displayedMembership, displayStatus, automatic, clearFeedback } = require('./playlist-membership.cjs');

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
    const toggle = kind === 'playlist' && selected?.id && item.settings.playlistToggle === true;
    const mode = toggle ? 'toggle' : playlistModes.get(kind);
    const editing = playlistPolicy.edits(mode);
    const target = editing && selected ? membershipTarget(current(), selected) : undefined;
    const expected = toggle && displayedMembership(item, target);
    const playlist = playlistRequest(mode, selected, item.settings, expected);
    if (editing) monitor.invalidate(selected);
    clearFeedback(item);
    item.playlistFeedbackTarget = target;
    item.playlistBusy = true;
    item.playlistFeedback = 'working';
    onChange();
    let status;
    const ok = playlist ? await commands.request('playlist', 0,
      { action: item, playlist, onPlaylist: result => { status = displayStatus(result); } }) : false;
    item.playlistBusy = false;
    if (displayed.get(context) !== item) return;
    const sameTrack = !editing || target === membershipTarget(current(), selected);
    if (commands !== current().commands || ok === null || !sameDestination(destination(item), selected) ||
        (automatic(item) && !sameTrack)) {
      clearFeedback(item);
      onChange();
      return;
    }
    if (ok && target && sameTrack && (toggle || status === 'saved' || status === 'removed')) {
      monitor.confirm(target, selected, status);
      // A later edit supersedes the two-second feedback on sibling keys.
      for (const other of displayed.values()) {
        if (other !== item && !other.playlistBusy && other.playlistFeedbackTarget === target) {
          clearFeedback(other);
        }
      }
      if (status === 'present' || status === 'absent') {
        // A mismatch refreshed the key without editing the list.
        clearFeedback(item);
        onChange();
        return;
      }
    }
    // A native showAlert would cover the key's own failure glyph.
    item.playlistFeedback = ok ? status : 'failed';
    onChange();
    item.playlistTimer = setTimeout(() => {
      if (displayed.get(context) !== item || item.playlistBusy) return;
      clearFeedback(item);
      onChange();
    }, 2000);
    item.playlistTimer.unref?.();
  }

  return { press, rotate };
}

module.exports = { createPlaylistController, resetPlaylistState };
