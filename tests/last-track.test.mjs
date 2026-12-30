import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { singlePairingStore } from './helpers/bridge.mjs';
import { createLastTrack } from '../streamdeck/src/application/last-track.cjs';
import { normalizeState } from '../streamdeck/src/domain/player-state.cjs';

const image = 'data:image/png;base64,' + readFileSync(new URL(
  '../streamdeck/io.github.minjungw00.musicdeckbridge.sdPlugin/imgs/plugin/icon.png', import.meta.url)).toString('base64');
const song = (title, letter) => ({ title, artist: 'Artist', trackId: letter.repeat(11), cover: letter, playing: true });
function fixture(t, now = Date.now) {
  const appData = mkdtempSync(join(tmpdir(), 'music-deck-last-track-'));
  t.after(() => rmSync(appData, { recursive: true, force: true }));
  const storage = singlePairingStore(appData);
  const pair = token => storage.saveAuth({ origin: 'chrome-extension://' + 'a'.repeat(32), token: token.repeat(64) });
  pair('a');
  return { storage, pair, open: () => createLastTrack({ storage: singlePairingStore(appData), onChange() {}, now }),
    savedFile: join(appData, 'MusicDeckBridge', 'last-track.json') };
}

test('locally restores exactly one confirmed track with its matching raster after a new plugin instance', t => {
  const { open, storage } = fixture(t);
  const live = open();
  assert.equal(storage.readLastTrack(), null);
  live.observe({ ...song('Never played', 'b'), playing: false }, image);
  assert.equal(live.snapshot, null);
  live.observe({ ...song('Buffering', 'b'), playbackConfirmed: false }, image);
  assert.equal(live.snapshot, null);
  live.observe(song('First', 'a'), image);
  live.observe(song('Second', 'b'));
  assert.equal(live.snapshot.image, '', 'new track does not inherit previous artwork');
  live.observeArtwork('a', image);
  assert.equal(live.snapshot.image, '', 'late art cannot override a newer track');
  live.observeArtwork('b', image);
  const restored = open();
  assert.deepEqual(restored.snapshot, { title: 'Second', artist: 'Artist', trackId: 'bbbbbbbbbbb', image });
  assert.deepEqual(Object.keys(storage.readLastTrack()).sort(), ['scope', 'track']);
  assert.deepEqual(restored.snapshot, storage.readLastTrack().track, 'the newest track is the only saved record');
});

test('a display-only close cannot inherit a same-page rating target or control state', t => {
  const { open } = fixture(t);
  const live = open();
  const song = { title: 'Same song', artist: 'Same artist', trackConfirmed: true, pageId: 'a'.repeat(36) };
  live.observe(normalizeState({ ...song, playerTrackId: 'aaaaaaaaaaa', volume: 25, rating: 'LIKE' }));
  live.observe(normalizeState({ ...song, displayOnly: true }));
  const restored = open().snapshot;
  assert.equal(restored.displayOnly, true);
  assert.equal(restored.trackId, '');
  for (const field of ['playerTrackId', 'volume', 'rating']) assert.equal(restored[field], undefined);
  live.observe(normalizeState({ ...song, playerTrackId: 'bbbbbbbbbbb', rating: 'DISLIKE' }));
  assert.equal(open().snapshot.playerTrackId, 'bbbbbbbbbbb');
  assert.equal(open().snapshot.displayOnly, undefined);
});

test('unpairing clears the stored song, and a mismatched pairing or malformed file cannot restore it', t => {
  const { storage, pair, open, savedFile } = fixture(t);
  const live = open();
  live.observe(song('Private track', 'a'), image);
  pair('b');
  assert.equal(open().snapshot, null, 'a new pairing cannot restore an older pairing’s song');
  live.resetPair();
  live.observe(song('New pairing', 'b'), image);
  storage.removeAuth();
  live.resetPair();
  assert.equal(storage.readLastTrack(), null);
  assert.equal(open().snapshot, null);
  writeFileSync(savedFile, '{');
  assert.equal(open().snapshot, null);
});

