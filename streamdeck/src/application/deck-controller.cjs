'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const { actionName } = require('../domain/actions.cjs');
const { playlistModes } = require('../domain/playlists.cjs');
const { limit } = require('../domain/values.cjs');
const { configuredStep } = require('../domain/volume-feedback.cjs');
const { createVolumeKeyFeedback } = require('./volume-key-feedback.cjs');
const { createPlaylistController, resetPlaylistState } = require('./playlist-controller.cjs');
const { createPlaylistMonitor } = require('./playlist-membership.cjs');
const { createInspectorController } = require('./inspector-controller.cjs');

function createDeckController({ displayed, commands, session, ports, players, browsers, output, onChange, openStore,
  version, now = monotonicNow }) {
  const current = () => browsers?.current ?? { commands, session, players };
  const monitor = createPlaylistMonitor({ displayed, current, onChange, now });
  const playlists = createPlaylistController({ displayed, current, monitor, onChange });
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
  function volumeStep(context) {
    const item = displayed.get(context);
    return configuredStep(item?.volumePreview?.value ?? item?.settings?.volumeStep);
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
        void playlists.press(e.context, kind);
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
      if (!Number.isSafeInteger(ticks) || !ticks) return;
      if (kind === 'playlistdial') return playlists.rotate(e.context, ticks);
      if (kind === 'volume') {
        controlPlayer(e.context, 'volume_delta', limit(ticks * volumeStep(e.context), -100, 100), ticks);
      }
      if (kind === 'trackdial') {
        const count = Math.min(Math.abs(ticks), 5);
        for (let i = 0; i < count; i++) controlPlayer(e.context, ticks > 0 ? 'next' : 'prev');
      }
    } else if (e.event === 'dialDown' || e.event === 'touchTap') {
      if (kind === 'playlistdial' && e.event === 'dialDown') void playlists.press(e.context, kind);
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
      const item = displayed.get(e.context);
      if (displayed.delete(e.context)) {
        monitor.release(item.playlistStatusTarget);
        onChange();
      }
      return;
    }
    if (e.event === 'deviceDidDisconnect') {
      let removed = false;
      for (const [context, item] of displayed) {
        if (item.position?.device === e.device) {
          displayed.delete(context);
          monitor.release(item.playlistStatusTarget);
          removed = true;
        }
      }
      if (removed) onChange();
      return;
    }
    if (e.event === 'didReceiveSettings') {
      const item = displayed.get(e.context);
      const settings = e.payload?.settings || {};
      if (item) resetPlaylistState(item, settings);
      return inspector.applySettings(e.context, settings);
    }
    if (e.event === 'sendToPlugin') return inspector.handleRequest(e);
    handleInput(e);
  }
  return { handle: handleDeckEvent, refreshPlaylists: monitor.refresh,
    playlistKeys: monitor.destinations, observeMembership: monitor.observe };
}
module.exports = { createDeckController };
