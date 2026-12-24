import test from 'node:test';
import assert from 'node:assert/strict';
import tracks from '../chrome-extension/track-identity.js';
import policy from '../chrome-extension/command-policy.js';

const id = x => x.repeat(11);
function documentReader() {
  const memory = tracks.createTrackMemory();
  return (title, url, api, apiTitle, revision = memory.begin()) => memory.observe(1, 'document',
    { title, artist: 'Artist', trackId: id(url), trackConfirmed: Boolean(title), rating: 'LIKE', volume: 37,
      playlistId: 'PL1', playing: true }, revision, { observedTrackId: id(api), observedTitle: apiTitle });
}
function blocked(state) {
  assert.ok(state?.displayOnly, JSON.stringify(state));
  assert.equal(tracks.knownTrackId(state), '');
  assert.equal(tracks.restorableTrackId(state), '');
  assert.equal(state.rating, null);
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
  return [...fields].flatMap(key => orders(fields.replace(key, '')).map(rest => key + rest));
}
for (const withTitle of [true, false]) for (const fields of ['TUI', 'TI']) {
  test('all update orders with ' + (fields.includes('U') ? 'URL' : 'no URL') +
      ' and ' + (withTitle ? 'API title' : 'no API title'), async () => {
    for (const order of orders(fields)) {
      const read = documentReader();
      const values = { T: 'a', U: fields.includes('U') ? 'a' : '', I: 'a' };
      const sample = () => read(values.T, values.U, values.I, withTitle ? values.I : undefined);
      confirmed(await sample(), 'a');
      for (const field of order) {
        values[field] = 'b';
        if (field === order.at(-1)) confirmed(await sample(), 'b');
        else for (let i = 0; i < 5; i++) blocked(await sample());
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
  confirmed(await read('b', '', 'b'), 'b');
});

test('a late read cannot return an older binding to the caller or overwrite the new one', async () => {
  const read = documentReader();
  const next = await read('b', 'b', 'b', 'b', 4);
  assert.equal(await read('a', 'a', 'a', 'a', 3), null);
  assert.equal((await read('b', 'b', 'b', 'b', 5)).trackEpoch, next.trackEpoch);
});

test('a missing API title cannot erase a contradiction in a rapid transition', async () => {
  const read = documentReader();
  confirmed(await read('a', 'a', 'a'), 'a');
  blocked(await read('b', 'c', 'c', 'c'));
  blocked(await read('b', 'c', ''));
  blocked(await read('b', 'c', 'c'));
  confirmed(await read('c', 'c', 'c'), 'c');
});

test('an unverified initial watch URL and Media Session alone never authorize a rating', async () => {
  const read = documentReader();
  blocked(await read('a', 'a', ''));
  const memory = tracks.createTrackMemory();
  const state = await memory.observe(1, 'doc', { title: 'a', trackConfirmed: false, trackId: id('a') },
    memory.begin(), { observedTrackId: id('a') });
  assert.equal(tracks.restorableTrackId(state), '');
  assert.equal(state.rating, null);
});

test('a delayed page guard cannot overwrite a newer worker decision during suspension', async () => {
  let guard, release;
  const held = new Promise(resolve => { release = resolve; });
  let writes = 0;
  const scripting = { async executeScript({ args: [, record] }) {
    if (record) {
      if (++writes === 1) await held;
      guard = record;
    }
    return [{ result: guard }];
  } };
  const memory = tracks.createTrackMemory(null, scripting);
  const read = (title, song) => memory.observe(1, 'doc', { pageId: 'page', title, trackId: id(song) },
    memory.begin(), { observedTrackId: id(song) });
  const first = read('a', 'a');
  await new Promise(resolve => setImmediate(resolve));
  const second = read('b', 'a');
  release();
  assert.equal(await first, null);
  assert.equal((await second).displayOnly, true);
  assert.equal(guard.phase, 'transitioning');
  memory.clear();
  assert.equal((await read('b', 'a')).displayOnly, true);
  assert.equal((await read('b', 'b')).trackId, id('b'));
});

test('only an unopposed startup URL may keep an existing restore waiting', async () => {
  const memory = tracks.createTrackMemory();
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
    const memory = tracks.createTrackMemory(null, { async executeScript({ args: [, record] }) {
      if (record) page = structuredClone(record);
      return [{ result: page }];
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
  confirmed(await read('a', 'a', 'a'), 'a');
  blocked(await read('b', 'c', 'c', 'c'));
  blocked(await read('b', '', ''));
  confirmed(await read('b', 'b', 'b'), 'b');
});
