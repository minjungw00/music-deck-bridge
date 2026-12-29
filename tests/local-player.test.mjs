import test from 'node:test';
import trackMemory from '../chrome-extension/background/track-memory.js';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import artwork from '../chrome-extension/artwork-policy.js';
import commandPolicy from '../chrome-extension/command-policy.js';
import trackIdentity from '../chrome-extension/track-identity.js';
import playerFields from '../chrome-extension/player-fields.js';
import playerPriority from '../chrome-extension/player-priority.js';
import { readFileSync } from 'node:fs';

function harness(saved = null, onWait = () => {}) {
  const tabs = [{ id: 1, active: true }, { id: 2 }];
  const states = new Map([
    [1, { title: 'Browser song', artist: 'Artist', trackId: 'aaaaaaaaaaa', playing: true, volume: 60, rating: 'LIKE' }],
    [2, { title: 'Installed app song', artist: 'Artist', trackId: 'bbbbbbbbbbb', standalone: true, playing: false, volume: 45, rating: 'INDIFFERENT' }],
  ]);
  const inputs = [], reads = [];
  const documents = new Map();
  let beforeDispatch = () => {}, service;
  const chrome = { permissions: { contains: async () => true }, tabs: { query: async () => tabs }, scripting: { async executeScript(options) {
    reads.push(options);
    const state = states.get(options.target.tabId);
    if (options.world === 'MAIN') return [{ result: { playing: state.playing, muted: state.muted === true,
      observedTrackId: state.observedTrackId ?? state.trackId,
      observedTitle: state.apiTitle ?? (options.target.tabId === 1 ? 'Browser song' : 'Installed app song') } }];
    const id = options.target.tabId;
    const key = [id, state.documentId, state.pageId].join('/');
    if (!documents.has(key)) documents.set(key, {});
    const location = { get href() { return 'https://music.youtube.com/?list=' + (states.get(id).playlistId || ''); } };
    const { playlist } = context.MusicDeckContentMetadata.create({ window: documents.get(key), document: {}, location });
    return [{ documentId: state.documentId, result: { ...state, ...playlist.current() } }];
  } } };
  const tabCommands = { async perform(command, allowed, diagnostic) {
    assert.equal(service.controlling(command.preferredTabId), command.type !== 'open');
    inputs.push(command); beforeDispatch();
    if (command.type === 'open' && diagnostic) diagnostic.openedTabId = tabs[0]?.id;
    return command.type === 'open' ? true : allowed(true);
  } };
  const context = vm.createContext({ chrome, URL, Date, crypto: globalThis.crypto, MusicDeckArtworkPolicy: artwork,
    MusicDeckCommandPolicy: commandPolicy, MusicDeckTrackMemory: trackMemory, MusicDeckTrackIdentity: trackIdentity, MusicDeckPlayerPriority: playerPriority, MusicDeckPlayerFields: playerFields });
  for (const file of ['../content/player-reader.js', 'last-player.js', 'tab-commands.js', 'local-player.js']) {
    vm.runInContext(readFileSync(new URL(`../chrome-extension/background/${file}`, import.meta.url), 'utf8'), context);
  }
  const lastPlayer = { get: async () => context.MusicDeckLastPlayer.normalize(saved) };
  let elapsed = 0;
  service = context.MusicDeckLocalPlayer.create({ chrome, pageControls: { playerPlayback() {} }, tabCommands,
    lastPlayer, now: () => elapsed, wait: async ms => { elapsed += ms; await onWait(elapsed); } });
  return { service, tabs, states, inputs, reads, permissions: chrome.permissions, beforeDispatch(fn) { beforeDispatch = fn; } };
}

test('standalone selection prefers the installed app and reads actual player/mute/volume state without HTTP or credentials', async () => {
  const h = harness();
  const state = await h.service.check();
  assert.equal(state.mode, 'local'); assert.equal(state.popupVolume, true);
  assert.equal(state.player.id, '2'); assert.equal(state.player.volume, 45);
  assert.equal(state.player.playing, false);
  h.tabs.pop();
  assert.equal((await h.service.check()).player.id, '1');
  h.tabs.pop();
  assert.equal((await h.service.check()).active, false);
});

