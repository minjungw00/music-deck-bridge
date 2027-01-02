import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve, join } from 'node:path';
import { createBridgeFixture } from '../helpers/bridge.mjs';
import { fixture, installCompactMenu } from '../helpers/music-page.mjs';

test('paired controls survive partial player state and ignore inactive duplicate controls', { timeout: 60000 }, async t => {
  const bridge = await createBridgeFixture(t);
  const extension = resolve(process.env.MDB_TEST_EXTENSION || 'chrome-extension');
  const browser = process.env.MDB_TEST_BROWSER || 'chrome';
  const context = await chromium.launchPersistentContext(join(bridge.directory, 'profile'), {
    channel: browser === 'edge' ? 'msedge' : 'chromium', headless: true,
    executablePath: process.env.MDB_TEST_EXECUTABLE || undefined,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    t.diagnostic(`${browser} engine ${context.browser().version()}`);
    const match = worker => worker.url().endsWith('/background.js');
    const worker = context.serviceWorkers().find(match) ||
      await context.waitForEvent('serviceworker', { predicate: match, timeout: 8000 });
    assert.ok(await worker.evaluate(async ({ port, browser }) => {
      await setLocalPort(port);
      return (await management.pair({ pin: '654321', browser })).ok;
    }, { port: bridge.port, browser }));
    const music = await context.newPage();
    await music.route('**/*', route => route.request().url() === 'https://music.youtube.com/' ?
      route.fulfill({ status: 200, contentType: 'text/html', body: fixture({ followPlayback: true, apiTitle: 'Fixture song' }) }) : route.abort());
    await music.goto('https://music.youtube.com/');
    await music.waitForFunction(() => ready && cued);
    await music.evaluate(() => { initialized = true; });
    const control = async (command, amount = 60) => {
      const result = await worker.evaluate(async ({ command, amount }) => {
        const status = await management.check();
        const player = status.player;
        if (!player) return { ok: false, reason: 'missing-player' };
        return management.control({ command, playerId: player.id, trackKey: player.key, playerTrackId: player.playerTrackId, amount });
      }, { command, amount });
      assert.ok(result.ok, `${command} failed (${result.reason})`);
      return result;
    };
    const waitForPlayer = async matches => {
      const deadline = Date.now() + 5000;
      while (!matches(await worker.evaluate(async () => (await management.check()).player))) {
        assert.ok(Date.now() < deadline, 'player did not synchronize');
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    };
    await waitForPlayer(player => player?.key);
    // No URL video ID. The wide bar adds a linked album after the artist.
    const original = await worker.evaluate(async () => (await management.check()).player);
    assert.equal(original.key, JSON.stringify(['Fixture song', 'Fixture artist']));
    await music.evaluate(() => {
      playerBar.querySelector('.byline').innerHTML =
        '<a href="/channel/a">Fixture artist</a> • <a href="/browse/b">Album</a> • 2026';
      slider.setAttribute('aria-valuenow', slider.value = 27);
    });
    await waitForPlayer(p => p?.volume === 27);
    const identities = () => worker.evaluate(async () =>
      [(await management.check()).player.key, (await localPlayer.check()).player.key]);
    assert.deepEqual(await identities(), [original.key, original.key]);
    const adjust = amount => worker.evaluate(
      input => management.control({ command: 'volume_set', ...input }),
      { playerId: original.id, trackKey: original.key, amount });
    assert.equal((await adjust(31)).ok, true);
    await music.evaluate(() => { playerBar.querySelector('.byline').textContent = 'Fixture artist'; });
    await waitForPlayer(p => p?.volume === 31);
    assert.deepEqual(await identities(), [original.key, original.key]);
    assert.equal((await adjust(27)).ok, true);
    await waitForPlayer(p => p?.volume === 27);
    // Losing the slider must clear the live percentage even with a saved player.
    await music.evaluate(() => { slider.hidden = true; });
    await waitForPlayer(p => p?.controlIssues?.volume === 'hidden');
    const volumes = () => worker.evaluate(async () =>
      [(await management.check()).player.volume, (await localPlayer.check()).player.volume]);
    assert.deepEqual(await volumes(), [null, null]);
    await music.evaluate(() => {
      document.querySelector('audio').volume = 0.07;
      slider.remove();
    });
    await waitForPlayer(p => p?.controlIssues?.volume === 'missing');
    assert.deepEqual(await volumes(), [null, null]);
    assert.equal(await worker.evaluate(async () => (await lastPlayer.get()).volume), 27);
    await music.evaluate(() => {
      slider.hidden = false;
      slider.setAttribute('aria-valuenow', slider.value = 0);
      playerBar.append(slider);
    });
    await waitForPlayer(p => p?.volume === 0 && !p.controlIssues?.volume);
    assert.deepEqual(await volumes(), [0, 0]);
    assert.equal(await worker.evaluate(async () => (await lastPlayer.get()).volume), 0);
    await music.evaluate(() => slider.setAttribute('aria-valuenow', slider.value = 50));
    await waitForPlayer(p => p?.volume === 50);
    // A responsive layout can leave a complete but hidden bar before the live one.
    await music.evaluate(() => {
      const ghost = document.createElement('ytmusic-player-bar');
      ghost.id = 'inactive';
      ghost.style.visibility = 'hidden';
      ghost.innerHTML = '<span class="title">Wrong player</span><button class="volume"></button>';
      ghost.onclick = () => { document.body.dataset.wrongPlayer = 'clicked'; };
      playerBar.before(ghost);
    });
    await control('mute');
    await waitForPlayer(p => p?.title === 'Fixture song' && p.muted);
    await music.evaluate(() => playerBar.after(document.querySelector('#inactive')));
    await control('mute');
    await waitForPlayer(p => p?.title === 'Fixture song' && !p.muted);
    assert.equal(await music.evaluate(() => document.body.dataset.wrongPlayer), undefined);
    await music.evaluate(() => document.querySelector('#inactive').remove());
    await music.evaluate(installCompactMenu);
    await waitForPlayer(p => p?.controlIssues?.like === 'hidden' && p.rating === null &&
      p.repeatMode === 'NONE' && p.shuffleEnabled === false);
    for (const [command, field, value] of [['repeat', 'repeatMode', 'ALL'], ['repeat', 'repeatMode', 'ONE'],
      ['repeat', 'repeatMode', 'NONE'], ['shuffle', 'shuffleEnabled', true], ['shuffle', 'shuffleEnabled', false]]) {
      await control(command);
      await waitForPlayer(player => player?.[field] === value);
      assert.equal(await music.evaluate(() => playerBar.querySelector('#expanding-menu').getAttribute('aria-hidden')), 'true');
    }
    await music.evaluate(() => restoreLayout());
    await waitForPlayer(p => p?.rating === 'INDIFFERENT' && !p.controlIssues?.like);
    // Music maps several slider positions to one player gain. The closed
    // compact menu exposes an expander but neither mute button is visible.
    await music.evaluate(() => {
      const media = document.querySelector('audio');
      media.volume = 0.07;
      api.getVolume = () => Math.round(media.volume * 100);
      api.mute = () => { media.muted = muted = true; };
      api.unMute = () => { media.muted = muted = false; };
      const button = playerBar.querySelector('.volume');
      window.originalMute = button.onclick;
      button.onclick = () => {
        media.muted = muted = !muted;
        slider.value = muted ? 0 : 25;
        slider.setAttribute('aria-valuenow', slider.value);
      };
    });
    await control('volume_set', 27);
    const tryMute = () => worker.evaluate(() => performBrowserCommand({ type: 'mute', expiresAt: Date.now() + 450 }));
    for (const [type, amount] of [['volume_delta', 4], ['volume_set', 31]]) {
      await music.evaluate(() => {
        slider.addEventListener('change', event => {
          event.stopImmediatePropagation();
          slider.value = 27;
        }, { once: true, capture: true });
      });
      assert.equal(await worker.evaluate(({ type, amount }) => performBrowserCommand({
        type, amount, expiresAt: Date.now() + 600,
      }), { type, amount }), false, type + ' was rejected by the page');
      assert.equal(await music.evaluate(() => slider.value), 27);
    }
    await control('mute');
    // The isolated script can see the disabled button, but only MAIN can
    // keep a failed unmute attached to the exact level saved by the Deck.
    for (const mode of ['disabled', 'conflict']) {
      await music.evaluate(mode => {
        if (mode === 'disabled') playerBar.querySelector('.volume').disabled = true;
        else api.isMuted = () => false;
      }, mode);
      assert.equal(await tryMute(), false, mode);
      await waitForPlayer(p => p?.muted && p.volume === 0 && p.controlIssues?.mute ===
        (mode === 'disabled' ? 'disabled' : 'missing'));
      await music.evaluate(() => {
        playerBar.querySelector('.volume').disabled = false;
        api.isMuted = () => muted;
      });
      assert.equal(await worker.evaluate(() => performBrowserCommand({
        type: 'volume_delta', amount: 4, expiresAt: Date.now() + 600,
      })), false, mode);
      assert.deepEqual(await music.evaluate(() => [muted, slider.value]), [true, 0]);
      await control('mute');
      assert.deepEqual(await music.evaluate(() => [muted, slider.value]), [false, 27]);
      await control('mute');
    }
    await music.evaluate(() => {
      playerBar.querySelector('.volume').addEventListener('click', event => event.stopImmediatePropagation(),
        { once: true, capture: true });
    });
    assert.equal(await tryMute(), false, 'ignored unmute must fail without a second click');
    assert.equal(await worker.evaluate(() => performBrowserCommand({
      type: 'volume_delta', amount: 4, expiresAt: Date.now() + 600,
    })), false, 'a new command after an ignored unmute cannot overwrite the retained gain');
    assert.deepEqual(await music.evaluate(() => [muted, slider.value]), [true, 0]);
    await control('mute');
    assert.equal(await music.evaluate(() => slider.value), 27);
    await control('volume_delta', 4);
    assert.equal(await music.evaluate(() => slider.value), 31);
    // Switch layouts while muted. The new slider renders late and the site
    // rounds it again after its first change event.
    await control('volume_set', 27);
    await control('mute');
    await music.evaluate(() => {
      const button = playerBar.querySelector('.volume');
      const click = button.onclick;
      button.onclick = () => {
        click();
        button.onclick = click;
        slider.style.display = 'none';
        slider.value = 0;
        setTimeout(() => {
          const menu = slider.cloneNode();
          menu.id = 'expand-volume-slider';
          menu.style.display = '';
          const render = value => {
            menu.value = slider.value = value;
            for (const item of [menu, slider]) item.setAttribute('aria-valuenow', value);
          };
          menu.addEventListener('change', () => render(menu.value));
          menu.addEventListener('change', () => setTimeout(() => render(25), 250), { once: true });
          playerBar.append(menu);
          render(25);
        }, 420);
      };
    });
    await control('mute');
    assert.equal(await music.evaluate(() => playerBar.querySelector('#expand-volume-slider').value), 27);
    await control('volume_delta', 4);
    assert.equal(await music.evaluate(() => slider.value), 31);
    await music.evaluate(() => {
      playerBar.querySelector('#expand-volume-slider').remove();
      slider.style.display = '';
    });
    // A desktop mute zeros the slider. In a closed compact menu the API
    // unmutes the media without ever updating that zero.
    await control('volume_set', 27);
    await control('mute');
    assert.equal(await music.evaluate(() => slider.value), 0);
    await music.evaluate(() => {
      playerBar.querySelector('.volume').style.display = 'none';
      playerBar.insertAdjacentHTML('beforeend',
        '<button class="expand-button">Controls</button><button id="expand-volume" style="display:none">Mute</button>');
    });
    await control('mute');
    assert.deepEqual(await music.evaluate(() => [muted, slider.value]), [false, 27]);
    await control('volume_delta', 4);
    assert.equal(await music.evaluate(() => slider.value), 31);
    await music.evaluate(() => { playerBar.querySelector('.expand-button').disabled = true; });
    assert.equal(await tryMute(), false, 'a disabled compact menu must stay disabled');
    await music.evaluate(() => {
      playerBar.querySelector('.expand-button').disabled = false;
      playerBar.querySelector('.volume').style.display = '';
      playerBar.querySelector('.volume').disabled = true;
    });
    assert.equal(await tryMute(), false, 'a disabled visible button must block the API');
    await music.evaluate(() => {
      playerBar.querySelector('.volume').disabled = false;
      playerBar.querySelector('.volume').style.display = 'none';
    });
    await control('mute');
    assert.deepEqual(await music.evaluate(() => [muted, slider.value]), [true, 31]);
    await control('mute');
    assert.deepEqual(await music.evaluate(() => [muted, slider.value]), [false, 31]);
    await music.evaluate(() => {
      api.mute();
      api.unMute = () => {};
    });
    assert.equal(await tryMute(), false, 'an ignored compact unmute must not be acknowledged');
    await music.evaluate(() => {
      document.querySelector('audio').muted = muted = false;
      const button = playerBar.querySelector('.volume');
      button.style.display = '';
      button.onclick = window.originalMute;
      delete window.originalMute;
      playerBar.querySelector('.expand-button').remove();
      playerBar.querySelector('#expand-volume').remove();
      delete api.getVolume;
      delete api.mute;
      delete api.unMute;
    });
    await music.evaluate(() => {
      for (const selector of ['.volume', '.repeat', '.shuffle', '#button-shape-like button']) {
        const real = document.querySelector(selector);
        const duplicate = real.cloneNode();
        duplicate.hidden = true;
        duplicate.disabled = true;
        real.before(duplicate);
      }
    });
    assert.equal(await worker.evaluate(async () => (await management.check()).browser), browser);
    await control('toggle');
    await control('next');
    assert.equal(await music.evaluate(() => index), 3);
    await control('prev');
    assert.equal(await music.evaluate(() => index), 2);
    for (const command of ['like', 'like', 'dislike', 'dislike', 'repeat', 'shuffle', 'mute', 'volume_set']) {
      await control(command);
    }
    assert.deepEqual(await music.evaluate(() => [playerBar.repeatMode, playerBar.shuffleOn, muted, slider.value,
      document.querySelector('ytmusic-like-button-renderer').getAttribute('like-status')]), ['ALL', true, true, 60, 'INDIFFERENT']);
    await music.evaluate(() => {
      playerBar.queue.getItems = () => [];
      api.isMuted = () => { throw Error('optional observation'); };
      const real = document.querySelector('.play-pause-button');
      const duplicate = real.cloneNode();
      duplicate.hidden = true;
      duplicate.disabled = true;
      real.before(duplicate);
    });
    await control('toggle');
    assert.equal(await music.evaluate(() => playing), false);
    await music.evaluate(() => {
      api.isMuted = () => muted;
      playerBar.queue.getItems = () => shuffleOrder;
      playerBar.setAttribute('aria-disabled', 'true');
    });
    const failure = await worker.evaluate(async () => {
      await performBrowserCommand({ type: 'next', id: 'disabled', expiresAt: Date.now() + 600 });
      return browserChannel.lastFailure;
    });
    assert.equal(failure.reason, 'player-not-ready');
    assert.equal(failure.button, 'disabled');
    assert.equal(failure.disabledBy, 'ancestor');
    assert.deepEqual(await music.evaluate(() => [playing, index]), [false, 2]);
    // The reported shape has a loaded paused medium and UNSTARTED API.
    await music.evaluate(() => {
      const state = api.getPlayerState;
      api.getPlayerState = () => playing ? 1 : -1;
      window.originalState = state;
    });
    await control('toggle');
    assert.equal(await music.evaluate(() => playing), true);
    await control('toggle');
    assert.deepEqual(await music.evaluate(() => [playing, playbackInputs.slice(-2)]), [false, ['play', 'pause']]);
    await music.evaluate(() => { api.getPlayerState = window.originalState; });
    // A visible control can explicitly advertise its own enabled state on
    // a stale aria-disabled bar. A native disabled ancestor still wins.
    await music.evaluate(() => {
      for (const el of playerBar.querySelectorAll('.next-button, .previous-button, .shuffle, .repeat, .volume, #button-shape-like button')) {
        el.setAttribute('aria-disabled', 'false');
      }
    });
    for (const command of ['next', 'prev', 'like', 'repeat', 'shuffle', 'mute']) await control(command);
    assert.deepEqual(await music.evaluate(() => [index, playerBar.repeatMode, playerBar.shuffleOn, muted,
      document.querySelector('ytmusic-like-button-renderer').getAttribute('like-status')]), [2, 'ONE', false, false, 'LIKE']);
    await music.evaluate(() => playerBar.setAttribute('disabled', ''));
    assert.equal(await worker.evaluate(() => performBrowserCommand({ type: 'next', expiresAt: Date.now() + 250 })), false);
    assert.equal(await worker.evaluate(() => browserChannel.lastFailure.reason), 'player-not-ready');
    assert.equal(await music.evaluate(() => index), 2);
    await waitForPlayer(player => player?.rating === null && player.controlIssues?.like === 'disabled');
    await music.evaluate(() => playerBar.removeAttribute('disabled'));
    await waitForPlayer(player => player?.rating === 'LIKE' && !player.controlIssues?.like);
    await control('like');
    // The rating is unavailable while the rest of the player works. Its
    // deadline must not delay transport, or move a click across a reload.
    await music.evaluate(() => playerBar.removeAttribute('aria-disabled'));
    const startDisabledRating = async () => worker.evaluate(async () => {
      const { player } = await management.check();
      const send = chrome.tabs.sendMessage.bind(chrome.tabs);
      const attempted = new Promise(resolve => {
        chrome.tabs.sendMessage = async (...args) => {
          if (args[1].type !== 'bridge-command' || args[1].command.type !== 'like') return send(...args);
          // Disable only after the bridge has accepted the displayed rating.
          // A known disabled rating is rejected before delivery.
          await chrome.scripting.executeScript({ target: { tabId: args[0] }, func: () => {
            document.querySelector('ytmusic-like-button-renderer').setAttribute('aria-disabled', 'true');
          } });
          const result = await send(...args);
          if (result?.retry) resolve(result.diagnostic?.button);
          return result;
        };
      });
      globalThis.ratingDone = false;
      globalThis.ratingTest = management.control({ command: 'like', playerId: player.id, trackKey: player.key,
        playerTrackId: player.playerTrackId })
        .finally(() => { globalThis.ratingDone = true; });
      try { return await Promise.race([attempted, ratingTest]); }
      finally { chrome.tabs.sendMessage = send; }
    });
    // Next can invalidate the rating before its own acknowledgement arrives.
    // Check cancellation on the song change separately from a document reload.
    await waitForPlayer(player => player?.rating === 'INDIFFERENT');
    assert.equal(await startDisabledRating(), 'disabled');
    await control('next');
    assert.equal(await music.evaluate(() => index), 3);
    assert.equal((await worker.evaluate(() => ratingTest)).reason, 'player-changed');
    assert.equal(await music.evaluate(() =>
      document.querySelector('ytmusic-like-button-renderer').getAttribute('like-status')), 'INDIFFERENT');
    await music.evaluate(() => document.querySelector('ytmusic-like-button-renderer').removeAttribute('aria-disabled'));
    await waitForPlayer(player => player?.playerTrackId === 'ddddddddddd' && player.rating === 'INDIFFERENT');
    assert.equal(await startDisabledRating(), 'disabled');
    await control('toggle');
    assert.equal(await music.evaluate(() => playing), false);
    assert.equal(await worker.evaluate(() => ratingDone), false);
    await music.reload();
    const rating = await worker.evaluate(() => ratingTest);
    assert.equal(rating.ok, false);
    const changed = await worker.evaluate(() => browserChannel.lastFailure);
    assert.equal(changed.command, 'like');
    assert.equal(changed.documentChanged, true);
    await music.waitForFunction(() => ready && cued);
    assert.deepEqual(await music.evaluate(() => [playing, index,
      document.querySelector('ytmusic-like-button-renderer').getAttribute('like-status')]), [false, 2, 'INDIFFERENT']);
    // Some versions only reorder the queue. Fresh wrappers for the same
    // video IDs are not a shuffle, and replacement songs are not a permutation.
    await music.evaluate(() => {
      legacyShuffle = true;
      playerBar.queue.getItems = () => shuffleOrder.map(videoId => ({ playlistPanelVideoRenderer: { videoId } }));
    });
    assert.equal((await control('shuffle')).queueReordered, true);
    assert.equal(await music.evaluate(() => shuffleOrder.join('')), 'cba');
    await music.evaluate(() => {
      playerBar.querySelector('.shuffle').onclick = () => { shuffleOrder[1] = 'replacement'; };
    });
    assert.equal(await worker.evaluate(() => performBrowserCommand({ type: 'shuffle', expiresAt: Date.now() + 380 })), false);
    await music.evaluate(() => {
      const button = playerBar.querySelector('.shuffle');
      button.onclick = () => button.setAttribute('aria-pressed', 'true');
      button.setAttribute('aria-pressed', 'false');
    });
    assert.equal((await control('shuffle')).queueReordered, undefined);
    assert.equal(await music.evaluate(() => playerBar.shuffleOn), false);
    await waitForPlayer(player => player?.shuffleEnabled === true);

    await music.evaluate(() => { initialized = true; });
    await waitForPlayer(player => player?.playerTrackId === 'ccccccccccc');
    // The live site changes the original rating and the title in one DOM
    // batch. By the time an observer runs the title already belongs to Next.
    await music.evaluate(() => {
      const renderer = document.querySelector('ytmusic-like-button-renderer');
      renderer.querySelector('#button-shape-dislike button').onclick = () => {
        rate('DISLIKE');
        document.querySelector('ytmusic-player-bar .title').textContent = 'Next in the same batch';
        setTimeout(() => renderer.setAttribute('like-status', 'INDIFFERENT'), 150);
      };
    });
    await control('dislike');
    await music.waitForFunction(() => document.querySelector('ytmusic-like-button-renderer')
      .getAttribute('like-status') === 'INDIFFERENT');
    await music.evaluate(() => {
      document.querySelector('ytmusic-player-bar .title').textContent = 'Fixture song';
      delete document.body.dataset.dislike;
    });
    await waitForPlayer(player => player?.title === 'Fixture song' && player.rating === 'INDIFFERENT');
    // Music can acknowledge Dislike and advance before the next polling tick.
    await music.evaluate(() => {
      const renderer = document.querySelector('ytmusic-like-button-renderer');
      renderer.querySelector('#button-shape-dislike button').onclick = () => {
        queueMicrotask(() => {
          rate('DISLIKE');
          queueMicrotask(() => {
            document.querySelector('ytmusic-player-bar .title').textContent = 'Next song';
            renderer.setAttribute('like-status', 'INDIFFERENT');
          });
        });
      };
    });
    await control('dislike');
    assert.equal(await music.evaluate(() => document.body.dataset.dislike), '1');
    await music.evaluate(() => {
      const renderer = document.querySelector('ytmusic-like-button-renderer');
      renderer.querySelector('#button-shape-dislike button').onclick = () => {
        // A rating on the replacement song proves nothing about the input.
        document.querySelector('ytmusic-player-bar .title').textContent = 'Another song';
        rate('DISLIKE');
      };
    });
    await music.evaluate(() => { index = (index + 1) % tracks.length; playerTitle = 'Next song'; });
    await waitForPlayer(player => player?.title === 'Next song' && player.playerTrackId);
    const mistaken = await worker.evaluate(async () => {
      const { player } = await management.check();
      return performBrowserCommand({ type: 'dislike', preferredTabId: Number(player.id), trackKey: player.key,
        playerTrackId: player.playerTrackId });
    });
    assert.equal(mistaken, false);
    assert.equal(await worker.evaluate(() => browserChannel.lastFailure.reason), 'player-changed');
    assert.equal(await music.evaluate(() => document.body.dataset.dislike), '2');
    assert.ok(await worker.evaluate(async () => (await management.unpair()).ok));
  } finally {
    await context.close();
  }
});

async function expectBlockedRating(worker, waitFor, command) {
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.rating === null));
  for (const local of [true, false]) {
    const { player, reason } = await worker.evaluate(async ({ command, local }) => {
      const service = local ? localPlayer : management;
      const { player } = await service.check();
      const result = await service.control({ command, playerId: player.id, trackKey: player.key,
        ...MusicDeckCommandPolicy.targetFields(command, player) });
      return { player, reason: result.reason };
    }, { command, local });
    assert.equal(player.rating, null);
    assert.equal(player.trackEpoch, undefined);
    assert.equal(player.playerTrackId, undefined);
    assert.equal(reason, 'player-not-ready');
  }
}

