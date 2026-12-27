import test from 'node:test';
import trackMemory from '../chrome-extension/background/track-memory.js';
import assert from 'node:assert/strict';
import tracks from '../chrome-extension/track-identity.js';
import policy from '../chrome-extension/command-policy.js';

const id = x => x.repeat(11);
function guardResult(record, written) {
  if (written) return [{ result: { saved: true } }];
  return [{ result: { record: structuredClone(record ?? null) } }];
}
function documentReader() {
  const memory = trackMemory.create();
  return (title, url, api, apiTitle, revision = memory.begin()) => memory.observe(1, 'document',
    { title, artist: 'Artist', trackId: id(url), trackConfirmed: Boolean(title), rating: 'LIKE', volume: 37,
      playlistId: 'PL1', playing: true }, revision, { observedTrackId: id(api), observedTitle: apiTitle });
}
function blocked(state) {
  assert.ok(state?.displayOnly, JSON.stringify(state));
  assert.equal(tracks.knownTrackId(state), '');
  assert.equal(tracks.restorableTrackId(state), '');
  assert.equal(state.rating, null);
  assert.equal(state.trackEpoch, undefined);
  assert.equal(state.volume, 37);
  assert.equal(state.playing, true);
}
function confirmed(state, song) {
  assert.equal(state?.title, song);
  assert.equal(tracks.knownTrackId(state), id(song));
  assert.equal(tracks.restorableTrackId(state), id(song));
  assert.equal(state.rating, 'LIKE');
  assert.ok(state.trackEpoch);
}
function orders(fields) {
  if (!fields) return [''];
  return [...new Set(fields)].flatMap(key => orders(fields.replace(key, '')).map(rest => key + rest));
}

test('a renderer without buttons needs agreement on the song and rating and cannot override a lock', async () => {
  const memory = trackMemory.create();
  const snapshot = { title: 'a', trackId: id('a'), rating: null, rendererRating: 'LIKE',
    controlIssues: { like: 'missing', dislike: 'missing' } };
  async function read(handlerRating, song = 'a', issues = snapshot.controlIssues) {
    const result = await memory.observe(1, 'document', { ...snapshot, controlIssues: issues }, memory.begin(), {
      observedTrackId: id(song), observedTitle: song, handlerRating, controlIssues: { volume: 'hidden' },
    });
    assert.equal('rendererRating' in result || 'handlerRating' in result, false);
    return result;
  }
  const enabled = await read('LIKE');
  confirmed(enabled, 'a');
  assert.deepEqual(enabled.controlIssues, { volume: 'hidden' });
  for (const candidate of [undefined, 'DISLIKE']) {
    const state = await read(candidate);
    assert.equal(state.rating, null);
    assert.equal(state.controlIssues.like, 'missing');
  }
  const locked = await read('LIKE', 'a', { like: 'disabled', dislike: 'missing' });
  assert.equal(locked.rating, null);
  assert.equal(locked.controlIssues.like, 'disabled');
  const changed = await read('LIKE', 'b');
  assert.equal(changed.rating, null);
  assert.equal(changed.displayOnly, true);
});

// T = player bar title, U = watch URL, I = player ID. Exercise every
// ordering and every subset of IDs for which the API supplies a title.
for (const [fields, count] of [['TUI', 6], ['TI', 2], ['TTUUII', 90], ['TTII', 6]]) {
  test(`song confirmation through all ${count} update orders for ${fields}`, async () => {
    const sequences = orders(fields);
    assert.equal(sequences.length, count);
    const songs = fields.startsWith('TT') ? 'abc' : 'ab';
    for (let mask = 0; mask < 2 ** songs.length; mask++) {
      const titles = [...songs].filter((_, index) => mask & (1 << index)).join('');
      for (const order of sequences) {
        const read = documentReader();
        const values = { T: 'a', U: fields.includes('U') ? 'a' : '', I: 'a' };
        for (const field of ['', ...order]) {
          if (field) values[field] = values[field] === 'a' ? 'b' : 'c';
          const { T, U, I } = values;
          const aligned = titles.includes(I) && T === I && (!U || U === I);
          let epoch;
          for (let retry = 0; retry < (songs.length === 2 ? 5 : 2); retry++) {
            const state = await read(T, U, I, titles.includes(I) ? I : undefined);
            assert.equal(!!state.trackEpoch, aligned, JSON.stringify({ order, titles, values }));
            if (aligned) confirmed(state, I);
            else blocked(state);
            if (retry) assert.equal(state.trackEpoch, epoch, 'unchanged evidence keeps the same selection');
            epoch = state.trackEpoch;
          }
        }
      }
    }
  });
}

test('superseded candidates, missing IDs and cancellations cannot authorize old ratings', async () => {
  const read = documentReader();
  const original = await read('a', 'a', 'a', 'a');
  blocked(await read('a', 'b', 'a', 'a'));
  blocked(await read('b', 'c', 'c', 'c'));
  blocked(await read('b', 'c', '', ''));
  confirmed(await read('c', 'c', 'c', 'c'), 'c');
  blocked(await read('c', 'a', '', ''));
  const returned = await read('a', 'a', 'a', 'a');
  confirmed(returned, 'a');
  assert.equal(policy.matchesTarget('like', original, returned), false);
  blocked(await read('a', 'b', 'a', 'a'));
  const canceled = await read('a', 'a', 'a', 'a');
  confirmed(canceled, 'a');
  assert.notEqual(returned.trackEpoch, canceled.trackEpoch);
});

test('a document without confirmed evidence cannot promote an ID on repeated reads', async () => {
  const read = documentReader();
  blocked(await read('b', 'a', 'a', 'a'));
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  for (let i = 0; i < 100; i++) blocked(await read('a', '', 'b'));
  blocked(await read('b', '', 'b'));
  confirmed(await read('b', '', 'b', 'b'), 'b');
});

