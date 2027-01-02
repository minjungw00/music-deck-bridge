import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeckController } from '../streamdeck/src/application/deck-controller.cjs';
import { createRenderer } from '../streamdeck/src/presentation/renderer.cjs';
import { actionName, PLUGIN_ID } from '../streamdeck/src/domain/actions.cjs';

function harness() {
  let time = 0, reply;
  const displayed = new Map(), images = {}, calls = [];
  const state = { title: 'Song', pageId: 'doc', trackEpoch: 'first', playerTrackId: 'aaaaaaaaaaa' };
  const session = { paired: true, extensionOnline: () => true, access: { browser: 'chrome', generation: 1 } };
  const selected = () => ['1', state];
  const commands = {
    playlistMembershipAvailable: true, errorFor: () => '',
    get playlistBusy() { return calls.some(call => !call.done); },
    request(type, amount, { playlist, onPlaylist }) {
      assert.equal(type, 'playlist');
      return new Promise(resolve => calls.push({ ...playlist, async finish(status, ok = true) {
        this.done = true;
        if (ok) onPlaylist(typeof status === 'string' ? { status } : status);
        resolve(ok);
        await Promise.resolve();
      } }));
    },
  };
  const players = { selected };
  const controller = createDeckController({ displayed, commands, session, players, ports: {},
    now: () => time, onChange() {}, output: { send(event) { reply = event.payload; } } });
  const renderer = createRenderer({ displayed, actionName, selectedEntry: selected,
    output: { setTitle() {}, setImage: (key, image) => { images[key] = image.split('/').at(-1).split('@')[0]; } } });
  const send = (context, event, payload, kind = 'playlist') => controller.handle({
    context, event, payload, action: PLUGIN_ID + '.' + kind,
  });
  const show = (key, id, enabled = true, kind) => send(key, displayed.has(key) ? 'didReceiveSettings' : 'willAppear',
    { settings: { playlistAutoCheck: enabled, playlistDestination: id && { id, browser: 'chrome', name: id } } }, kind);
  function paint() {
    controller.refreshPlaylists();
    renderer.paint();
    return { ...images };
  }
  return { show, send, paint, calls, commands, session, state, players, controller, advance(ms) { time += ms; }, reply: () => reply };
}

test('fresh observations repaint matching keys, supersede late reads and never act on partial evidence', async () => {
  const h = harness();
  h.show('auto', 'PL_one');
  h.show('ordinary', 'PL_two', false);
  h.send('toggle', 'willAppear', { settings: { playlistToggle: true,
    playlistDestination: { id: 'PL_one', browser: 'chrome', name: 'One' } } });
  assert.deepEqual(h.controller.playlistKeys(), ['PL_one']);
  const observe = fields => h.controller.observeMembership({ clientId: '1', pageId: 'doc', trackEpoch: 'first',
    videoId: 'aaaaaaaaaaa', id: 'PL_one', status: 'present', ...fields });
  h.paint();
  for (const wrong of [{ clientId: '2' }, { pageId: 'new' }, { trackEpoch: 'other' }, { videoId: 'bbbbbbbbbbb' },
    { id: 'PL_two' }, { status: 'saved' }, { status: 'unknown' }]) assert.equal(observe(wrong), false);
  assert.equal(observe(), true);
  await h.calls[0].finish('absent');
  assert.deepEqual(h.paint(), { auto: 'saved', toggle: 'removable', ordinary: 'key' });
  for (const [status, icon] of [['absent', 'key'], ['duplicate', 'exists'], ['found', 'found']]) {
    assert.equal(observe({ status }), true);
    assert.deepEqual(h.paint(), { auto: icon, toggle: icon, ordinary: 'key' });
  }
  assert.equal(h.calls.length, 1);
  h.send('toggle', 'keyDown');
  assert.equal(h.calls[1].expected, 'unknown');
  await h.calls[1].finish('absent');
  h.session.access.browser = 'edge';
  assert.equal(observe(), false);
  assert.deepEqual(h.controller.playlistKeys(), []);
});

