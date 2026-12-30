import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer } from '../streamdeck/src/presentation/renderer.cjs';

function harness(output) {
  const item = { action: 'toggle' }, displayed = new Map([['key', item]]);
  const state = { playing: true };
  const renderer = createRenderer({ displayed, selectedEntry: () => ['player', state],
    actionName: action => action, covers: {}, output });
  return { item, displayed, state, renderer };
}

test('live dial clears unknown percentages but still displays a reported zero', async () => {
  const values = [];
  const h = harness({ setFeedback: (_, { value }) => values.push(value) });
  h.item.action = 'volume';
  for (const volume of [27, null, 0, null, 27]) {
    h.state.volume = volume;
    h.renderer.paint();
    await h.renderer.settled();
  }
  assert.deepEqual(values, ['27%', '—', '0%', '—', '27%']);
});

test('failed and skipped image/title outputs retry on unchanged repaint and cache successful sends', async () => {
  for (const skipped of [false, true]) {
    let imageCalls = 0, titleCalls = 0;
    const send = count => count === 1 ? skipped ? false : Promise.reject(Error('SDK failure')) : Promise.resolve();
    const h = harness({ setImage: () => send(++imageCalls), setTitle: () => send(++titleCalls) });
    h.renderer.paint();
    await h.renderer.settled();
    h.renderer.paint();
    await h.renderer.settled();
    h.renderer.paint();
    assert.equal(imageCalls, 2);
    assert.equal(titleCalls, 2);
  }
});

test('pending display writes coalesce newer state and cannot confirm an older image over the latest one', async () => {
  const pending = [], images = [];
  const h = harness({ setImage: (_context, image) => { images.push(image); return new Promise(resolve => pending.push(resolve)); }, setTitle() {} });
  h.renderer.paint();
  h.state.playing = false;
  h.renderer.paint();
  h.renderer.paint();
  assert.equal(images.length, 1, 'no overlapping writes for the same field');
  pending.shift()();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(images.length, 2);
  assert.match(images[1], /key@2x/);
  pending.shift()();
  await h.renderer.settled();
  h.renderer.paint();
  assert.equal(images.length, 2, 'latest image is now confirmed');
});

test('a disappearing action never receives a pending follow-up image', async () => {
  let finish, calls = 0;
  const h = harness({ setImage: () => { calls++; return new Promise(resolve => { finish = resolve; }); }, setTitle() {} });
  h.renderer.paint();
  h.state.playing = false;
  h.renderer.paint();
  h.displayed.delete('key');
  finish();
  await h.renderer.settled();
  assert.equal(calls, 1);
});

test('control changes promote one pending frame without postponing an earlier paint or repainting progress urgently', async t => {
  const { createPlayerRegistry } = await import('../streamdeck/src/application/player-registry.cjs');
  const { createPaintScheduler } = await import('../streamdeck/src/presentation/paint-scheduler.cjs');
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 });
  const frames = [];
  const paint = createPaintScheduler(() => frames.push(Date.now()), Date.now);
  const players = createPlayerRegistry({ onChange: paint.request, onControlChange: paint.controls });
  const input = { title: 'Track', playing: false, volume: 25, positionSeconds: 0, durationSeconds: 120 };
  const advance = ms => t.mock.timers.tick(ms);
  players.sync('1', input);
  advance(120);
  frames.length = 0;
  players.sync('1', { ...input, positionSeconds: 1 });
  advance(55);
  assert.deepEqual(frames, []);
  players.sync('1', { ...input, playing: true });
  advance(20);
  players.sync('1', { ...input, playing: true, volume: 35 });
  advance(10);
  assert.deepEqual(frames, [1205]);
  advance(100);
  assert.deepEqual(frames, [1205], 'original progress timer was canceled');
  paint.request();
  advance(110);
  paint.controls();
  advance(10);
  assert.deepEqual(frames, [1205, 1425]);
  paint.controls();
  paint.stop();
  paint.request();
  advance(200);
  assert.equal(frames.length, 2);
});

test('playlist feedback keeps the label, restores the key and never marks a changed destination', async t => {
  const { createDeckController } = await import('../streamdeck/src/application/deck-controller.cjs');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const displayed = new Map(), images = [], titles = [], alerts = [];
  const renderer = createRenderer({ displayed, actionName: action => action.split('.').at(-1),
    selectedEntry: () => null, output: {
      setImage: (_, image) => images.push(image), setTitle: (_, title) => titles.push(title),
    } });
  let finish;
  const controller = createDeckController({ displayed, onChange: renderer.paint,
    commands: { request: (_, amount, { onPlaylist }) => new Promise(resolve => {
      finish = status => { if (status !== 'failed') onPlaylist({ status }); resolve(status !== 'failed'); };
    }) }, output: { send: event => alerts.push(event) } });
  const send = (event, name = '가요') => controller.handle({ event, context: 'key',
    action: 'io.github.minjungw00.musicdeckbridge.playlist',
    payload: { settings: { playlistDestination: { browser: 'chrome', name, id: 'PL_' + name } } } });
  const icon = () => images.at(-1).split('/').at(-1);
  send('willAppear');
  assert.equal(icon(), 'key@2x.png');
  for (const status of ['saved', 'exists', 'requested', 'failed']) {
    send('keyDown');
    assert.equal(icon(), 'working@2x.png');
    finish(status);
    await Promise.resolve();
    t.mock.timers.tick(1999);
    assert.equal(icon(), (status === 'requested' ? 'pending' : status) + '@2x.png');
    t.mock.timers.tick(1);
    assert.equal(icon(), 'key@2x.png');
  }
  assert.deepEqual(titles, ['가요']);
  assert.deepEqual(alerts, []);
  send('keyDown');
  send('didReceiveSettings', '팝');
  finish('saved');
  await Promise.resolve();
  assert.equal(icon(), 'key@2x.png');
  assert.equal(titles.at(-1), '팝');
  send('keyDown');
  finish('saved');
  await Promise.resolve();
  assert.equal(icon(), 'saved@2x.png');
  send('didReceiveSettings', '팝');
  assert.equal(icon(), 'saved@2x.png');
  send('didReceiveSettings', '가요');
  assert.equal(icon(), 'key@2x.png');
  assert.equal(titles.at(-1), '가요');
});