test('a late read cannot return an older binding to the caller or overwrite the new one', async () => {
  const read = documentReader();
  const next = await read('b', 'b', 'b', 'b', 4);
  assert.equal(await read('a', 'a', 'a', 'a', 3), null);
  assert.equal((await read('b', 'b', 'b', 'b', 5)).trackEpoch, next.trackEpoch);
});

test('a missing API title cannot erase a contradiction in a rapid transition', async () => {
  const read = documentReader();
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  blocked(await read('b', 'c', 'c', 'c'));
  blocked(await read('b', 'c', ''));
  blocked(await read('b', 'c', 'c'));
  confirmed(await read('c', 'c', 'c'), 'c');
});

test('an unverified initial watch URL and Media Session alone never authorize a rating', async () => {
  const read = documentReader();
  blocked(await read('a', 'a', ''));
  const memory = trackMemory.create();
  const state = await memory.observe(1, 'doc', { title: 'a', trackConfirmed: false, trackId: id('a') },
    memory.begin(), { observedTrackId: id('a') });
  assert.equal(tracks.restorableTrackId(state), '');
  assert.equal(state.rating, null);
});

test('a delayed page guard cannot overwrite a newer worker decision during suspension', async () => {
  let guard, release;
  const started = Promise.withResolvers();
  const held = new Promise(resolve => { release = resolve; });
  let writes = 0;
  const scripting = { async executeScript({ args: [, record] }) {
    if (record) {
      if (++writes === 1) {
        started.resolve();
        await held;
      }
      guard = record;
    }
    return guardResult(guard, record);
  } };
  const memory = trackMemory.create(scripting);
  const read = (title, song) => memory.observe(1, 'doc', { pageId: 'page', title, trackId: id(song) },
    memory.begin(), { observedTrackId: id(song), observedTitle: song });
  const first = read('a', 'a');
  await started.promise;
  const second = read('b', 'a');
  release();
  assert.equal(await first, null);
  assert.equal((await second).displayOnly, true);
  assert.equal(guard.phase, 'conflicted');
  memory.clear();
  assert.equal((await read('b', 'a')).displayOnly, true);
  assert.equal((await read('b', 'b')).trackId, id('b'));
});

test('only an unopposed startup URL may keep an existing restore waiting', async () => {
  const memory = trackMemory.create();
  const read = api => memory.observe(1, 'doc', { title: 'a', trackId: id('a') },
    memory.begin(), { observedTrackId: id(api) });
  assert.equal((await read('')).displayOnly, true);
  assert.equal(memory.loadingUrl(1, 'doc'), id('a'));
  assert.equal(memory.loadingUrl(1, 'other'), '');
  await read('b');
  assert.equal(memory.loadingUrl(1, 'doc'), '');
  await read('');
  assert.equal(memory.loadingUrl(1, 'doc'), '');
  await read('a');
  assert.equal(memory.loadingUrl(1, 'doc'), '');
});

test('a title conflict follows the API ID through URL loss, worker suspension and repeated gaps', async () => {
  for (const url of ['', 'b', 'c']) {
    let page;
    const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
      if (record) page = structuredClone(record);
      return guardResult(page, record);
    } });
    const read = (title, url, api, observedTitle) => memory.observe(1, 'doc', {
      pageId: 'page', title, trackId: id(url), rating: 'LIKE', volume: 37, playing: true,
    }, memory.begin(), { observedTrackId: id(api), observedTitle });
    confirmed(await read('a', 'a', 'a', 'a'), 'a');
    blocked(await read('b', 'c', 'c', 'c'));
    blocked(await read('b', url, ''));
    memory.clear();
    blocked(await read('', '', ''));
    blocked(await read('b', 'c', 'c'));
    confirmed(await read('c', 'c', 'c'), 'c');
  }
});

test('a conflict never transfers its API title to a different song', async () => {
  const read = documentReader();
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  blocked(await read('b', 'c', 'c', 'c'));
  blocked(await read('b', '', ''));
  blocked(await read('b', 'b', 'b'));
  confirmed(await read('b', 'b', 'b', 'b'), 'b');
});

test('a different API ID cannot erase a title conflict or poison the recovered song', async () => {
  for (const intermediate of ['a', 'd']) for (const withTitle of [true, false]) {
    const read = documentReader();
    confirmed(await read('a', 'a', 'a', 'a'), 'a');
    blocked(await read('b', 'c', 'c', 'c'));
    blocked(await read('b', 'c', intermediate, withTitle ? intermediate : undefined));
    blocked(await read('b', '', ''));
    for (let i = 0; i < 100; i++) blocked(await read('b', 'c', 'c'));
    const recovered = await read('c', 'c', 'c');
    confirmed(recovered, 'c');
    for (let i = 0; i < 100; i++) {
      assert.equal((await read('c', 'c', 'c')).trackEpoch, recovered.trackEpoch);
    }
  }
});

test('independent API titles survive a confirmed detour, and new direct evidence replaces only its own title', async () => {
  const read = documentReader();
  confirmed(await read('a', '', 'a', 'a'), 'a');
  blocked(await read('b', '', 'c', 'c'));
  blocked(await read('b', '', 'd', 'd'));
  confirmed(await read('a', '', 'a'), 'a');
  blocked(await read('b', '', 'c'));
  blocked(await read('b', '', 'd'));
  const renamed = await read('b', '', 'c', 'b');
  assert.equal(tracks.knownTrackId(renamed), id('c'));
  assert.equal((await read('b', '', 'c')).trackEpoch, renamed.trackEpoch);
  blocked(await read('c', '', 'd'));
  confirmed(await read('d', '', 'd'), 'd');
});

