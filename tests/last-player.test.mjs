import test from 'node:test';
import trackMemory from '../chrome-extension/background/track-memory.js';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import artwork from '../chrome-extension/artwork-policy.js';
import trackIdentity from '../chrome-extension/track-identity.js';
import playerFields from '../chrome-extension/player-fields.js';
import playerPriority from '../chrome-extension/player-priority.js';
import playerState from '../streamdeck/src/domain/player-state.cjs';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../chrome-extension/background/last-player.js', import.meta.url), 'utf8');
const track = (id, title, fields = {}) => ({ trackId: id.repeat(11), title, artist: 'Artist', trackConfirmed: true, ...fields });

function openCache(storage, now = Date.now) {
  const context = vm.createContext({ MusicDeckArtworkPolicy: artwork, MusicDeckTrackMemory: trackMemory, MusicDeckTrackIdentity: trackIdentity,
    MusicDeckPlayerPriority: playerPriority, MusicDeckPlayerFields: playerFields });
  vm.runInContext(source, context);
  const store = { get: async () => ({}), ...storage };
  return context.MusicDeckLastPlayer.create({ storage: store, ready: Promise.resolve(), now });
}

test('Chrome and Stream Deck keep the same title and artist key when no video ID is available', async () => {
  const prefix = 'a'.repeat(179);
  const state = { title: `${prefix} next`, artist: '  Artist\u0000Name  ', trackId: 'invalid', trackConfirmed: true };
  const expected = JSON.stringify([`${prefix} `, 'Artist Name']);
  const lastTrack = openCache({ async set() {} });
  await lastTrack.observe({ id: 1 }, state);
  assert.equal((await lastTrack.get()).key, expected);
  assert.equal(playerState.trackKey(playerState.normalizeState(state)), expected);
});

test('the extension and Deck agree on controls while distinguishing missing volume from zero', async () => {
  for (const [fields, expected] of [
    [{ volume: 0, rating: 'LIKE', repeatMode: 'ONE', shuffleEnabled: false }, [0, 'LIKE', 'ONE', false]],
    [{ volume: 102, rating: 'DISLIKE', repeatMode: 'NONE', shuffleEnabled: true }, [100, 'DISLIKE', 'NONE', true]],
    [{ volume: 26.6, rating: 'INDIFFERENT', repeatMode: 'ALL' }, [27, 'INDIFFERENT', 'ALL', null]],
    [{ volume: -1 }, [0, null, null, null]],
    [{ volume: null }, [null, null, null, null]],
    [{ volume: 65, controlIssues: { volume: 'ambiguous' } }, [null, null, null, null]],
    [{ volume: 0, controlIssues: { volume: 'hidden' } }, [null, null, null, null]],
    [{ volume: 7, controlIssues: { volume: 'missing' } }, [null, null, null, null]],
    [{ volume: 0, controlIssues: { volume: 'disabled' } }, [0, null, null, null]],
    [{}, [null, null, null, null]],
    [{ volume: '42', rating: 'like', repeatMode: 'all', shuffleEnabled: 1 }, [null, null, null, null]],
  ]) {
    const state = track('a', 'Track', fields);
    const cache = openCache({ async set() {} });
    await cache.observe({ id: 1 }, state);
    const saved = await cache.get();
    const deck = playerState.normalizeState(state);
    assert.deepEqual([saved.volume, saved.rating, saved.repeatMode, saved.shuffleEnabled], expected);
    assert.deepEqual([deck.volume, deck.volumeReported], [expected[0], expected[0] !== null]);
    assert.deepEqual([deck.rating, deck.repeatMode, deck.shuffleEnabled], expected.slice(1));
  }
});

test('a layout change between the DOM and MAIN reads cannot corrupt saved volume', async () => {
  const cache = openCache({ async set() {} });
  const song = track('a', 'Song', { volume: 27 });
  await cache.observe({ id: 1 }, song);
  for (const volume of ['hidden', 'ambiguous', 'missing']) {
    const merged = trackIdentity.mergePlaybackObservation({ ...song, volume: 65 }, { controlIssues: { volume } });
    assert.equal(merged.volume, null);
    await cache.observe({ id: 1 }, merged);
    assert.equal((await cache.get()).volume, 27);
  }
});

