'use strict';
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const { spawn } = require('node:child_process');

const MUSIC_URL = 'https://music.youtube.com/';

// Pairing can select a known browser, never an executable path or arguments.
const locations = new Map([
  ['chrome', ['Google/Chrome/Application/chrome.exe']],
  ['edge', ['Microsoft/Edge/Application/msedge.exe']],
  ['brave', ['BraveSoftware/Brave-Browser/Application/brave.exe']],
  ['vivaldi', ['Vivaldi/Application/vivaldi.exe']],
  ['opera', ['Programs/Opera/opera.exe', 'Opera/opera.exe', 'Programs/Opera/launcher.exe', 'Opera/launcher.exe']],
  ['firefox', ['Mozilla Firefox/firefox.exe', 'Programs/Mozilla Firefox/firefox.exe']],
]);

// A paired extension owns tab selection and creation after the browser wakes.
async function launchBrowser({ browser = 'chrome', openMusic = true, env = process.env, platform = process.platform,
  exists = existsSync, spawnProcess = spawn } = {}) {
  if (platform !== 'win32') throw new Error('Browser launch is supported on Windows.');
  if (!locations.has(browser)) throw new Error('Unsupported browser');
  const roots = [env.LOCALAPPDATA, env.PROGRAMW6432, env.PROGRAMFILES, env['PROGRAMFILES(X86)']];
  const executable = [...new Set(roots.filter(Boolean))]
    .flatMap(root => locations.get(browser).map(file => join(root, file))).find(exists);
  if (!executable) throw new Error(`${browser} was not found in its standard installation locations.`);
  await new Promise((resolve, reject) => {
    const child = spawnProcess(executable, openMusic ? [MUSIC_URL] : [], { detached: true, stdio: 'ignore', shell: false });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

module.exports = { launchBrowser, supportedBrowser: name => locations.has(name) };
