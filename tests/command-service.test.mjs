import test from 'node:test';
import assert from 'node:assert/strict';
import { createCommandService } from '../streamdeck/src/application/command-service.cjs';
import { createDeckHistory } from '../streamdeck/src/application/deck-history.cjs';

function harness({ selected = null, history, savedTrack, launch, wallOffset = () => 0, getSession } = {}) {
  let clock = 1000, id = 0;
  const timers = new Map(), launches = [];
  const session = { paired: true, generation: 1, blocked: false, pairingRequired: false };
  const commands = createCommandService({ getSession: getSession ?? (() => session), selectedEntry: () => selected, history, savedTrack,
    now: () => clock, wallNow: () => clock + wallOffset(), newId: () => String(++id), log() {},
    launch: launch ?? (async options => { launches.push(options); }),
    setTimeout: (run, delay) => { const key = ++id; timers.set(key, { run, at: clock + delay }); return key; },
    clearTimeout: key => timers.delete(key) });
  function channel(concurrent = false, repeat = false, queueStartup = false, clientIds, refreshPlayer = false, workerId, strictTargets = true) {
    const replies = [];
    let close;
    commands.listenBrowser({ reply: (data, status = 200) => replies.push({ data, status }), onClose: fn => { close = fn; } },
      { concurrent, repeat, shuffle: repeat, queueStartup, clientIds, refreshPlayer, workerId, strictTargets });
    return { replies, close };
  }
  return { commands, session, launches, timers, channel, jump(ms) { clock += ms; }, select(entry) { selected = entry; }, async advance(ms) {
    clock += ms;
    for (const [key, timer] of [...timers]) {
      if (timers.has(key) && timer.at <= clock) { timers.delete(key); await timer.run(); }
    }
  } };
}

test('browser and legacy polls release once on replacement, timeout or disconnect', async () => {
  const h = harness();
  const first = h.channel();
  const second = h.channel();
  const replies = [];
  let close;
  h.commands.listen('7', { reply: data => replies.push(data), onClose: fn => { close = fn; } });
  first.close();
  assert.deepEqual(first.replies, [{ data: { commands: [] }, status: 200 }]);
  assert.equal(h.timers.size, 2);
  await h.advance(11999);
  assert.equal(second.replies.length, 0);
  assert.equal(replies.length, 0);
  await h.advance(1);
  assert.deepEqual(second.replies, [{ data: { commands: [] }, status: 200 }]);
  assert.deepEqual(replies, [{ commands: [] }]);
  second.close();
  close();
  assert.equal(h.commands.polling, false);
  const closed = h.channel();
  h.commands.listen('7', { reply: data => replies.push(data), onClose: fn => { close = fn; } });
  close();
  closed.close();
  assert.equal(h.timers.size, 0);
  h.commands.notifyPortChange();
  assert.equal(closed.replies.length, 0);
  assert.equal(replies.length, 1);
});

test('recent Deck failure survives a retry but ignores popup failures, cancelled inputs and previous pairings', async () => {
  const history = createDeckHistory();
  const h = harness({ history: history.forBrowser('firefox') });
  const action = { action: 'io.github.minjungw00.musicdeckbridge.nowplaying', settings: { private: true } };
  const send = async (ok, options) => {
    const poll = h.channel();
    const result = h.commands.request('toggle', 0, options);
    await h.advance(50);
    h.commands.acknowledge(poll.replies[0].data.commands[0].id, ok, 'autoplay-blocked');
    assert.equal(await result, ok);
  };
  await send(false, { action });
  const failure = { at: 1050, action: 'nowplaying', command: 'toggle', error: 'autoplay-blocked',
    id: 1, recovered: false, browser: 'firefox', updateRequired: undefined };
  assert.deepEqual(history.latest, failure);
  await send(true, { action });
  assert.equal(h.commands.errorFor(action), '');
  await send(false, { action: {}, playerKey: 'popup-track' });
  const pending = h.commands.request('toggle', 0, { action });
  h.commands.cancelDeck();
  assert.equal(await pending, null);
  assert.deepEqual(history.latest, failure);
  h.session.pairingRequired = true;
  assert.equal(await h.commands.request('toggle', 0, { action }), false);
  assert.equal(history.latest.error, 'pairing-required');
  h.commands.reset();
  assert.equal(history.latest, null);
});

test('a confirmed retry clears related keys only, including volume direction and delayed autoplay', async () => {
  let clock = 1;
  const history = createDeckHistory({ now: () => clock });
  const ff = history.forBrowser('firefox');
  const h = harness({ history: ff });
  const action = name => ({ action: 'io.github.minjungw00.musicdeckbridge.' + name });
  const up = action('volumeup'), down = action('volumedown'), dial = action('volume');
  const key = action('nowplaying'), toggle = action('toggle');
  async function send(button, type, amount, reason) {
    const poll = h.channel();
    const result = h.commands.request(type, amount, { action: button });
    h.commands.acknowledge(poll.replies[0].data.commands[0].id, !reason, reason);
    assert.equal(await result, !reason);
  }
  await send(up,'volume_delta',3,'player-rejected');
  await send(down,'volume_delta',-3);
  assert.equal(history.latest.recovered,false);
  assert.equal(h.commands.errorFor(up),'player-rejected');
  await send(key,'toggle',0,'autoplay-blocked');
  await send(dial,'volume_delta',1);
  assert.equal(h.commands.errorFor(up),'');
  assert.equal(history.latest.recovered,false);
  await send(toggle,'toggle',0);
  ff.observe(['1',{ playing:true, playbackConfirmed:false, lastMediaSyncAt:++clock }]);
  assert.equal(h.commands.errorFor(key),'autoplay-blocked');
  ff.observe(['1',{ playing:true, playbackConfirmed:true, lastMediaSyncAt:++clock }]);
  assert.equal(h.commands.errorFor(key),'');
  assert.equal(history.latest.recovered,true);
});

test('switching cancels pending Deck launches without disconnecting the old browser or its popup', async () => {
  const old = harness(), selected = harness();
  old.session.browser = 'chrome';
  selected.session.browser = 'firefox';
  const pending = old.commands.request('toggle');
  const popup = old.commands.request('mute', 0, { playerKey: 'existing-song' });
  old.commands.cancelDeck();
  assert.equal(await pending, null);
  const next = selected.commands.request('next');
  await old.advance(2100);
  await selected.advance(2100);
  assert.deepEqual(old.launches, []);
  assert.deepEqual(selected.launches, [{ browser: 'firefox', openMusic: false }]);
  const previous = old.channel().replies[0].data.commands[0];
  assert.equal(previous.source, 'popup');
  old.commands.acknowledge(previous.id, true);
  assert.equal(await popup, true);
  const active = selected.channel().replies[0].data.commands[0];
  assert.equal(active.type, 'next');
  selected.commands.acknowledge(active.id, true);
  assert.equal(await next, true);
});

test('first sync does not imply unsupported queue controls or override a negotiated poll', () => {
  const h = harness();
  h.commands.expectBrowserChannel();
  assert.equal(h.commands.repeatError, 'repeat-unavailable');
  h.channel(true, false);
  h.commands.expectBrowserChannel();
  assert.equal(h.commands.repeatError, 'repeat-update-required');
  h.commands.reset();
  assert.equal(h.commands.repeatError, 'repeat-unavailable');
});

test('repeat requires an eligible player and an advertised capability on the paired channel', async () => {
  const track = { title: 'Song', trackId: 'aaaaaaaaaaa', repeatMode: 'NONE', lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['12', track] });
  const legacy = h.channel(true);
  assert.equal(await h.commands.request('repeat'), false);
  assert.equal(h.commands.repeatError, 'repeat-update-required');
  assert.deepEqual(legacy.replies, []);
  const play = h.commands.request('toggle');
  h.commands.acknowledge(legacy.replies[0].data.commands[0].id, true);
  assert.equal(await play, true);

  const current = h.channel(true, true);
  const repeat = h.commands.request('repeat');
  const [command] = current.replies[0].data.commands;
  assert.deepEqual([command.type, command.preferredTabId, command.playerKey], ['repeat', 12, track.trackId]);
  h.commands.acknowledge(command.id, true);
  assert.equal(await repeat, true);
  track.repeatMode = null;
  const nextPoll = h.channel(true, true);
  assert.equal(await h.commands.request('repeat'), false);
  assert.equal(h.commands.repeatError, 'repeat-unavailable');
  nextPoll.close();
});

