import test from 'node:test';
import assert from 'node:assert/strict';
import { playerHarness } from './helpers/player.mjs';

// Use one epoch clock for test deadlines and the simulated browser. Its
// elapsed time follows the timers even when the host wall clock is adjusted.
const Date = class extends globalThis.Date {
  static now() { return Math.floor(performance.timeOrigin + performance.now()); }
};

function harness({ ready = true, blocked = false, error = false, noEffect = false,
  restart = false, playBlocked = false, playNoEffect = false, initialState = 2,
  cueOnNavigation = false, ignoreUntilPlaying = false, seekEvent = true, ignoredTypes = [], playPromise,
  unloadedUntilPlay = false, rejectUncued = false, clearOnError = false, clickError,
  ignoredPlayRequests = 0, blockedPlayRequest = 0, unstartedOnNavigation = false, pause, ignoreToggle } = {}) {
  const player = playerHarness({ date: Date });
  let state = initialState, track = 'aaaaaaaaaaa', clicks = 0, time = 0, plays = 0, pauses = 0, ignored = 0;
  let playButtonDisabled = false, navigationDisabled = false;
  let initialized = !unloadedUntilPlay;
  if (unloadedUntilPlay) { player.audio.readyState = 0; player.audio.currentSrc = ''; player.audio.paused = true; }
  const listeners = new Map();
  const mediaListeners = new Map();
  const add = (map, name, fn) => { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); };
  const remove = (map, name, fn) => { map.get(name)?.delete(fn); if (!map.get(name)?.size) map.delete(name); };
  const emit = (map, name, event) => { for (const fn of map.get(name) || []) fn(event); };
  player.audio.addEventListener = (name, fn) => add(mediaListeners, name, fn);
  player.audio.removeEventListener = (name, fn) => remove(mediaListeners, name, fn);
  let api = {
    isReady: () => ready,
    getPlayerState: () => state,
    getVideoData: () => ({ video_id: initialized ? track : '' }),
    getCurrentTime: () => time,
    playVideo() {
      plays++;
      if (playBlocked || plays === blockedPlayRequest) { emit(listeners, 'onAutoplayBlocked'); return; }
      if (plays <= ignoredPlayRequests) return;
      if (!playNoEffect) state = 1;
      return playPromise;
    },
    ...(pause && { pauseVideo() {
      pauses++;
      return pause(() => { state = 2; player.audio.paused = true; });
    } }),
    addEventListener: (name, fn) => add(listeners, name, fn),
    removeEventListener: (name, fn) => remove(listeners, name, fn),
  };
  const button = type => ({
    get disabled() { return type === 'toggle' ? playButtonDisabled : navigationDisabled; },
    getAttribute: () => null,
    click() {
      clicks++;
      if (clickError) throw clickError;
      if (rejectUncued && !initialized && state !== 5) {
        emit(listeners, 'onError', { data: 2 }); return;
      }
      if (blocked) { emit(listeners, 'onAutoplayBlocked'); return; }
      if (error) {
        if (clearOnError) {
          state = -1; initialized = false; player.audio.readyState = 0; player.audio.currentSrc = '';
        }
        emit(listeners, 'onError', { data: typeof error === 'number' ? error : undefined }); return;
      }
      if (noEffect) return;
      if (ignoredTypes.includes(type) || (type === 'toggle' && ignoreToggle?.(state))) return;
      if (type !== 'toggle' && ignoreUntilPlaying && state !== 1) { ignored++; return; }
      if (type === 'toggle') {
        state = state === 1 || state === 3 ? 2 : 1;
        initialized = true; player.audio.readyState = 4; player.audio.currentSrc = track;
      }
      else if (type === 'prev' && (restart || time > 5)) {
        time = 0;
        if (seekEvent) emit(mediaListeners, 'seeked');
      }
      else track = String(clicks).padStart(11, type === 'next' ? 'b' : 'c');
      if (type !== 'toggle' && cueOnNavigation) state = 5;
      if (type !== 'toggle' && unstartedOnNavigation) {
        state = -1; player.audio.readyState = 0; player.audio.currentSrc = '';
      }
    },
  });
  const buttons = { '.play-pause-button': button('toggle'), '.next-button': button('next'), '.previous-button': button('prev') };
  player.setDocument({
    querySelector: selector => selector === '#movie_player' ? api : buttons[selector.replace('ytmusic-player-bar ', '')] || null,
    querySelectorAll: selector => selector === 'video, audio' ? [player.audio] :
      [buttons[selector.replace('ytmusic-player-bar ', '')]].filter(Boolean),
  });
  return { player, api, buttons, listeners, mediaListeners, clicks: () => clicks, plays: () => plays, pauses: () => pauses,
    state: () => state, ignored: () => ignored, ready: value => { ready = value; },
    disableNavigation: value => { navigationDisabled = value; },
    disablePlayButton: value => { playButtonDisabled = value; },
    setState: value => { state = value; },
    setTrack: value => { track = value; },
    identifyTrack: () => { initialized = true; },
    replaceApi: () => { api = { ...api }; },
    time: value => { time = value; },
    send: (command, expiresAt, dispatchOnly = false) => player.send({ type: 'player-playback', command, expiresAt, dispatchOnly }),
    result: pending => player.send({ type: 'player-playback-result', pending }) };
}

test('an audible, stalled first Play reports browser policy and accepts a new input after activation', async () => {
  const h = harness({ initialState: -1, ignoredTypes: ['toggle'] });
  h.player.audio.paused = true;
  h.player.setNavigator({ userActivation: { hasBeenActive: false, isActive: false },
    getAutoplayPolicy: media => media === h.player.audio ? 'allowed-muted' : 'allowed' });
  const result = await h.send('toggle', Date.now() + 1500);
  assert.equal(result.reason, 'autoplay-blocked');
  assert.equal(result.diagnostic.inputAction, 'play-button');
  assert.equal(h.clicks(), 1);
  h.player.setNavigator({ userActivation: { hasBeenActive: true } });
  h.buttons['.play-pause-button'].click = () => h.setState(1);
  assert.equal((await h.send('toggle')).ok, true);
});

test('no activation alone or an inaudible player is not proof of autoplay blocking', async () => {
  for (const policy of [undefined, () => 'allowed-muted', () => { throw Error(); }]) {
    const h = harness({ initialState: -1, noEffect: true });
    h.player.audio.paused = true;
    h.player.audio.muted = true;
    h.player.setNavigator({ userActivation: { hasBeenActive: false }, getAutoplayPolicy: policy });
    assert.equal((await h.send('toggle', Date.now() + 240)).reason, 'playback-unconfirmed');
  }
});

test('site error diagnostics retain the numeric event code and the control phase', async () => {
  const h = harness({ error: 153 });
  const result = await h.send('play');
  assert.equal(result.reason, 'player-error');
  assert.equal(result.diagnostic.source, 'site-event');
  assert.equal(result.diagnostic.code, 153);
  assert.equal(result.diagnostic.errorPhase, 'play-button');
  assert.equal(result.diagnostic.inputAction, 'play-button');
  assert.equal(result.diagnostic.inputApi, 'movie-player');
  assert.equal(h.clicks(), 1);
});