test('Chrome stores one selected track before playback and restores it in a fresh extension worker', async () => {
  let saved = {}, time = 0, writes = 0;
  const storage = { get: async () => saved, async set(data) { saved = data; writes++; }, async remove() { saved = {}; } };
  const open = () => openCache(storage, () => ++time);
  const cache = open();
  await cache.observe({ id: 1 }, track('a', 'Previous song', { playing: true, rating: 'LIKE' }));
  await cache.observe({ id: 2 }, track('b', 'Imported playlist song', { standalone: true, volume: 0, shuffleEnabled: false }));
  await cache.observe({ id: 1 }, track('a', 'Previous song', { playing: true }));
  cache.remove(2);
  cache.remove(1);
  assert.equal(writes, 2);
  assert.deepEqual(Object.keys(saved), ['lastTrack']);
  const restored = open();
  assert.equal((await restored.get()).title, 'Imported playlist song');
  assert.equal((await restored.get()).rating, null, 'a previous song’s rating does not carry over');
  assert.equal((await restored.get()).volume, 0);
  assert.equal((await restored.get()).shuffleEnabled, false);
  await restored.clear();
  assert.equal(await open().get(), null);
});

test('a missing slider after worker restart preserves only the same song’s last percentage', async () => {
  let saved = {};
  const storage = { get: async () => saved, async set(data) { saved = data; } };
  const song = track('a', 'Restored song');
  const missing = { volume: null, controlIssues: { volume: 'missing' } };
  await openCache(storage).observe({ id: 1 }, { ...song, volume: 27 });
  const fresh = openCache(storage);
  await fresh.observe({ id: 1 }, { ...song, volume: null }, true);
  await fresh.observe({ id: 1 }, { ...song, ...missing });
  assert.equal((await openCache(storage).get()).volume, 27);
  await fresh.observe({ id: 1 }, { ...song, volume: 0 });
  assert.equal((await openCache(storage).get()).volume, 0);
  await openCache(storage).observe({ id: 1 }, track('b', 'Next song', missing));
  assert.equal((await openCache(storage).get()).volume, null);
});

test('a pending volume restore cannot overwrite a newer reading or undo a clear', async () => {
  for (const clear of [false, true]) {
    const song = track('a', 'Song');
    let saved = { lastTrack: { ...song, volume: 27 } };
    const read = Promise.withResolvers();
    const cache = openCache({
      get: () => read.promise, async set(data) { saved = data; }, async remove() { saved = {}; },
    });
    const pending = cache.observe({ id: 1 }, { ...song, volume: null }, true);
    const next = clear ? cache.clear() : cache.observe({ id: 1 }, { ...song, volume: 0 });
    read.resolve({ lastTrack: { ...song, volume: 27 } });
    await Promise.all([pending, next]);
    assert.equal(saved.lastTrack?.volume, clear ? undefined : 0);
    assert.equal((await cache.get())?.volume, clear ? undefined : 0);
  }
});

test('a failed first read cannot erase the saved volume before the slider mounts', async () => {
  const song = track('a', 'Song');
  let saved = {}, reads = 0;
  const storage = {
    async get() {
      if (++reads === 1) throw Error('Read failed');
      return saved;
    },
    async set(data) { saved = data; },
  };
  await openCache(storage).observe({ id: 1 }, { ...song, volume: 27 });
  const worker = openCache(storage);
  await worker.observe({ id: 1 }, { ...song, volume: null }, true);
  assert.equal(saved.lastTrack.volume, 27);
  assert.equal(reads, 2);
  await worker.observe({ id: 1 }, { ...song, controlIssues: { volume: 'missing' }, repeatMode: 'ONE' });
  assert.equal((await worker.get()).volume, 27);
  assert.equal(saved.lastTrack.repeatMode, 'ONE');
  assert.equal((await openCache(storage).get()).volume, 27);
});