test('stale popup and queue inputs require a refresh-capable poll and the original page', async () => {
  const track = { title: 'Song', trackId: 'aaaaaaaaaaa', pageId: 'doc', repeatMode: 'ONE',
    shuffleEnabled: false, lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['12', track] });
  await h.advance(36000);
  const popup = { playerKey: track.trackId };
  const legacy = h.channel(true, true);
  assert.equal(await h.commands.request('repeat'), false);
  assert.equal(await h.commands.request('volume_set', 27, popup), false);
  legacy.close();
  for (const type of ['repeat', 'shuffle', 'volume_set']) {
    const poll = h.channel(true, true, true, [12], true);
    const result = type === 'volume_set' ? h.commands.request(type, 27, popup) : h.commands.request(type);
    const [input] = poll.replies[0].data.commands;
    assert.equal(input.refreshPlayer, true);
    assert.deepEqual([input.preferredTabId, input.pageId, input.playerKey], [12, 'doc', track.trackId]);
    h.commands.acknowledge(input.id, true);
    assert.equal(await result, true);
  }
  delete track.pageId;
  h.channel(true, true, true, [12], true);
  assert.equal(await h.commands.request('shuffle'), false);
  assert.equal(await h.commands.request('volume_set', 27, popup), false);
});

test('a track-bound popup Repeat does not launch Chrome or fall through to an older extension', async () => {
  const h = harness({ selected: ['12', { title: 'Song', artist: 'Artist', repeatMode: 'ONE', lastMediaSyncAt: 1000 }] });
  h.channel(true, true).close();
  const waiting = h.commands.request('repeat', 0, { playerKey: '["Song","Artist"]' });
  await h.advance(2000);
  assert.deepEqual(h.launches, []);
  const older = h.channel(true);
  assert.equal(await waiting, false);
  assert.equal(h.commands.lastError, 'repeat-update-required');
  assert.deepEqual(older.replies, []);
  older.close();
});

test('Stream Deck Repeat and Shuffle await Chrome startup even when the last tab left a fresh snapshot', async () => {
  const track = { title: 'Last song', playlistId: 'PLoriginal', playlistEpoch: 'retired', trackEpoch: 'old', trackId: 'aaaaaaaaaaa', repeatMode: 'ONE', shuffleEnabled: false, lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['12', track] });
  h.channel(true, true, true).close();
  const repeat = h.commands.request('repeat');
  const shuffle = h.commands.request('shuffle');
  await h.advance(2000);
  assert.deepEqual(h.launches, [{ openMusic: false }]);
  // Reconciliation removes the old tab when the restarted worker connects.
  track.playlistId = 'PLchanged';
  h.select(null);
  await h.advance(3000);
  for (const [index, [type, request]] of [['repeat', repeat], ['shuffle', shuffle]].entries()) {
    const poll = h.channel(true, true, true, []);
    const [command] = poll.replies[0].data.commands;
    assert.equal(command.type, type);
    assert.equal(command.queueStartup, true);
    assert.equal(command.playlistId, 'PLoriginal');
    assert.equal(command.playlistEpoch, undefined);
    assert.equal(command.trackEpoch, undefined);
    assert.equal(command.nativeLaunched, index === 0);
    assert.equal(command.preferredTabId, null);
    assert.equal(command.playerKey, undefined);
    h.commands.acknowledge(command.id, true);
    assert.equal(await request, true);
  }
  assert.deepEqual([track.repeatMode, track.shuffleEnabled], ['ONE', false]);
});

test('a deferred queue input does not reach an extension without startup support', async () => {
  const h = harness();
  const shuffle = h.commands.request('shuffle');
  const older = h.channel(true, true);
  assert.equal(await shuffle, false);
  assert.equal(h.commands.lastError, 'shuffle-update-required');
  assert.deepEqual(older.replies, []);
  older.close();
  await h.advance(2000);
  assert.deepEqual(h.launches, []);
});

test('a brief gap between polls keeps a live queue input bound to the same tab', async () => {
  const track = { title: 'Song', playlistEpoch: 'original', trackEpoch: 'before', trackId: 'aaaaaaaaaaa', shuffleEnabled: false, lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['12', track] });
  h.channel(true, true).close();
  const request = h.commands.request('shuffle');
  track.playlistEpoch = track.trackEpoch = 'changed';
  // The selected player can change between polls. Never silently switch a
  // live request to that player while the original tab still exists.
  h.select(['15', { ...track, trackId: 'bbbbbbbbbbb' }]);
  const poll = h.channel(true, true, false, [12, 15]);
  const [command] = poll.replies[0].data.commands;
  assert.equal(command.playlistEpoch, 'original');
  assert.equal(command.trackEpoch, 'before');
  assert.equal(command.queueStartup, undefined);
  assert.equal(command.playerKey, track.trackId);
  assert.equal(command.preferredTabId, 12);
  h.commands.acknowledge(command.id, true);
  assert.equal(await request, true);
  await h.advance(2000);
  assert.deepEqual(h.launches, []);
});

test('strict popup input waits for the browser channel even before its first poll instead of using the legacy queue', async () => {
  const h = harness({ selected: ['12', { title: 'Song', artist: 'Artist', volume: 50 }] });
  let finished = false;
  const input = h.commands.request('volume_set', 0, { playerKey: 'selected-track' }).then(ok => { finished = true; return ok; });
  await Promise.resolve();
  assert.equal(finished, false);
  assert.deepEqual(h.commands.dispatch('12'), []);
  const poll = h.channel(true), command = poll.replies[0].data.commands[0];
  assert.equal(command.type, 'volume_set'); assert.equal(command.amount, 0);
  assert.equal(command.playerKey, 'selected-track');
  h.commands.acknowledge(command.id, true);
  assert.equal(await input, true);
  assert.equal(h.timers.size, 0);
});

test('browser commands remain ordered, delivered once and settle only on their own acknowledgment', async () => {
  const h = harness();
  const first = h.commands.request('next'), second = h.commands.request('prev');
  const a = h.channel(), firstId = a.replies[0].data.commands[0].id;
  const b = h.channel();
  assert.equal(b.replies.length, 0, 'a delivered command waits for its ACK');
  h.commands.acknowledge(firstId, true);
  assert.equal(await first, true);
  const secondId = b.replies[0].data.commands[0].id;
  assert.equal(b.replies[0].data.commands[0].type, 'prev');
  h.commands.acknowledge(firstId, false, 'player-error');
  assert.equal(h.commands.lastError, '', 'a duplicate ACK cannot change completed results');
  h.commands.acknowledge(secondId, true);
  assert.equal(await second, true);
  assert.equal(h.timers.size, 0);
});

test('opted-in delivery lets Pause pass an unconfirmed Previous and ignores late older errors', async () => {
  const h = harness();
  const previous = h.commands.request('prev'), pause = h.commands.request('toggle');
  const a = h.channel(true), b = h.channel(true);
  assert.equal(b.replies.length, 1);
  h.commands.acknowledge(b.replies[0].data.commands[0].id, true);
  assert.equal(await pause, true);
  h.commands.acknowledge(a.replies[0].data.commands[0].id, false, 'playback-unconfirmed');
  assert.equal(await previous, false);
  assert.equal(h.commands.lastError, '', 'late failure cannot overwrite the current input result');
});

test('superseded verification is cancellation and not a failed user input', async () => {
  const h = harness(), request = h.commands.request('prev');
  const channel = h.channel(true);
  h.commands.acknowledge(channel.replies[0].data.commands[0].id, false, 'command-superseded');
  assert.equal(await request, null);
  assert.equal(h.commands.lastError, '');
});

test('concurrent delivery remains bounded and resumes after one final acknowledgment', async () => {
  const h = harness();
  const requests = Array.from({ length: 9 }, () => h.commands.request('next'));
  const channels = Array.from({ length: 9 }, () => h.channel(true));
  assert.equal(channels[8].replies.length, 0);
  h.commands.acknowledge(channels[0].replies[0].data.commands[0].id, true);
  assert.equal(channels[8].replies.length, 1);
  h.commands.reset();
  await Promise.all(requests);
  assert.equal(h.timers.size, 0);
});

test('a dropped idle poll lets a new Deck input launch after a lost ACK without replaying the old input', async () => {
  const h = harness();
  const old = h.commands.request('volume_delta', 4);
  await h.advance(2000);
  const [sent] = h.channel(true, true, true, []).replies[0].data.commands;
  assert.equal(sent.nativeLaunched, true);
  h.select(['12', { title: 'Song', pageId: 'old', lastMediaSyncAt: 3000 }]);
  h.channel(true, true, true, [12]).close();
  await h.advance(3000);
  assert.equal(h.launches.length, 1, 'a lost reply alone must not trigger launch');
  const fresh = h.commands.request('toggle');
  await h.advance(2100);
  assert.equal(h.launches.length, 2);
  const poll = h.channel(true, true, true, []);
  const [next] = poll.replies[0].data.commands;
  assert.equal(next.type, 'toggle');
  assert.equal(next.nativeLaunched, true);
  assert.equal(next.pageId, undefined);
  h.commands.acknowledge(next.id, true);
  assert.equal(await fresh, true);
  h.commands.acknowledge(sent.id, true);
  assert.equal(await old, true);
  assert.equal(h.timers.size, 0);
});

