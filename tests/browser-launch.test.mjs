import { loadExtension } from './helpers/extension.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

function harness({ tabs = [], response = true, injectionFailures = 0, pageId, versionName } = {}) {
  const calls = [], warnings = [];
  let listener, replaced, removed, updated;
  const storage = { bridgeToken: '' };
  let now = Date.now();
  const chrome = {
    storage: { local: { setAccessLevel: async () => {},
      get: async key => ({ [key]: storage[key] }), set: async values => Object.assign(storage, values) } },
    runtime: { onMessage: { addListener(fn) { listener = fn; } }, onInstalled: { addListener() {} }, onStartup: { addListener() {} } },
    alarms: { onAlarm: { addListener() {} } },
    tabs: {
      onRemoved: { addListener(fn) { removed = fn; } },
      onUpdated: { addListener(fn) { updated = fn; } },
      onReplaced: { addListener(fn) { replaced = fn; } },
      async query(filter) { calls.push(['query', filter]); return tabs; },
      async create(options) {
        calls.push(['create', options]);
        const tab = { id: 100, windowId: 30, status: 'loading' };
        tabs.push(tab); return tab;
      },
      async update(id, options) { calls.push(['update', id, options]); },
      async sendMessage(id, msg, options) {
        calls.push(['message', id, msg, options]);
        return typeof response === 'function' ? response(msg) : { ok: response };
      },
    },
    windows: { async update(id, options) { calls.push(['focus', id, options]); } },
    scripting: { async executeScript(options) {
      calls.push(['script', options]);
      if (injectionFailures-- > 0) throw Error('Document not ready');
      if (pageId) return [{ result: pageId }];
    } },
  };
  const context = vm.createContext({ chrome, crypto: globalThis.crypto, AbortSignal, Date: { now: () => now },
    console: { warn: (...args) => warnings.push(args) },
    setTimeout(fn, ms) { now += ms; queueMicrotask(fn); } });
  if (versionName) chrome.runtime.getManifest = () => ({ version_name: versionName });
  loadExtension(context);
  vm.runInContext('this.api = { performBrowserCommand, startBrowserListener, failure: () => browserChannel.lastFailure };', context);
  return { api: context.api, calls, storage, context, warnings,
    replace: (added, removed) => replaced?.(added, removed),
    remove: id => removed?.(id), update: (id, change) => updated?.(id, change),
    send: (message, sender) => new Promise(resolve => listener(message, sender, resolve)) };
}

test('a stale player must publish and remain selected before a single input can run', async () => {
  for (const result of ['missing', 'changed', 'same']) {
    let refreshed = false;
    const h = harness({ tabs: [{ id: 7 }], pageId: 'doc', response(message) {
      if (message.type === 'bridge-refresh') refreshed = true;
      return { ok: result !== 'missing' };
    } });
    const ok = await h.api.performBrowserCommand({ type: 'shuffle', id: 'refresh', refreshPlayer: true,
      playerKey: 'song', preferredTabId: 7, pageId: 'doc' }, async confirm => !confirm || (refreshed && result !== 'changed'));
    assert.equal(ok, result === 'same');
    assert.deepEqual(h.calls.filter(c => c[0] === 'message').map(c => c[2].type),
      ok ? ['bridge-refresh', 'bridge-command'] : ['bridge-refresh']);
  }
});

test('slow startup retries check in with the bridge before its contact grace expires', async () => {
  const h = harness({ tabs: [{ id: 1, status: 'loading' }], injectionFailures: 24 });
  const contacts = [];
  const time = () => vm.runInContext('Date.now()', h.context);
  const ok = await h.api.performBrowserCommand({ type: 'toggle', startup: true }, async confirm => {
    if (confirm) contacts.push(time());
    return true;
  });
  assert.equal(ok, true);
  assert.ok(contacts.length >= 3);
  assert.ok(contacts.slice(1).every((at, i) => at - contacts[i] < 3000));
  assert.equal(h.calls.filter(call => call[0] === 'message').length, 1);
});

test('every control opens a missing player and then performs its original input', async () => {
  for (const type of ['open', 'toggle', 'prev', 'next', 'mute', 'volume_delta', 'like', 'dislike']) {
    const h = harness({ injectionFailures: 1 });
    assert.equal(await h.api.performBrowserCommand({ id: type, type, amount: 8, ...(['like', 'dislike'].includes(type) && { trackKey: 'song' }) }), true);
    const creates = h.calls.filter(c => c[0] === 'create');
    assert.equal(creates.length, 1);
    assert.equal(creates[0][1].url, 'https://music.youtube.com/');
    const messages = h.calls.filter(c => c[0] === 'message');
    assert.equal(messages.length, type === 'open' ? 0 : 1);
    if (messages.length) {
      assert.equal(messages[0][2].command.type, type === 'toggle' ? 'play' : type);
      assert.equal(messages[0][2].command.amount, 8);
      assert.equal(messages[0][2].id, type);
    }
  }
});

test('failed playback diagnostics whitelist fields and survive a later successful command', async () => {
  let ok = false;
  const h = harness({ tabs: [{ id: 1 }], response: () => ok ? { ok: true } : ({ ok: false, reason: 'player-error',
    diagnostic: { source: 'site-event', phase: 'confirm', errorPhase: 'play-button', code: 5, state: 2,
      apiReady: true, mediaReady: 0, hasTrack: true, playable: false,
      inputState: 5, inputMediaReady: 0, inputHasTrack: false, inputApiReady: 'DO_NOT_RETAIN',
      inputAction: 'play-api', inputApi: 'movie-player', inputUserActive: false, inputUserEverActive: 'DO_NOT_RETAIN',
      startupAttempts: 2,
      exception: 'DO_NOT_RETAIN_EXCEPTION', title: 'DO_NOT_RETAIN_TITLE', url: 'DO_NOT_RETAIN_URL' } }) });
  assert.equal(await h.api.performBrowserCommand({ type: 'toggle' }), false);
  const failure = h.api.failure();
  assert.equal(failure.code, 5);
  assert.equal(failure.source, 'site-event');
  assert.equal(failure.exception, null);
  assert.equal(failure.inputState, 5);
  assert.equal(failure.inputMediaReady, 0);
  assert.equal(failure.inputHasTrack, false);
  assert.equal(failure.inputApiReady, null);
  assert.equal(failure.inputAction, 'play-api');
  assert.equal(failure.inputApi, 'movie-player');
  assert.equal(failure.inputUserActive, false);
  assert.equal(failure.inputUserEverActive, null);
  assert.equal(failure.startupAttempts, 2);
  assert.equal(JSON.stringify(failure).includes('DO_NOT_RETAIN'), false);
  assert.equal(h.warnings.length, 1);
  ok = true;
  assert.equal(await h.api.performBrowserCommand({ type: 'toggle' }), true);
  assert.equal(h.api.failure(), failure, 'keep the latest failure available for diagnosis');
});

test('open reuses and focuses the selected PWA instead of creating duplicate tabs', async () => {
  const h = harness({ tabs: [{ id: 1, windowId: 10, active: true }, { id: 2, windowId: 20 }] });
  assert.equal(await h.api.performBrowserCommand({ type: 'open', preferredTabId: 2 }), true);
  assert.equal(h.calls.find(c => c[0] === 'update')[1], 2);
  assert.equal(h.calls.find(c => c[0] === 'focus')[1], 20);
  assert.ok(!h.calls.some(c => ['message', 'create'].includes(c[0])));
});