async function pairedControlFixture(t, playerOptions = {}) {
  let context;
  t.after(() => context?.close());
  const bridge = await createBridgeFixture(t);
  const extension = resolve(process.env.MDB_TEST_EXTENSION || 'chrome-extension');
  const browser = process.env.MDB_TEST_BROWSER || 'chrome';
  context = await chromium.launchPersistentContext(join(bridge.directory, 'profile'), {
    channel: browser === 'edge' ? 'msedge' : 'chromium', headless: true,
    executablePath: process.env.MDB_TEST_EXECUTABLE || undefined,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  await worker.evaluate(async ({ port, browser }) => {
    await setLocalPort(port);
    if (!(await management.pair({ pin: '654321', browser })).ok) throw Error('pairing failed');
    const original = fetch;
    globalThis.results = [];
    globalThis.fetch = async (url, options) => {
      if (url.endsWith('/browser-result')) results.push(JSON.parse(options.body).reason || 'ok');
      return original(url, options);
    };
  }, { port: bridge.port, browser });
  const music = 'https://music.youtube.com/';
  await context.route(music + '**', route => route.fulfill({ contentType: 'text/html', body: fixture({ apiTitle: 'Fixture song', ...playerOptions }) }));
  const waitFor = async check => {
    const end = performance.now() + 5000;
    while (!await check()) {
      assert.ok(performance.now() < end, 'timed out waiting for worker');
      await new Promise(resolve => setTimeout(resolve, 35));
    }
  };
  const press = async type => {
    const count = await worker.evaluate(async type => {
      const before = results.length;
      await post('/__test/event', { token: await pairedToken(), event: { event: 'keyDown',
        action: 'io.github.minjungw00.musicdeckbridge.' + type, context: type, payload: {} } });
      return before;
    }, type);
    await waitFor(() => worker.evaluate(n => results.length > n, count));
    return worker.evaluate(n => results[n], count);
  };
  return { context, worker, music, waitFor, press };
}

test('Deck and popup can start a loaded song without the queue and respect a site pause', async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t, { followPlayback: true });
  const page = await context.newPage();
  await page.goto(music);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => {
    initialized = true;
    api.getPlayerState = () => playing ? 1 : -1;
    playerBar.queue.getItems = () => [];
  });
  await waitFor(() => worker.evaluate(async () => !!(await management.check()).player?.key));
  const toggle = local => worker.evaluate(async local => {
    const route = local ? localPlayer : management;
    const player = (await route.check()).player;
    return route.control({ command: 'toggle', playerId: player.id, trackKey: player.key });
  }, local);
  assert.equal(await press('toggle'), 'ok');
  assert.equal(await page.evaluate(() => playing), true);
  await page.locator('.play-pause-button').click();
  // Wait past the first startup recovery interval. No follow-up input
  // should be armed for a song that was already loaded.
  await page.waitForTimeout(1200);
  assert.deepEqual(await page.evaluate(() => [playing, document.body.dataset.toggle, playbackInputs]), [false, '2', []]);
  await page.evaluate(() => { playerBar.queue.getItems = () => { throw Error('queue unavailable'); }; });
  for (const local of [false, true]) {
    assert.equal((await toggle(local)).ok, true);
    assert.equal(await page.evaluate(() => playing), true);
    assert.equal(await press('toggle'), 'ok');
    assert.equal(await page.evaluate(() => playing), false);
  }
  assert.deepEqual(await page.evaluate(() => [index, document.body.dataset.toggle, playbackInputs]), [2, '4', ['pause', 'pause']]);
});

