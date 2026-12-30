import test from 'node:test';
import trackMemory from '../chrome-extension/background/track-memory.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import commandPolicy from '../chrome-extension/command-policy.js';
import artwork from '../chrome-extension/artwork-policy.js';
import playerFields from '../chrome-extension/player-fields.js';
import priority from '../chrome-extension/player-priority.js';
import trackIdentity from '../chrome-extension/track-identity.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

function localCache(scripting) {
  const context = vm.createContext({ MusicDeckTrackMemory: trackMemory, MusicDeckTrackIdentity: trackIdentity,
    MusicDeckPlayerPriority: priority, MusicDeckPlayerFields: playerFields, MusicDeckArtworkPolicy: artwork });
  vm.runInContext(readFileSync(new URL('../chrome-extension/background/last-player.js', import.meta.url), 'utf8'), context);
  let disk = {};
  const storage = { get: async () => disk, set: async data => { disk = data; }, remove: async () => { disk = {}; } };
  const open = () => context.MusicDeckLastPlayer.create({ scripting, storage, ready: Promise.resolve() });
  return { cache: open(), restart: open };
}

function harness({ runtime, page = {}, lastPlayer, observe = async () => [], readOpenList, paired = true } = {}) {
  const context = vm.createContext({ URL, performance, MusicDeckCommandPolicy: commandPolicy,
    MusicDeckTrackMemory: trackMemory, MusicDeckTrackIdentity: trackIdentity, MusicDeckPlayerFields: playerFields });
  for (const name of ['playlist-sync', 'player-sync-service']) {
    vm.runInContext(readFileSync(new URL('../chrome-extension/background/' + name + '.js', import.meta.url), 'utf8'), context);
  }
  const requests = [], applied = [], closures = [], updates = [];
  let token = paired ? 'fixture-token' : null;
  // Wait for publication itself, including asynchronous page guard writes.
  let nextPublication = deferred();
  async function waitForPublication() {
    await nextPublication.promise;
    nextPublication = deferred();
  }
  let present = false, published;
  const scripting = { async executeScript(options) {
    if (options.world === 'MAIN') return observe(options);
    assert.equal(options.world, 'ISOLATED');
    const [pageId] = options.args;
    const window = page[pageId] ??= { __MUSIC_DECK_BRIDGE_PAGE__: pageId };
    const result = vm.runInNewContext('(' + options.func.toString() + ')(...args)', { window, args: options.args });
    return [{ result }];
  } };
  lastPlayer ??= localCache(scripting).cache;
  const client = { pairedToken: async () => token, blocked: () => false,
    post(route, body) {
      if (route === '/sync') {
        assert.equal(body.browserCommands, true);
        const pending = deferred();
        requests.push(pending);
        nextPublication.resolve();
        return pending.promise.then(reply => {
          present = true; published = body.state; applied.push(body.state.title); return { commands: [], ...reply };
        });
      }
      if (route === '/playlist-membership') { updates.push({ ...body }); return Promise.resolve({ ok: true }); }
      assert.equal(route, '/player-closed');
      closures.push(body);
      present = false; applied.push('closed');
      return Promise.resolve({ ok: true });
    } };
  const playlistSync = context.MusicDeckPlaylistSync.create(client);
  const players = context.MusicDeckPlayerSyncService.create({
    chrome: { scripting, runtime }, lastPlayer, playlistSync, client, readOpenList,
    browserChannel: { start() {} }, pageControls: { playerPlayback() {} },
  });
  return { players, playlistSync, requests, waitForPublication, applied, lastPlayer, closures, updates, pair(value) { token = value; },
    get published() { return published; }, get present() { return present; },
    sync: (title, fields, id = 7, url) => players.synchronize('sync', { title, ...fields }, { tab: { id, url }, frameId: 0 }) };
}