test('existing players receive the selected control only in their top frame without focus changes', async () => {
  const h = harness({ tabs: [{ id: 1, windowId: 10 }, { id: 2, windowId: 20 }] });
  assert.equal(await h.api.performBrowserCommand({ type: 'toggle', preferredTabId: 2 }), true);
  const msg = h.calls.find(c => c[0] === 'message');
  assert.equal(msg[1], 2);
  assert.equal(msg[2].type, 'bridge-command');
  assert.equal(msg[2].command.type, 'toggle');
  assert.equal(msg[3].frameId, 0);
  assert.ok(!h.calls.some(c => ['focus', 'update', 'create'].includes(c[0])));
  assert.equal(await h.api.performBrowserCommand({ type: 'arbitrary', url: 'https://example.com' }), false);
});

test('a Deck input wakes the exact discarded replacement despite a stale poll', async () => {
  for (const type of ['toggle', 'next', 'prev', 'mute', 'volume_delta']) {
    const h = harness({ tabs: [{ id: 8, active: true }, { id: 9, discarded: true }], pageId: 'awake' });
    h.replace(9, 7);
    const input = { source: 'deck', preferredTabId: 7, pageId: 'asleep', type, amount: 4 };
    assert.equal(await h.api.performBrowserCommand(input), true, type);
    assert.deepEqual(h.calls.filter(c => c[0] === 'update').map(c => c[1]), [9]);
    const messages = h.calls.filter(c => c[0] === 'message');
    assert.equal(messages.length, 1);
    assert.equal(messages[0][1], 9);
    assert.equal(messages[0][2].pageId, 'awake');
  }
});

test('tab replacement cannot redirect unrelated, track-bound or already active inputs', async () => {
  for (const [added, discarded, fields] of [
    [22, true, {}], [9, false, {}], [9, true, { source: 'popup', playerKey: 'song' }],
    [9, true, { type: 'like', trackKey: 'song' }], [9, true, { type: 'shuffle' }],
  ]) {
    const h = harness({ tabs: [{ id: 9, discarded }], pageId: 'new' });
    h.replace(added, 7);
    const diagnostic = {};
    const input = { source: 'deck', preferredTabId: 7, pageId: 'old', type: 'toggle', ...fields };
    assert.equal(await h.api.performBrowserCommand(input, undefined, diagnostic), false);
    assert.equal(diagnostic.reason, 'player-changed');
    assert.ok(!h.calls.some(([method]) => ['create', 'update', 'message'].includes(method)));
  }
});

test('discarded, frozen and loading players receive the requested input after resuming', async () => {
  for (const state of [{ discarded: true }, { frozen: true }, { status: 'loading' }]) {
    let attempts = 0;
    const h = harness({ tabs: [{ id: 1, windowId: 10, ...state }],
      response: () => ++attempts === 1 ? { ok: false, retry: true } : { ok: true } });
    assert.equal(await h.api.performBrowserCommand({ type: 'next', id: 'resume' }), true);
    assert.ok(h.calls.some(c => c[0] === 'update'));
    assert.equal(attempts, 2);
    assert.ok(!h.calls.some(c => c[0] === 'create'));
  }
});

test('commands wait for readiness with a deadline and never retry an ambiguous delivery', async () => {
  const waiting = harness({ response: () => ({ ok: false, retry: true }) });
  assert.equal(await waiting.api.performBrowserCommand({ type: 'like', trackKey: 'song' }), false);
  assert.ok(waiting.calls.filter(c => c[0] === 'message').length > 1);
  const failed = harness({ response: () => { throw Error('Reply lost'); } });
  assert.equal(await failed.api.performBrowserCommand({ type: 'next' }), false);
  assert.equal(failed.calls.filter(c => c[0] === 'message').length, 1);
});

test('navigation replacing an injected receiver retries the undelivered input exactly once', async () => {
  let attempts = 0;
  const h = harness({ response: () => {
    if (++attempts === 1) throw Error('Could not establish connection. Receiving end does not exist.');
    return { ok: true };
  } });
  assert.equal(await h.api.performBrowserCommand({ type: 'next', id: 'navigation' }), true);
  assert.equal(attempts, 2);
  assert.equal(h.calls.filter(c => c[0] === 'script').length, 2);
  assert.equal(h.calls.filter(c => c[0] === 'create').length, 1);
});

test('a receiver lost after dispatch receipt never replays navigation in a replacement document', async () => {
  const h = harness({ response: message => {
    if (message.type === 'bridge-command') return { ok: true, pending: 1 };
    throw Error('Could not establish connection. Receiving end does not exist.');
  } });
  const diagnostic = {};
  assert.equal(await h.api.performBrowserCommand({ type: 'next', id: 'already-accepted' }, undefined, diagnostic), false);
  assert.equal(diagnostic.reason, 'delivery-uncertain');
  assert.equal(h.api.failure().phase, 'result');
  assert.equal(h.api.failure().source, 'result-transport');
  assert.equal(h.calls.filter(call => call[0] === 'message' && call[2].type === 'bridge-command').length, 1);
});

test('a rejected result script is distinguishable from a playback confirmation timeout', async () => {
  const h = harness({ injectionFailures: 1 });
  const reply = await h.send({ type: 'player-playback-result', pending: 1 },
    { tab: { id: 2 }, frameId: 0, url: 'https://music.youtube.com/' });
  assert.equal(reply.reason, 'playback-unconfirmed');
  assert.equal(reply.diagnostic.phase, 'result');
  assert.equal(reply.diagnostic.source, 'script-execution');
});

test('missing credentials are reported to the bridge without starting a browser command channel', async () => {
  const h = harness();
  await new Promise(resolve => setImmediate(resolve));
  const requests = [];
  h.context.fetch = async (url, options) => {
    requests.push([url, JSON.parse(options.body)]);
    return { ok: false, status: 401, json: async () => ({ error: 'Not paired' }) };
  };
  await h.api.startBrowserListener();
  assert.equal(requests.length, 1);
  assert.ok(requests[0][0].endsWith('/status'));
  assert.equal(requests[0][1].token, '');
  assert.equal(h.calls.length, 0);
});

test('polls identify the running worker across retries without persisting its identity', async () => {
  async function run() {
    const h = harness();
    await new Promise(resolve => setImmediate(resolve));
    h.storage.bridgeToken = 'paired-token';
    const polls = [];
    h.context.fetch = async (url, options) => {
      polls.push(JSON.parse(options.body).workerId);
      return { ok: true, json: async () => ({}) };
    };
    await h.api.startBrowserListener();
    await h.api.startBrowserListener();
    assert.match(polls[0], /^[a-f0-9-]{36}$/);
    assert.equal(polls[0], polls[1]);
    return polls[0];
  }
  assert.notEqual(await run(), await run());
});