test('two discarded Music tabs never accept a rating based on tab order', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const selected = () => worker.evaluate(async () => (await management.check()).player?.key);
  for (const id of ['aaaaaaaaaaa', 'bbbbbbbbbbb']) {
    const page = await context.newPage();
    await page.goto(music + 'watch?v=' + id);
    await page.bringToFront();
    await waitFor(async () => await selected() === id);
  }
  await context.newPage();
  await worker.evaluate(async () => {
    for (const tab of await chrome.tabs.query({ url: 'https://music.youtube.com/*' })) {
      if (!(await chrome.tabs.discard(tab.id)).discarded) throw Error('not discarded');
    }
  });
  await waitFor(async () => !await selected());
  for (const [i, type] of ['like', 'dislike'].entries()) {
    await worker.evaluate(async ({ type, i }) => {
      if (i) {
        const tabs = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
        await chrome.tabs.move(tabs[1].id, { index: 0 });
      }
      await post('/__test/event', { token: await pairedToken(), event: { event: 'keyDown',
        action: 'io.github.minjungw00.musicdeckbridge.' + type, context: type, payload: {} } });
    }, { type, i });
    await waitFor(() => worker.evaluate(i => results.length > i, i));
    assert.equal(await worker.evaluate(i => results[i], i), 'target-ambiguous');
    assert.deepEqual(await worker.evaluate(async () =>
      (await chrome.tabs.query({ url: 'https://music.youtube.com/*' })).map(tab => tab.discarded)), [true, true]);
  }
});

test('Deck ratings cannot follow the old URL when the player has advanced', { timeout: 25000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; });
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.key === 'aaaaaaaaaaa'));
  for (const i of [1, 0]) {
    await page.evaluate(i => {
      index = i;
      playerBar.querySelector('.title').textContent = i ? 'Another song' : 'Fixture song';
    }, i);
    for (const type of ['like', 'dislike']) {
      if (i) await expectBlockedRating(worker, waitFor, type);
      else {
        await waitFor(() => worker.evaluate(async () => (await management.check()).player?.key === 'aaaaaaaaaaa'));
        assert.equal(await press(type), 'ok');
      }
      assert.equal(await page.evaluate(type => Number(document.body.dataset[type] || 0), type), i ? 0 : 1);
    }
  }
});