test('standalone controls revalidate the selected track and expose a tab-scoped lease only during execution', async () => {
  const h = harness();
  const input = { command: 'volume_set', amount: 0, playerId: '2', trackKey: 'bbbbbbbbbbb' };
  assert.equal((await h.service.control(input)).ok, true);
  assert.equal(h.inputs[0].amount, 0);
  assert.equal(h.service.controlling(2), false);
  h.beforeDispatch(() => { h.states.get(2).trackId = 'ccccccccccc'; });
  assert.equal((await h.service.control(input)).ok, false);
  assert.equal(h.service.controlling(2), false);
  assert.equal((await h.service.control(input)).reason, 'player-changed');
});

test('standalone selection keeps the preferred player but revokes its conflicting ID', async () => {
  const h = harness();
  h.states.get(2).observedTrackId = 'ccccccccccc';
  const { player } = await h.service.check();
  assert.equal(player.id, '2');
  assert.equal(player.rating, null);
  assert.equal(player.trackId, '');
  const result = await h.service.control({ command: 'toggle', playerId: '2', trackKey: 'bbbbbbbbbbb' });
  assert.equal(result.reason, 'player-changed');
  assert.equal(h.inputs.length, 0);
});

test('standalone controls and artwork reject invalid commands, volume and non-CDN images', async () => {
  const h = harness();
  for (const amount of [-1, 101, 0.5, '50', undefined]) {
    assert.equal((await h.service.control({ command: 'volume_set', amount })).reason, 'invalid-command');
  }
  assert.equal((await h.service.control({ command: 'open' })).reason, 'invalid-command');
  assert.equal((await h.service.control({ command: 'volume_delta', amount: 5 })).reason, 'invalid-command');
  for (const cover of ['http://localhost/image', 'https://untrusted.test/image', 'https://user:pass@i.ytimg.com/image']) {
    h.states.get(2).cover = cover;
    assert.equal((await h.service.check()).player.coverKey, '');
  }
  h.states.get(2).cover = 'https://lh3.googleusercontent.com/image';
  assert.equal((await h.service.check()).player.coverKey, 'https://lh3.googleusercontent.com/image');
  assert.equal(h.inputs.length, 0);
});

test('popup Open prefers the selected PWA and never acquires a playback lease', async () => {
  const h = harness();
  assert.equal((await h.service.open()).ok, true);
  assert.equal(h.inputs[0].type, 'open');
  assert.equal(h.inputs[0].preferredTabId, 2);
  assert.equal(h.service.controlling(2), false);
});

test('withheld access cannot restore a saved song or activate another tab', async () => {
  const h = harness({ title: 'Saved song', artist: 'Artist', trackId: 'bbbbbbbbbbb' });
  h.permissions.contains = async () => false;
  const result = await h.service.savedControl({ command: 'toggle', trackKey: 'bbbbbbbbbbb' });
  assert.equal(result.reason, 'site-access-required');
  assert.deepEqual(h.inputs, []);
  assert.deepEqual(h.reads, []);
});

test('saved popup commands reopen the saved video and dispatch to its live track only', async () => {
  const h = harness({ title: 'Saved song', artist: 'Artist', trackId: 'bbbbbbbbbbb' });
  h.tabs.length = 0;
  assert.equal((await h.service.check()).savedPlayer.title, 'Saved song');
  h.beforeDispatch(() => { if (!h.tabs.length) h.tabs.push({ id: 2, active: true }); });
  const request = { command: 'toggle', trackKey: 'bbbbbbbbbbb' };
  assert.equal((await h.service.savedControl(request)).ok, true);
  assert.equal(h.inputs[0].videoId, 'bbbbbbbbbbb');
  assert.equal(h.inputs[1].playerKey, 'bbbbbbbbbbb');
  assert.equal(h.inputs[1].nativeLaunched, true, 'offline Play must not pause a player that starts automatically');
  h.states.get(2).trackId = 'ccccccccccc';
  assert.equal((await h.service.savedControl({ ...request, command: 'like' })).reason, 'player-changed');
  assert.equal(h.inputs.length, 2, 'a stale rating cannot reach the new track');
});

test('live control issues are bounded, scoped by observation source and absent on saved players', async () => {
  const controlIssues = { like: 'hidden', next: 'disabled', mute: 'private' };
  const h = harness({ title: 'Saved', controlIssues });
  const song = h.states.get(2);
  song.controlIssues = controlIssues;
  const merged = trackIdentity.mergePlaybackObservation(song, { controlIssues: {
    shuffle: 'ambiguous', like: 'disabled', next: 'missing', volume: 'private', other: 'disabled' } });
  assert.deepEqual(merged.controlIssues, { like: 'hidden', shuffle: 'ambiguous', next: 'missing' });
  assert.deepEqual((await h.service.check()).player.controlIssues, { like: 'hidden' });
  delete song.controlIssues;
  assert.equal((await h.service.check()).player.controlIssues, undefined);
  h.tabs.length = 0;
  assert.equal((await h.service.check()).savedPlayer.controlIssues, undefined);
});