test('modern browser routing avoids per-tab HTTP polls, with fallback for older plugins', async () => {
  for (const legacy of [false, true]) {
    const h = harness();
    await new Promise(resolve => setImmediate(resolve));
    h.storage.bridgeToken = 'paired-token';
    const requests = [];
    h.context.fetch = async url => {
      requests.push(url);
      if (url.endsWith('/browser-listen')) return legacy ?
        { ok: false, status: 404, json: async () => ({ error: 'Legacy plugin' }) } :
        { ok: true, json: async () => ({}) };
      return { ok: true, json: async () => ({ commands: [], idle: true }) };
    };
    await h.api.startBrowserListener();
    requests.length = 0;
    const result = await h.send({ type: 'listen' }, { tab: { id: 7 }, url: 'https://music.youtube.com/' });
    assert.equal(result.paired, true);
    assert.equal(result.browserCommands === true, !legacy);
    assert.equal(requests.some(url => url.endsWith('/listen')), legacy);
  }
});

test('a transient browser-channel failure reconnects without waiting for a maintenance alarm', async () => {
  const h = harness();
  await new Promise(resolve => setImmediate(resolve));
  h.storage.bridgeToken = 'paired-token';
  let attempts = 0;
  h.context.fetch = async url => {
    if (url.endsWith('/status')) return { ok: false, status: 401, json: async () => ({ error: 'Stopped' }) };
    if (++attempts === 1) throw Error('Bridge restarting');
    h.storage.bridgeToken = '';
    return { ok: true, json: async () => ({ commands: [] }) };
  };
  await h.api.startBrowserListener();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(attempts, 2);
});

test('new and existing players both enforce the captured song', async () => {
  for (const existing of [false, true]) {
    const h = harness({ tabs: existing ? [{ id: 1, windowId: 10 }] : [] });
    assert.equal(await h.api.performBrowserCommand({ type: 'like', trackKey: 'previous-track' }), true);
    const input = h.calls.find(c => c[0] === 'message')[2].command;
    assert.equal(input.trackKey, 'previous-track');
    assert.ok(!input.allowCurrentTrack);
  }
});

test('pairing is rechecked after loading and before performing the pending input', async () => {
  let checks = 0;
  const h = harness();
  assert.equal(await h.api.performBrowserCommand({ type: 'next' }, async () => ++checks < 3), false);
  assert.ok(!h.calls.some(c => c[0] === 'message'));
});

test('native startup reuses its music tab and still performs the requested input', async () => {
  const h = harness({ tabs: [{ id: 7, windowId: 8 }] });
  assert.equal(await h.api.performBrowserCommand({ type: 'toggle', nativeLaunched: true }), true);
  assert.ok(!h.calls.some(c => c[0] === 'create'));
  assert.equal(h.calls.find(c => c[0] === 'message')[2].command.type, 'play');
});

test('early startup uses Play on a restored document and keeps Toggle on the original document', async () => {
  for (const pageId of ['new-document', 'original']) {
    const h = harness({ tabs: [{ id: 7 }], pageId });
    for (const resumeFromPageId of ['original', undefined]) {
      const ok = await h.api.performBrowserCommand({ type: 'toggle', preferredTabId: 7,
        nativeLaunched: false, startup: true, restoredTab: true, resumeFromPageId });
      assert.equal(ok, true);
    }
    const sent = h.calls.filter(c => c[0] === 'message').map(c => c[2].command.type);
    assert.deepEqual(sent, [pageId === 'original' ? 'toggle' : 'play', 'toggle']);
  }
});

test('a restored tab must still exist at injection and supplies the new document identity', async () => {
  for (const tabs of [[], [{ id: 8 }], [{ id: 7 }, { id: 8, active: true }]]) {
    const h = harness({ tabs, pageId: 'new-document' });
    const ok = await h.api.performBrowserCommand({ type: 'toggle', preferredTabId: 7,
      nativeLaunched: true, startup: true, restoredTab: true });
    assert.equal(ok, tabs.some(tab => tab.id === 7));
    assert.ok(!h.calls.some(c => c[0] === 'create'));
    const messages = h.calls.filter(c => c[0] === 'message');
    if (ok) {
      assert.equal(messages[0][1], 7);
      assert.equal(messages[0][2].pageId, 'new-document');
      assert.equal(messages[0][2].command.type, 'play');
    } else assert.equal(messages.length, 0);
  }
});

test('paired worker listens without music tabs and acknowledges each command once', async () => {
  const h = harness();
  await new Promise(resolve => setImmediate(resolve));
  const requests = [];
  h.storage.bridgeToken = 'paired-token';
  h.context.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push([url, body]);
    if (url.endsWith('/status')) return { ok: true, json: async () => ({ paired: true }) };
    if (url.endsWith('/browser-result')) {
      h.storage.bridgeToken = '';
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: true, json: async () => ({ commands: [{ id: 'request', type: 'next' }] }) };
  };
  await h.api.startBrowserListener();
  assert.ok(requests[0][0].endsWith('/browser-listen'));
  assert.equal(requests[0][1].siteAccess, true);
  assert.deepEqual(requests[0][1].clientIds, []);
  const acknowledgment = requests.find(([url]) => url.endsWith('/browser-result'));
  assert.equal(acknowledgment[1].id, 'request');
  assert.equal(acknowledgment[1].ok, true);
  assert.ok(requests.some(([url]) => url.endsWith('/status')));
  assert.equal(h.calls.filter(c => c[0] === 'message').length, 1);
});

test('revoking pairing after a response prevents the received browser command from executing', async () => {
  const h = harness();
  await new Promise(resolve => setImmediate(resolve));
  h.storage.bridgeToken = 'old-token';
  h.context.fetch = async () => {
    h.storage.bridgeToken = '';
    return { ok: true, json: async () => ({ commands: [{ id: 'request', type: 'open' }] }) };
  };
  await h.api.startBrowserListener();
  assert.equal(h.calls.some(c => ['create', 'message', 'update'].includes(c[0])), false);
});

test('worker receives Pause and its final ACK while Previous verification is still pending', async () => {
  let finishPrevious;
  const previous = new Promise(resolve => { finishPrevious = resolve; });
  const h = harness({ tabs: [{ id: 1, windowId: 10 }], response: msg =>
    msg.type === 'bridge-command' ? { ok: true, pending: 1 } : msg.id === 'previous' ? previous : { ok: true } });
  await new Promise(resolve => setImmediate(resolve));
  h.storage.bridgeToken = 'paired-token';
  let poll = 0;
  const acknowledgments = [];
  h.context.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.endsWith('/status')) return { ok: true, json: async () => ({ paired: true }) };
    if (url.endsWith('/browser-result')) {
      acknowledgments.push(body); return { ok: true, json: async () => ({ ok: true }) };
    }
    assert.equal(body.concurrent, true);
    const commands = [{ id: 'previous', type: 'prev' }, { id: 'pause', type: 'toggle' }];
    const command = commands[poll++];
    return { ok: true, json: async () => command ? { commands: [command] } : {} };
  };
  const listening = h.api.startBrowserListener();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(acknowledgments.map(item => item.id), ['pause']);
    assert.deepEqual(h.calls.filter(item => item[0] === 'message' && item[2].type === 'bridge-command')
      .map(item => item[2].id), ['previous', 'pause']);
  } finally { finishPrevious({ ok: false, reason: 'command-superseded' }); await listening; }
  assert.deepEqual(acknowledgments.map(item => item.id), ['pause', 'previous']);
});

