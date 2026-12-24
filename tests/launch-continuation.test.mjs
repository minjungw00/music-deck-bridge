import test from 'node:test';
import assert from 'node:assert/strict';
import { createBridgeFixture } from './helpers/bridge.mjs';
const prefix = 'io.github.minjungw00.musicdeckbridge.';
const pageId = '12345678-1234-4123-8123-123456789abc';

test('a long-held poll still grants a fresh contact window when the command is delivered', async t => {
  const { post } = await createBridgeFixture(t);
  const { body: { token } } = await post('/pair', { pin: '654321' });
  const poll = post('/browser-listen', { token, concurrent: true, clientIds: [] }, { timeout: 6500 });
  await new Promise(resolve => setTimeout(resolve, 3200));
  await post('/__test/event', { token, event: {
    event: 'keyDown', action: prefix + 'open', context: 'open', payload: {},
  } });
  const [open] = (await poll).body.commands;
  await post('/__test/event', { token, event: {
    event: 'keyDown', action: prefix + 'open', context: 'open', payload: {},
  } });
  await post('/browser-result', { token, id: open.id, ok: true });
  await post('/__test/event', { token, event: {
    event: 'keyDown', action: prefix + 'toggle', context: 'toggle', payload: {},
  } });
  const [next] = (await post('/browser-listen', { token, concurrent: true, clientIds: [] })).body.commands;
  assert.equal(next.type, 'toggle', 'both Open presses should have shared the original result');
  await post('/browser-result', { token, id: next.id, ok: true });
});

test('the first sync and poll can arrive in either order when a worker reuses the Music tab ID', async t => {
  const { post } = await createBridgeFixture(t);
  const { body: { token } } = await post('/pair', { pin: '654321' });
  const sync = workerId => post('/sync', { token, clientId: 1, browserCommands: true,
    state: { title: 'Song', pageId, workerId } });
  const listen = async workerId => (await post('/browser-listen', {
    token, workerId, concurrent: true, clientIds: [1],
  })).body.commands[0];
  const press = () => post('/__test/event', { token, event: {
    event: 'keyDown', action: prefix + 'toggle', context: 'toggle', payload: {},
  } });
  const ack = command => post('/browser-result', { token, id: command.id, ok: true });
  const [initial, returning, replacement] = ['a', 'b', 'c'].map(id => id.repeat(36));
  await sync(initial);
  await press();
  await ack(await listen(initial));
  const first = listen(returning);
  await new Promise(resolve => setTimeout(resolve, 50));
  await press();
  const resumed = await first;
  assert.equal(resumed.resumeFromPageId, pageId);
  assert.equal(resumed.pageId, undefined);
  await ack(resumed);
  await sync(returning);
  await press();
  const live = await listen(returning);
  assert.equal(live.pageId, pageId);
  await ack(live);
  await sync(replacement);
  await press();
  const fresh = await listen(replacement);
  assert.equal(fresh.pageId, pageId);
  assert.equal(fresh.restoredTab, undefined);
  await ack(fresh);
});

test('a legacy concurrent listener returning after silence can receive a new Open', async t => {
  const { post } = await createBridgeFixture(t);
  const { body: { token } } = await post('/pair', { pin: '654321' });
  const press = () => post('/__test/event', { token, event: {
    event: 'keyDown', action: prefix + 'open', context: 'open', payload: {},
  } });
  const listen = () => post('/browser-listen', { token, concurrent: true, clientIds: [] });
  await press();
  const [old] = (await listen()).body.commands;
  await new Promise(resolve => setTimeout(resolve, 3200));
  await post('/status', { token });
  const poll = listen();
  await new Promise(resolve => setTimeout(resolve, 50));
  await press();
  const [fresh] = (await poll).body.commands;
  assert.notEqual(fresh.id, old.id);
  assert.equal(fresh.type, 'open');
  assert.equal(fresh.nativeLaunched, false);
  await post('/browser-result', { token, id: fresh.id, ok: true });
});

