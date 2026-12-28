import { loadExtension } from './helpers/extension.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

function harness({ access = Promise.resolve(), response = 200, offline = false, errorCode } = {}) {
  let listener;
  const saved = { bridgeToken: 'dummy-pairing-token', bridgePort: 17864 };
  const events = [];
  const chrome = {
    storage: { local: {
      setAccessLevel(options) { events.push(['restrict', options.accessLevel]); return access; },
      async get(key) { events.push(['get', key]); return { [key]: saved[key] }; },
      async set(values) { Object.assign(saved, values); },
      async remove(key) { events.push(['remove', key]); delete saved[key]; },
    } },
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
      onInstalled: { addListener() {} }, onStartup: { addListener() {} },
    },
    alarms: { onAlarm: { addListener() {} } },
  };
  const fetch = async (url, options) => {
    events.push(['post', url, JSON.parse(options.body)]);
    if (offline) throw Error('Offline');
    return { ok: response === 200, status: response, async json() { return response === 200 ? { ok: true } : { error: 'Failed', errorCode }; } };
  };
  loadExtension({ chrome, fetch, AbortSignal, setTimeout, clearTimeout });
  return { chrome, saved, events, permissions: chrome.permissions,
    send: (message, sender = {}) => new Promise(resolve => listener(message, sender, resolve)) };
}

test('diagnostics read both current host grants independently without disclosing credentials or probing the server', async () => {
  const h = harness();
  for (const music of [true, false, null]) {
    for (const bridge of [true, false, null]) {
      h.permissions.contains = async ({ origins }) => {
        const value = ({ 'https://music.youtube.com/*': music, 'http://127.0.0.1/*': bridge })[origins.join()];
        if (value === null) throw Error('private browser error');
        return value;
      };
      const { report } = await h.send({ type: 'diagnostics' });
      assert.deepEqual({ ...report.hostPermissions }, { music, bridge });
      assert.doesNotMatch(JSON.stringify(report), /private browser error|dummy-pairing-token/);
    }
  }
  assert.deepEqual(h.events, [['restrict', 'TRUSTED_CONTEXTS']]);
});

test('missing loopback grant does not override working CORS, HTTP errors or Music access', async () => {
  for (const response of [200, 401, 500]) {
    const h = harness({ response });
    h.permissions.contains = async ({ origins }) => origins[0] !== 'http://127.0.0.1/*';
    const check = await h.send({ type: 'check' });
    assert.equal(check.ok, response === 200);
    assert.equal(check.reason, undefined);
    if (response === 401) assert.match(check.error, /Pair again/);
    const control = await h.send({ type: 'control', command: 'toggle' });
    assert.equal(control.ok, response === 200);
    assert.equal(control.reason, undefined);
    assert.equal(h.events.filter(e => e[0] === 'post' && e[1].endsWith('/control')).length, 1);
  }
});

test('loopback guidance requires a failed request and a missing grant, and preserves credentials', async () => {
  const h = harness({ offline: true });
  h.permissions.contains = async ({ origins }) => origins[0] !== 'http://127.0.0.1/*';
  for (const input of [{ type: 'check' }, { type: 'control', command: 'toggle' },
    { type: 'unpair' }, { type: 'pair', pin: '123456' }]) {
    assert.equal((await h.send(input)).reason, 'bridge-access-unconfirmed');
  }
  assert.equal(h.saved.bridgeToken, 'dummy-pairing-token');
  h.permissions.contains = async () => true;
  assert.equal((await h.send({ type: 'check' })).error, 'Offline');
  h.permissions.contains = async () => { throw Error('Unavailable'); };
  assert.equal((await h.send({ type: 'check' })).error, 'Offline');
  delete h.saved.bridgeToken;
  h.permissions.contains = async () => false;
  assert.equal((await h.send({ type: 'check' })).reason, 'bridge-access-unconfirmed');
  assert.equal((await h.send({ type: 'control', command: 'toggle' })).reason, 'site-access-required');
});