test('diagnostics distinguish the input state from track/media cleared by a site error', async () => {
  const h = harness({ error: 2, clearOnError: true });
  const result = await h.send('play');
  assert.equal(result.reason, 'player-error');
  assert.equal(result.diagnostic.code, 2);
  assert.equal(result.diagnostic.state, -1);
  assert.equal(result.diagnostic.hasTrack, false);
  assert.equal(result.diagnostic.mediaReady, 0);
  assert.equal(result.diagnostic.inputState, 2);
  assert.equal(result.diagnostic.inputHasTrack, true);
  assert.equal(result.diagnostic.inputMediaReady, 4);
  assert.equal(result.diagnostic.inputApiReady, true);
});

test('media error diagnostics remain distinct and do not send an input', async () => {
  const h = harness();
  h.player.audio.error = { code: 4, message: 'DO_NOT_RETAIN_MEDIA_MESSAGE' };
  const result = await h.send('play');
  assert.equal(result.reason, 'player-error');
  assert.equal(result.diagnostic.source, 'media');
  assert.equal(result.diagnostic.code, 4);
  assert.equal(h.clicks(), 0);
  assert.equal(JSON.stringify(result).includes('DO_NOT_RETAIN'), false);
});

test('script error diagnostics include a bounded exception name without its message or stack', async () => {
  const h = harness({ clickError: new TypeError('DO_NOT_RETAIN_EXCEPTION_MESSAGE') });
  const result = await h.send('play');
  assert.equal(result.reason, 'player-error');
  assert.equal(result.diagnostic.source, 'exception');
  assert.equal(result.diagnostic.exception, 'TypeError');
  assert.equal(result.diagnostic.errorPhase, 'play-button');
  assert.equal(JSON.stringify(result).includes('DO_NOT_RETAIN'), false);
});

for (const type of ['play', 'toggle', 'prev', 'next']) {
  test(`${type} waits for a selection when the API is ready but the player is empty`, async () => {
    const h = harness({ unloadedUntilPlay: true, initialState: -1, rejectUncued: true,
      ignoreUntilPlaying: true });
    const pending = await h.send(type, Date.now() + 1000, true);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(h.clicks(), 0, 'an initialized API alone must not authorize a Play request');
    assert.equal(h.plays(), 0);
    h.setState(5);
    assert.equal((await h.result(pending.pending)).ok, true);
    assert.equal(h.clicks(), type === 'play' || type === 'toggle' ? 1 : 2);
    assert.equal(h.ignored(), 0);
    assert.equal(h.state(), 1);
  });

  test(`${type} bootstraps media that cannot load until the first Play input`, async () => {
    const h = harness({ unloadedUntilPlay: true, initialState: 5, ignoreUntilPlaying: true });
    const pending = await h.send(type, Date.now() + 250, true);
    const result = await h.result(pending.pending);
    assert.equal(result.ok, true, `${type} must not wait for media that only Play can load`);
    assert.equal(h.state(), 1);
    assert.equal(h.clicks(), type === 'play' || type === 'toggle' ? 1 : 2);
    assert.equal(h.ignored(), 0);
  });
}

test('an empty unstarted player expires without causing a site error or claiming success', async () => {
  const h = harness({ unloadedUntilPlay: true, initialState: -1, rejectUncued: true });
  assert.equal((await h.send('play')).retry, true, 'legacy callers can retry before dispatch');
  const pending = await h.send('play', Date.now() + 100, true);
  const result = await h.result(pending.pending);
  assert.equal(result.reason, 'player-not-ready');
  assert.equal(result.diagnostic.phase, 'prepare');
  assert.equal(result.diagnostic.apiReady, true);
  assert.equal(result.diagnostic.hasTrack, false);
  assert.equal(result.diagnostic.state, -1);
  assert.equal(result.diagnostic.inputState, null, 'no input was dispatched');
  assert.equal(h.clicks(), 0);
  assert.equal(h.plays(), 0);
});

test('an unstarted player with a loaded track still accepts Play', async () => {
  const h = harness({ initialState: -1 });
  assert.equal((await h.send('play')).ok, true);
  assert.equal(h.clicks(), 1);
});

for (const [queue, getItems] of [['empty', () => []], ['error', () => { throw Error('unavailable'); }]]) {
  test(`loaded media can start once without authorizing navigation (queue: ${queue})`, async () => {
    for (const type of ['play', 'toggle']) {
      for (const inherited of [false, true]) {
        const h = harness({ initialState: -1 });
        h.player.audio.paused = true;
        h.player.setQueue({ getItems });
        if (inherited) markBarDisabled(h);
        for (const command of ['prev', 'next']) assert.equal((await h.send(command)).retry, true);
        assert.deepEqual([h.clicks(), h.plays()], [0, 0]);
        const receipt = await h.send(type, Date.now() + 350, true);
        const result = await h.result(receipt.pending);
        assert.equal(result.ok, true, JSON.stringify(result));
        assert.equal(h.state(), 1);
        assert.deepEqual([h.clicks(), h.plays()], inherited ? [0, 1] : [1, 0]);
      }
    }
  });
}

test('an ignored or blocked start of loaded media never arms startup recovery', async () => {
  for (const playBlocked of [false, true]) {
    const h = harness({ initialState: -1, playNoEffect: true, playBlocked });
    h.player.audio.paused = true;
    h.player.setQueue({ getItems: () => [] });
    markBarDisabled(h);
    const result = await h.send('toggle', Date.now() + 1250);
    assert.equal(result.reason, playBlocked ? 'autoplay-blocked' : 'playback-unconfirmed');
    assert.equal(result.diagnostic.inputState, -1);
    assert.equal(result.diagnostic.inputAction, 'play-api');
    assert.equal(result.diagnostic.startupAttempts, 0);
    assert.deepEqual([h.clicks(), h.plays()], [0, 1]);
  }
});

test('an empty queue cannot start ambiguous, unavailable or stale unstarted media', async () => {
  for (const block of [
    h => h.setTrack(''),
    h => h.setTrack('incomplete'),
    h => { h.api.getPlayerResponse = () => ({ videoDetails: { videoId: 'bbbbbbbbbbb' } }); },
    h => { h.api.getPlayerResponse = () => ({ playabilityStatus: { status: 'ERROR' } }); },
    h => { h.api.getAdState = () => 1; },
    h => { h.player.audio.readyState = 1; },
    h => { h.player.audio.ended = true; },
    h => { h.player.audio.paused = false; },
    h => h.ready(false),
    h => h.disablePlayButton(true),
  ]) {
    const h = harness({ initialState: -1 });
    h.player.setQueue({ getItems: () => [] });
    h.player.audio.paused = true;
    block(h);
    assert.equal((await h.send('toggle')).retry, true, String(block));
    assert.deepEqual([h.clicks(), h.plays()], [0, 0]);
  }
});