test('standalone queue commands keep the displayed playlist through selection and dispatch', async () => {
  const h = harness();
  const state = h.states.get(2);
  Object.assign(state, { playlistId: 'PLA', repeatMode: 'NONE' });
  const { player } = await h.service.check();
  const input = { command: 'repeat', playerId: player.id, trackKey: player.key, playlistId: 'PLA' };
  state.playlistId = 'PLB';
  assert.equal((await h.service.control(input)).reason, 'player-changed');
  assert.equal(h.inputs.length, 0);
  state.playlistId = 'PLA';
  assert.equal((await h.service.control(input)).ok, true);
  assert.equal(h.inputs[0].playlistId, 'PLA');
});

test('a standalone rating preserves the API identity behind a shared title key', async () => {
  const h = harness();
  const state = h.states.get(2);
  Object.assign(state, { trackId: '', observedTrackId: 'aaaaaaaaaaa' });
  const { player } = await h.service.check();
  const input = { command: 'like', playerId: player.id, trackKey: player.key, playerTrackId: 'aaaaaaaaaaa' };
  assert.equal(player.key, JSON.stringify([state.title, state.artist]));
  state.observedTrackId = 'bbbbbbbbbbb';
  assert.equal((await h.service.control(input)).reason, 'player-changed');
  assert.equal(h.inputs.length, 0);
  state.observedTrackId = 'aaaaaaaaaaa';
  h.beforeDispatch(() => { state.observedTrackId = 'bbbbbbbbbbb'; });
  assert.equal((await h.service.control(input)).reason, 'player-changed');
  assert.equal(h.inputs[0].playerTrackId, input.playerTrackId);
});

test('saved standalone ratings cannot move between two API songs with the same labels', async () => {
  const h = harness({ title: 'Installed app song', artist: 'Artist', playerTrackId: 'aaaaaaaaaaa' });
  Object.assign(h.states.get(2), { trackId: '', observedTrackId: 'bbbbbbbbbbb' });
  const reply = await h.service.savedControl({ command: 'like', trackKey: '["Installed app song","Artist"]' });
  assert.equal(reply.reason, 'player-changed');
  assert.equal(h.inputs.length, 0);
});

test('saved popup queue controls retain the playlist across reopening and reject another list', async () => {
  for (const command of ['repeat', 'shuffle']) {
    const h = harness({ title: 'Saved', trackId: 'bbbbbbbbbbb', playlistId: 'PLfirst', repeatMode: 'NONE', shuffleEnabled: false });
    const live = h.states.get(2);
    Object.assign(live, { playlistId: 'PLsecond', repeatMode: 'NONE', shuffleEnabled: false });
    const input = { command, trackKey: live.trackId };
    assert.equal((await h.service.savedControl(input)).reason, 'player-changed');
    assert.equal(h.inputs.length, 0);
    h.tabs.length = 0;
    live.playlistId = 'PLfirst';
    h.beforeDispatch(() => { if (!h.tabs.length) h.tabs.push({ id: 2, active: true }); });
    assert.equal((await h.service.savedControl(input)).ok, true);
    assert.deepEqual(h.inputs.map(cmd => cmd.playlistId), ['PLfirst', 'PLfirst']);
  }
});

test('standalone checks withdraw rating authority during a missing API ID', async () => {
  const h = harness();
  const state = h.states.get(2);
  Object.assign(state, { pageId: 'one', trackId: '', observedTrackId: 'aaaaaaaaaaa' });
  assert.equal((await h.service.check()).player.playerTrackId, 'aaaaaaaaaaa');
  state.observedTrackId = '';
  assert.equal((await h.service.check()).player.displayOnly, true);
  state.pageId = 'two';
  assert.equal((await h.service.check()).player.playerTrackId, undefined);
});

