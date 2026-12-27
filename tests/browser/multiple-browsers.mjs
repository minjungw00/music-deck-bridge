import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve, join } from 'node:path';
import { createBridgeFixture } from '../helpers/bridge.mjs';
import { fixture } from '../helpers/music-page.mjs';

test('two concurrent MV3 workers with the same origin obey the Deck browser selection', { timeout: 45000 }, async t => {
  const bridge = await createBridgeFixture(t);
  const extension = resolve('chrome-extension');
  const profiles = [];
  async function pair(browser) {
    const context = await chromium.launchPersistentContext(join(bridge.directory, browser), {
      channel: 'chromium', headless: true,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    profiles.push(context);
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const token = await worker.evaluate(async port => {
      await setLocalPort(port);
      // Both Chromium profiles report Chrome. Only the second PIN specifies Edge.
      await management.pair({ pin: '654321', browser: 'chrome', autoBrowser: true });
      return pairedToken();
    }, bridge.port);
    assert.equal(await worker.evaluate(async () => (await management.check()).browser), browser);
    assert.ok(token);
    const music = await context.newPage();
    await music.route('**/*', route => route.request().url() === 'https://music.youtube.com/' ?
      route.fulfill({ status: 200, contentType: 'text/html', body: fixture({ followPlayback: true }) }) : route.abort());
    await music.goto('https://music.youtube.com/');
    await music.waitForFunction(() => ready && cued);
    await music.evaluate(() => { initialized = true; });
    const origin = worker.url().split('/background.js')[0];
    async function deck(name, payload) {
      const event = { event: payload ? 'sendToPlugin' : 'keyDown', context: name,
        action: 'io.github.minjungw00.musicdeckbridge.' + name, payload: payload || {} };
      const response = await bridge.post('/__test/event', { token, event }, { origin });
      assert.equal(response.status, 200);
    }
    return { origin, deck, music, worker };
  }
  try {
    const a = await pair('chrome');
    await a.deck('toggle', { type: 'generate-pin', browser: 'edge' });
    const b = await pair('edge');
    assert.equal(a.origin, b.origin);
    await a.deck('toggle');
    await a.music.waitForFunction(() => playing, undefined, { timeout: 6000 });
    await a.deck('toggle', { type: 'select-browser', browser: 'edge' });
    await a.deck('mute');
    await b.music.waitForFunction(() => muted, undefined, { timeout: 6000 });
    await b.deck('toggle', { type: 'select-browser', browser: 'chrome' });
    await b.deck('next');
    await a.music.waitForFunction(() => index === 3, undefined, { timeout: 6000 });
    assert.deepEqual(await b.music.evaluate(() => [index, playing, muted]), [2, false, true]);
    assert.equal(await a.music.evaluate(() => muted), false);
    assert.ok(await b.worker.evaluate(async () => (await management.unpair()).ok));
    assert.equal(await a.worker.evaluate(async () => (await management.check()).browser), 'chrome');
  } finally {
    await Promise.all(profiles.map(context => context.close()));
  }
});