test('ratings wait for a new URL, player ID and visible title to agree', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  const live = () => worker.evaluate(async () => (await management.check()).player?.key);
  const saved = () => worker.evaluate(async () => lastPlayer.get());
  await waitFor(async () => await live() === 'aaaaaaaaaaa');
  await page.evaluate(() => {
    initialized = true;
    window.originalVideoData = api.getVideoData;
    api.getVideoData = () => ({ video_id: '' });
    history.replaceState(null, '', '/watch?v=bbbbbbbbbbb');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await waitFor(async () => {
    const record = await saved();
    return record?.displayOnly && !record.trackId;
  });
  for (const command of ['like', 'dislike']) {
    if (command === 'dislike') {
      await page.evaluate(() => { index = 1; playerTitle = 'Next song'; api.getVideoData = originalVideoData; });
    }
    await expectBlockedRating(worker, waitFor, command);
    assert.equal(await page.evaluate(type => document.body.dataset[type], command), undefined);
    assert.equal((await saved()).displayOnly, true);
  }
  await page.evaluate(() => { playerBar.querySelector('.title').textContent = 'Next song'; });
  await waitFor(async () => await live() === 'bbbbbbbbbbb');
  assert.equal((await saved()).trackId, 'bbbbbbbbbbb');
  assert.equal(await press('like'), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
});

test('a compact queue click cannot follow a playlist change while opening the menu', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa&list=PLfirst');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; });
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.key === 'aaaaaaaaaaa'));
  for (const type of ['repeat', 'shuffle']) {
    for (const change of ['other', 'return', 'song-return', 'title-return', 'title-batch', null]) {
      await page.evaluate(() => history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLfirst'));
      await page.evaluate(installCompactMenu);
      await page.evaluate(change => {
        window.queueClicks = [];
        for (const kind of ['repeat', 'shuffle']) {
          playerBar.querySelector('#expand-' + kind).addEventListener('click', () => queueClicks.push(kind));
        }
        const opener = playerBar.querySelector('.expand-button');
        const open = opener.onclick;
        opener.onclick = () => {
          const opening = playerBar.querySelector('#expanding-menu').hasAttribute('aria-hidden');
          open();
          if (opening && change === 'song-return') {
            history.replaceState({}, '', '/watch?v=bbbbbbbbbbb&list=PLfirst');
            history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLfirst');
          } else if (opening && (change === 'title-return' || change === 'title-batch')) {
            playerBar.querySelector('.title').textContent = 'Other';
            const restore = () => { playerBar.querySelector('.title').textContent = 'Fixture song'; };
            if (change === 'title-batch') restore();
            else queueMicrotask(restore);
          } else if (opening && change) {
            history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLsecond');
            if (change === 'return') history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLfirst');
            else playerBar.queue.getItems = () => ['a', 'other'];
          }
        };
      }, change);
      await page.evaluate(() => document.dispatchEvent(new Event('yt-navigate-finish')));
      await waitFor(() => worker.evaluate(async () => {
        const { player } = await management.check();
        const current = (await localPlayer.check()).player;
        return player?.playlistId === 'PLfirst' && player.playlistEpoch === current?.playlistEpoch &&
          player.trackEpoch === current.trackEpoch;
      }));
      const stalePopup = await worker.evaluate(async command => {
        const { player } = await management.check();
        return management.control({ command, playerId: player.id, trackKey: player.key, playlistId: 'PLother' });
      }, type);
      assert.equal(stalePopup.reason, 'player-changed');
      const changedList = change === 'other' || change === 'return';
      assert.equal(await press(type), changedList ? 'player-changed' : 'ok', type + ' ' + change);
      assert.deepEqual(await page.evaluate(() => queueClicks), changedList ? [] : [type], type + ' ' + change);
      await page.evaluate(() => restoreLayout());
    }
  }
});

test('ratings without a URL video ID bind to the API song before delivery', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { playerTitle = 'Shared title'; playerBar.querySelector('.title').textContent = 'Shared title'; });
  await waitFor(() => worker.evaluate(async () => {
    const { player } = await management.check();
    return player?.title === 'Shared title' && !player.playerTrackId;
  }));
  const captured = await worker.evaluate(async () => {
    const { player } = await management.check();
    return { playerId: player.id, trackKey: player.key };
  });
  await page.evaluate(() => { initialized = true; index = 0; });
  await waitFor(() => worker.evaluate(async () => {
    const { player } = await management.check();
    return player?.title === 'Shared title' && player.playerTrackId === 'aaaaaaaaaaa';
  }));
  // The ID was unavailable when the popup displayed the input. Even an
  // identical title and artist cannot bind that old input to a later ID.
  for (const command of ['like', 'dislike']) {
    const reasons = await worker.evaluate(async input => [
      (await management.control(input)).reason, (await localPlayer.control(input)).reason,
    ], { ...captured, command });
    assert.deepEqual(reasons, ['player-not-ready', 'player-not-ready']);
  }
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.like, document.body.dataset.dislike]), [undefined, undefined]);
  const stalePopup = await worker.evaluate(async () => {
    const { player } = await management.check();
    return management.control({ command: 'like', playerId: player.id, trackKey: player.key, playerTrackId: 'bbbbbbbbbbb' });
  });
  assert.equal(stalePopup.reason, 'player-changed');
  assert.equal(await page.evaluate(() => document.body.dataset.like), undefined);
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (id, message, options) => {
      if (message.type === 'bridge-command') await new Promise(resolve => { globalThis.release = resolve; });
      return send(id, message, options);
    };
  });
  for (const type of ['like', 'dislike']) {
    for (const change of [true, false]) {
      const pending = press(type);
      await waitFor(() => worker.evaluate(() => !!globalThis.release));
      if (change) await page.evaluate(() => { index = 1; });
      await worker.evaluate(() => { release(); globalThis.release = null; });
      assert.equal(await pending, change ? 'player-changed' : 'ok');
      assert.equal(await page.evaluate(type => Number(document.body.dataset[type] || 0), type), change ? 0 : 1);
      if (change) {
        await page.evaluate(() => { index = 0; });
        await waitFor(() => worker.evaluate(async () => (await management.check()).player?.playerTrackId === 'aaaaaaaaaaa'));
      }
    }
  }
});

test('a missing API reading cannot downgrade a known rating target to labels', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; index = 0; window.getId = api.getVideoData; });
  const live = () => worker.evaluate(async () => (await management.check()).player);
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (...args) => {
      if (args[1].type === 'bridge-command') await new Promise(resolve => { globalThis.release = resolve; });
      return send(...args);
    };
  });
  for (const type of ['like', 'dislike']) {
    // Mute is the sync marker for the missing ID. Publish it on both
    // player surfaces so this is a real transition, not an API conflict.
    await page.evaluate(() => { index = 0; document.querySelector('audio').muted = muted = false; });
    await waitFor(async () => {
      const player = await live();
      return player?.playerTrackId === 'aaaaaaaaaaa' && !player.muted;
    });
    const pending = press(type);
    await waitFor(() => worker.evaluate(() => !!globalThis.release));
    await page.evaluate(() => {
      api.getVideoData = () => ({ video_id: '' });
      document.querySelector('audio').muted = muted = true;
    });
    await waitFor(async () => (await live())?.muted);
    await expectBlockedRating(worker, waitFor, type);
    await page.evaluate(() => { index = 1; playerTitle = ''; api.getVideoData = getId; });
    await worker.evaluate(() => { release(); globalThis.release = null; });
    assert.equal(await pending, 'player-changed');
    assert.equal(await page.evaluate(type => document.body.dataset[type], type), undefined);
  }
});

test('a rating change on an identically labelled successor cannot confirm the original click', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music);
  await page.waitForFunction(() => ready && cued);
  for (const type of ['like', 'dislike']) for (const switchFirst of [true, false]) {
    await page.evaluate(({ type, switchFirst }) => {
      initialized = true; index = 0;
      const renderer = playerBar.querySelector('ytmusic-like-button-renderer');
      renderer.setAttribute('like-status', 'INDIFFERENT');
      window.clicked = [];
      renderer.querySelector('#button-shape-' + type + ' button').onclick = () => {
        clicked.push(tracks[index]);
        if (switchFirst) index = 1;
        setTimeout(() => renderer.setAttribute('like-status', type.toUpperCase()), 90);
      };
    }, { type, switchFirst });
    await waitFor(() => worker.evaluate(async () => {
      const { player } = await management.check();
      return player?.playerTrackId === 'aaaaaaaaaaa' && player.rating === 'INDIFFERENT';
    }));
    assert.equal(await press(type), switchFirst ? 'player-changed' : 'ok');
    assert.deepEqual(await page.evaluate(() => clicked), ['aaaaaaaaaaa']);
  }
});

// Both cases start with the same ID, title and rating. Give each a new
// bridge so a late sync from the first click cannot satisfy the second setup.
for (const advance of [false, true]) {
  const target = advance ? 'the next song' : 'the same song';
  test(`${target} can render Dislike before its title in one mutation batch`, { timeout: 30000 }, async t => {
    const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
    const page = await context.newPage();
    await page.goto(music);
    await page.waitForFunction(() => ready && cued);
    await page.evaluate(advance => {
      initialized = true; index = 0;
      const title = playerBar.querySelector('.title');
      title.textContent = 'Fixture song';
      const renderer = playerBar.querySelector('ytmusic-like-button-renderer');
      renderer.setAttribute('like-status', 'INDIFFERENT');
      window.clicked = [];
      renderer.querySelector('#button-shape-dislike button').onclick = () => {
        clicked.push(tracks[index]);
        if (advance) index = 1;
        setTimeout(() => {
          renderer.setAttribute('like-status', 'DISLIKE');
          title.textContent = advance ? 'Successor' : 'Updated metadata';
        }, 90);
      };
    }, advance);
    await waitFor(() => worker.evaluate(async () => {
      const { player } = await management.check();
      return player?.playerTrackId === 'aaaaaaaaaaa' && player.title === 'Fixture song' && player.rating === 'INDIFFERENT';
    }));
    assert.equal(await press('dislike'), advance ? 'player-changed' : 'ok');
    assert.deepEqual(await page.evaluate(() => clicked), ['aaaaaaaaaaa']);
  });
}

test('the first standalone popup read shares the document ID learned by sync', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; index = 0; window.getId = api.getVideoData; });
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.playerTrackId === 'aaaaaaaaaaa'));
  await page.evaluate(() => { api.getVideoData = () => ({ video_id: '' }); });
  const first = await worker.evaluate(async () => (await localPlayer.check()).player);
  assert.equal(first.playerTrackId, undefined);
  assert.equal(first.rating, null);
  await page.evaluate(() => { index = 1; playerTitle = ''; api.getVideoData = getId; });
  const result = await worker.evaluate(player => localPlayer.control({ command: 'like',
    playerId: player.id, trackKey: player.key, playerTrackId: player.playerTrackId }), first);
  assert.equal(result.reason, 'player-not-ready');
  assert.equal((await worker.evaluate(() => localPlayer.check())).player.rating, null);
  assert.equal(await page.evaluate(() => document.body.dataset.like), undefined);
});