test('only paired visible keys get observations for the selected player, without exposing presets to the page', async () => {
  const videoId = 'aaaaaaaaaaa', pageId = 'a'.repeat(36);
  const h = harness({ observe: async () => [{ result: { observedTrackId: videoId, observedTitle: 'Song' } }] });
  const sync = h.sync('Song', { pageId, trackId: videoId, trackConfirmed: true });
  await h.waitForPublication();
  h.requests[0].resolve({ selected: true, playlistKeys: ['PL_first'] });
  assert.equal((await sync).playlistKeys, undefined);
  const trackEpoch = h.published.trackEpoch;
  assert.ok(trackEpoch);
  const send = fields => h.playlistSync.publish({ playerId: '7', id: 'PL_first', videoId, trackEpoch, status: 'absent', ...fields });
  for (const other of [{ id: 'PL_second' }, { playerId: '8' }, { trackEpoch: 'old' }, { videoId: 'bbbbbbbbbbb' },
    { status: 'unknown' }, { status: 'requested' }]) send(other);
  send({});
  send({ status: 'edit-uncertain', trackEpoch: 'old' });
  send({ status: 'edit-uncertain' });
  send({ status: 'edit-uncertain', before: 'present' });
  send({ status: 'present', alreadyListed: true });
  await flush();
  const update = { token: 'fixture-token', clientId: '7', pageId, trackEpoch, videoId, id: 'PL_first' };
  assert.deepEqual(h.updates, [{ ...update, status: 'absent' }, { ...update, status: 'edit-uncertain' },
    { ...update, status: 'edit-uncertain', before: 'present' }, { ...update, status: 'present', alreadyListed: true }]);
  h.pair('another-pairing');
  send({ status: 'present' });
  await flush();
  assert.equal(h.updates.length, 4);
});

test('open-list reads coalesce across heartbeats and discard an old document or a closed player', async () => {
  const videoId = 'aaaaaaaaaaa', reads = [];
  let shape = '1/1/1';
  const h = harness({
    observe: async ({ args: [request] }) => [{ result: { observedTrackId: videoId, observedTitle: 'Song',
      ...(request.watchPlaylist && { playlistShape: shape }) } }],
    readOpenList(tab, id, video) {
      assert.deepEqual([tab, id, video], [8, 'PL_first', videoId]);
      const read = deferred();
      reads.push(read);
      return read.promise;
    },
  });
  async function heartbeat(tab, doc, list = 'PL_first') {
    const sync = h.sync('Song', { pageId: doc.repeat(36), trackId: videoId, trackConfirmed: true }, tab,
      tab === 8 ? 'https://music.youtube.com/playlist?list=' + list : undefined);
    await h.waitForPublication();
    h.requests.at(-1).resolve(tab === 7 ? { selected: true, playlistKeys: ['PL_first'] } : { selected: false });
    await sync;
  }
  await heartbeat(7, 'a');
  await heartbeat(8, 'b', 'PL_other');
  await heartbeat(8, 'b', 'PL_first&list=PL_other');
  assert.equal(reads.length, 0);
  await heartbeat(8, 'b');
  await heartbeat(8, 'c');
  assert.equal(reads.length, 1);
  reads[0].resolve('absent');
  await flush();
  assert.equal(h.updates.length, 0);
  await heartbeat(8, 'c');
  reads[1].resolve('present');
  await flush();
  await heartbeat(8, 'c');
  assert.equal(reads.length, 2);
  shape = '2/2/2';
  await heartbeat(8, 'c');
  h.players.onRemoved(7);
  reads[2].resolve('duplicate');
  await flush();
  assert.deepEqual(h.updates.map(update => update.status), ['present']);
});

test('a mismatched MAIN observation publishes transport but never a song binding', async () => {
  let trackId = 'bbbbbbbbbbb';
  const h = harness({ observe: async () => [{ result: {
    observedTrackId: trackId, observedTitle: 'Visible title', playing: true, positionSeconds: 18, durationSeconds: 220,
  } }] });
  const state = { trackId: 'aaaaaaaaaaa', trackConfirmed: true };
  const mismatch = h.sync('Visible title', state);
  await h.waitForPublication();
  h.requests[0].resolve();
  await mismatch;
  assert.equal(h.published.displayOnly, true);
  assert.equal(h.published.playing, true);
  assert.equal(h.published.trackId, undefined);
  assert.equal((await h.lastPlayer.get()).displayOnly, true);

  trackId = '';
  const gap = h.sync('Visible title', state);
  await h.waitForPublication();
  h.requests[1].resolve();
  await gap;
  assert.equal(h.published.displayOnly, true, 'a missing API ID cannot resolve the previous conflict');

  trackId = state.trackId;
  const matching = h.sync('Visible title', state);
  await h.waitForPublication();
  h.requests[2].resolve(); await matching;
  assert.equal(h.published.positionSeconds, 18);
  assert.equal(h.published.trackId, trackId);
  assert.equal(Object.hasOwn(h.published, 'observedTrackId'), false);
});

