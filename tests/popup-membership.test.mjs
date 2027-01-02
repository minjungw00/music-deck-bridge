import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function harness(t, { openAfter, wait } = {}) {
  const context = vm.createContext({ setTimeout, clearTimeout, MusicDeckPageControls: {} });
  for (const file of ['command-policy', 'track-identity', 'background/popup-membership']) {
    vm.runInContext(readFileSync(new URL('../chrome-extension/' + file + '.js', import.meta.url), 'utf8'), context);
  }
  let connect, now = 0, seq = 0, reads = 0;
  const state = { open: false, result: { status: 'present', tracks: ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'bbbbbbbbbbb'] } };
  const chrome = {
    runtime: { getURL: path => 'chrome-extension://test/' + path, onConnect: { addListener(fn) { connect = fn; } } },
    scripting: { executeScript: async ({ args: [request] }) => {
      assert.equal(request.type, 'popup-membership');
      reads++;
      return [{ result: typeof state.result === 'function' ? state.result(now, request) : state.result }];
    } },
  };
  const tabs = {
    playlistTab: async () => state.open || state.loads ? 7 : undefined,
    isRefreshing: () => false, loadDeadline: deadline => deadline - 2000,
    withPopupList: async (id, execution, run, stale) => {
      if (stale) return run({ tabId: 8, valid: () => true, end: stale.end, temporary: true,
        matchesPair: async () => true });
      const cached = !state.open && execution.cached();
      if (cached) return cached;
      state.loads = (state.loads || 0) + 1;
      return run({ tabId: 7, valid: () => true, end: now + 6000, temporary: !state.open });
    },
  };
  const updates = [];
  const worker = context.MusicDeckPopupMembership.create({
    chrome, tabs, busy: () => false, now: () => now, openAfter, wait: wait ?? (async ms => { now += ms; }),
    publishMembership(update) { updates.push({ ...update }); },
  });
  function panel(sender = { url: chrome.runtime.getURL('popup.html') }) {
    let receive, disconnect, reply;
    connect({ sender, name: 'popup-membership',
      onMessage: { addListener(fn) { receive = fn; } },
      onDisconnect: { addListener(fn) { disconnect = fn; } },
      postMessage(result) { reply({ ...result }); },
    });
    if (!receive) return;
    t.after(disconnect);
    return async (videoId = 'aaaaaaaaaaa', id = 'PL_list', before) => {
      const result = new Promise(resolve => { reply = resolve; });
      receive({ id, videoId, before, seq: ++seq, playerId: '1', trackEpoch: 'song' });
      const response = await result;
      assert.deepEqual(Object.keys(response).sort(), ['seq', 'status']);
      assert.equal(response.seq, seq);
      return response.status;
    };
  }
  return { panel, connect, worker, state, updates, reads: () => reads, elapsed: () => now, advance(ms) { now += ms; } };
}

test('interrupted reads yield without a false unknown and only open panels resume', async t => {
  const h = harness(t);
  const messages = [];
  let send, disconnect;
  h.connect({ name: 'popup-membership', sender: { url: 'chrome-extension://test/popup.html' },
    onMessage: { addListener(fn) { send = fn; } },
    onDisconnect: { addListener(fn) { disconnect = fn; } },
    postMessage(message) { messages.push({ ...message }); },
  });
  send({ id: 'PL_first', videoId: 'aaaaaaaaaaa', seq: 1 });
  await h.worker.pause({ mode: 'remove', id: 'PL_second' });
  assert.deepEqual(messages, []);
  h.worker.resume('PL_second');
  assert.deepEqual(messages, [{ resume: true, id: 'PL_second' }]);
  assert.equal(h.reads(), 0);
  disconnect();
  h.worker.resume('PL_first');
  assert.equal(messages.length, 1);
});

