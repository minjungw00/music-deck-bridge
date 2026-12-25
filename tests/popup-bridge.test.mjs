import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeFixture } from './helpers/bridge.mjs';

const state = { title: 'Popup song', artist: 'Artist', trackId: 'aaaaaaaaaaa', playing: true, rating: 'INDIFFERENT', volume: 55, muted: false };

test('popup endpoints authenticate and bind controls/artwork to the selected player and track', async t => {
  const bridge = await createBridgeFixture(t);
  assert.equal((await bridge.post('/control', { command: 'toggle' }, { origin: 'https://music.youtube.com' })).status, 403);
  assert.equal((await bridge.post('/artwork', { token: 'invalid' })).status, 401);
  const { body: { token } } = await bridge.post('/pair', { pin: '654321' });
  await bridge.post('/sync', { token, clientId: 10, state });
  await bridge.post('/sync', { token, clientId: 11, state: { ...state, standalone: true } });
  const { body: status } = await bridge.post('/status', { token });
  assert.equal(status.popupControls, true);
  assert.equal(status.popupQueueControls, true);
  assert.deepEqual(status.player, { id: '11', key: 'aaaaaaaaaaa', title: 'Popup song', artist: 'Artist', playing: true,
    rating: 'INDIFFERENT', volume: 55, muted: false, repeatMode: null, shuffleEnabled: null, coverKey: '' });
  const command = { token, command: 'like', playerId: '11', trackKey: 'aaaaaaaaaaa' };
  assert.equal((await bridge.post('/control', { ...command, command: 'arbitrary' })).status, 400);
  assert.equal((await bridge.post('/control', { ...command, command: 'open' })).status, 400);
  for (const amount of [undefined, 0, 101, -101, 0.5, '5']) {
    assert.equal((await bridge.post('/control', { ...command, command: 'volume_delta', amount })).status, 400);
  }
  for (const amount of [undefined, -1, 101, 0.5, '5']) {
    assert.equal((await bridge.post('/control', { ...command, command: 'volume_set', amount })).status, 400);
  }
  assert.equal((await bridge.post('/control', { ...command, playerId: '10' })).body.reason, 'player-changed');
  assert.equal((await bridge.post('/artwork', { ...command, coverKey: 'https://untrusted.test/image' })).body.image, '');
  await bridge.post('/sync', { token, clientId: 11, state: { ...state, standalone: true, trackId: 'bbbbbbbbbbb' } });
  assert.equal((await bridge.post('/control', command)).body.reason, 'player-changed');
  assert.equal((await bridge.post('/artwork', command)).body.reason, 'player-changed');
  assert.equal((await bridge.post('/control', { ...command, trackKey: 'bbbbbbbbbbb' }, { origin: 'chrome-extension://' + 'b'.repeat(32) })).status, 401);
  await bridge.post('/sync', { token, clientId: 11, state: { ...state, standalone: true, rating: null } });
  assert.equal((await bridge.post('/control', command)).body.reason, 'player-not-ready');
});

test('popup commands use the existing browser channel and wait for the execution acknowledgement', async t => {
  const bridge = await createBridgeFixture(t);
  const { body: { token } } = await bridge.post('/pair', { pin: '654321' });
  await bridge.post('/sync', { token, clientId: 12, state: { ...state, repeatMode: 'NONE', shuffleEnabled: false } });
  for (const command of ['toggle', 'prev', 'next', 'like', 'dislike', 'mute', 'volume_delta', 'volume_set', 'repeat', 'shuffle']) {
    const listening = bridge.post('/browser-listen', { token, clientIds: [12], concurrent: true, repeat: true, shuffle: true });
    let finished = false;
    const control = bridge.post('/control', { token, command, playerId: '12', trackKey: 'aaaaaaaaaaa', ...(command === 'volume_delta' ? { amount: -5 } : command === 'volume_set' ? { amount: 0 } : {}) })
      .then(result => { finished = true; return result; });
    const { body: { commands } } = await listening;
    assert.equal(commands.length, 1);
    assert.equal(commands[0].type, command);
    assert.equal(commands[0].preferredTabId, 12);
    assert.equal(commands[0].playerKey, 'aaaaaaaaaaa');
    if (command === 'volume_delta') assert.equal(commands[0].amount, -5);
    if (command === 'volume_set') assert.equal(commands[0].amount, 0);
    if (['like', 'dislike'].includes(command)) assert.equal(commands[0].trackKey, 'aaaaaaaaaaa');
    assert.equal(finished, false, 'dispatch alone does not establish successful execution');
    await bridge.post('/browser-result', { token, id: commands[0].id, ok: command !== 'dislike' });
    const result = await control;
    assert.equal(result.body.ok, command !== 'dislike');
    if (command === 'dislike') assert.equal(result.body.reason, 'command-failed');
  }
});