test('playing volume bursts update live and bound artwork writes without delaying mute or disconnect', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const writes = [], changes = [];
  const storage = { readAuth: () => ({ token: 'token' }), readLastTrack: () => null,
    saveLastTrack: record => writes.push(record?.track.volume) };
  const live = createLastTrack({ storage, onChange: () => changes.push(live.snapshot?.volume) });
  const observe = (volume, muted = false) => live.observe({ ...song('First', 'a'), volume, muted }, image);
  for (let volume = 40; volume < 70; volume++) {
    observe(volume);
    assert.equal(changes.at(-1), volume);
    t.mock.timers.tick(100);
  }
  assert.deepEqual(writes, [40, 49, 59, 69]);
  observe(70);
  t.mock.timers.tick(299);
  assert.equal(live.hasPending, true);
  t.mock.timers.tick(1);
  assert.equal(writes.at(-1), 70);
  observe(71);
  observe(72, true);
  assert.equal(writes.at(-1), 72);
  observe(73, true);
  live.flush();
  assert.equal(writes.at(-1), 73);
  observe(74, true);
  live.resetPair();
  t.mock.timers.tick(1000);
  assert.deepEqual(writes.slice(4), [70, 72, 73, undefined]);
});

test('updates the saved volume and mute state while the confirmed track is paused', t => {
  const { open, storage } = fixture(t);
  const live = open();
  const track = song('Last played', 'a');
  live.observe(normalizeState({ ...track, volume: 63, muted: false }), image);
  live.observe(normalizeState({ ...track, playing: false, volume: 63, muted: true }));
  for (const volume of ['ambiguous', 'missing']) {
    live.observe(normalizeState({ ...track, playing: false, volume: 65, muted: false,
      controlIssues: { volume } }));
    assert.equal(open().snapshot.volume, 63);
    assert.equal(open().snapshot.muted, true);
  }
  live.observe(normalizeState({ ...track, playing: false, volume: 0, muted: true }));
  live.observe(normalizeState({ ...track, playing: false }));
  live.observe(normalizeState({ ...song('Never played', 'b'), playing: false, volume: 90, muted: false }));
  assert.deepEqual(open().snapshot, { title: track.title, artist: track.artist, trackId: track.trackId,
    image, volume: 0, muted: true });
  assert.deepEqual(storage.readLastTrack().track, open().snapshot);

  live.observe(normalizeState(song('New track without volume', 'b')));
  assert.equal(open().snapshot.volume, undefined, 'an unknown volume must not become 0% or inherit another track’s settings');
});

test('a restored current song replaces the previous record before playback', t => {
  const { open } = fixture(t);
  const live = open();
  live.observe(song('Previous song', 'a'), image);
  live.observe(normalizeState({ ...song('Restored song', 'b'), playing: false, trackConfirmed: true }));
  assert.equal(open().snapshot.title, 'Restored song');
  assert.equal(open().snapshot.trackId, 'bbbbbbbbbbb');
  assert.equal(open().snapshot.image, '');
});

test('keeps confirmed controls and playback time with one track', t => {
  let clock = 0;
  const { open } = fixture(t, () => clock);
  const live = open();
  const track = song('Last played', 'a');
  const observe = (data, songState = track) => live.observe(normalizeState({ ...songState, ...data }));
  observe({ repeatMode: 'ALL', shuffleEnabled: true, rating: 'LIKE', positionSeconds: 11.9, durationSeconds: 180 });
  assert.equal(open().snapshot.positionSeconds, 11);
  observe({ positionSeconds: 12, durationSeconds: 180 });
  assert.equal(live.snapshot.positionSeconds, 12);
  assert.equal(open().snapshot.positionSeconds, 11, 'ordinary progress does not rewrite the artwork on every update');
  live.flush();
  assert.equal(open().snapshot.positionSeconds, 12, 'disconnect flushes pending progress');
  clock += 10000;
  observe({ positionSeconds: 20, durationSeconds: 180 });
  assert.equal(open().snapshot.positionSeconds, 20, 'long-running playback checkpoints progress');
  observe({ playing: false, positionSeconds: 21, durationSeconds: 180 });
  assert.equal(open().snapshot.positionSeconds, 21, 'pausing saves progress immediately');
  observe({ playing: false, positionSeconds: 0, durationSeconds: 180, repeatMode: 'NONE', shuffleEnabled: false,
    rating: 'INDIFFERENT' });
  observe({ rating: null, repeatMode: null, shuffleEnabled: null });
  assert.deepEqual(open().snapshot, { title: track.title, artist: track.artist, trackId: track.trackId, image: '',
    repeatMode: 'NONE', shuffleEnabled: false, rating: 'INDIFFERENT', positionSeconds: 0, durationSeconds: 180 });
  observe({}, song('New track', 'b'));
  assert.deepEqual(open().snapshot, { title: 'New track', artist: 'Artist', trackId: 'bbbbbbbbbbb', image: '' });
});