for (const gap of ['dropped poll', 'exit between polls']) {
  test(`a new input after ${gap} is independent of eight lost acknowledgments`, async () => {
    const h = harness({ selected: ['1', { title: 'Song', pageId: 'old', lastMediaSyncAt: 1000 }] });
    const old = [];
    for (let i = 0; i < 8; i++) {
      const poll = h.channel(true, true, true, [1]);
      const result = h.commands.request('volume_delta', 4);
      old.push({ result, id: poll.replies[0].data.commands[0].id });
    }
    if (gap === 'dropped poll') h.channel(true).close();
    await h.advance(5000);
    if (gap === 'exit between polls') h.session.online = false;
    const fresh = h.commands.request('toggle');
    await h.advance(2000);
    assert.equal(h.launches.length, 1);
    const poll = h.channel(true, true, true, []);
    assert.equal(poll.replies.length, 1);
    const [next] = poll.replies[0].data.commands;
    assert.equal(next.type, 'toggle');
    assert.equal(next.nativeLaunched, true);
    h.commands.acknowledge(next.id, true);
    assert.equal(await fresh, true);
    h.commands.acknowledge(old[0].id, true);
    assert.equal(await old[0].result, true);
    await h.advance(40000);
    assert.equal(h.launches.length, 1);
    assert.equal(h.commands.lastError, '');
    assert.equal(h.timers.size, 0);
  });
}

for (const type of ['open', 'toggle']) {
  test(`reconnecting before ${type} releases lost deliveries even within the grace period`, async () => {
    const h = harness();
    const old = [];
    for (let i = 0; i < (type === 'open' ? 1 : 8); i++) {
      const poll = h.channel(true, true, true, [1], true, 'original');
      const result = h.commands.request(type === 'open' ? 'open' : 'volume_delta', 4);
      old.push({ result, id: poll.replies[0].data.commands[0].id });
    }
    const freshPoll = h.channel(true, true, true, [], true, 'restarted');
    const input = h.commands.request(type);
    assert.equal(freshPoll.replies.length, 1);
    const [fresh] = freshPoll.replies[0].data.commands;
    assert.equal(fresh.type, type);
    assert.equal(fresh.nativeLaunched, false);
    h.commands.acknowledge(fresh.id, true);
    assert.equal(await input, true);
    for (const item of old) {
      h.commands.acknowledge(item.id, false, 'player-error');
      assert.equal(await item.result, null);
    }
    assert.equal(h.commands.lastError, '');
    assert.equal(h.timers.size, 0);
  });
}

for (const type of ['toggle', 'open', 'volume_delta']) {
  test(`fresh ${type} during the contact grace period launches once if the browser stays silent`, async () => {
    const h = harness({ selected: ['1', { title: 'Song', pageId: 'old', lastMediaSyncAt: 1000 }] });
    Object.assign(h.session, { online: true, contactUntil: 4000 });
    const poll = h.channel(true, true, true, [1]);
    const old = h.commands.request(type === 'open' ? 'open' : 'next');
    const [sent] = poll.replies[0].data.commands;
    await h.advance(1400);
    const input = h.commands.request(type, type === 'volume_delta' ? 4 : 0);
    await h.advance(1599);
    assert.equal(h.launches.length, 0);
    h.session.online = false;
    await h.advance(1);
    await h.advance(400);
    assert.equal(h.launches.length, 1);
    const [fresh] = h.channel(true, true, true, []).replies[0].data.commands;
    assert.equal(fresh.nativeLaunched, true);
    assert.equal(fresh.type, type);
    assert.notEqual(fresh.id, sent.id);
    h.commands.acknowledge(fresh.id, true);
    h.commands.acknowledge(sent.id, false, 'player-error');
    assert.equal(await input, true);
    assert.equal(await old, null);
    assert.equal(h.timers.size, 0);
  });
}

for (const acknowledged of [true, false]) {
  test(`a final ${acknowledged ? 'ACK' : 'sync'} just after input renews the wait for a missing poll`, async () => {
    const h = withOriginalTab();
    const poll = h.channel(true, true, true, [1], true, 'original');
    Object.assign(h.session, { online: true, contactUntil: 4000 });
    const old = h.commands.request('volume_delta', 4);
    const [sent] = poll.replies[0].data.commands;
    await h.advance(250);
    const input = h.commands.request('toggle');
    await h.advance(100);
    h.session.contactUntil = 4350;
    if (acknowledged) h.commands.acknowledge(sent.id, true);
    await h.advance(2650);
    assert.equal(h.commands.lastError, '');
    assert.equal(h.launches.length, 0);
    h.session.online = false;
    await h.advance(350);
    await h.advance(1);
    assert.equal(h.launches.length, 1);
    const [fresh] = h.channel(true, true, true, [2], true, 'new').replies[0].data.commands;
    assert.equal(fresh.type, 'toggle');
    assert.equal(fresh.nativeLaunched, true);
    assert.notEqual(fresh.id, sent.id);
    h.commands.acknowledge(fresh.id, true);
    h.commands.acknowledge(sent.id, false, 'player-error');
    assert.equal(await input, true);
    assert.equal(await old, acknowledged ? true : null);
    assert.equal(h.commands.lastError, '');
    assert.equal(h.timers.size, 0);
  });
}

test('crossing the renewed contact deadline during a session read preserves the waiting input', async () => {
  let crossDeadline = false;
  const h = harness({
    selected: ['1', { title: 'Song', pageId: 'old', lastMediaSyncAt: 1000 }],
    getSession() {
      const snapshot = { ...h.session };
      if (crossDeadline) {
        crossDeadline = false;
        h.jump(1);
        h.session.online = false;
      }
      return snapshot;
    },
  });
  Object.assign(h.session, { online: true, contactUntil: 4000 });
  const poll = h.channel(true, true, true, [1], true, 'original');
  const old = h.commands.request('volume_delta', 4);
  const [sent] = poll.replies[0].data.commands;
  const input = h.commands.request('toggle');
  // A final sync extends the original timer by one millisecond. The
  // session still reports online when the original timer starts.
  h.session.contactUntil = 4001;
  crossDeadline = true;
  await h.advance(3000);
  assert.equal(h.launches.length, 0);
  await h.advance(1); // Recheck the expired session.
  await h.advance(1); // Run the scheduled launch.
  assert.equal(h.launches.length, 1);
  const [fresh] = h.channel(true, true, true, [2], true, 'new').replies[0].data.commands;
  assert.equal(fresh.type, 'toggle');
  assert.equal(fresh.nativeLaunched, true);
  assert.equal(fresh.preferredTabId, 2);
  assert.equal(fresh.restoredTab, true);
  h.commands.acknowledge(fresh.id, true);
  h.commands.acknowledge(sent.id, false);
  assert.deepEqual(await Promise.all([old, input]), [null, true]);
  assert.equal(h.timers.size, 0);
});

for (const reconnect of ['during grace', 'after launch']) {
  test(`an ACK between fresh inputs keeps a single startup batch when reconnecting ${reconnect}`, async () => {
    for (const ids of [[], [2]]) {
      const h = withOriginalTab();
      const poll = h.channel(true, true, true, [1], true, 'original');
      Object.assign(h.session, { online: true, contactUntil: 4000 });
      const old = h.commands.request('volume_delta', 4);
      await h.advance(250);
      const play = h.commands.request('toggle');
      await h.advance(100);
      h.session.contactUntil = 4350;
      h.commands.acknowledge(poll.replies[0].data.commands[0].id, true);
      assert.equal(await old, true);
      await h.advance(100);
      const next = h.commands.request('next');
      await h.advance(2000);
      await h.advance(220);
      if (reconnect === 'after launch') {
        await h.advance(330); // Original grace ends. The ACK renewed it.
        h.session.online = false;
        await h.advance(350);
        await h.advance(1);
      }
      const launches = reconnect === 'after launch' ? 1 : 0;
      assert.equal(h.launches.length, launches);
      for (const type of ['toggle', 'next']) {
        const response = h.channel(true, true, true, ids, true, 'restarted');
        assert.equal(response.replies.length, 1);
        const [delivery] = response.replies[0].data.commands;
        assert.equal(delivery.type, type);
        assert.equal(delivery.nativeLaunched, launches === 1 && type === 'toggle');
        assert.equal(delivery.startup, true);
        assert.equal(delivery.pageId, undefined);
        if (ids.length) assert.equal(delivery.preferredTabId, ids[0]);
        h.commands.acknowledge(delivery.id, true);
      }
      assert.deepEqual(await Promise.all([play, next]), [true, true]);
      await h.advance(45000);
      assert.equal(h.launches.length, launches);
      assert.equal(h.timers.size, 0);
    }
  });
}

