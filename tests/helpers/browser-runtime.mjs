import { fixture } from './music-page.mjs';
import { createBridgeFixture } from './bridge.mjs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer as httpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
export const musicURL = 'https://music.youtube.com/';
export async function until(check, label) {
  const deadline = performance.now() + 10000;
  while (performance.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw Error(`Timed out: ${label}`);
}

export async function createRuntime(t) {
  let browser, site;
  // Give same-title queue entries independent player evidence by default.
  const settings = { apiTitle: 'Fixture song' };
  // Register before the bridge cleanup so Chromium releases the profile first.
  t.after(async () => {
    await browser?.close();
    if (site) { site.closeAllConnections(); await new Promise(resolve => site.close(resolve)); }
  });
  const bridge = await createBridgeFixture(t, { prefix: 'music-deck-browser-' });
  const { directory: temp, port } = bridge;
  // Ephemeral certificate/key are generated only in the temporary test profile.
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-keyout', join(temp, 'key'), '-out', join(temp, 'cert'), '-subj', '/CN=music.youtube.com'], { stdio: 'ignore' });
  site = httpsServer({ key: await readFile(join(temp, 'key')), cert: await readFile(join(temp, 'cert')) },
    (_req, res) => setTimeout(() => {
      res.setHeader('Content-Type', 'text/html');
      res.end(fixture(settings));
    }, 250));
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  const extension = join(root, 'chrome-extension');
  async function launchBrowser(restoreSession = false) {
    browser = await chromium.launchPersistentContext(join(temp, 'profile'), {
      channel: 'chromium', headless: true,
      args: [...(restoreSession ? ['--restore-last-session'] : []),
        `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
        `--host-resolver-rules=MAP music.youtube.com 127.0.0.1:${site.address().port}`, '--ignore-certificate-errors'],
    });
    return browser;
  }
  await launchBrowser();
  const worker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
  const playbackTracing = await worker.evaluate(() => chrome.runtime.getManifest().version_name?.endsWith('-dev') === true);
  const origin = new URL(worker.url()).origin === 'null' ? worker.url().split('/').slice(0, 3).join('/') : new URL(worker.url()).origin;
  const token = await worker.evaluate(async port => {
    await setLocalPort(port);
    const result = await post('/pair', { pin: '654321' });
    await chrome.storage.local.set({ bridgeToken: result.token });
    globalThis.acknowledgments = [];
    globalThis.legacyPollsStarted = 0;
    globalThis.playerSnapshots = [];
    globalThis.completedSync = { revision: 0 };
    globalThis.playlistUpdates = [];
    globalThis.tabSelections = [];
    const original = fetch;
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/listen')) legacyPollsStarted++;
      if (url.endsWith('/sync')) {
        const { clientId, state } = JSON.parse(options.body);
        playerSnapshots.push({ clientId, playing: state.playing, muted: state.muted,
          repeatMode: state.repeatMode, shuffleEnabled: state.shuffleEnabled, positionSeconds: state.positionSeconds });
      }
      if (url.endsWith('/browser-result')) {
        const { ok, reason, playlist } = JSON.parse(options.body);
        acknowledgments.push({ ok, reason, legacyPollsStarted, ...(playlist && { playlist }) });
      }
      const response = await original(url, options);
      if (url.endsWith('/playlist-membership') && (await response.clone().json()).ok) {
        const { id, status } = JSON.parse(options.body);
        playlistUpdates.push({ id, status });
      }
      if (url.endsWith('/sync') && response.ok) {
        const { state } = JSON.parse(options.body);
        globalThis.completedSync = { revision: completedSync.revision + 1,
          id: state.playerTrackId || state.trackId, epoch: state.trackEpoch };
        if (state.trackId) {
          const { selected } = await response.clone().json();
          tabSelections.push({ trackId: state.trackId, selected });
        }
      }
      return response;
    };
    void startBrowserListener();
    return result.token;
  }, port);
  const postEvent = async type => {
    const dial = type === 'volume_delta';
    const response = await bridge.post('/__test/event', { token, event: {
      event: dial ? 'dialRotate' : 'keyDown', context: type, payload: dial ? { ticks: 1 } : {},
      action: 'io.github.minjungw00.musicdeckbridge.' + (dial ? 'volume' : type),
    } }, { origin });
    assert.equal(response.status, 200);
  };
  const watch = `${musicURL}watch?v=aaaaaaaaaaa`;
  async function readSavedTrack() {
    try {
      return JSON.parse(await readFile(join(temp, 'MusicDeckBridge', 'last-track.json'), 'utf8')).track;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  const selectedTrack = () => worker.evaluate(async token => (await post('/status', { token })).player?.key, token);
  return { browser, bridge, settings, launchBrowser, worker, token, origin, postEvent, playbackTracing,
    readSavedTrack, selectedTrack, watch };
}
