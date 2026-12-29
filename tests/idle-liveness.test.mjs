import test from 'node:test';
import trackMemory from '../chrome-extension/background/track-memory.js';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import { LIVE_MS, selectPlayer, isPlayerStale } from '../streamdeck/src/domain/player-state.cjs';
import { createPlayerRegistry } from '../streamdeck/src/application/player-registry.cjs';
import { createInspectorController } from '../streamdeck/src/application/inspector-controller.cjs';

test('minute-spaced paused updates keep the inspector steady without extending command freshness', () => {
  let time = 0, payload;
  const now = () => time;
  const players = createPlayerRegistry({ now, onChange() {} });
  const session = { paired: true, access: { browser: 'chrome' }, extensionOnline: () => true };
  const commands = { canRefreshPlayer: true, errorFor: () => '' };
  const inspector = createInspectorController({ now, current: () => ({ players, session, commands }),
    output: { send: message => { payload = message.payload; } }, displayed: new Map(), ports: {} });
  function read(at) {
    time = at;
    inspector.handleRequest({ action: 'io.github.minjungw00.musicdeckbridge.repeat',
      context: 'key', payload: { type: 'get-connection' } });
    return payload;
  }
  const paused = { title: 'Song', playing: false, pageId: 'a'.repeat(36), controlIssues: { repeat: 'hidden' } };
  players.sync('1', paused);
  assert.equal(read(34000).controlIssues.repeat, 'hidden');
  for (const at of [35000, 61000]) {
    assert.equal(read(at).playerStale, false);
    assert.equal(payload.controlIssues, undefined);
    assert.equal(isPlayerStale(players.selected()[1], at), true);
  }
  players.sync('1', paused);
  assert.equal(read(121000).playerStale, false);
  commands.canRefreshPlayer = false;
  assert.equal(read(121000).playerStale, true);
  commands.canRefreshPlayer = true;
  players.touch('1');
  assert.equal(read(136000).playerStale, true, 'polling alone never renews media freshness');
  players.sync('1', { ...paused, playing: true });
  assert.equal(read(171000).playerStale, true);
  players.remove('1');
  assert.equal(read(172000).playerActive, false);
});

test('idle player stays selected for up to 90 seconds instead of dropping after 3.5s',()=>{
  const candidates=new Map([['123',{lastSeen:100000,playing:false,standalone:true,title:'Paused song'}]]);
  assert.equal(selectPlayer(candidates,160000)[1].title,'Paused song');
  assert.equal(selectPlayer(candidates,200001),null);
  let clock = 100000;
  const players = createPlayerRegistry({ now: () => clock, onChange() {} });
  players.sync('123', { title: 'Paused song' });
  clock = 180000;
  assert.equal(players.touch('123'), true);
  clock = 200001;
  assert.equal(players.selected()[1].title, 'Paused song', 'a listen heartbeat renews the lease');
  players.remove('123');
  assert.equal(players.touch('123'), false);

});

test('sync reports the same player used for snapshot observation, with stable priority until the lease expires', () => {
  let time = 1000;
  const observed = [];
  const players = createPlayerRegistry({ now: () => time, onChange() {}, onObserved: entry => observed.push(entry[0]) });
  assert.equal(players.sync('first', { playing: true }), true);
  assert.equal(players.sync('second', { playing: true }), false, 'equal priority keeps insertion order');
  assert.equal(players.sync('app', { standalone: true, playing: false }), true);
  time++;
  assert.equal(players.sync('second', { playing: true }), false, 'installed app wins over a newer playing tab');
  time = 1000 + LIVE_MS;
  assert.equal(players.sync('second', { playing: true }), true, 'the lease expires at the timeout boundary');
  assert.deepEqual(observed, ['first', 'first', 'app', 'app', 'second']);
});

test('a foreground playlist with no player does not displace a paused song on load or reload', async () => {
  const players = createPlayerRegistry({ now: () => 100, onChange() {} });
  const paused = { title: 'Song', playerTrackId: 'aaaaaaaaaaa', trackEpoch: 'aa', playing: false };
  const memory = trackMemory.create();
  const observe = (page, track = {}, api = {}) => memory.observe(2, page,
    { playlistId: 'PL_test', title: '', playing: false, ...track }, memory.begin(), api);
  const browsing = await observe('first');
  assert.equal(browsing.queueOnly, undefined);
  const focus = { tabId: 2, observedAt: 1 };
  players.sync('1', paused);
  players.sync('2', browsing, focus);
  assert.equal(players.selected()[0], '1');
  players.remove('2');
  players.sync('2', await observe('reload'), focus);
  assert.equal(players.selected()[0], '1');
  // A tracked change or an actual player in the foreground still wins.
  players.sync('2', await observe('reload', {}, { observedTrackId: 'bbbbbbbbbbb' }), focus);
  assert.equal(players.selected()[0], '2');
  players.sync('1', paused, { tabId: 1, observedAt: 2 });
  assert.equal(players.selected()[0], '1');
  focus.observedAt = 3;
  players.sync('2', await observe('reload'), focus);
  assert.equal(players.selected()[0], '2');
  players.sync('2', { ...browsing, playing: true }, focus);
  assert.equal(players.selected()[0], '2');
  players.sync('2', { ...paused, title: 'Another', playerTrackId: 'bbbbbbbbbbb' }, focus);
  assert.equal(players.selected()[0], '2');
  players.remove('1');
  players.sync('2', browsing, focus);
  assert.equal(players.selected()[0], '2', 'keep a lone queue available for controls');
});

test('a paused PWA keeps transport priority but cannot edit a different playing song', () => {
  let time = 100;
  const players = createPlayerRegistry({ now: () => time, onChange() {} });
  const app = { title: 'PWA', standalone: true, playing: false, playerTrackId: 'aaaaaaaaaaa' };
  players.sync('app', app);
  const conflict = () => players.playlistConflict(...players.selected());
  assert.equal(conflict(), false);
  players.sync('tab', { title: 'Tab', playing: true, trackId: 'aaaaaaaaaaa' });
  assert.equal(conflict(), false);
  players.sync('tab', { title: 'Tab', playing: true, trackId: 'bbbbbbbbbbb' });
  assert.equal(players.selected()[0], 'app');
  assert.equal(conflict(), true);
  time += LIVE_MS;
  players.sync('app', app);
  assert.equal(conflict(), false);
});

test('English and Korean localized action-list names are bundled',()=>{
  const p=join(dirname(fileURLToPath(import.meta.url)),'..','streamdeck','io.github.minjungw00.musicdeckbridge.sdPlugin');
  const ko=JSON.parse(readFileSync(join(p,'ko.json'),'utf8'));
  const en=JSON.parse(readFileSync(join(p,'en.json'),'utf8'));
  const id='io.github.minjungw00.musicdeckbridge.nowplaying';
  assert.equal(ko[id].Name,'현재 곡');
  assert.equal(en[id].Name,'Now Playing');
});

test('only a change in valid control availability refreshes an otherwise identical player', () => {
  let changes = 0;
  const registry = createPlayerRegistry({ onChange() { changes++; } });
  const sync = controlIssues => registry.sync('1', { title: 'Same', controlIssues });
  sync();
  sync({ like: 'hidden', unknown: 'hidden', prev: 'invalid' });
  assert.deepEqual(registry.selected()[1].controlIssues, { like: 'hidden' });
  sync({ like: 'hidden' });
  assert.equal(changes, 2);
  sync();
  assert.equal(changes, 3);
  assert.equal(registry.selected()[1].controlIssues, undefined);
});