test('continued status traffic cannot make a live Toggle launch after the browser eventually exits', async () => {
  const h = withOriginalTab();
  h.channel(true, true, true, [1], true, 'original');
  Object.assign(h.session, { online: true, contactUntil: 4000 });
  const old = h.commands.request('next');
  const input = h.commands.request('toggle');
  h.session.contactUntil = 5500;
  await h.advance(3000);
  h.session.contactUntil = 7000;
  await h.advance(1500);
  h.session.online = false;
  await h.advance(1500);
  await h.advance(2000);
  assert.equal(await input, false);
  assert.equal(h.commands.lastError, 'command-timeout');
  assert.deepEqual(h.launches, []);
  h.commands.cancelDeck();
  assert.equal(await old, null);
  assert.equal(h.timers.size, 0);
});

test('Open during a short polling gap still shares a successful delivery', async () => {
  const h = harness();
  Object.assign(h.session, { online: true, contactUntil: 4000 });
  const poll = h.channel(true);
  const results = [h.commands.request('open'), h.commands.request('open'), h.commands.request('open')];
  const next = h.channel(true);
  h.commands.acknowledge(poll.replies[0].data.commands[0].id, true);
  assert.deepEqual(await Promise.all(results), [true, true, true]);
  await h.advance(4000);
  assert.equal(next.replies.length, 0);
  assert.equal(h.launches.length, 0);
  next.close();
  assert.equal(h.timers.size, 0);
});

test('an unknown browser error cannot claim an internal coalesced Open result', async () => {
  const h = harness();
  const poll = h.channel(true);
  const input = h.commands.request('open');
  h.commands.acknowledge(poll.replies[0].data.commands[0].id, false, 'coalesced');
  assert.equal(await input, false);
  assert.equal(h.commands.lastError, 'command-failed');
  assert.equal(h.timers.size, 0);
});

test('a replacement worker arriving during the grace period takes only the fresh Open', async () => {
  const h = harness();
  Object.assign(h.session, { online: true, contactUntil: 4000 });
  const poll = h.channel(true, true, true, [1], true, 'first');
  const previous = h.commands.request('open');
  const fresh = h.commands.request('open');
  const next = h.channel(true, true, true, [], true, 'second');
  const [delivery] = next.replies[0].data.commands;
  assert.equal(delivery.type, 'open');
  h.commands.acknowledge(poll.replies[0].data.commands[0].id, false, 'player-error');
  h.commands.acknowledge(delivery.id, true);
  assert.deepEqual(await Promise.all([previous, fresh]), [null, true]);
  assert.equal(h.commands.lastError, '');
  assert.equal(h.timers.size, 0);
});

test('a delayed timer drops an expired volume step but still launches for a fresh transport input', async () => {
  const h = withOriginalTab();
  const poll = h.channel(true, true, true, [1], true, 'original');
  Object.assign(h.session, { online: true, contactUntil: 4000 });
  const old = h.commands.request('mute');
  await h.advance(250);
  const expired = h.commands.request('volume_delta', 4);
  await h.advance(1250); // The ACK arrives outside the volume dispatch window.
  h.session.contactUntil = 5500;
  h.commands.acknowledge(poll.replies[0].data.commands[0].id, true);
  assert.equal(await old, true);
  await h.advance(100);
  const fresh = h.commands.request('next');
  h.session.online = false;
  await h.advance(2900); // Both timers run together when the newer grace period ends.
  await h.advance(1);
  assert.equal(await expired, false);
  assert.equal(h.commands.lastError, '');
  assert.equal(h.launches.length, 1);
  const response = h.channel(true, true, true, [2], true, 'restarted');
  const [delivery] = response.replies[0].data.commands;
  assert.equal(delivery.type, 'next');
  assert.equal(delivery.nativeLaunched, true);
  h.commands.acknowledge(delivery.id, true);
  assert.equal(await fresh, true);
  assert.equal(h.timers.size, 0);
});

test('a suspended timer cannot launch a stale input after the grace period', async () => {
  const history = createDeckHistory();
  const h = harness({ history: history.forBrowser('firefox') });
  const action = { action: 'io.github.minjungw00.musicdeckbridge.toggle' };
  Object.assign(h.session, { online: true, contactUntil: 4000 });
  h.channel(true);
  const old = h.commands.request('next');
  const stale = h.commands.request('toggle', 0, { action });
  h.session.online = false;
  await h.advance(40000);
  await h.advance(6000);
  assert.equal(await old, null);
  assert.equal(await stale, false);
  assert.equal(h.commands.errorFor(action), 'command-timeout');
  assert.equal(history.latest.error, 'command-timeout');
  assert.deepEqual(h.launches, []);
  assert.equal(h.timers.size, 0);
});

test('cancelling a pending Open during the contact grace period cancels its duplicate too', async () => {
  const h = harness();
  Object.assign(h.session, { online: true, contactUntil: 4000 });
  h.channel(true);
  const inputs = [h.commands.request('open'), h.commands.request('open')];
  h.commands.cancelDeck();
  assert.deepEqual(await Promise.all(inputs), [null, null]);
  assert.equal(h.timers.size, 0);
});

test('a slow initial receipt retains subsequent cold inputs in order', async () => {
  const h = harness();
  const first = h.commands.request('toggle');
  await h.advance(2000);
  const [sent] = h.channel(true, true, true, [], true, 'same').replies[0].data.commands;
  Object.assign(h.session, { online: true, contactUntil: 6000 });
  const inputs = [h.commands.request('toggle'), h.commands.request('volume_delta', 4)];
  await h.advance(2300);
  h.session.contactUntil += 2000;
  await h.advance(1700);
  for (const type of ['toggle', 'volume_delta']) {
    const poll = h.channel(true, true, true, [1], true, 'same');
    assert.equal(poll.replies.length, 1);
    const [next] = poll.replies[0].data.commands;
    assert.equal(next.type, type);
    assert.equal(next.startup, true);
    assert.equal(next.nativeLaunched, false);
    h.commands.acknowledge(next.id, true);
  }
  h.commands.acknowledge(sent.id, true);
  assert.deepEqual(await Promise.all([first, ...inputs]), [true, true, true]);
  assert.equal(h.launches.length, 1);
  assert.equal(h.timers.size, 0);
});

test('Open coalesces within the new connection only', async () => {
  const h = harness();
  const poll = h.channel(true);
  const old = h.commands.request('open');
  const [first] = poll.replies[0].data.commands;
  h.channel(true).close();
  const fresh = [h.commands.request('open'), h.commands.request('open')];
  await h.advance(2000);
  assert.equal(h.launches.length, 1);
  const [next] = h.channel(true, true, true, []).replies[0].data.commands;
  assert.notEqual(next.id, first.id);
  assert.equal(next.type, 'open');
  h.commands.acknowledge(next.id, true);
  assert.deepEqual(await Promise.all(fresh), [true, true]);
  h.commands.acknowledge(first.id, true);
  assert.equal(await old, true);
  assert.equal(h.timers.size, 0);
});

test('an old delivery timing out cannot promote a blocked Toggle to startup Play', async () => {
  const h = harness({ selected: ['1', { title: 'Song', pageId: 'old', lastMediaSyncAt: 1000 }] });
  h.channel(true);
  const old = h.commands.request('volume_delta', 4);
  await h.advance(5000);
  h.session.online = true;
  const blocked = h.commands.request('toggle');
  await h.advance(40000);
  await h.advance(2000);
  assert.deepEqual(h.launches, []);
  const poll = h.channel(true, true, true, []);
  assert.equal(poll.replies.length, 0);
  assert.equal(await old, false);
  assert.equal(await blocked, false);
  poll.close();
});

test('a delivered command never triggers native fallback or replay after timeout', async () => {
  const h = harness(), input = h.commands.request('next');
  const a = h.channel();
  assert.equal(a.replies[0].data.commands.length, 1);
  await h.advance(45000);
  assert.equal(await input, false);
  assert.equal(h.commands.lastError, 'command-timeout');
  assert.deepEqual(h.launches, []);
  const b = h.channel();
  assert.equal(b.replies.length, 0);
  b.close();
  assert.equal(h.timers.size, 0);
});

