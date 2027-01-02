import { installPlaylist, installPlaylistControls } from '../helpers/playlist.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, firefox } from 'playwright';
import { resolve } from 'node:path';

async function openPlayer(t) {
  const extension = resolve(process.env.MDB_TEST_EXTENSION || 'chrome-extension');
  const engine = process.env.MDB_TEST_BROWSER === 'firefox' ? firefox : chromium;
  const browser = await engine.launch({ executablePath: process.env.MDB_TEST_EXECUTABLE || undefined,
    channel: engine === firefox ? undefined : process.env.MDB_TEST_BROWSER === 'edge' ? 'msedge' : 'chromium' });
  t.after(() => browser.close());
  t.diagnostic(browser.version());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `
    <style>ytmusic-player-bar {display:block}
      @media(max-width:1149px){.wide{display:none}}
      @media(max-width:935px){ytmusic-like-button-renderer{display:none}}
      @media(max-width:615px){.previous-button,.expand-button{display:none}}</style>
    <div style="visibility:hidden"><ytmusic-player-bar><span class="title">Ghost</span></ytmusic-player-bar></div>
    <ytmusic-player-bar id="bar"><span class="title">Song</span><button class="previous-button">Prev</button>
      <ytmusic-like-button-renderer like-status="LIKE"><button class="like">Like</button></ytmusic-like-button-renderer>
      <yt-icon-button class="wide repeat">Repeat</yt-icon-button><yt-icon-button class="wide shuffle">Shuffle</yt-icon-button>
      <button class="expand-button">Menu</button>
      <ytmusic-player-expanding-menu id="expanding-menu" hidden>
        <yt-icon-button class="repeat" id="expand-repeat">Repeat</yt-icon-button>
        <yt-icon-button id="expand-shuffle">Shuffle</yt-icon-button>
      </ytmusic-player-expanding-menu>
    </ytmusic-player-bar>` }));
  await page.goto('https://music.youtube.com/');
  for (const file of ['artwork-policy.js', 'command-policy.js', 'track-identity.js', 'background/track-memory.js', 'content/player-reader.js', 'content/commands.js',
    'background/page-controls.js', 'popup/player-selection.js']) {
    await page.addScriptTag({ path: resolve(extension, file) });
  }
  await page.evaluate(() => {
    const metadata = MusicDeckContentMetadata.create({ window, document, navigator, location });
    window.read = metadata.current;
    window.execute = MusicDeckContentCommands.create({ metadata, document, isActive: () => true, scheduleSync() {} });
    window.run = MusicDeckPageControls.playerPlayback;
    window.log = [];
    window.menu = bar.querySelector('#expanding-menu');
    window.openerButton = bar.querySelector('.expand-button');
    window.song = 'aaaaaaaaaaa';
    bar.playerApi = { getVideoData: () => ({ video_id: song }), getPlayerState: () => 2 };
    bar.repeatMode = 'NONE';
    bar.shuffleOn = false;
    openerButton.onclick = () => { menu.hidden = !menu.hidden; log.push(menu.hidden ? 'close' : 'open'); };
    for (const item of bar.querySelectorAll('yt-icon-button')) item.onclick = () => {
      log.push(item.id || item.textContent);
      if (item.textContent === 'Repeat') bar.repeatMode = bar.repeatMode === 'NONE' ? 'ALL' : 'NONE';
      else bar.shuffleOn = !bar.shuffleOn;
    };
  });
  const width = async width => {
    await page.setViewportSize({ width, height: 540 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
  const logs = () => page.evaluate(() => log.splice(0));
  const state = () => page.evaluate(async () => ({ ...read(), ...await run({ type: 'state' }) }));
  return { page, width, logs, state };
}

test('an unresolved Previous cannot play or claim success on a replacement bar', async t => {
  const { page } = await openPlayer(t);
  for (const sharedApi of [false, true]) {
    const result = await page.evaluate(async shared => {
      const other = document.createElement('ytmusic-player-bar');
      other.textContent = 'Replacement';
      other.hidden = true;
      bar.after(other);
      let switched = false, plays = 0;
      const api = {
        getPlayerState: () => switched && !plays ? 2 : 1,
        getVideoData: () => ({ video_id: switched ? 'bbbbbbbbbbb' : 'aaaaaaaaaaa' }),
        playVideo: () => { plays++; },
      };
      bar.playerApi = api;
      other.playerApi = shared ? api : { ...api };
      bar.querySelector('.previous-button').onclick = () => setTimeout(() => {
        switched = bar.hidden = true;
        other.hidden = false;
      }, 30);
      const outcome = await run({ type: 'prev', expiresAt: Date.now() + 1000 });
      other.remove();
      bar.hidden = false;
      return [outcome.reason, plays];
    }, sharedApi);
    assert.deepEqual(result, ['player-changed', 0], sharedApi ? 'shared API' : 'new API');
  }
});

for (const paused of [2, -1]) test(`site Pause (${paused}) while buffering cancels Previous without another Play`, async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async paused => {
    let state = 1;
    const media = document.createElement('audio');
    Object.defineProperties(media, {
      paused: { get: () => state === paused },
      readyState: { value: 4 },
      currentSrc: { value: 'fixture://track' },
    });
    bar.append(media);
    bar.playerApi.getPlayerState = () => state;
    bar.playerApi.playVideo = () => { log.push('play'); state = 1; };
    bar.querySelector('.previous-button').onclick = () => {
      log.push('prev');
      song = 'bbbbbbbbbbb';
      state = 3;
      setTimeout(() => { state = paused; }, 30);
    };
    const outcome = await run({ type: 'prev', expiresAt: Date.now() + 1500 });
    return [outcome.reason, state, log];
  }, paused);
  assert.deepEqual(result, ['command-superseded', paused, ['prev']]);
});

test('the popup offers the same loaded-track Pause and Play as the Deck with no queue', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    bar.setAttribute('aria-disabled', 'true');
    bar.insertAdjacentHTML('beforeend', '<button class="play-pause-button">Toggle</button><audio></audio>');
    const media = bar.querySelector('audio');
    let state = -1;
    Object.defineProperties(media, { readyState: { value: 4 }, paused: { get: () => state !== 1 } });
    bar.queue = { getItems: () => [] };
    Object.assign(bar.playerApi, { getPlayerState: () => state,
      pauseVideo: () => { state = 2; }, playVideo: () => { state = 1; } });
    const disabled = async () => MusicDeckPopupPlayer.buttonState('toggle', await run({ type: 'state' }), new Set()).disabled;
    const outcomes = [];
    for (let i = 0; i < 3; i++) outcomes.push([await disabled(), (await run({ type: 'toggle' })).ok, state]);
    bar.querySelector('.play-pause-button').disabled = true;
    return [outcomes, await disabled()];
  });
  assert.deepEqual(result, [[[false, true, 1], [false, true, 2], [false, true, 1]], true]);
});

test('a linked album does not change the artist or fallback key when the bar collapses', async t => {
  const { page, width } = await openPlayer(t);
  const artists = 'Artist A & Artist B';
  const readIdentity = () => page.evaluate(() => {
    const { artist, title, trackId } = read();
    return [artist, MusicDeckTrackIdentity.trackKey({ artist, title, trackId })];
  });
  await page.evaluate(() => {
    bar.insertAdjacentHTML('beforeend', '<span class="byline"></span>');
    const compact = matchMedia('(max-width:615px)');
    const render = () => {
      const byline = bar.querySelector('.byline');
      if (compact.matches) byline.textContent = 'Artist A & Artist B';
      else byline.innerHTML = '<a href="/channel/a">Artist A</a> &amp; <a href="/channel/b">Artist B</a>' +
        '<span>&nbsp;•&nbsp;</span><a href="/browse/album">Album</a> • 2026';
    };
    compact.addEventListener('change', render);
    render();
  });
  const expected = [artists, JSON.stringify(['Song', artists])];
  for (const size of [1150, 615, 616, 614, 1200]) {
    await width(size);
    assert.deepEqual(await readIdentity(), expected, String(size));
  }
  await page.evaluate(() => {
    bar.querySelector('.byline').textContent = 'Other artist • Album • 2026';
  });
  assert.deepEqual(await readIdentity(), ['Other artist', JSON.stringify(['Song', 'Other artist'])]);
  assert.equal((await page.evaluate(playerKey => execute({ type: 'like', playerKey }), expected[1])).reason,
    'player-changed');
});

test('removing the slider never exposes raw media gain as the player percentage', async t => {
  const { page, state } = await openPlayer(t);
  await page.evaluate(() => {
    const audio = bar.appendChild(document.createElement('audio'));
    audio.volume = 0.07;
    window.slider = bar.appendChild(document.createElement('span'));
    slider.id = 'volume-slider';
    slider.textContent = 'Volume';
    slider.setAttribute('aria-valuenow', '27');
  });
  assert.equal((await state()).volume, 27);
  await page.evaluate(() => slider.remove());
  const missing = await state();
  assert.equal(missing.controlIssues.volume, 'missing');
  assert.equal(missing.volume, null);
  assert.equal((await page.evaluate(() => run({ type: 'volume_delta', amount: 4 }))).ok, false);
  await page.evaluate(() => {
    slider.setAttribute('aria-valuenow', '0');
    bar.append(slider);
  });
  assert.equal((await state()).volume, 0);
});

test('two visible bars cannot substitute raw media gain for the slider percentage', async t => {
  const { page, state } = await openPlayer(t);
  await page.evaluate(() => {
    const media = document.body.appendChild(document.createElement('video'));
    media.volume = 0.65;
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Song', artist: 'Artist' });
    bar.insertAdjacentHTML('beforeend', '<span id="volume-slider" aria-valuenow="27">27</span>');
  });
  assert.equal((await state()).volume, 27);
  await page.evaluate(() => { window.duplicate = document.body.appendChild(bar.cloneNode(true)); });
  const ambiguous = await state();
  assert.equal(ambiguous.title, 'Song');
  assert.equal(ambiguous.controlIssues.volume, 'ambiguous');
  assert.equal(ambiguous.volume, null);
  assert.equal((await page.evaluate(() => run({ type: 'volume_set', amount: 33 }))).ok, false);
  await page.evaluate(() => { duplicate.hidden = true; });
  assert.equal((await state()).volume, 27);
});

test('unmute with no track gain waits for the rendered level and rejects a stale zero', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    bar.insertAdjacentHTML('beforeend', '<button class="volume">Mute</button>' +
      '<div id="volume-slider">Volume</div><audio></audio>');
    const media = bar.querySelector('audio');
    const slider = bar.querySelector('#volume-slider');
    const display = value => slider.setAttribute('aria-valuenow', slider.value = value);
    const toggle = async () => (await run({ type: 'mute', dispatchBy: Date.now() + 350 })).ok;
    const step = async () => (await run({ type: 'volume_delta', amount: 4 })).ok;
    media.volume = 0.07;
    display(27);
    let delayed = false;
    bar.querySelector('.volume').onclick = () => {
      media.muted = !media.muted;
      if (media.muted) display(0);
      else if (delayed) setTimeout(() => display(27), 65);
    };
    slider.onchange = () => { log.push(slider.value); display(slider.value); };
    const stale = [await toggle(), await toggle(), await step(), slider.value];
    display(27);
    delayed = true;
    return { stale, recovered: [await toggle(), await toggle(), await step(), slider.value], log };
  });
  assert.deepEqual(result, { stale: [true, false, false, 0], recovered: [true, true, true, 31], log: [31] });
});

test('a rejected compact unmute protects a desktop mute through a layout change', async t => {
  const { page, width, logs } = await openPlayer(t);
  await page.evaluate(() => {
    bar.insertAdjacentHTML('beforeend', '<button class="volume wide">Mute</button>' +
      '<div class="wide" id="volume-slider">Volume</div><div id="movie_player"></div><audio></audio>');
    const media = bar.querySelector('audio');
    Object.defineProperty(media, 'readyState', { value: 4 });
    media.volume = 0.07;
    const slider = bar.querySelector('#volume-slider');
    const display = value => slider.setAttribute('aria-valuenow', slider.value = value);
    display(27);
    slider.onchange = () => { log.push(slider.value); display(slider.value); };
    bar.querySelector('.volume').onclick = () => {
      media.muted = !media.muted;
      log.push(media.muted ? 'mute' : 'unmute');
      display(media.muted ? 0 : 25);
    };
    Object.assign(bar.querySelector('#movie_player'), bar.playerApi, {
      isMuted: () => media.muted, getVolume: () => 7,
      mute: () => log.push('unexpected mute'), unMute: () => log.push('unexpected unmute'),
    });
  });
  const toggle = () => page.evaluate(() => run({ type: 'mute' }));
  const step = () => page.evaluate(() => run({ type: 'volume_delta', amount: 4 }));
  assert.equal((await toggle()).ok, true);
  await width(799);
  await page.evaluate(() => { bar.querySelector('.volume').disabled = true; });
  const failure = await toggle();
  assert.equal(failure.ok, false);
  assert.equal(failure.diagnostic.button, 'disabled');
  await page.evaluate(() => { bar.querySelector('.volume').disabled = false; });
  assert.equal((await step()).ok, false);
  await width(1200);
  assert.equal((await step()).ok, false);
  assert.deepEqual(await logs(), ['mute']);
  assert.equal((await toggle()).ok, true);
  assert.equal((await step()).ok, true);
  assert.deepEqual(await logs(), ['unmute', 27, 31]);
});

test('compact mute reports the same availability to the popup and the command', async t => {
  const { page, width } = await openPlayer(t);
  await width(799);
  const samples = await page.evaluate(async () => {
    bar.insertAdjacentHTML('beforeend', '<button class="volume wide">Mute</button><div id="movie_player"></div><video></video>');
    const button = bar.querySelector('.volume');
    const media = bar.querySelector('video');
    Object.defineProperty(media, 'readyState', { value: 4 });
    const api = bar.querySelector('#movie_player');
    Object.assign(api, bar.playerApi, {
      getVolume: () => 45, isMuted: () => media.muted,
      mute() { log.push('mute'); media.muted = true; },
      unMute() { log.push('unmute'); media.muted = false; },
    });
    const results = [];
    for (const mode of ['enabled', 'locked', 'missing gain', 'enabled']) {
      button.disabled = mode === 'locked';
      api.getVolume = () => mode === 'missing gain' ? undefined : 45;
      const state = await run({ type: 'state' });
      const popup = MusicDeckPopupPlayer.buttonState('mute', state, new Set());
      results.push([mode, popup.disabled, (await run({ type: 'mute' })).ok, media.muted, log.splice(0)]);
    }
    return results;
  });
  assert.deepEqual(samples, [
    ['enabled', false, true, true, ['mute']],
    ['locked', true, false, true, []],
    ['missing gain', true, false, true, []],
    ['enabled', false, true, false, ['unmute']],
  ]);
});

test('volume reads and writes use the same eligible slider across layout changes', async t => {
  const { page, width, logs, state } = await openPlayer(t);
  await width(799);
  await page.evaluate(() => {
    bar.insertAdjacentHTML('beforeend', '<div id="wide"><div id="volume-slider">82</div></div>' +
      '<div id="expand-volume-slider">27</div>');
    window.desktop = document.getElementById('volume-slider');
    window.compact = document.getElementById('expand-volume-slider');
    for (const item of [desktop, compact]) {
      item.onchange = () => {
        item.setAttribute('aria-valuenow', item.value);
        log.push([item.id, item.value]);
      };
    }
  });
  for (const blocked of ['visibility', 'inert', 'aria-hidden', 'disabled']) {
    await page.evaluate(blocked => {
      wide.style.visibility = blocked === 'visibility' ? 'hidden' : '';
      wide.inert = blocked === 'inert';
      wide.setAttribute('aria-hidden', String(blocked === 'aria-hidden'));
      desktop.disabled = blocked === 'disabled';
      desktop.setAttribute('aria-valuenow', desktop.value = 82);
      compact.setAttribute('aria-valuenow', compact.value = 27);
    }, blocked);
    assert.equal((await state()).volume, 27, blocked);
    assert.equal((await page.evaluate(() => run({ type: 'volume_delta', amount: 4 }))).ok, true);
    assert.equal((await state()).volume, 31);
    assert.deepEqual(await logs(), [['expand-volume-slider', 31]]);
  }
  await page.evaluate(() => {
    desktop.disabled = false;
    wide.style.display = 'none';
    compact.hidden = true;
    openerButton.disabled = true;
    const audio = bar.appendChild(document.createElement('audio'));
    Object.defineProperty(audio, 'readyState', { value: 4 });
  });
  assert.equal((await state()).controlIssues.volume, 'hidden');
  assert.equal((await state()).volume, null);
  const attempt = () => page.evaluate(() => execute({ type: 'volume_set', amount: 37 }));
  assert.equal((await attempt()).diagnostic?.button, 'hidden');
  assert.equal((await page.evaluate(() => run({ type: 'volume_set', amount: 37 }))).ok, false);
  await page.evaluate(() => { openerButton.disabled = false; });
  assert.equal((await state()).volume, 82);
  assert.equal((await page.evaluate(() => run({ type: 'volume_set', amount: 37 }))).ok, true);
  assert.deepEqual(await logs(), [['volume-slider', 37]]);
  await page.evaluate(() => { compact.hidden = false; compact.disabled = true; });
  assert.equal((await state()).controlIssues.volume, 'disabled');
  assert.equal((await attempt()).diagnostic?.button, 'disabled');
  assert.equal((await page.evaluate(() => run({ type: 'volume_set', amount: 53 }))).ok, false);
  assert.deepEqual(await logs(), []);
});

test('a queue request with no initial API track ID cannot follow another song', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(799);
  for (const change of ['api', 'url', 'title', 'queued', 'same']) {
    const results = await page.evaluate(async change => {
      song = '';
      menu.hidden = true;
      bar.querySelector('.title').textContent = 'Song';
      history.replaceState(null, '', change === 'title' || change === 'queued' ? '/' : '/watch?v=aaaaaaaaaaa');
      openerButton.addEventListener('click', () => {
        if (change === 'api') song = 'bbbbbbbbbbb';
        if (change === 'url') history.replaceState(null, '', '/watch?v=bbbbbbbbbbb');
        if (change === 'title' || change === 'queued') bar.querySelector('.title').textContent = 'Other';
        if (change === 'same') song = 'aaaaaaaaaaa';
      }, { once: true });
      const first = run({ type: 'repeat' });
      return Promise.all(change === 'queued' ? [first, run({ type: 'shuffle' })] : [first]);
    }, change);
    if (change === 'same') {
      assert.deepEqual(results, [{ ok: true }]);
      assert.deepEqual(await logs(), ['open', 'expand-repeat', 'close']);
    } else {
      assert.ok(results.every(result => result.reason === 'player-changed' && !result.retry), change);
      assert.deepEqual(await logs(), ['open'], change);
    }
  }
});

test('a rendered compact menu can proceed with throttled timers or without animation frames', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(799);
  for (const blocked of ['setTimeout', 'requestAnimationFrame']) {
    const result = await page.evaluate(async blocked => {
      const original = window[blocked];
      const deadline = window.setTimeout;
      // Withhold one scheduling source for the whole transaction.
      window[blocked] = () => 0;
      try {
        return await Promise.race([run({ type: 'repeat' }),
          new Promise(resolve => deadline(() => resolve('stalled'), 1000))]);
      } finally { window[blocked] = original; }
    }, blocked);
    assert.deepEqual(result, { ok: true }, blocked);
    assert.deepEqual(await logs(), ['open', 'expand-repeat', 'close']);
  }
});

test('a bound compact menu keeps one elapsed deadline through a clock correction', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(799);
  const runMenu = (offset, budget) => page.evaluate(async ([offset, budget]) => {
    const original = Date.now;
    const pageClock = { wall: Date.now(), ticks: performance.now() };
    menu.hidden = true;
    openerButton.onclick = () => {
      if (!menu.hidden) { menu.hidden = true; log.push('close'); return; }
      log.push('open');
      Date.now = () => original() + offset;
      setTimeout(() => { menu.hidden = false; }, 120);
    };
    try {
      return await run({ type: 'repeat', pageClock, dispatchBy: pageClock.wall + budget,
        expiresAt: pageClock.wall + 4000 });
    } finally { Date.now = original; }
  }, [offset, budget]);
  assert.equal((await runMenu(2800, 1000)).ok, true);
  assert.deepEqual(await logs(), ['open', 'expand-repeat', 'close']);
  assert.equal((await runMenu(-2800, 45)).reason, 'command-timeout');
  assert.deepEqual(await logs(), ['open']);
});

test('compact controls tolerate clock changes without clicking after expiry', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(799);
  const simulate = (jump, budget, afterInput) => page.evaluate(async ([jump, budget, afterInput]) => {
    const now = Date.now;
    let offset = 0;
    Date.now = () => performance.timeOrigin + performance.now() + offset;
    try {
      menu.hidden = true;
      bar.repeatMode = 'NONE';
      openerButton.onclick = () => {
        if (!menu.hidden) { menu.hidden = true; log.push('close'); return; }
        log.push('open');
        if (!afterInput) offset = jump;
        setTimeout(() => { menu.hidden = false; }, 110);
      };
      document.getElementById('expand-repeat').onclick = () => {
        log.push('repeat');
        if (afterInput) offset = jump;
        setTimeout(() => { bar.repeatMode = 'ALL'; }, 110);
      };
      return await run({ type: 'repeat', expiresAt: Date.now() + budget });
    } finally { Date.now = now; }
  }, [jump, budget, afterInput]);
  for (const afterInput of [false, true]) {
    assert.equal((await simulate(1762, 4000, afterInput)).ok, true);
    assert.deepEqual(await logs(), ['open', 'repeat', 'close']);
  }
  assert.equal((await simulate(-1762, 40, false)).reason, 'command-timeout');
  assert.deepEqual(await logs(), ['open']);
  await page.waitForFunction(() => !menu.hidden);
  assert.equal((await simulate(1762, 1000, true)).reason, 'command-timeout');
  assert.deepEqual(await logs(), ['open', 'repeat']);
});

