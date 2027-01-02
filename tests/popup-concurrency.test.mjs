import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPopup } from './helpers/popup.mjs';

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const compatibility = { pluginVersion: '1.1.2-dev', extensionVersion: '1.1.2-dev', negotiatedProtocolVersion: 1 };

function harness({ navigator, location, connect, local = { ok: true, active: false, mode: 'local' } } = {}) {
  let localState = local, localReads = 0;
  const nodes = new Map(), requests = [];
  const timers = new Map(), timeouts = [], windowHandlers = {};
  let nextTimer = 0;
  function element(id) {
    if (!nodes.has(id)) nodes.set(id, { value: '', textContent: '', style: { setProperty(key, value) { this[key] = value; } },
      handlers: {}, attrs: {}, hidden: false, disabled: false,
      getAttribute(key) { return this.attrs[key] ?? null; },
      setAttribute(key, value) { this.attrs[key] = value; }, removeAttribute(key) { delete this.attrs[key]; },
      addEventListener(type, run) { this.handlers[type] = run; },
      click() { return this.handlers.click(); }, input() { this.handlers.input({ target: this }); }, change() { return this.handlers.change({ target: this }); } });
    return nodes.get(id);
  }
  const chrome = {
    i18n: { getUILanguage: () => 'en', getMessage: key => key },
    runtime: { connect, sendMessage(message) {
      if (message.type === 'player-status') { localReads++; return Promise.resolve(localState); }
      return new Promise((resolve, reject) => requests.push({ ...message, resolve, reject }));
    } },
  };
  const document = { hidden: false, addEventListener(type, run) { windowHandlers[type] = run; }, documentElement: {}, getElementById: element };
  loadPopup({ chrome, document, navigator, location,
    setTimeout(run) { timeouts.push(run); },
    setInterval(run, delay) { assert.equal(delay, 1000); timers.set(++nextTimer, run); return nextTimer; },
    clearInterval(id) { timers.delete(id); },
    window: { addEventListener(type, run) { windowHandlers[type] = run; } },
  });
  function take(type) {
    const index = requests.findIndex(request => request.type === type);
    assert.notEqual(index, -1, `missing ${type} request`);
    return requests.splice(index, 1)[0];
  }
  return { element, take, document, requests, timers, timeouts, localReads: () => localReads,
    async visible(value) { document.hidden = !value; windowHandlers.visibilitychange?.(); await flush(); },
    setLocal(value) { localState = value; }, close() { windowHandlers.pagehide(); },
    async tick() { for (const run of timers.values()) run(); await flush(); }, async ready() {
    take('get-port').resolve({ ok: true, port: 17864 });
    take('check').resolve({ ok: true, active: false, compatibility });
    await flush();
  } };
}

test('the popup shows the saved song and keeps playback and volume controls available', async () => {
  const h = harness({ local: { ok: true, active: false, mode: 'local', popupControls: true, popupVolume: true,
    popupQueueControls: true, savedPlayer: { title: 'Restored song', artist: 'Artist', key: 'aaaaaaaaaaa',
      coverKey: 'https://i.ytimg.com/vi/a/cover.jpg', volume: 25, rating: 'LIKE', repeatMode: 'ALL', shuffleEnabled: false } } });
  await h.ready();
  assert.equal(h.element('playerSection').getAttribute('aria-label'), 'lastTrackLabel');
  assert.equal(h.element('trackTitle').textContent, 'Restored song');
  assert.equal(h.element('playPause').disabled, false);
  assert.equal(h.element('openPlayer').hidden, false);
  assert.equal(h.element('volumeValue').textContent, '25%');
  assert.equal(h.element('like').getAttribute('aria-pressed'), 'true');
  assert.equal(h.element('repeat').disabled, false);
  assert.equal(h.element('artwork').src, 'https://i.ytimg.com/vi/a/cover.jpg');
  const playing = h.element('playPause').click();
  const request = h.take('saved-control');
  assert.equal(request.trackKey, 'aaaaaaaaaaa');
  assert.equal(request.command, 'toggle');
  request.resolve({ ok: true }); await playing;
});

test('matching bridge players skip scans but check access periodically and fall back to a fresh local player', async () => {
  const status = { ok: true, active: true, popupControls: true, popupVolume: true, popupQueueControls: true,
    player: { id: '1', key: 'aaaaaaaaaaa', title: 'First', volume: 60 } };
  const h = harness({ local: { ...status, mode: 'local' } });
  h.take('get-port').resolve({ ok: true, port: 17864 });
  h.take('check').resolve(status);
  await flush();
  for (let i = 1; i <= 4; i++) {
    await h.tick();
    h.take('check').resolve(status);
    await flush();
    assert.equal(h.localReads(), i === 4 ? 2 : 1);
  }
  h.setLocal({ ...status, mode: 'local', player: { id: '2', key: 'bbbbbbbbbbb', title: 'Second' } });
  await h.tick();
  h.take('check').reject(Error('disconnected'));
  await flush();
  assert.equal(h.localReads(), 3);
  assert.equal(h.element('trackTitle').textContent, 'Second');
});

test('zero volume, legacy controls and selection changes cause immediate local checks', async () => {
  const player = { id: '1', key: 'aaaaaaaaaaa', title: 'First', volume: 60 };
  const status = { ok: true, active: true, popupControls: true, popupVolume: true, popupQueueControls: true, player };
  for (const change of [{ player: { ...player, volume: 0 } }, { popupQueueControls: false },
    { player: { ...player, key: 'bbbbbbbbbbb' } }, { playerStale: true }]) {
    const h = harness({ local: { ...status, mode: 'local' } });
    h.take('get-port').resolve({ ok: true, port: 17864 });
    h.take('check').resolve(status);
    await flush();
    await h.tick();
    h.take('check').resolve({ ...status, ...change });
    await flush();
    assert.equal(h.localReads(), 2);
  }
});

test('a pairing failure keeps its versions and PIN even when an older settings write rejects', async () => {
  const h = harness(); await h.ready();
  const pending = h.element('forget').click(), old = h.take('unpair');
  h.element('pin').value = '654321';
  const pair = h.element('connect').click();
  h.take('pair').resolve({ ok: false, error: 'Incompatible protocol', compatibility });
  await pair;
  old.reject(new Error('Connection lost'));
  await pending;
  assert.equal(h.element('feedback').textContent, 'Incompatible protocol');
  assert.ok(h.element('versions').textContent.includes(compatibility.pluginVersion));
  assert.equal(h.element('pin').value, '654321');
});