test('session replacement rejects polls, clears pending inputs and prevents stale acknowledgments', async () => {
  const h = harness(), first = h.commands.request('next'), second = h.commands.request('prev');
  const a = h.channel(), deliveredId = a.replies[0].data.commands[0].id;
  const waiting = h.channel();
  h.commands.reset();
  assert.equal(await first, false);
  assert.equal(await second, false);
  assert.equal(waiting.replies[0].status, 401);
  h.commands.acknowledge(deliveredId, true);
  assert.equal(h.commands.lastError, '');
  await h.advance(45000);
  assert.deepEqual(h.launches, []);
  assert.equal(h.timers.size, 0);
});

test('independent instances retain only their own latest failure until success or reset', async () => {
  const h = harness(), left = {}, right = {};
  function send(action, type = 'prev') {
    const result = h.commands.request(type, 0, { action });
    const id = h.channel(true).replies[0].data.commands[0].id;
    return reason => { h.commands.acknowledge(id, !reason, reason); return result; };
  }
  const first = send(left), second = send(right);
  await second('player-error');
  await first('player-not-ready');
  assert.equal(h.commands.lastError, 'player-error');
  assert.equal(h.commands.errorFor(left), 'player-not-ready');
  assert.equal(h.commands.errorFor(right), 'player-error');
  const older = send(left);
  await send(left)();
  await older('playback-unconfirmed');
  assert.equal(h.commands.lastError, '');
  assert.equal(h.commands.errorFor(left), '');
  assert.equal(h.commands.errorFor(right), 'player-error');
  await send(undefined, 'toggle')();
  assert.equal(h.commands.errorFor(right), 'player-error');
  h.commands.reset();
  assert.equal(h.commands.errorFor(right), '');
});

test('queued live input retains its original document even when the tab updates before polling', async () => {
  const state = { title: 'Song', pageId: 'first', lastMediaSyncAt: 1000, playing: true };
  const h = harness({ selected: ['12', state] });
  h.channel(true).close();
  const input = h.commands.request('next');
  h.select(['12', { ...state, pageId: 'second' }]);
  const [request] = h.channel(true).replies[0].data.commands;
  assert.equal(request.pageId, 'first');
  h.commands.acknowledge(request.id, false, 'player-changed');
  assert.equal(await input, false);
});

test('an empty poll cannot detach a live input or revive a backlog behind another control', async () => {
  const h = harness();
  const first = h.channel(true, true, true, []);
  h.select(['12', { title: 'Song', lastMediaSyncAt: 1000, playing: true, pageId: 'original' }]);
  const input = h.commands.request('next');
  const [sent] = first.replies[0].data.commands;
  assert.equal(sent.pageId, 'original');
  const stale = h.commands.request('prev');
  await h.advance(2100);
  const second = h.channel(true, true, true, []);
  assert.equal(second.replies.length, 0);
  assert.equal(await stale, false);
  h.commands.acknowledge(sent.id, true);
  assert.equal(await input, true);
});

const originalPage = '12345678-1234-4123-8123-123456789abc';
function withOriginalTab() {
  const h = harness({ selected: ['1', { title: 'Song', pageId: originalPage, lastMediaSyncAt: 1000 }] });
  h.channel(true, true, true, [1], true, 'original').close();
  return h;
}

for (const id of [1, 2]) {
  test(`a restarted worker can receive a Deck batch on restored tab ${id}`, async () => {
    const h = withOriginalTab();
    const types = ['toggle', 'next', 'prev', 'mute', 'volume_delta'];
    const inputs = types.map(type => h.commands.request(type, type === 'volume_delta' ? 4 : 0));
    await h.advance(2050);
    for (const [i, type] of types.entries()) {
      const poll = h.channel(true, true, true, [id], true, 'new');
      assert.equal(poll.replies.length, 1);
      const [delivery] = poll.replies[0].data.commands;
      assert.equal(delivery.type, type);
      assert.equal(delivery.preferredTabId, id);
      assert.equal(delivery.pageId, undefined);
      assert.equal(delivery.startup, true);
      assert.equal(delivery.restoredTab, true);
      assert.equal(delivery.nativeLaunched, i === 0);
      h.commands.acknowledge(delivery.id, true);
    }
    assert.deepEqual(await Promise.all(inputs), types.map(() => true));
    assert.equal(h.launches.length, 1);
    assert.equal(h.timers.size, 0);
  });
}

for (const delay of [450, 1990]) {
  test(`restored tabs receive the entire batch after an early reconnect at ${delay} ms`, async () => {
    for (const id of [1, 2]) {
      const h = withOriginalTab();
      const types = ['toggle', 'volume_delta', 'next', 'toggle'];
      const inputs = types.map(type => h.commands.request(type, type === 'volume_delta' ? 4 : 0));
      await h.advance(delay);
      for (const [index, type] of types.entries()) {
        const poll = h.channel(true, true, true, [id], true, 'new');
        assert.equal(poll.replies.length, 1);
        const [command] = poll.replies[0].data.commands;
        assert.equal(command.type, type);
        assert.equal(command.pageId, undefined);
        assert.equal(command.preferredTabId, id);
        assert.equal(command.restoredTab, true);
        assert.equal(command.startup, true);
        assert.equal(command.nativeLaunched, false);
        assert.equal(command.resumeFromPageId, index === 0 ? originalPage : undefined);
        h.commands.acknowledge(command.id, true);
      }
      assert.deepEqual(await Promise.all(inputs), types.map(() => true));
      await h.advance(3000);
      assert.deepEqual(h.launches, []);
      assert.equal(h.timers.size, 0);
    }
  });
}

test('a reused tab ID accepts inputs between the new poll and the first fresh snapshot', async () => {
  const h = withOriginalTab();
  const first = h.channel(true, true, true, [1], true, 'new');
  const play = h.commands.request('toggle');
  const [sent] = first.replies[0].data.commands;
  assert.equal(sent.restoredTab, true);
  assert.equal(sent.resumeFromPageId, originalPage);
  assert.equal(sent.pageId, undefined);
  const volume = h.commands.request('volume_delta', 4);
  const next = h.commands.request('next');
  await h.advance(2200);
  h.select(['1', { title: 'Song', pageId: 'new-document', lastMediaSyncAt: 3200 }]);
  h.commands.acknowledge(sent.id, true);
  for (const type of ['volume_delta', 'next']) {
    const poll = h.channel(true, true, true, [1], true, 'new');
    const [command] = poll.replies[0].data.commands;
    assert.equal(command.type, type);
    assert.equal(command.preferredTabId, 1);
    assert.equal(command.restoredTab, true);
    assert.equal(command.pageId, undefined);
    assert.equal(command.resumeFromPageId, undefined);
    h.commands.acknowledge(command.id, true);
  }
  assert.deepEqual(await Promise.all([play, volume, next]), [true, true, true]);
  const normal = h.channel(true, true, true, [1], true, 'new');
  const pause = h.commands.request('toggle');
  const [current] = normal.replies[0].data.commands;
  assert.equal(current.pageId, 'new-document');
  assert.equal(current.restoredTab, undefined);
  h.commands.acknowledge(current.id, true);
  assert.equal(await pause, true);
  assert.equal(h.launches.length, 0);
  assert.equal(h.timers.size, 0);
});

test('a contact gap identifies a new connection only when the worker cannot identify itself', async () => {
  for (const [first, next, gap, restored] of [
    [undefined, undefined, false, false], [undefined, undefined, true, true],
    ['same', 'same', true, false], ['first', 'second', false, true],
    [undefined, 'new', false, true], ['old', undefined, false, true],
  ]) {
    const h = harness({ selected: ['1', { title: 'Song', pageId: originalPage, workerId: first }] });
    h.session.contactEpoch = 1;
    h.channel(true, true, true, [1], false, first);
    if (gap) h.session.contactEpoch++;
    const poll = h.channel(true, true, true, [1], false, next);
    const input = h.commands.request('toggle');
    const [command] = poll.replies[0].data.commands;
    assert.equal(command.pageId, restored ? undefined : originalPage);
    assert.equal(command.resumeFromPageId, restored ? originalPage : undefined);
    h.commands.acknowledge(command.id, true);
    assert.equal(await input, true);
  }
});