test('title evidence survives a worker restart but stays in its own document', async () => {
  const pages = new Map();
  const memory = trackMemory.create({ async executeScript({ args: [page, record] }) {
    if (record) pages.set(page, structuredClone(record));
    return guardResult(pages.get(page), record);
  } });
  const read = (page, title, api, observedTitle) => memory.observe(1, page, {
    pageId: page, title, trackId: id('c'), rating: 'LIKE', volume: 37, playing: true,
  }, memory.begin(), { observedTrackId: id(api), observedTitle });
  blocked(await read('one', 'b', 'c', 'c'));
  blocked(await read('one', 'b', 'd', 'd'));
  memory.clear();
  blocked(await read('one', 'b', 'c'));
  blocked(await read('two', 'b', 'c'));
  assert.equal(tracks.knownTrackId(await read('two', 'b', 'c', 'b')), id('c'));
  blocked(await read('one', 'b', 'c'));
  confirmed(await read('one', 'c', 'c'), 'c');
});

test('overflow during a conflict cannot authorize an evicted song, and evidence stays off the wire', async () => {
  let guard;
  const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
    if (record) guard = structuredClone(record);
    return guardResult(guard, record);
  } });
  const read = async (title, api, observedTitle) => {
    const state = await memory.observe(1, 'doc', { pageId: 'page', title, trackId: id(api),
      rating: 'LIKE', volume: 37, playing: true }, memory.begin(), { observedTrackId: id(api), observedTitle });
    assert.equal(Object.hasOwn(state, 'titlesById'), false);
    assert.equal(Object.hasOwn(state, 'observedTitle'), false);
    return state;
  };
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  for (const song of 'cdefghijkl') blocked(await read('b', song, song));
  assert.equal(guard.titlesById.length, 8);
  assert.equal(guard.titlesById.some(entry => entry.id === id('c')), false);
  memory.clear();
  confirmed(await read('l', 'l'), 'l');
  blocked(await read('b', 'c'));
  confirmed(await read('c', 'c', 'c'), 'c');
  confirmed(await read('m', 'm', 'm'), 'm');
});

test('late and blank API titles cannot rewrite a newer ID-specific correction', async () => {
  const read = documentReader();
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  blocked(await read('b', 'c', 'c', 'old'));
  blocked(await read('b', 'c', 'c', 'c', 4));
  assert.equal(await read('b', 'c', 'c', 'b', 3), null);
  blocked(await read('b', 'c', 'c', '  ', 5));
  confirmed(await read('c', 'c', 'c', undefined, 6), 'c');
});

test('confirmed songs cannot erase a pending conflict at the title history limit', async () => {
  for (const fill of ['efghij', 'efghijk']) {
    const read = documentReader();
    confirmed(await read('c', 'c', 'c', 'c'), 'c');
    for (const song of fill) confirmed(await read(song, song, song, song), song);
    blocked(await read('b', 'c', 'c'));
    confirmed(await read('d', 'd', 'd', 'd'), 'd');
    blocked(await read('b', 'c', 'c'));
    for (const song of 'lmnopqrst') confirmed(await read(song, song, song, song), song);
    blocked(await read('b', 'c', 'c'));
    confirmed(await read('c', 'c', 'c'), 'c');
  }
});

test('an overflowed conflict requires its own evidence after another song recovers', async () => {
  const read = documentReader();
  for (const song of 'cdefghijkl') blocked(await read('b', song, song, song));
  confirmed(await read('l', 'l', 'l'), 'l');
  confirmed(await read('m', 'm', 'm', 'm'), 'm');
  blocked(await read('b', 'c', 'c'));
  confirmed(await read('c', 'c', 'c', 'c'), 'c');
  blocked(await read('b', 'd', 'd'));
  confirmed(await read('d', 'd', 'd', 'd'), 'd');
});

test('failed page reads cannot overwrite disputed titles after a restart or a document switch', async () => {
  for (const restart of [true, false]) for (const failure of ['throw', 'empty', 'error', 'missing', 'mismatch']) {
    const pages = new Map();
    let fail = false, writes = 0;
    const memory = trackMemory.create({ async executeScript({ args: [page, record] }) {
      if (record) {
        writes++;
        pages.set(page, structuredClone(record));
      } else if (fail) {
        if (failure === 'throw') throw new Error('injection failed');
        if (failure === 'empty') return [];
        if (failure === 'error') return [{ error: 'failed' }];
        if (failure === 'missing') return [{}];
        return [{ result: null }];
      }
      return guardResult(pages.get(page), record);
    } });
    const read = (page, title, api, observedTitle) => memory.observe(1, page, {
      pageId: page, title, trackId: id(api), rating: 'LIKE', volume: 37, playing: true,
    }, memory.begin(), { observedTrackId: id(api), observedTitle });
    blocked(await read('one', 'b', 'c', 'c'));
    if (restart) memory.clear();
    else confirmed(await read('two', 'd', 'd', 'd'), 'd');
    const before = writes;
    fail = true;
    blocked(await read('one', 'b', 'c'));
    blocked(await read('one', 'b', 'c'));
    assert.equal(writes, before);
    fail = false;
    blocked(await read('one', 'b', 'c'));
    confirmed(await read('one', 'c', 'c'), 'c');
  }
});

test('a hidden rating constrains retries only within the same confirmed selection', async () => {
  let stored;
  const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
    if (record) stored = record;
    return guardResult(stored, record);
  } });
  const observe = (song, rating) => memory.observe(1, 'doc', {
    pageId: 'page', title: 'Same title', trackId: id(song), rating,
  }, memory.begin(), { observedTrackId: id(song), observedTitle: 'Same title' });
  const first = await observe('a', 'LIKE');
  const hidden = await observe('a', null);
  assert.equal(hidden.rating, null);
  assert.equal(hidden.trackEpoch, first.trackEpoch);
  assert.equal(stored.lastRating, 'LIKE');
  const next = await observe('b', null);
  assert.notEqual(next.trackEpoch, first.trackEpoch);
  assert.equal(stored.lastRating, undefined);
  await observe('a', null);
  assert.equal(stored.lastRating, undefined);
});