test('server-side revocation during startup prevents input even when local credentials remain', async () => {
  const h = harness({ tabs: [{ id: 1, windowId: 10 }] });
  await new Promise(resolve => setImmediate(resolve));
  h.storage.bridgeToken = 'revoked-token';
  h.context.fetch = async url => {
    if (url.endsWith('/status') || url.endsWith('/browser-result')) {
      return { ok: false, status: 401, json: async () => ({ error: 'Revoked' }) };
    }
    return { ok: true, json: async () => ({ commands: [{ id: 'old-request', type: 'next' }] }) };
  };
  await h.api.startBrowserListener();
  assert.ok(!h.calls.some(call => call[0] === 'message'));
  assert.equal(h.storage.bridgeToken, 'revoked-token');
});

test('popup commands cannot fall back to another tab when their displayed player disappears', async () => {
  for (const tabs of [[], [{ id: 2, active: true, windowId: 10 }]]) {
    const h = harness({ tabs });
    const diagnostic = {};
    assert.equal(await h.api.performBrowserCommand({ type: 'next', preferredTabId: 1, playerKey: 'original-track' }, undefined, diagnostic), false);
    assert.equal(diagnostic.reason, 'player-changed');
    assert.ok(!h.calls.some(call => ['message', 'create', 'update', 'focus'].includes(call[0])));
  }
});

test('track-bound commands forward their identity to the receiving document', async () => {
  const h = harness({ tabs: [{ id: 1, status: 'loading' }] });
  const expected = 'aaaaaaaaaaa';
  assert.equal(await h.api.performBrowserCommand({ type: 'shuffle', preferredTabId: 1, playerKey: expected }), true);
  const message = h.calls.find(call => call[0] === 'message')[2];
  assert.equal(message.command.playerKey, expected);
});

test('popup commands recheck the selected track before dispatch after receipt', async () => {
  const h = harness({ tabs: [{ id: 1, windowId: 10 }] });
  await new Promise(resolve => setImmediate(resolve));
  h.storage.bridgeToken = 'paired-token';
  let polls = 0;
  const acknowledgments = [];
  h.context.fetch = async (url, options) => {
    if (url.endsWith('/status')) return { ok: true, json: async () => ({ player: { id: '1', key: 'new-track' } }) };
    if (url.endsWith('/browser-result')) {
      acknowledgments.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: true, json: async () => polls++ === 0 ? { commands: [
      { id: 'popup', type: 'like', preferredTabId: 1, playerKey: 'old-track', trackKey: 'old-track' },
    ] } : {} };
  };
  await h.api.startBrowserListener();
  assert.equal(acknowledgments.length, 1);
  assert.equal(acknowledgments[0].ok, false);
  assert.equal(acknowledgments[0].reason, 'player-changed');
  assert.ok(!h.calls.some(call => call[0] === 'message'));
});

test('a rejected playlist toggle reports only identity comparisons for the same tab', async () => {
  const video = 'aaaaaaaaaaa', key = '["PRIVATE","Artist"]';
  const cases = [
    [{ key: video, trackEpoch: 'epoch-a' }, { key: 'changed', playerTrackId: 'lost', trackEpoch: 'same', videoId: 'same' }],
    [{ key, playerTrackId: 'bbbbbbbbbbb', trackEpoch: 'epoch-b' },
      { key: 'same', playerTrackId: 'changed', trackEpoch: 'changed', videoId: 'changed' }],
    [{ key, playerTrackId: video, trackEpoch: 'epoch-b' },
      { key: 'same', playerTrackId: 'same', trackEpoch: 'changed', videoId: 'same' }],
    [{ key }, { key: 'same', playerTrackId: 'lost', trackEpoch: 'lost', videoId: 'lost' }],
    [{ key }, null],
  ];
  for (const [player, expected] of cases) {
    const h = harness({ tabs: [{ id: 1, status: 'complete' }], pageId: { pageId: 'doc', originTime: 1 },
      versionName: expected ? '1.0.0-dev' : '1.0.0' });
    await new Promise(resolve => setImmediate(resolve));
    h.storage.bridgeToken = 'paired-token';
    const commands = [{ id: 'press', type: 'playlist', source: 'deck', preferredTabId: 1, pageId: 'doc',
      playerKey: key, playerTrackId: video, trackEpoch: 'epoch-a',
      playlist: { mode: 'toggle', id: 'PL_first', expected: 'absent' } }];
    const replies = [];
    h.context.fetch = async (url, options) => {
      if (url.endsWith('/status')) return { ok: true, json: async () => ({ player: { id: '1', ...player } }) };
      if (url.endsWith('/browser-result')) replies.push(JSON.parse(options.body));
      return { ok: true, json: async () => commands.length ? { commands: commands.splice(0) } : {} };
    };
    await h.api.startBrowserListener();
    assert.deepEqual(replies.map(reply => reply.reason), ['player-changed']);
    assert.ok(!h.calls.some(([op, input]) => op === 'script' && input.world === 'MAIN'));
    const failure = h.api.failure();
    if (!expected) {
      assert.equal(failure, null);
      continue;
    }
    assert.equal(failure?.playlistStage, 'track');
    assert.deepEqual({ ...failure.playlistTrack }, expected);
    assert.doesNotMatch(JSON.stringify(failure), /PRIVATE|Artist|aaaaaaaaaaa|bbbbbbbbbbb|epoch-|PL_first|paired-token/);
  }
});

test('popup Open creates one fixed music tab without pairing and coalesces concurrent requests', async () => {
  const h = harness();
  const results = await Promise.all([h.send({ type: 'open-player', url: 'https://untrusted.test/' }, {}),
    h.send({ type: 'open-player' }, {})]);
  assert.ok(results.every(result => result.ok));
  const creates = h.calls.filter(call => call[0] === 'create');
  assert.equal(creates.length, 1);
  assert.equal(creates[0][1].url, 'https://music.youtube.com/');
  assert.equal(creates[0][1].active, true);
  assert.ok(h.calls.some(call => call[0] === 'focus' && call[1] === 30));
  assert.ok(!h.calls.some(call => ['message', 'script'].includes(call[0])), 'Open does not dispatch playback');
  assert.equal(h.storage.bridgeToken, '');
});

test('popup Open reuses an existing loading music tab and focuses its window', async () => {
  const h = harness({ tabs: [{ id: 4, windowId: 20, active: false, status: 'loading' }] });
  assert.equal((await h.send({ type: 'open-player' }, {})).ok, true);
  assert.ok(!h.calls.some(call => ['create', 'message'].includes(call[0])));
  assert.ok(h.calls.some(call => call[0] === 'update' && call[1] === 4));
  assert.ok(h.calls.some(call => call[0] === 'focus' && call[1] === 20));
});

test('a failed popup Open releases the pending operation for an explicit retry', async () => {
  const h = harness(), create = h.context.chrome.tabs.create;
  h.context.chrome.tabs.create = async () => { throw Error('Browser unavailable'); };
  assert.equal((await h.send({ type: 'open-player' }, {})).ok, false);
  h.context.chrome.tabs.create = create;
  assert.equal((await h.send({ type: 'open-player' }, {})).ok, true);
  assert.equal(h.calls.filter(call => call[0] === 'create').length, 1);
});

