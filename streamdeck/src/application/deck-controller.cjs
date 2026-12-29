'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const { actionName } = require('../domain/actions.cjs');
const { playlistModes, dialSelection, destination } = require('../domain/playlists.cjs');
const { limit } = require('../domain/values.cjs');
const { createVolumeKeyFeedback } = require('./volume-key-feedback.cjs');
const { createPlaylistMonitor, membershipTarget, displayedMembership, automatic } = require('./playlist-membership.cjs');
const { createInspectorController } = require('./inspector-controller.cjs');

function createDeckController({ displayed, commands, session, ports, players, browsers, output, onChange, openStore,
  version, now = monotonicNow }) {
  const current = () => browsers?.current ?? { commands, session, players };
  const monitor = createPlaylistMonitor({ displayed, current, onChange, now });
  const inspector = createInspectorController({ displayed, current, monitor, browsers, ports, output, onChange, openStore, version, now });

  function controlPlayer(context, type, amount = 0, dialTicks) {
    const { commands } = current();
    const item = displayed.get(context);
    const options = { action: item };
    if (dialTicks !== undefined) options.dialTicks = dialTicks;
    void commands.request(type, amount, options).then(ok => {
      if (ok === false && commands === current().commands && displayed.get(context) === item) output.send({ event: 'showAlert', context });
    });
  }
  const sameDestination = (a, b) => a?.id === b?.id && a?.browser === b?.browser;
  async function runPlaylist(context, kind) {
    const item = displayed.get(context);
    if (!item || item.playlistBusy || actionName(item.action) !== kind) return;
    const { commands } = current();
    const selected = destination(item);
    const toggle = kind === 'playlist' && selected?.id && item.settings.playlistToggle === true;
    const mode = toggle ? 'toggle' : playlistModes.get(kind);
    const editing = ['save', 'remove', 'toggle'].includes(mode);
    const target = editing && selected ? membershipTarget(current(), selected) : undefined;
    const expected = toggle && displayedMembership(item, target);
    if (editing) {
      monitor.invalidate(selected);
      for (const other of displayed.values()) {
        if (other.membership && (!selected || sameDestination(other.settings.playlistDestination, selected))) {
          delete other.membership;
        }
      }
    }
    const playlist = selected ? { mode, id: selected.id, browser: selected.browser } :
      mode === 'save' ? { mode: 'choose' } : null;
    clearTimeout(item.playlistTimer);
    if (toggle) {
      playlist.expected = expected;
      if (item.settings.playlistManageTab === true) playlist.manageTab = true;
    }
    if (selected && (mode === 'remove' || (toggle && expected === 'present')) && item.settings.playlistSwitchTab === true) {
      playlist.switchTab = true;
    }
    if (selected && editing && item.settings.playlistRestoreWindow === true) {
      playlist.restoreWindow = true;
    }
    item.playlistFeedbackTarget = target;
    item.playlistBusy = true;
    item.playlistFeedback = 'working';
    onChange();
    let status;
    const ok = playlist ? await commands.request('playlist', 0,
      { action: item, playlist, onPlaylist: result => { status = result.status; } }) : false;
    item.playlistBusy = false;
    if (displayed.get(context) !== item) return;
    const sameTrack = !editing || target === membershipTarget(current(), selected);
    if (commands !== current().commands || ok === null || !sameDestination(destination(item), selected) ||
        (automatic(item) && !sameTrack)) {
      delete item.playlistFeedback;
      onChange();
      return;
    }
    if (ok && target && sameTrack && (toggle || status === 'saved' || status === 'removed')) {
      monitor.confirm(target, selected, status);
      // A later edit supersedes the two-second feedback on sibling keys.
      for (const other of displayed.values()) {
        if (other !== item && !other.playlistBusy && other.playlistFeedbackTarget === target) {
          clearTimeout(other.playlistTimer);
          delete other.playlistFeedback;
        }
      }
      if (status === 'present' || status === 'absent') {
        // A mismatch refreshed the key without editing the list.
        delete item.playlistFeedback;
        onChange();
        return;
      }
    }
    // A native showAlert would cover the key's own failure glyph.
    item.playlistFeedback = ok ? status : 'failed';
    onChange();
    item.playlistTimer = setTimeout(() => {
      if (displayed.get(context) !== item || item.playlistBusy) return;
      delete item.playlistFeedback;
      onChange();
    }, 2000);
    item.playlistTimer.unref?.();
  }
  function volumeStep(context) {
    const item = displayed.get(context);
    const raw = Number(item?.volumePreview?.value ?? item?.settings?.volumeStep);
    return Number.isInteger(raw) ? limit(raw, 1, 5) : 4;
  }
  function changeVolume(context, amount) {
    const { commands, players } = current();
    const item = displayed.get(context);
    const feedback = item && (item.volumeFeedback ||= createVolumeKeyFeedback());
    const token = feedback?.begin(players?.selected(), item.settings);
    void commands.request('volume_delta', amount, { action: item }).then(ok => {
      if (!item || displayed.get(context) !== item || feedback !== item.volumeFeedback || !feedback.complete(token, ok, now())) return;
      if (ok === false) output.send({ event: 'showAlert', context });
      onChange();
    });
  }

  function handleInput(e) {
    const kind = actionName(e.action || '');
    if (e.event === 'keyDown') {
      if (playlistModes.has(kind) && kind !== 'playlistdial') {
        void runPlaylist(e.context, kind);
        return;
      }
      if (kind === 'volumeup' || kind === 'volumedown') {
        changeVolume(e.context, (kind === 'volumeup' ? 1 : -1) * volumeStep(e.context));
        return;
      }
      const type = ({ nowplaying: 'toggle', toggle: 'toggle', open: 'open', prev: 'prev',
        next: 'next', mute: 'mute', like: 'like', dislike: 'dislike', repeat: 'repeat', shuffle: 'shuffle' })[kind];
      if (type) controlPlayer(e.context, type);
    } else if (e.event === 'dialRotate') {
      const ticks = Number(e.payload?.ticks) || 0;
      if (kind === 'playlistdial' && Number.isSafeInteger(ticks) && ticks !== 0) {
        const item = displayed.get(e.context);
        const next = item && dialSelection(item, ticks);
        if (!next) return;
        item.playlistCursor = next.id;
        clearTimeout(item.playlistTimer);
        delete item.playlistFeedback;
        onChange();
        return;
      }
      if (kind === 'volume' && Number.isSafeInteger(ticks) && ticks !== 0) {
        controlPlayer(e.context, 'volume_delta', limit(ticks * volumeStep(e.context), -100, 100), ticks);
      }
      if (kind === 'trackdial' && Number.isSafeInteger(ticks) && ticks !== 0) {
        const count = Math.min(Math.abs(ticks), 5);
        for (let i = 0; i < count; i++) controlPlayer(e.context, ticks > 0 ? 'next' : 'prev');
      }
    } else if (e.event === 'dialDown' || e.event === 'touchTap') {
      if (kind === 'playlistdial' && e.event === 'dialDown') void runPlaylist(e.context, kind);
      if (kind === 'volume') controlPlayer(e.context, 'mute');
      if (kind === 'trackdial') controlPlayer(e.context, 'toggle');
    }
  }

  function handleDeckEvent(e) {
    if (!e || !e.event) return;
    if (e.event === 'willAppear') {
      const { device, row, column } = e.position || {};
      const validCoordinate = value => Number.isInteger(value) && value >= 0 && value < 64;
      const position = typeof device === 'string' && device && validCoordinate(row) && validCoordinate(column) ?
        { device, row, column } : null;
      displayed.set(e.context, { action: e.action, position, lastImage: '', lastTitle: null, settings: e.payload?.settings || {} });
      onChange(); return;
    }
    if (e.event === 'willDisappear') {
      if (displayed.delete(e.context)) onChange();
      return;
    }
    if (e.event === 'deviceDidDisconnect') {
      let removed = false;
      for (const [context, item] of displayed) {
        if (item.position?.device === e.device) removed = displayed.delete(context) || removed;
      }
      if (removed) onChange();
      return;
    }
    if (e.event === 'didReceiveSettings') {
      const item = displayed.get(e.context);
      const settings = e.payload?.settings || {};
      if (item && (!sameDestination(item.settings.playlistDestination, settings.playlistDestination) ||
          item.settings.playlistToggle !== settings.playlistToggle ||
          (item.playlistCursor && !settings.playlistLibrary?.options?.some(row => row.id === item.playlistCursor)))) {
        delete item.playlistCursor;
        delete item.membership;
        clearTimeout(item.playlistTimer);
        delete item.playlistFeedback;
        delete item.playlistStatusTarget;
      }
      return inspector.applySettings(e.context, settings);
    }
    if (e.event === 'sendToPlugin') return inspector.handleRequest(e);
    handleInput(e);
  }
  return { handle: handleDeckEvent, refreshPlaylists: monitor.refresh };
}
module.exports = { createDeckController };