test('a failed newer guard read still supersedes an older observation', async () => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
    if (++calls === 1) await held;
    else if (calls === 2) throw new Error('injection failed');
    return guardResult(record, record);
  } });
  const read = () => memory.observe(1, 'doc', { pageId: 'page', title: 'a', trackId: id('a'),
    rating: 'LIKE', volume: 37, playing: true }, memory.begin(), { observedTrackId: id('a'), observedTitle: 'a' });
  const older = read();
  blocked(await read());
  release();
  assert.equal(await older, null);
  confirmed(await read(), 'a');
});

test('new title evidence during a guard outage survives recovery alongside the stored conflict', async () => {
  let saved = null, outage = false;
  const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
    if (outage) return [];
    if (record) saved = record;
    return guardResult(saved, record);
  } });
  const read = (title, api, observedTitle) => memory.observe(1, 'doc', { pageId: 'p', title,
    trackId: id(api), rating: 'LIKE', volume: 37, playing: true }, memory.begin(),
    { observedTrackId: id(api), observedTitle });
  blocked(await read('b', 'c', 'c'));
  memory.clear();
  outage = true;
  blocked(await read('b', 'd', 'd'));
  blocked(await read('b', 'e', 'e'));
  outage = false;
  blocked(await read('b', 'd'));
  memory.clear();
  blocked(await read('b', 'c'));
  blocked(await read('b', 'e'));
  confirmed(await read('d', 'd'), 'd');
});

test('an unreadable page revokes the earlier rating epoch and cannot restart a loading URL', async () => {
  for (const initial of [false, true]) {
    let saved = null, fail = false;
    const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
      if (fail) return [];
      if (record) saved = record;
      return guardResult(saved, record);
    } });
    const read = api => memory.observe(1, 'doc', { pageId: 'page', title: 'a', trackId: id('a'),
      rating: 'LIKE', volume: 37, playing: true }, memory.begin(), { observedTrackId: id(api), observedTitle: api });
    const original = initial && await read('a');
    memory.clear();
    fail = true;
    blocked(await read('b'));
    fail = false;
    if (!initial) {
      blocked(await read(''));
      assert.equal(memory.loadingUrl(1, 'doc'), '');
    }
    const recovered = await read('a');
    confirmed(recovered, 'a');
    if (initial) assert.notEqual(recovered.trackEpoch, original.trackEpoch);
  }
});

test('an ID whose title was evicted before the first conflict requires fresh evidence', async () => {
  for (const count of [7, 8, 12]) for (const url of [true, false]) {
    const read = documentReader();
    const show = (song, visible = song, apiTitle = song) => read(visible, url ? song : '', song, apiTitle);
    confirmed(await show('c'), 'c');
    for (const song of 'defghijklmno'.slice(0, count)) confirmed(await show(song), song);
    blocked(await show('c', 'b', ''));
    confirmed(await show('x'), 'x');
    blocked(await show('c', 'b', ''));
    if (count < 8) confirmed(await show('c', 'c', ''), 'c');
    else blocked(await show('c', 'c', ''));
    confirmed(await show('c'), 'c');
    confirmed(await show('c', 'c', ''), 'c');
  }
});

test('a verified title constrains its own ID across detours when API data disappears', async () => {
  for (const url of [true, false]) for (const detourFirst of [true, false]) {
    let guard;
    const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
      if (record) guard = structuredClone(record);
      return guardResult(guard, record);
    } });
    const read = (title, api, observedTitle) => memory.observe(1, 'doc', {
      pageId: 'p', title, trackId: url ? id(api) : '', rating: 'LIKE', volume: 37, playing: true,
    }, memory.begin(), { observedTrackId: id(api), observedTitle });
    const original = await read('c', 'c', 'c');
    confirmed(original, 'c');
    if (!detourFirst) blocked(await read('b', 'c'));
    blocked(await read('d', 'd'));
    confirmed(await read('d', 'd', 'd'), 'd');
    memory.clear();
    blocked(await read('b', 'c'));
    blocked(await read('b', 'c', '  '));
    const corrected = await read('c', 'c');
    confirmed(corrected, 'c');
    assert.notEqual(corrected.trackEpoch, original.trackEpoch);
    blocked(await read('b', 'c'));
    assert.equal(tracks.knownTrackId(await read('b', 'c', 'b')), id('c'));
    blocked(await read('c', 'c'));
  }
});

test('a shared title needs evidence for each ID and cannot unlock a long titleless queue', async () => {
  const read = documentReader();
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  blocked(await read('a', 'b', 'b'));
  assert.equal(tracks.knownTrackId(await read('a', 'b', 'b', 'a')), id('b'));
  confirmed(await read('a', 'a', 'a'), 'a');
  for (let cycle = 0; cycle < 2; cycle++) {
    for (const song of 'cdefghijklmnop') blocked(await read(song, song, song));
  }
});