test('compact commands wait for one delayed opening and abandon a closed or replaced menu', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(799);
  for (const marker of ['hidden', 'aria-hidden']) {
    const result = await page.evaluate(marker => {
      menu.hidden = false;
      menu.setAttribute(marker, 'true');
      openerButton.onclick = () => {
        if (menu.hasAttribute(marker)) {
          log.push('open');
          setTimeout(() => menu.removeAttribute(marker), 150);
        } else {
          log.push('close');
          menu.setAttribute(marker, 'true');
        }
      };
      return run({ type: 'shuffle' });
    }, marker);
    assert.deepEqual(result, { ok: true });
    assert.deepEqual(await logs(), ['open', 'expand-shuffle', 'close']);
  }
  for (const change of ['reopen', 'replaced', 'never']) {
    const result = await page.evaluate(change => {
      menu.removeAttribute('aria-hidden');
      menu.hidden = true;
      openerButton.onclick = () => {
        log.push('open');
        if (change === 'never') return;
        menu.hidden = false;
        if (change === 'reopen') {
          menu.hidden = true;
          menu.hidden = false;
        } else {
          const clone = menu.cloneNode(true);
          menu.replaceWith(clone);
          window.menu = clone;
        }
      };
      return run({ type: 'repeat', expiresAt: Date.now() + 1300, queueStartup: true });
    }, change);
    assert.ok(!result.ok && !result.retry, change);
    assert.deepEqual(await logs(), ['open'], change);
  }
});

test('responsive controls stay on one bar and serialize compact menu interactions', async t => {
  const { page, width, logs, state } = await openPlayer(t);
  await width(1150);
  assert.equal((await state()).title, 'Song');
  await width(1149);
  assert.equal((await state()).repeatMode, 'NONE');
  assert.equal((await state()).shuffleEnabled, false);
  assert.deepEqual(await logs(), []);
  assert.deepEqual(await page.evaluate(() => Promise.all([run({ type: 'repeat' }), run({ type: 'shuffle' })])), [{ ok: true }, { ok: true }]);
  assert.deepEqual(await logs(), ['open', 'expand-repeat', 'close', 'open', 'expand-shuffle', 'close']);
  await page.evaluate(() => { menu.hidden = false; });
  assert.ok(await page.evaluate(async () => (await run({ type: 'shuffle' })).ok && !menu.hidden));
  assert.deepEqual(await logs(), ['expand-shuffle']);
  await page.evaluate(() => { menu.hidden = true; openerButton.disabled = true; });
  assert.equal((await state()).repeatMode, null);
  await page.evaluate(() => { openerButton.disabled = false; });
  // Music can leave a rendered box during the closing animation. Its
  // accessibility state marks the menu closed before the CSS transition ends.
  await page.evaluate(() => {
    menu.hidden = false;
    menu.setAttribute('aria-hidden', 'true');
    openerButton.onclick = () => {
      const open = menu.getAttribute('aria-hidden') === 'true';
      if (open) menu.removeAttribute('aria-hidden');
      else menu.setAttribute('aria-hidden', 'true');
      log.push(open ? 'open' : 'close');
    };
  });
  assert.equal((await state()).shuffleEnabled, false);
  assert.equal((await page.evaluate(() => run({ type: 'shuffle' }))).ok, true);
  assert.deepEqual(await logs(), ['open', 'expand-shuffle', 'close']);
  await page.evaluate(() => {
    menu.removeAttribute('aria-hidden');
    menu.hidden = true;
    openerButton.onclick = () => { menu.hidden = !menu.hidden; log.push(menu.hidden ? 'close' : 'open'); };
  });
  await width(936);
  assert.equal((await state()).rating, 'LIKE');
  await width(935);
  assert.equal((await state()).rating, null);
  assert.equal(await page.evaluate(() => read().controlIssues.like), 'hidden');
  await width(615);
  assert.equal((await state()).controlIssues.prev, 'hidden');
  assert.equal((await state()).controlIssues.repeat, 'hidden');
  assert.equal((await page.evaluate(() => run({ type: 'repeat' }))).ok, false);
  assert.deepEqual(await logs(), []);
  await width(616);
  for (const action of ['song', 'close', 'resize', 'lock']) {
    const result = await page.evaluate(action => {
      openerButton.addEventListener('click', () => {
        if (action === 'song') song = 'bbbbbbbbbbb';
        if (action === 'close') menu.hidden = true;
        if (action === 'resize') window.dispatchEvent(new Event('resize'));
        if (action === 'lock') menu.setAttribute('disabled', '');
      }, { once: true });
      return run({ type: 'repeat', expiresAt: Date.now() + 700, queueStartup: true });
    }, action);
    assert.ok(!result.ok && !result.retry, action);
    assert.ok(!(await logs()).some(item => item.includes('repeat')), action);
    await page.evaluate(() => { menu.hidden = true; menu.removeAttribute('disabled'); });
  }
  // A missing acknowledgement never reopens the menu or retries the input.
  const unconfirmed = await page.evaluate(() => {
    document.getElementById('expand-repeat').onclick = () => log.push('ignored');
    return run({ type: 'repeat', expiresAt: Date.now() + 1800, queueStartup: true });
  });
  assert.equal(unconfirmed.reason, 'playback-unconfirmed');
  assert.equal(unconfirmed.retry, undefined);
  assert.deepEqual(await logs(), ['open', 'ignored', 'close']);
  await page.evaluate(() => {
    menu.hidden = true;
    // Make the menu ready only after the dispatch deadline, independently
    // of the refresh rate or the timer used to check visibility.
    openerButton.onclick = () => { log.push('open'); setTimeout(() => { menu.hidden = false; }, 70); };
    window.pending = run({ type: 'repeat', expiresAt: Date.now() + 2000, queueStartup: true, dispatchBy: Date.now() + 30 });
  });
  await page.waitForFunction(() => log.length > 0);
  assert.equal((await page.evaluate(() => pending)).reason, 'command-timeout');
  assert.deepEqual(await logs(), ['open']);
  await width(1150);
  await page.evaluate(() => { document.body.append(bar.cloneNode(true)); });
  assert.equal((await state()).title, '');
  assert.equal((await state()).controlIssues.toggle, 'ambiguous');
  assert.equal((await page.evaluate(() => run({ type: 'repeat' }))).ok, false);
  assert.deepEqual(await logs(), []);
});

test('rating dispatch requires matching URL and player IDs, a current rating and an enabled button', async t => {
  const { page, width, logs } = await openPlayer(t);
  const send = () => page.evaluate(() => run({ type: 'like', identity: { trackId: 'aaaaaaaaaaa', title: 'Song', rating: 'LIKE' } }));
  await page.evaluate(() => {
    history.replaceState(null, '', '/watch?v=aaaaaaaaaaa');
    bar.querySelector('.like').onclick = () => log.push(song);
    song = '';
  });
  assert.equal((await send()).retry, true);
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await send()).reason, 'player-changed');
  await page.evaluate(() => { song = 'aaaaaaaaaaa'; history.replaceState(null, '', '/watch?v=bbbbbbbbbbb'); });
  assert.equal((await send()).reason, 'player-changed');
  await page.evaluate(() => {
    history.replaceState(null, '', '/watch?v=aaaaaaaaaaa');
    bar.querySelector('ytmusic-like-button-renderer').setAttribute('like-status', 'INDIFFERENT');
  });
  assert.equal((await send()).reason, 'player-changed');
  await page.evaluate(() => {
    bar.querySelector('ytmusic-like-button-renderer').setAttribute('like-status', 'LIKE');
    bar.querySelector('.like').disabled = true;
  });
  assert.equal((await send()).retry, true);
  await page.evaluate(() => { bar.querySelector('.like').disabled = false; });
  await width(900);
  assert.equal((await send()).retry, true);
  await width(1150);
  assert.equal((await send()).reason, 'player-changed');
  await page.evaluate(() => { bar.playerApi.getVideoData = () => ({ video_id: song, title: 'Song' }); });
  const orphaned = await page.evaluate(() => run({ type: 'like', identity: {
    trackId: 'aaaaaaaaaaa', title: 'Song', rating: 'LIKE', checkId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  } }));
  assert.equal(orphaned.reason, 'player-changed');
  assert.deepEqual(await logs(), []);
  assert.equal((await send()).ok, true);
  assert.deepEqual(await logs(), ['aaaaaaaaaaa']);
  await page.evaluate(() => history.replaceState({}, '', '/'));
  assert.equal((await send()).reason, 'player-changed');
  const apiOnly = () => page.evaluate(() => run({ type: 'like', identity: { trackId: 'aaaaaaaaaaa', title: 'Song', rating: 'LIKE', apiOnly: true } }));
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await apiOnly()).reason, 'player-changed');
  await page.evaluate(() => { song = ''; });
  assert.equal((await apiOnly()).retry, true);
  assert.deepEqual(await logs(), []);
  await page.evaluate(() => { song = 'aaaaaaaaaaa'; });
  assert.equal((await apiOnly()).ok, true);
  assert.deepEqual(await logs(), ['aaaaaaaaaaa']);

  const confirm = () => page.evaluate(() => run({ type: 'rating-result', identity: { trackId: 'aaaaaaaaaaa', apiOnly: true } }));
  assert.equal((await confirm()).ok, true);
  await page.evaluate(() => { song = ''; });
  assert.deepEqual(await confirm(), { ok: false, reason: 'playback-unconfirmed' });
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await confirm()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
});