test('a delayed pairing response cannot replace a newer unpair result or clear its input', async () => {
  const h = harness(); await h.ready();
  h.element('pin').value = '654321';
  const pair = h.element('connect').click(), pairReply = h.take('pair');
  const unpair = h.element('forget').click();
  h.take('unpair').resolve({ ok: true }); await unpair;
  assert.equal(h.element('feedback').textContent, 'removed');
  pairReply.resolve({ ok: true, compatibility }); await pair;
  assert.equal(h.element('feedback').textContent, 'removed');
  assert.equal(h.element('versions').textContent, '');
  assert.equal(h.element('pin').value, '654321');
});

for (const rejected of [false, true]) {
  test(`a stale startup status ${rejected ? 'rejection' : 'response'} cannot replace a successful pairing`, async () => {
    const h = harness(), oldStatus = h.take('check');
    h.take('get-port').resolve({ ok: true, port: 17864 });
    h.element('pin').value = '654321';
    const pair = h.element('connect').click();
    h.take('pair').resolve({ ok: true, compatibility }); await pair;
    const versions = h.element('versions').textContent;
    if (rejected) oldStatus.reject(Error('old failure'));
    else oldStatus.resolve({ ok: false, error: 'old failure', compatibility: { pluginVersion: '9.9.9' } });
    await flush();
    assert.equal(h.element('feedback').textContent, '');
    assert.equal(h.element('status').textContent, 'player');
    assert.equal(h.element('versions').textContent, versions);
  });
}

test('a stale port-save response cannot replace the latest port and status', async () => {
  const h = harness(); await h.ready();
  h.element('port').value = '23111';
  const first = h.element('savePort').click(), oldReply = h.take('set-port');
  h.element('port').value = '23112';
  const second = h.element('savePort').click();
  h.take('set-port').resolve({ ok: true, port: 23112 }); await second;
  const status = h.element('feedback').textContent;
  oldReply.resolve({ ok: true, port: 23111 }); await first;
  assert.equal(h.element('port').value, '23112');
  assert.equal(h.element('feedback').textContent, status);
});

test('startup port loading preserves edits made before the response arrives', async () => {
  const h = harness();
  h.element('port').value = '23111'; h.element('port').input();
  await h.ready();
  assert.equal(h.element('port').value, '23111');
});

test('a port-save response preserves a newer unsaved edit', async () => {
  const h = harness(); await h.ready();
  h.element('port').value = '23111';
  const save = h.element('savePort').click();
  h.element('port').value = '23112'; h.element('port').input();
  h.take('set-port').resolve({ ok: true, port: 23111 }); await save;
  assert.equal(h.element('port').value, '23112');
  assert.equal(h.element('feedback').textContent, 'portSaved 23111');
});

test('validation of the latest user action supersedes an older pending status response', async () => {
  const h = harness(); await h.ready();
  const check = h.element('refresh').click(), oldReply = h.take('check');
  h.element('pin').value = '12'; await h.element('connect').click();
  oldReply.resolve({ ok: true, active: false, compatibility }); await check;
  assert.equal(h.element('feedback').textContent, 'invalid');
});

test('an open popup refreshes tracks, artwork failures, player closure and connection loss without overlapping polls', async () => {
  const h = harness(); await h.ready();
  await h.tick();
  const first = h.take('check');
  await h.tick();
  assert.equal(h.requests.length, 0, 'a slow poll must finish before another starts');
  first.resolve({ ok: true, active: true, track: 'First song', coverStatus: 'ready' }); await flush();
  assert.equal(h.element('trackTitle').textContent, 'First song');
  await h.tick();
  h.take('check').resolve({ ok: true, active: true, track: 'Next song', coverStatus: 'failed' }); await flush();
  assert.equal(h.element('trackTitle').textContent, 'Next song');
  assert.match(h.element('status').textContent, /artwork: coverFailed/);
  assert.doesNotMatch(h.element('trackTitle').textContent, /First song/);
  await h.tick();
  h.take('check').resolve({ ok: true, active: false }); await flush();
  assert.equal(h.element('status').textContent, 'paired');
  await h.tick();
  h.take('check').reject(Error('bridge offline')); await flush();
  assert.equal(h.element('status').textContent, 'bridge offline');
  await h.tick();
  h.take('check').resolve({ ok: true, active: true, track: 'Recovered song' }); await flush();
  assert.equal(h.element('trackTitle').textContent, 'Recovered song');
});

for (const [button, type, response] of [
  ['connect', 'pair', { ok: true, compatibility }],
  ['forget', 'unpair', { ok: true }],
  ['savePort', 'set-port', { ok: true, port: 23111 }],
]) {
  test(`automatic status waits for ${type} and preserves its feedback`, async () => {
    const h = harness(); await h.ready();
    h.element('pin').value = '654321'; h.element('port').value = '23111';
    const operation = h.element(button).click(), reply = h.take(type);
    await h.tick();
    assert.equal(h.requests.length, 0);
    reply.resolve(response); await operation;
    const feedback = h.element('feedback').textContent;
    if (type === 'pair') assert.equal(feedback, '');
    else assert.ok(feedback);
    await h.tick();
    h.take('check').resolve({ ok: true, active: true, track: 'Current song', compatibility }); await flush();
    assert.equal(h.element('trackTitle').textContent, 'Current song');
    assert.equal(h.element('feedback').textContent, feedback);
  });
}

test('a stale automatic read cannot replace a newer action or its versions, and later polling preserves validation feedback', async () => {
  const h = harness(); await h.ready();
  await h.tick();
  const oldReply = h.take('check');
  h.element('pin').value = '12'; await h.element('connect').click();
  const versions = h.element('versions').textContent;
  oldReply.resolve({ ok: true, active: true, track: 'Old song', compatibility: { pluginVersion: '9.9.9' } }); await flush();
  assert.equal(h.element('feedback').textContent, 'invalid');
  assert.doesNotMatch(h.element('trackTitle').textContent, /Old song/);
  assert.equal(h.element('versions').textContent, versions);
  await h.tick();
  h.take('check').resolve({ ok: true, active: true, track: 'New song', compatibility }); await flush();
  assert.equal(h.element('trackTitle').textContent, 'New song');
  assert.equal(h.element('feedback').textContent, 'invalid');
});

test('a cached popup drops the hidden target and checks the new track on return', async () => {
  const h = harness(); await h.ready(); await showState(h);
  await h.tick();
  const old = h.take('check');
  await h.visible(false);
  void h.element('next').click(); await flush();
  assert.equal(h.requests.length, 0);
  old.resolve(playerState()); await flush();
  await h.visible(true);
  assert.equal(h.element('next').disabled, true);
  h.take('check').resolve(playerState({ key: 'bbbbbbbbbbb', title: 'New track' })); await flush();
  const next = h.element('next').click(), request = h.take('control');
  assert.equal(request.trackKey, 'bbbbbbbbbbb');
  request.resolve({ ok: true }); await next;
  h.close();
});