test('a missing title or another selected tab cannot erase a rating target on the same page', async () => {
  const h = harness();
  const state = h.states.get(2);
  Object.assign(state, { pageId: 'one', trackId: '', observedTrackId: 'aaaaaaaaaaa' });
  const { player } = await h.service.check();
  state.title = '';
  assert.equal((await h.service.check()).player.id, '1');
  h.tabs[0].discarded = true;
  assert.equal((await h.service.check()).active, false);
  state.title = player.title;
  state.observedTrackId = '';
  assert.equal((await h.service.check()).player.rating, null);
  state.observedTrackId = 'aaaaaaaaaaa';
  const restored = (await h.service.check()).player;
  assert.equal(restored.playerTrackId, player.playerTrackId);
  h.beforeDispatch(() => { state.observedTrackId = 'bbbbbbbbbbb'; });
  const result = await h.service.control({ command: 'dislike', playerId: restored.id, trackKey: restored.key,
    playerTrackId: restored.playerTrackId });
  assert.equal(result.reason, 'player-changed');
  assert.equal(h.inputs[0].playerTrackId, 'aaaaaaaaaaa');
});

test('a saved API ID can reopen as a URL ID while preserving song and playlist checks', async () => {
  for (const command of ['repeat', 'shuffle', 'like', 'dislike', 'toggle']) {
    for (const change of ['none', 'song', ...(commandPolicy.isQueueControl(command) ? ['playlist'] : [])]) {
      const saved = { title: 'Saved', artist: 'Artist', playerTrackId: 'bbbbbbbbbbb', playlistId: 'PLfirst' };
      const h = harness(saved);
      const live = h.states.get(2);
      Object.assign(live, { title: saved.title, apiTitle: 'Saved', playlistId: change === 'playlist' ? 'PLsecond' : 'PLfirst',
        trackId: change === 'song' ? 'ccccccccccc' : saved.playerTrackId, repeatMode: 'NONE', shuffleEnabled: false });
      h.tabs.length = 0;
      h.beforeDispatch(() => { if (!h.tabs.length) h.tabs.push({ id: 2 }); });
      const reply = await h.service.savedControl({ command, trackKey: JSON.stringify([saved.title, saved.artist]),
        ...commandPolicy.savedTargetFields(command, saved) });
      assert.equal(h.inputs[0].videoId, saved.playerTrackId);
      assert.equal(h.inputs[0].playlistId, saved.playlistId);
      if (change === 'none') {
        assert.equal(reply.ok, true);
        assert.equal(h.inputs[1].playerKey, live.trackId);
        if (commandPolicy.isRatingCommand(command)) assert.equal(h.inputs[1].trackKey, live.trackId);
        if (commandPolicy.isQueueControl(command)) assert.equal(h.inputs[1].playlistId, saved.playlistId);
      } else {
        assert.equal(reply.reason, 'player-changed');
        assert.equal(h.inputs.length, 1);
      }
    }
  }
});

test('a new browser document clears the remembered rating ID even before content script startup', async () => {
  const h = harness();
  const state = h.states.get(2);
  Object.assign(state, { documentId: 'one', trackId: '', observedTrackId: 'aaaaaaaaaaa' });
  const { player } = await h.service.check();
  state.observedTrackId = '';
  assert.equal((await h.service.check()).player.displayOnly, true);
  state.documentId = 'two';
  const next = await h.service.check();
  assert.equal(next.player.playerTrackId, undefined);
  assert.notEqual(next.player.playlistEpoch, player.playlistEpoch);
});

test('saved controls require the displayed API song even if labels and playlist match', async () => {
  for (const command of ['toggle', 'next', 'prev', 'mute', 'volume_set', 'like', 'dislike', 'repeat', 'shuffle']) {
    const saved = { title: 'Same', artist: 'Artist', playerTrackId: 'bbbbbbbbbbb', playlistId: 'PLsame' };
    const h = harness(saved);
    h.tabs.length = 0;
    for (const playerTrackId of ['aaaaaaaaaaa', undefined]) {
      const result = await h.service.savedControl({ command, amount: 25, playerId: 'saved',
        trackKey: JSON.stringify([saved.title, saved.artist]), playerTrackId, playlistId: 'PLsame' });
      assert.equal(result.reason, 'player-changed', command);
      assert.equal(h.inputs.length, 0, command);
    }
  }
});