test('persistent read errors defer incomplete writes and a later observation retries', async () => {
  const song = track('a', 'Song');
  let saved = { lastTrack: { ...song, volume: 27 } }, offline = true, writes = 0;
  const cache = openCache({
    async get() {
      if (offline) throw Error('Storage unavailable');
      return saved;
    },
    async set(data) { saved = data; writes++; },
  });
  await cache.observe({ id: 1 }, song, true);
  await cache.observe({ id: 1 }, song);
  assert.equal(writes, 0);
  assert.equal(saved.lastTrack.volume, 27);
  offline = false;
  await cache.observe({ id: 1 }, { ...song, rating: 'LIKE' });
  assert.equal(saved.lastTrack.volume, 27);
  assert.equal(saved.lastTrack.rating, 'LIKE');
  await cache.observe({ id: 1 }, { ...song, volume: 0 });
  assert.equal(saved.lastTrack.volume, 0);
});

test('a delayed retry yields to a new percentage, a different song or a clear', async () => {
  for (const action of ['zero', 'next', 'clear']) {
    const song = track('a', 'Song');
    const retry = Promise.withResolvers();
    let reads = 0, saved = { lastTrack: { ...song, volume: 27 } };
    const cache = openCache({
      async get() {
        if (++reads === 1) throw Error('Read failed');
        return retry.promise;
      },
      async set(data) { saved = data; },
      async remove() { saved = {}; },
    });
    const pending = cache.observe({ id: 1 }, song, true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads, 2);
    if (action === 'clear') await cache.clear();
    else if (action === 'next') await cache.observe({ id: 1 }, track('b', 'Next', { volume: 50 }));
    else await cache.observe({ id: 1 }, { ...song, volume: 0 });
    retry.resolve({ lastTrack: { ...song, volume: 27 } });
    await pending;
    const expected = { clear: undefined, next: 50, zero: 0 }[action];
    assert.equal(saved.lastTrack?.volume, expected);
    assert.equal((await cache.get())?.volume, expected);
  }
});

test('a transient read failure is retried by the same worker', async () => {
  let reads = 0;
  const cache = openCache({ async get() {
    if (++reads === 1) throw Error('Read failed');
    return { lastTrack: track('a', 'Stored song') };
  } });
  assert.equal(await cache.get(), null);
  assert.equal((await cache.get())?.title, 'Stored song');
  assert.equal(reads, 2);
});

test('a repeated provisional observation can save the new selected player after a prior tab closes', async () => {
  let saved = {}, writes = 0, time = 0;
  const storage = { get: async () => saved, async set(data) { saved = data; writes++; } };
  const cache = openCache(storage, () => ++time);
  const previous = track('a', 'Playing song', { playing: true });
  const restored = track('b', 'Restored song');
  await cache.observe({ id: 1 }, previous);
  await cache.observe({ id: 2 }, restored, true);
  await cache.observe({ id: 2 }, { ...restored, repeatMode: 'ONE', volume: 25 });
  assert.equal((await cache.get()).title, previous.title);

  cache.remove(1);
  await cache.observe({ id: 2 }, { ...restored, volume: 0 }, true);
  await cache.observe({ id: 2 }, restored, true);
  const { title, repeatMode, volume } = await openCache(storage).get();
  assert.deepEqual({ title, repeatMode, volume }, { title: restored.title, repeatMode: 'ONE', volume: 25 });
  assert.equal(writes, 2);
});

test('Chrome retains the foreground track through alternating background observations', async () => {
  const writes = [];
  const cache = openCache({ async set({ lastTrack }) { writes.push(lastTrack.title); } });
  const a = track('a', 'First song');
  const b = track('b', 'Second song');
  await cache.observe({ id: 1 }, a, false, { tabId: 1, observedAt: 1 });
  await cache.observe({ id: 2 }, b, false, { tabId: 1, observedAt: 2 });
  await cache.observe({ id: 2 }, b, false, { tabId: 2, observedAt: 4 });
  await cache.observe({ id: 1 }, a, false, { tabId: 1, observedAt: 3 });
  await cache.observe({ id: 1 }, a, true);
  await cache.observe({ id: 2 }, b, false, { tabId: null, observedAt: 5 });
  await cache.observe({ id: 1 }, a, false);
  assert.equal((await cache.get()).title, b.title);
  assert.deepEqual(writes, [a.title, b.title]);
});

