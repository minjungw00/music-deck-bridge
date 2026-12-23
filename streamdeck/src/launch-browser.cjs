'use strict';
const { existsSync } = require('node:fs');
const { dirname, join } = require('node:path');
const { spawn } = require('node:child_process');

const MUSIC_URL = 'https://music.youtube.com/';
const STORE_URL = 'https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca?utm_source=streamdeck_plugin&utm_medium=referral&utm_campaign=companion_setup';

// Pairing can select a known browser, never an executable path or arguments.
const locations = new Map([
  ['chrome', ['Google/Chrome/Application/chrome.exe']],
  ['edge', ['Microsoft/Edge/Application/msedge.exe']],
  ['brave', ['BraveSoftware/Brave-Browser/Application/brave.exe']],
  ['vivaldi', ['Vivaldi/Application/vivaldi.exe']],
  ['opera', ['Programs/Opera/opera.exe', 'Opera/opera.exe', 'Programs/Opera/launcher.exe', 'Opera/launcher.exe']],
  ['firefox', ['Mozilla Firefox/firefox.exe', 'Programs/Mozilla Firefox/firefox.exe']],
]);

async function start(browser, args, { env = process.env, platform = process.platform,
  exists = existsSync, spawnProcess = spawn } = {}) {
  if (platform !== 'win32') throw new Error('Browser launch is supported on Windows.');
  if (!locations.has(browser)) throw new Error('Unsupported browser');
  const roots = [env.LOCALAPPDATA, env.PROGRAMW6432, env.PROGRAMFILES, env['PROGRAMFILES(X86)']];
  const executable = [...new Set(roots.filter(Boolean))]
    .flatMap(root => locations.get(browser).map(file => join(root, file))).find(exists);
  if (!executable) throw new Error(`${browser} was not found in its standard installation locations.`);
  await new Promise((resolve, reject) => {
    // Inheriting the .sdPlugin working directory blocks its rename during uninstall or update.
    const child = spawnProcess(executable, args, {
      cwd: dirname(executable), detached: true, stdio: 'ignore', shell: false,
    });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

// A paired extension owns tab selection and creation after the browser wakes.
function launchBrowser({ browser = 'chrome', openMusic = true, ...options } = {}) {
  return start(browser, openMusic ? [MUSIC_URL] : [], options);
}

async function openExtensionStore(browser, options) {
  if (browser === 'firefox' || !locations.has(browser)) throw new Error('Unsupported store browser');
  await start(browser, [STORE_URL], options);
}

module.exports = { launchBrowser, openExtensionStore, supportedBrowser: name => locations.has(name) };