test('hidden popups skip polling and closing clears the timer and discards outstanding status', async () => {
  const h = harness(); await h.ready();
  h.document.hidden = true;
  await h.tick();
  assert.equal(h.requests.length, 0);
  h.document.hidden = false;
  await h.tick();
  const reply = h.take('check'), status = h.element('status').textContent;
  h.close();
  assert.equal(h.timers.size, 0);
  reply.resolve({ ok: true, active: true, track: 'Closed song' }); await flush();
  assert.equal(h.element('status').textContent, status);
  await h.tick();
  assert.equal(h.requests.length, 0);
});

const playerState = (changes = {}) => ({ ok: true, active: true, popupControls: true, popupVolume: true, coverStatus: 'missing',
  compatibility, player: { id: '12', key: 'aaaaaaaaaaa', title: 'Player song', artist: 'Artist', playing: true,
    rating: 'INDIFFERENT', coverKey: '', volume: 50, muted: false, ...changes } });
async function showState(h, state = playerState()) {
  await h.tick(); h.take('check').resolve(state); await flush();
}

test('a playlist lookup survives a brief loss of identity and reads the same song only once more', async () => {
  const h = harness(); await h.ready();
  await showState(h, playerState({ trackEpoch: 'first' }));
  const button = h.element('lists');
  button.click();
  const first = h.take('popup-playlist');
  await showState(h, playerState({ displayOnly: true }));
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(h.element('playlistResult').textContent, 'playlistWorking');
  assert.equal(button.disabled, false);
  await showState(h, playerState({ trackEpoch: 'second' }));
  assert.ok(!h.requests.some(r => r.type === 'popup-playlist'));
  first.resolve({ ok: false, reason: 'player-changed' });
  await flush();
  const second = h.take('popup-playlist');
  assert.equal(second.mode, 'list');
  assert.equal(second.trackEpoch, 'second');
  second.resolve({ ok: true, playlist: { options: [] } });
  await flush();
  h.timeouts.shift()();
  assert.equal(h.element('playlistResult').textContent, 'playlistEmpty');
  await showState(h, playerState({ trackEpoch: 'third' }));
  assert.ok(!h.requests.some(r => r.type === 'popup-playlist'));
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  await showState(h, playerState({ key: 'bbbbbbbbbbb', trackEpoch: 'next' }));
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.equal(h.take('popup-playlist').trackEpoch, 'next');
  await showState(h, playerState({ id: '13', trackEpoch: 'other' }));
  assert.equal(button.getAttribute('aria-expanded'), 'false');
});

test('a playlist warning waits for recovery and appears if no fresh binding arrives', async () => {
  const h = harness(); await h.ready();
  await showState(h, playerState({ trackEpoch: 'first' }));
  h.element('lists').click();
  h.take('popup-playlist').resolve({ ok: false, reason: 'player-changed' });
  await flush();
  assert.equal(h.element('playlistResult').textContent, 'playlistWorking');
  h.timeouts.shift()();
  assert.equal(h.element('playlistResult').textContent, 'controlChanged');
});

test('closing a playlist during an interrupted lookup prevents a late refresh', async () => {
  const h = harness(); await h.ready();
  await showState(h, playerState({ trackEpoch: 'first' }));
  const button = h.element('lists');
  button.click();
  const first = h.take('popup-playlist');
  await showState(h, playerState({ displayOnly: true }));
  button.click();
  first.resolve({ ok: true, playlist: { options: [] } });
  await showState(h, playerState({ trackEpoch: 'second' }));
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.ok(!h.requests.some(r => r.type === 'popup-playlist'));
});

test('the popup separates the idle warning from stale routing and understands older bridges', async () => {
  const h = harness(); await h.ready();
  const stale = { ...playerState({ playing: false }), playerStale: true, canRefreshPlayer: true };
  await showState(h, { ...stale, playerIdle: false });
  assert.doesNotMatch(h.element('status').textContent, /stale/);
  await showState(h, { ...stale, playerIdle: true });
  assert.match(h.element('status').textContent, /stale/);
  await showState(h, stale);
  assert.match(h.element('status').textContent, /stale/);
});

test('a local refresh keeps live legacy bridge metadata ahead of a saved track', async () => {
  const h = harness({ local: { ok: true, active: false, mode: 'local', popupControls: true, popupVolume: true,
    savedPlayer: { title: 'Saved song', key: 'saved-song', volume: 30 } } });
  await h.ready();
  const legacy = { ok: true, active: true, track: 'Legacy player song' };
  await showState(h, legacy);
  assert.equal(h.element('trackTitle').textContent, 'Legacy player song');
  assert.equal(h.element('playerSection').getAttribute('aria-label'), 'nowPlayingLabel');
  await h.tick();
  assert.equal(h.element('trackTitle').textContent, 'Legacy player song', 'local polling cannot replace active bridge metadata');
  h.take('check').resolve({ ...legacy, playerStale: true }); await flush();
  assert.equal(h.element('trackTitle').textContent, 'Saved song');
  assert.equal(h.element('playerSection').getAttribute('aria-label'), 'lastTrackLabel');
});

test('popup queue controls select the bridge or the matching standalone player', async () => {
  const local = { ...playerState({ repeatMode: 'ONE', shuffleEnabled: false, playlistEpoch: 'local', playlistId: 'PLsame' }), mode: 'local', popupQueueControls: true };
  const h = harness({ local }); await h.ready();
  await showState(h, playerState());
  assert.equal(h.element('repeat').attrs['aria-label'], 'repeatOne');
  assert.equal(h.element('shuffle').disabled, false, 'Shuffle off remains available');
  const shuffle = h.element('shuffle').click();
  const standalone = h.take('local-control');
  assert.equal(standalone.playlistEpoch, 'local');
  assert.equal(standalone.playlistId, 'PLsame');
  assert.equal(standalone.command, 'shuffle');
  assert.equal(standalone.trackKey, local.player.key);
  standalone.resolve({ ok: true, queueReordered: true }); await shuffle;
  assert.equal(h.element('controlFeedback').textContent, 'queueReordered');
  assert.equal(h.element('shuffle').attrs['aria-pressed'], 'false');
  if (h.requests.some(request => request.type === 'check')) {
    h.take('check').resolve(playerState()); await flush();
  }
  await showState(h, { ...playerState({ repeatMode: 'ALL', shuffleEnabled: true, playlistEpoch: 'bridge', playlistId: 'PLsame', trackEpoch: 'live' }), popupQueueControls: true });
  assert.equal(h.element('repeat').attrs['aria-label'], 'repeatAll');
  assert.equal(h.element('shuffle').attrs['aria-pressed'], 'true');
  const repeat = h.element('repeat').click();
  const paired = h.take('control');
  assert.equal(paired.playlistEpoch, 'bridge');
  assert.equal(paired.playlistId, 'PLsame');
  assert.equal(paired.trackEpoch, undefined);
  assert.equal(paired.command, 'repeat');
  paired.resolve({ ok: true }); await repeat;
  if (h.requests.some(request => request.type === 'check')) {
    h.take('check').resolve(playerState()); await flush();
  }
  await showState(h, playerState({ playlistEpoch: 'local', playlistId: 'PLother' }));
  assert.equal(h.element('repeat').disabled, true, 'fallback cannot adopt a different playlist');
  await showState(h, playerState({ playlistEpoch: 'older' }));
  assert.equal(h.element('shuffle').disabled, true, 'fallback cannot adopt a newer playlist on the same song');
  h.setLocal({ ...local, player: { ...local.player, id: '13' } });
  await showState(h, playerState());
  assert.equal(h.element('shuffle').disabled, true, 'fallback cannot change a different selected tab');
});