for (const type of ['play', 'toggle']) {
  test(`${type} starts a restored track without media through the Play API`, async () => {
    const h = harness({ initialState: -1, noEffect: true });
    h.player.audio.readyState = 0;
    h.player.audio.currentSrc = '';
    h.player.audio.paused = true;
    assert.equal((await h.send(type, Date.now() + 180)).ok, true);
    assert.equal(h.state(), 1);
    assert.equal(h.plays(), 1);
    assert.equal(h.clicks(), 0, 'use explicit Play instead of an ineffective synthetic toggle');
  });
}

test('a restored track ID without media does not establish playback after an ineffective Play API request', async () => {
  const h = harness({ initialState: -1, noEffect: true, playNoEffect: true });
  h.player.setUserActivation({ isActive: false, hasBeenActive: false });
  h.player.audio.readyState = 0;
  h.player.audio.currentSrc = '';
  h.player.audio.paused = true;
  const pending = await h.send('toggle', Date.now() + 180, true);
  const result = await h.result(pending.pending);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(result.diagnostic.source, 'observation');
  assert.equal(result.diagnostic.code, null);
  assert.equal(result.diagnostic.inputState, -1);
  assert.equal(result.diagnostic.inputHasTrack, true);
  assert.equal(result.diagnostic.inputMediaReady, 0);
  assert.equal(result.diagnostic.inputAction, 'play-api');
  assert.equal(result.diagnostic.inputApi, 'movie-player');
  assert.equal(result.diagnostic.inputUserActive, false);
  assert.equal(result.diagnostic.inputUserEverActive, false);
  assert.equal(result.diagnostic.state, -1);
  assert.equal(result.diagnostic.hasTrack, true);
  assert.equal(result.diagnostic.mediaReady, 0);
  assert.equal(h.clicks(), 0, 'do not fall back to an ambiguous toggle');
  assert.equal(h.plays(), 1, 'send explicit Play only once');
});

test('a restored-track API autoplay block is reported without falling back to a click', async () => {
  const h = harness({ initialState: -1, playBlocked: true });
  h.player.audio.readyState = 0;
  const result = await h.send('play', Date.now() + 180);
  assert.equal(result.reason, 'autoplay-blocked');
  assert.equal(h.plays(), 1);
  assert.equal(h.clicks(), 0);
});

for (const type of ['play', 'toggle', 'prev', 'next']) {
  test(`${type} recovers an ignored initial Play request without replaying a control`, async () => {
    const h = harness({ initialState: -1, ignoredPlayRequests: 1, cueOnNavigation: true,
      ignoreUntilPlaying: true });
    h.player.audio.readyState = 0;
    h.player.audio.currentSrc = '';
    h.player.audio.paused = true;
    const result = await h.send(type, Date.now() + 1800);
    assert.equal(result.ok, true);
    assert.equal(h.state(), 1);
    assert.equal(h.plays(), type === 'prev' || type === 'next' ? 3 : 2);
    assert.equal(h.clicks(), type === 'prev' || type === 'next' ? 1 : 0);
    assert.equal(h.ignored(), 0);
  });
}

test('startup recovery is bounded even if every Play request is ineffective', async () => {
  const h = harness({ initialState: -1, playNoEffect: true });
  h.player.audio.readyState = 0;
  // Preparation outlives the fifth request's nominal ten-second point, so
  // expiry alone cannot make this assertion pass without the attempt cap.
  const result = await h.send('prev', Date.now() + 14000);
  assert.equal(result.reason, 'player-not-ready');
  assert.equal(h.plays(), 4);
  assert.equal(result.diagnostic.startupAttempts, 4);
  assert.equal(h.clicks(), 0);
});

test('an autoplay block on a startup retry stops recovery without a toggle fallback', async () => {
  const h = harness({ initialState: -1, ignoredPlayRequests: 1, blockedPlayRequest: 2 });
  h.player.audio.readyState = 0;
  const result = await h.send('play', Date.now() + 1800);
  assert.equal(result.reason, 'autoplay-blocked');
  assert.equal(h.plays(), 2);
  assert.equal(h.clicks(), 0);
});

test('a later Pause waits for startup playback and cannot be undone by an old Play request', async () => {
  const h = harness({ initialState: -1, playNoEffect: true });
  h.player.audio.readyState = 0;
  const pending = await h.send('play', Date.now() + 1800, true);
  await until(() => h.plays() === 1);
  h.setState(1);
  assert.equal((await h.send('toggle')).ok, true);
  assert.equal((await h.result(pending.pending)).ok, true);
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(h.plays(), 1);
  assert.equal(h.state(), 2);
});

test('a second toggle returns a receipt and waits for the first playback result', async () => {
  for (const firstType of ['play', 'toggle']) {
    const h = harness({ initialState: -1, ignoredPlayRequests: 1 });
    h.player.audio.readyState = 0;
    const expires = Date.now() + 2500;
    const first = await h.send(firstType, expires, true);
    await until(() => h.plays() === 1);
    const second = await h.send('toggle', expires, true);
    assert.ok(second.pending);
    await new Promise(resolve => setTimeout(resolve, 110));
    assert.equal(h.plays(), 1);
    assert.equal(h.clicks(), 0);
    assert.equal((await h.result(first.pending)).ok, true);
    assert.equal((await h.result(second.pending)).ok, true);
    assert.equal(h.state(), 2);
    assert.equal(h.plays(), 2, 'the initial request keeps its Play recovery while the next toggle is held');
    assert.equal(h.clicks(), 1);
  }
});

test('a held toggle after a failed Play cannot start playback', async () => {
  const h = harness({ initialState: -1, playNoEffect: true });
  h.player.audio.readyState = 0;
  const first = await h.send('play', Date.now() + 240, true);
  await until(() => h.plays() === 1);
  const second = await h.send('toggle', Date.now() + 800, true);
  assert.equal((await h.result(first.pending)).reason, 'playback-unconfirmed');
  assert.equal((await h.result(second.pending)).reason, 'command-superseded');
  assert.equal(h.plays(), 1);
});

test('a temporary disabled button keeps queued toggles behind the original Play', async () => {
  const h = harness({ ready: false, initialState: -1 });
  h.player.audio.readyState = 0;
  h.disablePlayButton(true);
  const expires = Date.now() + 1000;
  const first = await h.send('play', expires, true);
  const second = await h.send('toggle', expires, true);
  h.ready(true);
  await new Promise(resolve => setTimeout(resolve, 180));
  assert.equal(h.plays(), 0);
  assert.equal(h.clicks(), 0);
  h.disablePlayButton(false);
  const results = await Promise.all([h.result(first.pending), h.result(second.pending)]);
  assert.deepEqual(results.map(result => result.ok), [true, true]);
  assert.equal(h.plays(), 1);
  assert.equal(h.clicks(), 1);
  assert.equal(h.state(), 2);
});

test('a pending toggle cannot reverse a site action during readiness or button retries', async () => {
  for (const initialState of [1, 2]) for (const ready of [true, false]) {
    const h = harness({ initialState, ready });
    let observed = false;
    h.api.getPlayerState = () => { observed = true; return h.state(); };
    h.disablePlayButton(true);
    const pending = await h.send('toggle', Date.now() + 1200, true);
    await until(() => observed);
    h.setState(initialState === 1 ? 2 : 1);
    h.disablePlayButton(false);
    h.ready(true);
    assert.equal((await h.result(pending.pending)).reason, 'command-superseded');
    assert.equal(h.clicks() + h.plays() + h.pauses(), 0);
    assert.equal((await h.send('toggle')).ok, true);
    assert.equal(h.state(), initialState);
  }
});