test('popup membership cache expires, counts duplicates and defers to open tabs and edits', async t => {
  const h = harness(t);
  const check = h.panel();
  assert.equal(await check(), 'present');
  assert.equal(await check('bbbbbbbbbbb'), 'duplicate');
  assert.equal(await check('ccccccccccc'), 'absent');
  assert.equal(h.reads(), 1);
  assert.deepEqual(h.updates, [{ playerId: '1', trackEpoch: 'song', id: 'PL_list', videoId: 'aaaaaaaaaaa', status: 'present' }]);
  h.advance(300000);
  h.state.result = { status: 'absent', tracks: [] };
  assert.equal(await check(), 'absent');
  assert.equal(h.reads(), 2);
  h.state.open = true;
  h.state.result = { status: 'present', tracks: ['aaaaaaaaaaa'] };
  assert.equal(await check(), 'present');
  h.state.open = false;
  await h.worker.pause({ mode: 'remove', id: 'PL_list' });
  h.state.result = { status: 'absent', tracks: [] };
  assert.equal(await check(), 'absent');
  assert.equal(h.reads(), 4);
});

test('popup membership never reuses partial evidence or shares snapshots between panels', async t => {
  const h = harness(t);
  const check = h.panel();
  h.state.result = { status: 'found', partial: true, trackRows: 1, modelTracks: 1 };
  assert.equal(await check(), 'found');
  assert.equal(h.elapsed(), 1000);
  const reads = h.reads();
  h.state.result = { status: 'present', tracks: ['bbbbbbbbbbb'] };
  assert.equal(await check('bbbbbbbbbbb'), 'present');
  assert.equal(await h.panel()('bbbbbbbbbbb'), 'present');
  assert.equal(h.reads(), reads + 2);
  assert.equal(h.panel({ url: 'https://music.youtube.com/' }), undefined);
  assert.equal(h.panel({ url: 'chrome-extension://test/popup.html', tab: { id: 2 } }), undefined);
});

test('large lists probe for growth and recheck in-place changes before accepting a partial result', async t => {
  const h = harness(t);
  const scans = [];
  h.state.result = (ms, { skipShape, includeTracks }) => {
    assert.equal(includeTracks, true);
    const rows = ms < 500 ? 300 : 400;
    const shape = '400/400/' + rows;
    if (skipShape === shape) return { unchanged: true };
    scans.push(ms);
    if (ms >= 1250) return { status: 'present', tracks: ['aaaaaaaaaaa'] };
    return { status: 'unknown', partial: true, trackRows: rows, modelTracks: 400, shape };
  };
  assert.equal(await h.panel()(), 'present');
  assert.deepEqual(scans, [0, 500, 1500]);
});

test('popup waits through multiple batches and caches only the aligned result', async t => {
  const h = harness(t);
  const check = h.panel();
  h.state.result = ms => {
    if (ms < 750) return { status: 'unknown', partial: true, modelTracks: 0, trackRows: 0 };
    if (ms < 1500) return { status: 'unknown', partial: true, modelTracks: 2, trackRows: 0 };
    if (ms < 2250) return { status: 'found', partial: true, modelTracks: 2, trackRows: 1 };
    return { status: 'present', tracks: ['aaaaaaaaaaa', 'bbbbbbbbbbb'] };
  };
  assert.equal(await check(), 'present');
  const reads = h.reads();
  assert.equal(await check('bbbbbbbbbbb'), 'present');
  assert.equal(h.reads(), reads);
});

test('a partial list cannot imply absence, extend the deadline or delay a proven duplicate', async t => {
  const h = harness(t);
  const check = h.panel();
  h.state.result = ms => ({ status: 'unknown', partial: true, modelTracks: 100, trackRows: ms / 250 });
  assert.equal(await check(), 'unknown');
  assert.ok(h.elapsed() > 1000 && h.elapsed() <= 6000);
  const reads = h.reads();
  h.state.result = { status: 'duplicate', partial: true, modelTracks: 100, trackRows: 2 };
  assert.equal(await check(), 'duplicate');
  assert.equal(h.reads(), reads + 1);
});

test('only eight complete playlist indexes are retained per panel', async t => {
  const h = harness(t);
  const check = h.panel();
  for (let i = 0; i < 9; i++) await check('aaaaaaaaaaa', 'PL_' + i);
  await check('aaaaaaaaaaa', 'PL_1');
  assert.equal(h.reads(), 9);
  await check('aaaaaaaaaaa', 'PL_0');
  assert.equal(h.reads(), 10);
});