for (const closeDuringRead of [true, false]) {
  test(`closing ${closeDuringRead ? 'during' : 'after'} a mismatched read preserves only the captured track metadata`, async () => {
    const observation = deferred();
    const h = harness({ observe: () => observation.promise });
    const captured = { trackId: 'bbbbbbbbbbb', playlistId: 'PLnew', artist: 'Visible artist', trackConfirmed: true,
      cover: 'https://i.ytimg.com/visible', volume: 20, positionSeconds: 18, durationSeconds: 311 };
    const sync = h.sync('Restored song', captured);
    await flush();
    if (closeDuringRead) h.players.onRemoved(7);
    observation.resolve([{ result: { observedTrackId: 'aaaaaaaaaaa', playing: true,
      positionSeconds: 150, durationSeconds: 300, repeatMode: 'ALL' } }]);
    await h.waitForPublication();
    assert.equal(h.requests.length, 1);
    h.requests[0].resolve();
    await sync;
    if (!closeDuringRead) h.players.onRemoved(7);
    await flush();
    assert.deepEqual(h.applied, ['Restored song', 'closed']);
    assert.equal(h.published.displayOnly, true);
    for (const field of ['trackId', 'playerTrackId', 'trackEpoch']) assert.equal(h.published[field], undefined);
    assert.equal(trackIdentity.restorableTrackId(h.published), '');
    assert.equal(h.published.artist, captured.artist);
    assert.equal(h.published.cover, captured.cover);
    assert.equal(h.published.trackConfirmed, true);
    if (!closeDuringRead) {
      assert.equal(h.published.playlistId, 'PLnew');
      assert.equal(h.published.volume, 20);
      return;
    }
    for (const field of ['playing', 'volume', 'positionSeconds', 'durationSeconds', 'repeatMode']) {
      assert.equal(Object.hasOwn(h.published, field), false, field);
    }
  });
}

async function closeDuringConfirmation(trackId = '') {
  const { cache, restart } = localCache();
  const reading = deferred(), started = deferred();
  const h = harness({ lastPlayer: cache, observe: () => {
    if (h.published) {
      started.resolve();
      return reading.promise;
    }
    return [{ result: { observedTrackId: 'aaaaaaaaaaa', observedTitle: 'Song' } }];
  } });
  const state = { pageId: 'a'.repeat(36), trackId, trackConfirmed: true, rating: 'LIKE', playlistId: 'PLfirst' };
  const confirmed = h.sync('Song', state);
  await h.waitForPublication();
  h.requests[0].resolve();
  await confirmed;
  assert.equal(trackIdentity.restorableTrackId(h.published), 'aaaaaaaaaaa');
  assert.equal(trackIdentity.restorableTrackId(await cache.get()), 'aaaaaaaaaaa');

  const final = h.sync('Song', state);
  await started.promise;
  h.players.onRemoved(7);
  return { h, cache, restart, reading, final };
}

for (const id of ['', 'aaaaaaaaaaa']) {
  test(`closing during the last read revokes the ${id ? 'URL' : 'API'} ID in both stores even with identical labels`, async () => {
    const { h, cache, restart, reading, final } = await closeDuringConfirmation(id);
    const atClose = await cache.get();
    reading.reject(new Error('tab closed'));
    await h.waitForPublication();
    h.requests[1].resolve();
    await final;
    await flush();
    assert.deepEqual(h.applied, ['Song', 'Song', 'closed']);
    for (const record of [h.published, atClose, await cache.get(), await restart().get()]) {
      assert.equal(record.title, 'Song');
      assert.equal(record.displayOnly, true);
      assert.equal(trackIdentity.restorableTrackId(record), '');
      assert.ok(!record.rating && !record.playlistId && !record.playerTrackId && !record.trackId);
    }
  });
}