test('navigation can supersede a playback input waiting for a disabled button', async () => {
  const h = harness({ initialState: 1 });
  h.disablePlayButton(true);
  const pending = await h.send('toggle', Date.now() + 800, true);
  const navigation = await h.send('next', Date.now() + 500, true);
  assert.equal((await h.result(navigation.pending)).ok, true);
  assert.equal((await h.result(pending.pending)).reason, 'command-superseded');
  assert.equal(h.clicks(), 1);
});

test('queued toggles keep alternating when the site button ignores a Play immediately after Pause', async () => {
  for (const count of [3, 4, 5]) {
    const h = harness({ initialState: -1, ignoredPlayRequests: 1, pause: apply => apply(), ignoreToggle: state => state === 2 });
    h.player.audio.readyState = 0;
    const expires = Date.now() + 750;
    const first = await h.send('play', expires, true);
    await until(() => h.plays() === 1);
    const receipts = [first];
    for (let index = 1; index < count; index++) receipts.push(await h.send('toggle', expires, true));
    h.player.audio.readyState = 4;
    h.setState(1);
    const results = await Promise.all(receipts.map(({ pending }) => h.result(pending)));
    assert.deepEqual(results.map(result => result.ok), Array(count).fill(true));
    assert.equal(h.plays(), Math.ceil(count / 2));
    assert.equal(h.pauses(), Math.floor(count / 2));
    assert.equal(h.clicks(), 0);
    assert.equal(h.state(), count % 2 === 0 ? 2 : 1);
  }
});

test('an expired held toggle leaves the first playback result available to a new toggle', async () => {
  const h = harness({ initialState: -1, playNoEffect: true });
  h.player.audio.readyState = 0;
  const expires = Date.now() + 1500;
  const first = await h.send('play', expires, true);
  await until(() => h.plays() === 1);
  const expired = await h.send('toggle', Date.now() + 100, true);
  assert.equal((await h.result(expired.pending)).reason, 'command-timeout');
  const next = await h.send('toggle', expires, true);
  assert.equal(h.plays(), 1);
  assert.equal(h.clicks(), 0);
  h.setState(1);
  assert.equal((await h.result(first.pending)).ok, true);
  assert.equal((await h.result(next.pending)).ok, true);
  assert.equal(h.state(), 2);
  assert.equal(h.clicks(), 1);
});

test('a held toggle is cancelled if the selected track changes before Play is confirmed', async () => {
  const h = harness({ initialState: -1, playNoEffect: true });
  h.player.audio.readyState = 0;
  const expires = Date.now() + 800;
  const first = await h.send('play', expires, true);
  await until(() => h.plays() === 1);
  const second = await h.send('toggle', expires, true);
  h.setTrack('bbbbbbbbbbb');
  h.setState(1);
  assert.equal((await h.result(first.pending)).reason, 'player-changed');
  assert.equal((await h.result(second.pending)).reason, 'player-changed');
  assert.equal(h.state(), 1);
  assert.equal(h.plays(), 1);
  assert.equal(h.clicks(), 0);
});

test('Play can confirm a video ID first observed on the original media source', async () => {
  for (const replaceSource of [false, true]) {
    const h = harness({ initialState: 5, unloadedUntilPlay: true, noEffect: true });
    h.player.audio.currentSrc = 'blob:https://music.youtube.com/original';
    const pending = await h.send('play', Date.now() + 700, true);
    await until(() => h.clicks() === 1);
    h.identifyTrack();
    h.setState(1);
    h.player.audio.readyState = 4;
    if (replaceSource) h.player.audio.currentSrc = 'blob:https://music.youtube.com/replacement';
    const result = await h.result(pending.pending);
    assert.equal(result.ok, !replaceSource);
    if (replaceSource) assert.equal(result.reason, 'player-changed');
    assert.equal(h.clicks(), 1);
  }
});

for (const change of ['track', 'buffering', 'pause', 'media', 'queue-index', 'api']) {
  test(`observed ${change} permanently cancels startup recovery`, async () => {
    const h = harness({ initialState: -1, playNoEffect: true });
    let index = 0;
    if (change === 'queue-index') h.player.setQueue({ getItems: () => [0, 1], getCurrentItemIndex: () => index });
    h.player.audio.readyState = 0;
    const pending = await h.send('play', Date.now() + 1400, true);
    await until(() => h.plays() === 1);
    if (change === 'track') h.setTrack('bbbbbbbbbbb');
    else if (change === 'media') h.player.audio.readyState = 4;
    else if (change === 'queue-index') index = 1;
    else if (change === 'api') h.replaceApi();
    else h.setState(change === 'buffering' ? 3 : 2);
    await new Promise(resolve => setTimeout(resolve, 160));
    h.setTrack('aaaaaaaaaaa'); h.setState(-1);
    h.player.audio.readyState = 0; index = 0;
    assert.equal((await h.result(pending.pending)).reason, 'playback-unconfirmed');
    assert.equal(h.plays(), 1, 'do not rearm recovery after intervening playback/selection changes');
    assert.equal(h.clicks(), 0);
  });
}

test('a playing track without ready media still accepts Pause through its control', async () => {
  const h = harness({ initialState: 1 });
  h.player.audio.readyState = 0;
  assert.equal((await h.send('toggle')).ok, true);
  assert.equal(h.state(), 2);
  assert.equal(h.clicks(), 1);
  assert.equal(h.plays(), 0);
});

test('a cued state cannot bypass a known empty queue', async () => {
  const h = harness({ unloadedUntilPlay: true, initialState: 5 });
  h.player.setQueue({ getItems: () => [] });
  const pending = await h.send('play', Date.now() + 100, true);
  assert.equal((await h.result(pending.pending)).reason, 'player-not-ready');
  assert.equal(h.clicks(), 0);
});

test('an initialization timeout is distinguished from an unconfirmed dispatched input', async () => {
  const h = harness({ ready: false });
  const pending = await h.send('play', Date.now() + 60, true);
  const result = await h.result(pending.pending);
  assert.equal(result.reason, 'player-not-ready');
  assert.equal(h.clicks(), 0);
});