test('an incomplete temporary list explains a Deck miss without reporting absence', async t => {
  const h = harness(t);
  const issues = [];
  h.state.result = { status: 'unknown', partial: true, modelTracks: 1, trackRows: 1 };
  const status = await h.worker.readDeck({ id: 'PL_list', videoId: 'aaaaaaaaaaa', playerId: 1, trackEpoch: 'song' },
    { budget: { current: h.elapsed }, deadline: 8000, allowed: async () => true, reportIssue: value => issues.push(value) });
  assert.equal(status, 'unknown');
  assert.deepEqual(issues, ['incomplete']);
  assert.deepEqual(h.updates, []);
});

test('Deck checks can join a fresh popup read but cannot inherit the closed-list cache', async t => {
  const h = harness(t);
  const check = h.panel();
  const query = { id: 'PL_list', videoId: 'aaaaaaaaaaa', playerId: 1, trackEpoch: 'song' };
  const execution = { budget: { current: h.elapsed }, deadline: 8000, allowed: async () => true };
  const deck = () => h.worker.readDeck(query, execution);
  assert.deepEqual(await Promise.all([check(), deck()]), ['present', 'present']);
  assert.equal(h.reads(), 1);
  h.state.result = (_, request) => {
    assert.equal(request.includeTracks, false);
    return { status: 'absent' };
  };
  assert.deepEqual(await Promise.all([check(), deck()]), ['present', 'absent']);
  assert.equal(h.reads(), 2);
  const interrupted = deck();
  await h.worker.pause({ mode: 'toggle', id: 'PL_list' });
  assert.equal(await interrupted, 'unknown');
  assert.equal(h.reads(), 2);
});

test('the save delay does not hold up an open list or a manual command and a cancelled read opens no tab', async t => {
  const timer = Promise.withResolvers();
  const started = Promise.withResolvers();
  const h = harness(t, { openAfter: () => 2000, wait: ms => { started.resolve(ms); return timer.promise; } });
  h.advance(500);
  const pending = h.worker.readDeck({ id: 'PL_list', playerId: 1, trackEpoch: 'song', videoId: 'aaaaaaaaaaa' },
    { budget: { current: h.elapsed }, deadline: 8000, allowed: async () => true });
  assert.equal(await started.promise, 1500);
  h.state.open = true;
  assert.equal(await h.panel()(), 'present');
  await h.worker.pause({ mode: 'toggle', id: 'PL_list' });
  timer.resolve();
  assert.equal(await pending, 'unknown');
  assert.equal(h.state.loads, 1);
});

test('a lagging temporary header yields to a matching queued save check in either order', async t => {
  for (const deckFirst of [false, true]) {
    const h = harness(t);
    const check = h.panel();
    const popup = () => check(undefined, undefined, 'absent');
    const deck = () => h.worker.readDeck({ id: 'PL_list', playerId: 1, trackEpoch: 'song', videoId: 'aaaaaaaaaaa' },
      { budget: { current: h.elapsed }, deadline: 8000, allowed: async () => true });
    h.state.result = () => h.state.loads === 1
      ? { status: 'unknown', staleSaveCount: true } : { status: 'present' };
    const results = await Promise.all(deckFirst ? [deck(), popup()] : [popup(), deck()]);
    assert.deepEqual(results, ['unknown', 'present']);
    assert.equal(h.state.loads, 2);
    assert.equal(h.elapsed(), 1000);
    assert.deepEqual(h.updates.map(u => u.status), deckFirst ? ['present'] : []);
  }
});

test('a late Deck check does not restart the grace period on an already lagging save', async t => {
  const h = harness(t);
  let deck;
  h.state.result = (now, request) => {
    if (h.state.loads === 2) return { status: 'present' };
    if (now === 750) deck = h.worker.readDeck({
      id: 'PL_list', playerId: 1, trackEpoch: 'song', videoId: 'aaaaaaaaaaa',
    }, { budget: { current: h.elapsed }, deadline: 8000, allowed: async () => true });
    return { status: 'unknown', staleSaveCount: request.checkSaveCount };
  };
  assert.equal(await h.panel()(undefined, undefined, 'absent'), 'unknown');
  assert.equal(await deck, 'present');
  assert.equal(h.elapsed(), 1000);
  assert.equal(h.state.loads, 2);
});