test('clearing waits for removal and can be retried after a storage failure', async () => {
  let record = { lastTrack: track('a', 'Stored song') }, attempts = 0;
  const storage = { get: async () => record, async remove() {
    if (++attempts === 1) throw Error('Remove failed');
    record = {};
  } };
  const cache = openCache(storage);
  await assert.rejects(cache.clear(), /Remove failed/);
  assert.equal(await cache.get(), null);
  assert.equal((await openCache(storage).get()).title, 'Stored song');
  await cache.clear();
  assert.equal(await openCache(storage).get(), null);
});

test('clearing separates an in-flight write from a later standalone observation', async () => {
  const events = [];
  let started, release;
  const writing = new Promise(resolve => { started = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  const cache = openCache({ async set({ lastTrack }) {
    events.push(lastTrack.title);
    if (events.length === 1) { started(); await blocked; }
  }, async remove() { events.push('removed'); } });
  const first = cache.observe({ id: 1 }, track('a', 'Earlier song'));
  await writing;
  const clear = cache.clear();
  const next = cache.observe({ id: 2 }, track('b', 'Standalone song'));
  release();
  await Promise.all([first, clear, next]);
  assert.deepEqual(events, ['Earlier song', 'removed', 'Standalone song']);
});

test('saved queue state stays with its playlist even for the same song', async () => {
  const cache = openCache({ async set() {} });
  await cache.observe({ id: 1 }, track('a', 'Same', { playlistId: 'PLfirst', shuffleEnabled: true, repeatMode: 'ONE' }));
  assert.equal((await cache.get()).playlistId, 'PLfirst');
  await cache.observe({ id: 1 }, track('a', 'Same', { playlistId: 'PLsecond' }));
  const next = await cache.get();
  assert.equal(next.playlistId, 'PLsecond');
  assert.equal(next.repeatMode, null);
  assert.equal(next.shuffleEnabled, null);
});

test('a temporary API gap preserves the saved ID without transferring it to a different title', async () => {
  let data = {};
  const storage = { get: async () => data, set: async entry => { data = entry; } };
  const cache = openCache(storage);
  const labels = track('', 'Same', { volume: 17, pageId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' });
  await cache.observe({ id: 1 }, { ...labels, playerTrackId: 'aaaaaaaaaaa' });
  await cache.observe({ id: 1 }, labels);
  assert.equal((await cache.get()).playerTrackId, 'aaaaaaaaaaa');
  const restarted = openCache(storage);
  await restarted.observe({ id: 1 }, labels, true);
  assert.equal((await restarted.get()).playerTrackId, 'aaaaaaaaaaa');
  await restarted.observe({ id: 1 }, { ...labels, title: 'Different' });
  assert.equal((await restarted.get()).playerTrackId, undefined);
});

test('matching labels cannot import an ID from another tab, document or a previous worker', async () => {
  for (const change of ['tab', 'page', 'restart']) {
    let data = {};
    const storage = { get: async () => data, set: async value => { data = value; } };
    let cache = openCache(storage);
    const first = { pageId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', playlistId: 'PLfirst' };
    await cache.observe({ id: 1 }, track('a', 'Same', first));
    if (change === 'tab') cache.remove(1);
    if (change === 'restart') cache = openCache(storage);
    const second = track('', 'Same', { pageId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', playlistId: 'PLsecond' });
    await cache.observe({ id: change === 'tab' ? 2 : 1 }, second);
    const saved = await cache.get();
    assert.equal(saved.playlistId, 'PLsecond');
    assert.equal(saved.playerTrackId, undefined, change);
  }
});

test('a restarted worker can constrain a first read only on the original page', async () => {
  const page = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const cache = openCache({ get: async () => ({ lastTrack: track('a', 'Same', { pageId: page }) }) });
  const memory = cache.identities;
  const state = track('', 'Same', { pageId: page });
  const restored = await memory.observe(1, 'doc', state, memory.begin());
  assert.equal(restored.playerTrackId, undefined);
  assert.equal(restored.displayOnly, true);
  const changed = await memory.observe(1, 'doc', state, memory.begin(), { observedTrackId: 'bbbbbbbbbbb' });
  assert.equal(changed.displayOnly, true);
  assert.equal(trackIdentity.restorableTrackId(restored), '');
  assert.equal((await memory.observe(2, 'other', { ...state, pageId: 'other' }, memory.begin())).playerTrackId, undefined);
  const late = memory.begin();
  await memory.observe(1, 'doc', track('b', 'Same', { pageId: page }), memory.begin(),
    { observedTrackId: 'bbbbbbbbbbb', observedTitle: 'Same' });
  await memory.observe(1, 'doc', track('a', 'Same', { pageId: page }), late);
  assert.equal((await memory.observe(1, 'doc', state, memory.begin(), { observedTrackId: 'bbbbbbbbbbb' })).playerTrackId, 'bbbbbbbbbbb');
});

test('a provisional URL cannot authorize restoration before the player check finishes', async () => {
  let data = {};
  const storage = { get: async () => data, set: async value => { data = value; } };
  const cache = openCache(storage);
  await cache.observe({ id: 1 }, track('a', 'A'));
  await cache.observe({ id: 1 }, track('b', 'A'), true);
  assert.equal(trackIdentity.restorableTrackId(await openCache(storage).get()), '');
  await cache.observe({ id: 1 }, track('b', 'B'));
  assert.equal(trackIdentity.restorableTrackId(await openCache(storage).get()), 'bbbbbbbbbbb');
});

test('an unchanged title requires API corroboration on a new URL and cannot leak across documents', async () => {
  const memory = trackMemory.create();
  const read = (doc, song, title) => memory.observe(1, doc, track(song, 'Shared title'), memory.begin(),
    { observedTrackId: song.repeat(11), observedTitle: title });
  assert.equal((await read('one', 'a', 'Shared title')).trackId, 'aaaaaaaaaaa');
  assert.equal((await read('one', 'b')).displayOnly, true);
  assert.equal((await read('one', 'b', 'Unrelated title')).displayOnly, true);
  const sameTitle = await read('one', 'b', 'Shared title');
  assert.equal(sameTitle.trackId, 'bbbbbbbbbbb');
  assert.equal(Object.hasOwn(sameTitle, 'observedTitle'), false);
  assert.equal((await read('one', 'c')).displayOnly, true);
  assert.equal((await read('two', 'b')).displayOnly, true);
  assert.equal((await read('two', 'c')).displayOnly, true);
  assert.equal((await read('two', 'c', 'Shared title')).trackId, 'ccccccccccc');
});

test('the popup cache stores startup queue observations separately from a conflicting song', async () => {
  const cache = openCache({ async set() {} });
  const input = { title: 'Loading', trackConfirmed: true, displayOnly: true, playlistId: 'PL1',
    repeatMode: 'ALL', shuffleEnabled: false, rating: 'LIKE' };
  for (const queueOnly of [true, false]) {
    await cache.observe({ id: 1 }, { ...input, queueOnly });
    const saved = await cache.get();
    assert.equal(trackIdentity.restorableTrackId(saved), '');
    assert.equal(saved.playlistId, undefined);
    assert.equal(saved.rating, null);
    assert.equal(saved.repeatMode, queueOnly ? 'ALL' : null);
    assert.equal(saved.shuffleEnabled, queueOnly ? false : null);
  }
});

test('an API-only provisional read is display-only until confirmed and preserves an unchanged confirmed record', async () => {
  const cache = openCache({ async set() {} });
  const song = track('', 'Song', { pageId: 'a'.repeat(36), playlistId: 'PLsame', rating: 'LIKE', shuffleEnabled: true });
  await cache.observe({ id: 1 }, song, true);
  const waiting = await cache.get();
  assert.equal(waiting.displayOnly, true);
  assert.equal(waiting.playlistId, undefined);
  assert.equal(waiting.rating, null);
  await cache.observe({ id: 1 }, { ...song, playerTrackId: 'aaaaaaaaaaa' });
  await cache.observe({ id: 1 }, song, true);
  const confirmed = await cache.get();
  assert.equal(trackIdentity.restorableTrackId(confirmed), 'aaaaaaaaaaa');
  assert.equal(confirmed.playlistId, 'PLsame');
  assert.equal(confirmed.shuffleEnabled, true);
});
