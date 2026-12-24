'use strict';
const { join } = require('node:path');
const { channel } = require('node:diagnostics_channel');
const { PLUGIN_ID, ACTION_NAMES } = require('../domain/actions.cjs');
const { resolve: resolveLanguage } = require('../../io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/language.js');

// The SDK owns the WebSocket and exposes device disconnects only. Observe
// its loopback transport during registration, without opening another socket.
async function connectHost(streamDeck, onClose) {
  const port = Number(process.argv[process.argv.indexOf('-port') + 1]);
  const clients = channel('net.client.socket');
  function observe({ socket }) {
    socket.once('connect', () => {
      if (socket.remoteAddress === '127.0.0.1' && socket.remotePort === port) {
        socket.once('close', onClose);
      }
    });
  }
  clients.subscribe(observe);
  try { await streamDeck.connect(); }
  finally { clients.unsubscribe(observe); }
}

function createDeckAdapter({ onEvent, onConnected, onDisconnected, log, isTest = false }) {
  let streamDeck, sdOnline = false, locale = 'en';
  let labels = {};
  function actionLabel(action, command) {
    const name = labels[PLUGIN_ID + '.' + action]?.Name || action;
    const operation = labels[PLUGIN_ID + '.' + command]?.Name;
    return operation && command !== action ? name + ' · ' + operation : name;
  }
  function sendStream(message) {
    if (!sdOnline) return false;
    let result;
    if (message.event === 'sendToPropertyInspector') {
      // A port change can finish after the user switches inspectors.
      if (streamDeck.ui.action?.id !== message.context) return false;
      result = streamDeck.ui.sendToPropertyInspector(message.payload);
    } else {
      const action = streamDeck.actions.getActionById(message.context);
      if (!action) return false;
      if (message.event === 'setTitle') result = action.setTitle(message.payload.title);
      else if (message.event === 'setImage') result = action.setImage(message.payload.image);
      else if (message.event === 'setSettings') result = action.setSettings(message.payload.settings);
      else if (message.event === 'setFeedback' && action.isDial()) result = action.setFeedback(message.payload);
      else if (message.event === 'setFeedbackLayout' && action.isDial()) result = action.setFeedbackLayout(message.payload.layout);
      else if (message.event === 'showAlert') result = action.showAlert();
    }
    void result?.catch(error => log(`Stream Deck output error: ${error.message}`));
    return result;
  }
  function connectDeck() {
    if (!process.argv.includes('-port')) {
      if (!isTest) log('Not launched by Stream Deck: waiting for SDK launch arguments.');
      return;
    }
    const sdk = require('@elgato/streamdeck');
    streamDeck = sdk.default;
    locale = resolveLanguage(streamDeck.info.application.language);
    // The installed bundle runs in bin/. Reuse the host's localized action list.
    try { labels = require(join(__dirname, '..', locale + '.json')); }
    catch { log('Unable to load localized action names.'); }
    class BridgeAction extends sdk.SingletonAction {
      constructor(name) { super(); this.manifestId = `${PLUGIN_ID}.${name}`; }
      forward(ev) {
        const action = ev.action;
        const coordinates = ev.type === 'willAppear' && action.isKey() ? action.coordinates : undefined;
        onEvent({ event: ev.type, context: action.id, action: action.manifestId, payload: ev.payload,
          ...(coordinates ? { position: { device: action.device.id, ...coordinates } } : {}) });
      }
      onWillAppear(ev) { this.forward(ev); }
      onWillDisappear(ev) { this.forward(ev); }
      onDidReceiveSettings(ev) { this.forward(ev); }
      onSendToPlugin(ev) { this.forward(ev); }
      onKeyDown(ev) { this.forward(ev); }
      onDialRotate(ev) { this.forward(ev); }
      onDialDown(ev) { this.forward(ev); }
      onTouchTap(ev) { this.forward(ev); }
    }
    for (const name of ACTION_NAMES) {
      streamDeck.actions.registerAction(new BridgeAction(name));
    }
    streamDeck.devices.onDeviceDidDisconnect(({ device }) =>
      onEvent({ event: 'deviceDidDisconnect', device: device.id }));
    void connectHost(streamDeck, () => {
      sdOnline = false;
      onDisconnected();
    }).then(() => {
      sdOnline = true;
      onConnected();
    }).catch(error => {
      log(`Stream Deck connection error: ${error.message}`);
      process.exitCode = 1;
      onDisconnected();
    });
  }

  return { send: sendStream, connect: connectDeck, actionLabel,
    get online() { return sdOnline; }, get locale() { return locale; },
    writeLog(message) { streamDeck?.logger.info(message); } };
}
module.exports = { createDeckAdapter };