test('a worker reconnect never detaches a fresh publication or a track-bound input', async () => {
  for (const [type, popup, published, ids] of [
    ['toggle', false, true, [1]], ['toggle', false, false, [1, 2]], ['next', true, false, [1]],
    ['like', false, false, [1]], ['shuffle', false, false, [1]],
  ]) {
    const h = withOriginalTab();
    h.select(['1', { title: 'Song', pageId: originalPage, lastMediaSyncAt: 1000,
      playerTrackId: 'aaaaaaaaaaa', shuffleEnabled: false, workerId: published ? 'new' : 'original' }]);
    const poll = h.channel(true, true, true, ids, true, 'new');
    const input = h.commands.request(type, 0, popup ? { playerKey: 'song' } : {});
    const [command] = poll.replies[0].data.commands;
    assert.equal(command.pageId, originalPage);
    assert.equal(command.restoredTab, undefined);
    h.commands.acknowledge(command.id, true);
    assert.equal(await input, true);
  }
});

test('startup cannot redirect an old input to an ambiguous restoration or detach a live page', async () => {
  for (const [worker, ids] of [['original', [1]], ['new', [2, 3]]]) {
    const h = withOriginalTab();
    const input = h.commands.request('toggle');
    await h.advance(2050);
    const poll = h.channel(true, true, true, ids, true, worker);
    assert.equal(poll.replies.length, 0);
    assert.equal(await input, false);
    poll.close();
  }
});

test('late live requests expire before a browser poll can dispatch them', async () => {
  const track = { title: 'Song', lastMediaSyncAt: 1000, playing: true, pageId: 'test' };
  const h = harness({ selected: ['12', track] });
  h.channel(true).close();
  const late = h.commands.request('prev');
  await h.advance(2100);
  const poll = h.channel(true, true, true, [12]);
  assert.equal(poll.replies.length, 0);
  assert.equal(await late, false);
  assert.equal(h.commands.lastError, 'command-timeout');
  const fresh = h.commands.request('toggle');
  const [command] = poll.replies[0].data.commands;
  assert.equal(command.issuedAt, 3100);
  await h.advance(2200);
  h.commands.acknowledge(command.id, true);
  assert.equal(await fresh, true, 'a dispatched command still has time to confirm');
});

test('a layout hint belongs to the browser and input that failed', async () => {
  const history = createDeckHistory();
  const track = { title: 'Song', artist: '', controlIssues: { prev: 'hidden' }, lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['4', track], history: history.forBrowser('firefox') });
  const action = { action: 'io.github.minjungw00.musicdeckbridge.prev' };
  const poll = h.channel();
  const result = h.commands.request('prev', 0, { action });
  track.controlIssues.prev = 'disabled';
  await h.advance(50);
  h.commands.acknowledge(poll.replies[0].data.commands[0].id, false, 'player-not-ready');
  assert.equal(await result, false);
  assert.equal(history.latest.controlIssue, 'hidden');
  assert.equal(history.latest.browser, 'firefox');
});

test('a cold Deck rating captures the saved song once and requires target support', async () => {
  for (const strictTargets of [true, false]) {
    let saved = { title: 'B', trackId: 'bbbbbbbbbbb', artist: 'Original' };
    const h = harness({ savedTrack: () => saved });
    const input = h.commands.request('like');
    saved.artist = 'Replacement';
    saved = { title: 'A', trackId: 'aaaaaaaaaaa' };
    const poll = h.channel(true, true, true, [1], true, 'worker', strictTargets);
    if (strictTargets) {
      const [command] = poll.replies[0].data.commands;
      assert.equal(command.trackKey, 'bbbbbbbbbbb');
      assert.equal(command.savedArtist, 'Original');
      h.commands.acknowledge(command.id, true);
      assert.equal(await input, true);
    } else {
      assert.equal(poll.replies.length, 0);
      assert.equal(await input, false);
      assert.equal(h.commands.lastError, 'target-update-required');
      poll.close();
    }
    assert.equal(h.timers.size, 0);
  }
});

test('a delivery reports only the time held by its own poll, even across a clock step', async () => {
  let offset = 0;
  const h = harness({ wallOffset: () => offset });
  h.channel(true);
  await h.advance(500);
  const poll = h.channel(true);
  offset = 2800;
  await h.advance(6500);
  const result = h.commands.request('volume_delta', 4);
  const [command] = poll.replies[0].data.commands;
  assert.equal(command.pollWaitMs, 6500);
  h.commands.acknowledge(command.id, true);
  assert.equal(await result, true);
});

test('clock corrections cannot consume or extend a queued command or change the launch decision', async () => {
  for (const jump of [0, 2503, -2503]) {
    let offset = 0;
    const h = harness({ wallOffset: () => offset });
    const first = h.channel(true, true, true, [1], true, 'old');
    Object.assign(h.session, { online: true, contactUntil: 4000 });
    const old = h.commands.request('volume_delta', 4);
    const input = h.commands.request('toggle');
    await h.advance(100);
    h.session.contactUntil = 4100;
    h.commands.acknowledge(first.replies[0].data.commands[0].id, true);
    assert.equal(await old, true);
    offset = jump;
    await h.advance(2900);
    h.session.online = false;
    await h.advance(100);
    await h.advance(1);
    assert.equal(h.launches.length, 1);
    const poll = h.channel(true, true, true, [], true, 'new');
    const [delivery] = poll.replies[0].data.commands;
    assert.equal(delivery.issuedAt, 1000 + jump);
    assert.equal(delivery.expiresAt, 46000 + jump);
    assert.equal(delivery.remainingMs, 45000 - 3101);
    h.commands.acknowledge(delivery.id, true);
    assert.equal(await input, true);
    assert.equal(h.timers.size, 0);
  }
});

test('suspension beyond the startup deadline cannot launch the browser before the expiry callback runs', async () => {
  const h = harness();
  const input = h.commands.request('toggle');
  // A suspended runtime may resume with both callbacks runnable.
  const launch = [...h.timers.values()].find(t => t.at === 3000);
  h.jump(46000);
  await launch.run();
  assert.deepEqual(h.launches, []);
  await h.advance(0);
  assert.equal(await input, false);
});

test('a slow native launch failure cannot reject a delivery already accepted by a new poll', async () => {
  const h = harness({ launch: async () => { throw new Error('launch failed'); } });
  const input = h.commands.request('toggle');
  const timer = [...h.timers.values()].find(t => t.at === 3000);
  h.jump(2000);
  const launching = timer.run();
  const [delivery] = h.channel(true).replies[0].data.commands;
  await launching;
  h.commands.acknowledge(delivery.id, true);
  assert.equal(await input, true);
  assert.equal(h.timers.size, 0);
});

test('reconnection permutations preserve delivery order, late ACK isolation and one launch per batch', async () => {
  for (const offset of [-2503, 0, 2503]) for (const ack of ['between', 'after', 'late', 'lost']) {
    for (const tabs of [[], [2], [2, 3], [3, 2]]) for (const early of [true, false]) {
      let wall = 0;
      const h = harness({ wallOffset: () => wall });
      const poll = ids => h.channel(true, true, true, ids, true, 'new');
      const original = h.channel(true, true, true, [1], true, 'original');
      Object.assign(h.session, { online: true, contactUntil: 4000 });
      const old = h.commands.request('mute');
      const [first] = original.replies[0].data.commands;
      const fresh = [h.commands.request('next')];
      wall = offset;
      if (ack === 'between') h.commands.acknowledge(first.id, true);
      fresh.push(h.commands.request('volume_delta', 4));
      if (ack === 'after') h.commands.acknowledge(first.id, true);
      if (!early) {
        h.session.online = false;
        await h.advance(3000);
        await h.advance(1);
      }
      const inputs = fresh.map(() => poll(tabs).replies[0].data.commands[0]);
      assert.deepEqual(inputs.map(i => i.type), ['next', 'volume_delta']);
      assert.equal(new Set([first.id, ...inputs.map(i => i.id)]).size, 3);
      assert.equal(inputs.filter(i => i.nativeLaunched).length, early ? 0 : 1);
      assert.equal(h.launches.length, early ? 0 : 1);
      if (ack !== 'lost') h.commands.acknowledge(first.id, true);
      for (const input of inputs.reverse()) {
        h.commands.acknowledge(input.id, true);
        h.commands.acknowledge(input.id, false, 'player-error');
      }
      await h.advance(46000);
      assert.equal(await old, ack === 'lost' ? null : true);
      assert.deepEqual(await Promise.all(fresh), [true, true]);
      assert.equal(h.commands.lastError, '');
      assert.equal(h.timers.size, 0);
    }
  }
});