for (const [lastContact, clientIds] of [['silent', []], ['silent', [2]], ['ACK', [1]], ['sync', [2]], ['status', []]]) {
  test(`startup after a polling gap (last contact: ${lastContact}, restored tabs: ${clientIds.length})`, async t => {
    const { post } = await createBridgeFixture(t);
    const { body: { token } } = await post('/pair', { pin: '654321' });
    const press = name => post('/__test/event', { token, event: {
      event: 'keyDown', action: prefix + name, context: name, payload: {},
    } });
    const listen = clientIds => post('/browser-listen', { token, concurrent: true, clientIds });
    const sync = () => post('/sync', { token, clientId: 1, browserCommands: true,
      state: { title: 'Song', pageId, playing: true, volume: 27 } });
    await sync();
    await press('volumeup');
    const [old] = (await listen([1])).body.commands;
    assert.equal(old.type, 'volume_delta');
    assert.equal(old.pageId, pageId);
    if (lastContact === 'silent') {
      await new Promise(resolve => setTimeout(resolve, 3200));
      await press('toggle');
      await new Promise(resolve => setTimeout(resolve, 2200));
    } else {
      await press('toggle');
      await new Promise(resolve => setTimeout(resolve, 100));
      if (lastContact === 'ACK') await post('/browser-result', { token, id: old.id, ok: true });
      if (lastContact === 'sync') await sync();
      if (lastContact === 'status') await post('/status', { token });
      await new Promise(resolve => setTimeout(resolve, 3300));
    }
    const { body: { commands } } = await listen(clientIds);
    assert.equal(commands.length, 1);
    const [fresh] = commands;
    assert.notEqual(fresh.id, old.id);
    assert.equal(fresh.type, 'toggle');
    assert.equal(fresh.nativeLaunched, true);
    assert.equal(fresh.startup, true);
    assert.equal(fresh.pageId, undefined);
    if (clientIds.length) {
      assert.equal(fresh.preferredTabId, clientIds[0]);
      assert.equal(fresh.restoredTab, true);
    }
    await post('/browser-result', { token, id: fresh.id, ok: true });
  });
}

test('cold-start requests retain all button and dial inputs through startup and cancel on re-pairing', async t => {
  const bridge = await createBridgeFixture(t, { prefix: 'music-deck-launch-' });
  const post = bridge.post;
  let token = (await post('/pair', { pin: '654321' })).body.token;
  async function event(name, event = 'keyDown', payload = {}) {
    const result = await post('/__test/event', { token, event: {
      event, action: prefix + name, context: name, payload,
    } });
    assert.equal(result.status, 200);
  }
  await post('/sync', { token, clientId: 7, browserCommands: true,
    state: { title: 'Song', trackId: 'aaaaaaaaaaa', trackConfirmed: true } });
  await post('/player-closed', { token, clientId: 7 });
  const types = ['prev', 'next', 'mute', 'like', 'dislike', 'toggle', 'open'];
  for (const name of types) await event(name);
  await event('open'); // Launch-only duplicates coalesce; functional inputs remain ordered.
  // Test mode skips native process creation but preserves its real timers and queue.
  await new Promise(resolve => setTimeout(resolve, 2200));
  const seen = new Set();
  for (const [index, type] of types.entries()) {
    const result = await post('/browser-listen', { token, strictTargets: true });
    assert.equal(result.status, 200);
    const commands = result.body.commands;
    assert.equal(commands.length, 1);
    const command = commands[0];
    assert.equal(command.type, type);
    if (['like', 'dislike'].includes(type)) assert.equal(command.trackKey, 'aaaaaaaaaaa');
    assert.equal(command.nativeLaunched, index === 0);
    assert.equal(command.preferredTabId, null);
    assert.ok(command.expiresAt > Date.now());
    assert.ok(!seen.has(command.id)); seen.add(command.id);
    await post('/browser-result', { token, id: command.id, ok: true });
    await post('/browser-result', { token, id: command.id, ok: true }); // No replay on duplicate ACK.
  }
  await event('volume', 'willAppear', { settings: { volumeStep: 3 } });
  await event('volume', 'dialRotate', { ticks: 2 });
  await event('trackdial', 'dialRotate', { ticks: -3 });
  await event('volume', 'dialDown');
  await event('trackdial', 'touchTap');
  for (const [type, amount] of [['volume_delta', 6], ['prev', 0], ['prev', 0], ['prev', 0], ['mute', 0], ['toggle', 0]]) {
    const { body: { commands } } = await post('/browser-listen', { token, strictTargets: true });
    assert.equal(commands[0].type, type);
    assert.equal(commands[0].amount, amount);
    await post('/browser-result', { token, id: commands[0].id, ok: true });
  }
  await event('next');
  await event('nowplaying', 'sendToPlugin', { type: 'generate-pin' });
  token = (await post('/pair', { pin: '654321' })).body.token;
  const pending = post('/browser-listen', { token });
  await new Promise(resolve => setTimeout(resolve, 50));
  await post('/unpair', { token });
  assert.equal((await pending).status, 401, 'no queued old-session input may reach the replacement pairing');
});