test('playlist cover badges follow feedback and honor the icon visibility setting', () => {
  const item = { action: 'playlist', settings: { keyDisplay: 'artwork', keyArtworkShowIcon: true,
    playlistDestination: { name: 'Pop' } }, playlistFeedback: 'exists' };
  let badge, title;
  const renderer = createRenderer({ displayed: new Map([['key', item]]), actionName: name => name,
    selectedEntry: () => ['player', { image: 'cover' }],
    keyTextBackground: (cover, lines, tile, icon) => { badge = icon; return cover; },
    output: { setImage() {}, setTitle: (_, value) => { title = value; } } });
  renderer.paint();
  assert.match(badge, /playlist\/exists-overlay.png$/);
  assert.equal(title, 'Pop');
  delete item.playlistFeedback;
  item.playlistStatus = 'present';
  renderer.paint();
  assert.match(badge, /playlist\/saved-overlay.png$/);
  assert.equal(title, 'Pop');
  item.playlistStatus = 'found';
  renderer.paint();
  assert.match(badge, /playlist\/found-overlay.png$/);
  item.settings.keyArtworkShowIcon = false;
  item.playlistFeedback = 'found';
  renderer.paint();
  assert.equal(title, 'Found');
  item.playlistFeedback = 'saved';
  renderer.paint();
  assert.equal(badge, '');
  assert.equal(title, 'Saved');
});

test('preset toggles always show their direction without overwriting the cover preference', () => {
  const settings = { playlistToggle: true, playlistDestination: { id: 'PL_one', name: 'Pop' }, keyArtworkShowIcon: false };
  const item = { action: 'playlist', settings };
  let title, badge;
  const renderer = createRenderer({ displayed: new Map([['key', item]]), actionName: name => name,
    selectedEntry: () => ['player', { image: 'cover' }],
    keyTextBackground: (cover, lines, tile, icon) => { badge = icon; return cover; },
    output: { setImage() {}, setTitle: (_, value) => { title = value; } } });
  for (settings.keyDisplay of ['artwork', 'linked']) {
    for (const [status, icon] of [['present', 'removable'], ['absent', 'key'], ['unknown', 'requested']]) {
      item.playlistStatus = status;
      renderer.paint();
      assert.equal(badge, `imgs/actions/playlist/${icon}-overlay.png`);
      assert.equal(title, 'Pop');
    }
  }
  settings.playlistToggle = false;
  renderer.paint();
  assert.equal(badge, '');
  assert.equal(settings.keyArtworkShowIcon, false);
});

test('playlist dial wraps locally, captures the pressed ID and ignores late results after rotation', async t => {
  const { createDeckController } = await import('../streamdeck/src/application/deck-controller.cjs');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const displayed = new Map(), frames = [], requests = [];
  const renderer = createRenderer({ displayed, actionName: action => action.split('.').at(-1),
    selectedEntry: () => null, output: { setFeedback: (_, frame) => frames.push(frame) } });
  let finish;
  const controller = createDeckController({ displayed, onChange: renderer.paint,
    commands: { request: (_, amount, { playlist, onPlaylist }) => new Promise(resolve => {
      requests.push(playlist);
      finish = () => { onPlaylist({ status: 'playing' }); resolve(true); };
    }) } });
  const send = (event, payload = {}) => controller.handle({ event, context: 'dial',
    action: 'io.github.minjungw00.musicdeckbridge.playlistdial', payload });
  const options = [{ id: 'PL_a', name: '팝' }, { id: 'PL_b', name: '팝' }, { id: 'PL_c', name: '가요' }];
  const settings = { playlistLibrary: { browser: 'chrome', options },
    playlistDestination: { browser: 'chrome', ...options[1] } };
  const header = { title: 'YouTube Music', icon: 'imgs/actions/playlistplay/key-overlay.png' };
  send('willAppear', { settings: {} });
  assert.deepEqual(frames.at(-1), { ...header, value: 'Playlists', time: 'Load playlists' });
  send('dialDown');
  send('didReceiveSettings', { settings });
  assert.deepEqual(frames.at(-1), { ...header, value: '팝', time: '2 / 3' });
  send('dialRotate', { ticks: -2 });
  assert.equal(frames.at(-1).value, '가요');
  send('dialRotate', { ticks: 4 });
  send('touchTap');
  assert.deepEqual(frames.at(-1), { ...header, value: '팝', time: '1 / 3' });
  assert.deepEqual(requests, []);
  send('dialDown');
  send('dialDown');
  send('dialRotate', { ticks: 1 });
  finish();
  await Promise.resolve();
  assert.deepEqual(requests, [{ browser: 'chrome', mode: 'play', id: 'PL_a' }]);
  assert.deepEqual(frames.at(-1), { ...header, value: '팝', time: '2 / 3' });
  send('dialDown');
  finish();
  await Promise.resolve();
  assert.deepEqual(frames.at(-1), { ...header, value: '팝', time: 'Playing' });
  t.mock.timers.tick(2000);
  assert.deepEqual(frames.at(-1), { ...header, value: '팝', time: '2 / 3' });
});