test('an unconfirmed popup edit clears only matching icons and supersedes a stale in-flight check', async () => {
  const h = harness();
  h.show('a', 'PL_one');
  h.show('other', 'PL_two');
  h.send('toggle', 'willAppear', { settings: { playlistToggle: true,
    playlistDestination: { id: 'PL_one', browser: 'chrome', name: 'One' } } });
  h.paint();
  await h.calls[0].finish('present');
  h.paint();
  await h.calls[1].finish('present');
  h.advance(30000);
  const update = { clientId: '1', pageId: 'doc', trackEpoch: 'first', videoId: 'aaaaaaaaaaa',
    id: 'PL_one', status: 'edit-uncertain' };
  assert.deepEqual(h.paint(), { a: 'saved', toggle: 'removable', other: 'saved' });
  assert.equal(h.calls[2].id, 'PL_one');
  assert.equal(h.controller.observeMembership({ ...update, trackEpoch: 'old' }), false);
  assert.equal(h.controller.observeMembership(update), true);
  await h.calls[2].finish('present');
  assert.deepEqual(h.paint(), { a: 'pending', toggle: 'pending', other: 'saved' });
  assert.equal(h.calls[3].id, 'PL_two');
  await h.calls[3].finish('unknown');
  h.send('toggle', 'keyDown');
  assert.equal(h.calls[4].expected, 'unknown');
  await h.calls[4].finish('absent');
  assert.deepEqual(h.paint(), { a: 'key', toggle: 'key', other: 'saved' });
});

test('only the last disappearing key retires a shared observation before the next paint', async () => {
  const h = harness();
  h.show('a', 'PL_one');
  h.show('b', 'PL_one');
  h.paint();
  await h.calls[0].finish('present');
  h.send('a', 'willDisappear');
  assert.equal(h.paint().b, 'saved');
  h.send('b', 'willDisappear');
  h.show('a', 'PL_one');
  assert.equal(h.paint().a, 'checking');
  assert.equal(h.calls.length, 2);
  await h.calls[1].finish('absent');
  assert.equal(h.paint().a, 'key');
});

test('visible presets share one player selection per refresh and never reuse it across songs', async () => {
  const h = harness();
  const selected = h.players.selected;
  let selections = 0;
  h.players.selected = () => { selections++; return selected(); };
  h.show('a', 'PL_one', false);
  h.controller.refreshPlaylists();
  assert.equal(selections, 0);
  h.show('a', 'PL_one');
  h.show('b', 'PL_one');
  h.show('c', 'PL_two');
  h.controller.refreshPlaylists();
  assert.equal(selections, 1);
  await h.calls[0].finish('present');
  h.state.trackEpoch = 'second';
  h.state.playerTrackId = 'bbbbbbbbbbb';
  assert.deepEqual(h.paint(), { a: 'checking', b: 'checking', c: 'working' });
  assert.equal(selections, 2);
  assert.equal(h.calls[1].id, 'PL_one');
  await h.calls[1].finish('absent');
});

test('only opted-in visible Add presets read, serially and once per destination per interval', async () => {
  const h = harness();
  h.show('a', 'PL_one', false);
  h.show('b', null);
  h.show('c', 'PL_one', true, 'playlistremove');
  h.paint();
  assert.equal(h.calls.length, 0);
  h.show('a', 'PL_one');
  h.show('b', 'PL_one');
  h.show('d', 'PL_two');
  assert.deepEqual(h.paint(), { a: 'checking', b: 'checking', c: 'key', d: 'working' });
  h.paint();
  assert.equal(h.calls.length, 1);
  await h.calls[0].finish('present');
  assert.deepEqual(h.paint(), { a: 'saved', b: 'saved', c: 'key', d: 'checking' });
  await h.calls[1].finish('absent');
  h.advance(29999);
  assert.equal(h.paint().d, 'key');
  assert.deepEqual(h.calls.map(call => [call.mode, call.id]), [['membership', 'PL_one'], ['membership', 'PL_two']]);
  h.show('a', 'PL_one', false);
  h.send('b', 'willDisappear');
  h.advance(1);
  assert.equal(h.paint().a, 'key');
  assert.equal(h.calls[2].id, 'PL_two');
  await h.calls[2].finish('unknown');
  assert.equal(h.paint().d, 'key');
  h.advance(2000);
  h.paint();
  assert.equal(h.calls.length, 3);
});