test('an accepted navigation never returns to tab dispatch on an old receiver retry', async () => {
  const h = harness({ tabs: [{ id: 5 }], response: m => m.type === 'bridge-command' ?
    { ok: true, pending: 8 } : { ok: false, retry: true } });
  assert.equal(await h.api.performBrowserCommand({ id: 'once', type: 'prev' }), false);
  assert.equal(h.calls.filter(c => c[0] === 'message' && c[2].type === 'bridge-command').length, 1);
  assert.equal(h.api.failure().reason, 'player-not-ready');
});

test('readiness expiry retains one bounded diagnostic with no raw DOM fields', async () => {
  const h = harness({ tabs: [{ id: 7 }], response: () => ({ ok: false, retry: true,
    diagnostic: { button: 'missing', queueReady: false, title: 'PRIVATE' } }) });
  assert.equal(await h.api.performBrowserCommand({ id: 'rating', type: 'like', trackKey: 'song' }), false);
  const failure = h.api.failure();
  assert.equal(failure.reason, 'player-not-ready');
  assert.equal(failure.command, 'like');
  assert.equal(failure.button, 'missing');
  assert.equal(failure.queueReady, false);
  assert.ok(failure.readinessRetries > 0);
  assert.equal(JSON.stringify(failure).includes('PRIVATE'), false);
  assert.equal(h.warnings.length, 1);
});

test('popup diagnostics separate local and bridge failures and discard untrusted page data', async () => {
  const h = harness({ tabs: [{ id: 7 }], response: () => ({ ok: false, reason: 'shuffle-unavailable',
    diagnostic: { button: 'hidden', buttonCount: 100000, queue: 'error', title: 'PRIVATE', url: 'PRIVATE' } }) });
  assert.equal(await h.api.performBrowserCommand({ id: 'PRIVATE', type: 'shuffle' }), false);
  const { report } = await h.send({ type: 'diagnostics' }, {});
  assert.equal(report.bridge.command, 'shuffle');
  assert.equal(report.bridge.button, 'hidden');
  assert.equal(report.bridge.buttonCount, 100);
  assert.equal(report.bridge.queue, 'error');
  assert.equal(report.standalone, null);
  assert.equal(JSON.stringify(report).includes('PRIVATE'), false);
  assert.equal((await h.send({ type: 'diagnostics' }, { tab: { id: 7 } })).ok, false);
});

test('retries preserve the first mute or rating observation even when it is false or unreadable', async () => {
  for (const [type, initialState] of [['mute', false], ['like', null], ['dislike', 'LIKE']]) {
    const received = [];
    const h = harness({ tabs: [{ id: 7 }], pageId: 'doc', response({ command }) {
      received.push(command.initialState);
      if (received.length === 1) return { retry: true, initialState };
      if (received.length === 2) return { retry: true, initialState: type === 'mute' ? true : 'DISLIKE' };
      return { ok: true };
    } });
    const input = { type, preferredTabId: 7, pageId: 'doc', trackKey: 'aaaaaaaaaaa' };
    assert.equal(await h.api.performBrowserCommand(input), true);
    assert.deepEqual(received, [undefined, initialState, initialState]);
  }
});

test('a retry or queued command cannot move to another document in the same tab', async () => {
  for (const queued of [false, true]) {
    let page = queued ? 'replacement' : 'original';
    const h = harness({ tabs: [{ id: 7 }], response: () => {
      page = 'replacement';
      return { retry: true };
    } });
    h.context.chrome.scripting.executeScript = async () => [{ result: page }];
    const diagnostic = {};
    const ok = await h.api.performBrowserCommand({ type: 'like', preferredTabId: 7, trackKey: 'song',
      ...(queued && { pageId: 'original' }) }, undefined, diagnostic);
    assert.equal(ok, false);
    assert.equal(diagnostic.reason, 'player-changed');
    assert.equal(h.calls.filter(c => c[0] === 'message').length, queued ? 0 : 1);
    assert.equal(h.api.failure().documentChanged, true);
    assert.ok(!JSON.stringify(h.api.failure()).includes('original'));
  }
});

test('a pending rating allows transport through but keeps later ratings in order', async () => {
  let finish;
  const waiting = new Promise(resolve => { finish = resolve; });
  const h = harness({ tabs: [{ id: 1 }], response: msg => msg.id === 'like' ? waiting : { ok: true } });
  await new Promise(resolve => setImmediate(resolve));
  h.storage.bridgeToken = 'paired';
  const incoming = ['like', 'dislike', 'next'];
  const done = [];
  h.context.fetch = async (url, options) => {
    if (url.endsWith('/status')) return { ok: true, json: async () => ({ paired: true }) };
    if (url.endsWith('/browser-result')) {
      done.push(JSON.parse(options.body).id);
      return { ok: true, json: async () => ({}) };
    }
    const type = incoming.shift();
    return { ok: true, json: async () => type ? { commands: [{ id: type, type, preferredTabId: 1, ...(type !== 'next' && { trackKey: 'song' }) }] } : {} };
  };
  const listening = h.api.startBrowserListener();
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(done, ['next']);
    assert.deepEqual(h.calls.filter(c => c[0] === 'message').map(c => c[2].id), ['like', 'next']);
  } finally { finish({ ok: false }); await listening; }
  assert.deepEqual(done, ['next', 'like', 'dislike']);
});

test('only intermediate adjustments in a same-player volume burst use the short check', async () => {
  const h = harness({ tabs: [{ id: 1 }, { id: 2 }] });
  const adjust = (id, type = 'volume_delta') => h.api.performBrowserCommand({ type, preferredTabId: id, amount: 4 });
  const results = await Promise.all([adjust(1), adjust(2), adjust(1), adjust(1, 'mute'), adjust(1)]);
  assert.ok(results.every(Boolean));
  const sent = h.calls.filter(c => c[0] === 'message');
  assert.deepEqual(sent.filter(c => c[1] === 1).map(c => !!c[2].command.moreVolume), [true, false, false, false]);
  assert.equal(sent.filter(c => c[1] === 2).some(c => c[2].command.moreVolume), false);
});

test('live dispatch budgets include time already spent queued and keep confirmation separate', async () => {
  for (const [type, budget] of [['like', 2000], ['toggle', 2000], ['volume_delta', 1000]]) {
    const h = harness({ tabs: [{ id: 1 }] });
    const now = h.context.Date.now();
    const input = { type, ...(type === 'like' && { trackKey: 'song' }), preferredTabId: 1, issuedAt: now - budget - 10, expiresAt: now + 40000 };
    assert.equal(await h.api.performBrowserCommand(input), false);
    assert.ok(!h.calls.some(c => c[0] === 'message'));
    assert.equal(h.api.failure().reason, 'command-timeout');
    assert.equal(h.api.failure().queueMs, budget + 10);
    assert.ok(await h.api.performBrowserCommand({ ...input, issuedAt: now - 250 }));
    const receipt = h.calls.find(c => c[0] === 'message')[2];
    assert.equal(receipt.dispatchBy, now - 250 + budget);
    assert.ok(receipt.expiresAt > receipt.dispatchBy);
  }
});

