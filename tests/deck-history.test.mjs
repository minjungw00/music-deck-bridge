import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeckHistory } from '../streamdeck/src/application/deck-history.cjs';

test('only eligible Deck successes from the failing browser confirm recovery', () => {
  const log = createDeckHistory();
  const firefox = log.forBrowser('firefox');
  const edge = log.forBrowser('edge');
  for (const [error, command, retry, expected] of [
    ['extension-unavailable', 'toggle', 'mute', true],
    ['bridge-unavailable', 'next', 'open', true],
    ['protocol-incompatible', 'toggle', 'volume_delta', true],
    ['receiver-unavailable', 'prev', 'open', false],
    ['injection-unavailable', 'prev', 'toggle', true],
    ['player-not-ready', 'toggle', 'next', false],
    ['player-not-ready', 'toggle', 'toggle', true],
    ['shuffle-unavailable', 'shuffle', 'repeat', false],
    ['shuffle-unavailable', 'shuffle', 'shuffle', true],
  ]) {
    firefox.fail({ error, command });
    edge.begin(command, null, true)?.();
    firefox.begin(command, null, false)?.();
    assert.equal(log.latest.recovered, false);
    firefox.begin(retry, null, true)?.();
    assert.equal(log.latest.recovered, expected, error + '/' + retry);
  }
});

test('out-of-order acknowledgements and stale delete requests cannot affect a newer record', () => {
  const log = createDeckHistory();
  const firefox = log.forBrowser('firefox');
  firefox.fail({ at: 1000, command: 'like', error: 'player-error' });
  const id = log.latest.id;
  const earlier = firefox.begin('like', null, true);
  firefox.fail({ at: 1000, command: 'like', error: 'player-error' });
  earlier();
  log.clear(id);
  assert.equal(log.latest.recovered, false);
  const retry = firefox.begin('like', null, true);
  log.clear(log.latest.id);
  retry();
  assert.equal(log.latest, null);
});

test('autoplay requires a fresh confirmed playback report scoped to the successful input', () => {
  let time = 100;
  const log = createDeckHistory({ now: () => time });
  const ff = log.forBrowser('firefox');
  const edge = log.forBrowser('edge');
  const frame = (overrides = {}, tab = '1') => [tab, { lastMediaSyncAt: time, pageId: 'a',
    playing: true, playbackConfirmed: true, ...overrides }];
  ff.fail({ command: 'toggle', error: 'autoplay-blocked' });
  const start = (command = 'toggle') => ff.begin(command, frame(), true)?.();
  start('mute');
  ff.observe(frame());
  assert.equal(log.latest.recovered, false);
  for (const report of [() => frame({ playing: false }),
    () => frame({}, '2'), () => frame({ pageId: 'b' })]) {
    start();
    time++;
    ff.observe(report());
    time++;
    ff.observe(frame());
    assert.equal(log.latest.recovered, false);
  }
  start();
  time += 5001;
  ff.observe(frame());
  assert.equal(log.latest.recovered, false);
  start();
  ff.cancelPlaybackCheck();
  time++;
  ff.observe(frame());
  assert.equal(log.latest.recovered, false);
  const superseded = ff.begin('toggle', frame(), true);
  ff.begin('toggle', null, false);
  superseded();
  time++;
  ff.observe(frame());
  assert.equal(log.latest.recovered, false);
  const before = frame();
  const success = ff.begin('next', before, true);
  time++;
  ff.observe(frame());
  success();
  ff.observe(before);
  time++;
  edge.observe(frame());
  assert.equal(log.latest.recovered, false);
  ff.observe(frame({ playbackConfirmed: false }));
  assert.equal(log.latest.recovered, false, 'buffering alone is not recovery');
  time += 20;
  ff.observe(frame());
  assert.equal(log.latest.recovered, true);
});

test('buffering in a new tab cannot transfer autoplay recovery to another page or survive a pause', () => {
  let time = 1;
  const log = createDeckHistory({now: () => time});
  const ff = log.forBrowser('firefox');
  const report = (playing, playbackConfirmed, pageId) => ff.observe(['1', {
    playing, playbackConfirmed, pageId, lastMediaSyncAt: ++time }]);
  ff.fail({command:'toggle',error:'autoplay-blocked'});
  for (const stop of [() => report(false,false,'a'), () => report(true,true,'b')]) {
    ff.begin('toggle',null,true)();
    report(true,false,'a');
    stop();
    report(true,true,'a');
    assert.equal(log.latest.recovered,false);
  }
});