test('a saved command checks the song in MAIN after the final worker check', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music);
  await page.waitForFunction(() => ready && cued);
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (...args) => {
      if (args[1].type === 'bridge-command') await new Promise(resolve => { globalThis.releaseSaved = resolve; });
      return send(...args);
    };
  });
  for (const command of ['toggle', 'repeat', 'mute']) {
    await page.evaluate(() => { initialized = true; index = 0; });
    await waitFor(() => worker.evaluate(async () => {
      const s = await lastPlayer.get();
      return s?.playerTrackId === 'aaaaaaaaaaa' && !s.retainedPlayerId;
    }));
    const pending = worker.evaluate(async command => {
      const saved = await lastPlayer.get();
      return localPlayer.savedControl({ command, playerId: 'saved', trackKey: saved.key,
        ...MusicDeckCommandPolicy.savedTargetFields(command, saved) });
    }, command);
    await Promise.race([
      waitFor(() => worker.evaluate(() => !!globalThis.releaseSaved)),
      pending.then(result => assert.fail(command + ' settled before delivery ' + JSON.stringify(result))),
    ]);
    await page.evaluate(() => { index = 1; });
    await worker.evaluate(() => { releaseSaved(); globalThis.releaseSaved = null; });
    assert.equal((await pending).reason, 'player-changed', command);
    assert.deepEqual(await page.evaluate(() => [playing, playerBar.repeatMode, muted]), [false, 'NONE', false]);
  }
});

test('title-first changes revoke in-flight ratings, including a return to the same song', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; });
  const live = () => worker.evaluate(async () => (await management.check()).player);
  await waitFor(async () => (await live())?.trackEpoch);
  const original = await live();
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (...args) => {
      if (args[1].type === 'bridge-command' && args[1].command.type === 'like') {
        chrome.tabs.sendMessage = send;
        await new Promise(resolve => { globalThis.deliverRating = resolve; });
      }
      return send(...args);
    };
  });
  const pending = press('like');
  await waitFor(() => worker.evaluate(() => !!globalThis.deliverRating));
  const rename = title => page.evaluate(title => {
    playerBar.querySelector('.title').textContent = title;
    document.dispatchEvent(new Event('yt-navigate-finish'));
  }, title);
  await rename('Second');
  await expectBlockedRating(worker, waitFor, 'dislike');
  await worker.evaluate(() => lastPlayer.identities.clear());
  assert.equal((await worker.evaluate(() => localPlayer.check())).player.rating, null);
  await rename('Fixture song');
  await waitFor(async () => (await live())?.trackEpoch);
  assert.notEqual((await live()).trackEpoch, original.trackEpoch);
  await worker.evaluate(() => deliverRating());
  assert.equal(await pending, 'player-changed');
  const result = await worker.evaluate(player => management.control({ command: 'like', playerId: player.id,
    trackKey: player.key, trackEpoch: player.trackEpoch }), original);
  assert.equal(result.reason, 'player-changed');
  assert.equal(await page.evaluate(() => document.body.dataset.like), undefined);

  await rename('Second');
  await expectBlockedRating(worker, waitFor, 'like');
  await page.evaluate(() => {
    index = 2;
    history.replaceState(null, '', '/watch?v=' + tracks[index]);
    api.getVideoData = () => ({ video_id: tracks[index], title: 'Third' });
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await waitFor(async () => (await live())?.title === 'Second');
  await expectBlockedRating(worker, waitFor, 'like');
  await rename('Third');
  await waitFor(async () => (await live())?.key === 'ccccccccccc');
  assert.equal(await press('like'), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
});

test('the last MAIN dispatch rejects a rating after leaving and returning to the original song', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  const live = () => worker.evaluate(async () => (await management.check()).player);
  const switchTo = async index => {
    await page.evaluate(indexToShow => {
      index = indexToShow;
      history.replaceState(null, '', '/watch?v=' + tracks[index]);
      playerTitle = index ? 'Second' : 'Fixture song';
      playerBar.querySelector('.title').textContent = playerTitle;
      document.dispatchEvent(new Event('yt-navigate-finish'));
    }, index);
    await waitFor(async () => (await live())?.key === (index ? 'bbbbbbbbbbb' : 'aaaaaaaaaaa'));
  };
  await waitFor(async () => (await live())?.trackEpoch);
  for (const kind of ['like', 'dislike']) {
    const original = await live();
    await worker.evaluate(kind => {
      const inject = chrome.scripting.executeScript.bind(chrome.scripting);
      chrome.scripting.executeScript = async options => {
        if (options.world === 'MAIN' && options.args?.[0]?.type === kind) {
          chrome.scripting.executeScript = inject;
          await new Promise(resolve => { globalThis.releaseRating = resolve; });
        }
        return inject(options);
      };
    }, kind);
    const pending = press(kind);
    await waitFor(() => worker.evaluate(() => !!globalThis.releaseRating));
    await switchTo(1);
    await switchTo(0);
    assert.notEqual((await live()).trackEpoch, original.trackEpoch);
    await worker.evaluate(() => { releaseRating(); globalThis.releaseRating = null; });
    assert.equal(await pending, 'player-changed');
    assert.equal(await page.evaluate(kind => document.body.dataset[kind], kind), undefined);
    assert.equal(await press(kind), 'ok');
    assert.equal(await page.evaluate(kind => document.body.dataset[kind], kind), '1');
  }
});

test('a saved mute with slow observations still rechecks the song within the normal dispatch budget',
  { timeout: 15000 }, async t => {
    const { context, worker, music, waitFor } = await pairedControlFixture(t);
    const page = await context.newPage();
    await page.goto(music + 'watch?v=aaaaaaaaaaa');
    await page.waitForFunction(() => ready && cued);
    await page.evaluate(() => { initialized = true; });
    await waitFor(() => worker.evaluate(async () => (await management.check()).player?.trackEpoch));
    const result = await worker.evaluate(async () => {
      const inject = chrome.scripting.executeScript.bind(chrome.scripting);
      chrome.scripting.executeScript = async options => {
        if (options.world === 'MAIN' && options.args?.[0]?.type === 'state') {
          await new Promise(resolve => setTimeout(resolve, 260));
        }
        return inject(options);
      };
      return localPlayer.savedControl({ command: 'mute', trackKey: 'aaaaaaaaaaa' });
    });
    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(await page.evaluate(() => [muted, document.body.dataset.mute, playing]), [true, '1', false]);
  });

async function trackTransitionFixture(t) {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  const live = () => worker.evaluate(async () => (await management.check()).player);
  await waitFor(async () => (await live())?.key === 'aaaaaaaaaaa');
  // MAIN can read the new volume while the isolated snapshot still has
  // the previous title. Wait for both without polling the rating under test.
  async function observe(track, title, apiTitle, volume, urlTrack = track) {
    await page.evaluate(({ track, title, apiTitle, volume, urlTrack }) => {
      initialized = true;
      index = track;
      history.replaceState(null, '', '/watch?v=' + tracks[urlTrack]);
      playerBar.querySelector('.title').textContent = title;
      playerTitle = apiTitle;
      slider.setAttribute('aria-valuenow', slider.value = volume);
      document.dispatchEvent(new Event('yt-navigate-finish'));
    }, { track, title, apiTitle, volume, urlTrack });
    await waitFor(async () => {
      const player = await live();
      return player?.title === title && player.volume === volume;
    });
  }
  return { worker, page, live, observe, waitFor, press };
}

test('ratings and saved restores remain blocked when the API briefly reports a different ID', { timeout: 30000 }, async t => {
  const { worker, page, live, observe, waitFor, press } = await trackTransitionFixture(t);
  await observe(2, 'Second', 'Third', 31);
  await observe(0, 'Second', '', 32, 2);
  await observe(3, 'Second', 'Fourth', 33, 2);
  await worker.evaluate(() => lastPlayer.identities.clear());
  await observe(2, 'Second', '', 34);
  assert.equal((await live()).rating, null);
  for (const type of ['like', 'dislike']) await expectBlockedRating(worker, waitFor, type);
  const saved = await worker.evaluate(async () => lastPlayer.get());
  assert.equal(saved.displayOnly, true);
  assert.equal(saved.trackId, '');
  assert.equal(saved.playerTrackId, undefined);
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.like, document.body.dataset.dislike]), [undefined, undefined]);
  await observe(2, 'Third', '', 35);
  assert.equal((await live()).key, 'ccccccccccc');
  assert.equal((await worker.evaluate(() => lastPlayer.get())).trackId, 'ccccccccccc');
  assert.equal(await press('like'), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
});

test('a titleless return and a failed guard injection cannot revive a disputed rating', { timeout: 30000 }, async t => {
  const { worker, page, live, observe, waitFor, press } = await trackTransitionFixture(t);
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    globalThis.backupWrites = 0;
    chrome.tabs.sendMessage = (id, message, options) => {
      if (message.type === 'bridge-guard') backupWrites++;
      return send(id, message, options);
    };
  });
  await observe(2, 'Third', 'Third', 41);
  await observe(2, 'Second', '', 42);
  assert.equal((await live()).rating, null);
  await observe(3, 'Fourth', '', 43);
  // Two titles advanced but only one ID did. Wait for independent
  // evidence and verify recovery while getVideoData still lacks a title.
  await expectBlockedRating(worker, waitFor, 'like');
  await page.evaluate(() => {
    api.getPlayerResponse = () => ({ videoDetails: { videoId: tracks[3], title: 'Fourth' } });
  });
  await observe(3, 'Fourth', '', 49);
  assert.equal((await live()).key, 'ddddddddddd');
  await observe(2, 'Second', '', 44);
  await expectBlockedRating(worker, waitFor, 'like');
  await observe(2, 'Third', '', 45);
  assert.equal((await live()).key, 'ccccccccccc');

  assert.equal(await worker.evaluate(() => backupWrites), 0);
  // Only the content script can preserve this new conflict while the
  // injection is failing. The next worker never sees the API title.
  await worker.evaluate(() => {
    const inject = chrome.scripting.executeScript.bind(chrome.scripting);
    globalThis.failedWrites = 0;
    chrome.scripting.executeScript = options => {
      if (options.func?.name === 'pageGuard' && options.args[1]?.phase === 'conflicted') {
        failedWrites++;
        return Promise.reject(new Error('injected guard write failure'));
      }
      return inject(options);
    };
  });
  await observe(4, 'Second', 'Fifth', 46);
  assert.equal((await live()).rating, null);
  await page.evaluate(() => { playerTitle = ''; });
  assert.ok(await worker.evaluate(() => {
    lastPlayer.identities.clear();
    return failedWrites > 0 && failedWrites === backupWrites;
  }));
  await observe(4, 'Second', '', 47);
  await expectBlockedRating(worker, waitFor, 'dislike');
  const saved = await worker.evaluate(() => lastPlayer.get());
  assert.equal(saved.displayOnly, true);
  assert.equal(saved.trackId, '');
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.like, document.body.dataset.dislike]), [undefined, undefined]);
  await observe(4, 'Fifth', '', 48);
  assert.equal((await live()).key, 'eeeeeeeeeee');
  assert.equal(await press('like'), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
});

