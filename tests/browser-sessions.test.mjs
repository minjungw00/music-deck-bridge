import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createBridgeFixture, extensionOrigin, freePort, singlePairingStore } from './helpers/bridge.mjs';
import { createBrowserSessions } from '../streamdeck/src/application/browser-sessions.cjs';
import { createLastTrack } from '../streamdeck/src/application/last-track.cjs';

const firefox = 'moz-extension://01234567-89ab-4def-9123-123456789abc';
const pin = '654321';
function client(bridge, browser, token) {
  const origin = browser === 'firefox' ? firefox : extensionOrigin;
  const post = (route, fields = {}) => bridge.post(route, { token, ...fields }, { origin });
  const event = (event, payload, name = 'next') => post('/__test/event',
    { event: { event, payload, context: name, action: 'io.github.minjungw00.musicdeckbridge.' + name } });
  return {
    post, event,
    async pair() {
      const response = await post('/pair', { pin, browser });
      assert.equal(response.status, 200);
      token = response.body.token;
      return token;
    },
    generate: () => event('sendToPlugin', { type: 'generate-pin' }),
    select: browser => event('sendToPlugin', { type: 'select-browser', browser }),
    sync: title => post('/sync', { clientId: 1, state: { title, playing: true } }),
    listen: () => post('/browser-listen', { clientIds: [1] }),
  };
}

test('automatic pairing preserves an occupied browser until a browser-specific PIN authorizes replacement', async t => {
  const bridge = await createBridgeFixture(t);
  const chrome = client(bridge, 'chrome');
  await chrome.pair();
  await chrome.sync('Original');
  await chrome.generate();
  const auto = { pin, browser: 'chrome', autoBrowser: true };
  const conflict = await bridge.post('/pair', auto);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.errorCode, 'browser-conflict');
  assert.equal((await chrome.post('/status')).body.track, 'Original');
  const specify = browser => chrome.event('sendToPlugin', { type: 'generate-pin', browser });
  await specify('vivaldi');
  assert.equal((await bridge.post('/pair', { ...auto, browser: 'firefox' }, { origin: firefox })).status, 400);
  const corrected = await bridge.post('/pair', auto);
  assert.equal(corrected.status, 200);
  const vivaldi = client(bridge, 'vivaldi', corrected.body.token);
  assert.equal((await vivaldi.post('/status')).body.browser, 'vivaldi');
  assert.equal((await chrome.post('/status')).body.track, 'Original');
  await chrome.generate();
  assert.equal((await bridge.post('/pair', auto)).status, 409);
  await specify('chrome');
  assert.equal((await bridge.post('/pair', auto)).status, 200);
  assert.equal((await chrome.post('/status')).status, 401);
  assert.equal((await vivaldi.post('/status')).status, 200);
});

test('same-origin browsers keep concurrent channels, switch Deck input, and isolate popup and delayed replies', async t => {
  const bridge = await createBridgeFixture(t);
  const chrome = client(bridge, 'chrome'), edge = client(bridge, 'edge');
  await chrome.pair();
  await chrome.sync('Chrome song');
  const first = chrome.listen();
  await chrome.generate();
  await edge.pair();
  assert.equal((await bridge.post('/pair', { pin, browser: 'opera' })).status, 403, 'PIN consumed globally');
  await edge.sync('Edge song');
  const second = edge.listen();
  assert.equal((await chrome.post('/status')).body.track, 'Chrome song');
  const { player } = (await edge.post('/status')).body;
  assert.equal(player.title, 'Edge song');
  await chrome.event('keyDown', {}, 'next');
  const original = (await first).body.commands[0];
  assert.equal(original.type, 'next', 'adding Edge keeps the current selection');
  await chrome.event('keyDown', {}, 'prev'); // queued behind the in-flight request
  await chrome.select('edge');
  await chrome.post('/browser-result', { id: original.id, ok: false, reason: 'player-error' });
  await chrome.event('dialRotate', { ticks: 1 }, 'volume');
  const dial = (await second).body.commands[0];
  assert.equal(dial.type, 'volume_delta');
  await edge.post('/browser-result', { id: dial.id, ok: true });
  const again = chrome.listen();
  const local = (await chrome.post('/status')).body.player;
  const popup = chrome.post('/control', { command: 'toggle', playerId: local.id, trackKey: local.key });
  const next = (await again).body.commands[0];
  assert.equal(next.source, 'popup', 'old queued Deck commands cannot reappear on the next poll');
  assert.equal(next.type, 'toggle');
  await chrome.post('/browser-result', { id: next.id, ok: true });
  assert.equal((await popup).body.ok, true);
  await chrome.post('/status', { token: '' });
  await bridge.stop();
  await bridge.start();
  assert.equal((await chrome.post('/status')).body.browser, 'chrome');
  assert.equal((await edge.post('/status')).body.browser, 'edge');
  await chrome.select('firefox'); // not paired
  const restored = edge.listen();
  await chrome.event('keyDown', {}, 'open');
  assert.equal((await restored).body.commands[0].type, 'open', 'the saved choice survives restart');
});