test('a failed guard write reaches the same page before a fresh worker reads it', async () => {
  for (const failure of ['throw', 'empty', 'stale']) {
    let guard, outage = false, alternateWrites = 0;
    const scripting = { async executeScript({ args: [, record] }) {
      if (record && outage) {
        if (failure === 'throw') throw new Error('write failed');
        if (failure === 'empty') return [];
        return guardResult(guard);
      }
      if (record) guard = structuredClone(record);
      return guardResult(guard, record);
    } };
    const tabs = { async sendMessage(tabId, message, options) {
      assert.equal(tabId, 1);
      assert.equal(message.type, 'bridge-guard');
      assert.equal(message.pageId, 'page');
      assert.equal(options.frameId, 0);
      guard = structuredClone(message.record);
      alternateWrites++;
      return { ok: true };
    } };
    let memory = trackMemory.create(scripting, tabs);
    const read = (title, api, observedTitle) => memory.observe(1, 'doc', {
      pageId: 'page', title, trackId: id(api), rating: 'LIKE', volume: 37, playing: true,
    }, memory.begin(), { observedTrackId: id(api), observedTitle });
    confirmed(await read('a', 'a', 'a', 'a'), 'a');
    outage = true;
    blocked(await read('b', 'c', 'c'));
    outage = false;
    memory = trackMemory.create(scripting, tabs);
    blocked(await read('b', 'c'));
    confirmed(await read('c', 'c'), 'c');
    assert.equal(alternateWrites, 1);
  }
});

test('a missing backup acknowledgement keeps the song unavailable and retries the write', async () => {
  let attempts = 0;
  const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
    return record ? [] : guardResult(null);
  } }, { async sendMessage() {
    if (++attempts === 1) throw new Error('no receiver');
    return { ok: attempts > 2 };
  } });
  const read = () => memory.observe(1, 'doc', { pageId: 'p', title: 'a', trackId: id('a'),
    rating: 'LIKE', volume: 37, playing: true }, memory.begin(), { observedTrackId: id('a'), observedTitle: 'a' });
  blocked(await read());
  assert.equal(memory.pending(1, 'doc'), true);
  blocked(await read());
  confirmed(await read(), 'a');
  assert.equal(memory.pending(1, 'doc'), false);
  assert.equal(attempts, 3);
});

test('long queues without API titles can loop in every update order without accepting a stale label', async () => {
  for (const count of [8, 9, 14]) for (const order of ['title', 'id', 'together']) for (const url of [true, false]) {
    let guard;
    const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
      if (record) guard = structuredClone(record);
      return guardResult(guard, record);
    } });
    const read = (song, title, observedTitle) => memory.observe(1, 'doc', {
      pageId: 'page', title, trackId: url ? id(song) : '', rating: 'LIKE', volume: 37, playing: true,
    }, memory.begin(), { observedTrackId: id(song), observedTitle });
    let last;
    for (let lap = 0; lap < 3; lap++) {
      for (const song of 'abcdefghijklmn'.slice(0, count)) {
        if (last && order === 'title') blocked(await read(last, song));
        if (last && order === 'id') blocked(await read(song, last));
        if (song === 'a' && lap) {
          memory.clear();
          blocked(await read(song, 'unrelated'));
        }
        const state = await read(song, song);
        blocked(state);
        assert.deepEqual(guard.titlesById, []);
        last = song;
      }
    }
    assert.equal(tracks.knownTrackId(await read('a', 'renamed', 'renamed')), id('a'));
    blocked(await read('a', 'a'));
  }
});

test('a regular title-first loop cannot permanently disable a song after eight other tracks', async () => {
  const read = documentReader();
  let last;
  for (let lap = 0; lap < 3; lap++) for (const song of 'abcdefghi') {
    if (last) blocked(await read(song, last, last));
    blocked(await read(song, song, song));
    confirmed(await read(song, song, song, song), song);
    last = song;
  }
});

function interruptedDocument() {
  const pages = new Map(), pending = new Map();
  const faults = { read: false, write: false, readSession: false, cleanup: false };
  const session = {
    async get(key) {
      if (faults.readSession) throw new Error('session unavailable');
      return structuredClone(key === null ? Object.fromEntries(pending) : { [key]: pending.get(key) });
    },
    async set(entries) {
      for (const [key, value] of Object.entries(entries)) pending.set(key, structuredClone(value));
    },
    async remove(keys) {
      if (faults.cleanup) throw new Error('cleanup failed');
      for (const key of [keys].flat()) pending.delete(key);
    },
  };
  const scripting = { async executeScript({ args: [page, record] }) {
    if (!record && faults.read) throw new Error('page unavailable');
    if (record && faults.write) throw new Error('injection failed');
    if (record) pages.set(page, structuredClone(record));
    return guardResult(pages.get(page), record);
  } };
  const tabs = { async sendMessage() { throw new Error('no receiver'); } };
  const start = () => trackMemory.create(scripting, tabs, session);
  let worker = start();
  return { faults, pending, pages, restart() { worker = start(); }, close: tab => worker.remove(tab),
    read: (page, title, song, observedTitle, tab = 1, url = song) => worker.observe(tab, page, {
      pageId: page, title, trackId: id(url), rating: 'LIKE', volume: 37, playing: true,
    }, worker.begin(), { observedTrackId: id(song), observedTitle }),
  };
}

test('losing a confirmed selection drops its authority from both page and recovery records', async () => {
  const { read, faults, pending, pages, restart } = interruptedDocument();
  const initial = await read('one', 'a', 'a', 'a');
  confirmed(initial, 'a');
  blocked(await read('one', 'b', 'a'));
  assert.equal(pages.get('one').confirmed, undefined);
  restart();
  faults.write = true;
  blocked(await read('one', 'a', 'a'));
  const backup = pending.get('pendingTrackGuards.1').one;
  assert.equal(backup.confirmed, undefined);
  assert.equal(backup.startupId, null);
  restart();
  faults.write = false;
  const resumed = await read('one', 'a', 'a');
  confirmed(resumed, 'a');
  assert.notEqual(resumed.trackEpoch, initial.trackEpoch);
  assert.equal(tracks.restoreStatus(pages.get('one'), id('a'), '', initial.trackEpoch), 'changed');
});