test('a queue request retains its playlist through compact rendering and rejects an earlier change', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(800);
  const perform = () => page.evaluate(() =>
    run({ type: 'repeat', expiresAt: Date.now() + 2000, playlistId: 'PLfirst' }));
  await page.evaluate(() => history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLsecond'));
  assert.equal((await perform()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
  await page.evaluate(() => {
    history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLfirst');
    openerButton.addEventListener('click', () => queueMicrotask(() => {
      history.replaceState({}, '', '/watch?v=aaaaaaaaaaa');
    }), { once: true });
  });
  assert.equal((await perform()).reason, 'player-changed');
  assert.deepEqual(await logs(), ['open']);
});

test('state and final rating use only fallback titles tied to this video ID', async t => {
  const { page, state, logs } = await openPlayer(t);
  const press = () => page.evaluate(() => run({ type: 'like', identity: { trackId: song, title: 'Song', rating: 'LIKE' } }));
  await page.evaluate(() => {
    history.replaceState(null, '', '/watch?v=' + song);
    bar.querySelector('.like').onclick = () => log.push(song);
    bar.playerApi.getPlayerResponse = () => ({ videoDetails: { videoId: song, title: 'Different' } });
  });
  assert.equal((await state()).observedTitle, 'Different');
  assert.equal((await press()).reason, 'player-changed');
  await page.evaluate(() => {
    bar.playerApi.getPlayerResponse = () => ({ videoDetails: { videoId: 'bbbbbbbbbbb', title: 'Stale' } });
    bar.queue = { getCurrentItemIndex: () => 0, getItems: () => [
      { playlistPanelVideoRenderer: { videoId: 'bbbbbbbbbbb', title: { simpleText: 'Stale' } } },
    ] };
  });
  assert.equal((await state()).observedTitle, undefined);
  await page.evaluate(() => {
    bar.queue.getItems = () => [{ playlistPanelVideoWrapperRenderer: { primaryRenderer: {
      playlistPanelVideoRenderer: { videoId: song, title: { runs: [{ text: 'Another' }, { text: ' song' }] } },
    } } }];
  });
  assert.equal((await state()).observedTitle, 'Another song');
  assert.equal((await press()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
  await page.evaluate(() => { bar.playerApi.getVideoData = () => ({ video_id: song, title: 'Song' }); });
  assert.equal((await state()).observedTitle, null);
  assert.equal((await press()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
  await page.evaluate(() => { bar.queue.getItems = () => []; });
  assert.equal((await state()).observedTitle, 'Song');
  assert.equal((await press()).ok, true);
  assert.deepEqual(await logs(), ['aaaaaaaaaaa']);
});

test('a delayed queue index still resolves a unique ID and ignores unrelated or conflicting entries', async t => {
  const { page, state, logs } = await openPlayer(t);
  const press = () => page.evaluate(() => run({ type: 'like', identity: { trackId: song, title: 'Song', rating: 'LIKE' } }));
  await page.evaluate(() => {
    history.replaceState(null, '', '/watch?v=' + song);
    bar.querySelector('.like').onclick = () => log.push(song);
    window.rows = [{ videoId: 'bbbbbbbbbbb', title: 'Song' },
      { playlistPanelVideoRenderer: { videoId: song, title: { simpleText: 'Different' } } }];
    bar.queue = { getCurrentItemIndex: () => 0, getItems: () => rows };
  });
  assert.equal((await state()).observedTitle, 'Different');
  assert.equal((await press()).reason, 'player-changed');
  await page.evaluate(() => {
    delete bar.queue.getCurrentItemIndex;
    rows.push({ videoId: song, title: 'Different' });
  });
  assert.equal((await state()).observedTitle, 'Different');
  assert.equal((await press()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
  await page.evaluate(() => { rows.push({ videoId: song, title: 'Song' }); });
  assert.equal((await state()).observedTitle, null);
  assert.equal((await press()).reason, 'player-changed');
  await page.evaluate(() => { bar.queue.getCurrentItemIndex = () => rows.length - 1; });
  assert.equal((await state()).observedTitle, null);
  assert.equal((await press()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
});

test('a featured artist credit needs the same title on the bar and in the current ID queue rows', async t => {
  const { page, state, logs } = await openPlayer(t);
  const title = 'Song (feat. Guest Artist)';
  const press = () => page.evaluate(title => run({ type: 'like', identity: { trackId: song, title, rating: 'LIKE' } }), title);
  await page.evaluate(title => {
    history.replaceState(null, '', '/watch?v=' + song);
    bar.querySelector('.title').textContent = title;
    bar.querySelector('.like').onclick = () => log.push(song);
    bar.playerApi.getVideoData = () => ({ video_id: song, title: 'Song' });
    window.details = { videoId: song, title: 'Song' };
    bar.playerApi.getPlayerResponse = () => ({ videoDetails: details });
    window.rows = [{ videoId: song, title }];
    bar.queue = { getItems: () => rows };
  }, title);
  assert.equal((await state()).observedTitle, title);
  assert.equal((await press()).ok, true);
  assert.deepEqual(await logs(), ['aaaaaaaaaaa']);

  await page.evaluate(() => { rows[0].videoId = 'bbbbbbbbbbb'; });
  assert.equal((await state()).observedTitle, 'Song');
  assert.equal((await press()).reason, 'player-changed');
  await page.evaluate(() => {
    rows[0].videoId = song;
    rows.push({ videoId: song, title: 'Song' });
  });
  assert.equal((await state()).observedTitle, null);
  assert.equal((await press()).reason, 'player-changed');
  await page.evaluate(() => { rows.pop(); details.videoId = 'bbbbbbbbbbb'; });
  assert.equal((await state()).observedTitle, null);
  await page.evaluate(() => { details.videoId = song; details.title = 'Song (feat. Other)'; });
  assert.equal((await state()).observedTitle, null);
  await page.evaluate(() => { details.title = 'Song'; bar.querySelector('.title').textContent = 'Song'; });
  assert.equal((await state()).observedTitle, null);
  for (const other of ['Song (Remix)', 'Song (feat. )', 'Song (feat. Guest) (Live)', 'Other (feat. Guest)']) {
    await page.evaluate(value => { rows[0].title = bar.querySelector('.title').textContent = value; }, other);
    assert.equal((await state()).observedTitle, null, other);
  }
  await page.evaluate(() => { rows[0].title = bar.querySelector('.title').textContent = 'Song (feat. Other)'; });
  assert.equal((await press()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
});

test('a prefixed Music title needs matching player, selected queue row, channel and bar', async t => {
  const { page, state, logs } = await openPlayer(t);
  const title = 'Collection - Song';
  const press = () => page.evaluate(title => run({ type: 'like',
    identity: { trackId: song, apiOnly: true, title, rating: 'LIKE' } }), title);
  await page.evaluate(title => {
    const channelId = 'UC' + 'a'.repeat(22);
    const author = 'Artist';
    bar.insertAdjacentHTML('beforeend', '<span class="byline">Artist • Album</span>');
    bar.querySelector('.like').onclick = () => log.push(song);
    window.resetTitle = () => {
      bar.querySelector('.title').textContent = title;
      bar.querySelector('.byline').textContent = 'Artist • Album';
      window.details = { videoId: song, title: 'Song', channelId, author };
      bar.playerApi.getVideoData = () => ({ video_id: song, title: 'Song', author });
      bar.playerApi.getPlayerResponse = () => ({ videoDetails: details });
      window.row = { videoId: song, title: { runs: [{ text: title }] },
        navigationEndpoint: { watchEndpoint: { videoId: song } },
        longBylineText: { runs: [{ text: author, navigationEndpoint: { browseEndpoint: { browseId: channelId } } }] } };
      bar.queue = { getCurrentItemIndex: () => 1, getItems: () => [{}, { playlistPanelVideoRenderer: row }] };
    };
    resetTitle();
  }, title);
  assert.equal((await state()).observedTitle, title);
  assert.equal((await press()).ok, true);
  assert.deepEqual(await logs(), ['aaaaaaaaaaa']);
  for (const change of [
    () => { bar.queue.getCurrentItemIndex = () => 0; },
    () => { row.navigationEndpoint.watchEndpoint.videoId = 'bbbbbbbbbbb'; },
    () => { details.videoId = 'bbbbbbbbbbb'; },
    () => { delete details.title; },
    () => { details.channelId = 'UC' + 'b'.repeat(22); },
    () => { row.longBylineText.runs[0].text = 'Other'; },
    () => { bar.querySelector('.byline').textContent = 'Other'; },
    () => { bar.querySelector('.title').textContent = 'Song'; },
    () => { row.title = bar.querySelector('.title').textContent = 'Collection - Other Song'; },
    () => { bar.queue.getItems = () => [{ videoId: song, title: 'Other' }, row]; },
  ]) {
    await page.evaluate(() => resetTitle());
    await page.evaluate(change);
    assert.equal((await state()).observedTitle, null, String(change));
    assert.equal((await press()).reason, 'player-changed');
  }
  assert.deepEqual(await logs(), []);
});

test('conflicting titles for the current ID block a rating', async t => {
  const { page, state, logs } = await openPlayer(t);
  const press = () => page.evaluate(() => run({ type: 'like', identity: { trackId: song, title: 'Song', rating: 'LIKE' } }));
  await page.evaluate(() => {
    history.replaceState(null, '', '/watch?v=' + song);
    bar.querySelector('.like').onclick = () => log.push(song);
    bar.playerApi.getVideoData = () => ({ video_id: song, title: 'Song' });
    bar.playerApi.getPlayerResponse = () => ({ videoDetails: { videoId: song, title: 'Other' } });
  });
  assert.equal((await state()).observedTitle, null);
  assert.equal((await press()).reason, 'player-changed');
  await page.evaluate(() => {
    bar.playerApi.getVideoData = () => ({ video_id: song });
    bar.playerApi.getPlayerResponse = () => ({ videoDetails: { videoId: song, title: 'Song' } });
    bar.queue = { getItems: () => [{ videoId: song, title: 'Other' }] };
  });
  assert.equal((await state()).observedTitle, null);
  assert.equal((await press()).reason, 'player-changed');
  assert.deepEqual(await logs(), []);
  await page.evaluate(() => { bar.queue.getItems = () => [{ videoId: song, title: ' Song  ' }]; });
  assert.equal((await state()).observedTitle, 'Song');
  assert.equal((await press()).ok, true);
  assert.deepEqual(await logs(), ['aaaaaaaaaaa']);
});

test('a duplicate ID beyond row 2048 can veto a selected queue title', async t => {
  const { page, state, logs } = await openPlayer(t);
  await page.evaluate(() => {
    history.replaceState(null, '', '/watch?v=' + song);
    bar.querySelector('.like').onclick = () => log.push(song);
    window.rows = [{ videoId: song, title: 'Song' }, ...Array(2047).fill({ videoId: 'bbbbbbbbbbb' })];
    bar.queue = { getItems: () => rows, getCurrentItemIndex: () => 0 };
  });
  assert.equal((await state()).observedTitle, 'Song');
  await page.evaluate(() => rows.push({ videoId: song, title: 'Other' }));
  assert.equal((await state()).observedTitle, null);
  const result = await page.evaluate(() => run({ type: 'like', identity: { trackId: song, title: 'Song', rating: 'LIKE' } }));
  assert.equal(result.reason, 'player-changed');
  assert.deepEqual(await logs(), []);
  await page.evaluate(() => { rows.at(-1).title = 'Song'; });
  assert.equal((await state()).observedTitle, 'Song');
});

test('a saved rating waits for its title and artist and rejects a conflict through the final click', async t => {
  const { page } = await openPlayer(t);
  for (const change of ['none', 'title', 'artist', 'delivery']) {
    const result = await page.evaluate(async change => {
      const byline = bar.querySelector('.byline') || bar.appendChild(document.createElement('span'));
      byline.className = 'byline';
      byline.textContent = '';
      window.__MUSIC_DECK_BRIDGE_PAGE__ = 'test';
      delete window.__MUSIC_DECK_BRIDGE_GUARD__;
      const memory = MusicDeckTrackMemory.create({
        async executeScript({ func, args }) { return [{ result: func(...args) }]; },
      });
      let title = '';
      bar.playerApi.getVideoData = () => ({ video_id: song, title });
      const renderer = bar.querySelector('ytmusic-like-button-renderer');
      renderer.setAttribute('like-status', 'INDIFFERENT');
      let clicks = 0;
      bar.querySelector('.like').onclick = () => { clicks++; renderer.setAttribute('like-status', 'LIKE'); };
      const metadata = MusicDeckContentMetadata.create({ window, document, navigator, location });
      let delivering = false;
      const execute = MusicDeckContentCommands.create({ metadata, isActive: () => true, scheduleSync() {},
        chrome: { runtime: { sendMessage: msg => {
          if (delivering && change === 'delivery') byline.textContent = 'Other';
          return run({ type: msg.type === 'player-rating' ? 'like' : 'rating-result', identity: msg });
        } } } });
      const observe = async () => memory.observe(1, 'doc', read(), memory.begin(), await run({ type: 'state' }));
      const request = { type: 'like', trackKey: song, restoringRating: true, savedArtist: 'Artist' };
      const missing = await execute(request);
      await observe();
      const waiting = await execute(request);
      if (change === 'title') {
        title = 'Other';
        await observe();
      }
      title = 'Song';
      await observe();
      const waitingArtist = await execute(request);
      if (change === 'artist') {
        byline.textContent = 'Other';
        await observe();
      }
      byline.textContent = 'Artist';
      const confirmed = await observe();
      delivering = true;
      const outcome = await execute(request);
      const beforeFresh = clicks;
      delivering = false;
      byline.textContent = 'Artist';
      if (change !== 'none') await execute({ type: 'like', trackKey: JSON.stringify(['Song', 'Artist']),
        playerTrackId: song, trackEpoch: confirmed.trackEpoch });
      return [missing.retry, waiting.retry, waitingArtist.retry || waitingArtist.reason, outcome.ok || outcome.reason, beforeFresh, clicks];
    }, change);
    assert.deepEqual(result, [true, true, change === 'title' ? 'player-changed' : true,
      change === 'none' ? true : 'player-changed', change === 'none' ? 1 : 0, 1], change);
  }
});

test('compact song changes preserve both queued commands but a playlist departure cancels them', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(800);
  for (const first of ['repeat', 'shuffle']) for (const change of ['song', 'list']) {
    const replies = await page.evaluate(({ first, change }) => {
      history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLfirst');
      menu.hidden = true;
      openerButton.addEventListener('click', () => {
        history.replaceState({}, '', change === 'song' ? '/watch?v=bbbbbbbbbbb&list=PLfirst' : '/watch?v=aaaaaaaaaaa&list=PLsecond');
        history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLfirst');
      }, { once: true });
      return Promise.all([run({ type: first }), run({ type: first === 'repeat' ? 'shuffle' : 'repeat' })]);
    }, { first, change });
    if (change === 'song') {
      assert.deepEqual(replies, [{ ok: true }, { ok: true }]);
      const second = first === 'repeat' ? 'shuffle' : 'repeat';
      assert.deepEqual(await logs(), ['open', 'expand-' + first, 'close', 'open', 'expand-' + second, 'close']);
      continue;
    }
    assert.deepEqual(replies.map(r => r.reason), ['player-changed', 'player-changed']);
    assert.deepEqual(await logs(), ['open']);
    assert.equal(await page.evaluate(async kind => (await run({ type: kind })).ok, first), true);
    assert.deepEqual(await logs(), ['expand-' + first]);
  }
});

test('a playlist switch during confirmation cannot validate a click or close the replacement menu', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(800);
  for (const command of ['repeat', 'shuffle']) {
    const { before, after, result } = await page.evaluate(async type => {
      history.replaceState({}, '', '?list=PLfirst');
      const before = read().playlistEpoch;
      menu.hidden = true;
      menu.querySelector('#expand-' + type).addEventListener('click', () => {
        history.replaceState({}, '', '?list=PLsecond');
        history.replaceState({}, '', '?list=PLfirst');
      }, { once: true });
      const result = await run({ type });
      return { before, after: read().playlistEpoch, result };
    }, command);
    assert.notEqual(after, before);
    assert.equal(result.reason, 'player-changed');
    assert.deepEqual(await logs(), ['open', 'expand-' + command]);
  }
});

test('a playlist survives compact redraws and partially rendered album credits', async t => {
  const { page } = await openPlayer(t);
  const samples = await page.evaluate(() => {
    history.replaceState({}, '', '?list=PLfirst');
    const byline = document.createElement('span');
    byline.className = 'byline';
    bar.append(byline);
    const sample = () => {
      const { artist, playlistId, playlistEpoch } = read();
      return [artist, playlistId, playlistEpoch];
    };
    byline.innerHTML = '<a>Artist</a>&nbsp;•&nbsp;<a>Album</a>';
    const initial = sample();
    byline.lastChild.remove();
    const empty = sample();
    byline.textContent = 'Artist';
    const compact = sample();
    byline.textContent = 'Artist • Second album';
    bar.querySelector('.title').textContent = 'Next song';
    return [initial, empty, compact, sample()];
  });
  assert.ok(samples[0][2]);
  for (const value of samples) assert.deepEqual(value, ['Artist', 'PLfirst', samples[0][2]]);
});

test('unavailable optional controls cannot take down a loaded player or its other modes', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    const movie = document.createElement('div');
    movie.id = 'movie_player';
    Object.assign(movie, bar.playerApi);
    bar.append(movie);
    const broken = { configurable: true, get() { throw Error('not mounted'); } };
    Object.defineProperty(bar, 'playerApi', broken);
    const samples = [];
    for (const [field, kind, other] of [['repeatMode', 'repeat', 'shuffle'], ['shuffleOn', 'shuffle', 'repeat']]) {
      const previous = bar[field];
      Object.defineProperty(bar, field, broken);
      const state = await run({ type: 'state' });
      const failed = await run({ type: kind });
      const good = await run({ type: other });
      samples.push([state.observedTrackId, state[field === 'repeatMode' ? field : 'shuffleEnabled'],
        state.controlIssues[kind], failed.reason, good.ok]);
      Object.defineProperty(bar, field, { configurable: true, value: previous, writable: true });
    }
    return samples;
  });
  assert.deepEqual(result, [
    ['aaaaaaaaaaa', null, 'missing', 'repeat-unavailable', true],
    ['aaaaaaaaaaa', null, 'missing', 'shuffle-unavailable', true],
  ]);
});

test('a minimized player with no visible opener neither writes hidden controls nor replays them on resize', async t => {
  const { page, state, width, logs } = await openPlayer(t);
  await page.evaluate(() => {
    bar.insertAdjacentHTML('beforeend', '<button class="play-pause-button">Play</button>' +
      '<button class="volume wide">Mute</button><div class="wide" id="volume-slider" aria-valuenow="27">27</div>' +
      '<div id="movie_player"></div><video></video>');
    const slider = bar.querySelector('#volume-slider');
    slider.value = 27;
    slider.onchange = () => { log.push('change'); slider.setAttribute('aria-valuenow', slider.value); };
    bar.querySelector('.volume').onclick = () => log.push('click');
    const media = bar.querySelector('video');
    Object.defineProperty(media, 'readyState', { value: 4 });
    Object.assign(bar.querySelector('#movie_player'), bar.playerApi, {
      getVolume: () => 45, isMuted: () => media.muted,
      mute() { log.push('mute'); media.muted = true; },
      unMute() { log.push('unmute'); media.muted = false; },
    });
  });
  await width(600);
  const mini = await state();
  assert.equal(mini.controlIssues.toggle, undefined);
  for (const type of ['mute', 'volume', 'repeat', 'shuffle']) {
    assert.equal(mini.controlIssues[type], 'hidden', type);
    const result = await page.evaluate(type => run({ type, amount: 4 }), type === 'volume' ? 'volume_delta' : type);
    assert.equal(result?.ok ?? result, false, type);
  }
  await width(800);
  const compact = await state();
  assert.equal(compact.volume, 27);
  for (const type of ['mute', 'volume', 'repeat', 'shuffle']) assert.equal(compact.controlIssues?.[type], undefined, type);
  assert.deepEqual(await logs(), []);
  assert.equal((await page.evaluate(() => run({ type: 'volume_delta', amount: 4 }))).ok, true);
  assert.equal((await state()).volume, 31);
  assert.deepEqual(await logs(), ['change']);
});

test('a live inspection separates a missing bar, rejected bar, shadow controls and missing selector', async t => {
  const { page } = await openPlayer(t);
  const cases = await page.evaluate(async () => {
    const results = {};
    const probe = async name => { results[name] = await run({ type: 'inspect' }); };
    const ghost = document.querySelector('ytmusic-player-bar');
    await probe('normal');
    ghost.remove();
    bar.setAttribute('aria-hidden', 'true');
    await probe('excluded');
    bar.removeAttribute('aria-hidden');
    bar.style.display = 'contents';
    await probe('contents');
    bar.style.display = 'block';
    bar.attachShadow({ mode: 'open' }).append(...bar.childNodes);
    await probe('shadow');
    bar.remove();
    await probe('absent');
    return results;
  });
  assert.equal(cases.normal.bar.found, 2);
  assert.equal(cases.normal.bar.eligible, 1);
  assert.equal(cases.normal.controls.prev, 'enabled');
  assert.equal(cases.normal.controls.toggle, 'missing');
  assert.equal(cases.normal.api.source, 'player-bar');
  assert.equal(cases.excluded.bar.excluded, 'aria-hidden');
  assert.equal(cases.excluded.bar.eligible, 0);
  assert.equal(cases.excluded.bar.toggles, 0);
  assert.equal(cases.contents.bar.display, 'contents');
  assert.equal(cases.contents.bar.hasClientRects, false);
  assert.equal(cases.shadow.bar.openShadow, true);
  assert.equal(cases.shadow.controls.prev, 'missing');
  assert.equal(cases.absent.bar.found, 0);
  assert.equal(cases.absent.api.source, 'none');
  assert.doesNotMatch(JSON.stringify(cases), /Song|aaaaaaaaaaa|youtube|Ghost/);
});

test('only a uniquely owned loaded player can replace a missing toggle, never navigation', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    const wrapper = document.createElement('section');
    document.body.replaceChildren(wrapper);
    wrapper.innerHTML = '<div id="movie_player"><audio></audio></div>';
    const api = wrapper.firstChild;
    const media = api.firstChild;
    let playing = true;
    Object.defineProperties(media, { readyState: { value: 4 }, paused: { get: () => !playing } });
    Object.assign(api, {
      getVideoData: () => ({ video_id: song }), getPlayerState: () => playing ? 1 : 2,
      pauseVideo() { log.push('pause'); playing = false; }, playVideo() { log.push('play'); playing = true; },
    });
    const outcomes = [];
    for (const name of ['pause', 'play', 'pause']) {
      const info = await run({ type: 'inspect' });
      const button = MusicDeckPopupPlayer.buttonState('toggle', await run({ type: 'state' }), new Set());
      outcomes.push([info.bar.found, info.controls.toggle, button.disabled, (await run({ type: 'toggle' })).ok]);
    }
    for (const type of ['next', 'prev']) if ((await run({ type })).ok) throw Error('unexpected navigation');
    const failures = [];
    for (const html of [
      '<ytmusic-player-bar inert><button class="play-pause-button">Play</button></ytmusic-player-bar>',
      '<ytmusic-player-bar aria-hidden="true">Hidden</ytmusic-player-bar>',
      '<ytmusic-player-bar><button class="play-pause-button" disabled>Play</button></ytmusic-player-bar>',
      '<ytmusic-player-bar><button class="play-pause-button" hidden>Play</button></ytmusic-player-bar>',
      '<div id="movie_player"></div>', '<div id="movie_player" class="ad-showing"></div>',
    ]) {
      wrapper.insertAdjacentHTML('afterend', html);
      const snapshot = await run({ type: 'state' });
      failures.push([!!snapshot.controlIssues?.toggle, Boolean((await run({ type: 'toggle' })).ok)]);
      wrapper.nextElementSibling.remove();
    }
    api.classList.add('ad-showing');
    failures.push([!!(await run({ type: 'state' })).controlIssues?.toggle, Boolean((await run({ type: 'toggle' })).ok)]);
    api.classList.remove('ad-showing');
    wrapper.append(media);
    failures.push([!!(await run({ type: 'state' })).controlIssues?.toggle, Boolean((await run({ type: 'toggle' })).ok)]);
    return { outcomes, failures, log };
  });
  assert.deepEqual(result.outcomes, Array(3).fill([0, 'enabled', false, true]));
  assert.deepEqual(result.failures, Array(8).fill([true, false]));
  assert.deepEqual(result.log, ['pause', 'play', 'pause']);
});

test('miniplayer volume uses the matching site curve for steps and unmute, never raw gain', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    document.body.innerHTML = '<ytmusic-player><div id="movie_player"><audio></audio></div></ytmusic-player>' +
      '<ytmusic-miniplayer slot="player-bar">' +
      '<div class="ytMusicMiniPlayerMuteButton"><button>Mute</button></div>' +
      '<div class="ytMusicMiniPlayerVolumePopup" style="display:none">' +
      '<input type="range" value="19" aria-valuenow="19"></div></ytmusic-miniplayer>';
    const media = document.querySelector('audio');
    const range = document.querySelector('input');
    const api = document.querySelector('#movie_player');
    const owner = document.querySelector('ytmusic-player').polymerController = { playerApi: {} };
    media.volume = 0.04;
    Object.assign(api, { getVideoData: () => ({ video_id: song }), isMuted: () => media.muted,
      getVolume: () => Math.round(media.volume * 100) });
    function render(value, gain) {
      media.muted = !value;
      media.volume = gain;
      range.value = value;
      range.ariaValueNow = value;
    }
    const controller = owner.JSC$321_playerController = {
      playerApi: owner.playerApi,
      updateVolume(value) {
        log.push(['site', value]);
        render(value, value === 19 ? 0.04 : 0.06);
      },
    };
    range.onchange = () => { log.push('change'); media.volume = range.value / 100; };
    range.oninput = () => { log.push('input'); render(Number(range.value), range.value / 100); };
    document.querySelector('button').onclick = () => {
      log.push('button');
      if (media.muted) render(20, 0.05);
      else render(0, media.volume);
    };
    const send = async (type, amount) => {
      const { ok } = await run({ type, amount });
      return [ok, Number(range.value), Number(range.ariaValueNow), media.volume, media.muted];
    };
    const states = [await send('volume_delta', 4), await send('volume_set', 19),
      await send('mute'), await send('mute')];
    range.disabled = true;
    const blocked = await send('volume_delta', 4);
    range.disabled = false;
    await send('mute');
    controller.updateVolume = value => {
      log.push('wrong gain');
      render(value, 0.05);
    };
    const wrongGain = await send('mute');
    render(19, 0.04);
    controller.playerApi = {};
    const mismatch = await send('volume_delta', -4);
    const readGain = api.getVolume;
    delete api.getVolume;
    const unknown = await send('volume_delta', -4);
    const blockedStatus = (await run({ type: 'inspect' })).controls.volume;
    api.getVolume = readGain;
    render(26, 0.26);
    const unproven = await send('volume_set', 15);
    window.ytcfg = { get: () => ({ music_web_enable_exponential_volume_control: false }) };
    const native = await send('volume_delta', 1);
    return { states, blocked, wrongGain, mismatch, unknown, blockedStatus, unproven, native, log };
  });
  assert.deepEqual(result.states, [[true, 23, 23, 0.06, false], [true, 19, 19, 0.04, false],
    [true, 0, 0, 0.04, true], [true, 19, 19, 0.04, false]]);
  assert.deepEqual(result.blocked, [false, 19, 19, 0.04, false]);
  assert.deepEqual(result.wrongGain, [false, 19, 19, 0.05, false]);
  assert.deepEqual(result.mismatch, result.blocked);
  assert.deepEqual(result.unknown, result.blocked);
  assert.notEqual(result.blockedStatus, 'enabled');
  assert.deepEqual(result.unproven, [false, 26, 26, 0.26, false]);
  assert.deepEqual(result.native, [true, 27, 27, 0.27, false]);
  assert.deepEqual(result.log, [['site', 23], ['site', 19], 'button', ['site', 19], 'button', 'wrong gain', 'input']);
});

test('a miniplayer preview never borrows ratings from the hidden classic bar or the inactive top bar', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    const classic = window.bar;
    document.body.replaceChildren(classic);
    const api = document.createElement('div');
    api.id = 'movie_player';
    api.getPlayerState = () => 2;
    api.getVideoData = () => ({ video_id: song, title: 'Song' });
    classic.before(api);
    classic.playerApi = api;
    classic.style.display = 'none';
    classic.querySelector('.like').onclick = () => log.push('classic');
    classic.insertAdjacentHTML('afterend',
      '<ytmusic-miniplayer class="top-player-bar" inert><div class="ytMusicMiniPlayerActionBar">' +
      '<like-button-view-model><button aria-pressed="true">Like</button></like-button-view-model>' +
      '<dislike-button-view-model><button aria-pressed="false">Dislike</button></dislike-button-view-model>' +
      '</div></ytmusic-miniplayer>' +
      '<ytmusic-miniplayer slot="player-bar"><span class="ytmusicTrackInfoTitle">Song</span>' +
      '<div class="ytmusicPlayerControlsPlayPauseButton"><button>Play</button></div></ytmusic-miniplayer>');
    const mini = document.querySelector('[slot="player-bar"]');
    document.querySelector('.top-player-bar').onclick = () => log.push('top');
    const before = await run({ type: 'inspect' });
    const current = read();
    const request = { type: 'like', identity: { title: 'Song', trackId: song, apiOnly: true } };
    const attempt = await run(request);
    const blocked = log.splice(0);
    mini.style.display = 'none';
    classic.style.display = '';
    const restored = await run({ type: 'inspect' });
    const retry = await run(request);
    return { count: before.bar.found, eligible: before.bar.eligible, layout: before.bar.layout,
      toggle: before.controls.toggle, like: before.controls.like, rating: current.rating,
      clicked: attempt.ok, blocked, restored: restored.bar.kind, restoredRating: read().rating,
      retry: retry.ok, log };
  });
  assert.deepEqual(result, { count: 3, eligible: 1, layout: 'wide', toggle: 'enabled',
    like: 'missing', rating: null, clicked: false, blocked: [], restored: 'classic', restoredRating: 'LIKE',
    retry: true, log: ['classic'] });
});

test('the compact miniplayer cannot confuse seek, duplicated, hidden or disabled controls with navigation', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    document.body.innerHTML = '<div id="movie_player"><audio></audio></div>' +
      '<ytmusic-miniplayer slot="player-bar"><div class="ytMusicSmallViewportMiniplayerControls">' +
      '<div class="ytMusicSmallViewportMiniplayerPlayPauseButton"><button>Play</button></div>' +
      '<div class="ytMusicSmallViewportMiniplayerSeekForwardButton"><button>30</button></div></div></ytmusic-miniplayer>';
    const api = document.querySelector('#movie_player');
    const mini = document.querySelector('ytmusic-miniplayer');
    const toggle = mini.querySelector('button');
    Object.assign(api, { getVideoData: () => ({ video_id: song }), getPlayerState: () => 2,
      playVideo() { log.push('play'); } });
    Object.defineProperty(api.firstChild, 'readyState', { value: 4 });
    mini.onclick = () => log.push('click');
    const outcomes = [];
    async function check(type) {
      const info = await run({ type: 'inspect' });
      outcomes.push([info.bar.kind, info.controls[type], !!(await run({ type })).ok]);
    }
    await check('next');
    await check('prev');
    toggle.disabled = true;
    await check('toggle');
    toggle.disabled = false;
    toggle.hidden = true;
    await check('toggle');
    toggle.hidden = false;
    toggle.after(toggle.cloneNode(true));
    await check('toggle');
    return { outcomes, log };
  });
  assert.deepEqual(result.outcomes, ['missing', 'missing', 'disabled', 'hidden', 'ambiguous'].map(issue => ['mini', issue, false]));
  assert.deepEqual(result.log, []);
});

test('the wide miniplayer withholds conflicting ratings and unknown repeat modes without losing playback', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    document.body.innerHTML = '<div id="movie_player"><audio></audio></div>' +
      '<ytmusic-miniplayer slot="player-bar"><span class="ytmusicTrackInfoTitle">Song</span>' +
      '<div class="ytmusicPlayerControlsPlayPauseButton"><button>Play</button></div>' +
      '<div class="ytmusicPlayerControlsRepeatButton"><button aria-label="Unknown" aria-pressed="true">Repeat</button></div>' +
      '<div class="ytMusicMiniPlayerActionBar"><like-button-view-model><button aria-pressed="true">Like</button></like-button-view-model>' +
      '<dislike-button-view-model><button aria-pressed="true">Dislike</button></dislike-button-view-model></div></ytmusic-miniplayer>';
    const api = document.querySelector('#movie_player');
    let playing = false;
    Object.assign(api, { getVideoData: () => ({ video_id: song, title: 'Song' }),
      getPlayerState: () => playing ? 1 : 2, pauseVideo() { log.push('pause'); playing = false; } });
    Object.defineProperties(api.firstChild, { readyState: { value: 4 }, paused: { get: () => !playing } });
    const [toggle, repeat, like, dislike] = document.querySelectorAll('button');
    toggle.onclick = () => { log.push('play'); playing = true; };
    like.onclick = dislike.onclick = repeat.onclick = () => log.push('unexpected');
    window.yt = { msgs_: { REPEAT_ONE: '1개 반복' } };
    const before = read();
    const identity = { trackId: song, apiOnly: true, title: 'Song' };
    const rating = await run({ type: 'like', identity });
    const first = await run({ type: 'state' });
    const play = await run({ type: 'toggle' });
    const pause = await run({ type: 'toggle' });
    dislike.setAttribute('aria-pressed', 'false');
    repeat.setAttribute('aria-label', '1개 반복');
    const last = await run({ type: 'state' });
    const model = document.createElement('yt-video-action-bar-view-model');
    const actions = like.closest('.ytMusicMiniPlayerActionBar');
    model.append(...actions.childNodes);
    actions.replaceWith(model);
    if (read().rating !== 'LIKE') throw Error('lost rating on wrapper change');
    like.onclick = () => { like.ariaPressed = 'false'; log.push('like'); };
    const accepted = await run({ type: 'like', identity });
    if (!accepted.ok) throw Error('active vote rejected');
    return { before: before.rating, issue: before.controlIssues.like, rating: rating.ok,
      repeat: first.repeatMode, play: play.ok, pause: pause.ok, log, after: read().rating, mode: last.repeatMode };
  });
  assert.deepEqual(result, { before: null, issue: 'ambiguous', rating: false, repeat: null,
    play: true, pause: true, log: ['play', 'pause', 'like'], after: 'INDIFFERENT', mode: 'ONE' });
});

test('mini Dislike must precede the title change and retain the original API identity', async t => {
  const { page } = await openPlayer(t);
  const results = await page.evaluate(async () => {
    document.body.innerHTML = '<div id="movie_player"></div><ytmusic-miniplayer slot="player-bar">' +
      '<span class="ytmusicTrackInfoTitle">Song</span><div class="ytMusicMiniPlayerActionBar">' +
      '<like-button-view-model><button>Like</button></like-button-view-model>' +
      '<dislike-button-view-model><button>Dislike</button></dislike-button-view-model></div></ytmusic-miniplayer>';
    const title = document.querySelector('.ytmusicTrackInfoTitle');
    const [like, dislike] = document.querySelectorAll('button');
    document.querySelector('#movie_player').getVideoData = () => ({ video_id: song, title: 'Song' });
    document.querySelector('#movie_player').getPlayerState = () => 2;
    const metadata = MusicDeckContentMetadata.create({ window, document, navigator, location });
    const command = MusicDeckContentCommands.create({ metadata, isActive: () => true, scheduleSync() {},
      chrome: { runtime: { sendMessage: msg => run({ type: msg.type === 'player-rating' ? 'dislike' : 'rating-result',
        identity: msg }) } } });
    const outcomes = [];
    for (const mode of ['vote first', 'switch from like', 'reset after skip', 'title first', 'new ID', 'conflicting']) {
      title.textContent = 'Song';
      song = 'aaaaaaaaaaa';
      like.ariaPressed = String(mode === 'switch from like');
      dislike.ariaPressed = 'false';
      let clicks = 0;
      dislike.onclick = () => {
        clicks++;
        if (mode === 'title first') title.textContent = 'Next';
        like.ariaPressed = String(mode === 'conflicting');
        dislike.ariaPressed = 'true';
        if (mode === 'new ID') song = 'bbbbbbbbbbb';
        title.textContent = 'Next';
        if (mode === 'reset after skip') dislike.ariaPressed = 'false';
      };
      const result = await command({ type: 'dislike', playerTrackId: song, trackKey: JSON.stringify(['Song', '']) });
      outcomes.push([result.ok || result.reason, clicks]);
    }
    return outcomes;
  });
  assert.deepEqual(results, [[true, 1], [true, 1], [true, 1],
    ['player-changed', 1], ['player-changed', 1], ['player-changed', 1]]);
});