test('rating and mute update the inline icons through pressed state', async () => {
  const h = harness(); await h.ready(); await showState(h);
  const states = () => ['like', 'dislike', 'mute'].map(id => h.element(id).getAttribute('aria-pressed'));
  assert.deepEqual(states(), ['false', 'false', 'false']);
  await showState(h, playerState({ rating: 'LIKE', muted: true }));
  assert.deepEqual(states(), ['true', 'false', 'true']);
  await showState(h, playerState({ rating: 'DISLIKE', muted: false }));
  assert.deepEqual(states(), ['false', 'true', 'false']);
});

test('player controls follow observed playback, rating, capability and connection state', async () => {
  const h = harness(); await h.ready();
  assert.equal(h.element('playPause').disabled, true);
  await showState(h);
  assert.equal(h.element('playPause').disabled, false);
  assert.equal(h.element('playPause').attrs['aria-label'], 'pause');
  assert.equal(h.element('pauseIcon').hidden, false);
  assert.equal(h.element('trackArtist').textContent, 'Artist');
  await showState(h, playerState({ playing: false, rating: 'LIKE' }));
  assert.equal(h.element('playPause').attrs['aria-label'], 'play');
  assert.equal(h.element('like').attrs['aria-pressed'], 'true');
  assert.equal(h.element('dislike').attrs['aria-pressed'], 'false');
  await showState(h, playerState({ rating: null }));
  assert.equal(h.element('like').disabled, true);
  assert.equal(h.element('playPause').disabled, false);
  await showState(h, { ...playerState(), playerStale: true });
  assert.equal(h.element('playPause').disabled, true);
  await showState(h, { ...playerState(), playerStale: true, canRefreshPlayer: true });
  assert.equal(h.element('playPause').disabled, false);
  await showState(h, { ok: true, active: true, track: 'Legacy song' });
  assert.equal(h.element('trackTitle').textContent, 'Legacy song');
  assert.equal(h.element('playPause').disabled, true);
  assert.match(h.element('status').textContent, /controlUpdate/);
  await showState(h, { ok: false, error: 'offline' });
  assert.equal(h.element('trackTitle').textContent, 'playerWaiting');
  assert.equal(h.element('like').attrs['aria-pressed'], 'false');
});

for (const [id, command] of [['previous', 'prev'], ['playPause', 'toggle'], ['next', 'next'], ['like', 'like'], ['dislike', 'dislike'], ['mute', 'mute']]) {
  test(`popup ${command} binds the request to the displayed track and waits for observed state`, async () => {
    const h = harness(); await h.ready(); await showState(h);
    const operation = h.element(id).click(), request = h.take('control');
    assert.equal(request.command, command);
    assert.equal(request.playerId, '12');
    assert.equal(request.trackKey, 'aaaaaaaaaaa');
    assert.equal(h.element(id).disabled, true);
    for (const button of ['previous', 'playPause', 'next', 'like', 'dislike', 'mute']) {
      assert.equal(h.element(button).attrs['aria-busy'], String(button === id));
      assert.equal(h.element(button).attrs['data-unavailable'], 'false');
    }
    await h.element(id).click();
    assert.equal(h.requests.length, 0, 'disabled controls must not duplicate the action');
    assert.equal(h.element('playPause').attrs['aria-label'], 'pause', 'no optimistic playback state');
    assert.equal(h.element('like').attrs['aria-pressed'], 'false', 'no optimistic rating');
    request.resolve({ ok: true }); await operation;
    assert.equal(h.element(id).attrs['aria-busy'], 'false');
    h.take('check').resolve(playerState({ playing: false, rating: 'LIKE', muted: true, volume: 55 })); await flush();
    assert.equal(h.element('playPause').attrs['aria-label'], 'play');
    assert.equal(h.element('like').attrs['aria-pressed'], 'true');
    assert.equal(h.element('volumeValue').textContent, '55%');
    assert.equal(h.element('mute').attrs['aria-pressed'], 'true');
  });
}

test('waiting for a rating leaves navigation available and suppresses conflicting inputs', async () => {
  const h = harness(); await h.ready(); await showState(h);
  const like = h.element('like').click(), rating = h.take('control');
  assert.equal(h.element('dislike').disabled, true);
  assert.equal(h.element('next').disabled, false);
  assert.equal(h.element('previous').disabled, false);
  const next = h.element('next').click(), navigation = h.take('control');
  assert.equal(h.element('previous').disabled, true);
  assert.equal(h.element('playPause').disabled, false);
  navigation.resolve({ ok: true }); await next;
  rating.resolve({ ok: false, reason: 'player-changed' }); await like;
  assert.equal(h.element('controlFeedback').textContent, '');
  h.take('check').resolve(playerState()); await flush();
});

test('a status read started before navigation cannot replace its follow-up or target the old song', async () => {
  const h = harness(); await h.ready(); await showState(h);
  await h.tick();
  const stale = h.take('check');
  const next = h.element('next').click();
  h.take('control').resolve({ ok: true });
  await next;
  stale.resolve(playerState({ title: 'Stale track' })); await flush();
  assert.notEqual(h.element('trackTitle').textContent, 'Stale track');
  h.take('check').resolve(playerState({ title: 'New track', key: 'bbbbbbbbbbb' }));
  await flush();
  const previous = h.element('previous').click();
  const command = h.take('control');
  assert.equal(command.trackKey, 'bbbbbbbbbbb');
  command.resolve({ ok: true }); await previous; h.close();
});

test('unconfirmed Play suggests a manual start without blaming autoplay or repeating the command', async () => {
  for (const playing of [false, true]) {
    const h = harness(); await h.ready(); await showState(h, playerState({ playing }));
    const operation = h.element('playPause').click();
    h.take('control').resolve({ ok: false, reason: 'playback-unconfirmed' });
    await operation;
    assert.equal(h.element('controlFeedback').textContent, playing ? 'controlFailed' : 'controlPlayUnconfirmed');
    assert.equal(h.requests.filter(r => r.type === 'control').length, 0);
    h.close();
  }
});