test('closing a popup lookup tab does not erase the last observation on later polls', async () => {
  const h = harness();
  h.show('auto', 'PL_one');
  h.send('toggle', 'willAppear', { settings: { playlistToggle: true,
    playlistDestination: { id: 'PL_one', browser: 'chrome', name: 'One' } } });
  h.paint();
  await h.calls[0].finish('unknown');
  assert.deepEqual(h.paint(), { auto: 'requested', toggle: 'requested' });
  assert.equal(h.controller.observeMembership({ clientId: '1', pageId: 'doc', trackEpoch: 'first',
    videoId: 'aaaaaaaaaaa', id: 'PL_one', status: 'present' }), true);
  for (const ok of [true, false, true]) {
    h.advance(30000);
    const index = h.calls.length;
    assert.equal(h.paint().auto, 'saved');
    assert.equal(h.calls[index].mode, 'membership');
    await h.calls[index].finish('unknown', ok);
    assert.deepEqual(h.paint(), { auto: 'saved', toggle: 'removable' });
    assert.equal(h.calls.length, index + 1);
  }
  // A live membership mismatch refreshes both keys without reversing the edit.
  h.send('toggle', 'keyDown');
  assert.equal(h.calls.at(-1).expected, 'present');
  await h.calls.at(-1).finish('absent');
  assert.deepEqual(h.paint(), { auto: 'key', toggle: 'key' });
  h.state.trackEpoch = 'second';
  h.paint();
  await h.calls.at(-1).finish('unknown');
  assert.deepEqual(h.paint(), { auto: 'requested', toggle: 'requested' });
});

test('manual checks explain blocked reads, share in-flight issues and never use diagnostics as membership', async () => {
  const h = harness();
  h.show('a', 'PL_one');
  const check = () => h.send('a', 'sendToPlugin', { type: 'playlist-check', id: 'PL_one', browser: 'chrome' });
  h.state.displayOnly = true;
  check();
  assert.equal(h.reply().playlistMembership.issue, 'track');
  h.state.displayOnly = false;
  h.session.access.browser = 'edge';
  check();
  assert.equal(h.reply().playlistMembership.issue, 'browser');
  h.session.access.browser = 'chrome';
  h.session.extensionOnline = () => false;
  check();
  assert.equal(h.reply().playlistMembership.issue, 'connection');
  assert.equal(h.calls.length, 0);
  h.session.extensionOnline = () => true;
  h.paint();
  check();
  assert.equal(h.calls.length, 1);
  await h.calls[0].finish({ status: 'unknown', issue: 'closed' });
  assert.equal(h.reply().playlistMembership.issue, 'closed');
  assert.equal(h.paint().a, 'requested');
  check();
  await h.calls[1].finish({ status: 'unknown', issue: 'present' });
  assert.deepEqual(h.reply().playlistMembership, { id: 'PL_one', browser: 'chrome', status: 'unknown' });
});

test('manual checks respect each key’s effective lookup even when keys share a destination', async () => {
  const h = harness();
  const preset = { browser: 'chrome', id: 'PL_one' };
  const settings = { playlistDestination: preset, playlistBackgroundCheck: true };
  h.send('add', 'willAppear', { settings });
  h.send('legacy', 'willAppear', { settings: { ...settings, playlistToggle: true } });
  h.send('remove', 'willAppear', { settings }, 'playlistremove');
  h.paint();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].temporaryTab, true);
  await h.calls[0].finish('unknown');

  for (const key of ['add', 'remove', 'legacy']) {
    const before = h.calls.length;
    h.send(key, 'sendToPlugin', { type: 'playlist-check', ...preset }, key === 'remove' ? 'playlistremove' : 'playlist');
    assert.equal(h.calls.length, before + 1);
    const call = h.calls.at(-1);
    assert.equal(call.mode, 'membership');
    assert.equal(call.temporaryTab, key === 'legacy' ? true : undefined);
    await call.finish('unknown');
  }
});