test('a nine-song title-first loop rejects stale ratings and recovers through two failed writes',
  { timeout: 30000 }, async t => {
    const { worker, page, live, observe, waitFor, press } = await trackTransitionFixture(t);
    await page.evaluate(() => tracks.push(...[...'fghi'].map(ch => ch.repeat(11))));
    let volume = 10;
    for (let i = 1; i <= 9; i++) {
      const title = i === 9 ? 'Fixture song' : 'Track ' + i;
      await observe(i - 1, title, '', volume++);
      assert.equal((await live()).rating, null);
      await observe(i % 9, title, '', volume++);
      assert.equal((await live()).rating, null);
      await observe(i % 9, title, title, volume++);
      assert.ok((await live()).trackEpoch);
    }
    await worker.evaluate(() => {
      const inject = chrome.scripting.executeScript.bind(chrome.scripting);
      const send = chrome.tabs.sendMessage.bind(chrome.tabs);
      globalThis.outage = true;
      globalThis.failures = [0, 0];
      chrome.scripting.executeScript = options => {
        if (outage && options.func?.name === 'pageGuard' && options.args[1]) {
          failures[0]++;
          return Promise.reject(new Error('injection unavailable'));
        }
        return inject(options);
      };
      chrome.tabs.sendMessage = (id, message, options) => {
        if (outage && message.type === 'bridge-guard') {
          failures[1]++;
          return Promise.reject(new Error('receiver unavailable'));
        }
        return send(id, message, options);
      };
    });
    await observe(2, 'Incorrect title', 'Actual title', volume++);
    assert.equal((await live()).rating, null);
    await page.evaluate(() => { playerTitle = ''; });
    const interrupted = await worker.evaluate(async () => {
      const keys = Object.keys(await chrome.storage.session.get(null));
      lastPlayer.identities.clear();
      outage = false;
      return { failures, pending: keys.some(key => key.startsWith('pendingTrackGuards.')) };
    });
    assert.ok(interrupted.failures.every(count => count > 0));
    assert.equal(interrupted.pending, true);
    await observe(2, 'Incorrect title', '', volume++);
    await expectBlockedRating(worker, waitFor, 'like');
    assert.equal((await worker.evaluate(() => lastPlayer.get())).trackId, '');
    assert.equal(await worker.evaluate(async () =>
      Object.keys(await chrome.storage.session.get(null)).some(key => key.startsWith('pendingTrackGuards.'))), false);
    await observe(2, 'Actual title', '', volume++);
    assert.equal((await live()).key, 'ccccccccccc');
    assert.equal(await press('like'), 'ok');
    assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
  });

test('a pending label cannot follow two rapid skips to a new rating target', { timeout: 30000 }, async t => {
  const { worker, page, live, observe, waitFor, press } = await trackTransitionFixture(t);
  await observe(0, 'Second', '', 51, 1);
  await observe(2, 'Second', '', 52);
  assert.equal((await live()).rating, null);
  for (const type of ['like', 'dislike']) await expectBlockedRating(worker, waitFor, type);
  assert.equal((await worker.evaluate(() => lastPlayer.get())).trackId, '');
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.like, document.body.dataset.dislike]), [undefined, undefined]);
  await observe(2, 'Third', '', 53);
  assert.equal((await live()).rating, null);
  await observe(2, 'Third', 'Third', 54);
  assert.equal((await live()).key, 'ccccccccccc');
  assert.equal(await press('like'), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
});

test('a restart after an unreadable page cannot discard the only API title', { timeout: 30000 }, async t => {
  const { worker, page, live, observe, waitFor, press } = await trackTransitionFixture(t);
  await worker.evaluate(() => {
    const inject = chrome.scripting.executeScript.bind(chrome.scripting);
    globalThis.failReads = true;
    globalThis.readFailures = 0;
    chrome.scripting.executeScript = options => {
      if (failReads && options.func?.name === 'pageGuard' && !options.args[1]) {
        readFailures++;
        return Promise.reject(new Error('guard read failed'));
      }
      return inject(options);
    };
    lastPlayer.identities.clear();
  });
  await observe(2, 'Second', 'Third', 54);
  assert.equal((await live()).rating, null);
  await page.evaluate(() => { playerTitle = ''; });
  const pending = () => worker.evaluate(async () =>
    Object.keys(await chrome.storage.session.get(null)).some(key => key.startsWith('pendingTrackGuards.')));
  assert.ok(await pending());
  assert.ok(await worker.evaluate(() => {
    lastPlayer.identities.clear();
    failReads = false;
    return readFailures > 0;
  }));
  await observe(2, 'Second', '', 55);
  await expectBlockedRating(worker, waitFor, 'like');
  assert.equal(await pending(), false);
  assert.equal((await worker.evaluate(() => lastPlayer.get())).trackId, '');
  assert.equal(await page.evaluate(() => document.body.dataset.like), undefined);
  await observe(2, 'Third', '', 56);
  assert.equal((await live()).key, 'ccccccccccc');
  assert.equal(await press('like'), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
});

test('the URL can lead two skips and the title can lead the next two without binding a stale rating',
  { timeout: 30000 }, async t => {
    const { worker, page, live, observe, waitFor, press } = await trackTransitionFixture(t);
    await observe(1, 'Second', 'Second', 61, 2);
    await observe(2, 'Second', '', 62);
    await expectBlockedRating(worker, waitFor, 'like');
    assert.equal((await worker.evaluate(() => lastPlayer.get())).trackId, '');
    await observe(2, 'Third', 'Third', 63);
    assert.equal((await live()).key, 'ccccccccccc');
    await observe(2, 'Fourth', '', 64, 3);
    await observe(2, 'Fifth', '', 65, 3);
    await observe(3, 'Fifth', '', 66);
    await expectBlockedRating(worker, waitFor, 'dislike');
    assert.deepEqual(await page.evaluate(() => [document.body.dataset.like, document.body.dataset.dislike]), [undefined, undefined]);
    await observe(4, 'Fifth', 'Fifth', 67);
    assert.equal((await live()).key, 'eeeeeeeeeee');
    assert.equal(await press('like'), 'ok');
    assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
  });

test('a repeated title followed by a leading label cannot authorize a rating or restore', { timeout: 30000 }, async t => {
  const { worker, page, live, observe, waitFor, press } = await trackTransitionFixture(t);
  await observe(1, 'Fixture song', '', 71);
  await observe(1, 'Third', '', 72);
  for (const type of ['like', 'dislike']) await expectBlockedRating(worker, waitFor, type);
  const [popup, saved] = await worker.evaluate(async () => [(await localPlayer.check()).player, await lastPlayer.get()]);
  for (const record of [popup, saved]) {
    assert.equal(record.displayOnly, true);
    assert.equal(record.trackId, '');
    assert.equal(record.rating, null);
  }
  await observe(2, 'Third', '', 73);
  assert.equal((await live()).rating, null);
  await page.evaluate(() => {
    playerBar.queue.getItems = () => [{ videoId: tracks[1], title: 'Fixture song' }, { videoId: tracks[2], title: 'Third' }];
    playerBar.queue.getCurrentItemIndex = () => 0;
  });
  await observe(2, 'Third', '', 74);
  assert.equal((await live()).key, 'ccccccccccc');
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.like, document.body.dataset.dislike]), [undefined, undefined]);
  assert.equal(await press('like'), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
  await observe(3, 'Fourth', 'Fourth', 75);
  assert.equal((await live()).key, 'ddddddddddd');
});

test('saved commands cannot use a stale watch URL during delivery', { timeout: 30000 }, async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; window.originalData = api.getVideoData; });
  await worker.evaluate(() => {
    const inject = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = async options => {
      if (options.world === 'MAIN' && ['play', 'repeat', 'mute', 'volume_set', 'next'].includes(options.args?.[0]?.type)) {
        await new Promise(resolve => { globalThis.deliverSaved = resolve; });
      }
      return inject(options);
    };
  });
  for (const change of ['gap', 'label', 'conflict', 'return']) {
    for (const command of ['toggle', 'repeat', 'mute', 'volume_set', 'next']) {
      await page.evaluate(() => {
        api.getVideoData = originalData;
        playerBar.querySelector('.title').textContent = 'Fixture song';
        delete api.getPlayerResponse;
        index = 0;
        document.dispatchEvent(new Event('yt-navigate-finish'));
      });
      // Every case restores the same watch URL. The saved ID alone can
      // still belong to the previous case while its last sync is in flight.
      await waitFor(() => worker.evaluate(async () => {
        const { player } = await localPlayer.check();
        if (!player?.pageId || !player.trackEpoch) return false;
        const fresh = await chrome.tabs.sendMessage(Number(player.id),
          { type: 'bridge-refresh', pageId: player.pageId }, { frameId: 0 });
        const saved = await lastPlayer.get();
        return fresh?.ok && saved?.trackId === 'aaaaaaaaaaa' && !saved.displayOnly;
      }));
      const input = worker.evaluate(command => localPlayer.savedControl({
        command, amount: 35, trackKey: 'aaaaaaaaaaa',
      }), command);
      await Promise.race([
        waitFor(() => worker.evaluate(() => !!globalThis.deliverSaved)),
        input.then(result => assert.fail(command + ' / ' + change + ' settled before injection ' + JSON.stringify(result))),
      ]);
      await page.evaluate(change => {
        if (change === 'gap') {
          index = 1;
          api.getVideoData = () => ({ video_id: '' });
        }
        if (change === 'label' || change === 'return') playerBar.querySelector('.title').textContent = 'Other';
        if (change === 'conflict') api.getPlayerResponse = () => ({ videoDetails: { videoId: tracks[0], title: 'Other' } });
      }, change);
      if (change === 'return') {
        assert.ok(await worker.evaluate(async () => (await localPlayer.check()).player.displayOnly));
        await page.evaluate(() => { playerBar.querySelector('.title').textContent = 'Fixture song'; });
        await waitFor(() => worker.evaluate(async () => !!(await localPlayer.check()).player.trackEpoch));
      }
      await worker.evaluate(() => { deliverSaved(); globalThis.deliverSaved = null; });
      assert.equal((await input).reason, 'player-changed', command + ' / ' + change);
      assert.deepEqual(await page.evaluate(() => [playing, muted, slider.value, playerBar.repeatMode,
        document.body.dataset.next, document.body.dataset.playRequest]), [false, false, 50, 'NONE', undefined, undefined]);
    }
  }
});