test('site autoplay help follows the browser and never turns a timeout into a confirmed block', async () => {
  for (const [env, reason, expected] of [
    [{ navigator: { userAgent: 'Edg/150' } }, 'playback-unconfirmed', 'edgeAutoplay'],
    [{ location: { protocol: 'moz-extension:' } }, 'autoplay-blocked', 'firefoxAutoplay'],
    [{}, 'playback-unconfirmed', null],
  ]) {
    const h = harness(env);
    await h.ready();
    await showState(h, playerState({ playing: false }));
    const play = h.element('playPause').click();
    h.take('control').resolve({ ok: false, reason });
    await play;
    assert.equal(h.element('controlFeedback').textContent,
      reason === 'autoplay-blocked' ? 'controlAutoplay' : 'controlPlayUnconfirmed');
    assert.equal(h.element('autoplayHelp').hidden, !expected);
    if (expected) assert.equal(h.element('autoplaySteps').textContent, expected);
    assert.equal(h.requests.filter(r => r.type === 'control').length, 0);
    h.element('autoplayHelp').open = true;
    await showState(h, playerState({ playing: true }));
    const pause = h.element('playPause').click();
    h.take('control').resolve({ ok: false, reason: 'playback-unconfirmed' });
    await pause;
    assert.equal(h.element('autoplayHelp').hidden, true);
    assert.equal(h.element('autoplayHelp').open, false);
    h.close();
  }
});

test('the popup explains a blocked Play without retrying it', async () => {
  const h = harness(); await h.ready(); await showState(h);
  const operation = h.element('playPause').click();
  h.take('control').resolve({ ok: false, reason: 'autoplay-blocked' });
  await operation;
  assert.equal(h.element('controlFeedback').textContent, 'controlAutoplay');
  assert.equal(h.requests.filter(r => r.type === 'control').length, 0);
  h.close();
});

test('Pause stays available during navigation and an older command result cannot replace its feedback', async () => {
  const h = harness(); await h.ready(); await showState(h);
  const next = h.element('next').click(), nextReply = h.take('control');
  assert.equal(h.element('playPause').disabled, false);
  const pause = h.element('playPause').click(), pauseReply = h.take('control');
  pauseReply.resolve({ ok: false, reason: 'player-changed' }); await pause;
  assert.equal(h.element('controlFeedback').textContent, 'controlChanged');
  nextReply.resolve({ ok: false, reason: 'command-superseded' }); await next;
  assert.equal(h.element('controlFeedback').textContent, 'controlChanged');
  h.take('check').resolve(playerState({ playing: false })); await flush();
});

test('artwork replies cannot replace a newer track and untrusted images retain the placeholder', async () => {
  const h = harness(); await h.ready();
  await showState(h, { ...playerState({ coverKey: 'cover-a' }), coverStatus: 'ready' });
  const first = h.take('artwork');
  assert.equal(first.trackKey, 'aaaaaaaaaaa');
  await showState(h, { ...playerState({ key: 'bbbbbbbbbbb', coverKey: 'cover-b' }), coverStatus: 'ready' });
  const second = h.take('artwork');
  first.resolve({ ok: true, image: 'data:image/png;base64,AQID' }); await flush();
  assert.equal(h.element('artwork').hidden, true);
  second.resolve({ ok: true, image: 'data:image/svg+xml;base64,AQID' }); await flush();
  assert.equal(h.element('artwork').hidden, true);
  assert.equal(h.element('coverFallback').hidden, false);
  await showState(h, { ...playerState({ key: 'ccccccccccc', coverKey: 'cover-c' }), coverStatus: 'ready' });
  h.take('artwork').resolve({ ok: true, image: 'data:image/png;base64,AQID' }); await flush();
  assert.equal(h.element('artwork').hidden, false);
  assert.equal(h.element('coverFallback').hidden, true);
  await showState(h, { ok: false });
  assert.equal(h.element('artwork').hidden, true);
  assert.equal(h.element('playPause').disabled, true);
});

test('connection settings honor a user opening them before the startup check finishes', async () => {
  const h = harness();
  h.element('connectionSettings').open = true;
  await h.element('settingsSummary').click();
  await h.ready();
  assert.equal(h.element('connectionSettings').open, true);
});

test('volume slider coalesces rapid changes, preserves dragging through polls and confirms the last absolute value', async () => {
  const h = harness(); await h.ready(); await showState(h);
  assert.equal(h.element('volumeSlider').value, '50');
  h.element('volumeSlider').value = '0'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  assert.equal(h.element('volumeSlider').style['--level'], '0');
  const first = h.take('control');
  assert.equal(first.command, 'volume_set'); assert.equal(first.amount, 0);
  assert.equal(h.element('volumeSlider').disabled, false);
  h.element('volumeSlider').value = '60'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  h.element('volumeSlider').value = '85'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  await showState(h, playerState({ volume: 30 }));
  assert.equal(h.element('volumeSlider').value, '85', 'polls must not move the thumb during input');
  assert.equal(h.element('volumeValue').textContent, '85%');
  assert.equal(h.element('volumeSlider').style['--level'], '0.85', 'fill stays with the thumb during a stale poll');
  assert.equal(h.requests.length, 0, 'only one volume request is sent at a time');
  first.resolve({ ok: true }); await flush();
  const last = h.take('control');
  assert.equal(last.amount, 85, 'intermediate 60 is coalesced');
  last.resolve({ ok: true }); await flush();
  h.take('check').resolve(playerState({ volume: 85 })); await flush();
  assert.equal(h.element('volumeSlider').value, '85');
  await showState(h, playerState({ volume: 100 }));
  assert.equal(h.element('volumeSlider').value, '100');
});

test('unconfirmed slider input restores observed volume and identity changes discard queued input', async () => {
  const h = harness(); await h.ready(); await showState(h);
  h.element('volumeSlider').value = '70'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  const reply = h.take('control');
  h.element('volumeSlider').value = '90'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  await showState(h, playerState({ id: '13', key: 'new-track', volume: 25 }));
  reply.resolve({ ok: false }); await flush();
  assert.equal(h.element('volumeSlider').value, '25');
  assert.equal(h.element('volumeSlider').style['--level'], '0.25', 'fill switches to the new player');
  assert.ok(!h.requests.some(request => request.type === 'control'), 'no queued input reaches the new player');
  h.take('check').resolve({ ok: false }); await flush();
  assert.equal(h.element('volumeSlider').disabled, true);
  assert.equal(h.element('volumeValue').textContent, '—');
});

