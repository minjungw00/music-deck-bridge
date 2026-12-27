'use strict';
const crypto = require('node:crypto');
const { supportedBrowser } = require('../launch-browser.cjs');
const { safeEqual } = require('../domain/credentials.cjs');

const PIN_LIFETIME_MS = 10 * 60 * 1000;

// All browser slots share one single-use PIN and one failed-attempt budget.
function createPairing({ testPin, now = Date.now } = {}) {
  const empty = Object.freeze({ pin: '', pinBrowser: undefined, expiresAt: 0 });
  let pending = empty, failures = [];
  function generatePin(browser) {
    if (browser !== undefined && !supportedBrowser(browser)) return;
    const pin = testPin || String(crypto.randomInt(100000, 1000000));
    pending = Object.freeze({ pin, pinBrowser: browser, expiresAt: now() + PIN_LIFETIME_MS });
    return pin;
  }
  function clear() { pending = empty; }
  return {
    generatePin, clear,
    get snapshot() { return now() < pending.expiresAt ? pending : empty; },
    redeem(body, origin, accept) {
      const { pin, expiresAt, pinBrowser } = pending;
      const time = now();
      failures = failures.filter(t => time - t < 60000);
      if (failures.length >= 5) return { status: 429, data: { error: 'Too many attempts; retry in a minute' } };
      if (!pin || time > expiresAt || !safeEqual(body.pin, pin)) {
        failures.push(time);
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

module.exports = { createPairing };