test('storage is restricted on each worker start before any token read or request', async () => {
  let allow;
  const access = new Promise(resolve => { allow = resolve; });
  const h = harness({ access });
  const request = h.send({ type: 'check' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.events, [['restrict', 'TRUSTED_CONTEXTS']]);
  allow();
  assert.equal((await request).ok, true);
  assert.equal(h.events[1][1], 'bridgeToken');
});

test('storage restriction failure prevents authenticated requests', async () => {
  const h = harness({ access: Promise.reject(Error('Access restriction failed')) });
  assert.equal((await h.send({ type: 'check' })).ok, false);
  assert.equal((await h.send({ type: 'get-port' })).ok, false, 'storage failure responds instead of leaving a rejected message promise');
  assert.deepEqual(h.events, [['restrict', 'TRUSTED_CONTEXTS']]);
});

for (const response of [200, 401]) {
  test(`unpair deletes the local token after server revocation or an already invalid token (${response})`, async () => {
    const h = harness({ response });
    assert.equal((await h.send({ type: 'unpair' })).ok, true);
    const post = h.events.find(e => e[0] === 'post');
    assert.equal(post[1], 'http://127.0.0.1:17864/unpair');
    assert.equal(post[2].token, 'dummy-pairing-token');
    assert.equal(h.events.at(-1)[0], 'remove');
    assert.equal(h.saved.bridgeToken, undefined);
  });
}
for (const config of [{ offline: true }, { response: 500 }]) {
  test(`unpair retains credentials for retry when revocation fails (${JSON.stringify(config)})`, async () => {
    const h = harness(config);
    assert.equal((await h.send({ type: 'unpair' })).ok, false);
    assert.equal(h.saved.bridgeToken, 'dummy-pairing-token');
    assert.ok(!h.events.some(e => e[0] === 'remove'));
  });
}

test('content scripts cannot invoke popup operations or read credentials through messages', async () => {
  const h = harness();
  for (const type of ['pair', 'unpair', 'check', 'get-port', 'set-port', 'control', 'artwork',
    'diagnostics', 'player-status', 'local-control', 'saved-control', 'open-player']) {
    for (const frameId of [0, undefined]) {
      const response = await h.send({ type, command: 'toggle', playerId: '1', trackKey: 'aaaaaaaaaaa' },
        { tab: { id: 1 }, frameId, url: 'https://music.youtube.com/' });
      assert.equal(response.ok, false, type);
      assert.equal(response.error, 'Forbidden message', type);
    }
  }
  assert.deepEqual(h.events, [['restrict', 'TRUSTED_CONTEXTS']]);
});

test('copy probes only the displayed Music tab and filters untrusted page data', async () => {
  const h = harness();
  const calls = [];
  h.chrome.tabs = { query: async () => [{ id: 3 }, { id: 7 }] };
  h.chrome.scripting = { async executeScript({ target, world, args }) {
    calls.push([target.tabId, world, args[0].type]);
    return [{ result: { bar: { found: 1, eligible: -1, display: 'private', html: 'private' },
      api: { source: 'movie-player', playVideo: true, pauseVideo: 'private' },
      controls: { prev: 'hidden', toggle: 'private', title: 'private' }, playerId: 7, url: 'private' } }];
  } };
  const copy = async playerId => (await h.send({ type: 'diagnostics', playerId })).report;
  for (const id of [undefined, 'saved', '99', '7.0']) assert.equal((await copy(id)).currentPlayer, null);
  const report = await copy('7');
  assert.equal(report.currentPlayer.bar.found, 1);
  assert.equal(report.currentPlayer.bar.eligible, null);
  assert.equal(report.currentPlayer.api.playVideo, true);
  assert.equal(report.currentPlayer.controls.prev, 'hidden');
  assert.doesNotMatch(JSON.stringify(report), /private|playerId|dummy-pairing-token/);
  h.permissions.contains = async () => false;
  assert.equal((await copy('7')).currentPlayer, null);
  assert.deepEqual(calls, [[7, 'MAIN', 'inspect']]);
  h.permissions.contains = async () => true;
  h.chrome.scripting.executeScript = async () => { throw Error('tab closed'); };
  assert.equal((await copy('7')).currentPlayer, null);
});

test('playlist evidence is bounded, dev-only and excludes names, links and IDs even from hostile page results', async () => {
  const h = harness();
  h.chrome.tabs = { query: async () => [{ id: 7 }] };
  for (const dev of [true, false]) {
    h.chrome.runtime.getManifest = () => ({ version: '1.0.0', version_name: dev ? '1.0.0-dev' : undefined });
    let observed;
    h.chrome.scripting = { async executeScript({ args }) {
      observed = args[0].inspectPlaylist;
      return [{ result: { bar: {}, api: {}, controls: {}, playlist: {
        menuButton: 'private', menus: -1, dialogs: 1, options: 2, selectionSignals: 1.5,
        saveTarget: 'private', modelIds: 2, repeatedIds: -2, linkedOptions: 0, conflictingIds: 'private',
        pageLinked: 'private', trackRows: 2, identifiedTracks: 1.5, repeatedTrackIds: -1, currentTrackMatches: 'private',
        coverage: 'private', declaredTracks: 5001, modelTracks: 268, hasContinuation: 'private', modelTrackMatches: -1,
        scanStopped: 'private', pageHidden: 'private', scanMs: -1,
        membershipSignals: ['private'], distinctIds: 1001, saveItems: 'private', queueItems: 0, playlistId: 'private', name: 'private', url: 'private',
      } } }];
    } };
    const { report } = await h.send({ type: 'diagnostics', playerId: '7' });
    assert.equal(observed, dev);
    assert.doesNotMatch(JSON.stringify(report), /private|playlistId/);
    if (dev) assert.deepEqual({ ...report.currentPlayer.playlist }, {
      menuButton: null, menus: null, dialogs: 1, options: 2, selectionSignals: null,
      distinctIds: null, saveItems: null, queueItems: 0, saveTarget: null, modelIds: 2, listedOptions: null,
      repeatedIds: null, linkedOptions: 0, conflictingIds: null, membershipSignals: null,
      pageLinked: null, trackRows: 2, identifiedTracks: null, repeatedTrackIds: null, currentTrackMatches: null,
      coverage: null, declaredTracks: null, modelTracks: 268, hasContinuation: null, modelTrackMatches: null,
      scanStopped: null, pageHidden: null, scanMs: null,
    });
    else assert.equal('playlist' in report.currentPlayer, false);
  }
});

test('a temporary outage keeps setup hidden while a revoked or absent token permits pairing', async () => {
  for (const [config, paired] of [[{ offline: true }, true], [{ response: 500 }, true], [{ response: 401 }, false]]) {
    const h = harness(config);
    h.chrome.i18n = { getMessage: key => key };
    const status = await h.send({ type: 'check' });
    assert.equal(status.paired, paired);
    if (config.offline) assert.equal(status.error, 'bridgeUnavailable');
    assert.equal(!!status.revoked, config.response === 401);
    delete h.saved.bridgeToken;
    assert.equal((await h.send({ type: 'check' })).paired, false);
  }
});

test('automatic PIN conflicts reach the popup with guidance and preserve credentials', async () => {
  for (const [response, errorCode] of [[409, 'browser-conflict'], [400, 'pin-browser-mismatch']]) {
    const h = harness({ response, errorCode });
    h.chrome.i18n = { getMessage: key => key };
    const result = await h.send({ type: 'pair', browser: 'chrome', pin: '123456', autoBrowser: true });
    assert.equal(result.error, 'pairBrowserHint');
    assert.equal(h.events.find(e => e[0] === 'post')[2].autoBrowser, true);
    assert.equal(h.saved.bridgeToken, 'dummy-pairing-token');
  }
});

test('diagnostics include the last negotiated protocol without making another bridge request', async () => {
  const h = harness();
  const result = await h.send({ type: 'check' });
  assert.equal(result.compatibility.negotiatedProtocolVersion, 1);
  const posts = () => h.events.filter(e => e[0] === 'post').length;
  const before = posts();
  const { report } = await h.send({ type: 'diagnostics' });
  assert.equal(report.protocolVersion, 1);
  assert.equal(posts(), before);
});