test('the same site percentage follows the player through classic, mini and compact layouts', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    document.body.innerHTML = '<ytmusic-player><div id="movie_player"><audio></audio></div></ytmusic-player>' +
      '<ytmusic-player-bar><button class="volume">Mute</button><div id="volume-slider" aria-valuenow="19">19</div></ytmusic-player-bar>';
    const host = document.querySelector('ytmusic-player');
    const api = host.firstChild, media = api.firstChild;
    const classic = document.querySelector('ytmusic-player-bar');
    const slider = classic.lastChild;
    slider.value = 19;
    media.volume = 0.04;
    Object.defineProperty(media, 'readyState', { value: 4 });
    Object.assign(api, { getVolume: () => Math.round(media.volume * 100), isMuted: () => media.muted,
      getVideoData: () => ({ video_id: song }), isReady: () => true });
    const player = { volume: 19, muted: false };
    const store = host.store = { getState: () => ({ player }) };
    host.playerApi = api;
    const ctrl = host.playerController = { playerApi: api, store, updateVolume(value, mute = false) {
      log.push([value, mute]);
      if (!mute) player.volume = value;
      player.muted = media.muted = mute;
      media.volume = value === 19 ? 0.04 : 0.06;
      slider.setAttribute('aria-valuenow', slider.value = mute ? 0 : value);
    } };
    classic.onclick = slider.onchange = () => log.push('unexpected DOM input');
    const send = async (type, amount) => {
      const response = await run({ type, amount });
      const state = await run({ type: 'state' });
      return [response.ok, state.volume, media.muted, media.volume];
    };
    const steps = [await send('volume_delta', 4), await send('volume_set', 19), await send('mute')];
    classic.hidden = true;
    const mini = document.createElement('ytmusic-miniplayer');
    mini.slot = 'player-bar';
    mini.innerHTML = '<div class="ytMusicSmallViewportMiniplayerPlayPauseButton"><button>Play</button></div>';
    document.body.append(mini);
    const info = await run({ type: 'inspect' });
    steps.push(await send('mute'), await send('volume_delta', 4), await send('mute'), await send('mute'));
    const locked = [];
    for (const property of ['disabled', 'aria-disabled']) {
      mini.setAttribute(property, 'true');
      locked.push((await run({ type: 'volume_delta', amount: -4 })).ok);
      mini.removeAttribute(property);
    }
    mini.insertAdjacentHTML('beforeend', '<div class="ytMusicMiniPlayerMuteButton"><button disabled>Mute</button></div>');
    locked.push((await run({ type: 'mute' })).ok);
    mini.lastChild.remove();
    host.playerController = { ...ctrl, store: {} };
    locked.push((await run({ type: 'volume_set', amount: 10 })).ok);
    host.playerController = ctrl;
    api.className = 'ad-showing';
    locked.push((await run({ type: 'volume_set', amount: 20 })).ok);
    return { steps, controls: [info.controls.mute, info.controls.volume], locked, log };
  });
  assert.deepEqual(result.steps, [[true, 23, false, 0.06], [true, 19, false, 0.04], [true, 0, true, 0.04],
    [true, 19, false, 0.04], [true, 23, false, 0.06], [true, 0, true, 0.06], [true, 23, false, 0.06]]);
  assert.deepEqual(result.controls, ['enabled', 'enabled']);
  assert.deepEqual(result.locked, Array(5).fill(false));
  assert.deepEqual(result.log, [[23, false], [19, false], [19, true], [19, false], [23, false], [23, true], [23, false]]);
});

test('a renamed transport wrapper still permits explicit playback on the sole loaded player', async t => {
  const { page } = await openPlayer(t);
  const result = await page.evaluate(async () => {
    document.body.innerHTML = '<div id="movie_player"><audio></audio></div>' +
      '<ytmusic-miniplayer slot="player-bar"><div class="redesigned"><button>Play</button></div></ytmusic-miniplayer>';
    const api = document.querySelector('#movie_player');
    const mini = document.querySelector('ytmusic-miniplayer');
    let playing = true;
    Object.defineProperties(api.firstChild, { readyState: { value: 4 }, paused: { get: () => !playing } });
    Object.assign(api, { getPlayerState: () => playing ? 1 : 2, getVideoData: () => ({ video_id: song }),
      playVideo() { playing = true; log.push('play'); }, pauseVideo() { playing = false; log.push('pause'); } });
    const check = async () => (await run({ type: 'inspect' })).controls.toggle;
    const available = [await check(), (await run({ type: 'toggle' })).ok, (await run({ type: 'toggle' })).ok];
    const blocked = [];
    mini.setAttribute('aria-disabled', 'true');
    blocked.push(await check());
    mini.removeAttribute('aria-disabled');
    mini.firstChild.className = 'ytmusicPlayerControlsPlayPauseButton';
    mini.querySelector('button').disabled = true;
    blocked.push(await check());
    mini.firstChild.className = 'redesigned';
    blocked.push(await check());
    mini.querySelector('button').disabled = false;
    api.classList.add('ad-showing');
    blocked.push(await check());
    api.classList.remove('ad-showing');
    history.replaceState({}, '', '/watch?v=bbbbbbbbbbb');
    blocked.push(await check());
    return { available, blocked, log };
  });
  assert.deepEqual(result.available, ['enabled', true, true]);
  assert.ok(result.blocked.every(value => value !== 'enabled'));
  assert.deepEqual(result.log, ['pause', 'play']);
});

test('mini modes use the owned queue when labels disappear, and reject contradictions and disabled controls', async t => {
  const { page } = await openPlayer(t);
  const states = await page.evaluate(async () => {
    document.body.innerHTML = '<ytmusic-player><div id="movie_player"><audio></audio></div></ytmusic-player>' +
      '<ytmusic-miniplayer slot="player-bar">' +
      '<div class="ytmusicPlayerControlsRepeatButton"><button>Repeat</button></div>' +
      '<div class="ytmusicPlayerControlsShuffleButton"><button>Shuffle</button></div></ytmusic-miniplayer>';
    const [repeat, shuffle] = document.querySelectorAll('button');
    const host = document.querySelector('ytmusic-player');
    const queue = { repeatMode: 'ALL', shuffleEnabled: false };
    const store = host.store = { getState: () => ({ queue }) };
    host.playerController = { store, playerApi: host.playerApi = {}, queue: { store } };
    const modes = async () => {
      const { repeatMode, shuffleEnabled } = await run({ type: 'state' });
      return [repeatMode, shuffleEnabled];
    };
    const results = [await modes()];
    repeat.ariaPressed = 'false';
    shuffle.ariaPressed = 'true';
    results.push(await modes());
    queue.repeatMode = 'NONE';
    queue.shuffleEnabled = true;
    results.push(await modes());
    repeat.disabled = shuffle.disabled = true;
    results.push(await modes());
    repeat.remove(); shuffle.remove();
    results.push(await modes());
    return results;
  });
  assert.deepEqual(states, [['ALL', false], [null, null], ['NONE', true], [null, null], [null, null]]);
});

async function installCompactQueue(page, classic = false) {
  await page.evaluate(classic => {
    document.body.innerHTML = '<ytmusic-player><div id="movie_player"><audio></audio></div></ytmusic-player>' +
      (classic ? '<style>.left-controls-buttons,#right-controls{display:none} .previous-button{display:inline-block}</style>' +
        '<ytmusic-player-bar is-mweb-player-bar-modernization-enabled>' +
        '<div class="left-controls-buttons"><button class="previous-button"></button></div>' +
        '<button class="next-button"></button><button class="play-pause-button" id="play-pause-button-mweb"></button>' +
        '<div id="right-controls"><yt-icon-button class="repeat"></yt-icon-button><yt-icon-button class="shuffle"></yt-icon-button>' +
        '<button class="expand-button"></button><div id="expanding-menu" aria-hidden="true">' +
        '<yt-icon-button id="expand-repeat" class="repeat"></yt-icon-button><button id="expand-shuffle"></button></div></div></ytmusic-player-bar>' :
        '<ytmusic-miniplayer slot="player-bar"><div class="ytMusicSmallViewportMiniplayerControls">' +
        '<div class="ytMusicSmallViewportMiniplayerPlayPauseButton"><button>Play</button></div>' +
        '<div class="ytMusicSmallViewportMiniplayerNextButton"><button>Next</button></div></div></ytmusic-miniplayer>');
    const host = document.querySelector('ytmusic-player');
    const api = host.firstChild;
    window.pos = 8;
    window.playing = true;
    window.items = ['bbbbbbbbbbb', song, 'ccccccccccc'].map((videoId, index) =>
      ({ playlistPanelVideoRenderer: { selected: index === 1, videoId } }));
    window.row = index => items[index].playlistPanelVideoRenderer;
    window.config = {};
    window.model = { player: { adPlaying: false, playerResponse: { playabilityStatus: { transportControlsConfig: config } } },
      castStatus: { castConnectionData: { castConnectionState: 'DISCONNECTED' } },
      queue: { items, repeatMode: 'NONE', shuffleEnabled: false } };
    const store = host.store = { getState: () => model };
    window.shortcuts = new Map([
      ['shift+p', () => {
        log.push('previous');
        if (pos > 5) { pos = 0; return; }
        row(1).selected = false;
        row(0).selected = true;
        song = row(0).videoId;
      }],
      ['r', () => {
        log.push('repeat');
        model.queue.repeatMode = ({ NONE: 'ALL', ALL: 'ONE', ONE: 'NONE' })[model.queue.repeatMode];
      }],
      ['s', () => { log.push('shuffle'); model.queue.shuffleEnabled = !model.queue.shuffleEnabled; }],
    ]);
    window.queue = { store, getItems: () => items, getCurrentItemIndex: () => items.findIndex((_, i) => row(i).selected),
      JSC$123_shortcutManager: { keyCombinationHandlers: shortcuts } };
    host.playerController = { queue, store, playerApi: host.playerApi = api };
    Object.assign(api, { getVideoData: () => ({ video_id: song }), getCurrentTime: () => pos, isReady: () => true,
      getPlayerState: () => playing ? 1 : 2, playVideo() { log.push('play'); playing = true; } });
    Object.defineProperties(api.firstChild, { readyState: { value: 4 }, paused: { get: () => !playing } });
    window.sendCompact = type => run({ type, expiresAt: Date.now() + 500 });
    window.available = async () => {
      const { controls } = await run({ type: 'inspect' });
      return ['prev', 'repeat', 'shuffle'].map(k => controls[k] === 'enabled');
    };
  }, classic);
}

test('folded queue diagnostics distinguish disabled buttons from disabled containers', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(800);
  for (const type of ['repeat', 'shuffle']) {
    const results = await page.evaluate(async type => {
      const direct = bar.querySelector('.wide.' + type);
      const container = document.createElement('div');
      direct.before(container);
      container.append(direct);
      const results = [];
      for (const element of [direct, container, openerButton, menu, menu.querySelector('#expand-' + type)]) {
        element.setAttribute('aria-disabled', 'true');
        const { reason, diagnostic } = await run({ type });
        results.push([reason, diagnostic?.button, diagnostic?.disabledBy]);
        element.removeAttribute('aria-disabled');
      }
      return results;
    }, type);
    assert.deepEqual(results, ['button', 'ancestor', 'button', 'ancestor', 'button']
      .map(source => [type + '-unavailable', 'disabled', source]));
  }
  assert.deepEqual(await logs(), []);
});

test('a folded classic menu that never paints uses the verified queue without opening it', async t => {
  const { page, logs } = await openPlayer(t);
  await installCompactQueue(page, true);
  const result = await page.evaluate(async () => {
    const bar = document.querySelector('ytmusic-player-bar');
    const group = bar.querySelector('#right-controls');
    group.style.display = 'block';
    const direct = group.querySelectorAll(':scope > yt-icon-button');
    document.querySelector('style').textContent += '#right-controls > yt-icon-button {display:none}';
    const menu = group.querySelector('#expanding-menu');
    menu.style.display = 'none';
    group.querySelector('.expand-button').onclick = () => log.push('open');
    bar.queue = queue;
    bar.repeatMode = 'NONE';
    bar.shuffleOn = false;
    const events = [];
    for (const type of ['repeat', 'shuffle']) {
      const result = await sendCompact(type);
      events.push([result.ok, model.queue.repeatMode, model.queue.shuffleEnabled]);
    }
    // The queue can advance while the hidden bar is still showing its old mode.
    events.push([(await run({ type: 'state' })).repeatMode, (await run({ type: 'state' })).shuffleEnabled]);
    menu.querySelector('#expand-repeat').disabled = true;
    direct[1].disabled = true;
    events.push([(await sendCompact('repeat')).ok, (await sendCompact('shuffle')).ok]);
    return events;
  });
  assert.deepEqual(result, [[true, 'ALL', false], [true, 'ALL', true], ['ALL', true], [false, false]]);
  assert.deepEqual(await logs(), ['repeat', 'shuffle']);
});

test('an owned queue can confirm a mini command before the button repaints, only on the original player', async t => {
  const { page, logs } = await openPlayer(t);
  await installCompactQueue(page);
  const outcomes = await page.evaluate(async () => {
    const bar = document.querySelector('ytmusic-miniplayer');
    bar.insertAdjacentHTML('beforeend', '<div class="ytmusicPlayerControlsShuffleButton"><button aria-pressed="false">Shuffle</button></div>');
    const button = bar.querySelector('.ytmusicPlayerControlsShuffleButton button');
    const host = document.querySelector('ytmusic-player');
    button.onclick = () => { log.push('shuffle'); model.queue.shuffleEnabled = true; };
    const first = await sendCompact('shuffle');
    const second = await sendCompact('shuffle');
    model.queue.shuffleEnabled = false;
    button.onclick = () => {
      log.push('replace');
      host.playerController.queue = { ...queue };
      model.queue.shuffleEnabled = true;
      button.ariaPressed = 'true';
    };
    const replaced = await sendCompact('shuffle');
    return [first.ok, second.ok, replaced.ok];
  });
  assert.deepEqual(outcomes, [true, false, false]);
  assert.deepEqual(await logs(), ['shuffle', 'replace']);
});

test('a mini Shuffle can reorder the original queue without enabling shuffle mode', async t => {
  const { page, logs } = await openPlayer(t);
  await installCompactQueue(page);
  const results = await page.evaluate(async () => {
    const bar = document.querySelector('ytmusic-miniplayer');
    bar.insertAdjacentHTML('beforeend', '<div class="ytmusicPlayerControlsShuffleButton"><button aria-pressed="false">Shuffle</button></div>');
    const button = bar.querySelector('.ytmusicPlayerControlsShuffleButton button');
    const host = document.querySelector('ytmusic-player');
    const results = [];
    for (const change of ['reorder', 'replace-item', 'replace-queue']) {
      button.onclick = () => {
        log.push(change);
        if (change === 'replace-queue') host.playerController.queue = { ...queue };
        if (change === 'replace-item') row(0).videoId = 'ddddddddddd';
        items.reverse();
      };
      const result = await sendCompact('shuffle');
      results.push([result.ok, result.queueReordered, model.queue.shuffleEnabled]);
    }
    return results;
  });
  assert.deepEqual(results, [[true, true, false], [false, undefined, false], [false, undefined, false]]);
  assert.deepEqual(await logs(), ['reorder', 'replace-item', 'replace-queue']);
});

test('a throttled confirmation timer gets a final observation within the command deadline', async t => {
  const { page, logs } = await openPlayer(t);
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 30000);
  for (const elapsed of [1300, 3000]) {
    await page.evaluate(() => {
      window.outcome = null;
      bar.shuffleOn = false;
      bar.querySelector('.wide.shuffle').onclick = () => {
        log.push('shuffle');
        setTimeout(() => { bar.shuffleOn = true; }, 20);
      };
      run({ type: 'shuffle', expiresAt: Date.now() + 3000 }).then(result => { window.outcome = result; });
    });
    await page.clock.runFor(20);
    assert.deepEqual(await page.evaluate(() => [bar.shuffleOn, outcome]), [true, null]);
    // Wake the pending observation once, after its soft budget or at expiry.
    await page.clock.fastForward(elapsed - 20);
    assert.deepEqual(await page.evaluate(() => outcome),
      elapsed < 3000 ? { ok: true } : { ok: false, reason: 'command-timeout' });
    assert.deepEqual(await logs(), ['shuffle']);
  }
});

for (const classic of [true, false]) test('compact ' + (classic ? 'classic' : 'mini') +
    ' uses the owning Music commands for restart, previous and queue modes', async t => {
  const { page, width, logs } = await openPlayer(t);
  await width(540);
  await installCompactQueue(page, classic);
  assert.deepEqual(await page.evaluate(() => available()), [true, true, true]);
  assert.deepEqual(await logs(), []);
  const result = await page.evaluate(async () => {
    const modes = [];
    for (const type of ['repeat', 'repeat', 'repeat', 'shuffle', 'shuffle', 'prev', 'prev']) {
      if (!(await sendCompact(type)).ok) throw Error(type);
      const state = await run({ type: 'state' });
      modes.push(type === 'repeat' ? state.repeatMode : type === 'shuffle' ? state.shuffleEnabled : [pos, song]);
    }
    const boundary = await sendCompact('prev');
    return [modes, await available(), boundary.ok, !!boundary.retry];
  });
  assert.deepEqual(result, [['ALL', 'ONE', 'NONE', true, false, [0, 'aaaaaaaaaaa'], [0, 'bbbbbbbbbbb']], [false, true, true], false, false]);
  assert.deepEqual(await logs(), ['repeat', 'repeat', 'repeat', 'shuffle', 'shuffle', 'previous', 'previous']);
});

test('compact shortcuts require matching queue, media, local playback and enabled site actions', async t => {
  const { page, logs } = await openPlayer(t);
  await installCompactQueue(page);
  const checks = await page.evaluate(async () => {
    if (read().controlIssues.like !== 'hidden' || read().controlIssues.dislike !== 'hidden') throw Error('missing resize guidance');
    const states = [];
    async function block(object, key, value) {
      const previous = object[key];
      object[key] = value;
      states.push(await available());
      for (const type of ['repeat', 'shuffle', 'prev']) await sendCompact(type);
      object[key] = previous;
      if (previous === undefined) delete object[key];
    }
    await block(row(1), 'videoId', 'xxxxxxxxxxx');
    await block(row(2), 'selected', true);
    await block(queue, 'store', {});
    await block(queue, 'shortcutManager', queue.JSC$123_shortcutManager);
    await block(model.player, 'adPlaying', true);
    await block(model.castStatus.castConnectionData, 'castConnectionState', 'CONNECTED');
    await block(config, 'seekBackwardStatus', { replaceDefault: true });
    await block(document.querySelector('button'), 'disabled', true);
    config.loopStatus = config.shuffleStatus = { disabled: true };
    states.push(await available());
    delete config.loopStatus;
    delete config.shuffleStatus;
    document.querySelector('ytmusic-miniplayer').insertAdjacentHTML('beforeend',
      '<div class="ytmusicPlayerControlsRepeatButton"><button disabled></button></div>' +
      '<div class="ytmusicPlayerControlsShuffleButton"><button hidden></button></div>' +
      '<div class="ytmusicPlayerControlsPreviousButton"><button disabled></button></div>');
    states.push(await available());
    return states;
  });
  const blocked = [false, false, false];
  assert.deepEqual(checks, [...Array(8).fill(blocked), [true, false, false], blocked]);
  assert.deepEqual(await logs(), []);
});

test('a compact Previous never primes a paused track or retries an ignored shortcut', async t => {
  const { page, logs } = await openPlayer(t);
  await installCompactQueue(page);
  const result = await page.evaluate(async () => {
    playing = false;
    const previous = shortcuts.get('shift+p');
    shortcuts.set('shift+p', () => log.push('ignored'));
    const first = await sendCompact('prev');
    shortcuts.set('shift+p', previous);
    const second = await sendCompact('prev');
    playing = false;
    shortcuts.set('shift+p', () => { song = row(2).videoId; });
    const unexpected = await sendCompact('prev');
    return [first.ok, first.retry, second.ok, unexpected.reason];
  });
  assert.deepEqual(result, [false, undefined, true, 'player-changed']);
  assert.deepEqual(await logs(), ['ignored', 'previous', 'play']);
});

