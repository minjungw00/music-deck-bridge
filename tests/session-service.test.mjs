import { createBrowserSessions } from '../streamdeck/src/application/browser-sessions.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionCoordinator } from '../streamdeck/src/application/session-coordinator.cjs';
import { createCommandService } from '../streamdeck/src/application/command-service.cjs';

const origin = 'chrome-extension://' + 'a'.repeat(32);

function pairedChrome({ commands, savePairings, resetPlayer = () => {}, now = () => 10000 }) {
  const original = { token: 'old-token', origin, browser: 'chrome' };
  return createBrowserSessions({
    testPin: '654321', now, onTargetChange() {},
    storage: { readPairings: () => ({ pairings: new Map([['chrome', original]]), selected: 'chrome' }), savePairings },
    createRuntime(storage) {
      const session = createSessionCoordinator({ storage, commands, now, version: '1.1.2-dev',
        onChange() {}, players: { reset: resetPlayer }, covers: { resetSelection() {} } });
      return { session, commands, lastTrack: { flush() {} } };
    },
  });
}

test('failed credential persistence keeps the existing pair and pending session intact', () => {
  let saved, failWrite = true, failDelete = false, resets = 0;
  const browsers = pairedChrome({
    savePairings({ pairings }) {
      if (failWrite) throw Error('disk write failed');
      if (failDelete) throw Error('disk delete failed');
      saved = pairings.get('chrome') ?? null;
    },
    commands: { reset() { resets++; }, cancelDeck() {}, clearProtocolError() {}, polling: false, lastError: '' } });
  const { session } = browsers.current;
  browsers.generatePin();
  assert.throws(() => browsers.pair({ pin: '654321' }, origin), /disk write failed/);
  assert.equal(session.authorized({ token: 'old-token' }, origin), true);
  assert.equal(resets, 0, 'failed pairing must not revoke commands or player state');
  failWrite = false;
  const paired = browsers.pair({ pin: '654321' }, origin);
  assert.equal(paired.status, 200);
  assert.equal(session.authorized({ token: 'old-token' }, origin), false);
  assert.equal(session.authorized({ token: paired.data.token }, origin), true);
  assert.equal(resets, 1);
  browsers.generatePin('edge');
  failDelete = true;
  assert.throws(() => browsers.unpair(browsers.current), /disk delete failed/);
  assert.equal(session.authorized({ token: paired.data.token }, origin), true);
  assert.equal(browsers.pendingPin.pinBrowser, 'edge');
  assert.equal(resets, 1, 'failed revocation retains the current session for retry');
  failDelete = false;
  browsers.unpair(browsers.current);
  assert.equal(session.paired, false);
  assert.equal(saved, null);
  assert.equal(browsers.pendingPin.pin, '');
  assert.equal(resets, 2);
});

for (const blocked of [false, true]) {
  test(`failed pairing preserves ${blocked ? 'blocked' : 'compatible'} protocol state until credentials are saved`, async () => {
    let session, failWrite = true, resets = 0, timerId = 0;
    const timers = new Map();
    const commands = createCommandService({ getSession: () => session.access, selectedEntry: () => null,
      launch: async () => {}, log() {}, now: () => 10000,
      setTimeout(run) { const id = ++timerId; timers.set(id, run); return id; },
      clearTimeout: id => timers.delete(id) });
    const browsers = pairedChrome({ commands, resetPlayer() { resets++; },
      savePairings() { if (failWrite) throw Error('disk write failed'); } });
    session = browsers.current.session;
    session.checkProtocol({ protocolVersion: blocked ? 2 : 1, minProtocolVersion: blocked ? 2 : 1,
      extensionVersion: '9.9.9' });
    browsers.generatePin();
    const pending = blocked ? null : commands.request('next');
    const before = { compatibility: session.compatibility, access: session.access,
      error: commands.lastError, ...browsers.pendingPin, resets, timers: timers.size };
    assert.throws(() => browsers.pair({ pin: '654321', protocolVersion: 1, minProtocolVersion: 1,
      extensionVersion: '1.1.2-dev' }, origin), /disk write failed/);
    assert.deepEqual({ compatibility: session.compatibility, access: session.access,
      error: commands.lastError, ...browsers.pendingPin, resets, timers: timers.size }, before);
    assert.equal(session.authorized({ token: 'old-token' }, origin), true);
    if (pending) {
      let delivered;
      commands.listenBrowser({ reply(data) { delivered = data.commands[0]; }, onClose() {} });
      assert.equal(delivered.type, 'next', 'the original pending input remains deliverable');
      commands.acknowledge(delivered.id, true);
      assert.equal(await pending, true);
    }
    failWrite = false;
    const paired = browsers.pair({ pin: '654321', protocolVersion: 1, minProtocolVersion: 1,
      extensionVersion: '1.1.2-dev' }, origin);
    assert.equal(paired.status, 200);
    assert.equal(session.access.generation, before.access.generation + 1);
    assert.equal(session.access.blocked, false);
    assert.equal(session.compatibility.extensionVersion, '1.1.2-dev');
    assert.equal(commands.lastError, '');
    assert.equal(session.authorized({ token: 'old-token' }, origin), false);
    assert.equal(resets, before.resets + 1);
    assert.equal(timers.size, 0);
  });
}

test('contact follows poll, grace and offline states independently of stored credentials', () => {
  let clock = 10000;
  const commands = { polling: false, browserPolling: false, missingCredentials() {} };
  const session = createSessionCoordinator({ storage: { readAuth: () => ({ token: 'saved', origin }) },
    commands, now: () => clock });
  assert.equal(session.access.connection, 'offline');
  session.contact();
  const first = session.access.contactEpoch;
  assert.equal(session.access.connection, 'grace');
  commands.polling = true;
  clock += 5000;
  assert.equal(session.access.connection, 'listening');
  session.contact();
  commands.polling = false;
  clock += 2999;
  assert.equal(session.access.connection, 'grace');
  assert.equal(session.access.contactEpoch, first);
  clock++;
  assert.equal(session.access.connection, 'offline');
  session.contact();
  assert.equal(session.access.contactEpoch, first + 1);
  session.missingCredentials(origin);
  assert.equal(session.access.connection, 'credentials-missing');
  assert.equal(session.access.paired, true);
});

test('PIN expiry and the failed-attempt budget are shared across browser choices', () => {
  let time = 10000;
  const browsers = pairedChrome({ commands: { reset() {}, cancelDeck() {} }, now: () => time, savePairings() {} });
  browsers.generatePin('edge');
  assert.deepEqual(browsers.pendingPin, { pin: '654321', pinBrowser: 'edge', expiresAt: time + 600000 });
  time += 600001;
  assert.deepEqual(browsers.pendingPin, { pin: '', pinBrowser: undefined, expiresAt: 0 });
  assert.equal(browsers.pair({ pin: '654321' }, origin).status, 403);
  for (const browser of ['edge', 'brave', 'opera', 'chrome']) {
    browsers.generatePin(browser);
    assert.equal(browsers.pair({ pin: '000000' }, origin).status, 403);
  }
  browsers.generatePin();
  assert.equal(browsers.pair({ pin: '654321' }, origin).status, 429);
  time += 60000;
  assert.equal(browsers.pair({ pin: '654321' }, origin).status, 200);
  assert.equal(browsers.pendingPin.pin, '');
});