test('a saved fallback rating keeps its API ID and a different ID cannot inherit the rating', t => {
  const { open } = fixture(t);
  const cache = open();
  const shared = { title: 'Same title', artist: 'Artist', trackConfirmed: true };
  cache.observe(normalizeState({ ...shared, playerTrackId: 'aaaaaaaaaaa', rating: 'LIKE' }));
  assert.equal(open().snapshot.playerTrackId, 'aaaaaaaaaaa');
  cache.observe(normalizeState({ ...shared, playerTrackId: 'bbbbbbbbbbb' }));
  assert.equal(open().snapshot.playerTrackId, 'bbbbbbbbbbb');
  assert.equal(open().snapshot.rating, undefined);
});

test('the saved Deck player keeps its playlist and separates queue modes on the same song', t => {
  const { open } = fixture(t);
  const cache = open();
  const current = song('Same', 'a');
  cache.observe(normalizeState({ ...current, playlistId: 'PLfirst', shuffleEnabled: true, repeatMode: 'ALL' }));
  assert.equal(open().snapshot.playlistId, 'PLfirst');
  cache.observe(normalizeState({ ...current, playlistId: 'PLsecond' }));
  assert.equal(open().snapshot.playlistId, 'PLsecond');
  assert.equal(open().snapshot.repeatMode, undefined);
  assert.equal(open().snapshot.shuffleEnabled, undefined);
});

test('an incomplete snapshot cannot erase a saved API target on the Deck', t => {
  const { open } = fixture(t);
  const shared = { title: 'Same', artist: 'Artist', trackConfirmed: true };
  open().observe(normalizeState({ ...shared, playerTrackId: 'aaaaaaaaaaa' }));
  open().observe(normalizeState(shared));
  assert.equal(open().snapshot.playerTrackId, 'aaaaaaaaaaa');
  open().observe(normalizeState({ ...shared, artist: 'Different' }));
  assert.equal(open().snapshot.playerTrackId, undefined);
});

test('a different document cannot donate its song ID or rating to a new Deck selection', t => {
  const { open } = fixture(t);
  const current = open();
  const shared = { title: 'Same', artist: 'Artist', trackConfirmed: true };
  current.observe(normalizeState({ ...shared, pageId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    playerTrackId: 'aaaaaaaaaaa', playlistId: 'PLfirst', rating: 'LIKE' }));
  current.observe(normalizeState({ ...shared, pageId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', playlistId: 'PLsecond' }));
  const saved = open().snapshot;
  assert.equal(saved.playlistId, 'PLsecond');
  assert.equal(saved.playerTrackId, undefined);
  assert.equal(saved.rating, undefined);
});

test('a startup queue can preserve observed modes without persisting any rating or restore target', t => {
  const { open } = fixture(t);
  const live = open();
  live.observe(normalizeState({ title: 'Previous', trackId: 'aaaaaaaaaaa', trackConfirmed: true,
    rating: 'LIKE', trackEpoch: 'ab12' }));
  assert.equal(open().snapshot.trackEpoch, undefined);
  live.observe(normalizeState({ title: 'Loading', trackConfirmed: true, displayOnly: true, queueOnly: true,
    playlistId: 'PL1', repeatMode: 'ALL', shuffleEnabled: false, rating: 'LIKE' }));
  const record = open().snapshot;
  assert.equal(record.displayOnly, true);
  assert.equal(record.trackId, '');
  assert.equal(record.repeatMode, 'ALL');
  assert.equal(record.shuffleEnabled, false);
  for (const field of ['trackEpoch', 'rating', 'playerTrackId', 'playlistId']) assert.equal(record[field], undefined);
});