test('a worker restart after both page writes fail cannot revive an older saved song', async () => {
  const { read, faults, pending, restart } = interruptedDocument();
  confirmed(await read('one', 'a', 'a', 'a'), 'a');
  assert.equal(pending.size, 0);
  faults.write = true;
  blocked(await read('one', 'b', 'c', 'c'));
  restart();
  faults.write = false;
  blocked(await read('one', 'b', 'c'));
  assert.equal(pending.size, 0);
  restart();
  confirmed(await read('one', 'c', 'c'), 'c');
});

test('recovery isolates documents, preserves the latest failed update and clears closed tabs', async () => {
  const { read, faults, pending, restart, close } = interruptedDocument();
  faults.write = true;
  blocked(await read('doc', 'b', 'c', 'old'));
  blocked(await read('doc', 'b', 'c', 'c'));
  blocked(await read('other', 'b', 'c', 'other'));
  blocked(await read('second-tab', 'b', 'c', 'c', 2));
  restart();
  faults.write = false;
  confirmed(await read('new', 'b', 'b', 'b'), 'b');
  blocked(await read('doc', 'b', 'c'));
  confirmed(await read('doc', 'c', 'c'), 'c');
  restart();
  blocked(await read('other', 'c', 'c'));
  assert.equal(tracks.knownTrackId(await read('other', 'other', 'c')), id('c'));
  assert.ok(pending.size);
  await close(2);
  assert.equal(pending.size, 0);
});

test('failed session reads and cleanup withhold ratings until the worker can finish recovery', async () => {
  const { read, faults, pending, restart } = interruptedDocument();
  faults.write = true;
  blocked(await read('doc', 'b', 'c', 'c'));
  restart();
  faults.write = false;
  faults.readSession = true;
  blocked(await read('doc', 'b', 'c'));
  faults.readSession = false;
  faults.cleanup = true;
  blocked(await read('doc', 'c', 'c'));
  faults.cleanup = false;
  confirmed(await read('doc', 'c', 'c'), 'c');
  assert.equal(pending.size, 0);
});

test('a restart during cleanup keeps the newer API title from the recovery attempt', async () => {
  const { read, faults, pending, restart } = interruptedDocument();
  faults.write = true;
  blocked(await read('doc', 'wrong', 'c', 'old'));
  restart();
  faults.write = false;
  faults.cleanup = true;
  blocked(await read('doc', 'old', 'c', 'c'));
  restart();
  faults.cleanup = false;
  blocked(await read('doc', 'old', 'c'));
  assert.equal(pending.size, 0);
  confirmed(await read('doc', 'c', 'c'), 'c');
});

test('superseded observations carry pending cleanup through the whole write queue', async () => {
  const { read, faults, pending } = interruptedDocument();
  faults.write = true;
  blocked(await read('doc', 'old', 'c', 'old'));
  faults.write = false;
  faults.cleanup = true;
  const [first, second, latest] = await Promise.all(['a', 'b', 'c'].map(title => read('doc', title, 'c', title)));
  assert.equal(first, null);
  assert.equal(second, null);
  blocked(latest);
  faults.cleanup = false;
  confirmed(await read('doc', 'c', 'c'), 'c');
  assert.equal(pending.size, 0);
});

test('a pending label cannot follow a second ID before the first transition settles', async () => {
  for (const [url, api] of [['b', 'a'], ['a', 'b'], ['b', '']]) {
    for (const destination of ['b', 'c']) for (const withUrl of [false, true]) {
      const read = documentReader();
      confirmed(await read('a', 'a', 'a', 'a'), 'a');
      blocked(await read('b', url, api));
      blocked(await read('', '', ''));
      const next = title => read(title, withUrl ? destination : '', destination);
      if (destination !== 'b') for (let i = 0; i < 3; i++) blocked(await next('b'));
      blocked(await next(destination));
      confirmed(await read(destination, withUrl ? destination : '', destination, destination), destination);
    }
  }
});

test('a pending label survives a restart and a matching API title can settle a shared name', async () => {
  let guard;
  const memory = trackMemory.create({ async executeScript({ args: [, record] }) {
    if (record) guard = structuredClone(record);
    return guardResult(guard, record);
  } });
  const read = (title, url, api, observedTitle) => memory.observe(1, 'doc', {
    pageId: 'page', title, trackId: id(url), rating: 'LIKE', volume: 37, playing: true,
  }, memory.begin(), { observedTrackId: id(api), observedTitle });
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  blocked(await read('b', 'b', 'a', 'a'));
  memory.clear();
  blocked(await read('b', 'c', 'c'));
  memory.clear();
  blocked(await read('b', 'c', 'c'));
  assert.equal(tracks.knownTrackId(await read('b', 'c', 'c', 'b')), id('c'));
});

test('a failed page read followed by a restart preserves both new and stored contradictions', async () => {
  const { read, faults, restart, pending } = interruptedDocument();
  confirmed(await read('doc', 'a', 'a', 'a'), 'a');
  blocked(await read('doc', 'wrong', 'b', 'b'));
  restart();
  faults.read = true;
  blocked(await read('doc', 'wrong', 'c', 'c'));
  restart();
  blocked(await read('doc', 'wrong', 'd', 'd'));
  restart();
  faults.read = false;
  blocked(await read('doc', 'wrong', 'c'));
  assert.equal(pending.size, 0);
  for (const song of 'bcd') {
    restart();
    blocked(await read('doc', 'wrong', song));
    confirmed(await read('doc', song, song), song);
  }
});