test('a successful final read can confirm a same-title successor without re-registering the closed tab', async () => {
  const { h, cache, restart, reading, final } = await closeDuringConfirmation();
  reading.resolve([{ result: { observedTrackId: 'bbbbbbbbbbb', observedTitle: 'Song', playing: true } }]);
  await h.waitForPublication();
  h.requests[1].resolve();
  await final;
  await flush();
  for (const state of [h.published, await cache.get(), await restart().get()]) {
    assert.equal(trackIdentity.restorableTrackId(state), 'bbbbbbbbbbb');
  }
  await cache.observe({ id: 8 }, { title: 'Other', trackId: 'ccccccccccc', trackConfirmed: true });
  assert.equal((await cache.get()).title, 'Other');
});

test('a closing tab cannot publish over a newer selection', async () => {
  const { h, cache, restart, reading, final } = await closeDuringConfirmation();
  await cache.observe({ id: 8 }, { title: 'Song', pageId: 'c'.repeat(36), trackId: 'ccccccccccc', trackConfirmed: true });
  reading.reject(new Error('tab closed'));
  await flush();
  h.requests[1]?.resolve();
  await final;
  await flush();
  assert.deepEqual(h.applied, ['Song', 'closed']);
  assert.equal(trackIdentity.restorableTrackId(await restart().get()), 'ccccccccccc');
});

test('a queued publication from a closed tab cannot displace a newer saved selection', async () => {
  const { cache, restart } = localCache();
  const h = harness({ lastPlayer: cache, observe: async () =>
    [{ result: { observedTrackId: 'aaaaaaaaaaa', observedTitle: 'Song' } }] });
  const state = { pageId: 'a'.repeat(36), trackConfirmed: true };
  const first = h.sync('Song', state);
  await h.waitForPublication();
  const queued = h.sync('Song', state);
  await flush();
  h.players.onRemoved(7);
  await cache.observe({ id: 8 }, { title: 'New', trackId: 'ccccccccccc', trackConfirmed: true });
  h.requests[0].resolve();
  await first;
  await flush();
  h.requests[1]?.resolve();
  await queued;
  await flush();
  assert.deepEqual(h.applied, ['Song', 'closed']);
  assert.equal(trackIdentity.restorableTrackId(await restart().get()), 'ccccccccccc');
});

test('a successor waits for the outgoing post but not an unfinished read on the closed tab', async () => {
  const reading = deferred(), started = deferred();
  const h = harness({ observe: ({ target }) => {
    if (target.tabId === 7 && h.requests.length) {
      started.resolve();
      return reading.promise;
    }
    return [{ result: target.tabId === 7
      ? { observedTrackId: 'aaaaaaaaaaa', observedTitle: 'First', playing: true }
      : { observedTrackId: 'bbbbbbbbbbb', observedTitle: 'Second', playing: false } }];
  } });
  const state = { trackConfirmed: true };
  const outgoing = h.sync('First', state);
  await h.waitForPublication();
  const interrupted = h.sync('First', state);
  await started.promise;
  h.players.onRemoved(7);
  const next = h.sync('Second', state, 8);
  await flush();
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.applied, []);
  h.requests[0].resolve();
  await outgoing;
  await h.waitForPublication();
  assert.deepEqual(h.applied, ['First', 'closed']);
  h.requests[1].resolve();
  await next;
  reading.reject(new Error('tab closed'));
  await interrupted;
  await flush();
  assert.deepEqual(h.applied, ['First', 'closed', 'Second']);
  assert.equal(trackIdentity.restorableTrackId(h.published), 'bbbbbbbbbbb');
});

test('a standalone popup cannot restore a closing tab or overwrite an unpair', async () => {
  const { cache, restart } = localCache();
  const reading = deferred();
  const h = harness({ lastPlayer: cache, paired: false, observe: () => reading.promise });
  const state = { trackId: 'aaaaaaaaaaa', title: 'Song', pageId: 'a'.repeat(36), trackConfirmed: true };
  await cache.observe({ id: 7 }, state);
  const pending = h.sync('Song', state);
  h.players.onRemoved(7);
  h.players.onRemoved(7);
  assert.equal(trackIdentity.restorableTrackId(await cache.get()), '');
  await cache.clear();
  reading.resolve([{ result: { observedTrackId: state.trackId, observedTitle: state.title } }]);
  await pending;
  assert.equal(await cache.get(), null);
  assert.equal(await restart().get(), null);
  assert.deepEqual(h.applied, []);
});