test('a mismatched count alone cannot interrupt a read or resolve a save', async t => {
  for (const scenario of ['alone', 'open', 'other song', 'expired', 'ordinary', 'caught up']) {
    const h = harness(t);
    h.state.open = scenario === 'open';
    const until = scenario === 'caught up' ? 750 : 1750;
    h.state.result = now => now < until ? { status: 'unknown', staleSaveCount: true } : { status: 'present' };
    const popup = h.panel()(undefined, undefined, scenario === 'ordinary' ? undefined : 'absent');
    const deck = scenario !== 'alone' && h.worker.readDeck({
      id: 'PL_list', playerId: 1, trackEpoch: scenario === 'other song' ? 'other' : 'song', videoId: 'aaaaaaaaaaa',
    }, { budget: { current: h.elapsed }, deadline: scenario === 'expired' ? 2900 : 8000, allowed: async () => true });
    assert.equal(await popup, 'present', scenario);
    await deck;
    assert.equal(h.elapsed(), until, scenario);
    assert.deepEqual(h.updates.map(u => u.status), ['present']);
  }
});

test('concurrent Deck and popup reads stay independent across players, song epochs, videos and lists', async t => {
  for (const change of [{ playerId: 2 }, { trackEpoch: 'replay' }, { videoId: 'bbbbbbbbbbb' }, { id: 'PL_other' }]) {
    const h = harness(t);
    const check = h.panel();
    const query = { id: 'PL_list', videoId: 'aaaaaaaaaaa', playerId: 1, trackEpoch: 'song', ...change };
    const execution = { budget: { current: h.elapsed }, deadline: 8000, allowed: async () => true };
    h.state.result = () => ({ status: h.reads() === 1 ? 'present' : 'absent' });
    assert.deepEqual(await Promise.all([check(), h.worker.readDeck(query, execution)]),
      ['present', 'absent'], JSON.stringify(change));
    assert.equal(h.reads(), 2);
  }
});

test('a second pre-save result never publishes absence or seeds the closed-list cache', async t => {
  const h = harness(t);
  const check = h.panel();
  h.state.open = true;
  h.state.result = () => h.reads() === 1 ? { status: 'unknown', staleSave: true } : { status: 'absent', tracks: [] };
  assert.equal(await check(), 'unknown');
  assert.equal(h.reads(), 2);
  assert.deepEqual(h.updates, []);
  h.state.open = false;
  h.state.result = { status: 'present', tracks: ['aaaaaaaaaaa'] };
  assert.equal(await check(), 'present');
  assert.equal(h.reads(), 3);
});

test('only complete, independent late absences can retire a stale save', async t => {
  for (const [scenario, expected, count] of [
    ['early', 'unknown', 2], ['partial', 'unknown', 7], ['returned', 'present', 3],
    ['deadline', 'unknown', 3], ['changed', 'unknown', 4], ['removed', 'absent', 4],
  ]) {
    const h = harness(t);
    const requests = [];
    h.state.open = true;
    h.state.result = (_, request) => {
      requests.push(request);
      if (h.reads() === 1) return { status: 'unknown', staleSave: true, saveId: 'save1',
        ageMs: scenario === 'early' ? 9999 : 10000 };
      if (scenario === 'partial' && h.reads() >= 3) {
        return { status: 'unknown', partial: true, trackRows: 1, modelTracks: 2 };
      }
      if (h.reads() === 3) {
        if (scenario === 'returned') return { status: 'present' };
        if (scenario === 'deadline') h.advance(6000);
      }
      if (h.reads() === 4 && scenario === 'changed') return;
      return { status: 'absent' };
    };
    assert.equal(await h.panel()(), expected, scenario);
    assert.equal(h.reads(), count, scenario);
    assert.deepEqual(h.updates.map(update => update.status), expected === 'unknown' ? [] : [expected]);
    assert.deepEqual(requests.map(r => r.verifyAbsentFor).filter(Boolean), count === 4 ? ['save1'] : []);
  }
});

test('a stale removal check neither publishes nor caches the old row', async t => {
  const h = harness(t);
  const check = h.panel();
  assert.equal(await check(undefined, undefined, 'present'), 'unknown');
  assert.deepEqual(h.updates, []);
  h.state.result = { status: 'absent', tracks: [] };
  assert.equal(await check(), 'absent');
  assert.equal(h.reads(), 2);
  assert.equal(h.updates[0].status, 'absent');
});