test('an ambiguous empty token cannot disable a sibling, and a port change wakes both channels', async t => {
  const bridge = await createBridgeFixture(t);
  const chrome = client(bridge, 'chrome'), edge = client(bridge, 'edge');
  await chrome.pair();
  await chrome.generate();
  assert.equal((await bridge.post('/status', { token: '' })).status, 401);
  await edge.pair();
  assert.equal((await bridge.post('/status', { token: '' })).status, 401);
  await edge.event('keyDown', {}, 'next');
  const first = (await chrome.listen()).body.commands[0];
  assert.equal(first.type, 'next');
  await chrome.post('/browser-result', { id: first.id, ok: true });
  // Wait for both listeners to reconcile their tab lists before moving the port.
  await chrome.sync('Chrome');
  await edge.sync('Edge');
  const polls = [chrome, edge].map(peer => peer.post('/browser-listen', { clientIds: [] }));
  for (const peer of [chrome, edge]) {
    const deadline = Date.now() + 1500;
    while ((await peer.post('/status')).body.active) {
      assert.ok(Date.now() < deadline, 'listener must reconcile the closed tab');
    }
  }
  const port = await freePort();
  assert.equal((await chrome.post('/configure-port', { port })).status, 200);
  for (const result of await Promise.all(polls)) {
    assert.equal(result.status, 200);
    assert.equal(result.body.serverPort, port);
    assert.deepEqual(result.body.commands, []);
  }
});

for (const browser of ['chrome', 'edge', 'firefox']) {
  test(`single ${browser} pairing converts on the next write and keeps its track after restart`, async t => {
    const bridge = await createBridgeFixture(t);
    await bridge.stop();
    const store = singlePairingStore(bridge.directory);
    const file = join(bridge.directory, 'MusicDeckBridge', 'auth.json');
    const token = 'c'.repeat(64);
    // The public 1.3.0 file had no browser field.
    store.saveAuth({ token, origin: browser === 'firefox' ? firefox : extensionOrigin,
      ...(browser !== 'chrome' && { browser }) });
    const before = readFileSync(file);
    await bridge.start();
    const original = client(bridge, browser, token);
    assert.equal((await original.post('/status')).body.browser, browser);
    await original.sync('Original song');
    assert.deepEqual(readFileSync(file), before);
    const added = client(bridge, browser === 'chrome' ? 'firefox' : 'chrome');
    await added.pair();
    await added.sync('Other song');
    const saved = JSON.parse(readFileSync(file));
    assert.equal(saved.selected, browser);
    assert.equal(saved.baseBrowser, browser);
    assert.equal(saved.pairings.length, 2);
    assert.equal('token' in saved, false);
    await bridge.stop();
    await bridge.start();
    assert.equal((await original.post('/status')).status, 200);
    assert.equal((await added.post('/status')).status, 200);
    assert.equal(store.readLastTrack().track.title, 'Original song');
  });
}

test('legacy Firefox authentication and track survive adding, re-pairing and removing Chrome', async t => {
  const bridge = await createBridgeFixture(t);
  await bridge.stop();
  const storage = singlePairingStore(bridge.directory);
  const token = 'b'.repeat(64);
  storage.saveAuth({ token, origin: firefox, browser: 'firefox' });
  createLastTrack({ storage, onChange() {} }).observe({ title: 'Saved Firefox', artist: 'A', playing: true });
  await bridge.start();
  const ff = client(bridge, 'firefox', token);
  const chrome = client(bridge, 'chrome');
  assert.equal((await ff.post('/status')).status, 200);
  const old = await chrome.pair();
  await chrome.sync('Chrome only');
  assert.equal(storage.readLastTrack().track.title, 'Saved Firefox');
  assert.equal(storage.readLastTrack('chrome').track.title, 'Chrome only');
  assert.equal((await bridge.post('/status', { token })).status, 401);
  const listening = ff.listen();
  await ff.generate();
  await chrome.pair();
  assert.equal((await bridge.post('/status', { token: old })).status, 401);
  assert.equal(storage.readLastTrack('chrome'), null);
  assert.equal(storage.readLastTrack().track.title, 'Saved Firefox');
  await chrome.event('keyDown', {}, 'toggle');
  assert.equal((await listening).body.commands[0].type, 'toggle');
  await chrome.sync('Second Chrome');
  await chrome.select('chrome');
  await bridge.stop();
  await bridge.start();
  assert.equal(storage.readLastTrack().track.title, 'Saved Firefox');
  assert.equal(storage.readLastTrack('chrome').track.title, 'Second Chrome');
  await chrome.post('/unpair');
  assert.equal(storage.readAuth().browser, 'firefox');
  assert.equal(storage.readLastTrack('chrome'), null);
  assert.equal((await ff.post('/status')).status, 200);
  await ff.post('/unpair');
  assert.equal(existsSync(join(bridge.directory, 'MusicDeckBridge', 'auth.json')), false);
  assert.deepEqual(readdirSync(join(bridge.directory, 'MusicDeckBridge')).filter(f => f.startsWith('last-track')), []);
});

test('a failed selection write keeps the active target and pending commands untouched', () => {
  let cancelled = 0;
  const browsers = createBrowserSessions({
    storage: {
      readPairings: () => ({ pairings: new Map([['chrome', {}], ['edge', {}]]), selected: 'chrome' }),
      savePairings() { throw Error('disk full'); },
    },
    createRuntime: () => ({ commands: { cancelDeck() { cancelled++; } } }),
    onTargetChange() { assert.fail('must not switch on failure'); },
  });
  const previous = browsers.current;
  assert.throws(() => browsers.select('edge'), /disk full/);
  assert.equal(browsers.current, previous);
  assert.equal(cancelled, 0);
});