test('a title or a retained guard alone cannot choose a saved video to open', async () => {
  for (const identity of [{}, { playerTrackId: 'aaaaaaaaaaa', retainedPlayerId: true }]) {
    const h = harness({ title: 'Song', artist: 'Artist', ...identity });
    h.tabs.length = 0;
    const reply = await h.service.savedControl({ command: 'like', trackKey: '["Song","Artist"]',
      playerTrackId: identity.playerTrackId });
    assert.equal(reply.reason, 'player-not-ready');
    assert.equal(h.inputs.length, 0);
  }
});

test('restoring the same song waits for its pending URL check without accepting a different ID', async () => {
  for (const outcome of ['same', 'other', 'timeout']) {
    const saved = { title: 'Saved', trackId: 'bbbbbbbbbbb', rating: 'INDIFFERENT' };
    let elapsed = 0;
    const h = harness(saved, time => {
      elapsed = time;
      if (time >= 350 && outcome !== 'timeout') {
        if (outcome === 'other') saved.trackId = 'ccccccccccc';
        delete saved.displayOnly;
      }
    });
    h.tabs.length = 0;
    h.beforeDispatch(() => {
      if (h.tabs.length) return;
      saved.displayOnly = true;
      h.tabs.push({ id: 2 });
    });
    const reply = await h.service.savedControl({ command: 'like', trackKey: saved.trackId });
    assert.equal(reply.ok, outcome === 'same', outcome);
    assert.equal(reply.reason, { other: 'player-changed', timeout: 'player-not-ready' }[outcome]);
    assert.deepEqual(h.inputs.map(input => input.type), outcome === 'same' ? ['open', 'like'] : ['open']);
    assert.ok(elapsed >= 350 && elapsed < 10200);
  }
});

test('standalone selection cannot target a new URL before both the API and title catch up', async () => {
  const h = harness();
  h.tabs.shift();
  const song = h.states.get(2);
  song.pageId = 'page';
  assert.equal((await h.service.check()).player.trackId, 'bbbbbbbbbbb');
  song.trackId = 'ccccccccccc';
  song.apiTitle = '';
  for (const id of ['', song.trackId, '']) {
    song.observedTrackId = id;
    const { player } = await h.service.check();
    assert.equal(player.displayOnly, true);
    assert.equal(player.rating, null);
    assert.equal((await h.service.control({ command: 'mute', playerId: player.id, trackKey: player.key })).ok, true);
  }
  song.title = 'Next song';
  assert.equal((await h.service.check()).player.displayOnly, true);
  song.observedTrackId = song.trackId;
  assert.equal((await h.service.check()).player.displayOnly, true);
  song.apiTitle = 'Next song';
  assert.equal((await h.service.check()).player.trackId, song.trackId);
});

test('every saved popup control waits for API-only title evidence and cancels on intervening changes', async () => {
  for (const command of ['toggle', 'next', 'prev', 'mute', 'volume_set', 'like', 'dislike', 'repeat', 'shuffle']) {
    for (const conflict of [false, true]) {
      const saved = { title: 'Saved', artist: 'Artist', trackId: 'bbbbbbbbbbb', playlistId: 'PLsame',
        pageId: 'a'.repeat(36) };
      const h = harness(saved, elapsed => {
        if (elapsed < 450) return;
        live.apiTitle = 'Saved';
        live.observedTrackId = 'bbbbbbbbbbb';
        delete saved.displayOnly;
        saved.playerTrackId = live.observedTrackId;
      });
      const live = h.states.get(2);
      Object.assign(live, { title: saved.title, apiTitle: '', observedTrackId: conflict ? 'ccccccccccc' : saved.trackId,
        trackId: '', playlistId: saved.playlistId, repeatMode: 'NONE', shuffleEnabled: false });
      h.tabs.length = 0;
      h.beforeDispatch(() => {
        if (h.tabs.length) return;
        h.tabs.push({ id: 2 });
        saved.displayOnly = true;
        saved.trackId = '';
        live.pageId = saved.pageId;
      });
      const reply = await h.service.savedControl({ command, amount: 40, trackKey: 'bbbbbbbbbbb', playlistId: 'PLsame' });
      assert.equal(reply.ok, !conflict, command);
      assert.deepEqual(h.inputs.map(input => input.type), conflict ? ['open'] : ['open', command]);
    }
  }
});

