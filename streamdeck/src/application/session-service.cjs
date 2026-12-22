'use strict';
const { supportedBrowser } = require('../launch-browser.cjs');
const crypto = require('node:crypto');
const protocol = require('../../../chrome-extension/protocol.js');
const { safeEqual } = require('../domain/credentials.cjs');
const EXTENSION_ONLINE_MS = 3000;
const PIN_LIFETIME_MS = 10 * 60 * 1000;

function createSessionService({ storage, activity, transitions, onChange, version,
  testPin, now = Date.now }) {
  let auth = storage.readAuth(), currentPin = '', pinExpiresAt = 0, failures = [];
  let generation = 0;
  let lastExtensionContactAt = 0, pairingRequired = false, compatibility = null;
  function generatePin() {
    currentPin = testPin ? testPin : String(crypto.randomInt(100000, 1000000));
    pinExpiresAt = now() + PIN_LIFETIME_MS;
    return currentPin;
  }
  function resetSession() {
    generation++;
    transitions.reset();
    lastExtensionContactAt = 0;
    pairingRequired = false;
    compatibility = null;
    onChange();
  }
  function authorized(body, origin) {
    return auth && origin === auth.origin && safeEqual(body.token, auth.token);
  }
  function extensionOnline() {
    return Boolean(auth) && !pairingRequired && !protocolBlocked() && (activity.polling() ||
      now() - lastExtensionContactAt < EXTENSION_ONLINE_MS);
  }
  function protocolBlocked() { return compatibility?.compatible === false; }
  function protocolInfo(body) {
    return { ...protocol.negotiate(body, 'plugin'), pluginVersion: version,
      extensionVersion: protocol.versionLabel(body.extensionVersion),
      peerProtocolVersion: Number.isSafeInteger(body.protocolVersion) ? body.protocolVersion : null,
      peerMinProtocolVersion: Number.isSafeInteger(body.minProtocolVersion) ? body.minProtocolVersion : null };
  }
  function applyCompatibility(info) {
    compatibility = info;
    if (protocolBlocked()) {
      transitions.blocked(compatibility);
      onChange();
      return false;
    }
    transitions.compatible();
    return true;
  }
  return {
    generatePin, authorized, extensionOnline,
    checkProtocol: body => applyCompatibility(protocolInfo(body)),
    get compatibility() { return compatibility; },
    get paired() { return Boolean(auth); },
    get access() { return { paired: Boolean(auth), browser: auth?.browser || 'chrome', generation, pairingRequired, blocked: protocolBlocked(), errorCode: compatibility?.errorCode }; },
    get pin() { return currentPin && now() < pinExpiresAt ? currentPin : ''; },
    get expiresAt() { return currentPin && now() < pinExpiresAt ? pinExpiresAt : 0; },
    contact() { pairingRequired = false; lastExtensionContactAt = now(); },
    missingCredentials(origin) {
      if (auth?.origin !== origin || activity.browserPolling()) return;
      pairingRequired = true;
      lastExtensionContactAt = 0;
      transitions.missingCredentials();
    },
    pair(body, origin) {
      failures = failures.filter(t => now() - t < 60000);
      if (failures.length >= 5) return { status: 429, data: { error: 'Too many attempts; retry in a minute' } };
      if (now() > pinExpiresAt || !safeEqual(body.pin, currentPin) || !currentPin) {
        failures.push(now());
        return { status: 403, data: { error: 'Incorrect or expired PIN' } };
      }
      const firefox = origin.startsWith('moz-extension://');
      const browser = body.browser === undefined ? (firefox ? 'firefox' : 'chrome') : body.browser;
      if (!supportedBrowser(browser) || firefox !== (browser === 'firefox')) {
        return { status: 400, data: { error: 'Invalid browser selection' } };
      }
      const pairedCompatibility = protocolInfo(body);
      if (!pairedCompatibility.compatible) {
        applyCompatibility(pairedCompatibility);
        return { status: 409, data: {
          error: 'Incompatible bridge protocol', errorCode: compatibility.errorCode, compatibility } };
      }
      const token = crypto.randomBytes(32).toString('hex');
      const credentials = { token, origin, browser };
      // A compatible candidate cannot change the active session until persisted.
      storage.saveAuth(credentials);
      resetSession();
      auth = credentials;
      compatibility = pairedCompatibility;
      lastExtensionContactAt = now();
      currentPin = ''; pinExpiresAt = 0; failures = [];
      onChange();
      return { status: 200, data: { token, compatibility } };
    },
    unpair() {
      // Persist revocation first; failed deletion leaves the active pair intact.
      storage.removeAuth();
      auth = null;
      currentPin = ''; pinExpiresAt = 0;
      resetSession();
    },
  };
}
module.exports = { createSessionService };