test('a delayed grace callback applies the same final contact to every eligible input', async () => {
  for (const late of [false, true]) for (const order of [['next', 'mute'], ['mute', 'next']]) {
    const h = withOriginalTab();
    const poll = h.channel(true, true, true, [1], true, 'original');
    Object.assign(h.session, { online: true, contactUntil: 4000 });
    const old = h.commands.request('prev');
    const inputs = [];
    for (const type of order) {
      await h.advance(100);
      inputs.push(h.commands.request(type));
    }
    await h.advance(700);
    h.session.contactUntil = 4900;
    h.commands.acknowledge(poll.replies[0].data.commands[0].id, true);
    assert.equal(await old, true);
    if (!late) await h.advance(2100);
    h.session.online = false;
    await h.advance(late ? 3000 : 900);
    await h.advance(1);
    assert.equal(h.launches.length, 1);
    h.select(null);
    for (const type of order) {
      const channel = h.channel(true, true, true, [], true, 'new');
      const item = channel.replies[0]?.data.commands[0];
      assert.equal(item?.type, type);
      h.commands.acknowledge(item.id, true);
    }
    assert.deepEqual(await Promise.all(inputs), [true, true]);
    assert.equal(h.timers.size, 0);
  }
});

test('a polling gap cannot move a bound queue input to the only remaining tab', async () => {
  for (const type of ['repeat', 'shuffle']) for (const playlistId of [undefined, 'PLsame']) {
    const h = harness({ selected: ['1', { title: 'A', pageId: 'original', workerId: 'same', playlistId,
      repeatMode: 'NONE', shuffleEnabled: false, lastMediaSyncAt: 1000 }] });
    Object.assign(h.session, { online: true, contactUntil: 4000 });
    const initial = h.channel(true, true, true, [1, 2], true, 'same');
    const previous = h.commands.request('mute');
    const input = h.commands.request(type);
    h.commands.acknowledge(initial.replies[0].data.commands[0].id, true);
    assert.equal(await previous, true);
    h.select(['2', { title: 'B', pageId: 'another', workerId: 'same', playlistId }]);
    const next = h.channel(true, true, true, [2], true, 'same');
    assert.deepEqual(next.replies, []);
    assert.equal(await input, false);
    assert.equal(h.commands.lastError, 'player-changed');
    next.close();
    assert.equal(h.timers.size, 0);
  }
});

test('a different restored tab requires a captured playlist before a queued control can follow it', async () => {
  for (const playlistId of [undefined, 'PLsaved']) {
    const h = harness({ selected: ['1', { title: 'A', pageId: 'original', workerId: 'first',
      repeatMode: 'NONE', lastMediaSyncAt: 1000, playlistId, playlistEpoch: 'retired' }] });
    h.channel(true, true, true, [1], true, 'first').close();
    const input = h.commands.request('repeat');
    await h.advance(2000);
    h.select(null);
    const poll = h.channel(true, true, true, [2], true, 'second');
    if (!playlistId) {
      assert.deepEqual(poll.replies, []);
      assert.equal(await input, false);
      assert.equal(h.commands.lastError, 'player-changed');
      poll.close();
    } else {
      const [delivery] = poll.replies[0].data.commands;
      assert.equal(delivery.playlistId, playlistId);
      assert.equal(delivery.playlistEpoch, undefined);
      assert.equal(delivery.queueStartup, true);
      assert.equal(delivery.preferredTabId, 2);
      h.commands.acknowledge(delivery.id, true);
      assert.equal(await input, true);
    }
    assert.equal(h.timers.size, 0);
  }
});

test('a Deck queue command with no live tab captures the saved playlist before startup', async () => {
  for (const type of ['repeat', 'shuffle']) {
    const saved = { title: 'Saved', playlistId: 'PLfirst' };
    const h = harness({ savedTrack: () => saved });
    const input = h.commands.request(type);
    saved.playlistId = 'PLsecond';
    const poll = h.channel(true, true, true, []);
    const [command] = poll.replies[0].data.commands;
    assert.equal(command.playlistId, 'PLfirst');
    h.commands.acknowledge(command.id, true);
    assert.equal(await input, true);
  }
});

test('live Deck ratings require a song ID even when an older saved ID is available', async () => {
  for (const command of ['like', 'dislike']) {
    const h = harness({ savedTrack: () => ({ title: 'Song', trackId: 'aaaaaaaaaaa' }) });
    h.select(['1', { title: 'Song', rating: 'INDIFFERENT', lastMediaSyncAt: 1000 }]);
    const poll = h.channel(true, true, true, [1]);
    assert.equal(await h.commands.request(command), false);
    assert.equal(h.commands.lastError, 'player-not-ready');
    assert.equal(poll.replies.length, 0);
    assert.equal(h.commands.addLegacy(command), false);
  }
});

test('cold ratings require an observed song ID before opening a browser', async () => {
  for (const identity of [{}, { playerTrackId: 'aaaaaaaaaaa', retainedPlayerId: true }]) {
    for (const command of ['like', 'dislike']) {
      const h = harness({ savedTrack: () => ({ title: 'Song', artist: 'Artist', ...identity }) });
      const pending = h.commands.request(command);
      assert.equal(h.commands.lastError, 'player-not-ready');
      assert.equal(await pending, false);
      assert.equal(h.launches.length, 0);
    }
  }
});

test('a live player between titles cannot fall back to the previous saved rating target', async () => {
  const h = harness({ savedTrack: () => ({ title: 'Song', trackId: 'aaaaaaaaaaa' }) });
  h.select(['1', { title: '', displayOnly: true, lastMediaSyncAt: 1000 }]);
  const poll = h.channel(true, true, true, [1]);
  assert.equal(await h.commands.request('like'), false);
  assert.equal(h.commands.lastError, 'player-not-ready');
  assert.equal(poll.replies.length, 0);
  assert.equal(h.launches.length, 0);
});

test('denied access blocks queued and fresh actions before target validation, then a new poll recovers', async () => {
  const history = createDeckHistory();
  const h = harness({ history: history.forBrowser('firefox') });
  const action = { action: 'io.github.minjungw00.musicdeckbridge.nowplaying' };
  const pending = h.commands.request('open', 0, { action });
  const replies = [];
  h.commands.listenBrowser({ reply: data => replies.push(data), onClose() {} }, { siteAccess: false, concurrent: true });
  assert.equal(await pending, false);
  assert.equal(h.commands.siteAccessRequired, true);
  for (const type of ['repeat', 'shuffle', 'like', 'toggle', 'mute', 'open']) {
    assert.equal(await h.commands.request(type, 0, { action }), false);
    assert.equal(h.commands.errorFor(action), 'site-access-required');
    assert.equal(history.latest.error, 'site-access-required');
  }
  assert.deepEqual(h.launches, []);
  assert.deepEqual(replies, []);
  h.commands.refreshBrowserPoll();
  assert.deepEqual(replies, [{ commands: [] }]);
  const poll = h.channel(true);
  assert.equal(h.commands.siteAccessRequired, false);
  const next = h.commands.request('toggle', 0, { action });
  h.commands.acknowledge(poll.replies[0].data.commands[0].id, true);
  assert.equal(await next, true);
  assert.equal(history.latest.recovered, true);
  assert.equal(h.commands.errorFor(action), '');
});

test('only a confirmed Music permission grant resolves all access warnings for that browser before input', async () => {
  const history = createDeckHistory();
  const firefox = harness({ history: history.forBrowser('firefox') });
  const chrome = harness({ history: history.forBrowser('chrome') });
  const action = name => ({ action: 'io.github.minjungw00.musicdeckbridge.' + name });
  const play = action('toggle'), mute = action('mute'), other = action('like');
  function poll(h, siteAccess) {
    h.commands.listenBrowser({ reply() {}, onClose() {} }, { siteAccess, concurrent: true });
  }
  poll(chrome, false);
  await chrome.commands.request('like', 0, { action: other });
  poll(firefox, false);
  await firefox.commands.request('toggle', 0, { action: play });
  await firefox.commands.request('mute', 0, { action: mute });
  const failure = { ...history.latest };
  firefox.commands.refreshBrowserPoll();
  poll(firefox, undefined);
  assert.equal(firefox.commands.errorFor(play), 'site-access-required');
  assert.equal(history.latest.recovered, false);
  poll(firefox, true);
  assert.equal(firefox.commands.errorFor(play), '');
  assert.equal(firefox.commands.errorFor(mute), '');
  assert.equal(firefox.commands.lastError, '');
  assert.deepEqual(history.latest, { ...failure, recovered: true });
  assert.equal(chrome.commands.errorFor(other), 'site-access-required');
  poll(firefox, false);
  await firefox.commands.request('toggle', 0, { action: play });
  assert.equal(firefox.commands.errorFor(play), 'site-access-required');
  assert.equal(history.latest.recovered, false);
  assert.notEqual(history.latest.id, failure.id);
});