test('saved popup inputs stop waiting on tab loss, including a replacement showing the same song', async () => {
  for (const change of ['closed', 'replacement', 'reload']) {
    const saved = { title: 'Saved', artist: 'Artist', trackId: 'bbbbbbbbbbb', rating: 'LIKE' };
    let elapsed;
    const h = harness(saved, time => {
      elapsed = time;
      h.tabs.length = 0;
      if (change !== 'closed') {
        const id = change === 'replacement' ? 3 : 2;
        h.tabs.push({ id });
        h.states.set(id, { ...h.states.get(2), pageId: 'new', apiTitle: 'Saved' });
      }
    });
    h.tabs.length = 0;
    h.beforeDispatch(() => {
      if (h.tabs.length) return;
      h.tabs.push({ id: 2 });
      Object.assign(h.states.get(2), { title: 'Saved', pageId: 'old', apiTitle: '' });
    });
    const reply = await h.service.savedControl({ command: 'mute', trackKey: saved.trackId });
    assert.equal(reply.reason, 'player-changed');
    assert.ok(elapsed < 500, change);
    assert.deepEqual(h.inputs.map(input => input.type), ['open']);
  }
});

test('saved popup controls wait for a missing artist and reject a different artist for both key formats', async () => {
  for (const command of ['like', 'dislike', 'toggle', 'next', 'prev', 'mute', 'volume_set', 'repeat', 'shuffle']) {
    for (const before of [true, false]) for (const watch of [true, false]) for (const artist of ['Artist', 'Other']) {
      const id = 'bbbbbbbbbbb';
      const saved = { title: 'Saved', artist: 'Artist', ...(before ? { trackId: id } : { playerTrackId: id }) };
      let elapsed = 0;
      const h = harness(saved, time => {
        elapsed = time;
        if (time >= 450) live.artist = artist;
      });
      const live = h.states.get(2);
      Object.assign(live, { title: saved.title, artist: '', trackId: watch ? id : '', observedTrackId: id,
        apiTitle: saved.title, repeatMode: 'NONE', shuffleEnabled: false });
      h.tabs.length = 0;
      h.beforeDispatch(() => { if (!h.tabs.length) h.tabs.push({ id: 2 }); });
      const result = await h.service.savedControl({ command, trackKey: trackIdentity.trackKey(saved),
        ...commandPolicy.savedTargetFields(command, saved), amount: 35 });
      assert.ok(elapsed >= 450 && elapsed < 1000, command);
      assert.equal(result.reason || result.ok, artist === 'Artist' ? true : 'player-changed');
      assert.equal(h.inputs.length, artist === 'Artist' ? 2 : 1);
    }
  }
});

test('a missing saved artist times out without a click and cannot authorize a different artist later', async () => {
  for (const outcome of ['missing', 'conflict']) {
    const saved = { title: 'Saved', artist: 'Artist', trackId: 'bbbbbbbbbbb' };
    let elapsed = 0;
    const h = harness(saved, time => {
      elapsed = time;
      if (outcome === 'conflict') live.artist = time === 150 ? 'Other' : 'Artist';
    });
    const live = h.states.get(2);
    Object.assign(live, { title: saved.title, artist: '', apiTitle: saved.title });
    h.tabs.length = 0;
    h.beforeDispatch(() => { if (!h.tabs.length) h.tabs.push({ id: 2 }); });
    const result = await h.service.savedControl({ command: 'like', trackKey: saved.trackId });
    assert.equal(result.reason, outcome === 'missing' ? 'player-not-ready' : 'player-changed');
    assert.ok(outcome === 'missing' ? elapsed >= 10000 && elapsed < 10200 : elapsed === 150);
    assert.deepEqual(h.inputs.map(input => input.type), ['open']);
  }
});

test('saved inputs for an open player can complete a missing artist but never follow a new confirmation', async () => {
  for (const command of ['like', 'dislike', 'toggle', 'next', 'prev', 'mute', 'volume_set', 'repeat', 'shuffle']) {
    for (const change of ['none', 'song', 'artist', 'title', 'lost']) {
      const saved = { title: 'Installed app song', artist: 'Artist', trackId: 'bbbbbbbbbbb' };
      const h = harness(saved, async elapsed => {
        assert.equal(elapsed, 150);
        if (change === 'song') live.trackId = 'ccccccccccc';
        if (change === 'artist') live.artist = 'Other';
        if (change === 'title') live.title = 'Other';
        if (change === 'lost') live.observedTrackId = '';
        await h.service.check();
        Object.assign(live, saved);
        delete live.observedTrackId;
        await h.service.check();
      });
      const live = h.states.get(2);
      // Prior history in the document cannot invalidate a new input.
      live.trackId = 'ccccccccccc';
      await h.service.check();
      Object.assign(live, saved, { artist: '', repeatMode: 'NONE', shuffleEnabled: false });
      const result = await h.service.savedControl({ command, amount: 35, trackKey: saved.trackId });
      assert.equal(result.reason || result.ok, change === 'none' ? true : 'player-changed', command + ' ' + change);
      assert.equal(h.inputs.length, Number(change === 'none'));
    }
  }
});