test('manual checks report an inconclusive read while the icon retains the last matching result', async () => {
  const h = harness();
  h.show('auto', 'PL_one');
  h.paint();
  await h.calls[0].finish('duplicate');
  assert.equal(h.paint().auto, 'exists');
  h.send('auto', 'sendToPlugin', { type: 'playlist-check', id: 'PL_one', browser: 'chrome' });
  await h.calls[1].finish('unknown');
  assert.equal(h.reply().playlistMembership.status, 'unknown');
  assert.equal(h.paint().auto, 'exists');
  h.advance(30000);
  h.paint();
  await h.calls[2].finish('absent');
  assert.equal(h.paint().auto, 'key');
});

test('discard old song and connection results and join manual checks for the same destination', async () => {
  const h = harness();
  h.show('a', 'PL_one');
  h.paint();
  h.state.trackEpoch = 'second';
  h.paint();
  await h.calls[0].finish('present');
  assert.equal(h.paint().a, 'checking');
  h.send('a', 'sendToPlugin', { type: 'playlist-check', id: 'PL_one', browser: 'chrome' });
  assert.equal(h.calls.length, 2);
  await h.calls[1].finish('duplicate');
  assert.equal(h.reply().playlistMembership.status, 'duplicate');
  assert.equal(h.paint().a, 'exists');
  h.session.access.generation++;
  assert.equal(h.paint().a, 'checking');
  h.state.retainedPlayerId = true;
  await h.calls[2].finish('present');
  assert.equal(h.paint().a, 'requested');
  h.state.retainedPlayerId = false;
  h.session.paired = false;
  h.paint();
  h.session.paired = true;
  h.commands.playlistMembershipAvailable = false;
  assert.equal(h.paint().a, 'requested');
  assert.equal(h.calls.length, 3);
});

test('a partial match is displayed across keys but cannot request removal when the list finishes loading', async () => {
  const h = harness();
  const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
  h.show('auto', preset.id);
  h.send('toggle', 'willAppear', { settings: { playlistToggle: true, playlistDestination: preset } });
  h.paint();
  h.send('auto', 'sendToPlugin', { type: 'playlist-check', id: preset.id, browser: preset.browser });
  const partial = { status: 'unknown', partialMatch: true };
  await h.calls[0].finish(partial);
  assert.equal(h.reply().playlistMembership.status, 'found');
  assert.deepEqual(h.paint(), { auto: 'found', toggle: 'found' });
  for (const result of [partial, 'duplicate', 'present']) {
    h.send('toggle', 'keyDown');
    assert.equal(h.calls.at(-1).expected, 'unknown');
    await h.calls.at(-1).finish(result);
    const symbol = result === partial ? 'found' : result === 'duplicate' ? 'exists' : 'saved';
    assert.deepEqual(h.paint(), { auto: symbol, toggle: result === 'present' ? 'removable' : symbol });
  }
  h.send('toggle', 'keyDown');
  assert.equal(h.calls.at(-1).expected, 'present');
  await h.calls.at(-1).finish('removed');
});

test('an ordinary Add finding a match cannot upgrade a partial or duplicate observation to a single row', async () => {
  for (const [status, icon] of [[{ status: 'unknown', partialMatch: true }, 'found'], ['duplicate', 'exists']]) {
    const h = harness();
    const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
    h.show('add', preset.id, false);
    h.send('toggle', 'willAppear', { settings: { playlistToggle: true, playlistDestination: preset } });
    h.paint();
    await h.calls[0].finish(status);
    assert.equal(h.paint().toggle, icon);
    h.send('add', 'keyDown');
    await h.calls[1].finish('exists');
    assert.equal(h.paint().toggle, icon);
    h.send('toggle', 'keyDown');
    assert.equal(h.calls[2].expected, 'unknown');
    await h.calls[2].finish('present');
    assert.equal(h.paint().toggle, 'removable');
  }
});

test('a checked Add key still saves, gives temporary feedback and forgets it on a song change', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.show('a', 'PL_one');
  h.paint();
  await h.calls[0].finish('present');
  assert.equal(h.paint().a, 'saved');
  h.send('a', 'keyDown');
  assert.equal(h.calls[1].mode, 'save');
  await h.calls[1].finish('exists');
  t.mock.timers.tick(1999);
  assert.equal(h.paint().a, 'exists');
  t.mock.timers.tick(1);
  assert.equal(h.paint().a, 'saved');
  assert.equal(h.calls.length, 2);
  h.advance(30000);
  assert.equal(h.paint().a, 'saved');
  assert.equal(h.calls[2].mode, 'membership');
  h.send('a', 'keyDown');
  assert.equal(h.calls[3].mode, 'save');
  await h.calls[2].finish('absent');
  await h.calls[3].finish('saved');
  assert.equal(h.paint().a, 'saved');
  h.state.playerTrackId = 'bbbbbbbbbbb';
  assert.equal(h.paint().a, 'checking');
  await h.calls[4].finish('absent');
  assert.equal(h.paint().a, 'key');
});