for (const mini of [true, false]) test('CSS-folded ratings on the ' + (mini ? 'mini' : 'classic') +
    ' bar require a complete enabled pair and a confirmed result', async t => {
  const { page, width } = await openPlayer(t);
  await width(750);
  const results = await page.evaluate(async mini => {
    document.body.innerHTML = '<div id="movie_player"></div>' + (mini ?
      '<style>.ytMusicMiniPlayerActionBar {display:none}</style><ytmusic-miniplayer slot="player-bar">' +
      '<span class="ytmusicTrackInfoTitle">Song</span><div class="ytmusicPlayerControlsPlayPauseButton"><button>Play</button></div>' +
      '<yt-video-action-bar-view-model class="ytMusicMiniPlayerActionBar">' +
      '<like-button-view-model><button aria-pressed="false">Like</button></like-button-view-model>' +
      '<dislike-button-view-model><button aria-pressed="false">Dislike</button></dislike-button-view-model>' +
      '</yt-video-action-bar-view-model></ytmusic-miniplayer>' :
      '<ytmusic-player-bar><span class="title">Song</span><button class="play-pause-button">Play</button>' +
      '<ytmusic-like-button-renderer class="thumbs" id="like-button-renderer" like-status="INDIFFERENT">' +
      '<div id="button-shape-like"><button>Like</button></div><div id="button-shape-dislike"><button>Dislike</button></div>' +
      '</ytmusic-like-button-renderer></ytmusic-player-bar>');
    const owner = document.querySelector('.thumbs, .ytMusicMiniPlayerActionBar');
    const [like, dislike] = owner.querySelectorAll('button');
    const api = document.querySelector('#movie_player');
    Object.assign(api, { getPlayerState: () => 2, getVideoData: () => ({ video_id: song, title: 'Song' }) });
    const metadata = MusicDeckContentMetadata.create({ window, document, navigator, location });
    const command = MusicDeckContentCommands.create({ metadata, isActive: () => true, scheduleSync() {},
      chrome: { runtime: { sendMessage: msg => run({ type: msg.type === 'player-rating' ? msg.command : 'rating-result',
        identity: msg }) } } });
    const rate = type => command({ type, playerTrackId: song, trackKey: JSON.stringify(['Song', '']), expiresAt: Date.now() + 300 });
    for (const button of [like, dislike]) button.onclick = () => {
      log.push(button.textContent);
      const status = button.textContent.toUpperCase();
      const pressed = read().rating !== status;
      if (mini) button.ariaPressed = String(pressed);
      else owner.setAttribute('like-status', pressed ? status : 'INDIFFERENT');
    };
    const votes = [];
    for (const type of ['like', 'like', 'dislike', 'dislike']) {
      const result = await rate(type);
      votes.push([result.ok, read().rating]);
    }
    const blocked = [];
    const check = async () => {
      const info = await run({ type: 'inspect' });
      blocked.push([read().rating, info.controls.like === 'enabled', (await rate('like')).ok]);
    };
    dislike.disabled = true;
    await check();
    dislike.disabled = false;
    owner.hidden = true;
    await check();
    owner.hidden = false;
    owner.setAttribute('aria-hidden', 'true');
    await check();
    owner.removeAttribute('aria-hidden');
    owner.data = { target: { videoId: 'bbbbbbbbbbb' } };
    const conflict = await rate('like');
    delete owner.data;
    like.onclick = () => log.push('unchanged');
    const ignored = await rate('like');
    dislike.remove();
    await check();
    return { votes, blocked, conflict: conflict.reason, ignored: ignored.reason, log };
  }, mini);
  assert.deepEqual(results.votes, ['LIKE', 'INDIFFERENT', 'DISLIKE', 'INDIFFERENT'].map(r => [true, r]));
  assert.deepEqual(results.blocked, Array(4).fill([null, false, false]));
  assert.equal(results.conflict, 'player-changed');
  assert.equal(results.ignored, 'playback-unconfirmed');
  assert.deepEqual(results.log, ['Like', 'Like', 'Dislike', 'Dislike', 'unchanged']);
});

async function classicRatingPlayer(t) {
  const { page } = await openPlayer(t);
  await page.addScriptTag({ path: resolve(process.env.MDB_TEST_EXTENSION || 'chrome-extension', 'background/message-router.js') });
  await page.evaluate(() => {
    document.body.innerHTML = '<ytmusic-app><ytmusic-player-bar id="bar"><span class="title">Song</span>' +
      '<button class="play-pause-button">Play</button>' +
      '<ytmusic-like-button-renderer id="like-button-renderer" class="thumbs" like-status="INDIFFERENT">' +
      '<yt-button-shape id="button-shape-like" class="like"></yt-button-shape>' +
      '<yt-button-shape id="button-shape-dislike" class="dislike"></yt-button-shape>' +
      '</ytmusic-like-button-renderer></ytmusic-player-bar></ytmusic-app>';
    window.renderer = bar.querySelector('.thumbs');
    window.model = { target: { videoId: song }, likeStatus: 'INDIFFERENT',
      serviceEndpoints: ['LIKE', 'DISLIKE', 'INDIFFERENT'].map(status => ({ likeEndpoint: { status, target: { videoId: song } } })) };
    window.store = { likeStatus: { videos: {} }, player: { playerResponse: { videoDetails: { videoId: song } } },
      playerPage: { playerOverlay: { playerOverlayRenderer: { actions: [{ likeButtonRenderer: model }] } } } };
    document.querySelector('ytmusic-app').store = { getState: () => store };
    bar.polymerController = { likeButtonRenderer: model };
    bar.playerApi = { getVideoData: () => ({ video_id: song, title: 'Song' }), getPlayerState: () => 2 };
    renderer.onclick = () => log.push('unexpected click');
    renderer.polymerController = { data: model, likeStatus: model.likeStatus, updateLikeStatus(action) {
      log.push(action);
      const next = this.likeStatus === action ? 'INDIFFERENT' : action;
      store.likeStatus.videos[song] = this.likeStatus = next;
      renderer.setAttribute('like-status', next);
    } };
    const metadata = MusicDeckContentMetadata.create({ window, document, navigator, location });
    const router = MusicDeckMessageRouter.create({ players: {}, client: { blocked: () => false }, pageControls: MusicDeckPageControls,
      chrome: { scripting: { executeScript: async ({ func, args }) => [{ result: await func(...args) }] } } });
    const sendMessage = msg => new Promise(resolve => router.onMessage(msg, { tab: { id: 1 }, frameId: 0, url: location.href }, resolve));
    const command = MusicDeckContentCommands.create({ metadata, chrome: { runtime: { sendMessage } }, isActive: () => true, scheduleSync() {} });
    window.rate = type => command({ type, playerTrackId: song, trackKey: JSON.stringify(['Song', '']), expiresAt: Date.now() + 350 });
    const memory = MusicDeckTrackMemory.create();
    window.live = async (snapshot = read()) => memory.observe(1, 'page', snapshot, memory.begin(), await run({ type: 'state' }));
  });
  return page;
}

test('classic shortcuts work without buttons only after both worlds agree, and never replay an uncertain vote', async t => {
  const page = await classicRatingPlayer(t);
  const rows = await page.evaluate(async () => {
    const votes = [];
    for (const type of ['like', 'like', 'dislike', 'dislike']) {
      const snapshot = read();
      const result = await rate(type);
      const fresh = await live();
      const stale = await live(snapshot);
      votes.push([result.ok, fresh.rating, fresh.controlIssues?.like, stale.rating, stale.controlIssues.like,
        'rendererRating' in fresh || 'handlerRating' in fresh]);
    }
    renderer.polymerController.updateLikeStatus = () => log.push('ignored');
    const ignored = await rate('like');
    return { votes, reason: ignored.reason, log };
  });
  assert.deepEqual(rows.votes, ['LIKE', 'INDIFFERENT', 'DISLIKE', 'INDIFFERENT'].map(status =>
    [true, status, undefined, null, 'missing', false]));
  assert.equal(rows.reason, 'playback-unconfirmed');
  assert.deepEqual(rows.log, ['LIKE', 'LIKE', 'DISLIKE', 'DISLIKE', 'ignored']);
});

test('a distinct rating ID requires the current watch page, overlay and all three actions', async t => {
  const page = await classicRatingPlayer(t);
  const result = await page.evaluate(async () => {
    const ratingId = 'bbbbbbbbbbb';
    const owner = renderer.polymerController;
    for (const shape of renderer.querySelectorAll('yt-button-shape')) shape.innerHTML = '<button>Vote</button>';
    model.target.videoId = ratingId;
    for (const { likeEndpoint } of model.serviceEndpoints) likeEndpoint.target.videoId = ratingId;
    const details = { videoId: song, title: 'Song' };
    bar.playerApi.getPlayerResponse = () => ({ videoDetails: details });
    store.player.playerResponse.videoDetails = details;
    const watch = { videoId: song };
    const overlay = store.playerPage.playerOverlay.playerOverlayRenderer.actions[0];
    const rejected = [(await rate('like')).reason];
    store.playerPage.playerPageWatchNextResponse = { currentVideoEndpoint: { watchEndpoint: watch } };
    for (const [object, key, stale] of [[watch, 'videoId', ratingId], [overlay, 'likeButtonRenderer', { ...model }],
      [model.serviceEndpoints[2].likeEndpoint.target, 'videoId', song], [details, 'videoId', ratingId]]) {
      const original = object[key];
      object[key] = stale;
      rejected.push((await rate('like')).reason);
      object[key] = original;
    }
    owner.updateLikeStatus = action => {
      log.push(action);
      const next = owner.likeStatus === action ? 'INDIFFERENT' : action;
      store.likeStatus.videos[ratingId] = owner.likeStatus = next;
      renderer.setAttribute('like-status', next);
      if (next === 'DISLIKE') song = 'ccccccccccc';
    };
    const votes = [];
    for (const kind of ['like', 'like', 'dislike']) votes.push((await rate(kind)).ok);
    return { rejected, votes, log };
  });
  assert.deepEqual(result.rejected, Array(5).fill('player-changed'));
  assert.deepEqual(result.votes, [true, true, true]);
  assert.deepEqual(result.log, ['LIKE', 'LIKE', 'DISLIKE']);
});

test('classic handler rejects a partial pair, locks, stale owners, login prompts and inconsistent commands', async t => {
  const page = await classicRatingPlayer(t);
  const result = await page.evaluate(async () => {
    const check = async (change, undo) => {
      change();
      if ((await live()).rating || (await run({ type: 'inspect' })).controls.like === 'enabled' ||
          (await rate('like')).ok) throw Error(String(change));
      undo();
    };
    const owner = renderer.polymerController;
    const other = 'bbbbbbbbbbb';
    const shape = renderer.querySelector('.like');
    await check(() => shape.hidden = true, () => shape.hidden = false);
    await check(() => renderer.inert = true, () => renderer.inert = false);
    await check(() => shape.innerHTML = '<button disabled></button>', () => shape.replaceChildren());
    await check(() => bar.append(renderer.cloneNode(true)), () => bar.lastElementChild.remove());
    await check(() => model.likeCommand = {}, () => delete model.likeCommand);
    await check(() => bar.polymerController.likeButtonRenderer = {}, () => bar.polymerController.likeButtonRenderer = model);
    await check(() => owner.likeStatus = 'LIKE', () => owner.likeStatus = 'INDIFFERENT');
    const undo = model.serviceEndpoints[2].likeEndpoint;
    await check(() => undo.target.videoId = other, () => undo.target.videoId = song);
    await check(() => undo.status = 'LIKE', () => undo.status = 'INDIFFERENT');
    await check(() => model.target.videoId = other, () => model.target.videoId = song);
    const handler = owner.updateLikeStatus;
    await check(() => delete owner.updateLikeStatus, () => owner.updateLikeStatus = handler);
    shape.innerHTML = '<button>Like</button>';
    model.target.videoId = other;
    return [(await rate('like')).reason, log];
  });
  assert.deepEqual(result, ['player-changed', []]);
});

test('an immediate skip needs a new Dislike recorded against the original ID', async t => {
  const page = await classicRatingPlayer(t);
  const result = await page.evaluate(async () => {
    const votes = [];
    for (const original of [false, true]) {
      song = 'aaaaaaaaaaa';
      bar.querySelector('.title').textContent = 'Song';
      renderer.setAttribute('like-status', 'INDIFFERENT');
      renderer.polymerController.updateLikeStatus = action => {
        log.push(action);
        store.likeStatus.videos[original ? song : 'bbbbbbbbbbb'] = action;
        song = 'bbbbbbbbbbb';
        bar.querySelector('.title').textContent = 'Next';
        renderer.setAttribute('like-status', action);
      };
      const response = await rate('dislike');
      votes.push(response.ok || response.reason);
    }
    return { votes, log };
  });
  assert.deepEqual(result, { votes: ['player-changed', true], log: ['DISLIKE', 'DISLIKE'] });
});

test('a classic handler failure cannot trigger the visible button as a second input', async t => {
  const page = await classicRatingPlayer(t);
  const result = await page.evaluate(async () => {
    for (const shape of renderer.querySelectorAll('yt-button-shape')) shape.innerHTML = '<button></button>';
    renderer.polymerController.updateLikeStatus = action => {
      log.push(action);
      throw Error('delivery uncertain');
    };
    const response = await rate('like');
    return [response.reason, response.retry, log];
  });
  assert.deepEqual(result, ['playback-unconfirmed', undefined, ['LIKE']]);
});

test('folded classic volume uses the controller through the content command and honors explicit locks', async t => {
  const { page } = await openPlayer(t);
  await installCompactQueue(page, true);
  const results = await page.evaluate(async () => {
    const group = document.querySelector('#right-controls');
    group.insertAdjacentHTML('beforeend', '<button class="volume"></button><div id="volume-slider"></div>');
    const host = document.querySelector('ytmusic-player');
    const api = host.firstChild, media = api.firstChild;
    Object.assign(model.player, { muted: false, volume: 19 });
    media.volume = 0.04;
    Object.assign(api, { getVolume: () => Math.round(media.volume * 100), isMuted: () => media.muted });
    host.playerController.updateVolume = (value, muted = false) => {
      log.push([value, muted]);
      model.player.muted = media.muted = muted;
      if (!muted) model.player.volume = value;
      media.volume = value === 19 ? 0.04 : 0.06;
    };
    const metadata = MusicDeckContentMetadata.create({ window, document, navigator, location });
    const command = MusicDeckContentCommands.create({ metadata, isActive: () => true, scheduleSync() {},
      chrome: { runtime: { sendMessage: request => run({ ...request, type: request.command }) } } });
    const statuses = [];
    for (const [type, amount] of [['mute'], ['mute'], ['volume_delta', 4], ['volume_set', 19]]) {
      const result = await command({ type, amount });
      statuses.push([result.ok, (await run({ type: 'state' })).volume, media.volume]);
    }
    group.querySelector('.volume').disabled = true;
    const locked = await command({ type: 'volume_delta', amount: 4 });
    return { statuses, locked: locked.ok, log };
  });
  assert.deepEqual(results.statuses, [[true, 0, 0.04], [true, 19, 0.04], [true, 23, 0.06], [true, 19, 0.04]]);
  assert.equal(results.locked, false);
  assert.deepEqual(results.log, [[19, true], [19, false], [23, false], [19, false]]);
});

test('playlist inspection distinguishes Save from queue and only counts visible chooser evidence', async t => {
  const { page } = await openPlayer(t);
  const snapshot = () => page.evaluate(async () => (await run({ type: 'inspect', inspectPlaylist: true })).playlist);
  await page.evaluate(() => {
    window.clicks = 0;
    document.addEventListener('click', () => clicks++, true);
    bar.insertAdjacentHTML('beforeend', '<ytmusic-menu-renderer class="menu"><button>Menu</button></ytmusic-menu-renderer>');
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-menu-popup-renderer id="actions">
        <ytmusic-menu-service-item-renderer>현재 재생목록에 추가</ytmusic-menu-service-item-renderer>
        <ytmusic-menu-service-item-renderer hidden>재생목록에 저장</ytmusic-menu-service-item-renderer>
        <ytmusic-menu-service-item-renderer aria-disabled="true">Save to playlist</ytmusic-menu-service-item-renderer>
        <ytmusic-menu-service-item-renderer>재생목록에 저장 취소</ytmusic-menu-service-item-renderer>
      </ytmusic-menu-popup-renderer>
      <ytmusic-add-to-playlist-renderer id="chooser" hidden>
        <ytmusic-playlist-add-to-option-renderer playlist-id="private_a" aria-pressed="false">Private title</ytmusic-playlist-add-to-option-renderer>
        <ytmusic-playlist-add-to-option-renderer><a href="/playlist?list=private_b">Private title</a></ytmusic-playlist-add-to-option-renderer>
        <ytmusic-playlist-add-to-option-renderer data-playlist-id="private_a">Same ID</ytmusic-playlist-add-to-option-renderer>
        <ytmusic-playlist-add-to-option-renderer><a href="https://example.org/playlist?list=other">Outside</a></ytmusic-playlist-add-to-option-renderer>
        <ytmusic-playlist-add-to-option-renderer aria-hidden="true" aria-checked="true">Stale</ytmusic-playlist-add-to-option-renderer>
      </ytmusic-add-to-playlist-renderer>`);
  });
  assert.deepEqual(await snapshot(), { menuButton: 'enabled', menus: 1, dialogs: 0, saveItems: 0, queueItems: 1, saveTarget: 'unknown' });
  await page.evaluate(() => { actions.children[1].hidden = false; });
  assert.equal((await snapshot()).saveItems, 1);
  await page.evaluate(() => { actions.hidden = true; chooser.hidden = false; });
  assert.deepEqual(await snapshot(), { menuButton: 'enabled', menus: 0, dialogs: 1,
    options: 4, distinctIds: 2, selectionSignals: 1, modelIds: 0, listedOptions: null, linkedOptions: null,
    conflictingIds: 0, repeatedIds: 1, membershipSignals: 0 });
  await page.evaluate(() => document.body.append(chooser.cloneNode(true)));
  assert.deepEqual(await snapshot(), { menuButton: 'enabled', menus: 0, dialogs: 2 });
  assert.equal(await page.evaluate(async () => 'playlist' in await run({ type: 'state', inspectPlaylist: true })), false);
  assert.equal(await page.evaluate(async () => 'playlist' in await run({ type: 'inspect' })), false);
  assert.equal(await page.evaluate(() => clicks), 0);
});

test('playlist menu diagnostics check the navigation target against the current player without dispatch', async t => {
  const { page } = await openPlayer(t);
  const inspect = () => page.evaluate(async () => (await run({ type: 'inspect', inspectPlaylist: true })).playlist);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-menu-popup-renderer id="menuPopup">
        <ytmusic-menu-service-item-renderer>현재 재생목록에 추가</ytmusic-menu-service-item-renderer>
        <ytmusic-menu-navigation-item-renderer id="saveRow" aria-label="재생목록에 저장">
          <span class="text">재생목록에 저장</span>
        </ytmusic-menu-navigation-item-renderer>
      </ytmusic-menu-popup-renderer>`);
    saveRow.data = { navigationEndpoint: { addToPlaylistEndpoint: { videoId: song } } };
    saveRow.onclick = () => log.push('save');
  });
  assert.equal((await inspect()).saveTarget, 'match');
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await inspect()).saveTarget, 'different');
  await page.evaluate(() => { bar.playerApi.getPlayerResponse = () => ({ videoDetails: { videoId: 'aaaaaaaaaaa' } }); });
  assert.equal((await inspect()).saveTarget, 'unknown');
  await page.evaluate(() => { menuPopup.append(saveRow.cloneNode(true)); });
  assert.equal((await inspect()).saveTarget, 'ambiguous');
  assert.deepEqual(await page.evaluate(() => log), []);
});

test('playlist diagnostics distinguish same-name rows, repeated IDs and conflicting sources', async t => {
  const { page } = await openPlayer(t);
  const inspect = () => page.evaluate(async () => (await run({ type: 'inspect', inspectPlaylist: true })).playlist);
  await page.evaluate(() => {
    const chooser = document.createElement('ytmusic-add-to-playlist-renderer');
    const playlists = [];
    for (const playlistId of ['PL_private_a', 'PL_private_b', 'LM']) {
      const row = document.createElement('ytmusic-playlist-add-to-option-renderer');
      row.innerHTML = '<button aria-label="private">Same name</button>';
      const data = { playlistId };
      row.polymerController = { data };
      playlists.push({ playlistAddToOptionRenderer: data });
      chooser.append(row);
    }
    chooser.data = { playlists };
    document.body.append(chooser);
    window.choices = chooser.children;
    history.replaceState(null, '', '/playlist?list=PL_private_a');
  });
  const initial = await inspect();
  assert.equal(initial.distinctIds, 3);
  assert.equal(initial.modelIds, 3);
  assert.equal(initial.linkedOptions, 3);
  assert.equal(initial.pageLinked, true);
  assert.equal(initial.listedOptions, 3);
  assert.equal(initial.membershipSignals, 0);
  assert.equal(initial.selectionSignals, 0);
  assert.doesNotMatch(JSON.stringify(initial), /private|Same name|LM/);
  await page.evaluate(() => {
    choices[0].parentElement.data.playlists.reverse();
    choices[1].querySelector('button').textContent = 'Renamed';
    choices[2].hidden = true;
  });
  const partial = await inspect();
  assert.equal(partial.listedOptions, 3);
  assert.equal(partial.options, 2);
  assert.equal(partial.linkedOptions, 2);
  assert.equal(partial.pageLinked, true);
  await page.evaluate(() => {
    choices[2].hidden = false;
    choices[0].polymerController.data.containsSelectedVideos = 'ALL';
    choices[1].polymerController.data.playlistId = 'PL_private_a';
    choices[2].dataset.playlistId = 'other';
    choices[0].parentElement.prepend(choices[2]);
  });
  const changed = await inspect();
  assert.equal(changed.modelIds, 3);
  assert.equal(changed.distinctIds, 1);
  assert.equal(changed.repeatedIds, 1);
  assert.equal(changed.conflictingIds, 1);
  assert.equal(changed.membershipSignals, 1);
  assert.equal(changed.linkedOptions, 0);
  assert.equal(changed.pageLinked, false);
  await page.evaluate(() => { history.replaceState(null, '', '/playlist?list=PL_private_a&list=PL_private_b'); });
  assert.equal((await inspect()).pageLinked, undefined);
  await page.evaluate(() => { choices[0].parentElement.hidden = true; });
  assert.deepEqual(await inspect(), { menuButton: 'missing', menus: 0, dialogs: 0 });
});

