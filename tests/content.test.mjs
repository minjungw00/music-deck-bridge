import test from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from './helpers/content.mjs';
import { playerHarness } from './helpers/player.mjs';


async function scenario(useMediaSession=false, { commands, manualVolume, compact = false, syncAfter,
  rating = 'INDIFFERENT', ariaOnly = false, ratingsAvailable = true, ratingsDisabled = false,
  browserInputs = [], initiallyPaused = false, displayMode = 'standalone', titleOnClose, clock = Date } = {}) {
  let playClicks = 0, nextClicks = 0, syncCount = 0, lastState;
  let title = 'Sample song';
  const player = playerHarness({ compact, delay: 2, date: clock });
  const { audio } = player;
  audio.paused = initiallyPaused;
  const playBtn = {click(){playClicks++;audio.paused=!audio.paused;},disabled:false,getAttribute(){return null;}};
  const nextBtn = {click(){nextClicks++;audio.currentSrc='fixture://next-'+nextClicks;},disabled:false,getAttribute(){return null;}};
  const img = { matches(){return true;}, currentSrc:'https://lh5.googleusercontent.com/cover=w120-h120-rj',src:'' };
  const thumb = { matches(){return false;},querySelectorAll(){return useMediaSession?[]:[img];},style:{} };
  const eventHandlers = {};
  const ratingClicks = [];
  const published = Promise.withResolvers();
  const ratingButtons = Object.fromEntries(['like', 'dislike'].map(kind => [kind, {
    disabled: ratingsDisabled,
    getAttribute(name) { return name === 'aria-pressed' ? String(rating === kind.toUpperCase()) : null; },
    click() { ratingClicks.push(kind); rating = rating === kind.toUpperCase() ? 'INDIFFERENT' : kind.toUpperCase(); },
  }]));
  const renderer = {
    getAttribute(name) { return !ariaOnly && name === 'like-status' ? rating : null; },
    querySelectorAll(selector) { return [selector.includes('#button-shape-dislike') ? ratingButtons.dislike : ratingButtons.like]; },
  };
  let gotCommands=false;
  let interval;
  const sandbox={
    crypto: { randomUUID: () => 'current' },
    window: { matchMedia(query) { return { matches: query === `(display-mode: ${displayMode})` }; } },
    location:{href:'https://music.youtube.com/'},
    navigator:{mediaSession:{metadata:{title:'Media title', artist:'Media artist',
      artwork:[{src:'https://lh3.googleusercontent.com/metadata=w500',sizes:'500x500'}]}}},
    document:{
      addEventListener(event,handler){eventHandlers[event]=handler;},
      querySelectorAll(selector){
        if(selector.startsWith('ytmusic-player-bar, ')) return [bar];
        if(selector==='video, audio') return [audio];
        if(selector==='ytmusic-player-bar ytmusic-like-button-renderer') return ratingsAvailable ? [renderer] : [];
        if(selector==='ytmusic-player-bar .play-pause-button') return [playBtn];
        if(selector==='ytmusic-player-bar .next-button') return [nextBtn];
        if(selector==='ytmusic-player-bar #volume-slider, ytmusic-player-bar #expand-volume-slider') return player.contentSliders;
        return [];
      },
      querySelector(selector){
        return {
          'ytmusic-player-bar .title.ytmusic-player-bar':{textContent:title},
          'ytmusic-player-bar .byline':{textContent:'Artist • Album • 2026'},
          'ytmusic-player-bar #thumbnail':thumb,
          'ytmusic-player-bar .play-pause-button':playBtn,
          'ytmusic-player-bar .next-button':nextBtn,
          'ytmusic-player-bar ytmusic-like-button-renderer':ratingsAvailable ? renderer : null,
        }[selector] || null;
      },
    },
    chrome:{runtime:{id:'this-extension',onMessage:{addListener(fn){eventHandlers.runtimeMessage=fn;}},async sendMessage(data){
      if (data.type === 'player-rating') player.setRatingTarget('aaaaaaaaaaa', sandbox.location, 'Sample song');
      if(['player-volume', 'player-playback', 'player-playback-result', 'player-rating', 'player-rating-result'].includes(data.type)) return player.send(data);
      if(data.type==='listen') return {paired:false,commands:[]};
      if(data.type==='sync') {
        lastState=data.state; syncCount++;
        if (syncAfter?.({ volumeWrites: player.state.changes.length, ratings: ratingClicks.length })) {
          published.resolve();
        }
        if(!gotCommands){
          gotCommands=true;
          return {paired:true,commands:commands || [{type:'volume_delta',amount:8},{type:'next'},{type:'toggle'}]};
        }
        return {paired:true,commands:[]};
      }
      return {paired:false,commands:[]};
    }}},
    setInterval(callback){interval=callback;return 1;},clearInterval(){},
    setTimeout,clearTimeout,addEventListener(event,handler){eventHandlers[event]=handler;},
    console,URL,Date: clock,Promise,
  };
  const bar = {
    querySelector: selector => sandbox.document.querySelector('ytmusic-player-bar ' + selector),
    querySelectorAll: selector => sandbox.document.querySelectorAll(
      selector.split(', ').map(item => 'ytmusic-player-bar ' + item).join(', ')),
  };
  player.setDocument(sandbox.document);
  loadContent(sandbox);
  await new Promise(resolve => setTimeout(resolve,170));
  if (manualVolume !== undefined) {
    player.setSiteVolume(manualVolume);
    eventHandlers.change({target:player.contentSliders[0]});
    await new Promise(resolve => setTimeout(resolve,170));
  }
  const browserResponses = [];
  for (const input of browserInputs) {
    input.before?.({ audio, playBtn, nextBtn, renderer, ratingButtons, location: sandbox.location, player });
    browserResponses.push(await new Promise(resolve => {
      const keep = eventHandlers.runtimeMessage(input.message, input.sender || { id: 'this-extension' }, resolve);
      if (keep !== true) resolve({ ignored: true });
    }));
  }
  // A command receipt can precede the coalesced sync. Observe the first
  // publication after the final input without forcing a refresh or retry.
  try {
    if (syncAfter) {
      const timeout = setTimeout(() => published.reject(new Error('Missing sync after final input')), 1500);
      try { await published.promise; } finally { clearTimeout(timeout); }
    }
    if (titleOnClose) title = titleOnClose;
  } finally {
    eventHandlers.pagehide?.();
  }
  return {syncCount,lastState,playClicks,nextClicks,audio,interval,player,ratingClicks,eventHandlers,browserResponses};
}