test('already listed updates matching keys and a read-only toggle keeps the last icon after feedback', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
  h.show('add', preset.id, false);
  h.show('auto', preset.id);
  h.send('toggle', 'willAppear', { settings: { playlistToggle: true, playlistDestination: preset } });
  h.paint();
  await h.calls[0].finish('absent');
  h.send('add', 'keyDown');
  await h.calls[1].finish('exists');
  assert.deepEqual(h.paint(), { add: 'exists', auto: 'saved', toggle: 'removable' });
  t.mock.timers.tick(2000);
  for (const [expected, icon, toggle] of [['present', 'saved', 'removable'], ['absent', 'key', 'key']]) {
    h.send('toggle', 'keyDown');
    assert.equal(h.calls.at(-1).expected, expected);
    assert.equal(h.paint().auto, icon);
    await h.calls.at(-1).finish('unknown');
    assert.deepEqual(h.paint(), { add: 'key', auto: icon, toggle: 'requested' });
    t.mock.timers.tick(2000);
    assert.deepEqual(h.paint(), { add: 'key', auto: icon, toggle });
    h.advance(30000);
    h.paint();
    assert.equal(h.calls.at(-1).mode, 'membership');
    await h.calls.at(-1).finish('unknown');
    assert.equal(h.paint().toggle, toggle);
    h.send('toggle', 'keyDown');
    assert.equal(h.calls.at(-1).expected, expected);
    await h.calls.at(-1).finish(expected === 'present' ? 'absent' : 'present');
    h.paint();
  }
});

test('an already-listed response cannot shorten the read-only feedback on a sibling toggle', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
  h.show('add', preset.id, false);
  h.send('toggle', 'willAppear', { settings: { playlistToggle: true, playlistDestination: preset } });
  h.paint();
  await h.calls[0].finish('present');
  assert.equal(h.paint().toggle, 'removable');
  h.send('toggle', 'keyDown');
  await h.calls[1].finish('unknown');
  assert.equal(h.paint().toggle, 'requested');
  t.mock.timers.tick(1000);
  h.send('add', 'keyDown');
  await h.calls[2].finish('exists');
  t.mock.timers.tick(999);
  assert.equal(h.paint().toggle, 'requested');
  t.mock.timers.tick(1);
  assert.equal(h.paint().toggle, 'removable');
});

test('ordinary edits synchronize sibling keys only for the same list and live song', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.show('add', 'PL_one', false);
  h.show('remove', 'PL_one', false, 'playlistremove');
  h.show('auto', 'PL_one');
  for (const [key, id] of [['toggle', 'PL_one'], ['other', 'PL_two'], ['third', 'PL_three']]) {
    h.send(key, 'willAppear', { settings: { playlistToggle: true,
      playlistDestination: { id, browser: 'chrome', name: 'Same name' } } });
  }
  for (const status of ['absent', 'absent', 'present']) {
    h.paint();
    await h.calls.at(-1).finish(status);
  }
  h.paint();
  const edit = async (key, status) => {
    h.send(key, 'keyDown', {}, key === 'remove' ? 'playlistremove' : 'playlist');
    h.paint();
    await h.calls.at(-1).finish(status);
    return h.paint();
  };
  assert.equal((await edit('add', 'saved')).toggle, 'removable');
  assert.equal(h.paint().auto, 'saved');
  assert.equal(h.paint().other, 'key');
  assert.equal(h.calls.length, 4);
  assert.equal((await edit('remove', 'removed')).toggle, 'key');
  assert.equal(h.paint().auto, 'key');
  assert.equal(h.paint().third, 'removable');
  await edit('toggle', 'saved');
  assert.equal(h.calls.at(-1).expected, 'absent');
  // A later Remove supersedes the still-visible two-second toggle feedback.
  assert.equal((await edit('remove', 'removed')).toggle, 'key');
  t.mock.timers.tick(2100);
  assert.equal(h.paint().toggle, 'key');
  assert.equal(h.calls.length, 7);
  h.send('add', 'keyDown');
  h.state.trackEpoch = 'new-song';
  await h.calls.at(-1).finish('saved');
  assert.equal(h.paint().toggle, 'checking');
});