test('tab order never resolves an ambiguous Deck input, including after memory discard', async () => {
  const pair = [{ id: 1, discarded: true }, { id: 2, discarded: true }];
  for (const tabs of [pair, [...pair].reverse(), [{ id: 1 }, { id: 2, active: true }]]) {
    for (const type of ['toggle', 'prev', 'next', 'mute', 'volume_delta', 'repeat', 'shuffle', 'like', 'dislike']) {
      const h = harness({ tabs, pageId: 'new' });
      const diagnostic = {};
      const input = { type, source: 'deck', startup: true,
        ...(['like', 'dislike'].includes(type) && { trackKey: 'bbbbbbbbbbb' }) };
      assert.equal(await h.api.performBrowserCommand(input, undefined, diagnostic), false, type);
      assert.equal(diagnostic.reason, 'target-ambiguous');
      assert.deepEqual(h.calls.map(([name]) => name), ['query']);
    }
  }
});

test('a lost bound tab never turns a rating into a request for the current song', async () => {
  for (const tabs of [[], [{ id: 2, active: true }]]) {
    const h = harness({ tabs, pageId: 'new' });
    const diagnostic = {};
    const input = { source: 'deck', type: 'like', trackKey: 'bbbbbbbbbbb', pageId: 'old', preferredTabId: 1 };
    assert.equal(await h.api.performBrowserCommand(input, undefined, diagnostic), false);
    assert.equal(diagnostic.reason, 'player-changed');
    assert.deepEqual(h.calls.map(([name]) => name), ['query']);
  }
});

test('a rating without a known song cannot start or mutate a player', async () => {
  for (const tabs of [[], [{ id: 1 }]]) {
    const h = harness({ tabs });
    const diagnostic = {};
    assert.equal(await h.api.performBrowserCommand({ source: 'deck', type: 'like' }, undefined, diagnostic), false);
    assert.equal(diagnostic.reason, 'player-not-ready');
    assert.ok(!h.calls.some(([name]) => ['create', 'message', 'update'].includes(name)));
  }
});

test('only an empty browser permits a Deck transport or volume input to release a closed page', async () => {
  for (const type of ['toggle', 'volume_delta']) {
    for (const tabs of [[], [{ id: 2 }]]) {
      const h = harness({ tabs, pageId: 'new' });
      const input = { type, source: 'deck', preferredTabId: 1, pageId: 'old' };
      const empty = !tabs.length;
      assert.equal(await h.api.performBrowserCommand(input), empty);
      assert.deepEqual(h.calls.filter(c => c[0] === 'message').map(c => c[2].pageId), empty ? ['new'] : []);
    }
  }
});

test('an elapsed long poll separates clock corrections from bridge transit and queued age', async () => {
  for (const [jump, age, transit, ok] of [
    [2800, 50, 8, true], [2800, 50, 960, false], [-2800, 50, 960, false],
    [2800, 995, 8, false], [31000, 50, 8, false],
  ]) {
    const h = harness({ tabs: [{ id: 7 }] });
    await new Promise(resolve => setImmediate(resolve));
    h.storage.bridgeToken = 'paired-token';
    const start = h.context.Date.now();
    let elapsed = 0, ack;
    h.context.performance = { now: () => elapsed };
    h.context.Date.now = () => start + elapsed + (elapsed ? jump : 0);
    h.context.fetch = async (url, options) => {
      if (url.endsWith('/browser-listen')) {
        if (elapsed) return { ok: true, json: async () => ({}) };
        const held = 6500;
        elapsed = held + transit;
        const sent = start + held;
        return { ok: true, json: async () => ({ commands: [{ id: 'turn', type: 'volume_delta', amount: 4,
          preferredTabId: 7, pollWaitMs: held, issuedAt: sent - age, expiresAt: sent + 45000 - age,
          remainingMs: 45000 - age }] }) };
      }
      if (url.endsWith('/browser-result')) {
        ack = JSON.parse(options.body);
        h.storage.bridgeToken = '';
      }
      return { ok: true, json: async () => ({ ok: true }) };
    };
    await h.api.startBrowserListener();
    assert.equal(ack.ok, ok, JSON.stringify({ jump, age, transit, ack }));
    const sent = h.calls.filter(([kind]) => kind === 'message');
    assert.equal(sent.length, Number(ok));
    if (ok) assert.ok(sent[0][2].dispatchBy - h.context.Date.now() <= 1000 - age - transit);
    else assert.equal(ack.reason, 'command-timeout');
  }
});

test('worker retains the live dispatch budget across a clock step and spends it during tab lookup', async () => {
  for (const [jump, elapsed] of [[2503, 40], [-2503, 2100], [0, 2100]]) {
    const h = harness({ tabs: [{ id: 3 }] });
    const start = h.context.Date.now();
    let ticks = 0;
    h.context.performance = { now: () => ticks };
    h.context.Date.now = () => start + ticks + (ticks ? jump : 0);
    h.context.chrome.tabs.query = async () => { ticks = elapsed; return [{ id: 3 }]; };
    const command = { type: 'next', preferredTabId: 3, issuedAt: start - 100, expiresAt: start + 44900, remainingMs: 44900 };
    const ok = await h.api.performBrowserCommand(command);
    assert.equal(ok, elapsed < 1900);
    const input = h.calls.find(c => c[0] === 'message')?.[2];
    if (ok) assert.equal(input.dispatchBy - h.context.Date.now(), 1900 - elapsed);
    else assert.equal(input, undefined);
  }
});

test('a wall rollback in transit cannot renew the live or overall dispatch window', async () => {
  for (const [age, remainingMs] of [[2001, 42999], [100, 40]]) {
    const h = harness({ tabs: [{ id: 3 }] });
    const start = h.context.Date.now();
    let elapsed = 0;
    h.context.performance = { now: () => elapsed };
    h.context.chrome.tabs.query = async () => { elapsed = 50; return [{ id: 3 }]; };
    const command = { type: 'next', preferredTabId: 3, issuedAt: start + 2503 - age,
      expiresAt: start + 2503 + remainingMs, remainingMs };
    assert.equal(await h.api.performBrowserCommand(command), false);
    assert.equal(h.calls.some(c => c[0] === 'message'), false);
  }
});

test('an expired readiness retry keeps the confirmed disabled-control reason without another input', async () => {
  const h = harness({ tabs: [{ id: 3 }], response: () => ({
    ok: false, retry: true, diagnostic: { button: 'disabled', disabledBy: 'ancestor' },
  }) });
  let checks = 0;
  const start = h.context.Date.now();
  const ok = await h.api.performBrowserCommand({ type: 'next', expiresAt: start + 250 }, async confirm => {
    if (confirm && ++checks === 2) h.context.Date.now = () => start + 260;
    return true;
  });
  assert.equal(ok, false);
  assert.equal(h.calls.filter(c => c[0] === 'message').length, 1);
  assert.equal(h.api.failure().reason, 'player-not-ready');
  assert.equal(h.api.failure().button, 'disabled');
});

test('reopening a saved video includes only a validated playlist ID', async () => {
  for (const playlistId of ['PLfirst', 'invalid&v=bbbbbbbbbbb']) {
    const h = harness();
    assert.ok(await h.api.performBrowserCommand({ type: 'open', videoId: 'aaaaaaaaaaa', playlistId }));
    assert.equal(h.calls.find(([op]) => op === 'create')[1].url,
      'https://music.youtube.com/watch?v=aaaaaaaaaaa' + (playlistId === 'PLfirst' ? '&list=PLfirst' : ''));
  }
});