test('a confirmed saved selection permits controls and the requested navigation exactly once',
  { timeout: 20000 }, async t => {
    const { context, worker, music, waitFor } = await pairedControlFixture(t);
    const page = await context.newPage();
    await page.goto(music + 'watch?v=aaaaaaaaaaa');
    await page.waitForFunction(() => ready && cued);
    await page.evaluate(() => { initialized = true; });
    await waitFor(() => worker.evaluate(async () => {
      const s = await lastPlayer.get();
      return s?.trackId === 'aaaaaaaaaaa' && !s.displayOnly;
    }));
    // The same confirmed document may temporarily lose its independent title.
    await page.evaluate(() => { playerTitle = ''; });
    for (const command of ['like', 'repeat', 'volume_set', 'next']) {
      const result = await worker.evaluate(command => localPlayer.savedControl({
        command, amount: 35, trackKey: 'aaaaaaaaaaa',
      }), command);
      assert.equal(result.ok, true, command + ' / ' + result.reason);
    }
    assert.deepEqual(await page.evaluate(() => {
      const { like, repeatModes, volume_delta, next } = document.body.dataset;
      return [like, repeatModes, volume_delta, slider.value, next, index, playing];
    }), ['1', ' ALL', '1', 35, '1', 1, true]);
  });

test('live queue controls follow the same playlist while saved controls retain the restored song', { timeout: 90000 }, async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa&list=PLfirst');
  await page.waitForFunction(() => ready && cued);
  await worker.evaluate(() => {
    const inject = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = async options => {
      if (options.world === 'MAIN' && ['repeat', 'shuffle'].includes(options.args?.[0]?.type)) {
        await new Promise(resolve => { globalThis.releaseQueue = resolve; });
      }
      return inject(options);
    };
  });
  const select = async (list, song = 0) => {
    await page.evaluate(({ list, song }) => {
      index = song;
      playerBar.querySelector('.title').textContent = playerTitle = song ? 'Another song' : 'Fixture song';
      history.replaceState(null, '', '/watch?v=' + tracks[index] + (list ? '&list=' + list : ''));
    }, { list, song });
    const player = await worker.evaluate(async () => (await localPlayer.check()).player);
    assert.equal(player.playlistId || '', list);
    assert.ok(player.playlistEpoch);
    return player;
  };
  const clicks = () => page.evaluate(() => [document.body.dataset.repeatModes, document.body.dataset.shuffle]);
  const failures = [];
  for (const source of ['saved', 'deck', 'local', 'paired']) for (const command of ['repeat', 'shuffle']) {
    for (const mode of ['other', 'return', 'loss', 'song', 'song-return', 'same',
      'label-empty', 'label-element', 'label-link', 'label-class', 'label-album', 'label-album-gap', 'replacement']) {
      const start = await select('PLfirst');
      await waitFor(() => worker.evaluate(async start => {
        const player = (await management.check()).player;
        return player?.playlistId === 'PLfirst' && player.playlistEpoch === start.playlistEpoch &&
          player.trackEpoch === start.trackEpoch &&
          (await lastPlayer.get())?.playlistId === 'PLfirst';
      }, start));
      const before = await clicks();
      const pending = source === 'deck' ? press(command) : worker.evaluate(async ({ source, command, start }) => {
        const input = { command, playerId: start.id, trackKey: start.key, playlistId: start.playlistId,
          ...(source !== 'saved' && MusicDeckCommandPolicy.targetFields(command, start)) };
        const reply = await (source === 'saved' ? localPlayer.savedControl(input) :
          source === 'local' ? localPlayer.control(input) : management.control(input));
        return reply.ok ? 'ok' : reply.reason;
      }, { source, command, start });
      await waitFor(() => worker.evaluate(() => !!globalThis.releaseQueue));
      if (mode.startsWith('label-')) {
        // One observer delivery, identical first and final labels. Album
        // changes and equivalent markup must not retire the selection.
        await page.evaluate(mode => {
          const title = playerBar.querySelector('.title');
          const byline = playerBar.querySelector('.byline');
          if (mode === 'label-empty') {
            title.textContent = '';
            title.textContent = 'Fixture song';
          } else if (mode === 'label-element') {
            const other = title.cloneNode();
            other.textContent = 'Other';
            title.replaceWith(other);
            other.replaceWith(title);
          } else if (mode === 'label-class') {
            title.classList.remove('title');
            title.classList.add('title');
          } else {
            byline.innerHTML = '<a>Fixture artist</a> • <a>Album</a>';
            const text = (mode === 'label-link' ? byline.firstChild : byline.lastChild).firstChild;
            const original = text.data;
            text.data = mode === 'label-album-gap' ? '' : 'Other';
            text.data = original;
            byline.textContent = 'Fixture artist';
          }
        }, mode);
      } else if (mode === 'replacement') {
        await page.evaluate(() => {
          window.replacement = playerBar.cloneNode(true);
          Object.assign(replacement, { playerApi: playerBar.playerApi, repeatMode: playerBar.repeatMode, shuffleOn: playerBar.shuffleOn });
          playerBar.replaceWith(replacement);
        });
      } else if (mode.startsWith('song')) {
        const next = await select('PLfirst', 1);
        assert.equal(next.playlistEpoch, start.playlistEpoch);
        if (mode === 'song-return') assert.notEqual((await select('PLfirst')).trackEpoch, start.trackEpoch);
      } else {
        await select(mode === 'same' ? 'PLfirst' : mode === 'loss' ? '' : 'PLsecond');
        if (mode !== 'other') assert.equal((await select('PLfirst')).trackEpoch, start.trackEpoch);
      }
      await worker.evaluate(() => { releaseQueue(); globalThis.releaseQueue = null; });
      const result = await pending;
      const clicked = JSON.stringify(before) !== JSON.stringify(await clicks());
      if (mode === 'replacement') await page.evaluate(() => replacement.replaceWith(playerBar));
      const same = mode === 'same' || mode.startsWith('label-') || (source !== 'saved' && mode.startsWith('song'));
      if (clicked !== same || result !== (same ? 'ok' : 'player-changed')) {
        failures.push({ source, command, mode, result, clicked });
      }
    }
  }
  assert.deepEqual(failures, []);
});

test('an intervening list invalidates stale popup and Deck inputs even without an initial list ID', async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  for (const command of ['repeat', 'shuffle']) {
    const start = await worker.evaluate(async () => (await localPlayer.check()).player);
    assert.ok(start.playlistEpoch && !start.playlistId);
    await waitFor(() => worker.evaluate(async epoch => (await management.check()).player?.playlistEpoch === epoch,
      start.playlistEpoch));
    // Keep the plugin's snapshot stale until it has delivered the input.
    await worker.evaluate(() => {
      const original = globalThis.fetch;
      const gate = new Promise(resolve => {
        globalThis.restoreFetch = () => { globalThis.fetch = original; resolve(); };
      });
      globalThis.fetch = async (url, options) => {
        if (url.endsWith('/sync')) await gate;
        return original(url, options);
      };
    });
    await page.evaluate(() => {
      history.pushState({}, '', '?v=aaaaaaaaaaa&list=PLnew');
      history.replaceState({}, '', '?v=aaaaaaaaaaa');
    });
    const end = await worker.evaluate(async () => (await localPlayer.check()).player);
    assert.notEqual(end.playlistEpoch, start.playlistEpoch);
    assert.equal(end.trackEpoch, start.trackEpoch);
    assert.equal(await press(command), 'player-changed');
    await worker.evaluate(() => restoreFetch());
    await waitFor(() => worker.evaluate(async epoch => (await management.check()).player?.playlistEpoch === epoch,
      end.playlistEpoch));
    for (const service of ['local', 'paired']) {
      const reply = await worker.evaluate(({ service, command, start }) =>
        (service === 'local' ? localPlayer : management).control({
          command, playerId: start.id, trackKey: start.key, playlistEpoch: start.playlistEpoch,
        }), { service, command, start });
      assert.equal(reply.reason, 'player-changed');
    }
    assert.equal(await page.evaluate(key => document.body.dataset[key], command === 'repeat' ? 'repeatModes' : command), undefined);
    assert.equal(await press(command), 'ok');
  }
});