test('each concurrent popup request receives its own sanitized failure reason', async t => {
  const bridge = await createBridgeFixture(t);
  const { body: { token } } = await bridge.post('/pair', { pin: '654321' });
  await bridge.post('/sync', { token, clientId: 12, state });
  const send = command => bridge.post('/control', { token, command, playerId: '12', trackKey: state.trackId });
  const listen = async () => (await bridge.post('/browser-listen', { token, concurrent: true, clientIds: [12] })).body.commands[0];
  const first = send('toggle'), play = await listen();
  const second = send('mute'), mute = await listen();
  await bridge.post('/browser-result', { token, id: mute.id, ok: false, reason: 'arbitrary detail' });
  await bridge.post('/browser-result', { token, id: play.id, ok: false, reason: 'autoplay-blocked' });
  assert.equal((await first).body.reason, 'autoplay-blocked');
  assert.equal((await second).body.reason, 'command-failed');
});

test('artwork endpoint returns only the currently selected cached image and cover revision', async t => {
  const { createHttpBridge } = await import('../streamdeck/src/adapters/http-bridge.cjs');
  let selected = ['12', { ...state, cover: 'https://i.ytimg.com/vi/a/cover.jpg', lastMediaSyncAt: Date.now() }];
  const cached = 'data:image/png;base64,AQID';
  const server = await createHttpBridge({
    browsers: { authenticate: () => ({
      session: { contact() {}, checkProtocol: () => true },
      players: { selected: () => selected }, commands: {},
      covers: { image: source => source === selected[1].cover ? cached : '', status: () => 'ready' },
    }) },
    getPorts: () => ({ port: server.address().port }), version: '1.2.0-dev',
  }).bind(0);
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  async function request(body) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/artwork`, { method: 'POST',
      headers: { Origin: 'chrome-extension://' + 'a'.repeat(32), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    return response.json();
  }
  const body = { playerId: '12', trackKey: 'aaaaaaaaaaa', coverKey: selected[1].cover };
  assert.equal((await request(body)).image, cached);
  assert.equal((await request({ ...body, coverKey: 'old-cover' })).image, '');
  selected = ['13', { ...selected[1] }];
  assert.equal((await request(body)).reason, 'player-changed');
});

test('site access refresh wakes only the poll and preserves the pairing and player', async t => {
  const bridge = await createBridgeFixture(t);
  const { body: { token } } = await bridge.post('/pair', { pin: '654321' });
  await bridge.post('/sync', { token, clientId: 12, state });
  const denied = bridge.post('/browser-listen', { token, concurrent: true, siteAccess: false });
  let status;
  for (let attempt = 0; attempt < 20; attempt++) {
    status = (await bridge.post('/status', { token })).body;
    if (status.siteAccessRequired) break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(status.siteAccessRequired, true);
  assert.equal(status.player.id, '12');
  const input = { token, command: 'toggle', playerId: '12', trackKey: state.trackId };
  assert.equal((await bridge.post('/control', input)).body.reason, 'site-access-required');
  await bridge.post('/status', { token, refreshAccess: true });
  assert.deepEqual((await denied).body.commands, []);
  const next = bridge.post('/browser-listen', { token, concurrent: true, clientIds: [12] });
  const control = bridge.post('/control', input);
  const [command] = (await next).body.commands;
  assert.equal(command.preferredTabId, 12);
  await bridge.post('/browser-result', { token, id: command.id, ok: true });
  assert.equal((await control).body.ok, true);
  assert.equal((await bridge.post('/status', { token })).body.siteAccessRequired, undefined);
});