test('a failed publication does not prevent a queued confirmed snapshot from being applied before closure', async () => {
  const h = harness();
  const older = h.sync('older', { trackConfirmed: true });
  await h.waitForPublication();
  const newer = h.sync('newer', { trackConfirmed: true });
  const rejected = assert.rejects(older, /fixture failure/);
  await flush();
  h.players.onRemoved(7);
  h.requests[0].reject(new Error('fixture failure')); await rejected; await h.waitForPublication();
  assert.deepEqual(h.applied, []);
  h.requests[1].resolve(); await newer; await flush();
  assert.deepEqual(h.applied, ['newer', 'closed']);
  assert.equal(h.present, false);
});

test('a snapshot still being observed when its tab closes is never posted', async () => {
  const observation = deferred();
  const h = harness({ observe: () => observation.promise });
  const sync = h.sync('navigating');
  await flush();
  h.players.onRemoved(7); await flush();
  assert.deepEqual(h.applied, []);
  observation.resolve([]); await sync;
  await flush();
  assert.deepEqual(h.applied, ['closed']);
  assert.equal(h.requests.length, 0);
});

test('a restored, paused player title captured before closing is still forwarded and saved', async () => {
  const observation = deferred();
  const h = harness({ observe: () => observation.promise });
  const sync = h.sync('Restored selection', { trackConfirmed: true, playing: false });
  await flush();
  h.players.onRemoved(7);
  assert.equal((await h.lastPlayer.get()).displayOnly, true, 'remove the rating target immediately');
  observation.reject(new Error('tab closed'));
  await h.waitForPublication();
  h.requests[0].resolve(); await sync; await flush();
  assert.deepEqual(h.applied, ['Restored selection', 'closed']);
  const saved = await h.lastPlayer.get();
  assert.equal(saved.title, 'Restored selection');
  assert.equal(trackIdentity.restorableTrackId(saved), '');
});

test('an older confirmed title still being enriched cannot replace a newer selection', async () => {
  const first = deferred();
  let calls = 0;
  const h = harness({ observe: async () => ++calls === 1 ? first.promise : [] });
  const old = h.sync('Prior selection', { trackConfirmed: true });
  await flush();
  const recent = h.sync('Restored selection', { trackConfirmed: true });
  await h.waitForPublication();
  h.requests[0].resolve(); await recent;
  first.resolve([]); await old;
  assert.deepEqual(h.applied, ['Restored selection']);
});

test('the final confirmed selection is applied after an earlier publication in the same tab', async () => {
  const h = harness();
  const old = h.sync('Earlier song', { trackConfirmed: true });
  await h.waitForPublication();
  const recent = h.sync('Final song', { trackConfirmed: true });
  await flush();
  h.players.onRemoved(7);
  assert.equal(h.requests.length, 1, 'a later publication must wait for the request already in flight');
  h.requests[0].resolve(); await old; await h.waitForPublication();
  assert.equal(h.requests.length, 2);
  h.requests[1].resolve(); await recent; await flush();
  assert.deepEqual(h.applied, ['Earlier song', 'Final song', 'closed']);
  assert.equal(h.present, false);
  await h.sync('after-close');
  assert.equal(h.requests.length, 2, 'a closed tab cannot submit another snapshot');
});

test('a MAIN result from a replacement document cannot overwrite control availability', async () => {
  const h = harness({ observe: async () => [{ documentId: 'new', result: { controlIssues: { prev: 'hidden' } } }] });
  const pending = h.players.synchronize('sync', { title: 'Same' }, { tab: { id: 7 }, documentId: 'old', frameId: 0 });
  await flush();
  assert.equal(h.requests.length, 0);
  await pending;
});