test('confirmed toggle icons survive inconclusive polls but an unconfirmed edit invalidates them', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
  h.send('a', 'willAppear', { settings: { playlistDestination: preset, playlistToggle: true } });
  h.paint();
  await h.calls[0].finish('absent');
  for (const [result, icon] of [['saved', 'removable'], ['removed', 'key'], ['exists', 'removable']]) {
    h.send('a', 'keyDown');
    assert.equal(h.calls.at(-1).mode, 'toggle');
    await h.calls.at(-1).finish(result);
    h.paint();
    t.mock.timers.tick(2000);
    assert.equal(h.paint().a, icon);
    assert.equal(h.calls.at(-1).mode, 'toggle');
  }
  h.advance(30000);
  h.paint();
  assert.equal(h.calls.at(-1).mode, 'membership');
  await h.calls.at(-1).finish('unknown');
  assert.equal(h.paint().a, 'removable');
  h.send('a', 'keyDown');
  await h.calls.at(-1).finish('requested');
  t.mock.timers.tick(2000);
  h.advance(2000);
  assert.equal(h.paint().a, 'pending');
  assert.equal(h.calls.at(-1).mode, 'membership');
});

test('a second press before the saved icon is painted cannot request removal', async () => {
  const h = harness();
  const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
  h.send('a', 'willAppear', { settings: { playlistDestination: preset, playlistToggle: true } });
  h.paint();
  await h.calls[0].finish('absent');
  assert.equal(h.paint().a, 'key');
  h.send('a', 'keyDown');
  assert.equal(h.paint().a, 'working');
  await h.calls[1].finish('saved');
  h.send('a', 'keyDown');
  assert.equal(h.calls[2].expected, 'unknown');
  await h.calls[2].finish('present');
  assert.equal(h.paint().a, 'removable');
});

test('toggle binds its direction to the displayed song and refreshes on mismatch', async () => {
  const h = harness();
  const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
  h.send('a', 'willAppear', { settings: { playlistDestination: preset, playlistToggle: true } });
  h.paint();
  await h.calls[0].finish('absent');
  assert.equal(h.paint().a, 'key');
  h.send('a', 'keyDown');
  assert.equal(h.calls[1].expected, 'absent');
  await h.calls[1].finish('present');
  assert.equal(h.paint().a, 'removable');
  h.send('a', 'keyDown');
  assert.equal(h.calls[2].expected, 'present');
  await h.calls[2].finish('removed');
  assert.equal(h.paint().a, 'key');
  h.state.trackEpoch = 'another-song';
  h.send('a', 'keyDown');
  assert.equal(h.calls[3].expected, 'unknown');
});

test('toggle enables membership, serializes presses and shows the outcome without changing ordinary keys', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  const preset = { id: 'PL_one', browser: 'chrome', name: 'One' };
  h.send('key', 'willAppear', { settings: { playlistDestination: preset, playlistToggle: true } });
  h.paint();
  assert.equal(h.calls[0].mode, 'membership');
  await h.calls[0].finish('absent');
  assert.equal(h.paint().key, 'key');
  for (const [result, icon] of [['saved', 'removable'], ['removed', 'key'], ['duplicate', 'exists'], ['unknown', 'requested']]) {
    const index = h.calls.length;
    h.send('key', 'keyDown');
    h.send('key', 'keyDown');
    assert.equal(h.calls.length, index + 1);
    assert.equal(h.calls[index].mode, 'toggle');
    assert.equal(h.calls[index].id, preset.id);
    await h.calls[index].finish(result);
    assert.equal(h.paint().key, icon);
  }
  h.show('key', preset.id, false);
  h.send('key', 'keyDown');
  assert.equal(h.calls.at(-1).mode, 'save');
  await h.calls.at(-1).finish('saved');
});