test('standalone controls keep working without a bridge and switch routes only for the next input after recovery', async () => {
  const local = { ...playerState(), mode: 'local' };
  const h = harness({ local }); await h.ready();
  assert.equal(h.element('playPause').disabled, false);
  const action = h.element('playPause').click(), reply = h.take('local-control');
  assert.equal(reply.command, 'toggle');
  reply.resolve({ ok: true }); await action;
  h.take('check').resolve({ ...playerState(), player: { ...local.player, volume: 55 } }); await flush();
  const recovered = h.element('next').click(), bridgeReply = h.take('control');
  assert.equal(bridgeReply.command, 'next');
  bridgeReply.resolve({ ok: false }); await recovered;
  h.take('check').resolve({ ok: false, error: 'offline' }); await flush();
  assert.equal(h.element('playPause').disabled, false);
  assert.ok(!h.requests.some(request => request.type === 'local-control'), 'failed bridge input is never retried locally');
});

test('closing the popup drops a queued volume target without replaying the in-flight request', async () => {
  const h = harness(); await h.ready(); await showState(h);
  h.element('volumeSlider').value = '30'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  const first = h.take('control');
  h.element('volumeSlider').value = '70'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  h.close();
  first.resolve({ ok: true }); await flush();
  assert.equal(h.requests.length, 0, 'closure stops both queued commands and refresh requests');
  assert.equal(h.timers.size, 0);
});

test('a queued volume edit retains its captured route when the bridge recovers', async () => {
  const h = harness({ local: { ...playerState(), mode: 'local' } }); await h.ready();
  h.element('volumeSlider').value = '30'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  const first = h.take('local-control');
  h.element('volumeSlider').value = '70'; h.element('volumeSlider').input(); h.element('volumeSlider').change();
  await showState(h);
  first.resolve({ ok: true }); await flush();
  const queued = h.take('local-control');
  assert.equal(queued.amount, 70);
  assert.ok(!h.requests.some(request => request.type === 'control'));
  queued.resolve({ ok: false }); await flush();
  assert.ok(!h.requests.some(request => request.type === 'control'), 'failure cannot replay through the recovered bridge');
  h.close();
});

test('the popup always offers Open Music and suppresses duplicate clicks', async () => {
  const h = harness(); await h.ready();
  assert.equal(h.element('openPlayer').hidden, false);
  assert.equal(h.element('openPlayer').disabled, false);
  const action = h.element('openPlayer').click();
  const open = h.take('open-player');
  assert.deepEqual(Object.keys(open).sort(), ['reject', 'resolve', 'type']);
  assert.equal(h.element('openPlayer').disabled, true);
  assert.equal(h.element('openPlayer').getAttribute('aria-busy'), 'true');
  await h.element('openPlayer').click();
  assert.ok(!h.requests.some(request => request.type === 'open-player'));
  open.resolve({ ok: true }); await action;
  h.take('check').resolve(playerState()); await flush();
  assert.equal(h.element('openPlayer').hidden, false);
  const focus = h.element('openPlayer').click();
  h.take('open-player').resolve({ ok: true }); await focus;
  h.take('check').resolve(playerState()); await flush();
  await showState(h, { ok: true, active: false });
  assert.equal(h.element('openPlayer').hidden, false);
});

for (const reject of [false, true]) {
  test(`a failed Open ${reject ? 'rejection' : 'response'} shows feedback and permits retry`, async () => {
    const h = harness(); await h.ready();
    const action = h.element('openPlayer').click(), reply = h.take('open-player');
    if (reject) reply.reject(Error('Browser unavailable')); else reply.resolve({ ok: false });
    await action;
    assert.equal(h.element('controlFeedback').textContent, 'openPlayerFailed');
    assert.equal(h.element('openPlayer').disabled, false);
    h.close();
  });
}

test('a late Open failure cannot overwrite a newer player command result', async () => {
  const h = harness(); await h.ready();
  const opening = h.element('openPlayer').click(), openReply = h.take('open-player');
  await showState(h);
  const control = h.element('playPause').click();
  h.take('control').resolve({ ok: false }); await control;
  assert.equal(h.element('controlFeedback').textContent, 'controlFailed');
  openReply.resolve({ ok: false }); await opening;
  assert.equal(h.element('controlFeedback').textContent, 'controlFailed');
  h.close();
});

test('ratings stay disabled until an ID is available for the displayed song', async () => {
  const h = harness(); await h.ready();
  const key = '["Player song","Artist"]';
  for (const playerTrackId of [undefined, 'aaaaaaaaaaa']) {
    await showState(h, playerState({ key, playerTrackId }));
    for (const button of ['like', 'dislike']) assert.equal(h.element(button).disabled, !playerTrackId);
    assert.equal(h.element('playPause').disabled, false);
  }
  h.close();
});

test('paired and standalone popups explain layout restrictions per command and clear them on resize', async () => {
  for (const mode of ['local', 'bridge']) {
    const player = { title: 'Track', id: '1', key: 'song', playerTrackId: 'aaaaaaaaaaa', rating: 'LIKE', volume: 27,
      controlIssues: { like: 'hidden', prev: 'disabled', volume: 'ambiguous', next: 'bogus' } };
    const status = { ok: true, active: true, mode, popupControls: true, popupVolume: true, player };
    const h = harness(mode === 'local' ? { local: status } : {});
    h.take('get-port').resolve({ ok: true, port: 17864 });
    h.take('check').resolve(mode === 'bridge' ? status : { ok: false });
    await flush();
    assert.equal(h.element('like').disabled, true);
    assert.match(h.element('like').attrs.title, /controlHidden/);
    assert.equal(h.element('layoutNotice').hidden, false);
    assert.match(h.element('layoutNotice').textContent, /likeLabel.*controlHidden/);
    assert.equal(h.element('dislike').disabled, false);
    assert.equal(h.element('next').disabled, false);
    assert.equal(h.element('volumeSlider').disabled, true);
    assert.equal(h.element('volumeValue').textContent, '—');
    assert.match(h.element('previous').attrs.title, /controlDisabled/);
    // Older extensions can report the media gain while the slider is absent.
    player.volume = 7;
    player.controlIssues.volume = 'missing';
    await h.tick();
    h.take('check').resolve(mode === 'bridge' ? status : { ok: false });
    await flush();
    assert.equal(h.element('volumeValue').textContent, '—');
    assert.equal(h.element('volumeSlider').disabled, true);
    // Older bridges can turn a missing percentage into zero.
    player.volume = 0;
    player.controlIssues.volume = 'hidden';
    await h.tick();
    h.take('check').resolve(mode === 'bridge' ? status : { ok: false });
    await flush();
    assert.equal(h.element('volumeValue').textContent, '—');
    delete player.controlIssues;
    await h.tick();
    h.take('check').resolve(mode === 'bridge' ? status : { ok: false });
    await flush();
    assert.equal(h.element('layoutNotice').hidden, true);
    assert.equal(h.element('like').disabled, false);
    assert.equal(h.element('volumeSlider').disabled, false);
    assert.equal(h.element('volumeValue').textContent, '0%');
    const group = h.element('volumeControls');
    group.handlers.pointerenter();
    assert.notEqual(group.getAttribute('data-open'), null);
    h.element('volumeSlider').handlers.pointerdown({ isPrimary: true, button: 0, pointerId: 1 });
    assert.notEqual(group.getAttribute('data-adjusting'), null);
    player.controlIssues = { volume: 'hidden' };
    await h.tick();
    h.take('check').resolve(mode === 'bridge' ? status : { ok: false });
    await flush();
    assert.equal(h.element('volumeSlider').disabled, true);
    assert.equal(group.getAttribute('data-open'), null);
    assert.equal(group.getAttribute('data-adjusting'), null);
    assert.equal(h.element('mute').disabled, false);
    h.close();
  }
});

