'use strict';
const protocol = require('../../../chrome-extension/protocol.js');
const { PLUGIN_ID, VOLUME_ACTION_NAMES, actionName } = require('../domain/actions.cjs');
const { limit } = require('../domain/values.cjs');
const { PLAYER_STALE_MS } = require('../domain/player-state.cjs');
const { validFeedbackSeconds } = require('../domain/volume-feedback.cjs');
const { createVolumeKeyFeedback } = require('./volume-key-feedback.cjs');
const { albumGroups, albumSettings, validAlbumGap, keyDisplay } = require('../domain/album-groups.cjs');
const CONNECTION_REQUESTS = new Set(['generate-pin', 'get-connection', 'clear-deck-failure', 'set-linked-fit', 'set-linked-gap']);

function createDeckController({ displayed, commands, session, ports, players, browsers, output, onChange, openStore,
  version, now = Date.now }) {
  const current = () => browsers?.current ?? { commands, session, players };
  function controlPlayer(context, type, amount = 0) {
    const { commands } = current();
    const item = displayed.get(context);
    void commands.request(type, amount, { action: item }).then(ok => {
      if (ok === false && commands === current().commands && displayed.get(context) === item) output.send({ event: 'showAlert', context });
    });
  }
  function volumeStep(context) {
    const item = displayed.get(context);
    const raw = Number(item?.volumePreview?.value ?? item?.settings?.volumeStep);
    return Number.isInteger(raw) ? limit(raw, 1, 5) : 4;
  }
  function retainPreview(item, incoming, previewName, setting, validate = Number) {
    const preview = item[previewName];
    if (!preview) return;
    if (validate(incoming[setting]) === preview.value) item[previewName] = null;
    else if (now() - preview.at < 3500) incoming[setting] = preview.value;
    else item[previewName] = null;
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
  function handleConnectionRequest(context, request) {
    const { session, players, commands } = current();
    const item = displayed.get(context);
    const group = keyDisplay(item?.settings) === 'linked' ?
      albumGroups(displayed).find(members => members.some(key => key.context === context)) ||
        [{ context, settings: item.settings }] : [];
    const fit = request.type === 'set-linked-fit' && ['width', 'height'].includes(request.fit) ? request.fit : null;
    const gap = request.type === 'set-linked-gap' && validAlbumGap(request.gap) ? request.gap : null;
    if ((fit || gap) && group.length) {
      const update = fit ? { linkedArtworkFit: fit } : { linkedArtworkGap: { horizontal: gap.horizontal, vertical: gap.vertical } };
      for (const key of group) {
        const action = displayed.get(key.context);
        // These fields are edited by the controller. Host settings can echo an
        // older edit, including after the latest one has already been echoed.
        Object.assign(action.linkedArtworkEdits ||= {}, update);
        const currentGap = key.settings.linkedArtworkGap;
        if (fit ? key.settings.linkedArtworkFit === fit :
          currentGap?.horizontal === gap.horizontal && currentGap?.vertical === gap.vertical) continue;
        const settings = { ...key.settings, ...update };
        action.settings = key.settings = settings;
        output.send({ event: 'setSettings', context: key.context, payload: { settings } });
      }
      onChange();
    }
    const linked = albumSettings(group);
    const chosen = players.selected();
    const access = session.access;
    const failure = browsers?.recentDeckFailure;
    output.send({ event: 'sendToPropertyInspector', context,
      payload: { type: 'connection', paired: session.paired,
        targets: browsers?.targets, selectionFailed: request.selectionFailed,
        browser: session.paired ? access.browser : null, pairingRequired: access?.pairingRequired === true,
        extensionOnline: session.extensionOnline(), playerActive: Boolean(chosen),
        playerStale: Boolean(chosen) && now() - chosen[1].lastMediaSyncAt > PLAYER_STALE_MS,
        pin: session.pin, expiresAt: session.expiresAt,
        serverPort: ports.port, bridgeOnline: ports.online, portError: ports.error,
        lastCommandError: commands.errorFor(item),
        recentDeckFailure: failure ? { id: failure.id, recovered: failure.recovered,
          at: failure.at, error: failure.error, browser: failure.browser,
          updateRequired: failure.updateRequired,
          label: output.actionLabel(failure.action, failure.command) } : null,
        repeatError: commands.repeatError, shuffleError: commands.shuffleError,
        linkedArtworkFit: linked.fit, linkedArtworkGap: linked.gap,
        pluginVersion: version, ...protocol.descriptor, compatibility: session.compatibility } });
  }
  async function handleStoreRequest(context, browser) {
    let ok = false;
    try {
      await openStore(browser);
      ok = true;
    } catch {
      // The inspector provides manual instructions without exposing local paths.
    }
    output.send({ event: 'sendToPropertyInspector', context, payload: { type: 'store-result', browser, ok } });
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
      if (item) {
        const incoming = e.payload?.settings || {};
        if (VOLUME_ACTION_NAMES.includes(actionName(item.action))) {
          retainPreview(item, incoming, 'volumePreview', 'volumeStep');
          retainPreview(item, incoming, 'durationPreview', 'volumeFeedbackSeconds', validFeedbackSeconds);
        }
        item.settings = item.linkedArtworkEdits ? { ...incoming, ...item.linkedArtworkEdits } : incoming;
        item.volumeFeedback?.configure(item.settings);
        onChange();
      }
      return;
    }
    const kind = actionName(e.action || '');
    if (e.event === 'sendToPlugin') {
      // Stream Deck's property inspector is the only source of this event.
      if (!e.action?.startsWith(PLUGIN_ID + '.')) return;
      const request = e.payload?.type;
      if (request === 'open-extension-store') {
        if (typeof e.payload.browser === 'string') void handleStoreRequest(e.context, e.payload.browser);
        return;
      }
      if (request === 'select-browser') {
        let selected = false;
        try { selected = browsers.select(e.payload.browser); }
        catch { /* Keep the committed target when storage is unavailable. */ }
        handleConnectionRequest(e.context, { type: request, selectionFailed: !selected });
        return;
      }
      if (request === 'generate-pin') current().session.generatePin();
      if (request === 'clear-deck-failure') browsers.clearDeckFailure(e.payload.id);
      if (request === 'volume-preview') {
        // Saved settings can arrive after the next key press or dial rotation.
        // Update the active action immediately, even while the inspector is being dragged.
        const item = displayed.get(e.context);
        const value = Number(e.payload?.value);
        if (item && VOLUME_ACTION_NAMES.includes(actionName(item.action)) && Number.isInteger(value) && value >= 1 && value <= 5) {
          item.volumePreview = { value, at: now() };
          item.settings.volumeStep = value;
        }
        return;
      }
      if (request === 'volume-duration-preview') {
        const item = displayed.get(e.context);
        const value = validFeedbackSeconds(e.payload?.value);
        if (item && ['volumeup', 'volumedown'].includes(actionName(item.action)) && value !== null) {
          item.durationPreview = { value, at: now() };
          item.settings.volumeFeedbackSeconds = value;
          item.volumeFeedback?.configure(item.settings);
          onChange();
        }
        return;
      }
      if (request === 'set-port') {
        void ports.change(e.payload?.port).then(result => {
          output.send({ event: 'sendToPropertyInspector', context: e.context,
            payload: { type: 'port-result', ...result, serverPort: ports.port } });
        });
        return;
      }
      if (CONNECTION_REQUESTS.has(request)) handleConnectionRequest(e.context, e.payload);
      return;
    }
    if (e.event === 'keyDown') {
      if (kind === 'volumeup' || kind === 'volumedown') {
        changeVolume(e.context, (kind === 'volumeup' ? 1 : -1) * volumeStep(e.context));
        return;
      }
      const type = ({ nowplaying: 'toggle', toggle: 'toggle', open: 'open', prev: 'prev',
        next: 'next', mute: 'mute', like: 'like', dislike: 'dislike', repeat: 'repeat', shuffle: 'shuffle' })[kind];
      if (type) controlPlayer(e.context, type);
    } else if (e.event === 'dialRotate') {
      const ticks = Number(e.payload?.ticks) || 0;
      if (kind === 'volume' && ticks !== 0) {
        controlPlayer(e.context, 'volume_delta', limit(ticks * volumeStep(e.context), -100, 100));
      }
      if (kind === 'trackdial' && Number.isSafeInteger(ticks) && ticks !== 0) {
        const count = Math.min(Math.abs(ticks), 5);
        for (let i = 0; i < count; i++) controlPlayer(e.context, ticks > 0 ? 'next' : 'prev');
      }
    } else if (e.event === 'dialDown') {
      const type = kind === 'volume' ? 'mute' : kind === 'trackdial' ? 'toggle' : null;
      if (type) controlPlayer(e.context, type);
    } else if (e.event === 'touchTap' && (kind === 'volume' || kind === 'trackdial')) {
      controlPlayer(e.context, kind === 'volume' ? 'mute' : 'toggle');
    }
  }
  return { handle: handleDeckEvent };
}
module.exports = { createDeckController };