test('one visible opt-in checks a missing list once and never opens a tab for a routine known poll', async () => {
  const h = harness();
  const settings = { playlistToggle: true, playlistBackgroundCheck: true,
    playlistDestination: { browser: 'chrome', id: 'PL_one', name: 'One' } };
  h.show('a', 'PL_one');
  h.paint();
  assert.equal(h.calls[0].temporaryTab, undefined);
  await h.calls[0].finish('unknown');
  h.send('b', 'willAppear', { settings });
  h.paint();
  assert.equal(h.calls[1].temporaryTab, true);
  await h.calls[1].finish('present');
  assert.deepEqual(h.paint(), { a: 'saved', b: 'removable' });
  h.advance(30000);
  h.paint();
  assert.equal(h.calls[2].temporaryTab, undefined);
  await h.calls[2].finish('unknown');
  h.state.trackEpoch = 'next';
  h.paint();
  assert.equal(h.calls[3].temporaryTab, true);
  await h.calls[3].finish('absent');
  h.send('b', 'willDisappear');
  h.state.trackEpoch = 'third';
  h.paint();
  assert.equal(h.calls[4].temporaryTab, undefined);
  assert.ok(h.calls.every(call => call.mode === 'membership'));
});

test('a temporary window requires opt-in on the requesting key and an effective temporary lookup', async () => {
  const h = harness();
  const playlistDestination = { id: 'PL_one', browser: 'chrome', name: 'One' };
  const settings = { playlistDestination, playlistToggle: true, playlistBackgroundCheck: true };
  h.send('a', 'willAppear', { settings });
  h.paint();
  assert.equal(h.calls[0].temporaryWindow, undefined);
  await h.calls[0].finish('unknown');
  h.send('b', 'willAppear', { settings: { ...settings, playlistTemporaryWindow: true } });
  h.paint();
  assert.equal(h.calls[1].temporaryWindow, true);
  await h.calls[1].finish('absent');
  h.paint();
  for (const key of ['a', 'b']) {
    h.send(key, 'sendToPlugin', { type: 'playlist-check', ...playlistDestination });
    assert.equal(h.calls.at(-1).temporaryWindow, key === 'b' ? true : undefined);
    await h.calls.at(-1).finish('absent');
    h.send(key, 'keyDown');
    assert.equal(h.calls.at(-1).mode, 'toggle');
    assert.equal(h.calls.at(-1).temporaryWindow, key === 'b' ? true : undefined);
    await h.calls.at(-1).finish('absent');
  }
  h.send('b', 'didReceiveSettings', { settings: { ...settings, playlistBackgroundCheck: false, playlistTemporaryWindow: true } });
  h.send('b', 'sendToPlugin', { type: 'playlist-check', ...playlistDestination });
  assert.equal(h.calls.at(-1).temporaryWindow, undefined);
});

test('a managed toggle keeps the temporary window fallback separate from automatic reads', async () => {
  const h = harness();
  const settings = { playlistDestination: { id: 'PL_one', browser: 'chrome' }, playlistToggle: true,
    playlistBackgroundCheck: true, playlistTemporaryWindow: true, playlistManageTab: true };
  h.send('managed', 'willAppear', { settings });
  h.show('open', 'PL_one');
  h.paint();
  assert.equal(h.calls.length, 1);
  const read = h.calls[0];
  assert.equal(read.temporaryTab, true);
  assert.equal(read.temporaryWindow, true);
  assert.equal(read.manageTab, undefined);
  await read.finish('absent');
  h.paint();
  h.advance(30000);
  h.paint();
  const poll = h.calls[1];
  assert.equal(poll.temporaryTab, undefined);
  assert.equal(poll.temporaryWindow, undefined);
  await poll.finish('absent');
  h.send('managed', 'keyDown');
  const toggle = h.calls[2];
  assert.equal(toggle.manageTab, true);
  assert.equal(toggle.temporaryTab, undefined);
  assert.equal(toggle.temporaryWindow, true);
  await toggle.finish('saved');
});