test('playlist page diagnostics count repeated video IDs without inferring absence from partial rows', async t => {
  const { page } = await openPlayer(t);
  const inspect = () => page.evaluate(async () => (await run({ type: 'inspect', inspectPlaylist: true })).playlist);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_private');
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-playlist-shelf-renderer id="shelf">
        <ytmusic-responsive-list-item-renderer><a href="/watch?v=aaaaaaaaaaa&list=PL_private">First</a></ytmusic-responsive-list-item-renderer>
        <ytmusic-responsive-list-item-renderer>Second</ytmusic-responsive-list-item-renderer>
        <ytmusic-responsive-list-item-renderer><a href="/watch?v=aaaaaaaaaaa">Conflict</a></ytmusic-responsive-list-item-renderer>
        <ytmusic-responsive-list-item-renderer><a href="https://example.org/watch?v=aaaaaaaaaaa">Outside</a></ytmusic-responsive-list-item-renderer>
        <ytmusic-responsive-list-item-renderer hidden><a href="/watch?v=aaaaaaaaaaa">Hidden</a></ytmusic-responsive-list-item-renderer>
      </ytmusic-playlist-shelf-renderer>
      <ytmusic-shelf-renderer><ytmusic-responsive-list-item-renderer><a href="/watch?v=aaaaaaaaaaa">Suggested</a></ytmusic-responsive-list-item-renderer></ytmusic-shelf-renderer>`);
    shelf.data = { playlistId: 'PL_private' };
    shelf.children[1].polymerController = { data: { playlistItemData: { videoId: song } } };
    shelf.children[2].data = { playlistItemData: { videoId: 'bbbbbbbbbbb' } };
  });
  const initial = await inspect();
  assert.equal(initial.trackRows, 4);
  assert.equal(initial.identifiedTracks, 2);
  assert.equal(initial.repeatedTrackIds, 1);
  assert.equal(initial.currentTrackMatches, 2);
  assert.equal(initial.coverage, 'unknown');
  assert.equal(initial.modelTrackMatches, null);
  assert.doesNotMatch(JSON.stringify(initial), /private|aaaaaaaaaaa|bbbbbbbbbbb|First/);
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await inspect()).currentTrackMatches, 0);
  await page.evaluate(() => { song = ''; });
  assert.equal((await inspect()).currentTrackMatches, null);
  assert.equal((await inspect()).repeatedTrackIds, 1);
  await page.evaluate(() => { history.replaceState(null, '', '/playlist?list=PL_other'); });
  assert.equal((await inspect()).trackRows, undefined);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_private');
    document.body.append(shelf.cloneNode(true));
  });
  assert.equal((await inspect()).trackRows, undefined);
});

test('playlist coverage follows pagination and finds the current song in the final batch', async t => {
  const { page } = await openPlayer(t);
  const inspect = () => page.evaluate(async () => (await run({ type: 'inspect', inspectPlaylist: true })).playlist);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_paged');
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer id="heading"><span class="second-subtitle">조회수 123회 • 트랙 268개 • 12시간</span></ytmusic-responsive-header-renderer>
      <ytmusic-playlist-shelf-renderer id="shelf"></ytmusic-playlist-shelf-renderer>`);
    window.populate = (loaded, rendered) => {
      const contents = Array.from({ length: loaded }, (_, index) => ({
        musicResponsiveListItemRenderer: { playlistItemData: { videoId: index === 267 ? song : String(index).padStart(11, '0') } },
      }));
      shelf.replaceChildren();
      for (const entry of contents.slice(0, rendered)) {
        const row = document.createElement('ytmusic-responsive-list-item-renderer');
        row.data = entry.musicResponsiveListItemRenderer;
        row.textContent = 'Same name';
        shelf.append(row);
      }
      if (loaded < 268) contents.push({ continuationItemRenderer: { token: 'secret' } });
      shelf.data = { playlistId: 'PL_paged', contents };
    };
    populate(100, 100);
  });
  for (const size of [100, 200]) {
    if (size === 200) await page.evaluate(() => populate(200, 200));
    const partial = await inspect();
    assert.equal(partial.coverage, 'partial');
    assert.equal(partial.declaredTracks, 268);
    assert.equal(partial.modelTracks, size);
    assert.equal(partial.hasContinuation, true);
    assert.equal(partial.modelTrackMatches, 0);
    assert.doesNotMatch(JSON.stringify(partial), /secret|PL_paged|Same name/);
  }
  await page.evaluate(() => populate(268, 200));
  const pending = await inspect();
  assert.equal(pending.currentTrackMatches, 0);
  assert.equal(pending.modelTrackMatches, 1);
  assert.equal(pending.hasContinuation, false);
  assert.equal(pending.coverage, 'partial');
  await page.evaluate(() => populate(268, 268));
  const end = await inspect();
  assert.equal(end.currentTrackMatches, 1);
  assert.equal(end.coverage, 'aligned');
  await page.evaluate(() => { shelf.data.contents.reverse(); });
  assert.equal((await inspect()).coverage, 'unknown');
  await page.evaluate(() => {
    shelf.data.contents.reverse();
    shelf.data.contents[1].musicResponsiveListItemRenderer.playlistItemData.videoId = 'bad';
  });
  assert.equal((await inspect()).coverage, 'unknown');
  await page.evaluate(() => {
    populate(268, 268);
    heading.firstElementChild.textContent = '268 songs • 12 hours';
    shelf.data.continuations = [{}];
  });
  assert.equal((await inspect()).coverage, 'partial');
  await page.evaluate(() => { delete shelf.data.continuations; });
  assert.equal((await inspect()).coverage, 'aligned');
  await page.evaluate(() => { delete shelf.data.playlistId; });
  assert.equal((await inspect()).coverage, 'unknown');
  await page.evaluate(() => { populate(268, 268); heading.firstElementChild.textContent = 'about 268'; });
  assert.equal((await inspect()).coverage, 'unknown');
  await page.evaluate(() => { heading.firstElementChild.textContent = '트랙 268개 • 트랙 300개'; });
  assert.equal((await inspect()).declaredTracks, null);
});

test('playlist inspection measures a large shelf and drops incomplete counts when interrupted', async t => {
  const { page } = await openPlayer(t);
  const inspect = () => page.evaluate(async () => (await run({ type: 'inspect', inspectPlaylist: true })).playlist);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_large');
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span class="second-subtitle">5,000 songs</span></ytmusic-responsive-header-renderer>
      <ytmusic-playlist-shelf-renderer id="shelf"></ytmusic-playlist-shelf-renderer>`);
    const contents = Array.from({ length: 5000 }, (_, index) => {
      const videoId = index === 4999 ? song : String(index).padStart(11, '0');
      const row = document.createElement('ytmusic-responsive-list-item-renderer');
      row.innerHTML = '<a href="/watch?v=' + videoId + '">Song</a>';
      row.data = { playlistItemData: { videoId } };
      shelf.append(row);
      return { musicResponsiveListItemRenderer: row.data };
    });
    shelf.data = { playlistId: 'PL_large', contents };
    shelf.getBoundingClientRect();
    window.scrollTo(0, 100);
    window.before = scrollY;
  });
  const start = Date.now();
  const full = await inspect();
  t.diagnostic(`5,000 rows: ${Date.now() - start} ms including browser round trip`);
  assert.equal(full.coverage, 'aligned');
  assert.equal(full.currentTrackMatches, 1);
  assert.equal(full.modelTrackMatches, 1);
  assert.ok(Number.isInteger(full.scanMs));
  assert.equal(full.pageHidden, await page.evaluate(() => document.hidden));
  await page.evaluate(() => {
    const original = performance.now.bind(performance);
    let elapsed = 0;
    Object.defineProperty(performance, 'now', { configurable: true, value: () => original() + elapsed });
    const row = shelf.children[42];
    const data = row.data;
    Object.defineProperty(row, 'data', { get() { elapsed = 1500; return data; } });
    Object.defineProperty(shelf.lastElementChild, 'data', { get() { throw Error('inspection continued'); } });
  });
  const stopped = await inspect();
  assert.equal(stopped.scanStopped, 'timeout');
  assert.equal(stopped.coverage, 'unknown');
  assert.equal(stopped.currentTrackMatches, undefined);
  assert.equal(stopped.trackRows, undefined);
  await page.evaluate(() => {
    delete performance.now;
    shelf.append(shelf.firstElementChild.cloneNode(true));
  });
  const oversized = await inspect();
  assert.equal(oversized.scanStopped, 'size');
  assert.equal(oversized.currentTrackMatches, undefined);
  await page.evaluate(() => {
    shelf.lastElementChild.remove();
    shelf.data.contents.push(shelf.data.contents[0]);
  });
  assert.equal((await inspect()).scanStopped, 'size');
  assert.equal(await page.evaluate(() => before === scrollY), true);
});

test('compact playlist controls recognize the mirrored player and only its current-song menu', async t => {
  const { page, width } = await openPlayer(t);
  await width(501);
  await page.evaluate(installPlaylist);
  await page.evaluate(() => {
    const layout = document.createElement('ytmusic-app-layout');
    layout.innerHTML = `<ytmusic-player-page><div id="main-panel">
      <div id="movie_player"></div>
      <ytmusic-menu-renderer class="context-menu-button"><button id="fullMenu">Options</button></ytmusic-menu-renderer>
      <ytmusic-player-queue-item><ytmusic-menu-renderer class="menu"><button id="queueMenu">Queue</button></ytmusic-menu-renderer></ytmusic-player-queue-item>
    </div></ytmusic-player-page>`;
    document.body.append(layout);
    layout.append(bar);
    document.getElementById('movie_player').getVideoData = bar.playerApi.getVideoData;
    document.getElementById('movie_player').getPlayerState = bar.playerApi.getPlayerState;
    delete bar.playerApi;
    bar.setAttribute('is-mweb-player-bar-modernization-enabled', '');
    bar.insertAdjacentHTML('beforeend', '<button class="play-pause-button" id="play-pause-button-mweb">Play</button>');
    actionsMenu.style.display = 'none';
    const top = bar.cloneNode(true);
    top.id = 'top-player-bar';
    document.getElementById('main-panel').prepend(top);
    window.mirrorTitle = top.querySelector('.title');
    window.action = { videoId: song };
    fullMenu.parentElement.data = { items: [{ menuNavigationItemRenderer: {
      navigationEndpoint: { addToPlaylistEndpoint: action },
    } }] };
    fullMenu.onclick = () => { saveMenu.hidden = false; };
    queueMenu.onclick = () => presses.push('queue');
  });
  const send = () => page.evaluate(() => run({ type: 'playlist', mode: 'list', phase: 'prepare',
    nonce: 'compact', videoId: song, dispatchBy: Date.now() + 1500 }));
  assert.equal((await page.evaluate(() => read())).trackConfirmed, true);
  assert.equal((await send()).status, 'list');
  await page.evaluate(() => { action.videoId = 'bbbbbbbbbbb'; });
  assert.equal((await send()).reason, 'player-rejected');
  await page.evaluate(() => { action.videoId = song; mirrorTitle.textContent = 'Other'; });
  assert.equal((await send()).reason, 'player-changed');
  await page.evaluate(() => { mirrorTitle.textContent = 'Song'; fullMenu.disabled = true; });
  assert.equal((await send()).reason, 'player-rejected');
  await page.evaluate(() => {
    fullMenu.parentElement.hidden = true;
    const menu = bar.querySelector('ytmusic-menu-renderer.menu');
    const group = document.createElement('div');
    group.className = 'middle-controls-buttons';
    group.style.display = menu.style.display = 'none';
    menu.data = fullMenu.parentElement.data;
    menu.querySelector('button').style.display = '';
    group.append(menu);
    bar.append(group);
  });
  assert.equal((await send()).status, 'list');
  await page.evaluate(() => { bar.querySelector('.middle-controls-buttons').inert = true; });
  assert.equal((await send()).reason, 'player-rejected');
  assert.deepEqual(await page.evaluate(() => presses), []);
});

test('expanded mobile player uses its own confirmed song and menu when both bars are folded', async t => {
  const { page, width } = await openPlayer(t);
  await width(500);
  await page.evaluate(installPlaylist);
  await page.evaluate(() => {
    history.replaceState(null, '', '/watch?v=' + song);
    document.querySelector('ytmusic-player-bar').remove();
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-app-layout id="layout">
      <ytmusic-player-page><div id="main-panel">
        <div id="movie_player"></div>
        <div class="content-info-wrapper"><yt-formatted-string class="title" id="label">Song</yt-formatted-string></div>
        <ytmusic-menu-renderer class="context-menu-button"><button id="options">Menu</button></ytmusic-menu-renderer>
        <ytmusic-menu-renderer class="menu"><button id="unrelated">Queue menu</button></ytmusic-menu-renderer>
      </div></ytmusic-player-page></ytmusic-app-layout>`);
    movie_player.getVideoData = () => ({ video_id: song, title: 'Song' });
    delete bar.playerApi;
    movie_player.getPlayerState = () => 2;
    bar.style.visibility = 'hidden';
    bar.setAttribute('is-mweb-player-bar-modernization-enabled', '');
    const top = bar.cloneNode(true);
    top.id = 'top-player-bar';
    layout.append(bar);
    layout.querySelector('ytmusic-player-page').prepend(top);
    window.endpoint = { videoId: song };
    options.parentElement.data = { items: [{ menuNavigationItemRenderer: {
      navigationEndpoint: { addToPlaylistEndpoint: endpoint },
    } }] };
    unrelated.onclick = () => presses.push('queue');
    options.onclick = () => { saveMenu.hidden = false; layout.inert = true; };
    picker.querySelector('button').onclick = () => { picker.hidden = true; layout.inert = false; };
  });
  const send = (phase = 'prepare', mode = 'save') => page.evaluate(([phase, mode]) => run({
    type: 'playlist', mode, phase, nonce: 'narrow', id: 'PL_first', videoId: 'aaaaaaaaaaa',
    dispatchBy: Date.now() + 1500, deferResult: true,
  }), [phase, mode]);
  assert.equal((await page.evaluate(() => read())).trackConfirmed, true);
  assert.equal((await send('prepare', 'list')).status, 'list');
  assert.equal((await send()).status, 'ready');
  assert.equal((await page.evaluate(() => read())).trackConfirmed, true);
  await page.evaluate(() => { label.textContent = 'Another song'; });
  assert.equal((await send('commit')).ok, false);
  await page.evaluate(() => { label.textContent = 'Song'; endpoint.videoId = 'bbbbbbbbbbb'; });
  assert.equal((await send()).ok, false);
  await page.evaluate(() => { endpoint.videoId = song; history.replaceState(null, '', '/watch?v=bbbbbbbbbbb'); });
  assert.equal((await send()).ok, false);
  await page.evaluate(() => { history.replaceState(null, '', '/watch?v=' + song); });
  assert.equal((await send()).status, 'ready');
  assert.equal((await send('commit')).status, 'sent');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    layout.inert = false;
    musicApp.addEventListener('yt-navigate', () => setTimeout(() => {
      bar.style.visibility = 'visible';
    }, 50));
  });
  assert.equal((await send('prepare', 'remove')).status, 'ready');
  assert.equal((await send('commit', 'remove')).status, 'sent');
  assert.deepEqual(await page.evaluate(() => operations), ['browse:VLPL_first', 'remove:set-1']);
});

test('visible and covered playlist lookups never invoke Music save, including with no guide', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  await page.evaluate(() => {
    actionsMenu.parentNode.data = { items: [{ menuNavigationItemRenderer: saveItem.data }] };
    document.addEventListener('click', () => presses.push('click'), true);
    saveItem.onclick = () => presses.push('auto-save');
    customElements.define('ytmusic-menu-navigation-item-renderer', class extends HTMLElement {
      connectedCallback() {
        if (this.id) return;
        this.innerHTML = '<a id="navigation-endpoint">Save</a>';
        this.onclick = () => presses.push('hidden auto-save');
      }
    });
    window.section = document.querySelector('ytmusic-guide-section-renderer');
    const copy = section.cloneNode();
    copy.data = structuredClone(section.data);
    copy.data.items.push({ guideEntryRenderer: { ...copy.data.items[0].guideEntryRenderer,
      navigationEndpoint: { browseEndpoint: { browseId: 'VLPL_shared' } }, isEditable: false } });
    document.body.append(copy);
  });
  const list = () => page.evaluate(() => run({ type: 'playlist', mode: 'list', phase: 'prepare',
    nonce: 'list', videoId: song, dispatchBy: Date.now() + 800 }));
  const first = { id: 'PL_first', name: 'Same title' };
  for (const value of [false, true]) {
    await page.evaluate(value => Object.defineProperty(document, 'hidden', { value, configurable: true }), value);
    assert.deepEqual(await list(), { ok: true, status: 'list', truncated: false,
      options: [first, { ...first, id: 'PL_second' }] });
  }
  await page.evaluate(() => { section.data.items[1].guideEntryRenderer.formattedTitle = { simpleText: 'Other' }; });
  assert.deepEqual(await list(), { ok: true, status: 'list', truncated: true, options: [first] });
  await page.evaluate(() => {
    section.data.items[0].guideEntryRenderer.mouseOverButton = { musicPlayButtonRenderer: {
      playNavigationEndpoint: { watchPlaylistEndpoint: { playlistId: 'PL_other' } } } };
  });
  assert.deepEqual(await list(), { ok: true, status: 'list', truncated: true, options: [] });
  await page.evaluate(() => {
    Object.defineProperty(section.data, 'items', { get() { song = 'bbbbbbbbbbb'; return []; } });
  });
  assert.deepEqual(await list(), { ok: false, reason: 'player-changed' });
  await page.evaluate(() => {
    song = 'aaaaaaaaaaa';
    document.querySelectorAll('ytmusic-guide-section-renderer').forEach(el => el.remove());
  });
  for (const value of [false, true]) {
    await page.evaluate(value => Object.defineProperty(document, 'hidden', { value, configurable: true }), value);
    assert.deepEqual((await list()).options, []);
  }
  assert.deepEqual(await page.evaluate(() => [presses, saveMenu.hidden, picker.hidden, actionsMenu.parentNode.children.length]),
    [[], true, true, 1]);
});

test('a save timeout is uncertain only after invoking Music’s chooser and cannot commit later', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  const result = await page.evaluate(async () => {
    const send = (covered, phase = 'prepare') => run({ type: 'playlist', phase, mode: 'save',
      id: 'PL_first', videoId: song, nonce: 'timeout', covered, dispatchBy: Date.now() + 250 });
    const open = actionsMenu.onclick;
    actionsMenu.onclick = () => {};
    const before = await send(false);
    actionsMenu.onclick = open;
    saveItem.onclick = () => { saveMenu.hidden = true; presses.push('visible'); };
    const visible = await send(false);
    Object.defineProperty(document, 'hidden', { value: true });
    actionsMenu.parentNode.data = { items: [{ menuNavigationItemRenderer: saveItem.data }] };
    customElements.define('ytmusic-playlist-add-to-option-renderer', class extends HTMLElement {});
    customElements.define('ytmusic-menu-navigation-item-renderer', class extends HTMLElement {
      connectedCallback() {
        if (this.id) return;
        this.innerHTML = '<a id="navigation-endpoint">Save</a>';
        this.onclick = () => presses.push('hidden');
      }
    });
    const hidden = await send(true);
    picker.hidden = false;
    const late = await send(true, 'commit');
    return { before, visible, hidden, late, presses };
  });
  assert.equal(result.before.reason, 'command-timeout');
  assert.deepEqual(result.visible, { ok: true, status: 'requested' });
  assert.deepEqual(result.hidden, result.visible);
  assert.equal(result.late.ok, false);
  assert.deepEqual(result.presses, ['visible', 'hidden']);
});

for (const change of ['unchanged', 'replacement', 'duplicate', 'wrong command', 'late button', 'expired']) {
  test(`minimized playlist removal with delayed menu data (${change})`, async t => {
    const { page } = await openPlayer(t);
    await page.evaluate(installPlaylistControls);
    const result = await page.evaluate(async change => {
      history.replaceState(null, '', '/playlist?list=PL_first');
      shelf.hidden = false;
      document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
        '<span class="second-subtitle">1 song</span></ytmusic-responsive-header-renderer>');
      const owner = openRow.closest('ytmusic-menu-renderer');
      const request = { type: 'playlist', id: 'PL_first', videoId: 'aaaaaaaaaaa', nonce: 'minimized',
        mode: 'remove', remote: true, toggle: true, minimizedList: true, covered: true,
        deferResult: true, dispatchBy: Date.now() + 2600 };
      const initial = await run({ ...request, mode: 'toggle', phase: 'inspect' });
      const button = openRow;
      if (change === 'late button') button.remove();
      setTimeout(() => {
        if (change === 'late button') owner.append(button);
        if (change === 'replacement') {
          trackRow.data.playlistItemData.playlistSetVideoId = 'other';
          shelf.data.contents[0].musicResponsiveListItemRenderer.playlistItemData.playlistSetVideoId = 'other';
        }
        if (change === 'duplicate') {
          const copy = trackRow.cloneNode(true);
          copy.data = structuredClone(trackRow.data);
          copy.data.playlistItemData.playlistSetVideoId = 'other';
          shelf.append(copy);
          shelf.data.contents.push({ musicResponsiveListItemRenderer: copy.data });
          document.querySelector('.second-subtitle').textContent = '2 songs';
        }
        if (change === 'replacement' || change === 'wrong command') edit.actions[0].setVideoId = 'other';
        owner.data = { items: [{ menuServiceItemRenderer: removeItem.data }] };
        customElements.define('ytmusic-menu-service-item-renderer', class extends HTMLElement {
          connectedCallback() {
            if (!this.id) this.onclick = () => operations.push(this.data.serviceEndpoint.playlistEditEndpoint.actions[0].setVideoId);
          }
        });
      }, change === 'expired' ? 1600 : 180);
      await run({ ...request, phase: 'prepare' });
      const commit = () => run({ ...request, phase: 'commit' });
      const sent = (await commit()).ok;
      return { initial, sent, repeated: (await commit()).ok, operations };
    }, change);
    assert.equal(result.initial, 'present');
    const allowed = change === 'unchanged' || change === 'late button';
    assert.equal(result.sent, allowed);
    assert.equal(result.repeated, false);
    assert.deepEqual(result.operations, allowed ? ['set-1'] : []);
  });
}