test('permission confirmation leaves unrelated connection failures intact', async () => {
  const history = createDeckHistory();
  const h = harness({ history: history.forBrowser('firefox') });
  const key = { action: 'io.github.minjungw00.musicdeckbridge.toggle' };
  const poll = h.channel(true);
  const pending = h.commands.request('toggle', 0, { action: key });
  h.commands.acknowledge(poll.replies[0].data.commands[0].id, false, 'bridge-unavailable');
  assert.equal(await pending, false);
  h.commands.listenBrowser({ reply() {}, onClose() {} }, { siteAccess: true });
  assert.equal(h.commands.errorFor(key), 'bridge-unavailable');
  assert.equal(history.latest.recovered, false);
});

test('only a bounded restriction on the matching failed command overrides its input snapshot', async () => {
  const history = createDeckHistory();
  const track = { title: 'Song', controlIssues: { volume: 'disabled' }, lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['4', track], history: history.forBrowser('firefox') });
  const action = { action: 'io.github.minjungw00.musicdeckbridge.volume' };
  for (const [reason, reported, expected] of [
    ['player-not-ready', 'hidden', 'hidden'],
    ['player-not-ready', 'untrusted text', 'disabled'],
    ['player-changed', 'hidden', undefined],
  ]) {
    const poll = h.channel();
    const result = h.commands.request('volume_delta', 4, { action });
    h.commands.acknowledge(poll.replies[0].data.commands[0].id, false, reason, false, reported);
    assert.equal(await result, false);
    assert.equal(h.commands.controlIssueFor(action), expected);
    assert.equal(history.latest.controlIssue, expected);
  }
});

test('playlist requests require a live paired destination and never launch, overlap or retry a save', async () => {
  const state = { pageId: 'page', trackEpoch: 'song', title: 'Song', playerTrackId: 'aaaaaaaaaaa', lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['7', state] });
  const save = (browser = 'chrome') => h.commands.request('playlist', 0,
    { playlist: { mode: 'save', browser, id: 'PL_second' } });
  Object.assign(h.session, { browser: 'chrome', online: true });
  const legacy = h.channel();
  assert.equal(await save(), false);
  assert.equal(legacy.replies.length, 0);
  const sent = [];
  const poll = () => h.commands.listenBrowser({ reply: data => sent.push(...data.commands), onClose() {} },
    { playlist: true, strictTargets: true, concurrent: true, clientIds: [7], refreshPlayer: true });
  poll();
  assert.equal(await save('firefox'), false);
  h.session.paired = false;
  assert.equal(await save(), false);
  h.session.paired = true;
  h.select(null);
  assert.equal(await save(), false);
  h.select(['7', { ...state, retainedPlayerId: true }]);
  assert.equal(await save(), false);
  assert.equal(sent.length, 0);
  h.select(['7', state]);
  const result = save();
  assert.equal(await save(), false);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].playerTrackId, state.playerTrackId);
  assert.equal(sent[0].trackEpoch, state.trackEpoch);
  assert.equal(sent[0].playlist.id, 'PL_second');
  assert.equal(sent[0].expiresAt - sent[0].issuedAt, 11000);
  poll();
  await h.advance(6001);
  assert.equal(h.commands.playlistBusy, true);
  await h.advance(5000);
  assert.equal(await result, false);
  assert.equal(sent.length, 1);
  assert.deepEqual(h.launches, []);
});

test('playlist play needs a compatible paired browser but no live song, removal always needs one', async () => {
  const h = harness({ selected: null });
  Object.assign(h.session, { browser: 'chrome', online: true });
  const sent = [];
  const poll = playlistActions => h.commands.listenBrowser({ reply: data => sent.push(...data.commands), onClose() {} },
    { playlist: true, playlistActions, strictTargets: true, concurrent: true, clientIds: [] });
  const send = (mode, browser = 'chrome', id = 'PL_second') =>
    h.commands.request('playlist', 0, { playlist: { mode, browser, id } });
  poll(false);
  assert.equal(await send('play'), false);
  poll(true);
  assert.equal(await send('remove'), false);
  assert.equal(await send('play', 'firefox'), false);
  assert.equal(await send('play', 'chrome', 'PL'), false);
  assert.equal(sent.length, 0);
  const result = send('play');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].preferredTabId, null);
  assert.equal(sent[0].playlist.id, 'PL_second');
  h.commands.acknowledge(sent[0].id, true, undefined, false, undefined, { status: 'requested' });
  assert.equal(await result, true);
  assert.deepEqual(h.launches, []);
});

test('membership needs explicit support, does not block edits and rejects edit receipts', async () => {
  const state = { pageId: 'page', trackEpoch: 'song', title: 'Song', playerTrackId: 'aaaaaaaaaaa', lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['7', state] });
  Object.assign(h.session, { browser: 'chrome', online: true });
  const sent = [];
  const poll = playlistMembership => h.commands.listenBrowser({ reply: data => sent.push(...data.commands), onClose() {} },
    { playlist: true, playlistActions: true, playlistMembership, strictTargets: true, concurrent: true, clientIds: [7] });
  const send = mode => h.commands.request('playlist', 0,
    { playlist: { mode, browser: 'chrome', id: 'PL_check' } });
  poll(false);
  assert.equal(await send('membership'), false);
  assert.equal(h.commands.lastError, '');
  assert.equal(sent.length, 0);
  poll(true);
  const check = send('membership');
  assert.equal(h.commands.playlistBusy, true);
  assert.equal(await send('membership'), false);
  poll(true);
  const edit = send('save');
  assert.equal(await send('membership'), false);
  assert.equal(await send('save'), false);
  assert.deepEqual(sent.map(item => item.playlist.mode), ['membership', 'save']);
  for (const command of sent) h.commands.acknowledge(command.id, true, undefined, false, undefined, { status: 'saved' });
  assert.equal(await check, false);
  assert.equal(await edit, true);
  assert.equal(h.commands.playlistBusy, false);
  assert.equal(h.commands.lastError, '');
});

test('playlist toggle accepts only receipts consistent with the displayed direction', async () => {
  const state = { pageId: 'page', trackEpoch: 'song', title: 'Song', playerTrackId: 'aaaaaaaaaaa', lastMediaSyncAt: 1000 };
  const allowed = {
    unknown: ['present', 'absent', 'duplicate', 'unknown'],
    present: ['absent', 'duplicate', 'unknown', 'removed', 'requested'],
    absent: ['present', 'duplicate', 'unknown', 'saved', 'exists', 'requested'],
  };
  for (const [expected, accepted] of Object.entries(allowed)) {
    for (const status of ['present', 'absent', 'duplicate', 'unknown', 'saved', 'exists', 'removed', 'requested', 'playing']) {
      const h = harness({ selected: ['7', state] });
      Object.assign(h.session, { browser: 'chrome', online: true });
      let command, received;
      h.commands.listenBrowser({ reply: data => { [command] = data.commands; }, onClose() {} },
        { playlist: true, guardedPlaylistToggle: true, strictTargets: true, concurrent: true, clientIds: [7] });
      const result = h.commands.request('playlist', 0, {
        playlist: { mode: 'toggle', expected, browser: 'chrome', id: 'PL_check' },
        onPlaylist: reply => { received = reply.status; },
      });
      h.commands.acknowledge(command.id, true, undefined, false, undefined, { status });
      assert.equal(await result, accepted.includes(status), expected + ' -> ' + status);
      assert.equal(received, accepted.includes(status) ? status : undefined);
    }
  }
});

test('playlist toggle needs explicit support and never downgrades to save or retries a delivery', async () => {
  const state = { pageId: 'page', trackEpoch: 'song', title: 'Song', playerTrackId: 'aaaaaaaaaaa', lastMediaSyncAt: 1000 };
  const h = harness({ selected: ['7', state] });
  Object.assign(h.session, { browser: 'chrome', online: true });
  const sent = [];
  const poll = guardedPlaylistToggle => h.commands.listenBrowser({ reply: data => sent.push(...data.commands), onClose() {} },
    { playlist: true, playlistActions: true, playlistMembership: true, playlistToggle: true, guardedPlaylistToggle,
      strictTargets: true, concurrent: true, clientIds: [7] });
  const press = () => h.commands.request('playlist', 0,
    { playlist: { mode: 'toggle', expected: 'present', browser: 'chrome', id: 'PL_check' } });
  poll(false);
  assert.equal(await press(), false);
  assert.equal(h.commands.lastError, 'target-update-required');
  assert.equal(sent.length, 0);
  poll(true);
  const edit = press();
  assert.equal(await press(), false);
  assert.equal(sent[0].playlist.mode, 'toggle');
  h.commands.acknowledge(sent[0].id, true, undefined, false, undefined, { status: 'present' });
  assert.equal(await edit, false);
  poll(true);
  assert.equal(sent.length, 1);
});