test('a URL-less player publishes its validated API ID separately from the title key', async () => {
  for (const observedTrackId of ['aaaaaaaaaaa', 'not-an-id', undefined]) {
    const h = harness({ observe: async () => [{ result: { observedTrackId, observedTitle: 'Visible title' } }] });
    const pending = h.sync('Visible title', { artist: 'Artist', trackId: '', trackConfirmed: true });
    await h.waitForPublication();
    h.requests[0].resolve();
    await pending;
    assert.equal(h.published.playerTrackId, observedTrackId === 'aaaaaaaaaaa' ? observedTrackId : undefined);
    assert.equal(trackIdentity.trackKey(h.published), '["Visible title","Artist"]');
  }
});

test('an API gap withdraws the rating target until both ID and title agree', async () => {
  let observedTrackId;
  const h = harness({ observe: async () => [{ result: { observedTrackId, observedTitle: observedTrackId === 'aaaaaaaaaaa' ? 'Song' : 'Other' } }] });
  for (const [pageId, title, id, expected] of [
    ['one', 'Song', 'aaaaaaaaaaa', 'aaaaaaaaaaa'],
    ['one', 'Song', '', undefined],
    ['one', 'Song', 'bbbbbbbbbbb', undefined],
    ['one', 'Other', '', undefined],
    ['one', 'Other', 'bbbbbbbbbbb', 'bbbbbbbbbbb'],
    ['two', 'Other', '', undefined],
  ]) {
    observedTrackId = id;
    const pending = h.sync(title, { pageId, artist: 'Artist', trackConfirmed: true });
    await h.waitForPublication();
    h.requests.at(-1).resolve();
    await pending;
    assert.equal(h.published.playerTrackId, expected);
  }
});

test('losing URL information cannot turn a known song into a labels-only rating target', async () => {
  let observedTrackId = 'aaaaaaaaaaa';
  const h = harness({ observe: async () => [{ result: { observedTrackId, observedTitle: observedTrackId === 'aaaaaaaaaaa' ? 'Song' : '' } }] });
  for (const [trackId, playlistId, id, expected] of [
    ['aaaaaaaaaaa', 'PLfirst', 'aaaaaaaaaaa', undefined],
    ['', 'PLfirst', '', undefined],
    ['', '', '', undefined],
    ['', 'PLsecond', '', undefined],
    ['', 'PLsecond', 'bbbbbbbbbbb', undefined],
  ]) {
    observedTrackId = id;
    const pending = h.sync('Song', { pageId: 'one', artist: 'Artist', trackConfirmed: true, trackId, playlistId });
    await h.waitForPublication();
    h.requests.at(-1).resolve();
    await pending;
    assert.equal(h.published.playerTrackId, expected);
    assert.equal(h.published.playlistId, playlistId);
  }
});

test('a URL change stays unconfirmed through an API gap, a stale title and a worker restart', async () => {
  const page = {};
  const first = 'aaaaaaaaaaa', next = 'bbbbbbbbbbb';
  let apiId = first;
  const worker = () => harness({ page, observe: async () => [{ result: { observedTrackId: apiId, observedTitle: apiId === first ? 'Original' : 'Next' } }] });
  let h = worker();
  async function check(title, trackId, id, accepted) {
    apiId = id;
    const before = h.requests.length;
    const pending = h.sync(title, { pageId: 'original', trackId, trackConfirmed: true });
    await h.waitForPublication();
    assert.equal(h.requests.length - before, 1);
    h.requests.at(-1).resolve();
    await pending;
    assert.equal(Boolean(h.published.trackEpoch), accepted, [title, trackId, id].join('/'));
    if (!accepted) assert.equal(trackIdentity.knownTrackId(h.published), '');
  }
  await check('Original', first, first, true);
  await check('Original', next, '', false);
  await check('Original', next, next, false);
  h = worker();
  await check('Original', next, '', false);
  await check('Original', next, next, false);
  await check('Next', next, '', false);
  await check('Next', next, next, true);
  assert.equal(h.published.trackId, next);
  const guard = page.original.__MUSIC_DECK_BRIDGE_GUARD__;
  assert.equal(guard.candidate, undefined);
  assert.equal(guard.confirmed.id, next);
});