test('playlist edits in a covered window use only the current Music command and never open a menu', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true });
    const action = { action: 'ACTION_ADD_VIDEO', addedVideoId: song, dedupeOption: 'DEDUPE_OPTION_CHECK' };
    window.option = { playlistId: 'PL_first', title: { simpleText: 'First' },
      addToPlaylistServiceEndpoint: { playlistEditEndpoint: { playlistId: 'PL_first', actions: [action] } } };
    actionsMenu.parentNode.data = { items: [{ menuNavigationItemRenderer: saveItem.data }] };
    openRow.closest('ytmusic-menu-renderer').data = { items: [{ menuServiceItemRenderer: removeItem.data }] };
    document.body.insertAdjacentHTML('beforeend',
      '<ytmusic-responsive-header-renderer><div class="title">First</div></ytmusic-responsive-header-renderer>');
    window.popups = 0;
    document.addEventListener('yt-action', event => {
      if (event.target !== musicApp) popups++;
    });
    customElements.define('ytmusic-menu-navigation-item-renderer', class extends HTMLElement {
      connectedCallback() {
        if (this.id) return;
        this.innerHTML = '<a id="navigation-endpoint">Save</a>';
        this.onclick = () => {
          if (this.data !== saveItem.data) return;
          const popup = { addToPlaylistRenderer: { playlists: [{ playlistAddToOptionRenderer: option }] } };
          this.dispatchEvent(new CustomEvent('yt-action', { bubbles: true,
            detail: { actionName: 'yt-open-popup-action', args: [{ openPopupAction: { popup } }] } }));
        };
      }
    });
    customElements.define('ytmusic-playlist-add-to-option-renderer', class extends HTMLElement {
      connectedCallback() {
        if (this.closest('#picker')) return;
        this.innerHTML = '<button>Save</button>';
        this.onclick = () => {
          presses.push(this.data.playlistId);
          const announce = name => {
            const responseText = { runs: [{ text: name }, { text: '에 저장되었습니다.' }] };
            const popup = { notificationActionRenderer: { responseText } };
            musicApp.dispatchEvent(new CustomEvent('yt-action', { bubbles: true,
              detail: { actionName: 'yt-open-popup-action', args: [{ openPopupAction: { popup } }] } }));
          };
          announce('Other');
          setTimeout(() => announce('First'), 20);
        };
      }
    });
    customElements.define('ytmusic-menu-service-item-renderer', class extends HTMLElement {
      connectedCallback() {
        if (!this.id) this.onclick = () => {
          operations.push(this.data.serviceEndpoint.playlistEditEndpoint.actions[0].setVideoId);
          const responseText = { runs: [{ text: 'First' }, { text: '에서 삭제되었습니다.' }] };
          const popup = { notificationActionRenderer: { responseText } };
          musicApp.dispatchEvent(new CustomEvent('yt-action', { bubbles: true,
            detail: { actionName: 'yt-open-popup-action', args: [{ openPopupAction: { popup } }] } }));
        };
      }
    });
  });
  const send = (mode, phase = 'prepare') => page.evaluate(([mode, phase]) => run({
    type: 'playlist', phase, mode, nonce: 'hidden', id: 'PL_first', videoId: 'aaaaaaaaaaa',
    covered: true, deferResult: true, dispatchBy: Date.now() + 1400,
  }), [mode, phase]);
  assert.equal((await send('save')).status, 'ready');
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await send('save', 'commit')).ok, false);
  await page.evaluate(() => { song = 'aaaaaaaaaaa'; });
  assert.equal((await send('save')).status, 'ready');
  await page.evaluate(() => { option.addToPlaylistServiceEndpoint.playlistEditEndpoint.actions[0].dedupeOption = 'SKIP'; });
  assert.equal((await send('save', 'commit')).ok, false);
  assert.deepEqual(await send('save'), { ok: false, status: 'needs-window' });
  await page.evaluate(() => { option.addToPlaylistServiceEndpoint.playlistEditEndpoint.actions[0].dedupeOption = 'DEDUPE_OPTION_CHECK'; });
  assert.equal((await send('save')).status, 'ready');
  assert.equal((await send('save', 'commit')).status, 'sent');
  assert.equal(await send('save', 'result'), 'saved');
  assert.equal((await send('save', 'commit')).ok, false);
  await page.evaluate(() => { option.containsSelectedVideos = 'ALL'; });
  assert.equal((await send('save')).status, 'ready');
  assert.equal((await send('save', 'commit')).status, 'exists');
  assert.equal((await send('remove')).status, 'ready');
  await page.evaluate(() => { edit.actions[0].setVideoId = 'other'; });
  assert.equal((await send('remove', 'commit')).ok, false);
  await page.evaluate(() => { edit.actions[0].setVideoId = 'set-1'; });
  assert.equal((await send('remove')).status, 'ready');
  assert.equal((await send('remove', 'commit')).status, 'sent');
  assert.equal(await send('remove', 'result'), 'removed');
  assert.equal((await send('remove', 'commit')).ok, false);
  assert.deepEqual(await page.evaluate(() => [presses, operations, popups, saveMenu.hidden, picker.hidden, removeMenu.hidden]),
    [['PL_first'], ['browse:VLPL_first', 'set-1'], 0, true, true, true]);
});

test('covered edits read a stale count once without refreshing a visible or paginated list', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, writable: true });
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="title">First</span><span class="second-subtitle" id="count">1 song</span>
      </ytmusic-responsive-header-renderer>`);
    openRow.closest('ytmusic-menu-renderer').data = { items: [{ menuServiceItemRenderer: removeItem.data }] };
    customElements.define('ytmusic-menu-service-item-renderer', class extends HTMLElement {
      connectedCallback() {
        if (this.id) return;
        this.onclick = () => {
          operations.push('remove');
          shelf.data.contents = [];
          shelf.replaceChildren();
          const responseText = { runs: [{ text: 'First에서 삭제되었습니다.' }] };
          const popup = { notificationActionRenderer: { responseText } };
          musicApp.dispatchEvent(new CustomEvent('yt-action', { bubbles: true,
            detail: { actionName: 'yt-open-popup-action', args: [{ openPopupAction: { popup } }] } }));
        };
      }
    });
    musicApp.addEventListener('yt-navigate', () => {
      count.textContent = '0 songs';
      shelf.data.contents = [];
      shelf.replaceChildren();
    });
  });
  for (const variant of ['stale', 'caught up', 'visible', 'more', 'another list',
    'retained row', 'replacement', 'explicit empty', 'interrupted']) {
    const result = await page.evaluate(async variant => {
      document.hidden = true;
      history.replaceState(null, '', '/playlist?list=PL_first');
      count.textContent = '1 song';
      operations.length = 0;
      window.testRow ||= document.getElementById('trackRow');
      const restoreRow = entry => {
        testRow.data.playlistItemData.playlistSetVideoId = entry;
        shelf.replaceChildren(testRow);
        shelf.data.contents = [{ musicResponsiveListItemRenderer: structuredClone(testRow.data) }];
      };
      restoreRow('set-1');
      delete shelf.data.emptyState;
      delete shelf.data.continuations;
      const send = phase => run({ type: 'playlist', mode: 'remove', id: 'PL_first', videoId: song,
        phase, nonce: variant, covered: true, deferResult: true, dispatchBy: Date.now() + 2500 });
      const prepared = await send('prepare');
      if (!prepared.ok) return prepared;
      const click = await send('commit');
      if (!click.ok) return click;
      const result = await send('result');
      if (variant === 'visible') {
        document.hidden = false;
        document.dispatchEvent(new Event('visibilitychange'));
      }
      if (variant === 'caught up') count.textContent = '0 songs';
      if (variant === 'more') shelf.data.continuations = [{}];
      if (variant === 'another list') history.replaceState(null, '', '/playlist?list=PL_second');
      if (variant === 'retained row' || variant === 'interrupted') restoreRow('set-1');
      if (variant === 'interrupted') document.dispatchEvent(new Event('pointerdown'));
      if (variant === 'replacement') restoreRow('set-2');
      if (variant === 'explicit empty') {
        delete shelf.data.contents;
        shelf.data.emptyState = { messageRenderer: { subtext: { messageSubtextRenderer: {} } } };
        shelf.innerHTML = `<div id="empty-state-message"><ytmusic-message-renderer>
          <yt-formatted-string class="subtext">No tracks yet</yt-formatted-string>
          </ytmusic-message-renderer></div>`;
      }
      await new Promise(resolve => setTimeout(resolve, 900));
      return { result, operations, count: count.textContent };
    }, variant);
    const refreshed = ['stale', 'retained row', 'explicit empty'].includes(variant);
    assert.deepEqual(result, { result: 'removed',
      operations: refreshed ? ['remove', 'browse:VLPL_first'] : ['remove'],
      count: refreshed || variant === 'caught up' ? '0 songs' : '1 song' }, variant);
  }
});

test('popup scans read fresh labels behind the chooser and lose a detached player', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  const labels = await page.evaluate(() => {
    const layout = document.createElement('ytmusic-app-layout');
    document.body.append(layout);
    layout.append(bar);
    const scan = () => MusicDeckContentMetadata.create({ window, document, navigator, location }).current();
    const original = read().title;
    layout.inert = true;
    picker.hidden = false;
    const covered = scan().title;
    picker.setAttribute('aria-hidden', 'true');
    bar.querySelector('.title').textContent = 'Successor';
    const changed = scan().title;
    bar.remove();
    return [original, covered, changed, scan().trackConfirmed];
  });
  assert.deepEqual(labels, ['Song', 'Song', 'Successor', false]);
});

test('playlist preparation follows staged rendering despite throttled timers and an inert backdrop', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  await page.evaluate(() => {
    const layout = document.createElement('ytmusic-app-layout');
    document.body.append(layout);
    layout.append(bar);
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (fn, ms) => schedule(fn, Math.max(2000, ms));
    saveItem.hidden = rows[1].hidden = true;
    actionsMenu.onclick = () => {
      layout.inert = true;
      saveMenu.hidden = false;
      schedule(() => { saveItem.hidden = false; }, 60);
    };
    saveItem.addEventListener('click', () => schedule(() => { rows[1].hidden = false; }, 60));
    rows[1].querySelector('button').addEventListener('click', () => {
      layout.inert = false;
      document.body.insertAdjacentHTML('beforeend', `<yt-notification-action-renderer>
        <tp-yt-paper-toast class="paper-toast-open"><span id="text">Saved to Same title</span></tp-yt-paper-toast>
      </yt-notification-action-renderer>`);
    });
  });
  const send = (phase, mode = 'save') => page.evaluate(([phase, mode]) => run({
    type: 'playlist', mode, phase, nonce: 'slow', videoId: 'aaaaaaaaaaa', id: 'PL_second', dispatchBy: Date.now() + 1100,
  }), [phase, mode]);
  assert.equal((await send('prepare')).status, 'ready');
  assert.equal((await send('verify', 'membership')).ok, true);
  assert.equal((await send('commit')).status, 'saved');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_second']);
  await page.evaluate(() => { rows[1].hidden = true; });
  assert.equal((await send('prepare')).status, 'ready');
  await page.evaluate(() => { bar.inert = true; });
  assert.equal((await send('commit')).ok, false);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_second']);
});

test('a late chooser survives stale, unrelated or ambiguous toasts and mismatched destination observations', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist, ['PL_first', 'PL_second']);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `<yt-notification-action-renderer>
      <tp-yt-paper-toast class="paper-toast-open"><span id="text"></span></tp-yt-paper-toast>
    </yt-notification-action-renderer>`);
  });
  for (const scenario of ['ambiguous', 'unrelated', 'stale']) {
    await page.evaluate(scenario => {
      const entries = document.querySelector('ytmusic-guide-section-renderer').data.items;
      if (scenario !== 'ambiguous') entries[1].guideEntryRenderer.formattedTitle.simpleText = 'Other';
      const toast = document.querySelector('tp-yt-paper-toast #text');
      toast.textContent = scenario === 'stale' ? 'Saved to Same title' : '';
      saveItem.onclick = () => {
        saveMenu.hidden = true;
        toast.textContent = scenario === 'unrelated' ? 'Saved to Other' : 'Saved to Same title';
        window.invoked = scenario;
      };
      window.request = { type: 'playlist', phase: 'prepare', mode: 'save', toggle: true, nonce: scenario,
        videoId: 'aaaaaaaaaaa', id: 'PL_first', dispatchBy: Date.now() + 3000 };
      window.prepared = run(request);
    }, scenario);
    await page.waitForFunction(s => window.invoked === s, scenario);
    assert.equal(await page.evaluate(() => run({ ...request, phase: 'waiting' })), true);
    for (const other of [{ nonce: 'old' }, { id: 'PL_second' }, { videoId: 'bbbbbbbbbbb' }]) {
      assert.equal(await page.evaluate(other => run({ ...request, ...other, phase: 'listed' }), other), false);
    }
    await page.evaluate(() => { picker.hidden = false; });
    assert.equal((await page.evaluate(() => prepared)).status, 'ready', scenario);
    await page.evaluate(() => run({ ...request, phase: 'cancel' }));
    assert.equal(await page.evaluate(() => picker.hidden), true);
    assert.deepEqual(await page.evaluate(() => presses), []);
  }
});

test('interrupted Save leaves unrelated, ambiguous and user-controlled choosers alone', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  for (const scenario of ['other', 'conflicting', 'unidentified', 'takeover', 'automatic', 'rendering', 'prepared']) {
    await page.evaluate(scenario => {
      song = 'aaaaaaaaaaa';
      picker.hidden = true;
      const target = addedVideoId => ({ playlistEditEndpoint: { actions: [{ addedVideoId }] } });
      rows[0].data.addToPlaylistServiceEndpoint = scenario === 'unidentified' ? undefined :
        target(scenario === 'other' ? 'bbbbbbbbbbb' : song);
      rows[1].data.addToPlaylistServiceEndpoint = scenario === 'conflicting' ? target('bbbbbbbbbbb') : undefined;
      saveItem.onclick = () => {
        saveMenu.hidden = true;
        picker.hidden = !['prepared', 'rendering'].includes(scenario);
        if (scenario === 'rendering') {
          window.options = picker.data;
          picker.data = null;
        }
        window.invoked = scenario;
      };
      window.request = { type: 'playlist', phase: 'prepare', mode: 'save', nonce: scenario,
        videoId: song, id: 'PL_first', dispatchBy: Date.now() + 3000 };
      window.prepared = run(request);
    }, scenario);
    await page.waitForFunction(s => window.invoked === s, scenario);
    if (scenario === 'prepared') assert.equal((await page.evaluate(() => prepared)).status, 'ready');
    if (scenario === 'automatic') await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
    else await page.locator('.previous-button').click();
    if (scenario === 'takeover') await page.keyboard.press('Tab');
    if (scenario === 'prepared') {
      assert.equal((await page.evaluate(() => run({ ...request, phase: 'commit' }))).ok, false);
    } else {
      if (scenario === 'rendering') await page.evaluate(() => { picker.data = options; });
      else await page.evaluate(() => { picker.hidden = false; });
      assert.equal((await page.evaluate(() => prepared)).status, 'requested');
    }
    assert.equal(await page.evaluate(() => picker.hidden), ['automatic', 'rendering', 'prepared'].includes(scenario), scenario);
    assert.deepEqual(await page.evaluate(() => presses), []);
  }
});

test('playlist saves use a unique destination, reject stale selections and never retry', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  const send = (mode, phase = 'prepare') => page.evaluate(([mode, phase]) => run({
    type: 'playlist', mode, phase, nonce: 'one', videoId: 'aaaaaaaaaaa', id: 'PL_second', dispatchBy: Date.now() + 2000,
  }), [mode, phase]);
  const res = await send('list');
  assert.deepEqual(res.options, [
    { id: 'PL_first', name: 'Same title' }, { id: 'PL_second', name: 'Same title' },
  ]);
  assert.equal((await send('save')).status, 'ready');
  assert.equal((await send('save', 'commit')).status, 'requested');
  assert.equal((await send('save', 'commit')).ok, false);
  await page.evaluate(() => { rows[1].data.containsSelectedVideos = 'ALL'; });
  assert.equal((await send('save')).status, 'ready');
  assert.equal((await send('save', 'commit')).status, 'exists');
  await page.evaluate(() => { delete rows[1].data.containsSelectedVideos; });
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_second');
    const shelf = document.createElement('ytmusic-playlist-shelf-renderer');
    shelf.innerHTML = '<ytmusic-responsive-list-item-renderer><a href="/watch?v=aaaaaaaaaaa">Song</a></ytmusic-responsive-list-item-renderer>';
    shelf.data = { playlistId: 'PL_second', continuations: [{}] };
    document.body.append(shelf);
  });
  assert.equal((await send('save')).status, 'ready');
  assert.equal((await send('save', 'commit')).status, 'exists');
  await page.evaluate(() => { history.replaceState(null, '', '/'); });
  assert.equal((await send('save')).status, 'ready');
  await page.evaluate(() => {
    rows[1].data.addToPlaylistServiceEndpoint = {
      playlistEditEndpoint: { playlistId: 'PL_second', actions: [{ addedVideoId: 'bbbbbbbbbbb' }] },
    };
  });
  assert.equal((await send('save', 'commit')).ok, false);
  await page.evaluate(() => { delete rows[1].data.addToPlaylistServiceEndpoint; picker.hidden = true; });
  assert.equal((await send('save')).status, 'ready');
  await page.keyboard.press('Tab');
  assert.equal((await send('save', 'commit')).ok, false);
  assert.equal(await page.evaluate(() => picker.hidden), false);
  await page.evaluate(() => { picker.hidden = true; });
  assert.equal((await send('save')).status, 'ready');
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await send('save', 'commit')).ok, false);
  await page.evaluate(() => { song = 'aaaaaaaaaaa'; rows[0].data.playlistId = 'PL_second'; });
  assert.equal((await send('save')).ok, false);
  await page.evaluate(() => { rows[0].data.playlistId = 'PL_first'; });
  assert.equal((await send('choose')).status, 'choose');
  assert.equal((await send('save')).ok, false);
  await page.evaluate(() => { picker.hidden = true; saveItem.data.navigationEndpoint.addToPlaylistEndpoint.videoId = 'bbbbbbbbbbb'; });
  assert.equal((await send('save')).ok, false);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_second']);
});

test('playlist duplicate checks retain unconfirmed removals, other occurrences and partial matches', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle" id="total">1 song</span></ytmusic-responsive-header-renderer>`);
  });
  const query = (phase, removedEntry) => page.evaluate(([phase, removedEntry]) => run({
    type: 'playlist', mode: 'toggle', phase, id: 'PL_first', videoId: 'aaaaaaaaaaa',
    before: 'present', removedEntry, nonce: 'receipt', dispatchBy: Date.now() + 1200,
  }), [phase, removedEntry]);
  await query('edited');
  assert.equal(await query('contains'), true);
  await query('edited', 'set-1');
  assert.equal(await query('contains'), false);
  assert.equal(await query('inspect'), 'unknown');
  await page.evaluate(() => { total.textContent = '2 songs'; });
  assert.equal(await query('contains'), true);
  await page.evaluate(() => {
    total.textContent = '1 song';
    trackRow.data.playlistItemData.playlistSetVideoId = 'set-2';
    shelf.data.contents[0].musicResponsiveListItemRenderer.playlistItemData.playlistSetVideoId = 'set-2';
  });
  assert.equal(await query('contains'), true);
});

test('playlist results require a fresh Music toast and confirmation for the selected destination', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylist);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <yt-notification-action-renderer>
        <tp-yt-paper-toast class="paper-toast-open"><span id="text">가요에 저장되었습니다.</span>
        <button>변경</button></tp-yt-paper-toast>
      </yt-notification-action-renderer>
      <ytmusic-notification-text-renderer>
        <tp-yt-paper-toast hidden><span id="label">이미 재생목록에 추가된 트랙입니다.</span></tp-yt-paper-toast>
      </ytmusic-notification-text-renderer>`);
    rows[1].querySelector('#title').textContent = '가요';
    const toast = document.querySelector('ytmusic-notification-text-renderer tp-yt-paper-toast');
    const text = document.querySelector('yt-notification-action-renderer #text');
    window.save = async (message, duplicate) => {
      const request = { type: 'playlist', mode: 'save', nonce: 'test', videoId: song,
        id: 'PL_second', dispatchBy: Date.now() + 2000, expiresAt: Date.now() + 800 };
      const ready = await run({ ...request, phase: 'prepare' });
      if (ready.status !== 'ready') throw Error('Playlist chooser failed');
      rows[1].querySelector('button').addEventListener('click', () => {
        if (duplicate) {
          toast.hidden = false;
          toast.classList.add('paper-toast-open');
        } else if (message) setTimeout(() => { text.textContent = message; }, 35);
      }, { once: true });
      return run({ ...request, phase: 'commit' });
    };
  });
  // Previously open success, hidden duplicate, then a save for another list.
  assert.equal((await page.evaluate(() => save())).status, 'requested');
  assert.equal((await page.evaluate(() => save('팝에 저장되었습니다.'))).status, 'requested');
  assert.deepEqual(await page.evaluate(() => save('가요에 저장되었습니다.')), { ok: true, status: 'saved' });
  assert.deepEqual(await page.evaluate(() => save('Saved to 가요')), { ok: true, status: 'saved' });
  assert.equal((await page.evaluate(() => save('재생목록에 추가하지 못했습니다.'))).ok, false);
  assert.deepEqual(await page.evaluate(() => save(null, true)), { ok: true, status: 'exists' });
  assert.deepEqual(await page.evaluate(() => presses), Array(6).fill('PL_second'));
});

test('playlist removal requires the same live song, list, row and single edit through commit', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  const send = (phase = 'prepare') => page.evaluate(phase => run({ type: 'playlist', mode: 'remove',
    phase, id: 'PL_first', videoId: 'aaaaaaaaaaa', nonce: 'test', dispatchBy: Date.now() + 1200 }), phase);
  assert.equal((await send()).status, 'ready');
  await page.evaluate(() => { edit.actions[0].setVideoId = 'other'; });
  assert.equal((await send('commit')).ok, false);
  await page.evaluate(() => { removeMenu.hidden = true; edit.actions[0].setVideoId = 'set-1'; edit.playlistId = 'PL_other'; });
  assert.equal((await send()).ok, false);
  await page.evaluate(() => { removeMenu.hidden = true; edit.playlistId = 'PL_first'; edit.actions.push({ action: 'ACTION_ADD_VIDEO' }); });
  assert.equal((await send()).ok, false);
  await page.evaluate(() => { removeMenu.hidden = true; edit.actions.pop(); shelf.data.contents.push(shelf.data.contents[0]); });
  assert.equal((await send()).ok, false);
  await page.evaluate(() => { shelf.data.contents.pop(); });
  await page.evaluate(() => {
    openRow.disabled = true;
    trackRow.querySelector('#top-level-buttons button').hidden = true;
  });
  assert.equal((await send()).reason, 'player-rejected');
  await page.evaluate(() => {
    openRow.disabled = false;
    openRow.insertAdjacentHTML('afterend', '<button id="anotherTrigger">More</button>');
  });
  assert.equal((await send()).reason, 'player-rejected');
  await page.evaluate(() => { anotherTrigger.remove(); });
  assert.equal((await send()).status, 'ready');
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await send('commit')).ok, false);
  await page.evaluate(() => { song = 'aaaaaaaaaaa'; removeMenu.hidden = true; });
  assert.equal((await send()).status, 'ready');
  assert.equal((await send('commit')).status, 'removed');
  assert.equal((await send('commit')).ok, false);
  assert.deepEqual(await page.evaluate(() => operations), ['browse:VLPL_first', 'remove:set-1']);
});

test('playlist toggle recovery leaves focused, busy, incomplete and unconfirmed lists alone', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    shelf.replaceChildren();
    shelf.data.contents = [];
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle">0 songs</span></ytmusic-responsive-header-renderer>`);
  });
  for (const variant of ['focused', 'menu', 'partial', 'unconfirmed', 'verify', 'interrupted', 'stale']) {
    const result = await page.evaluate(async variant => {
      document.hasFocus = () => variant === 'focused';
      removeMenu.hidden = variant !== 'menu';
      shelf.data.continuations = variant === 'partial' ? [{}] : [];
      operations.length = 0;
      const target = { type: 'playlist', id: 'PL_first', videoId: song, nonce: variant,
        mode: 'toggle', dispatchBy: Date.now() + 600 };
      await run({ ...target, phase: 'edited', before: 'absent', confirmedSave: variant !== 'unconfirmed' });
      if (variant === 'interrupted') musicApp.addEventListener('yt-navigate', () => {
        window.dispatchEvent(new Event('pointerdown'));
      }, { once: true });
      const status = await run({ ...target, phase: 'inspect', recoverEdit: variant !== 'verify' });
      return { status, operations };
    }, variant);
    const reads = ['interrupted', 'stale'].includes(variant) ? ['browse:VLPL_first'] : [];
    assert.deepEqual(result, { status: 'unknown', operations: reads }, variant);
  }
});

