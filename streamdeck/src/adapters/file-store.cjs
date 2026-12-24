'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { validOrigin } = require('../domain/credentials.cjs');
const { supportedBrowser } = require('../launch-browser.cjs');
const { portNumber, DEFAULT_PORT } = require('../domain/port.cjs');
const { MAX_IMAGE_URI_LENGTH } = require('../domain/raster-artwork.cjs');

function createFileStore({ appData = process.env.APPDATA || path.join(os.homedir(), '.config'), testPort } = {}) {
  const dataDir = path.join(appData, 'MusicDeckBridge');
  const configFile = path.join(dataDir, 'config.json');
  const authFile = path.join(dataDir, 'auth.json');
  function trackFile(browser) {
    if (browser === undefined) return path.join(dataDir, 'last-track.json');
    if (!supportedBrowser(browser)) throw new Error('Unknown browser');
    return path.join(dataDir, `last-track-${browser}.json`);
  }
  function saveJson(file, value) {
    fs.mkdirSync(dataDir, { recursive: true });
    const temp = file + '.tmp-' + process.pid;
    try {
      fs.writeFileSync(temp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temp, file);
    } finally { try { fs.rmSync(temp, { force: true }); } catch {} }
  }
  function readPort() {
    if (portNumber(testPort)) return portNumber(testPort);
    try { return portNumber(JSON.parse(fs.readFileSync(configFile, 'utf8')).port) || DEFAULT_PORT; }
    catch { return DEFAULT_PORT; }
  }
  function readPairings() {
    try {
      const data = JSON.parse(fs.readFileSync(authFile, 'utf8'));
      const legacy = !Array.isArray(data.pairings);
      const pairings = new Map();
      for (const entry of legacy ? [data] : data.pairings) {
        const { token, origin } = entry;
        if (!validOrigin(origin) || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) continue;
        const firefox = origin.startsWith('moz-extension://');
        const browser = entry.browser ?? (firefox ? 'firefox' : 'chrome');
        if (supportedBrowser(browser) && firefox === (browser === 'firefox')) {
          pairings.set(browser, { token, origin, browser });
        }
      }
      const selected = pairings.has(data.selected) ? data.selected : pairings.keys().next().value;
      // Keep a pre-upgrade last-track.json with its original browser without moving it.
      const baseBrowser = legacy ? selected : data.baseBrowser;
      return { pairings, selected, baseBrowser: supportedBrowser(baseBrowser) ? baseBrowser : 'chrome' };
    } catch { /* Not paired yet */ }
    return { pairings: new Map(), selected: undefined, baseBrowser: 'chrome' };
  }
  // Read old single-pair files without rewriting them at startup. The first
  // successful change persists all browsers and the original cache owner.
  function savePairings({ pairings, selected, baseBrowser }) {
    if (!pairings.size) return fs.rmSync(authFile, { force: true });
    saveJson(authFile, { selected, baseBrowser, pairings: [...pairings.values()] });
  }
  function readLastTrack(browser) {
    const lastTrackFile = trackFile(browser);
    try {
      if (fs.statSync(lastTrackFile).size > MAX_IMAGE_URI_LENGTH + 4096) return null;
      return JSON.parse(fs.readFileSync(lastTrackFile, 'utf8'));
    } catch { return null; }
  }
  return { readPort, savePort: port => saveJson(configFile, { port }), readPairings, savePairings, readLastTrack,
    saveLastTrack: (record, browser) => record ? saveJson(trackFile(browser), record) : fs.rmSync(trackFile(browser), { force: true }) };
}
module.exports = { createFileStore };