test('Current track: artwork from YTM player-bar image, volume commands',async()=>{
  const r=await scenario(false);
  assert.equal(r.syncCount>=1,true);
  assert.equal(r.lastState.title,'Sample song');
  assert.equal(r.lastState.artist,'Artist');
  assert.equal(r.lastState.cover,'https://lh5.googleusercontent.com/cover=w512-h512-rj');
  assert.equal(r.lastState.coverFallback,'https://lh5.googleusercontent.com/cover=w120-h120-rj');
  assert.equal(r.lastState.volume,58); // second state sync reflects applied command
  assert.equal(r.lastState.positionSeconds, 0);
  assert.equal(r.lastState.durationSeconds, 120);
  assert.equal(r.lastState.standalone,true);
  assert.equal(r.audio.volume,0.58 ** 2);
  assert.ok(r.player.sliders.every(slider=>slider.value===58));
  assert.equal(r.player.state.savedVolume,58);
  assert.equal(r.playClicks,1);
  assert.equal(r.nextClicks,1);
  assert.equal(typeof r.interval,'function');
});
test('Falls back to Media Session artwork when thumbnail DOM contains no image',async()=>{
  const r=await scenario(true);
  assert.equal(r.lastState.cover,'https://lh3.googleusercontent.com/metadata=w500');
});

test('closing before a scheduled update sends the newly visible paused song', async () => {
  const { lastState } = await scenario(false, { commands: [], initiallyPaused: true, titleOnClose: 'Restored song' });
  assert.equal(lastState.title, 'Restored song');
  assert.equal(lastState.trackConfirmed, true);
  assert.equal(lastState.playing, false);
});

test('the minimal-ui app window is reported as an app while browser and fullscreen tabs are not', async () => {
  for (const [displayMode, standalone] of [
    ['minimal-ui', true], ['browser', false], ['fullscreen', false], ['standalone', true], ['window-controls-overlay', true],
  ]) {
    const { lastState } = await scenario(false, { commands: [], displayMode });
    assert.equal(lastState.standalone, standalone, displayMode);
  }
});

test('rapid dial commands stay ordered and report the site percentage rather than raw audio gain',async()=>{
  const r=await scenario(false,{compact:true,commands:[1,2,3,4,5].map(amount=>({type:'volume_delta',amount})),
    syncAfter: ({ volumeWrites }) => volumeWrites === 5 });
  assert.deepEqual(r.player.state.changes,[51,53,56,60,65]);
  assert.equal(r.lastState.volume,65);
  assert.equal(r.audio.volume,0.65 ** 2);
});