test('playlist toggle recovers a lagging saved count only for a single verified row', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    document.hasFocus = () => false;
    Object.defineProperty(document, 'hidden', { value: true });
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle" id="total">트랙 1개</span></ytmusic-responsive-header-renderer>`);
    const other = document.createElement('ytmusic-responsive-list-item-renderer');
    other.innerHTML = '<a href="/watch?v=bbbbbbbbbbb">Other</a>';
    other.data = { playlistItemData: { videoId: 'bbbbbbbbbbb', playlistSetVideoId: 'set-2' } };
    shelf.prepend(other);
    shelf.data.contents.unshift({ musicResponsiveListItemRenderer: structuredClone(other.data) });
  });
  for (const variant of ['unconfirmed', 'verify', 'gap', 'missing', 'pagination', 'duplicate',
    'conflict', 'reordered', 'unchanged', 'caught up']) {
    const result = await page.evaluate(async variant => {
      operations.length = 0;
      total.textContent = variant === 'gap' ? '0 songs' : variant === 'missing' ? '' : '트랙 1개';
      const other = shelf.firstElementChild;
      const id = variant === 'duplicate' ? song : 'bbbbbbbbbbb';
      other.data.playlistItemData.videoId = id;
      other.querySelector('a').href = '/watch?v=' + id;
      shelf.data.contents = [other, trackRow].map(row => ({ musicResponsiveListItemRenderer: structuredClone(row.data) }));
      if (variant === 'reordered') shelf.data.contents.reverse();
      if (variant === 'conflict') shelf.data.contents[1].musicResponsiveListItemRenderer.playlistItemData.playlistSetVideoId = 'wrong';
      shelf.data.continuations = variant === 'pagination' ? [{}] : [];
      const target = { type: 'playlist', id: 'PL_first', videoId: song, nonce: variant,
        mode: 'toggle', dispatchBy: Date.now() + 1100 };
      const change = { before: 'absent', confirmedSave: variant !== 'unconfirmed' };
      await run({ ...target, phase: 'edited', ...change });
      const display = await run({ ...target, type: 'playlist-membership', revision: variant, change });
      const preview = await run({ ...target, type: 'popup-membership' });
      const automatic = operations.length;
      if (variant === 'caught up') musicApp.addEventListener('yt-navigate', () => {
        total.textContent = '트랙 2개';
      }, { once: true });
      const status = await run({ ...target, phase: 'inspect', recoverEdit: variant !== 'verify' });
      return { display, automatic, status, operations, staleSave: !!preview.staleSave };
    }, variant);
    const display = variant === 'pagination' ? 'found' : 'unknown';
    assert.deepEqual(result, { display, automatic: 0,
      staleSave: ['unconfirmed', 'verify', 'unchanged', 'caught up'].includes(variant),
      status: variant === 'caught up' ? 'present' : display,
      operations: ['unchanged', 'caught up'].includes(variant) ? ['browse:VLPL_first'] : [] }, variant);
  }
});

test('playlist toggle retries a stale post-removal read only for the confirmed occurrence or count', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    document.hasFocus = () => false;
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle" id="total">1 song</span></ytmusic-responsive-header-renderer>`);
    window.original = trackRow;
    musicApp.addEventListener('yt-navigate', () => {
      shelf.replaceChildren();
      shelf.data.contents = [];
      total.textContent = '0 songs';
    });
  });
  for (const variant of ['unconfirmed', 'pagination', 'gap', 'verify', 'replacement', 'retained', 'count']) {
    const result = await page.evaluate(async variant => {
      operations.length = 0;
      const retained = ['retained', 'replacement'].includes(variant);
      shelf.replaceChildren(...(retained ? [original] : []));
      shelf.data.contents = retained ? [{ musicResponsiveListItemRenderer: original.data }] : [];
      shelf.data.continuations = variant === 'pagination' ? [{}] : [];
      total.textContent = variant === 'gap' ? '2 songs' : '1 song';
      const target = { type: 'playlist', id: 'PL_first', videoId: song, nonce: variant,
        mode: 'toggle', dispatchBy: Date.now() + 1200 };
      await run({ ...target, phase: 'edited', before: 'present',
        removedEntry: variant === 'unconfirmed' ? undefined : variant === 'replacement' ? 'old' : 'set-1' });
      const status = await run({ ...target, phase: 'inspect', recoverEdit: variant !== 'verify' });
      return { status, operations };
    }, variant);
    const recover = ['retained', 'count'].includes(variant);
    assert.deepEqual(result, { status: recover ? 'absent' : 'unknown',
      operations: recover ? ['browse:VLPL_first'] : [] }, variant);
  }
});

test('playlist removal reopens a stale list only with evidence and never guesses a row', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    shelf.replaceChildren();
    shelf.data.contents = [];
  });
  const remove = (confirmedSave, covered = false) => page.evaluate(async ([confirmedSave, covered]) => {
    const target = { type: 'playlist', id: 'PL_first', videoId: 'aaaaaaaaaaa', nonce: 'test' };
    await run({ ...target, mode: 'toggle', phase: 'edited', before: 'absent', confirmedSave, dispatchBy: Date.now() + 800 });
    return run({ ...target, mode: 'remove', phase: 'prepare', covered, dispatchBy: Date.now() + 500 });
  }, [confirmedSave, covered]);
  assert.equal((await remove(false)).ok, false);
  assert.deepEqual(await page.evaluate(() => operations), []);
  assert.equal((await remove(true)).ok, false);
  assert.deepEqual(await page.evaluate(() => operations), ['browse:VLPL_first']);
  await page.evaluate(() => {
    operations.length = 0;
    Object.defineProperty(document, 'hidden', { value: true });
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle">트랙 1개</span></ytmusic-responsive-header-renderer>`);
    shelf.data.continuations = [{}];
  });
  assert.equal((await remove(false, true)).ok, false);
  assert.deepEqual(await page.evaluate(() => operations), []);
  await page.evaluate(() => { delete shelf.data.continuations; });
  assert.equal((await remove(false, true)).ok, false);
  assert.deepEqual(await page.evaluate(() => operations), ['browse:VLPL_first']);
});

test('removal without a toast needs the exact remaining rows on the same complete list', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span id="total" class="second-subtitle"></span></ytmusic-responsive-header-renderer>`);
    const original = trackRow;
    const other = document.createElement('ytmusic-responsive-list-item-renderer');
    other.textContent = 'Other';
    const populate = (items, count) => {
      total.textContent = count + ' songs';
      shelf.replaceChildren(...items);
      shelf.data.contents = items.map(item => ({ musicResponsiveListItemRenderer: item.data }));
    };
    window.attempt = async variant => {
      other.data = { playlistItemData: { videoId: 'bbbbbbbbbbb', playlistSetVideoId: 'set-2' } };
      if (variant === 'last') populate([original], 1);
      else populate([original, other], 2);
      removeItem.onclick = () => {
        operations.push('click');
        removeMenu.hidden = true;
        if (variant === 'last') {
          delete shelf.data.contents;
          shelf.data.emptyState = { messageRenderer: { subtext: { messageSubtextRenderer: {} } } };
          total.textContent = '0 songs';
          shelf.innerHTML = `<div id="empty-state-message"><ytmusic-message-renderer>
            <span class="subtext">Empty playlist</span></ytmusic-message-renderer></div>`;
          return;
        }
        if (variant === 'different') other.data.playlistItemData.videoId = 'ccccccccccc';
        setTimeout(() => populate([other], variant === 'partial' ? 2 : 1), 30);
      };
      const request = { type: 'playlist', mode: 'remove', nonce: variant, videoId: song,
        id: 'PL_first', dispatchBy: Date.now() + 1500, expiresAt: Date.now() + 1100 };
      const ready = await run({ ...request, phase: 'prepare' });
      if (ready.status !== 'ready') throw Error('Row menu failed');
      return run({ ...request, phase: 'commit' });
    };
  });
  for (const variant of ['partial', 'different', 'exact']) {
    const result = await page.evaluate(variant => attempt(variant), variant);
    assert.equal(result.status, variant === 'exact' ? 'removed' : 'requested');
  }
  assert.equal((await page.evaluate(() => attempt('last'))).status, 'removed');
  assert.deepEqual(await page.evaluate(() => operations), ['click', 'click', 'click', 'click']);
});

test('playlist play uses a list even with no current song and rejects arbitrary destinations', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => { song = ''; });
  const send = id => page.evaluate(id => run({ type: 'playlist', mode: 'play', phase: 'prepare', nonce: 'play',
    id, dispatchBy: Date.now() + 350 }), id);
  assert.equal((await send('PL_first&list=other')).ok, false);
  assert.equal((await send('PL_second')).status, 'requested');
  await page.evaluate(() => { song = 'aaaaaaaaaaa'; });
  assert.equal((await send('PL_first')).status, 'playing');
  assert.deepEqual(await page.evaluate(() => operations), ['play:PL_second', 'play:PL_first']);
});

test('external removal evidence cannot retire a later save or a list still loading', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  const result = await page.evaluate(async () => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    shelf.replaceChildren();
    shelf.data.contents = [];
    document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
      '<span class="second-subtitle" id="total">0 songs</span></ytmusic-responsive-header-renderer>');
    const target = { id: 'PL_first', videoId: song };
    const mark = nonce => run({ ...target, type: 'playlist', phase: 'edited', mode: 'toggle',
      before: 'absent', nonce, dispatchBy: Date.now() + 1000 });
    const check = verifyAbsentFor => run({ ...target, type: 'popup-membership', verifyAbsentFor });
    await mark('old');
    const first = await check();
    await mark('new');
    const replaced = await check(first.saveId);
    const second = await check();
    total.textContent = '1 song';
    const partial = await check(second.saveId);
    total.textContent = '0 songs';
    const after = await check();
    return [replaced?.status, second.status, partial.status, after.status,
      first.saveId !== second.saveId, after.saveId === second.saveId, operations];
  });
  assert.deepEqual(result, [undefined, 'unknown', 'unknown', 'unknown', true, true, []]);
});

test('a managed refresh protects pending and confirmed saves without authorizing another toggle', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span id="total" class="second-subtitle">0 songs</span></ytmusic-responsive-header-renderer>`);
    window.original = { row: trackRow, contents: shelf.data.contents };
    shelf.data.contents = [];
    shelf.replaceChildren();
  });
  const read = change => page.evaluate(change => run({ type: 'playlist-membership', revision: 'reload',
    id: 'PL_first', videoId: song, change }), change);
  const inspect = () => page.evaluate(() => run({ type: 'playlist', mode: 'toggle', phase: 'inspect',
    id: 'PL_first', videoId: song, nonce: 'inspect', dispatchBy: Date.now() + 1000 }));
  assert.equal(await read({ before: 'absent', confirmedSave: false }), 'absent');
  for (const confirmedSave of [false, true]) {
    await page.evaluate(() => {
      shelf.replaceChildren();
      shelf.data.contents = [];
      total.textContent = '0 songs';
    });
    const change = { before: 'absent', confirmedSave, nonce: confirmedSave ? 'confirmed' : 'pending' };
    assert.equal(await read(change), 'unknown');
    assert.equal(await read(), 'unknown');
    assert.equal(await inspect(), 'unknown');
    // A pending click does not prove membership to an ordinary Add key.
    assert.equal(await page.evaluate(() => run({ type: 'playlist', mode: 'toggle', phase: 'contains',
      id: 'PL_first', videoId: song, nonce: 'check' })), confirmedSave);
    await page.evaluate(() => {
      shelf.append(original.row);
      shelf.data.contents = original.contents;
      total.textContent = '1 song';
    });
    assert.equal(await read(), 'present');
    assert.equal(await inspect(), 'present');
  }
  assert.equal(await read({ before: 'present', removedEntry: 'set-1' }), 'unknown');
  assert.equal(await inspect(), 'unknown');
  assert.deepEqual(await page.evaluate(() => operations), []);
});

test('playlist membership needs an explicit zero, matching empty shelf and no continuation for the first song', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span class="second-subtitle" id="total">트랙 0개</span></ytmusic-responsive-header-renderer>
      <ytmusic-playlist-shelf-renderer id="shelf" style="display:block"></ytmusic-playlist-shelf-renderer>`);
    shelf.data = { playlistId: 'PL_first', contents: [] };
  });
  const read = () => page.evaluate(() => run({ type: 'playlist-membership',
    id: 'PL_first', videoId: song, revision: 'empty' }));
  assert.equal(await read(), 'absent');
  await page.evaluate(() => { shelf.data.continuations = [{}]; });
  assert.equal(await read(), 'unknown');
  await page.evaluate(() => { delete shelf.data.continuations; total.textContent = ''; });
  assert.equal(await read(), 'unknown');
  await page.evaluate(() => { total.textContent = '0 songs'; shelf.data.playlistId = 'PL_other'; });
  assert.equal(await read(), 'unknown');
  // On a fresh load Music can omit contents entirely for an empty list.
  await page.evaluate(() => {
    shelf.data = { playlistId: 'PL_first' };
    shelf.innerHTML = `<div id="empty-state-message"><ytmusic-message-renderer>
      <yt-formatted-string class="subtext">이 재생목록에는 아직 트랙이 없습니다.</yt-formatted-string>
      </ytmusic-message-renderer></div>`;
  });
  assert.equal(await read(), 'unknown');
  await page.evaluate(() => {
    shelf.data.emptyState = { messageRenderer: { subtext: { messageSubtextRenderer: {} } } };
  });
  const inspect = () => page.evaluate(() => run({ type: 'playlist', phase: 'inspect', mode: 'toggle',
    id: 'PL_first', videoId: song, nonce: 'first' }));
  assert.equal(await read(), 'absent');
  assert.equal(await inspect(), 'absent');
  await page.evaluate(() => { shelf.firstElementChild.hidden = true; });
  assert.equal(await read(), 'unknown');
  await page.evaluate(() => { shelf.firstElementChild.hidden = false; total.textContent = '1 song'; });
  assert.equal(await inspect(), 'unknown');
  await page.evaluate(() => { total.textContent = '0 songs'; shelf.data.continuations = [{}]; });
  assert.equal(await inspect(), 'unknown');
  await page.evaluate(() => {
    delete shelf.data.continuations;
    shelf.append(document.createElement('ytmusic-responsive-list-item-renderer'));
  });
  assert.equal(await inspect(), 'unknown');
});

test('playlist partial matches prove a lower bound without authorizing an edit or caching absence', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span id="total" class="second-subtitle">트랙 3개</span></ytmusic-responsive-header-renderer>`);
    shelf.data.continuations = [{}];
  });
  const check = async (expected, videoId = 'aaaaaaaaaaa') => {
    const results = await page.evaluate(async videoId => {
      const target = { id: 'PL_first', videoId };
      return [
        await run({ ...target, type: 'playlist-membership', revision: 'same' }),
        await run({ ...target, type: 'playlist', mode: 'toggle', phase: 'inspect',
          nonce: 'check', dispatchBy: Date.now() + 1000 }),
      ];
    }, videoId);
    assert.deepEqual(results, [expected, expected]);
  };
  await check('found');
  await check('unknown', 'bbbbbbbbbbb');
  await page.evaluate(() => { delete shelf.data.continuations; });
  await check('found');
  await page.evaluate(() => { trackRow.querySelector('a').href = '/watch?v=bbbbbbbbbbb'; });
  await check('unknown');
  await page.evaluate(() => {
    trackRow.querySelector('a').href = '/watch?v=aaaaaaaaaaa';
    shelf.data.contents[0].musicResponsiveListItemRenderer.playlistItemData.playlistSetVideoId = 'different';
  });
  await check('unknown');
  await page.evaluate(() => {
    const extra = trackRow.cloneNode(true);
    extra.removeAttribute('id');
    extra.data = structuredClone(trackRow.data);
    shelf.append(extra);
    shelf.data.contents = [trackRow, extra].map(row => ({ musicResponsiveListItemRenderer: structuredClone(row.data) }));
  });
  await check('unknown'); // One occurrence drawn twice.
  await page.evaluate(() => {
    shelf.lastElementChild.data.playlistItemData.playlistSetVideoId = 'second';
    shelf.data.contents[1].musicResponsiveListItemRenderer.playlistItemData.playlistSetVideoId = 'second';
  });
  await check('duplicate');
  await page.evaluate(() => {
    shelf.lastElementChild.remove();
    shelf.data.contents.pop();
    return run({ type: 'playlist', mode: 'toggle', phase: 'edited', before: 'present',
      removedEntry: 'set-1', id: 'PL_first', videoId: song, nonce: 'old', dispatchBy: Date.now() + 1000 });
  });
  await check('unknown');
  await page.evaluate(() => {
    shelf.replaceChildren();
    shelf.data.contents = [];
    total.textContent = '0 songs';
  });
  await check('absent');
});

test('large playlist retries skip unchanged rows and only send a complete index when requested', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_large');
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span class="second-subtitle" id="total">301 songs</span></ytmusic-responsive-header-renderer>
      <ytmusic-playlist-shelf-renderer id="shelf"></ytmusic-playlist-shelf-renderer>`);
    const contents = Array.from({ length: 300 }, (_, i) => {
      const row = document.createElement('ytmusic-responsive-list-item-renderer');
      row.textContent = 'Song';
      row.data = { playlistItemData: { videoId: String(i).padStart(11, '0') } };
      shelf.append(row);
      return { musicResponsiveListItemRenderer: row.data };
    });
    shelf.data = { playlistId: 'PL_large', contents };
  });
  const read = (options = {}) => page.evaluate(options => run({
    type: 'popup-membership', id: 'PL_large', videoId: 'aaaaaaaaaaa', ...options,
  }), options);
  const partial = await read({ includeTracks: true });
  assert.equal(partial.status, 'unknown');
  assert.equal(partial.tracks, undefined);
  assert.ok(partial.shape);
  const probe = { skipShape: partial.shape };
  assert.deepEqual(await read(probe), { unchanged: true });
  await page.evaluate(() => { total.textContent = '300 songs'; });
  const deck = await read(probe);
  assert.equal(deck.status, 'absent');
  assert.equal(deck.tracks, undefined);
  await page.evaluate(() => { shelf.children[0].data.playlistItemData.videoId = 'aaaaaaaaaaa'; });
  const popup = await read({ includeTracks: true });
  assert.equal(popup.status, 'present');
  assert.equal(popup.tracks.length, 300);
});

test('playlist membership reuses a complete index across songs and discards stale or partial evidence', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_check');
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span id="total" class="second-subtitle">트랙 3개</span></ytmusic-responsive-header-renderer>
      <ytmusic-playlist-shelf-renderer id="shelf"></ytmusic-playlist-shelf-renderer>`);
    const contents = [song, 'bbbbbbbbbbb', 'bbbbbbbbbbb'].map(videoId => {
      const row = document.createElement('ytmusic-responsive-list-item-renderer');
      row.textContent = 'Song';
      row.data = { playlistItemData: { videoId } };
      shelf.append(row);
      return { musicResponsiveListItemRenderer: structuredClone(row.data) };
    });
    shelf.data = { playlistId: 'PL_check', contents };
    const original = performance.now.bind(performance);
    window.elapsed = 0;
    Object.defineProperty(performance, 'now', { value: () => original() + elapsed });
    window.scans = 0;
    const query = shelf.querySelectorAll.bind(shelf);
    shelf.querySelectorAll = selector => {
      if (selector === 'ytmusic-responsive-list-item-renderer') scans++;
      return query(selector);
    };
  });
  const read = (videoId = 'aaaaaaaaaaa', revision = 'one') => page.evaluate(async ({ videoId, revision }) => [
    await run({ type: 'playlist-membership', id: 'PL_check', videoId, revision }), scans,
  ], { videoId, revision });
  assert.deepEqual(await read(), ['present', 1]);
  assert.deepEqual(await read('bbbbbbbbbbb'), ['duplicate', 1]);
  assert.deepEqual(await read('ccccccccccc'), ['absent', 1]);
  await page.evaluate(() => { elapsed += 31000; });
  assert.deepEqual(await read(), ['present', 2]);
  assert.deepEqual(await read(undefined, 'after-edit'), ['present', 3]);
  await page.evaluate(() => { shelf.children[0].data.playlistItemData.videoId = 'ccccccccccc'; });
  assert.deepEqual(await read(undefined, 'after-edit'), ['unknown', 4]);
  await page.evaluate(() => {
    shelf.data.contents[0].musicResponsiveListItemRenderer.playlistItemData.videoId = 'ccccccccccc';
  });
  assert.equal((await read())[0], 'absent');
  await page.evaluate(() => { shelf.data.continuations = [{}]; });
  assert.equal((await read())[0], 'unknown');
  assert.equal((await read('bbbbbbbbbbb'))[0], 'unknown');
  await page.evaluate(() => { delete shelf.data.continuations; });
  assert.equal((await read())[0], 'absent');
  await page.evaluate(() => { shelf.children[0].hidden = true; });
  assert.equal((await read())[0], 'unknown');
  await page.evaluate(() => { shelf.children[0].hidden = false; });
  assert.equal((await read())[0], 'absent');
  await page.evaluate(() => { history.replaceState(null, '', '/playlist?list=PL_other'); });
  assert.equal((await read())[0], 'unknown');
});

test('playlist toggle on the player page refuses a changed song or incomplete list through the final click', async t => {
  const { page } = await openPlayer(t);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    history.replaceState(null, '', '/playlist?list=PL_first');
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span class="second-subtitle" id="total">1 song</span></ytmusic-responsive-header-renderer>`);
  });
  const send = phase => page.evaluate(phase => run({ type: 'playlist', mode: 'remove', toggle: true,
    phase, id: 'PL_first', videoId: 'aaaaaaaaaaa', nonce: 'test', dispatchBy: Date.now() + 1600 }), phase);
  assert.equal((await send('prepare')).status, 'ready');
  await page.evaluate(() => { song = 'bbbbbbbbbbb'; });
  assert.equal((await send('commit')).ok, false);
  await page.evaluate(() => { song = 'aaaaaaaaaaa'; removeMenu.hidden = true; });
  assert.equal((await send('prepare')).status, 'ready');
  await page.evaluate(() => { total.textContent = '2 songs'; });
  assert.equal((await send('commit')).ok, false);
  await page.evaluate(() => { total.textContent = '1 song'; removeMenu.hidden = true; });
  assert.equal((await send('prepare')).status, 'ready');
  assert.equal((await send('commit')).status, 'removed');
  assert.deepEqual(await page.evaluate(() => operations), ['remove:set-1']);
});
