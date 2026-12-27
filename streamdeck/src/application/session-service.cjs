'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const { supportedBrowser } = require('../launch-browser.cjs');
const crypto = require('node:crypto');
const protocol = require('../../../chrome-extension/protocol.js');
const { safeEqual } = require('../domain/credentials.cjs');
const EXTENSION_ONLINE_MS = 3000;
const PIN_LIFETIME_MS = 10 * 60 * 1000;

// All browser slots share one single-use PIN and one failed-attempt budget.
function createPairing({ testPin, now = Date.now } = {}) {
  let currentPin = '', pinExpiresAt = 0, failures = [];
  let pinBrowser;
  function generatePin(browser) {
    if (browser !== undefined && !supportedBrowser(browser)) return;
    pinBrowser = browser;
    currentPin = testPin ? testPin : String(crypto.randomInt(100000, 1000000));
    pinExpiresAt = now() + PIN_LIFETIME_MS;
    return currentPin;
  }
  function clear() { currentPin = ''; pinExpiresAt = 0; pinBrowser = undefined; }
  return {
    generatePin, clear,
    get pin() { return currentPin && now() < pinExpiresAt ? currentPin : ''; },
    get pinBrowser() { return this.pin ? pinBrowser : undefined; },
    get expiresAt() { return currentPin && now() < pinExpiresAt ? pinExpiresAt : 0; },
    redeem(body, origin, accept) {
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
      // Only the inspector can bind a PIN to a specific registration.
      // A correction can never cross the Firefox/Chromium origin boundary.
      if (pinBrowser && firefox !== (pinBrowser === 'firefox')) {
        return { status: 400, data: { error: 'PIN is for a different browser', errorCode: 'pin-browser-mismatch' } };
      }
      const result = accept(pinBrowser ?? browser, pinBrowser !== undefined);
      if (result.status === 200) { clear(); failures = []; }
      return result;
    },
  };
}

function createSessionService({ storage, activity, transitions, onChange, version,
  testPin, now = monotonicNow, pairing = createPairing({ testPin, now: now === monotonicNow ? Date.now : now }) }) {
  let auth = storage.readAuth();
  let generation = 0;
  let contactEpoch = 0;
  let lastExtensionContactAt = -Infinity, pairingRequired = false, compatibility = null;
  function resetSession() {
    generation++;
    transitions.reset();
    lastExtensionContactAt = -Infinity;
    pairingRequired = false;
    compatibility = null;
    onChange();
  }
  function authorized(body, origin) {
    return auth && origin === auth.origin && safeEqual(body.token, auth.token);
  }
  function connectionState() {
    if (protocolBlocked()) return 'blocked';
    if (!auth) return 'unpaired';
    if (pairingRequired) return 'credentials-missing';
    if (activity.polling()) return 'listening';
    return now() - lastExtensionContactAt < EXTENSION_ONLINE_MS ? 'grace' : 'offline';
  }
  function extensionOnline(connection = connectionState()) {
    return connection === 'listening' || connection === 'grace';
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
    generatePin: pairing.generatePin, authorized, extensionOnline,
    checkProtocol: body => applyCompatibility(protocolInfo(body)),
    get compatibility() { return compatibility; },
    get paired() { return Boolean(auth); },
    get access() {
      const connection = connectionState();
      return { paired: Boolean(auth), browser: auth?.browser || 'chrome', generation, pairingRequired,
        connection, online: extensionOnline(connection), contactEpoch,
        contactUntil: Math.max(0, lastExtensionContactAt + EXTENSION_ONLINE_MS),
        blocked: protocolBlocked(), errorCode: compatibility?.errorCode, updateRequired: compatibility?.updateRequired };
    },
    get pin() { return pairing.pin; },
    get pinBrowser() { return pairing.pinBrowser; },
    get expiresAt() { return pairing.expiresAt; },
    contact() {
      // Older extensions can send status or player state before their first
      // poll after a restart. Remember the gap across those requests.
      if (!extensionOnline()) contactEpoch++;
      pairingRequired = false;
      lastExtensionContactAt = now();
    },
    clearMissingCredentials() { pairingRequired = false; },
    missingCredentials(origin) {
      if (auth?.origin !== origin || activity.browserPolling()) return;
      pairingRequired = true;
      lastExtensionContactAt = -Infinity;
      transitions.missingCredentials();
    },
    pair(body, origin) {
      return pairing.redeem(body, origin, browser => this.acceptPair(body, origin, browser));
    },
    acceptPair(body, origin, browser) {
      const pairedCompatibility = protocolInfo(body);
      if (!pairedCompatibility.compatible) {
        if (!auth) applyCompatibility(pairedCompatibility);
        return { status: 409, data: {
          error: 'Incompatible bridge protocol', errorCode: pairedCompatibility.errorCode, compatibility: pairedCompatibility } };
      }
      const token = crypto.randomBytes(32).toString('hex');
      const credentials = { token, origin, browser };
      // A compatible candidate cannot change the active session until persisted.
      storage.saveAuth(credentials);
      resetSession();
      auth = credentials;
      compatibility = pairedCompatibility;
      lastExtensionContactAt = now();
      onChange();
      return { status: 200, data: { token, compatibility } };
    },
    unpair() {
      // Persist revocation first; failed deletion leaves the active pair intact.
      storage.removeAuth();
      auth = null;
      pairing.clear();
      resetSession();
    },
  };
}
module.exports = { createSessionService, createPairing, EXTENSION_ONLINE_MS };