test('a landing page accepts song changes but retains its first playlist through delivery and retries', async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa&list=PLfirst');
  await page.waitForFunction(() => ready && cued);
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (id, message, options) => {
      if (!message.command?.queueStartup || !globalThis.holdAt) return send(id, message, options);
      const before = globalThis.holdAt === 'delivery';
      globalThis.holdAt = null;
      const result = before ? null : await send(id, message, options);
      if (before || result.retry) await new Promise(resolve => { globalThis.resumeRetry = resolve; });
      return before ? send(id, message, options) : result;
    };
  });
  const failures = [];
  for (const holdAt of ['delivery', 'retry']) for (const type of ['repeat', 'shuffle']) for (const mode of
    ['existing', 'return', 'loss', 'other-first', 'song-return', 'song-loss', 'first']) {
    await page.evaluate(mode => {
      playerBar.querySelector('.title').textContent = '';
      history.replaceState(null, '', mode === 'existing' ? '/watch?v=aaaaaaaaaaa&list=PLfirst' : '/');
      delete document.body.dataset.repeatModes;
      delete document.body.dataset.shuffle;
    }, mode);
    const pending = worker.evaluate(async ({ type, mode, holdAt }) => {
      globalThis.holdAt = holdAt;
      const diagnostic = {};
      const ok = await performBrowserCommand({ id: type + mode + holdAt, type, queueStartup: true, playlistId: 'PLfirst' },
        undefined, diagnostic);
      return ok || diagnostic.reason;
    }, { type, mode, holdAt });
    await waitFor(() => worker.evaluate(() => !!globalThis.resumeRetry));
    await page.evaluate(mode => {
      const first = '/watch?v=aaaaaaaaaaa&list=PLfirst';
      if (mode !== 'other-first') history.replaceState({}, '', first);
      if (mode === 'loss') history.replaceState({}, '', '/watch?v=aaaaaaaaaaa');
      if (mode === 'song-loss') history.replaceState({}, '', '/?list=PLfirst');
      if (mode === 'song-return') history.replaceState({}, '', '/watch?v=bbbbbbbbbbb&list=PLfirst');
      if (['existing', 'return', 'other-first'].includes(mode)) history.replaceState({}, '', '/watch?v=aaaaaaaaaaa&list=PLsecond');
      history.replaceState({}, '', first);
      playerBar.querySelector('.title').textContent = 'Fixture song';
    }, mode);
    await worker.evaluate(() => { resumeRetry(); globalThis.resumeRetry = null; });
    const result = await pending;
    const clicked = await page.evaluate(() => !!(document.body.dataset.repeatModes || document.body.dataset.shuffle));
    const allowed = ['first', 'song-return', 'song-loss'].includes(mode);
    if (clicked !== allowed || result !== (allowed ? true : 'player-changed')) {
      failures.push({ type, mode, holdAt, result, clicked });
    }
  }
  assert.deepEqual(failures, []);
});

test('live queue inputs follow API-only songs in one playlist without authorizing a rating', async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + '?list=PLsame');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; playerTitle = ''; });
  await worker.evaluate(() => {
    const inject = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = async options => {
      if (globalThis.hold && options.world === 'MAIN' && ['repeat', 'shuffle'].includes(options.args?.[0]?.type)) {
        await new Promise(resolve => { globalThis.resumeQueue = resolve; });
      }
      return inject(options);
    };
  });
  const read = () => worker.evaluate(async () => (await localPlayer.check()).player);
  const readyPlayer = async () => {
    const player = await read();
    assert.ok(player.playlistEpoch);
    assert.equal(player.trackEpoch, undefined);
    await waitFor(() => worker.evaluate(async epoch => (await management.check()).player?.playlistEpoch === epoch, player.playlistEpoch));
    return player;
  };
  for (const command of ['repeat', 'shuffle']) {
    for (const mode of ['changed', 'returned', 'lost']) {
      const start = await readyPlayer();
      const clicks = () => page.evaluate(k => document.body.dataset[k], command === 'repeat' ? 'repeatModes' : command);
      const before = await clicks();
      await worker.evaluate(() => { globalThis.hold = true; });
      const pending = press(command);
      await waitFor(() => worker.evaluate(() => !!globalThis.resumeQueue));
      await page.evaluate(mode => { index = mode === 'lost' ? -1 : 1; }, mode);
      if (mode !== 'changed') {
        await read();
        await page.evaluate(() => { index = 2; });
        assert.equal((await read()).playlistEpoch, start.playlistEpoch);
      }
      await worker.evaluate(() => { globalThis.hold = false; resumeQueue(); globalThis.resumeQueue = null; });
      assert.equal(await pending, 'ok', mode);
      assert.notEqual(await clicks(), before);
      assert.equal((await read()).rating, null);
      await page.evaluate(() => { index = 2; });
    }
    await readyPlayer();
    assert.equal(await press(command), 'ok');
  }
});

test('a delayed live popup input uses the displayed playlist, never a new playlist or rating target', async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa&list=PLfirst');
  await page.waitForFunction(() => ready && cued);
  const select = async (song, list) => {
    await page.evaluate(({ song, list }) => {
      index = song;
      playerBar.querySelector('.title').textContent = playerTitle = song ? 'Second' : 'Fixture song';
      history.replaceState(null, '', '/watch?v=' + tracks[song] + '&list=' + list);
    }, { song, list });
    const current = await worker.evaluate(async () => (await localPlayer.check()).player);
    await waitFor(() => worker.evaluate(async current => {
      const player = (await management.check()).player;
      return player?.key === current.key && player.playlistEpoch === current.playlistEpoch &&
        player.trackEpoch && player.trackEpoch === current.trackEpoch;
    }, current));
    return current;
  };
  const first = await select(0, 'PLfirst');
  const press = (command, local, fields = {}) => worker.evaluate(({ command, local, fields, first }) =>
    (local ? localPlayer : management).control({ command, playerId: first.id, trackKey: first.key,
      ...MusicDeckCommandPolicy.targetFields(command, first), ...fields }), { command, local, fields, first });
  await select(1, 'PLfirst');
  for (const local of [false, true]) {
    assert.equal((await press('like', local)).reason, 'player-changed');
    assert.equal((await press('repeat', local, { playlistEpoch: undefined })).reason, 'player-changed');
    assert.equal((await press('repeat', local)).ok, true);
    assert.equal((await press('shuffle', local)).ok, true);
  }
  await select(0, 'PLsecond');
  await select(0, 'PLfirst');
  for (const local of [false, true]) {
    for (const command of ['repeat', 'shuffle']) assert.equal((await press(command, local)).reason, 'player-changed');
  }
  assert.deepEqual(await page.evaluate(() => [document.body.dataset.repeatModes, document.body.dataset.shuffle]), [' ALL ONE', '2']);
});

test('throttled page timers cannot lose the third turn or bypass the final volume check', async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => {
    initialized = true;
    const schedule = window.setTimeout;
    window.setTimeout = (fn, ms, ...args) => schedule(fn, Math.max(1000, ms), ...args);
    window.undoNext = () => slider.addEventListener('change', () => {
      schedule(() => slider.setAttribute('aria-valuenow', slider.value = 50), 85);
    }, { once: true });
  });
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.volume === 50));
  const rotate = ticks => worker.evaluate(async ticks => post('/__test/event', { token: await pairedToken(),
    event: { event: 'dialRotate', action: 'io.github.minjungw00.musicdeckbridge.volume',
      context: 'volume', payload: { ticks } } }), ticks);
  for (const ticks of [1, -1]) {
    for (let i = 0; i < 3; i++) {
      await rotate(ticks);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const count = ticks === 1 ? 3 : 6;
    await waitFor(() => worker.evaluate(n => results.length === n, count));
    assert.deepEqual(await worker.evaluate(() => results), Array(count).fill('ok'));
    assert.equal(await page.evaluate(() => Number(slider.value)), ticks === 1 ? 62 : 50);
  }
  await page.evaluate(() => undoNext());
  await rotate(1);
  await waitFor(() => worker.evaluate(() => results.length === 7));
  assert.notEqual(await worker.evaluate(() => results[6]), 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.volume_delta), '7');
});

test('a dial step arriving during confirmation releases only its predecessor and still checks the final step', { timeout: 15000 }, async t => {
  const { context, worker, music, waitFor } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => {
    initialized = true;
    window.checks = [];
    const schedule = window.setTimeout;
    // Hold only the final rollback checks. The short intermediate check
    // and all extension and browser deadlines continue to run.
    window.setTimeout = (fn, ms, ...args) => {
      if (ms !== 100) return schedule(fn, ms, ...args);
      checks.push(fn);
      return 0;
    };
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.volume === 50));
  const rotate = () => worker.evaluate(async () => post('/__test/event', { token: await pairedToken(),
    event: { event: 'dialRotate', action: 'io.github.minjungw00.musicdeckbridge.volume',
      context: 'volume', payload: { ticks: 1 } } }));
  await rotate();
  await page.waitForFunction(() => checks.length === 1 && slider.value === 54);
  await rotate();
  await page.waitForFunction(() => checks.length === 2 && slider.value === 58, null, { timeout: 1500 });
  await waitFor(() => worker.evaluate(() => results.length === 1));
  await page.evaluate(() => {
    checks[0]();
    slider.setAttribute('aria-valuenow', slider.value = 54);
    checks[1]();
  });
  await waitFor(() => worker.evaluate(() => results.length === 2));
  const outcomes = await worker.evaluate(() => results);
  assert.equal(outcomes[0], 'ok');
  assert.notEqual(outcomes[1], 'ok');
  assert.equal(await page.evaluate(() => document.body.dataset.volume_delta), '2');
});

test('live commands reuse the isolated reader but reject the old document after reload', async t => {
  const { context, worker, music, waitFor, press } = await pairedControlFixture(t);
  const page = await context.newPage();
  await page.goto(music + 'watch?v=aaaaaaaaaaa&list=PLfirst');
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; });
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.key === 'aaaaaaaaaaa'));
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
    const options = { target: { tabId: tab.id }, world: 'ISOLATED' };
    globalThis.checkReader = () => chrome.scripting.executeScript({ ...options,
      func: () => globalThis.previousReader === globalThis.MusicDeckContentMetadata });
    await chrome.scripting.executeScript({ ...options,
      func: () => { globalThis.previousReader = globalThis.MusicDeckContentMetadata; } });
  });
  assert.equal(await press('repeat'), 'ok');
  assert.equal(await worker.evaluate(async () => (await checkReader())[0].result), true);
  const previous = await worker.evaluate(async () => {
    const { player } = await management.check();
    const [page] = await chrome.scripting.executeScript({ target: { tabId: Number(player.id) },
      world: 'ISOLATED', func: () => window.__MUSIC_DECK_BRIDGE_PAGE__ });
    return { id: player.id, pageId: page.result };
  });
  assert.ok(previous.pageId);
  await page.reload();
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => { initialized = true; });
  await waitFor(() => worker.evaluate(async () => (await management.check()).player?.key === 'aaaaaaaaaaa'));
  const outcome = await worker.evaluate(async player => {
    const error = {};
    const ok = await performBrowserCommand({ type: 'repeat', preferredTabId: Number(player.id),
      pageId: player.pageId, playlistId: 'PLfirst' }, undefined, error);
    return { ok, reason: error.reason };
  }, previous);
  assert.deepEqual(outcome, { ok: false, reason: 'player-changed' });
  assert.equal(await page.evaluate(() => document.body.dataset.repeatModes), undefined);
});