test('an unreadable guard stays pending until the original page is read and the merged guard is saved', async () => {
  const { read, faults, restart, pending } = interruptedDocument();
  const before = await read('doc', 'a', 'a', 'a');
  restart();
  faults.read = true;
  blocked(await read('doc', 'b', 'c', 'c'));
  restart();
  blocked(await read('doc', 'a', 'a', 'a'));
  assert.equal(pending.size, 1);
  faults.read = false;
  blocked(await read('other', 'b', 'c'));
  assert.equal(tracks.knownTrackId(await read('other', 'b', 'c', 'b')), id('c'));
  restart();
  faults.write = true;
  blocked(await read('doc', 'a', 'a'));
  restart();
  faults.write = false;
  blocked(await read('doc', 'b', 'c'));
  assert.equal(pending.size, 0);
  const after = await read('doc', 'a', 'a');
  confirmed(after, 'a');
  assert.notEqual(after.trackEpoch, before.trackEpoch);
});

test('a transient session outage cannot displace earlier unreadable page evidence', async () => {
  const { read, faults, restart, pending } = interruptedDocument();
  confirmed(await read('doc', 'a', 'a', 'a'), 'a');
  restart();
  faults.read = true;
  blocked(await read('doc', 'bad', 'c', 'c'));
  restart();
  faults.readSession = true;
  blocked(await read('doc', 'bad', 'd', 'd'));
  faults.readSession = false;
  blocked(await read('doc', 'bad', 'e', 'e'));
  restart();
  faults.read = false;
  for (const song of 'cde') blocked(await read('doc', 'bad', song));
  assert.equal(pending.size, 0);
  for (const song of 'cde') confirmed(await read('doc', song, song), song);
});

test('a rapid skip during a failed read cannot authorize the intermediate label after restart', async () => {
  const { read, faults, restart } = interruptedDocument();
  confirmed(await read('doc', 'a', 'a', 'a'), 'a');
  restart();
  faults.read = true;
  blocked(await read('doc', 'b', 'a', '', 1, 'b'));
  restart();
  faults.read = false;
  blocked(await read('doc', 'b', 'c'));
  blocked(await read('doc', 'c', 'c'));
  confirmed(await read('doc', 'c', 'c', 'c'), 'c');
});

test('matching URL and player IDs during a failed read still constrain later titleless skips', async () => {
  for (const apiTitle of ['b', '']) {
    const { read, faults, restart } = interruptedDocument();
    confirmed(await read('doc', 'a', 'a', 'a'), 'a');
    restart();
    faults.read = true;
    blocked(await read('doc', 'b', 'b', apiTitle));
    restart();
    faults.read = false;
    blocked(await read('doc', 'b', 'c'));
    blocked(await read('doc', 'c', 'c'));
    confirmed(await read('doc', 'c', 'c', 'c'), 'c');
  }
});

function* groupedUpdates(start = [0, 0, 0], path = []) {
  if (start.every(n => n === 2)) { yield path; return; }
  for (let mask = 1; mask < 8; mask++) {
    const next = start.map((n, i) => n + ((mask >> i) & 1));
    if (next.every(n => n <= 2)) yield* groupedUpdates(next, [...path, next]);
  }
}

test('simultaneous updates cannot authorize a label that is a song ahead or behind', async () => {
  const paths = [...groupedUpdates()];
  assert.equal(paths.length, 409);
  for (const ids of ['abc', 'aba']) for (const labels of ['abc', 'aab', 'abb', 'aba', 'aaa']) {
    if (ids === 'aba' && labels[2] !== labels[0]) continue;
    for (const path of paths) {
      const read = documentReader();
      confirmed(await read('a', 'a', 'a', 'a'), 'a');
      for (const [t, u, i] of path) {
        const state = await read(labels[t], ids[u], ids[i], labels[i]);
        if (ids[u] === ids[i] && labels[t] === labels[i]) {
          assert.equal(tracks.restorableTrackId(state), id(ids[i]));
          assert.ok(state.trackEpoch);
        } else blocked(state);
      }
    }
  }
});

test('a player-bar placeholder before the first ID cannot supply title evidence', async () => {
  const read = documentReader();
  blocked(await read('placeholder', '', ''));
  blocked(await read('a', '', ''));
  blocked(await read('a', '', 'a'));
  confirmed(await read('a', '', 'a', 'a'), 'a');
});

test('a matching number of changes cannot override a different song owning the visible title', async () => {
  const read = documentReader();
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  blocked(await read('partial', 'b', 'a'));
  blocked(await read('b', 'c', 'b', 'b'));
  blocked(await read('b', 'c', 'c'));
  confirmed(await read('c', 'c', 'c', 'c'), 'c');
});

test('an earlier bar observation cannot settle a shared title between two owners', async () => {
  const read = documentReader();
  blocked(await read('c', 'c', 'c'));
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
  blocked(await read('c', 'c', 'b', 'c'));
  blocked(await read('c', 'c', 'c'));
  confirmed(await read('c', 'c', 'c', 'c'), 'c');
});

test('a watch URL can finish loading after the placeholder label changes before the first API ID', async () => {
  const read = documentReader();
  blocked(await read('placeholder', 'a', ''));
  blocked(await read('a', 'a', ''));
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
});

test('a shared title cannot bind a following label to the intermediate ID', async () => {
  for (const url of [true, false]) {
    const read = documentReader();
    const show = (title, song, direct) => read(title, url ? song : '', song, direct);
    confirmed(await show('a', 'a', 'a'), 'a');
    blocked(await show('a', 'b'));
    for (let retry = 0; retry < 100; retry++) blocked(await show('c', 'b'));
    blocked(await show('c', 'c'));
    confirmed(await show('c', 'c', 'c'), 'c');
    confirmed(await show('c', 'c'), 'c');
    confirmed(await show('d', 'd', 'd'), 'd');
  }
});