test('a missing edit receipt schedules two reads and backs off until fresh evidence arrives', async () => {
  const h = harness();
  h.show('a', 'PL_one');
  h.paint();
  await h.calls[0].finish('absent');
  const update = status => h.controller.observeMembership({ clientId: '1', pageId: 'doc', trackEpoch: 'first',
    videoId: 'aaaaaaaaaaa', id: 'PL_one', status });
  assert.equal(update('edit-uncertain'), true);
  for (const delay of [2000, 5000, 30000, 30000, 60000, 120000, 240000, 240000]) {
    const index = h.calls.length;
    h.advance(delay - 1);
    assert.equal(h.paint().a, index <= 2 ? 'pending' : 'requested');
    assert.equal(h.calls.length, index);
    h.advance(1);
    h.paint();
    assert.equal(h.calls[index].mode, 'membership');
    await h.calls[index].finish('unknown');
  }
  assert.equal(update('present'), true);
  assert.equal(h.paint().a, 'saved');
  h.advance(30000);
  h.paint();
  assert.equal(h.calls.length, 10);
  await h.calls.at(-1).finish('absent');
  assert.equal(h.paint().a, 'key');
});

test('a single toggle checks an unconfirmed save when due without waiting for the full feedback timer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const h = harness();
  h.send('key', 'willAppear', { settings: { playlistToggle: true, playlistBackgroundCheck: true,
    playlistDestination: { browser: 'chrome', id: 'PL_one', name: 'One' } } });
  h.paint();
  await h.calls[0].finish('absent');
  h.paint();
  h.send('key', 'keyDown');
  assert.equal(h.calls[1].expected, 'absent');
  await h.calls[1].finish('requested');
  const tick = ms => { h.advance(ms); t.mock.timers.tick(ms); return h.paint().key; };
  assert.equal(tick(499), 'pending');
  assert.equal(h.calls.length, 2);
  assert.equal(tick(1), 'pending');
  assert.deepEqual(h.calls.map(c => c.mode), ['membership', 'toggle', 'membership']);
  assert.equal(h.calls[2].temporaryTab, true);
  await h.calls[2].finish('present');
  assert.equal(h.paint().key, 'removable');
});

test('a slow save check counts toward the retry wait and never retries the edit', async () => {
  for (const [elapsed, remaining] of [[3000, 2000], [6200, 500]]) {
    const h = harness();
    h.show('auto', 'PL_one');
    h.paint();
    await h.calls[0].finish('absent');
    h.controller.observeMembership({ clientId: '1', pageId: 'doc', trackEpoch: 'first',
      videoId: 'aaaaaaaaaaa', id: 'PL_one', status: 'edit-uncertain', before: 'absent' });
    h.advance(500);
    h.paint();
    h.advance(elapsed);
    await h.calls[1].finish('unknown');
    h.advance(remaining - 1);
    assert.equal(h.paint().auto, 'pending');
    assert.equal(h.calls.length, 2);
    h.advance(1);
    h.paint();
    assert.equal(h.calls.length, 3);
    await h.calls[2].finish('present');
    assert.equal(h.paint().auto, 'saved');
    assert.ok(h.calls.every(call => call.mode === 'membership'));
  }
});

test('pre-edit reads and pushes do not resolve an unconfirmed save or removal', async () => {
  for (const [before, after, icon] of [['present', 'absent', 'key'], ['absent', 'present', 'saved']]) {
    const h = harness();
    h.show('auto', 'PL_one');
    h.paint();
    await h.calls[0].finish(before);
    const observe = status => h.controller.observeMembership({ clientId: '1', pageId: 'doc', trackEpoch: 'first',
      videoId: 'aaaaaaaaaaa', id: 'PL_one', status, before });
    assert.equal(observe('edit-uncertain'), true);
    assert.equal(observe(before), true);
    h.advance(before === 'absent' ? 499 : 1999);
    assert.equal(h.paint().auto, 'pending');
    assert.equal(h.calls.length, 1);
    h.advance(1);
    h.paint();
    assert.equal(h.calls.length, 2);
    await h.calls[1].finish(before);
    h.advance(4999);
    assert.equal(h.paint().auto, 'pending');
    assert.equal(h.calls.length, 2);
    h.advance(1);
    h.paint();
    await h.calls[2].finish(after);
    assert.equal(h.paint().auto, icon);
    assert.ok(h.calls.every(call => call.mode === 'membership'));
  }
});