async function until(check) {
  const deadline = Date.now() + 1000;
  while (!check()) {
    assert.ok(Date.now() < deadline, 'fixture did not dispatch');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

test('an unconfirmed Previous cannot delay Pause or resume playback after it', async () => {
  const h = harness({ initialState: 1, ignoredTypes: ['prev'] });
  const previous = await h.send('prev', Date.now() + 1500, true);
  assert.ok(previous.pending);
  await until(() => h.clicks() === 1);
  const start = Date.now();
  assert.equal((await h.send('toggle')).ok, true);
  assert.ok(Date.now() - start < 300, 'Pause did not wait for the navigation timeout');
  assert.equal((await h.result(previous.pending)).reason, 'command-superseded');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(h.state(), 2);
  assert.equal(h.plays(), 0, 'old verification cannot restart the newly paused player');
});

test('Pause interrupts a buffered navigation before its click is dispatched', async () => {
  const h = harness({ initialState: 3 });
  const previous = await h.send('prev', Date.now() + 1500, true);
  const start = Date.now();
  assert.equal((await h.send('toggle')).ok, true);
  assert.ok(Date.now() - start < 300);
  assert.equal((await h.result(previous.pending)).reason, 'command-superseded');
  assert.equal(h.clicks(), 1, 'only Pause was dispatched');
  assert.equal(h.state(), 2);
  assert.equal(h.plays(), 0);
});

test('an unsettled Play API promise cannot hold navigation after playback has started', { timeout: 1000 }, async () => {
  const h = harness({ playPromise: new Promise(() => {}) });
  assert.equal((await h.send('prev', Date.now() + 600)).ok, true);
  assert.equal(h.clicks(), 1);
  assert.equal(h.state(), 1);
});

test('a restart without a seek event still recovers playback without inventing a navigation result', async () => {
  const h = harness({ initialState: 1, restart: true, cueOnNavigation: true, seekEvent: false });
  const pending = await h.send('prev', Date.now() + 180, true);
  await until(() => h.plays() === 1);
  assert.equal(h.state(), 1);
  assert.equal((await h.result(pending.pending)).reason, 'playback-unconfirmed');
  assert.equal(h.clicks(), 1);
});

test('restart evidence is retained while playback remains cued beyond two seconds', async () => {
  const h = harness({ initialState: 1, restart: true, cueOnNavigation: true, playNoEffect: true });
  h.time(2);
  const pending = await h.send('prev', Date.now() + 600, true);
  await until(() => h.plays() === 1);
  h.time(4); h.setState(1);
  assert.equal((await h.result(pending.pending)).ok, true);
});

test('rapid navigation dispatches every input once while old outcome monitors are superseded', async () => {
  const h = harness({ initialState: 1 });
  const pending = await Promise.all(Array.from({ length: 3 }, () => h.send('next', Date.now() + 600, true)));
  const results = await Promise.all(pending.map(item => h.result(item.pending)));
  assert.equal(h.clicks(), 3);
  assert.equal(results.at(-1).ok, true);
  assert.ok(results.slice(0, -1).every(result => result.ok || result.reason === 'command-superseded'));
});

test('restored metadata does not authorize a click before the player is ready', async () => {
  const h = harness({ ready: false });
  for (const type of ['play', 'toggle', 'next', 'prev']) {
    const result = await h.send(type);
    assert.equal(result.ok, false);
    assert.equal(result.retry, true);
  }
  assert.equal(h.clicks(), 0);
  h.ready(true);
  assert.equal((await h.send('play')).ok, true);
  assert.equal(h.clicks(), 1);
});

test('playback uses the site API state when a separate media node reports playing', async () => {
  const h = harness();
  assert.equal(h.player.audio.paused, false, 'stale media node disagrees with the paused site player');
  assert.equal((await h.send('play')).ok, true);
  assert.equal(h.clicks(), 1, 'paused site player must receive Play despite the stale media node');
  assert.equal((await h.send('play')).ok, true);
  assert.equal(h.clicks(), 1, 'Play is idempotent after actual playback starts');
  assert.equal((await h.send('toggle')).ok, true);
  assert.equal(h.clicks(), 2);
});

test('track controls require an observed track change, and expiry forbids input', async () => {
  const h = harness();
  assert.equal((await h.send('next')).ok, true);
  assert.equal((await h.send('prev')).ok, true);
  assert.equal(h.clicks(), 2);
  h.time(12);
  assert.equal((await h.send('prev')).ok, true, 'the site may restart the current track instead of changing it');
  assert.equal(h.clicks(), 3);
  assert.equal((await h.send('next', Date.now() - 1)).ok, false);
  assert.equal(h.clicks(), 3);
  const delayed = harness({ noEffect: true });
  const result = await delayed.send('next', Date.now() + 20);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(result.retry, undefined, 'an already dispatched input cannot safely be replayed');
  assert.equal(delayed.clicks(), 1);
});

test('track navigation starts a cued track and confirms playback before acknowledging', async () => {
  for (const type of ['next', 'prev']) {
    const h = harness({ cueOnNavigation: true });
    const result = await h.send(type, Date.now() + 500);
    assert.equal(result.ok, true, JSON.stringify({ type, ...result }));
    assert.equal(h.state(), 1);
    assert.equal(h.plays(), 2, 'initialize playback, then start the cued destination');
    assert.equal(h.clicks(), 1, 'navigation is dispatched once');
    assert.equal(h.mediaListeners.size, 0);
  }
});

for (const type of ['prev', 'next']) {
  test(`${type} retries an ignored destination Play without navigating again`, async () => {
    const h = harness({ initialState: 1, unstartedOnNavigation: true, ignoredPlayRequests: 1 });
    const result = await h.send(type, Date.now() + 4000);
    assert.equal(result.ok, true);
    assert.equal(h.state(), 1);
    assert.equal(h.plays(), 2);
    assert.equal(h.clicks(), 1);
  });
}

test('destination retry autoplay blocking fails without repeating Previous', async () => {
  const h = harness({ initialState: 1, unstartedOnNavigation: true,
    ignoredPlayRequests: 1, blockedPlayRequest: 2 });
  const result = await h.send('prev', Date.now() + 4000);
  assert.equal(result.reason, 'autoplay-blocked');
  assert.equal(result.diagnostic.startupAttempts, 2);
  assert.equal(h.plays(), 2);
  assert.equal(h.clicks(), 1);
});

test('destination recovery cannot undo a later Pause', async () => {
  const h = harness({ initialState: 1, unstartedOnNavigation: true, playNoEffect: true });
  const pending = await h.send('prev', Date.now() + 2200, true);
  await until(() => h.plays() === 1);
  h.setState(1);
  assert.equal((await h.send('toggle')).ok, true);
  assert.equal((await h.result(pending.pending)).reason, 'command-superseded');
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal(h.plays(), 1);
  assert.equal(h.clicks(), 2, 'Previous and Pause each clicked once');
  assert.equal(h.state(), 2);
});

test('destination recovery is not rearmed after an external track change', async () => {
  const h = harness({ initialState: 1, unstartedOnNavigation: true, playNoEffect: true });
  const pending = await h.send('prev', Date.now() + 1500, true);
  await until(() => h.plays() === 1);
  h.setTrack('bbbbbbbbbbb');
  const result = await h.result(pending.pending);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(h.plays(), 2, 'retain the existing one-shot target check without a fresh retry sequence');
  assert.equal(result.diagnostic.startupAttempts, 1);
  assert.equal(h.clicks(), 1);
});

test('ambiguous same-track Previous does not arm destination retries or invent navigation success', async () => {
  const h = harness({ initialState: 1, unstartedOnNavigation: true, restart: true,
    seekEvent: false, playNoEffect: true });
  const result = await h.send('prev', Date.now() + 1500);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(h.plays(), 1);
  assert.equal(h.clicks(), 1);
  assert.equal(result.diagnostic.startupAttempts, 0);
});

test('Previous at the first item can be unconfirmed at zero and confirm a later same-track restart', async () => {
  const h = harness({ initialState: 1, restart: true, seekEvent: false });
  h.player.setQueue({ getItems: () => ['current'], getCurrentItemIndex: () => 0 });
  const result = await h.send('prev', Date.now() + 180);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(result.diagnostic.state, 1);
  assert.equal(result.diagnostic.mediaReady, 4);
  assert.equal(result.diagnostic.inputAction, 'navigate-button');
  assert.equal(result.diagnostic.startupAttempts, 0);
  assert.equal(h.clicks(), 1, 'an ambiguous first-item input must not be replayed');
  assert.equal(h.plays(), 0, 'already-playing media does not need playback recovery');
  h.time(6);
  assert.equal((await h.send('prev', Date.now() + 500)).ok, true);
  assert.equal(h.clicks(), 2);
  assert.equal(h.plays(), 0);
  assert.equal(h.state(), 1);
});

test('previous confirms a same-track restart within the first five seconds, including zero', async () => {
  for (const time of [0, 2, 5]) {
    const h = harness({ restart: true });
    h.time(time);
    assert.equal((await h.send('prev', Date.now() + 500)).ok, true);
    assert.equal(h.state(), 1);
    assert.equal(h.clicks(), 1);
  }
});

test('a changed track without playback is not acknowledged or navigated a second time', async () => {
  const h = harness({ playNoEffect: true, initialState: 1, cueOnNavigation: true });
  const result = await h.send('next', Date.now() + 180);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(result.retry, undefined);
  assert.equal(h.plays(), 1);
  assert.equal(h.clicks(), 1);
});

test('autoplay blocking after navigation is reported without replaying navigation', async () => {
  const h = harness({ playBlocked: true, initialState: 1, cueOnNavigation: true });
  const result = await h.send('next', Date.now() + 500);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'autoplay-blocked');
  assert.equal(result.retry, undefined);
  assert.equal(h.clicks(), 1);
  assert.equal(h.plays(), 1);
  assert.equal(h.listeners.size, 0);
  assert.equal(h.mediaListeners.size, 0);
});

test('the first previous input waits for initial playback before navigating once', async () => {
  const h = harness({ ignoreUntilPlaying: true });
  assert.equal((await h.send('prev', Date.now() + 500)).ok, true);
  assert.equal(h.ignored(), 0);
  assert.equal(h.clicks(), 1);
  assert.equal(h.plays(), 1);
});

test('buffering playback settles before navigation without an extra Play request', async () => {
  const h = harness({ initialState: 3, ignoreUntilPlaying: true });
  const timer = setTimeout(() => h.setState(1), 20);
  try {
    assert.equal((await h.send('next', Date.now() + 500)).ok, true);
    assert.equal(h.plays(), 0);
    assert.equal(h.clicks(), 1);
  } finally { clearTimeout(timer); }
});

for (const command of ['prev', 'next']) {
  for (const stage of ['before', 'after']) {
    for (const state of [2, -1]) test(`site Pause (${state}) during buffering ${stage} ${command} cancels navigation recovery`, async () => {
      const h = harness({ initialState: stage === 'before' ? 3 : 1 });
      const button = h.buttons[command === 'prev' ? '.previous-button' : '.next-button'];
      const click = button.click;
      if (stage === 'after') button.click = () => { click(); h.setState(3); };
      const read = h.api.getPlayerState;
      let bufferingSeen = false;
      h.api.getPlayerState = () => {
        if (read() === 3) bufferingSeen = true;
        return read();
      };
      const receipt = await h.send(command, Date.now() + 900, true);
      await until(() => bufferingSeen);
      h.player.audio.paused = true;
      h.setState(state);
      const result = await h.result(receipt.pending);
      assert.equal(h.plays(), 0);
      assert.equal(h.clicks(), stage === 'before' ? 0 : 1);
      assert.equal(h.state(), state);
      assert.equal(result.reason, 'command-superseded');
    });
  }
}

for (const command of ['prev', 'next']) {
  for (const state of [2, -1]) {
    test(`${command} can start a new destination (${state}) after buffering on the old selection`, async () => {
      const h = harness({ initialState: 1 });
      const button = h.buttons[command === 'prev' ? '.previous-button' : '.next-button'];
      button.click = () => h.setState(3);
      let bufferingSeen = false;
      const read = h.api.getPlayerState;
      h.api.getPlayerState = () => {
        if (read() === 3) bufferingSeen = true;
        return read();
      };
      const receipt = await h.send(command, Date.now() + 900, true);
      await until(() => bufferingSeen);
      h.setTrack('bbbbbbbbbbb');
      h.player.audio.currentSrc = 'fixture://new';
      h.player.audio.paused = true;
      h.setState(state);
      assert.equal((await h.result(receipt.pending)).ok, true);
      assert.equal(h.plays(), 1);
    });
  }
}

test('an ignored buffering toggle recovers Pause once after the same player starts', async () => {
  let pauses = 0;
  const h = harness({ initialState: 3, pause(confirm) { if (++pauses === 2) confirm(); } });
  const pending = await h.send('toggle', Date.now() + 700, true);
  await until(() => pauses === 1);
  assert.equal(h.state(), 3);
  h.setState(1);
  assert.equal((await h.result(pending.pending)).ok, true);
  assert.equal(h.state(), 2);
  assert.equal(pauses, 2);
  assert.equal(h.clicks(), 0);
});

for (const intermediate of [-1, 0, 5]) {
  test(`Pause waits through transient state ${intermediate} and corrects resumed buffering once`, async () => {
    const h = harness({ initialState: 3, pause(confirm) {
      if (h.pauses() === 2) return confirm();
      h.setState(intermediate);
      h.player.audio.paused = true;
    } });
    const receipt = await h.send('toggle', Date.now() + 800, true);
    await until(() => h.pauses() === 1);
    h.setState(1);
    h.player.audio.paused = false;
    assert.equal((await h.result(receipt.pending)).ok, true);
    assert.equal(h.state(), 2);
    assert.equal(h.pauses(), 2);
  });
}

test('Pause cannot succeed on an ended API state even when the media is paused', async () => {
  const h = harness({ initialState: 1, pause() {
    h.setState(0);
    h.player.audio.paused = true;
  } });
  const result = await h.send('toggle', Date.now() + 250);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(h.pauses(), 1);
});

test('an UNSTARTED response to Pause needs a stable pause transition on the original loaded media', async () => {
  for (const mode of ['stable', 'resumed', 'replaced', 'stale']) {
    const h = harness({ initialState: 1, pause() {
      h.setState(-1);
      h.player.audio.paused = true;
      if (mode === 'resumed') setTimeout(() => { h.player.audio.paused = false; h.setState(1); }, 100);
      if (mode === 'replaced') h.player.audio.currentSrc = 'fixture://replacement';
    } });
    markBarDisabled(h);
    if (mode === 'stale') h.player.audio.paused = true;
    const result = await h.send('toggle', Date.now() + 600, true);
    assert.equal((await h.result(result.pending)).ok, mode === 'stable', mode);
    assert.equal(h.pauses(), mode === 'stale' ? 0 : 1);
  }
});

test('a buffering Pause that takes effect immediately sends a single explicit request', async () => {
  let pauses = 0;
  const h = harness({ initialState: 3, pause(confirm) { pauses++; confirm(); } });
  assert.equal((await h.send('toggle')).ok, true);
  assert.equal(h.state(), 2);
  assert.equal(pauses, 1);
  assert.equal(h.clicks(), 0);
});

test('buffering Pause recovery skips a different track, a replacement API and a later input', async () => {
  for (const change of ['track', 'api', 'input']) {
    let pauses = 0;
    const h = harness({ initialState: 3, pause() { pauses++; } });
    const pending = await h.send('toggle', Date.now() + 400, true);
    await until(() => pauses === 1);
    if (change === 'track') h.setTrack('bbbbbbbbbbb');
    if (change === 'api') h.replaceApi();
    if (change === 'input') await h.send('play', Date.now() + 500, true);
    h.setState(1);
    assert.equal((await h.result(pending.pending)).ok, false, change);
    assert.equal(pauses, 1, change);
    assert.equal(h.clicks(), 0, change);
  }
});

test('buffering Pause recovery does not repeat and preserves an API/media disagreement', async () => {
  let pauses = 0;
  const h = harness({ initialState: 3, pause() {
    if (++pauses === 2) h.player.audio.paused = true;
  } });
  const pending = await h.send('toggle', Date.now() + 500, true);
  await until(() => pauses === 1);
  h.setState(1);
  const result = await h.result(pending.pending);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(result.diagnostic.inputAction, 'pause-api');
  assert.equal(result.diagnostic.inputMediaPaused, false);
  assert.equal(result.diagnostic.mediaPaused, true);
  assert.equal(result.diagnostic.state, 1);
  assert.equal(pauses, 2);
  assert.equal(h.clicks(), 0);
});

test('explicit Play in a buffering player waits for real playback without toggling', async () => {
  const h = harness({ initialState: 3 });
  const timer = setTimeout(() => h.setState(1), 30);
  try {
    assert.equal((await h.send('play', Date.now() + 500)).ok, true);
    assert.equal(h.state(), 1);
    assert.equal(h.clicks(), 0);
    assert.equal(h.plays(), 0);
  } finally { clearTimeout(timer); }
});

test('a missing playback result retains a distinct diagnostic without replaying', async () => {
  const h = harness();
  const result = await h.result(22);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(result.diagnostic?.phase, 'result');
  assert.equal(result.diagnostic?.source, 'missing-result');
  assert.equal(h.clicks(), 0);
});

for (const [config, reason] of [[{ blocked: true }, 'autoplay-blocked'], [{ error: true }, 'player-error']]) {
  test(`player reports ${reason} instead of acknowledging a successful click`, async () => {
    const h = harness(config);
    const result = await h.send('play');
    assert.equal(result.ok, false);
    assert.equal(result.reason, reason);
    assert.equal(result.retry, undefined);
    assert.equal(h.clicks(), 1);
    assert.equal(h.listeners.size, 0);
  });
}

test('only the Music main frame may dispatch or query player actions', async () => {
  const h = harness();
  const rating = { command: 'like', trackId: 'aaaaaaaaaaa', rating: 'INDIFFERENT' };
  const requests = [
    { type: 'player-playback', command: 'toggle' },
    { type: 'player-playback-result', pending: 1 },
    { type: 'player-volume', command: 'mute' },
    { type: 'player-rating', ...rating },
    { type: 'player-rating-result', ...rating },
  ];
  for (const sender of [{}, { tab: { id: 1 }, frameId: 1, url: 'https://music.youtube.com/' },
    { tab: { id: 1 }, frameId: 0, url: 'https://example.com/' }]) {
    for (const request of requests) {
      const response = await h.player.send(request, sender);
      assert.equal(response.ok, false, request.type);
      assert.equal(response.error, 'Forbidden message', request.type);
    }
  }
  assert.equal(h.player.scriptCalls.length, 0);
});

test('direct site Pause after an unconfirmed Previous at zero stays paused', async () => {
  const h = harness({ restart: true, seekEvent: false });
  const receipt = await h.send('prev', Date.now() + 650, true);
  await until(() => h.clicks() === 1);
  h.time(2);
  h.setState(2);
  const result = await h.result(receipt.pending);
  assert.equal(h.state(), 2);
  assert.equal(h.plays(), 1, 'only the initial Play before Previous');
  assert.equal(result.reason, 'command-superseded');
  assert.equal(h.listeners.size, 0);
});

for (const type of ['prev', 'next']) {
  test(type + ' waits for its own button without starting music or releasing a retry', async () => {
    const h = harness();
    h.disableNavigation(true);
    const receipt = await h.send(type, Date.now() + 200, true);
    const result = await h.result(receipt.pending);
    assert.equal(h.plays(), 0);
    assert.equal(result.reason, 'player-not-ready');
    assert.equal(result.retry, undefined);
    assert.equal(result.diagnostic.queueReady, true);
    assert.equal(result.diagnostic.button, 'disabled');
    assert.ok(result.diagnostic.readinessRetries > 0);
    assert.equal(result.diagnostic.inputAction, null);
  });
}

test('late navigation readiness retains one input and yields to a newer Deck pause', async () => {
  for (const pause of [false, true]) {
    const h = harness({ initialState: 1 });
    h.disableNavigation(true);
    const receipt = await h.send('next', Date.now() + 850, true);
    await new Promise(resolve => setTimeout(resolve, 110));
    if (pause) assert.ok((await h.send('toggle')).ok);
    h.disableNavigation(false);
    const result = await h.result(receipt.pending);
    if (pause) assert.equal(result.reason, 'command-superseded');
    else assert.ok(result.ok);
    assert.equal(h.clicks(), 1);
    assert.equal(h.plays(), 0);
  }
});

test('a disabled navigation button cannot outlive a site Pause during readiness', async () => {
  const h = harness({ initialState: 1 });
  h.disableNavigation(true);
  const receipt = await h.send('prev', Date.now() + 600, true);
  await new Promise(resolve => setTimeout(resolve, 100));
  h.setState(2);
  h.disableNavigation(false);
  assert.equal((await h.result(receipt.pending)).reason, 'command-superseded');
  assert.equal(h.plays(), 0);
  assert.equal(h.clicks(), 0);
});

test('pending navigation cannot resume a replacement API or a newly paused selection', async () => {
  for (const change of ['api', 'paused-track']) {
    const h = harness({ initialState: 1, ignoredTypes: ['next'] });
    const receipt = await h.send('next', Date.now() + 800, true);
    await until(() => h.clicks() === 1);
    if (change === 'api') h.replaceApi();
    else h.setTrack('bbbbbbbbbbb');
    h.setState(2);
    const result = await h.result(receipt.pending);
    assert.equal(h.plays(), 0, change);
    assert.equal(result.reason, change === 'api' ? 'player-changed' : 'command-superseded');
  }
});

test('a delayed cued destination still starts after observing the old song play', async () => {
  const h = harness({ initialState: 1, ignoredTypes: ['next'] });
  const receipt = await h.send('next', Date.now() + 800, true);
  await until(() => h.clicks() === 1);
  h.setTrack('bbbbbbbbbbb');
  h.setState(5);
  assert.ok((await h.result(receipt.pending)).ok);
  assert.equal(h.plays(), 1);
});

test('current track playback survives missing optional observations without enabling navigation on a known bad queue', async () => {
  const broken = () => { throw new Error('unavailable'); };
  for (const getItems of [() => [], broken]) {
    const h = harness({ initialState: 1 });
    h.player.setQueue({ getItems, getCurrentItemIndex: broken });
    h.api.isMuted = h.api.getCurrentTime = broken;
    assert.ok((await h.send('toggle')).ok);
    assert.equal(h.state(), 2);
    assert.equal((await h.send('next')).retry, true);
    assert.equal(h.plays(), 0);
    assert.ok((await h.send('toggle')).ok);
    assert.equal(h.state(), 1);
  }
});

test('a hidden duplicate cannot mask a usable button or receive input', async () => {
  const h = harness();
  const real = h.buttons['.play-pause-button'];
  const decoy = { hidden: true, click: assert.fail };
  h.player.setDocument({ querySelector: selector => selector === '#movie_player' ? h.api : null,
    querySelectorAll: selector => selector === 'video, audio' ? [h.player.audio] : [decoy, real] });
  assert.ok((await h.send('toggle')).ok);
  real.hidden = true;
  const receipt = await h.send('toggle', Date.now() + 160, true);
  const result = await h.result(receipt.pending);
  assert.equal(result.diagnostic.button, 'hidden');
  assert.equal(result.diagnostic.buttonCount, 2);
  assert.equal(h.clicks(), 1);
});

test('only the issued receipt and originating document can collect a completed input', async () => {
  const h = harness();
  const originTime = performance.timeOrigin;
  const { pending } = await h.player.send({ type: 'player-playback', command: 'toggle',
    originTime, dispatchOnly: true, trace: true, expiresAt: Date.now() + 1200,
    selection: { trackId: 'bbbbbbbbbbb' } });
  assert.ok(Number.isSafeInteger(pending));
  const collect = { type: 'player-playback-result', pending, originTime,
    command: 'next', receipt: pending + 1, dispatchBy: Date.now() - 1 };
  assert.equal((await h.player.send({ ...collect, originTime: originTime + 1 })).reason, 'player-changed');
  const result = await h.player.send(collect);
  assert.equal(result.ok, true);
  assert.equal(result.trace.inputAction, 'play-button');
  assert.equal((await h.player.send(collect)).diagnostic.source, 'missing-result');
  assert.equal(h.clicks(), 1);
});

test('dispatch expiry prevents a delayed button click without shortening confirmation', async () => {
  const h = harness();
  h.disablePlayButton(true);
  const send = async () => {
    const receipt = await h.player.send({ type: 'player-playback', command: 'toggle',
      expiresAt: Date.now() + 1200, dispatchBy: Date.now() + 100, dispatchOnly: true });
    return h.result(receipt.pending);
  };
  const pending = send();
  setTimeout(() => h.disablePlayButton(false), 220);
  assert.equal((await pending).reason, 'player-not-ready');
  assert.equal(h.clicks(), 0);
  const slow = harness({ noEffect: true });
  const receipt = await slow.player.send({ type: 'player-playback', command: 'toggle',
    expiresAt: Date.now() + 1200, dispatchBy: Date.now() + 100, dispatchOnly: true });
  setTimeout(() => slow.setState(1), 220);
  assert.equal((await slow.result(receipt.pending)).ok, true);
  assert.equal(slow.clicks(), 1);
});

function markBarDisabled(h) {
  const bar = { localName: 'ytmusic-player-bar' };
  for (const button of Object.values(h.buttons)) {
    button.closest = selector => selector.includes('aria-disabled') ? bar : null;
  }
}

test('a bar-only aria flag allows explicit playback of a confirmed track without clicking a disabled control', async () => {
  const h = harness({ initialState: -1, pause: apply => apply() });
  h.player.audio.paused = true;
  markBarDisabled(h);
  assert.equal((await h.send('toggle')).ok, true);
  h.player.audio.paused = false;
  assert.equal((await h.send('toggle')).ok, true);
  assert.deepEqual([h.plays(), h.pauses(), h.clicks()], [1, 1, 0]);
  assert.equal((await h.send('next')).retry, true);
  assert.equal(h.plays(), 1);
});

test('a loaded player with a hidden toggle fails without retry or API input', async () => {
  const h = harness({ initialState: 2 });
  markBarDisabled(h);
  h.player.audio.paused = true;
  h.buttons['.play-pause-button'].hidden = true;
  const result = await h.send('toggle');
  assert.equal(result.reason, 'player-not-ready');
  assert.equal(result.diagnostic.button, 'hidden');
  assert.equal(result.retry, undefined);
  assert.deepEqual([h.plays(), h.clicks()], [0, 0]);
});

test('an inherited flag cannot authorize restricted, ambiguous or explicitly disabled playback', async () => {
  for (const block of [
    h => h.disablePlayButton(true),
    h => { h.api.getPlayerResponse = () => ({ playabilityStatus: { status: 'ERROR' } }); },
    h => { h.api.getAdState = () => 1; },
    h => { h.player.audio.paused = false; },
    h => { h.player.audio.readyState = 0; },
    h => { h.setTrack(''); },
    h => { h.buttons['.play-pause-button'].closest = s => s.includes('disabled') ? { localName: 'fieldset' } : null; },
  ]) {
    const h = harness({ initialState: 2 });
    markBarDisabled(h);
    h.player.audio.paused = true;
    block(h);
    assert.equal((await h.send('toggle')).retry, true);
    assert.deepEqual([h.plays(), h.clicks()], [0, 0]);
  }
});

test('readiness diagnostics distinguish an ancestor from the button itself', async () => {
  for (const lock of ['ancestor', 'button']) {
    const h = harness();
    markBarDisabled(h);
    if (lock === 'button') h.disableNavigation(true);
    const receipt = await h.send('prev', Date.now() + 130, true);
    assert.equal((await h.result(receipt.pending)).diagnostic.disabledBy, lock);
  }
});

test('a confirmed playing track can pause while its toggle button still ignores Pause', async () => {
  const h = harness({ pause: apply => apply(), ignoreToggle: state => state === 1 });
  assert.equal((await h.send('toggle', Date.now() + 500)).ok, true);
  h.player.audio.paused = false;
  assert.equal(h.state(), 1);
  const result = await h.send('toggle', Date.now() + 500);
  assert.equal(result.ok, true, result.reason);
  assert.equal(h.state(), 2);
  assert.equal(h.pauses(), 1);
  assert.equal(h.clicks(), 1, 'only the original play click');
});

test('an unconfirmed pause click is identified separately from play and never toggled twice', async () => {
  const h = harness({ initialState: 1, noEffect: true });
  const result = await h.send('toggle', Date.now() + 350);
  assert.equal(result.reason, 'playback-unconfirmed');
  assert.equal(result.diagnostic.inputAction, 'pause-button');
  assert.equal(h.clicks(), 1);
});