test('consistent bar and URL observations never establish a first title binding', async () => {
  const read = documentReader();
  for (let retry = 0; retry < 100; retry++) blocked(await read('a', 'a', 'a'));
  confirmed(await read('a', 'a', 'a', 'a'), 'a');
});

test('contradictory queue titles invalidate earlier evidence even through a restart', async () => {
  const { read, faults, restart } = interruptedDocument();
  confirmed(await read('doc', 'a', 'a', 'a'), 'a');
  restart();
  faults.read = true;
  blocked(await read('doc', 'a', 'a', null));
  restart();
  faults.read = false;
  blocked(await read('doc', 'a', 'a'));
  confirmed(await read('doc', 'a', 'a', 'a'), 'a');
});

test('overflow during a page outage cannot resurrect an evicted correction', async () => {
  const { read, faults, restart } = interruptedDocument();
  confirmed(await read('doc', 'a', 'a', 'a'), 'a');
  restart();
  faults.read = true;
  blocked(await read('doc', 'a', 'a', 'renamed'));
  for (const song of 'bcdefghi') blocked(await read('doc', 'bad', song, song));
  restart();
  faults.read = false;
  blocked(await read('doc', 'a', 'a'));
  confirmed(await read('doc', 'i', 'i'), 'i');
});

test('a delayed independent title keeps only the original startup URL waiting until evidence arrives', async () => {
  for (const conflict of [false, true]) {
    const memory = trackMemory.create();
    const read = (api, observedTitle) => memory.observe(1, 'doc',
      { title: 'a', trackId: id('a'), rating: 'LIKE', volume: 37, playing: true },
      memory.begin(), { observedTrackId: id(api), observedTitle });
    for (const api of ['a', '', 'a']) {
      blocked(await read(api));
      assert.equal(memory.loadingUrl(1, 'doc'), id('a'));
    }
    if (conflict) {
      blocked(await read('a', null));
      assert.equal(memory.loadingUrl(1, 'doc'), '');
      blocked(await read('a'));
      assert.equal(memory.loadingUrl(1, 'doc'), '');
    }
    confirmed(await read('a', 'a'), 'a');
    assert.equal(memory.loadingUrl(1, 'doc'), '');
    blocked(await read(''));
    assert.equal(memory.loadingUrl(1, 'doc'), '');
  }
});

test('startup is authorized only through the first uninterrupted confirmation for every arrival order', async () => {
  for (const order of [...orders('TUIEA'), ...orders('TIEA')]) {
    const memory = trackMemory.create();
    const fields = {};
    const read = () => memory.observe(1, 'doc', { title: fields.T, artist: fields.A, trackId: fields.U, rating: 'LIKE' },
      memory.begin(), { observedTrackId: fields.I, observedTitle: fields.E });
    for (const field of order) {
      fields[field] = 'UI'.includes(field) ? id('a') : 'a';
      const result = await read();
      const ready = Boolean(fields.T && fields.I && fields.E);
      assert.equal(memory.restoreStatus(1, id('a')), ready ? 'ready' : 'waiting', order);
      assert.equal(memory.restoreStatus(1, id('a'), 'a'), ready && fields.A ? 'ready' : 'waiting', order);
      if (fields.U || fields.I) assert.equal(memory.restoreStatus(1, id('b')), 'changed');
      assert.equal(!!result.trackEpoch, ready);
    }
    fields.I = '';
    await read();
    fields.I = id('a');
    confirmed(await read(), 'a');
    assert.equal(memory.restoreStatus(1, id('a')), 'changed', 'fresh confirmation cannot revive the old restore');
  }
});

test('a disputed startup stays canceled even when the conflict resolves between retries', async () => {
  for (const [url, api, title] of [['a', 'b', 'a'], ['', 'b', 'a'], ['a', 'a', 'other'], ['', 'a', null]]) {
    const memory = trackMemory.create();
    const read = (u, i, t) => memory.observe(1, 'doc', { title: 'a', trackId: id(u), rating: 'LIKE' },
      memory.begin(), { observedTrackId: id(i), observedTitle: t });
    await read('', 'a', '');
    await read(url, api, title);
    confirmed(await read('a', 'a', 'a'), 'a');
    assert.equal(memory.restoreStatus(1, id('a')), 'changed');
  }
});

test('only the first artist arrival may complete a restore and it always rotates live authorization', async () => {
  for (const title of ['', 'a']) for (const first of ['', 'Other', 'Artist']) {
    const memory = trackMemory.create();
    const read = (artist, observedTitle) => memory.observe(1, 'doc', { title: 'a', artist },
      memory.begin(), { observedTrackId: id('a'), observedTitle });
    const initial = await read(first, title);
    if (first) await read('', title);
    const fresh = await read('Artist', 'a');
    assert.ok(fresh.trackEpoch);
    assert.notEqual(fresh.trackEpoch, initial.trackEpoch);
    assert.equal(memory.restoreStatus(1, id('a'), 'Artist'), first ? 'changed' : 'ready');
  }
});

test('song changes across worker restarts preserve playlist identity without authorizing a rating', async () => {
  let guard;
  const scripting = { async executeScript({ args: [, record] }) {
    if (record) guard = structuredClone(record);
    return guardResult(guard, record);
  } };
  const visible = { pageId: 'page', title: 'Same', playlistEpoch: 'list' };
  async function read(api) {
    const memory = trackMemory.create(scripting);
    const state = await memory.observe(1, 'doc', visible, memory.begin(), { observedTrackId: id(api) });
    assert.equal(state.playlistEpoch, 'list');
    assert.equal(state.trackEpoch, undefined);
    assert.equal(state.displayOnly, true);
    assert.equal(state.rating, null);
  }
  for (const api of ['', 'a', 'b', 'a', '', 'a']) await read(api);
});
