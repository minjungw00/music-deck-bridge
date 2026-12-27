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