test('a stale saved Deck target cannot open or operate a tab after a missed publication', async () => {
  for (const type of ['like', 'dislike', 'repeat', 'shuffle']) {
    const rating = ['like', 'dislike'].includes(type);
    for (const tabs of [[], [{ id: 4 }]]) {
      for (const saved of [null, { playerTrackId: 'ccccccccccc', playlistId: 'PLother' },
        { trackId: 'aaaaaaaaaaa', playlistId: 'PLsame', displayOnly: true }]) {
        const h = harness({ tabs: [...tabs] });
        if (saved) h.storage.lastTrack = { title: 'Song', ...saved };
        const diagnostic = {};
        const input = { type, source: 'deck', startup: true, ...(rating ?
          { trackKey: 'aaaaaaaaaaa' } : { queueStartup: true, playlistId: 'PLsame' }) };
        assert.equal(await h.api.performBrowserCommand(input, undefined, diagnostic), false, type);
        assert.equal(diagnostic.reason, 'player-changed');
        assert.deepEqual(h.calls.map(([name]) => name), ['query']);
      }
    }
  }
});

test('waiting for saved rating evidence releases other controls but preserves rating order', async () => {
  let finish;
  const waiting = new Promise(resolve => { finish = resolve; });
  let count = 0;
  const h = harness({ pageId: 'restoring', response: msg => {
    if (msg.id === 'like') return ++count === 1 ? { retry: true } : waiting;
    return { ok: true };
  } });
  h.storage.lastTrack = { title: 'Song', trackId: 'aaaaaaaaaaa' };
  const sent = () => h.calls.filter(c => c[0] === 'message').map(c => c[2].id);
  let released = false;
  const rating = h.api.performBrowserCommand({ source: 'deck', type: 'like', id: 'like',
    startup: true, trackKey: 'aaaaaaaaaaa' }, undefined, {}, () => { released = true; });
  await new Promise(resolve => setImmediate(resolve));
  const live = { source: 'deck', preferredTabId: 100, pageId: 'restoring' };
  const next = h.api.performBrowserCommand({ ...live, type: 'dislike', id: 'dislike', trackKey: 'aaaaaaaaaaa' });
  try {
    assert.equal(await h.api.performBrowserCommand({ ...live, type: 'mute', id: 'mute' }), true);
    assert.equal(released, true);
    assert.deepEqual(sent(), ['like', 'like', 'mute']);
  } finally {
    finish({ ok: true });
    await Promise.all([rating, next]);
  }
  assert.deepEqual(sent(), ['like', 'like', 'mute', 'dislike']);
});

for (const event of ['remove', 'replace', 'discard', 'leave']) {
  test(`${event} cancels only the affected tab during command preparation`, async () => {
    for (const type of ['toggle', 'next', 'prev', 'like', 'dislike', 'repeat', 'shuffle', 'mute', 'volume_delta', 'volume_set']) {
      const h = harness({ tabs: [{ id: 7 }, { id: 9 }], pageId: 'old' });
      let inject;
      const held = new Promise(resolve => { inject = resolve; });
      h.context.chrome.scripting.executeScript = async ({ target }) => {
        if (target.tabId === 7) await held;
        return [{ result: 'old' }];
      };
      const diagnostic = {};
      const input = { type, id: type, preferredTabId: 7, pageId: 'old', amount: 10,
        ...(['like', 'dislike'].includes(type) && { trackKey: 'aaaaaaaaaaa' }) };
      let completed;
      const request = h.api.performBrowserCommand(input, undefined, diagnostic).then(ok => { completed = ok; });
      const queued = h.api.performBrowserCommand({ ...input, id: type + '2' });
      await new Promise(resolve => setImmediate(resolve));
      if (event === 'remove') h.remove(7);
      if (event === 'replace') h.replace(10, 7);
      if (event === 'discard') h.update(7, { discarded: true });
      if (event === 'leave') h.update(7, { url: 'https://example.com/' });
      await new Promise(resolve => setImmediate(resolve));
      try {
        assert.equal(completed, false, type);
        assert.equal(diagnostic.reason, 'player-changed');
        assert.equal(await h.api.performBrowserCommand({ ...input, preferredTabId: 9 }), true);
      } finally { inject(); await request; }
      assert.equal(await queued, false);
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(h.calls.filter(c => c[0] === 'message').map(c => c[1]), [9]);
    }
  });
}

test('a tab lost during delivery cannot replay an ambiguous input or report late success', async () => {
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const h = harness({ tabs: [{ id: 7 }], pageId: 'old', response: () => response });
  const diagnostic = {};
  const request = h.api.performBrowserCommand({ type: 'toggle', preferredTabId: 7 }, undefined, diagnostic);
  await new Promise(resolve => setImmediate(resolve));
  h.remove(7);
  finish({ ok: true });
  assert.equal(await request, false);
  assert.equal(diagnostic.reason, 'delivery-uncertain');
  assert.equal(h.calls.filter(c => c[0] === 'message').length, 1);
});

test('saved ratings queued before tab creation cannot move to a replacement or a reload', async () => {
  for (const change of ['remove', 'reload']) {
    const tabs = [];
    let finish;
    const held = new Promise(resolve => { finish = resolve; });
    const h = harness({ tabs, response: msg => msg.id === 'first' ? held : { ok: true } });
    let page = 'old';
    h.context.chrome.scripting.executeScript = async () => [{ result: page }];
    h.storage.lastTrack = { title: 'Song', trackId: 'aaaaaaaaaaa' };
    const input = { source: 'deck', startup: true, trackKey: 'aaaaaaaaaaa' };
    const first = h.api.performBrowserCommand({ ...input, type: 'like', id: 'first' });
    const second = h.api.performBrowserCommand({ ...input, type: 'dislike', id: 'second' });
    await new Promise(resolve => setImmediate(resolve));
    page = 'new';
    if (change === 'remove') {
      h.remove(100);
      tabs.splice(0, 1, { id: 101 });
    }
    finish({ ok: true });
    assert.equal(await first, change !== 'remove');
    assert.equal(await second, false, change);
    assert.deepEqual(h.calls.filter(c => c[0] === 'message').map(c => c[2].id), ['first']);
  }
});

test('a missed tab event cannot leave injection retries running before or after document binding', async () => {
  for (const pageId of [undefined, 'old']) {
    const tabs = [{ id: 7, status: 'loading' }];
    const h = harness({ tabs });
    let attempts = 0;
    h.context.chrome.scripting.executeScript = async () => {
      attempts++;
      tabs.length = 0;
      throw Error('No accessible document');
    };
    const diagnostic = {};
    const ok = await h.api.performBrowserCommand({ type: 'next', preferredTabId: 7, pageId }, undefined, diagnostic);
    assert.equal(ok, false);
    assert.equal(diagnostic.reason, 'player-changed');
    assert.equal(attempts, 1);
  }
});

test('a saved rating keeps the artist captured by the Deck even if the saved browser record loses it', async () => {
  for (const artist of ['', 'Artist', 'Other']) {
    const h = harness();
    h.storage.lastTrack = { title: 'Song', artist, trackId: 'aaaaaaaaaaa' };
    const ok = await h.api.performBrowserCommand({ source: 'deck', startup: true, type: 'like',
      trackKey: '["Song","Artist"]', playerTrackId: 'aaaaaaaaaaa' });
    assert.equal(ok, artist !== 'Other');
    if (ok) assert.equal(h.calls.find(c => c[0] === 'message')[2].command.savedArtist, 'Artist');
    else assert.deepEqual(h.calls.map(([op]) => op), ['query']);
  }
});