test('a manual site volume change is reported back to Stream Deck',async()=>{
  const r=await scenario(false,{commands:[],manualVolume:73});
  assert.equal(r.lastState.volume,73);
  assert.equal(r.audio.volume,0.73 ** 2);
});

test('rating commands toggle the current song, cancel on repeat and switch between like and dislike', async () => {
  const result = await scenario(false, { commands: [], syncAfter: ({ ratings }) => ratings === 6, browserInputs:
    ['like', 'like', 'dislike', 'like', 'dislike', 'dislike'].map((type, index) => ({
      message: { type: 'bridge-command', id: 'rate-' + index,
        command: { type, trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } },
    })) });
  assert.ok(result.browserResponses.every(response => response.ok));
  assert.deepEqual(result.ratingClicks, ['like', 'like', 'dislike', 'like', 'dislike', 'dislike']);
  assert.equal(result.lastState.rating, 'INDIFFERENT');
  for (const rating of ['LIKE', 'DISLIKE']) {
    const result = await scenario(false, { rating, commands: [] });
    assert.equal(result.lastState.rating, rating, 'site changes must be reflected in synchronized state');
  }
});

test('missing or disabled rating controls are left alone', async () => {
  for (const options of [{ ratingsAvailable: false }, { ratingsDisabled: true }]) {
    const result = await scenario(false, { ...options, commands: ['like', 'dislike'].map(type =>
      ({ type, trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' })) });
    assert.deepEqual(result.ratingClicks, []);
    assert.equal(result.lastState.rating, null);
    assert.equal(result.lastState.controlIssues.like, options.ratingsAvailable === false ? 'missing' : 'disabled');
  }
});

test('a rating queued for another track is discarded instead of rating the next song', async () => {
  const result = await scenario(false, { commands: [
    { type: 'like', trackKey: JSON.stringify(['Previous song', 'Artist']) },
    { type: 'dislike' },
  ] });
  assert.deepEqual(result.ratingClicks, []);
  assert.equal(result.lastState.rating, 'INDIFFERENT');
});

test('browser inputs retry only before execution and deduplicate successful request IDs', async () => {
  const input = { type: 'bridge-command', id: 'next-once', command: { type: 'next' } };
  const result = await scenario(false, { commands: [], browserInputs: [
    { message: input, before: ({nextBtn}) => { nextBtn.disabled = true; } },
    { message: input, before: ({nextBtn}) => { nextBtn.disabled = false; } },
    { message: input },
  ] });
  assert.equal(result.nextClicks, 1);
  assert.equal(result.browserResponses[0].retry, true);
  assert.ok(result.browserResponses.slice(1).every(response => response.ok));
});

test('the content script checks the live track before applying track-bound browser inputs', async () => {
  const previous = 'aaaaaaaaaaa', current = 'bbbbbbbbbbb';
  const result = await scenario(false, { commands: [], browserInputs: [
    { before: ({ location }) => { location.href = `https://music.youtube.com/watch?v=${current}`; },
      message: { type: 'bridge-command', id: 'late-toggle', command: { type: 'toggle', playerKey: previous } } },
    { message: { type: 'bridge-command', id: 'late-next', command: { type: 'next', playerKey: previous } } },
    { message: { type: 'bridge-command', id: 'valid-next', command: { type: 'next', playerKey: current } } },
  ] });
  assert.equal(result.browserResponses[0].reason, 'player-changed');
  assert.equal(result.browserResponses[1].reason, 'player-changed');
  assert.equal(result.browserResponses[2].ok, true);
  assert.equal(result.playClicks, 0);
  assert.equal(result.nextClicks, 1);
});

test('launch continuation starts paused playback and leaves restored playing media playing', async () => {
  for (const paused of [true, false]) {
    const result = await scenario(false, { commands: [], initiallyPaused: paused, browserInputs: [
      { message: { type: 'bridge-command', id: 'start', command: { type: 'play' } } },
    ] });
    assert.equal(result.browserResponses[0].ok, true);
    assert.equal(result.audio.paused, false);
    assert.equal(result.playClicks, paused ? 1 : 0);
  }
});

test('a command without a receipt ID waits for its real result', async () => {
  const result = await scenario(false, { commands: [], browserInputs: [
    { message: { type: 'bridge-command', dispatchOnly: true, command: { type: 'next' } } },
  ] });
  assert.equal(result.nextClicks, 1);
  assert.equal(result.browserResponses[0].ok, true);
  assert.equal(result.browserResponses[0].pending, undefined);
});

test('dispatch receipts and repeated final-result reads do not replay a browser input', async () => {
  const input = { type: 'bridge-command', id: 'staged-next', dispatchOnly: true, command: { type: 'next' } };
  const result = await scenario(false, { commands: [], browserInputs: [
    { message: input }, { message: input },
    { message: { type: 'bridge-command-result', id: input.id } },
    { message: { type: 'bridge-command-result', id: input.id } },
  ] });
  assert.equal(result.nextClicks, 1);
  assert.ok(result.browserResponses[0].pending);
  assert.deepEqual(result.browserResponses[0], result.browserResponses[1]);
  assert.ok(result.browserResponses.slice(2).every(response => response.ok));
});

test('a rating requested while opening acts on the restored song once', async () => {
  const input = { type: 'bridge-command', id: 'like-once',
    command: { type: 'like', trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } };
  const result = await scenario(false, { commands: [], browserInputs: [{ message: input }, { message: input }] });
  assert.deepEqual(result.ratingClicks, ['like']);
  assert.ok(result.browserResponses.every(response => response.ok));
});

test('untrusted and expired browser messages do not operate the player', async () => {
  const result = await scenario(false, { commands: [], browserInputs: [
    { sender: { id: 'another-extension' }, message: { type: 'bridge-command', command: { type: 'next' } } },
    { sender: { id: 'this-extension', tab: { id: 1 } }, message: { type: 'bridge-command', command: { type: 'next' } } },
    { message: { type: 'bridge-command', expiresAt: Date.now()-1, command: { type: 'next' } } },
  ] });
  assert.equal(result.nextClicks, 0);
});

test('rating readiness identifies unavailable controls without exposing metadata', async () => {
  for (const available of [false, true]) {
    const result = await scenario(false, { commands: [], ratingsAvailable: available, ratingsDisabled: true,
      browserInputs: [{ message: { type: 'bridge-command', id: 'rating', command: { type: 'like', trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } } }] });
    assert.equal(result.browserResponses[0].diagnostic.button, available ? 'disabled' : 'missing');
    assert.equal(result.ratingClicks.length, 0);
  }
});

test('a disabled rating container is distinguished from a missing or hidden button', async () => {
  const message = { type: 'bridge-command', command: { type: 'like', trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } };
  const result = await scenario(false, { commands: [], browserInputs: [
    { message, before: ({ renderer }) => { renderer.disabled = true; } },
    { message, before: ({ ratingButtons }) => { ratingButtons.like.hidden = true; } },
  ] });
  assert.deepEqual(result.browserResponses.map(item => item.diagnostic.button), ['disabled', 'hidden']);
  assert.equal(result.ratingClicks.length, 0);
});

test('an ignored rating click fails without re-toggling', async () => {
  let clicks = 0;
  const message = { type: 'bridge-command', command: { type: 'like', trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } };
  const result = await scenario(false, { commands: [], browserInputs: [{ message,
    before: ({ ratingButtons }) => { message.expiresAt = Date.now() + 150; ratingButtons.like.click = () => clicks++; } }] });
  assert.equal(result.browserResponses[0].reason, 'playback-unconfirmed');
  assert.equal(result.browserResponses[0].retry, undefined);
  assert.equal(clicks, 1);
});

test('rating confirmation reads aria-pressed when the renderer omits like-status', async () => {
  const result = await scenario(false, { ariaOnly: true, commands: [],
    browserInputs: ['like', 'dislike', 'dislike'].map(type => ({
      message: { type: 'bridge-command', command: { type, trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } },
    })) });
  assert.ok(result.browserResponses.every(response => response.ok));
  assert.deepEqual(result.ratingClicks, ['like', 'dislike', 'dislike']);
});

test('a refresh publishes the current document without pressing a player button', async () => {
  const r = await scenario(false, { commands: [], browserInputs: [
    { message: { type: 'bridge-refresh', pageId: 'previous' } },
    { message: { type: 'bridge-refresh', pageId: 'current' } },
  ] });
  assert.equal(r.browserResponses[0].reason, 'player-changed');
  assert.equal(r.browserResponses[1].ok, true);
  assert.equal(r.syncCount, 2);
  assert.equal(r.playClicks + r.nextClicks, 0);
});

test('the receiving document rejects input addressed to a previous page', async () => {
  const r = await scenario(false, { commands: [], browserInputs: [
    { message: { type: 'bridge-command', pageId: 'previous', command: { type: 'next' } } },
  ] });
  assert.equal(r.browserResponses[0].reason, 'player-changed');
  assert.equal(r.nextClicks, 0);
});

test('a clock jump during a failed volume command reports expiry without retrying', async () => {
  let offset = 0;
  const clock = { now: () => performance.timeOrigin + performance.now() + offset };
  const message = { type: 'bridge-command', command: { type: 'volume_set', amount: 27 } };
  let writes = 0;
  const r = await scenario(false, { commands: [], clock, browserInputs: [
    { message, before({ player }) {
      message.dispatchBy = clock.now() + 1000;
      player.sliders[0].getAttribute = name => name === 'aria-valuenow' ? '50' : null;
      player.sliders[0].dispatchEvent = () => { writes++; offset = 1762; };
    } },
  ] });
  assert.equal(writes, 1);
  assert.equal(r.browserResponses[0].reason, 'command-timeout');
  assert.ok(!r.browserResponses[0].retry);
});

test('an expired dispatch cannot click a rating even with time left to confirm', async () => {
  const r = await scenario(false, { commands: [], browserInputs: [
    { message: { type: 'bridge-command', dispatchBy: 1, expiresAt: Date.now()+5000,
      command: { type: 'like', trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } } },
  ] });
  assert.equal(r.browserResponses[0].reason, 'command-timeout');
  assert.deepEqual(r.ratingClicks, []);
});

test('an old unbound rating message cannot authorize a newly selected track', async () => {
  const result = await scenario(false, { commands: [], browserInputs: [
    { message: { type: 'bridge-command', command: { type: 'like', allowCurrentTrack: true } } },
  ] });
  assert.equal(result.browserResponses[0].reason, 'player-not-ready');
  assert.deepEqual(result.ratingClicks, []);
});

test('a queue command cannot cross a playlist change, including during startup', async () => {
  const { browserResponses } = await scenario(false, { commands: [], browserInputs: [false, true].map(queueStartup => ({
    before: ({ location }) => { location.href = 'https://music.youtube.com/watch?v=aaaaaaaaaaa&list=PLother'; },
    message: { type: 'bridge-command', command: { type: 'shuffle', queueStartup, playlistId: 'PLoriginal' } },
  })) });
  assert.deepEqual(browserResponses.map(r => r.reason), ['player-changed', 'player-changed']);
});

test('ratings cannot bind to labels when neither ID was available at capture', async () => {
  const result = await scenario(false, { commands: [], browserInputs: ['like', 'dislike'].map(type => ({
    message: { type: 'bridge-command', command: { type, trackKey: JSON.stringify(['Sample song', 'Artist']) } },
  })) });
  assert.deepEqual(result.ratingClicks, []);
  assert.deepEqual(result.browserResponses.map(response => response.reason), ['player-not-ready', 'player-not-ready']);
});

test('a restored rating needs a captured ID and a verified selection before changing key format', async () => {
  const label = JSON.stringify(['Sample song', 'Artist']);
  const input = (command, url = '') => ({
    message: { type: 'bridge-command', command: { type: 'like', trackKey: label, ...command } },
    before: ({ location }) => { location.href = 'https://music.youtube.com/' + url; },
  });
  const playerTrackId = 'aaaaaaaaaaa';
  const watch = 'watch?v=' + playerTrackId;
  const result = await scenario(false, { commands: [], browserInputs: [
    input({ playerTrackId }, watch),
    input({ restoringRating: true }, watch),
    input({ restoringRating: true, playerTrackId }, 'watch?v=bbbbbbbbbbb'),
    input({ restoringRating: true, playerTrackId }, watch),
    input({ restoringRating: true, trackKey: playerTrackId }),
  ] });
  assert.deepEqual(result.ratingClicks, []);
  assert.deepEqual(result.browserResponses.map(r => r.retry ? 'retry' : r.reason),
    ['player-changed', 'player-changed', 'player-changed', 'retry', 'retry']);
});

test('only a trusted guard update for this exact page can suspend a pending rating', async () => {
  const record = { phase: 'conflicted', documentId: 'doc' };
  const update = { type: 'bridge-guard', pageId: 'current', record };
  const like = { type: 'bridge-command', command: { type: 'like',
    trackKey: JSON.stringify(['Sample song', 'Artist']), playerTrackId: 'aaaaaaaaaaa' } };
  const result = await scenario(false, { commands: [], browserInputs: [
    { message: update, sender: { id: 'foreign' } },
    { message: update, sender: { id: 'this-extension', tab: { id: 5 } } },
    { message: { ...update, pageId: 'old' } },
    { message: { ...update, pageId: undefined } },
    { message: like }, { message: update }, { message: like },
  ] });
  assert.ok(result.browserResponses.slice(0, 4).every(r => !r.ok));
  assert.equal(result.browserResponses[4].ok, true);
  assert.equal(result.browserResponses[5].ok, true);
  assert.equal(result.browserResponses[6].reason, 'player-changed');
  assert.deepEqual(result.ratingClicks, ['like']);
});