test('saved popup inputs keep the artist displayed before the saved URL record changes', async () => {
  const saved = { title: 'Installed app song', artist: 'Original', trackId: 'bbbbbbbbbbb' };
  const h = harness(saved);
  const fields = commandPolicy.savedTargetFields('like', saved);
  saved.artist = 'Artist';
  const reply = await h.service.savedControl({ command: 'like', trackKey: saved.trackId, ...fields });
  assert.equal(reply.reason, 'player-changed');
  assert.equal(h.inputs.length, 0);
});

test('waiting saved queue controls cannot outlive playlist loss and recovery on the same song', async () => {
  for (const command of ['repeat', 'shuffle']) for (const playlistId of ['', 'PLother', 'PLsame']) {
    const saved = { title: 'Installed app song', artist: 'Artist', trackId: 'bbbbbbbbbbb', playlistId: 'PLsame' };
    const h = harness(saved, async elapsed => {
      assert.equal(elapsed, 150);
      live.playlistId = playlistId;
      await h.service.check();
      Object.assign(live, { playlistId: saved.playlistId, repeatMode: 'NONE', shuffleEnabled: false });
      await h.service.check();
    });
    const live = h.states.get(2);
    live.playlistId = saved.playlistId;
    const input = { command, trackKey: saved.trackId, playlistId: saved.playlistId };
    const result = await h.service.savedControl(input);
    assert.equal(result.reason || result.ok, playlistId === 'PLsame' ? true : 'player-changed');
    assert.equal(h.inputs.length, Number(playlistId === 'PLsame'));
    assert.equal((await h.service.savedControl(input)).ok, true);
  }
});

test('only live queue inputs with a continuous playlist may outlast the displayed song', async () => {
  for (const command of ['repeat', 'shuffle']) for (const playlistId of ['PLA', '']) {
    const h = harness();
    const song = h.states.get(2);
    Object.assign(song, { playlistId, repeatMode: 'NONE', shuffleEnabled: false });
    const { player } = await h.service.check();
    const input = { command, playerId: player.id, trackKey: player.key, ...commandPolicy.targetFields(command, player) };
    Object.assign(song, { trackId: 'ccccccccccc', title: 'New song', apiTitle: 'New song' });
    const result = await h.service.control(input);
    assert.equal(result.reason || result.ok, playlistId ? true : 'player-changed');
    assert.equal(h.inputs.length, playlistId ? 1 : 0);
    assert.equal((await h.service.control({ ...input, command: 'like' })).reason, 'player-changed');
  }
});

test('popup playlist actions require a live uninterrupted song and reject conflicting players', async () => {
  const h = harness();
  h.states.get(2).pageId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const { player } = await h.service.check();
  const input = { playerId: player.id, trackKey: player.key, trackEpoch: player.trackEpoch,
    mode: 'toggle', id: 'PL_test', expected: 'present' };
  assert.equal((await h.service.playlist(input)).reason, 'player-changed');
  h.states.get(1).playing = false;
  for (const change of [{ mode: 'remove' }, { id: 'LM' }, { expected: 'wrong' }, { trackEpoch: null }]) {
    assert.equal((await h.service.playlist({ ...input, ...change })).ok, false);
  }
  assert.equal(h.inputs.length, 0);
  const first = h.service.playlist({ ...input, manageTab: true, switchTab: true });
  assert.equal((await h.service.playlist(input)).ok, false);
  assert.equal((await first).ok, true);
  assert.deepEqual({ ...h.inputs[0].playlist }, { mode: 'toggle', id: 'PL_test', expected: 'present' });
  assert.equal(h.inputs[0].source, 'popup');
  h.beforeDispatch(() => { h.states.get(2).trackId = 'ccccccccccc'; });
  assert.equal((await h.service.playlist(input)).reason, 'player-changed');
  assert.equal(h.service.controlling(2), false);
  assert.equal((await h.service.playlist(input)).ok, false);
  assert.equal(h.inputs.length, 2);
});