test('queued URL ratings keep the first browser credit even with an older sender', async () => {
  for (const artist of ['Artist', '', 'Other']) {
    const h = harness({ pageId: 'restored', response: async msg => {
      if (msg.id === 'first') {
        await vm.runInContext('lastPlayer', h.context).observe({ id: 100 }, {
          title: 'Song', artist, trackConfirmed: true, trackId: 'aaaaaaaaaaa',
        });
        return { ok: false, reason: 'player-changed' };
      }
      return { ok: true };
    } });
    h.storage.lastTrack = { title: 'Song', artist: 'Artist', trackId: 'aaaaaaaaaaa' };
    const input = { source: 'deck', startup: true, trackKey: 'aaaaaaaaaaa' };
    const results = await Promise.all(['first', 'second'].map(id => h.api.performBrowserCommand({
      ...input, type: id === 'first' ? 'like' : 'dislike', id,
    })));
    assert.deepEqual(results, [false, artist !== 'Other']);
    assert.deepEqual(h.calls.filter(c => c[0] === 'message').map(c => c[2].command.savedArtist),
      artist === 'Other' ? ['Artist'] : ['Artist', 'Artist']);
  }
});

test('queue retries bind the first observed playlist without adopting a song', async () => {
  for (const type of ['repeat', 'shuffle']) {
    const targets = [];
    const h = harness({ tabs: [{ id: 7 }], pageId: { pageId: 'doc', playlistEpoch: 'initial' }, response({ command }) {
      targets.push([command.playlistEpoch, command.playlistId, command.trackEpoch]);
      if (targets.length === 1) return { ok: false, retry: true, playlistEpoch: 'initial' };
      return targets.length === 4 ? { ok: true } : { ok: false, retry: true,
        playlistEpoch: 'initial', playlistId: 'list', trackEpoch: 'song' };
    } });
    assert.equal(await h.api.performBrowserCommand({ type, queueStartup: true, source: 'deck' }), true);
    assert.deepEqual(targets, [['initial', undefined, undefined], ['initial', undefined, undefined],
      ['initial', 'list', undefined], ['initial', 'list', undefined]]);
  }
});

test('a newly created tab remembers departures before injection while an existing tab starts at injection', async () => {
  for (const type of ['repeat', 'shuffle']) for (const created of [true, false]) {
    const h = harness({ tabs: created ? [] : [{ id: 7 }],
      pageId: { pageId: 'doc', firstEpoch: 'initial', playlistEpoch: 'current' } });
    const diagnostic = {};
    const ok = await h.api.performBrowserCommand({ type, queueStartup: true, source: 'deck' }, undefined, diagnostic);
    assert.equal(ok, !created);
    const inputs = h.calls.filter(c => c[0] === 'message');
    if (created) {
      assert.equal(diagnostic.reason, 'player-changed');
      assert.equal(inputs.length, 0);
    } else assert.equal(inputs[0][2].command.playlistEpoch, 'current');
  }
});

test('withheld site access is never an empty player, even for startup or stale popup targets', async () => {
  const h = harness();
  const { chrome } = h.context;
  const reason = 'site-access-required';
  const patterns = [];
  chrome.permissions.contains = async permission => { patterns.push(...permission.origins); return false; };
  for (const type of ['open', 'toggle', 'next', 'prev', 'like', 'dislike', 'shuffle', 'repeat', 'volume_delta', 'mute']) {
    const diagnostic = {};
    assert.equal(await h.api.performBrowserCommand({ type, startup: true, source: 'deck' }, undefined, diagnostic), false);
    assert.equal(diagnostic.reason, reason);
    assert.equal(h.api.failure().reason, reason);
  }
  for (const type of ['open-player', 'player-status', 'control', 'local-control']) {
    const result = await h.send({ type, command: 'toggle', playerId: '7', trackKey: 'aaaaaaaaaaa' }, {});
    assert.equal(result.reason, reason);
  }
  assert.deepEqual([...new Set(patterns)], ['https://music.youtube.com/*']);
  assert.deepEqual(h.calls, []);
  chrome.permissions.contains = async () => { throw Error('unavailable'); };
  assert.equal(await h.api.performBrowserCommand({ type: 'open' }), false);
  assert.deepEqual(h.calls, []);
  chrome.permissions.contains = async () => true;
  assert.equal(await h.api.performBrowserCommand({ type: 'open' }), true);
  assert.equal(h.calls.filter(([name]) => name === 'create').length, 1);
});

test('revocation during authorization or injection stops the operation before creation or retry', async () => {
  for (const existing of [false, true]) {
    const h = harness({ tabs: existing ? [{ id: 7 }] : [] });
    const { chrome } = h.context;
    let allowed = true;
    chrome.permissions.contains = async () => allowed;
    chrome.scripting.executeScript = async () => { allowed = false; throw Error('revoked'); };
    const diagnostic = {};
    const ok = await h.api.performBrowserCommand({ type: existing ? 'toggle' : 'open' }, async confirm => {
      if (confirm && !existing) allowed = false;
      return true;
    }, diagnostic);
    assert.equal(ok, false);
    assert.equal(diagnostic.reason, 'site-access-required');
    assert.deepEqual(h.calls.map(call => call[0]), ['query']);
  }
});

test('a paired worker reports withheld access without retiring tabs and rejects commands from older hosts', async () => {
  const h = harness({ tabs: [{ id: 4 }] });
  await new Promise(resolve => setImmediate(resolve));
  h.storage.bridgeToken = 'paired-token';
  h.context.chrome.permissions.contains = async () => false;
  let poll, acknowledgment;
  h.context.fetch = async (url, options) => {
    if (url.endsWith('/browser-listen')) {
      poll = JSON.parse(options.body);
      return { ok: true, json: async () => ({ commands: [{ id: 'id', type: 'next' }] }) };
    }
    if (url.endsWith('/browser-result')) {
      acknowledgment = JSON.parse(options.body);
      h.storage.bridgeToken = '';
    }
    return { ok: true, json: async () => ({ ok: true }) };
  };
  await h.api.startBrowserListener();
  assert.equal(poll.siteAccess, false);
  assert.equal(Object.hasOwn(poll, 'clientIds'), false);
  assert.equal(acknowledgment.reason, 'site-access-required');
  assert.deepEqual(h.calls, []);
});

test('Deck failures carry only the layout restriction observed by that input', async () => {
  for (const button of ['hidden', 'disabled', 'missing', 'ambiguous', 'enabled', 'untrusted text']) {
    const h = harness({ tabs: [{ id: 7 }], response: () => ({
      ok: false, reason: 'player-not-ready', diagnostic: { button, private: 'never forward' },
    }) });
    const diagnostic = {};
    assert.equal(await h.api.performBrowserCommand({ type: 'mute', source: 'deck', preferredTabId: 7 },
      undefined, diagnostic), false);
    const expected = ['enabled', 'untrusted text'].includes(button) ? {} : { controlIssue: button };
    assert.deepEqual(diagnostic, { reason: 'player-not-ready', ...expected });
  }
});