test('a legacy bridge zero needs matching live layout evidence before the popup hides it', async () => {
  const player = { id: '1', key: 'song', title: 'Song', volume: 0 };
  const status = { ok: true, active: true, popupControls: true, popupVolume: true, player };
  const h = harness();
  await h.ready();
  for (const [change, hidden] of [
    [{}, true], [{ id: '2' }, false], [{ key: 'other' }, false],
    [{ controlIssues: { volume: 'ambiguous' } }, true], [{ controlIssues: { volume: 'missing' } }, true],
    [{ volume: 0, controlIssues: {} }, false],
  ]) {
    h.setLocal({ ...status, mode: 'local', player: {
      ...player, volume: null, controlIssues: { volume: 'hidden' }, ...change,
    } });
    await h.tick();
    h.take('check').resolve(status);
    await flush();
    assert.equal(h.element('volumeValue').textContent, hidden ? '—' : '0%');
    assert.equal(h.element('volumeSlider').disabled, hidden);
  }
  h.close();
});

test('ratings wait for a post-navigation snapshot from the active route', async () => {
  for (const id of ['previous', 'next', 'dislike']) {
    const h = harness(); await h.ready(); await showState(h);
    await h.tick();
    const before = h.take('check');
    const navigation = h.element(id).click();
    h.take('control').resolve({ ok: true });
    await navigation; await flush();
    assert.equal(h.element('playPause').disabled, false);
    assert.equal(h.element('like').disabled, true);
    assert.equal(h.element('dislike').disabled, true);
    before.resolve(playerState()); await flush();
    assert.equal(h.element('like').disabled, true);
    await h.element('like').click();
    assert.ok(!h.requests.some(request => request.type === 'control'));
    h.take('check').resolve(playerState({ key: 'bbbbbbbbbbb' })); await flush();
    assert.equal(h.element('like').disabled, false);
    const rating = h.element('like').click();
    const sent = h.take('control');
    assert.equal(sent.trackKey, 'bbbbbbbbbbb');
    sent.resolve({ ok: true }); await rating;
    h.close();
  }
});

test('saved playback sends the displayed API ID and does not open a labels-only song', async () => {
  for (const fields of [{ playerTrackId: 'aaaaaaaaaaa' }, {}, { playerTrackId: 'aaaaaaaaaaa', retainedPlayerId: true }]) {
    const h = harness({ local: { ok: true, active: false, mode: 'local', popupControls: true, popupVolume: true,
      savedPlayer: { key: '["Song","Artist"]', title: 'Song', artist: 'Artist', volume: 20, ...fields } } });
    await h.ready();
    const enabled = !!fields.playerTrackId && !fields.retainedPlayerId;
    assert.equal(h.element('playPause').disabled, !enabled);
    assert.equal(h.element('volumeSlider').disabled, !enabled);
    assert.equal(h.element('openPlayer').disabled, false);
    if (!enabled) continue;
    const pending = h.element('playPause').click();
    const request = h.take('saved-control');
    assert.equal(request.playerTrackId, fields.playerTrackId);
    request.resolve({ ok: true });
    await pending;
  }
});

test('queued saved volume cannot follow another API song with identical labels', async () => {
  const local = playerTrackId => ({ ok: true, active: false, mode: 'local', popupControls: true, popupVolume: true,
    savedPlayer: { key: '["Song","Artist"]', title: 'Song', artist: 'Artist', playerTrackId, volume: 20 } });
  const h = harness({ local: local('aaaaaaaaaaa') });
  await h.ready();
  const slider = h.element('volumeSlider');
  slider.value = '31'; slider.input(); slider.change();
  const first = h.take('saved-control');
  assert.equal(first.playerTrackId, 'aaaaaaaaaaa');
  slider.value = '32'; slider.input(); slider.change();
  h.setLocal(local('bbbbbbbbbbb'));
  await h.tick();
  first.resolve({ ok: false, reason: 'player-changed' });
  await flush();
  assert.equal(h.requests.some(request => request.type === 'saved-control'), false);
  assert.equal(slider.value, '20');
  h.close();
});

test('a saved slider edit cannot outlive an artist change and return on the same watch URL', async () => {
  const local = artist => ({ ok: true, active: false, mode: 'local', popupControls: true, popupVolume: true,
    savedPlayer: { key: 'aaaaaaaaaaa', trackId: 'aaaaaaaaaaa', title: 'Song', artist, volume: 20 } });
  const h = harness({ local: local('Artist') });
  await h.ready();
  const slider = h.element('volumeSlider');
  slider.value = '31'; slider.input(); slider.change();
  const first = h.take('saved-control');
  assert.equal(first.savedArtist, 'Artist');
  slider.value = '32'; slider.input(); slider.change();
  for (const artist of ['Other', 'Artist']) {
    h.setLocal(local(artist));
    await h.tick();
  }
  first.resolve({ ok: false, reason: 'player-changed' });
  await flush();
  assert.equal(h.requests.some(request => request.type === 'saved-control'), false);
  assert.equal(slider.value, '20');
  h.close();
});

test('Music and bridge guidance clear independently and a bridge outage leaves local controls available', async () => {
  const h = harness({ local: { ok: false, reason: 'site-access-required' } });
  const offline = { ok: false, reason: 'bridge-access-unconfirmed' };
  h.take('get-port').resolve({ ok: true, port: 17864 });
  h.take('check').resolve(offline);
  await flush();
  assert.equal(h.element('accessNotice').textContent, 'siteAccessRequired');
  assert.equal(h.element('status').textContent, 'bridgeAccessCheck');
  await h.tick();
  h.take('check').resolve({ ok: true, active: false, siteAccessRequired: true });
  await flush();
  assert.equal(h.element('status').textContent, 'player', 'avoid opening or reloading Music while access is withheld');
  assert.equal(h.element('accessNotice').textContent, 'siteAccessRequired');
  h.setLocal({ ok: true, active: true, mode: 'local', popupControls: true,
    player: { id: '7', key: 'aaaaaaaaaaa', title: 'Song' } });
  await h.tick();
  h.take('check').resolve(offline);
  await flush();
  assert.equal(h.element('accessNotice').textContent, '');
  assert.equal(h.element('playPause').disabled, false);
  h.element('pin').value = '654321';
  const pair = h.element('connect').click();
  h.take('pair').resolve(offline);
  await pair;
  assert.equal(h.element('pin').value, '654321');
  assert.equal(h.element('status').textContent, 'bridgeAccessCheck');
  await h.tick();
  h.take('check').resolve({ ok: true, active: false });
  await flush();
  assert.equal(h.element('status').textContent, 'player', 'a local player is already open');
  assert.equal(h.element('feedback').textContent, '');
  assert.equal(h.requests.length, 0);
});