test('a repeated loading URL stays provisional throughout MAIN reads and a conflict revokes it', async () => {
  const { cache } = localCache();
  let observation;
  const h = harness({ lastPlayer: cache, observe: () => observation.promise });
  const trackId = 'aaaaaaaaaaa';
  const input = { trackId, trackConfirmed: true, playlistId: 'PL1', pageId: 'a'.repeat(36) };
  for (const [api, expectedDuring, observedTitle = 'Song'] of [
    ['', trackId], [trackId, trackId, ''], ['', trackId], ['bbbbbbbbbbb', trackId], ['', ''], [trackId, ''],
  ]) {
    observation = deferred();
    const sync = h.sync('Song', input);
    await flush();
    const during = await cache.get();
    observation.resolve([{ result: { observedTrackId: api, observedTitle } }]);
    await h.waitForPublication();
    h.requests.at(-1).resolve();
    await sync;
    const after = await cache.get();
    assert.equal(during.trackId, expectedDuring);
    assert.equal(trackIdentity.restorableTrackId(during), '');
    const confirmed = api === trackId && !!observedTitle;
    assert.equal(trackIdentity.restorableTrackId(after), confirmed ? trackId : '');
    if (!observedTitle) {
      assert.equal(after.displayOnly, true);
      assert.equal(after.trackId, trackId);
      assert.equal(h.published.trackId, undefined);
    }
    if (api === 'bbbbbbbbbbb') assert.equal(after.trackId, '');
    if (!confirmed) assert.equal(trackIdentity.knownTrackId(h.published), '');
  }
});

test('a failed final snapshot stays bound to its original selection and pairing through retirement', async () => {
  for (const change of ['none', 'selection', 'pairing', 'unpair', 'disputed']) {
    const h = harness({ observe: async () => [{ result: {
      observedTrackId: 'aaaaaaaaaaa', observedTitle: change === 'disputed' ? 'Other' : 'Song',
    } }] });
    const sync = h.sync('Song', { trackConfirmed: true, trackId: 'aaaaaaaaaaa' });
    await h.waitForPublication();
    h.players.onRemoved(7);
    if (change === 'selection') await h.lastPlayer.observe({ id: 8 }, { title: 'Other', trackConfirmed: true });
    if (change === 'pairing') h.pair('next-pair');
    if (change === 'unpair') h.pair(null);
    h.requests[0].reject(Error('lost reply'));
    await assert.rejects(sync, /lost reply/);
    await flush();
    assert.equal(h.closures.length, change === 'unpair' ? 0 : 1);
    const state = h.closures[0]?.state;
    if (change === 'none') assert.equal(trackIdentity.restorableTrackId(state), 'aaaaaaaaaaa');
    else if (change === 'disputed') {
      assert.equal(state.displayOnly, true);
      assert.equal(trackIdentity.restorableTrackId(state), '');
    } else assert.equal(state, undefined);
  }
});

test('only the popup receives a tab hint after successful publication of changed controls', async () => {
  let connect;
  const received = [];
  const runtime = { onConnect: { addListener(fn) { connect = fn; } }, getURL: name => 'chrome-extension://fixture/' + name };
  const h = harness({ runtime });
  assert.equal(typeof connect, 'function');
  let disconnect;
  const popup = { name: 'player-updates', sender: { url: runtime.getURL('popup.html') },
    onDisconnect: { addListener(fn) { disconnect = fn; } }, postMessage: data => received.push(data) };
  connect({ ...popup, sender: { ...popup.sender, tab: { id: 7 } } });
  connect({ ...popup, sender: { url: runtime.getURL('other.html') } });
  connect(popup);
  async function publish(playing, fail = false) {
    const pending = h.sync('Fixture song', { playing });
    await h.waitForPublication();
    const request = h.requests.at(-1);
    if (fail) {
      request.reject(Error('offline'));
      await assert.rejects(pending, /offline/);
    } else {
      request.resolve();
      await pending;
    }
  }
  await publish(false, true);
  assert.deepEqual(received, []);
  await publish(false);
  await publish(false);
  await publish(true);
  assert.deepEqual(received, [7, 7]);
  disconnect();
  await publish(false);
  assert.deepEqual(received, [7, 7]);
});
