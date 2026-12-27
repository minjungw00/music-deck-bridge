'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const crypto = require('node:crypto');
const protocol = require('../../../chrome-extension/protocol.js');
const { safeEqual } = require('../domain/credentials.cjs');
const EXTENSION_ONLINE_MS = 3000;

function createSessionService({ storage, activity, transitions, onChange, version, now = monotonicNow }) {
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
    authorized, extensionOnline,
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
      resetSession();
    },
  };
}
module.exports = { createSessionService, EXTENSION_ONLINE_MS };
