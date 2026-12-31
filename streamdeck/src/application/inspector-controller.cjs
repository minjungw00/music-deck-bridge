'use strict';
const { membershipContext } = require('./playlist-membership.cjs');
const protocol = require('../../../chrome-extension/protocol.js');
const { PLUGIN_ID, VOLUME_ACTION_NAMES, actionName } = require('../domain/actions.cjs');
const { playlistModes, playlistLookup } = require('../domain/playlists.cjs');
const { playerFreshness } = require('../domain/player-state.cjs');
const { validStep, validFeedbackSeconds } = require('../domain/volume-feedback.cjs');
const { albumGroups, albumSettings, validAlbumGap, keyDisplay } = require('../domain/album-groups.cjs');
const CONNECTION_REQUESTS = new Set(['generate-pin', 'get-connection', 'clear-deck-failure', 'set-linked-fit', 'set-linked-gap']);

function createInspectorController({ displayed, current, monitor, browsers, ports, output, onChange, openStore, version, now }) {
  function retainPreview(item, incoming, previewName, setting, validate = Number) {
    const preview = item[previewName];
    if (!preview) return;
    if (validate(incoming[setting]) === preview.value) item[previewName] = null;
    else if (now() - preview.at < 3500) incoming[setting] = preview.value;
    else item[previewName] = null;
  }

  function applySettings(context, incoming) {
    const item = displayed.get(context);
    if (!item) return;
    if (VOLUME_ACTION_NAMES.includes(actionName(item.action))) {
      retainPreview(item, incoming, 'volumePreview', 'volumeStep');
      retainPreview(item, incoming, 'durationPreview', 'volumeFeedbackSeconds', validFeedbackSeconds);
    }
    item.settings = item.linkedArtworkEdits ? { ...incoming, ...item.linkedArtworkEdits } : incoming;
    item.volumeFeedback?.configure(item.settings);
    onChange();
  }

  function linkedArtworkSettings(context, item, request) {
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
    return albumSettings(group);
  }

  async function checkMembership(context, item) {
    const { commands } = current();
    const { id, browser } = item.settings.playlistDestination;
    const { target, issue } = membershipContext(current(), item.settings.playlistDestination);
    const check = { target, issue, commands, result: { id, browser, status: 'checking' }, until: now() + 11000 };
    item.membership = check;
    const blocked = commands.siteAccessRequired ? 'access' : issue;
    const result = blocked ? { status: 'unknown', issue: blocked } :
      await monitor.read(target, item.settings.playlistDestination, playlistLookup(item) === 'temporary',
        item.settings.playlistTemporaryWindow === true);
    if (displayed.get(context) !== item || item.membership !== check) return;
    Object.assign(check.result, result);
    check.until = now() + 5000;
    handleConnectionRequest(context, {});
  }

  function handleConnectionRequest(context, request) {
    const { session, players, commands } = current();
    const item = displayed.get(context);
    const linked = linkedArtworkSettings(context, item, request);
    const chosen = players.selected();
    const access = session.access;
    const failure = browsers?.recentDeckFailure;
    const check = item?.membership;
    if (check) {
      const { target, issue } = membershipContext(current(), item.settings.playlistDestination);
      if (check.commands !== commands || now() >= check.until || check.target !== target || check.issue !== issue) delete item.membership;
    }
    const { playerStale, playerIdle } = playerFreshness(chosen?.[1], commands.canRefreshPlayer, now());
    output.send({ event: 'sendToPropertyInspector', context,
      payload: { type: 'connection', paired: session.paired,
        ...(item?.membership && { playlistMembership: item.membership.result }),
        targets: browsers?.targets, selectionFailed: request.selectionFailed,
        browser: session.paired ? access.browser : null, pairingRequired: access?.pairingRequired === true,
        extensionOnline: session.extensionOnline(), playerActive: Boolean(chosen),
        ...(commands.siteAccessRequired && { siteAccessRequired: true }),
        playerStale: playerIdle,
        ...(!playerStale && chosen?.[1].controlIssues && { controlIssues: chosen[1].controlIssues }),
        ...browsers?.pendingPin,
        serverPort: ports.port, bridgeOnline: ports.online, portError: ports.error,
        lastCommandError: commands.errorFor(item), lastControlIssue: commands.controlIssueFor?.(item),
        recentDeckFailure: failure ? { id: failure.id, recovered: failure.recovered,
          at: failure.at, error: failure.error, browser: failure.browser,
          ...(failure.controlIssue && { controlIssue: failure.controlIssue }),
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

  function handleRequest({ action, context, payload }) {
    // Stream Deck's property inspector is the only source of this event.
    if (!action?.startsWith(PLUGIN_ID + '.')) return;
    const request = payload?.type;
    if (request === 'playlist-check') {
      const item = displayed.get(context);
      const preset = item?.settings.playlistDestination;
      if (item?.action === action && ['playlist', 'playlistremove'].includes(actionName(action)) &&
          preset?.id && preset.id === payload.id && preset.browser === payload.browser) {
        void checkMembership(context, item);
      }
      return;
    }
    if (request === 'playlist-options' && playlistModes.has(actionName(action))) {
      const item = displayed.get(context);
      if (!item || item.action !== action) return;
      const { commands, session } = current();
      const browser = session.access.browser;
      let list;
      void commands.request('playlist', 0, {
        playlist: { mode: 'list' }, onPlaylist: result => { list = result; },
      }).then(ok => {
        if (displayed.get(context) !== item) return;
        const valid = ok && list && commands === current().commands && browser === session.access.browser;
        output.send({ event: 'sendToPropertyInspector', context, payload: {
          type: 'playlist-options', browser, ok: Boolean(valid), truncated: valid && list.truncated,
          options: valid ? list.options : [],
        } });
      });
      return;
    }
    if (request === 'open-extension-store') {
      if (typeof payload.browser === 'string') void handleStoreRequest(context, payload.browser);
      return;
    }
    if (request === 'select-browser') {
      let selected = false;
      try { selected = browsers.select(payload.browser); }
      catch { /* Keep the committed target when storage is unavailable. */ }
      handleConnectionRequest(context, { type: request, selectionFailed: !selected });
      return;
    }
    if (request === 'generate-pin') browsers.generatePin(payload.browser);
    if (request === 'clear-deck-failure') browsers.clearDeckFailure(payload.id);
    if (request === 'volume-preview') {
      // Saved settings can arrive after the next key press or dial rotation.
      // Update the active action immediately, even while the inspector is being dragged.
      const item = displayed.get(context);
      const value = validStep(payload?.value);
      if (item && VOLUME_ACTION_NAMES.includes(actionName(item.action)) && value !== null) {
        item.volumePreview = { value, at: now() };
        item.settings.volumeStep = value;
      }
      return;
    }
    if (request === 'volume-duration-preview') {
      const item = displayed.get(context);
      const value = validFeedbackSeconds(payload?.value);
      if (item && ['volumeup', 'volumedown'].includes(actionName(item.action)) && value !== null) {
        item.durationPreview = { value, at: now() };
        item.settings.volumeFeedbackSeconds = value;
        item.volumeFeedback?.configure(item.settings);
        onChange();
      }
      return;
    }
    if (request === 'set-port') {
      void ports.change(payload?.port).then(result => {
        output.send({ event: 'sendToPropertyInspector', context,
          payload: { type: 'port-result', ...result, serverPort: ports.port } });
      });
      return;
    }
    if (CONNECTION_REQUESTS.has(request)) handleConnectionRequest(context, payload);
  }
  return { applySettings, handleRequest };
}
module.exports = { createInspectorController };