test('missing site access overrides a live bridge selection and clears when granted', async () => {
  const h = harness({ local: { ok: false, reason: 'site-access-required' } });
  const live = { ok: true, active: true, popupControls: true, popupVolume: true, compatibility,
    player: { id: '1', key: 'aaaaaaaaaaa', title: 'Song', volume: 40 } };
  h.take('get-port').resolve({ ok: true, port: 17864 });
  h.take('check').resolve(live);
  await flush();
  assert.equal(h.element('accessNotice').textContent, 'siteAccessRequired');
  assert.equal(h.element('status').textContent, 'player', 'the bridge may have returned stale player data first');
  for (const id of ['openPlayer', 'playPause', 'mute', 'volumeSlider']) assert.equal(h.element(id).disabled, true);
  await h.element('openPlayer').click();
  assert.equal(h.requests.length, 0);
  h.setLocal({ ...live, mode: 'local' });
  await h.tick();
  h.take('check').resolve(live);
  await flush();
  assert.equal(h.element('accessNotice').textContent, '');
  for (const id of ['openPlayer', 'playPause', 'mute', 'volumeSlider']) assert.equal(h.element(id).disabled, false);
});

test('setup follows pairing across initial outage, recovery, revocation and unpair', async () => {
  const h = harness();
  h.take('get-port').resolve({ ok: true, port: 17864 });
  const reply = async (result, paired) => {
    h.take('check').resolve(result);
    await flush();
    for (const id of ['companionHint', 'installPlugin', 'pinLabel', 'pin', 'guide', 'connect']) {
      assert.equal(h.element(id).hidden, paired, id);
    }
    for (const id of ['openStreamDeck', 'refresh', 'port', 'copyDiagnostics']) assert.equal(h.element(id).hidden, false);
    assert.equal(h.element('forget').hidden, !paired && !result.revoked);
  };
  await reply({ ok: false, paired: true, error: 'offline' }, true);
  assert.equal(h.element('status').textContent, 'offline');
  await h.tick();
  await reply({ ok: true, browser: 'edge', compatibility }, true);
  assert.equal(h.element('status').textContent, 'Edge · paired');
  assert.doesNotMatch(h.element('versions').textContent, /protocolLabel/);
  await h.tick();
  await reply({ ok: true, compatibility: { ...compatibility, legacy: true } }, true);
  assert.match(h.element('versions').textContent, /protocolLabel: 1 .*legacyProtocol/);
  await h.tick();
  await reply({ ok: false, paired: false, revoked: true, error: 'Pair again' }, false);
  assert.equal(h.element('status').textContent, 'Pair again');
  const forget = h.element('forget').click();
  h.take('unpair').resolve({ ok: true });
  await forget;
  await h.tick();
  await reply({ ok: false, paired: false }, false);
  assert.equal(h.element('feedback').textContent, 'removed');
  assert.equal(h.element('status').textContent, '');
});

test('pairing identifies the running extension without sending user agent data', async () => {
  for (const [browser, navigator, protocol = 'chrome-extension:'] of [
    ['chrome', { userAgent: 'Chrome/159' }], ['opera', { userAgent: 'Chrome/159 OPR/78' }],
    ['brave', { brave: {} }], ['vivaldi', { userAgent: 'Chrome/159 Vivaldi/8' }],
    ['edge', { userAgentData: { brands: [{ brand: 'Chromium' }, { brand: 'Microsoft Edge' }] } }],
    ['firefox', { userAgent: 'Chrome/159' }, 'moz-extension:'],
  ]) {
    const h = harness({ navigator, location: { protocol } });
    h.take('get-port').resolve({ ok: true, port: 17864 });
    h.take('check').resolve({ ok: false, paired: false });
    await flush();
    h.element('pin').value = '123456';
    const click = h.element('connect').click();
    const { resolve, reject, ...message } = h.take('pair');
    assert.deepEqual(message, { type: 'pair', pin: '123456', browser, autoBrowser: true });
    resolve({ ok: true, compatibility });
    await click;
    assert.equal(h.element('connectionSettings').open, false);
    assert.equal(h.element('pin').hidden, true);
    assert.equal(h.element('installPlugin').hidden, true);
  }
});

test('the popup keeps unpair available until local cleanup succeeds after revocation', async () => {
  const h = harness();
  await h.ready();
  const failed = h.element('forget').click();
  h.take('unpair').resolve({ ok: false, error: 'clearLastTrackFailed' });
  await failed;
  await h.tick();
  h.take('check').resolve({ ok: false, paired: false });
  await flush();
  assert.equal(h.element('feedback').textContent, 'clearLastTrackFailed');
  assert.equal(h.element('forget').hidden, false);
  const retry = h.element('forget').click();
  h.take('unpair').resolve({ ok: true });
  await retry;
  assert.equal(h.element('forget').hidden, true);
});

test('sync hints refresh the displayed bridge tab after confirmation, coalescing racing reads', async () => {
  let notify, disconnect;
  const h = harness({ connect: () => ({
    onMessage: { addListener(fn) { notify = fn; } },
    onDisconnect: { addListener(fn) { disconnect = fn; } },
    disconnect() { disconnect(); },
  }) });
  const live = { ok: true, active: true, popupControls: true, popupVolume: true, compatibility,
    player: { id: '7', key: 'aaaaaaaaaaa', title: 'Song', playing: false } };
  h.take('get-port').resolve({ ok: true, port: 17864 });
  h.take('check').resolve(live);
  await flush();
  assert.equal(typeof notify, 'function');
  notify(8);
  const input = h.element('playPause').click();
  notify(7);
  h.take('control').resolve({ ok: true });
  assert.equal(h.requests.length, 0);
  await input;
  const old = h.take('check');
  notify(7);
  notify(7);
  assert.equal(h.requests.length, 0);
  old.resolve(live);
  await flush();
  h.take('check').resolve({ ...live, player: { ...live.player, playing: true } });
  await flush();
  assert.equal(h.element('playIcon').hidden, true);
  await h.visible(false);
  notify(7);
  assert.equal(h.requests.length, 0);
  await h.visible(true);
  h.take('check').resolve(live);
  await flush();
  disconnect();
  await h.tick();
  h.take('check').resolve(live);
  await flush();
  h.close();
  notify(7);
  assert.equal(h.requests.length, 0);
});
