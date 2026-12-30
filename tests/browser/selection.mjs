import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime, musicURL, until } from '../helpers/browser-runtime.mjs';

test('reading a playlist in an inactive tab preserves the Deck target and distinguishes partial results', async t => {
  const { browser, worker, watch, settings, token, postEvent, origin, bridge } = await createRuntime(t);
  const selected = () => worker.evaluate(async token => (await post('/status', { token })).player, token);
  const source = await browser.newPage();
  await source.goto(watch);
  await source.waitForFunction(() => ready && cued);
  await source.evaluate(() => { api.playVideo(); document.dispatchEvent(new Event('yt-navigate-finish')); });
  const original = await until(async () => {
    const player = await selected();
    return player?.playing && player.trackEpoch && player;
  }, 'playing source');
  const videoId = original.playerTrackId || original.key;
  assert.equal(videoId, 'aaaaaaaaaaa');

  // Give the inactive player a different song with the same label. The
  // lookup must use the Deck song, never the player on the playlist page.
  settings.homeTrack = { index: 1, watch: false };
  const url = musicURL + 'playlist?list=PL_fixture';
  const created = browser.waitForEvent('page');
  const tabId = await worker.evaluate(async url => (await chrome.tabs.create({ url, active: false })).id, url);
  const list = await created;
  await list.waitForURL(url);
  await until(() => worker.evaluate(id => playerSnapshots.some(s => Number(s.clientId) === id), tabId), 'second player');
  const preset = { browser: 'chrome', id: 'PL_fixture' };
  const event = (event, payload) => bridge.post('/__test/event', { token, event: {
    event, context: 'check', action: 'io.github.minjungw00.musicdeckbridge.playlist', payload,
  } }, { origin });
  await event('willAppear', { settings: { playlistDestination: preset } });
  let next = 0;
  const ack = () => {
    const index = next++;
    return until(() => worker.evaluate(i => acknowledgments[i], index), 'command receipt');
  };
  const check = async (status, issue) => {
    await event('sendToPlugin', { type: 'playlist-check', ...preset });
    const result = await ack();
    assert.deepEqual(result.playlist, { status, ...(issue && { issue }) }, JSON.stringify(result));
  };
  await list.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span class="second-subtitle">3 songs</span></ytmusic-responsive-header-renderer>
      <ytmusic-playlist-shelf-renderer id="shelf"></ytmusic-playlist-shelf-renderer>`);
    const shelf = document.getElementById('shelf');
    window.populate = ids => {
      shelf.replaceChildren();
      const contents = ids.map(videoId => {
        const row = document.createElement('ytmusic-responsive-list-item-renderer');
        row.data = { playlistItemData: { videoId } };
        row.textContent = 'Fixture song';
        shelf.append(row);
        return { musicResponsiveListItemRenderer: row.data };
      });
      shelf.data = { playlistId: 'PL_fixture', contents };
    };
  });
  const other = await list.evaluate(() => api.getVideoData().video_id);
  for (const [ids, expected] of [
    [[other], 'unknown'], [[videoId], 'unknown'], [[other, other, other], 'absent'],
    [[other, other, videoId], 'present'], [[videoId, other, videoId], 'duplicate'],
  ]) {
    await list.evaluate(ids => populate(ids), ids);
    await check(expected, expected === 'unknown' ? 'incomplete' : undefined);
  }
  assert.equal(await worker.evaluate(async id => (await chrome.tabs.get(id)).active, tabId), false);
  const after = await selected();
  assert.equal(after.id, original.id);
  assert.equal(after.trackEpoch, original.trackEpoch);
  await postEvent('volume_delta');
  assert.equal((await ack()).ok, true);
  assert.deepEqual(await source.evaluate(() => [location.href, playing, slider.value]), [watch, true, 54]);
  assert.deepEqual(await list.evaluate(() => [location.href, playing, slider.value]), [url, false, 50]);
  const another = browser.waitForEvent('page');
  await worker.evaluate(url => chrome.tabs.create({ url, active: false }), url);
  const copy = await another;
  await copy.waitForURL(url);
  await check('unknown', 'multiple');
  await copy.close();
  await check('duplicate');
  const auto = playlistAutoCheck => event('didReceiveSettings', {
    settings: { playlistDestination: preset, playlistAutoCheck },
  });
  await auto(true);
  assert.deepEqual((await ack()).playlist, { status: 'duplicate' });
  await source.evaluate(() => {
    index = 2;
    history.replaceState(null, '', '/watch?v=ccccccccccc');
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  assert.deepEqual((await ack()).playlist, { status: 'absent' });
  await auto(false);
  assert.equal(await worker.evaluate(async id => (await chrome.tabs.get(id)).active, tabId), false);
  assert.deepEqual(await source.evaluate(() => [api.getVideoData().video_id, playing]), ['ccccccccccc', true]);
  // Inactivity alone cannot pin the song. If playback moves to the other
  // tab, an earlier membership observation belongs to the previous target.
  await source.evaluate(() => { api.pauseVideo(); document.dispatchEvent(new Event('yt-navigate-finish')); });
  await until(async () => (await selected())?.playing === false, 'original player paused');
  assert.equal((await selected()).id, original.id);
  await list.waitForFunction(() => ready && cued, undefined, { polling: 100 });
  await list.evaluate(() => { api.playVideo(); document.dispatchEvent(new Event('yt-navigate-finish')); });
  await until(async () => (await selected())?.id === String(tabId), 'playing tab takes priority');
  assert.equal(await worker.evaluate(async id => (await chrome.tabs.get(id)).active, tabId), false);
  await list.close();
  await until(async () => (await selected())?.id === original.id, 'original player restored');
  await check('unknown', 'closed');
  assert.equal(browser.pages().some(page => page.url() === url), false);
});

// The success path requires a completed final read. Let one real sync
// finish and hold any subsequent sync at its source until the tab closes.
// The separate interrupted-read test closes while MAIN is still pending.
async function closeAfterSync(worker, page) {
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, url: 'https://music.youtube.com/*' });
    const [read] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'ISOLATED',
      func: () => new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(Error('final sync timed out')), 10000);
        const runtime = (globalThis.browser ?? chrome).runtime;
        const send = runtime.sendMessage.bind(runtime);
        let sent = false;
        runtime.sendMessage = message => {
          if (message.type !== 'sync') return send(message);
          if (sent) return new Promise(() => {});
          sent = true;
          const result = send(message);
          result.then(() => {
            clearTimeout(timeout);
            resolve(message.state.trackId);
          }, reject);
          return result;
        };
        window.dispatchEvent(new Event('focus'));
      }) });
    if (read.result !== 'aaaaaaaaaaa') throw Error('unexpected final song');
  });
  await page.close();
}

test('the popup reopens a paused watch track and waits for a delayed title', async t => {
  const { browser, worker, watch, readSavedTrack, settings } = await createRuntime(t);
  const restored = await browser.newPage();
  await restored.goto(watch);
  await until(() => worker.evaluate(async () => (await chrome.storage.local.get('lastTrack')).lastTrack?.trackId === 'aaaaaaaaaaa'),
    'Chrome saves a restored selection before playback');
  await until(async () => (await readSavedTrack())?.trackId === 'aaaaaaaaaaa',
    'bridge saves a restored selection before playback');
  assert.equal(await restored.evaluate(() => playing), false);
  await closeAfterSync(worker, restored);
  assert.equal((await worker.evaluate(() => localPlayer.check())).savedPlayer?.key, 'aaaaaaaaaaa');
  assert.deepEqual(await worker.evaluate(() => localPlayer.savedControl({ command: 'toggle', trackKey: 'aaaaaaaaaaa' })), { ok: true });
  const reopened = await until(() => browser.pages().find(page => page.url() === watch), 'reopened saved track');
  assert.equal(await reopened.evaluate(() => playing), true);
  await closeAfterSync(worker, reopened);
  settings.apiTitle = '';
  const restoring = worker.evaluate(() => localPlayer.savedControl({ command: 'mute', trackKey: 'aaaaaaaaaaa' }));
  const waiting = await Promise.race([
    until(() => browser.pages().find(page => page.url() === watch), 'delayed title tab'),
    restoring,
  ]);
  if (!waiting.waitForFunction) assert.fail('Mute returned before tab creation with ' + JSON.stringify(waiting));
  await waiting.waitForFunction(() => ready && cued);
  assert.deepEqual(await waiting.evaluate(() => [playerTitle, muted]), ['', false]);
  await waiting.evaluate(() => {
    playerTitle = 'Fixture song';
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  assert.deepEqual(await restoring, { ok: true });
  assert.deepEqual(await waiting.evaluate(() => [playerTitle, muted, document.body.dataset.mute]), ['Fixture song', true, '1']);
});

test('a conflicting player ID and watch URL leave only display metadata after closure', async t => {
  const { browser, worker, readSavedTrack } = await createRuntime(t);
  const mismatched = await browser.newPage();
  await mismatched.goto(`${musicURL}watch?v=bbbbbbbbbbb&fixtureObservedTrack=aaaaaaaaaaa`);
  await until(() => worker.evaluate(async () => {
    const saved = (await chrome.storage.local.get('lastTrack')).lastTrack;
    return saved?.displayOnly && !saved.trackId && saved.title === 'Fixture song';
  }), 'a conflicting selection is stored for display only');
  await until(async () => (await readSavedTrack())?.displayOnly, 'the live bridge invalidates the mismatched song');
  await mismatched.close();
  const closedTrack = await until(async () => {
    const track = await readSavedTrack();
    return track.displayOnly && track;
  }, 'the bridge saves only the display metadata when the mismatched tab closes');
  assert.equal(closedTrack.trackId, '');
  assert.equal(closedTrack.playerTrackId, undefined);
  const display = (await worker.evaluate(() => localPlayer.check())).savedPlayer;
  for (const command of ['like', 'dislike', 'toggle']) {
    const blocked = await worker.evaluate(input => localPlayer.savedControl(input), { command, trackKey: display.key });
    assert.equal(blocked.reason, 'player-not-ready');
  }
  assert.equal(browser.pages().some(page => page.url().startsWith(musicURL)), false);
  assert.equal(closedTrack.title, 'Fixture song');
  assert.equal(closedTrack.positionSeconds, undefined);
  assert.equal(closedTrack.repeatMode, undefined);
});

// Hold just one state read for the active tab. Release it only after the
// real tab removal notification, optionally after another tab also closes.
async function holdPlayerRead(worker) {
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, url: 'https://music.youtube.com/*' });
    const original = chrome.scripting.executeScript;
    chrome.scripting.executeScript = async options => {
      if (options.target.tabId === tab.id && options.world === 'MAIN' && options.args?.[0]?.type === 'state') {
        chrome.scripting.executeScript = original;
        await new Promise(resolve => {
          globalThis.readHeld = true;
          function removed(id) {
            if (id !== tab.id) return;
            chrome.tabs.onRemoved.removeListener(removed);
            globalThis.releaseRead = resolve;
          }
          chrome.tabs.onRemoved.addListener(removed);
        });
      }
      return original.call(chrome.scripting, options);
    };
  });
  await until(() => worker.evaluate(() => globalThis.readHeld), 'last player read started');
  return async () => {
    await until(() => worker.evaluate(() => !!globalThis.releaseRead), 'tab removal observed');
    await worker.evaluate(() => {
      releaseRead();
      delete globalThis.releaseRead;
      delete globalThis.readHeld;
    });
  };
}

test('closing during the final player read blocks stale and refreshed saved popup inputs', async t => {
  const { browser, worker, watch, readSavedTrack } = await createRuntime(t);
  // Hold one real MAIN read until Chromium has retired its tab. A matching
  // title and stale watch URL must not leave a clickable saved rating.
  const closingPage = await browser.newPage();
  await closingPage.goto(watch);
  await until(async () => (await readSavedTrack())?.trackId === 'aaaaaaaaaaa' &&
    await worker.evaluate(async () => MusicDeckTrackIdentity.restorableTrackId(await lastPlayer.get()) === 'aaaaaaaaaaa'),
  'both stores confirmed the original selection');
  const release = await holdPlayerRead(worker);
  assert.equal(await closingPage.evaluate(() => { index = 1; return api.getVideoData().video_id; }), 'bbbbbbbbbbb');
  await closingPage.close();
  await release();
  await until(async () => (await readSavedTrack())?.displayOnly, 'bridge withdrew the interrupted track');
  const interruptedSaved = await worker.evaluate(async () => (await localPlayer.check()).savedPlayer);
  assert.equal(interruptedSaved.displayOnly, true);
  assert.equal(interruptedSaved.trackId, '');
  await until(() => worker.evaluate(async () => (await chrome.storage.local.get('lastTrack')).lastTrack.displayOnly),
    'the popup persisted the interrupted selection for display only');
  for (const [trackKey, reason] of [['aaaaaaaaaaa', 'player-changed'], [interruptedSaved.key, 'player-not-ready']]) {
    for (const command of ['like', 'mute', 'repeat', 'shuffle']) {
      const result = await worker.evaluate(input => localPlayer.savedControl(input), { command, trackKey });
      assert.deepEqual(result, { ok: false, reason });
    }
  }
  assert.equal(browser.pages().some(page => page.url().startsWith(musicURL)), false);
});

test('foreground changes select one paused Music tab through repeated observations and closure', async t => {
  const { browser, worker, watch, selectedTrack, readSavedTrack } = await createRuntime(t);
  const firstTab = await browser.newPage();
  const secondTab = await browser.newPage();
  await firstTab.goto(watch);
  await secondTab.goto(`${musicURL}watch?v=bbbbbbbbbbb`);
  await firstTab.bringToFront();
  await until(async () => await selectedTrack() === 'aaaaaaaaaaa', 'the first paused tab is selected while active');
  await secondTab.bringToFront();
  await until(async () => await selectedTrack() === 'bbbbbbbbbbb', 'the new active paused tab is selected');
  const selectionStart = await worker.evaluate(() => tabSelections.length);
  const selections = await until(() => worker.evaluate(start => {
    const rows = tabSelections.slice(start);
    return ['aaaaaaaaaaa', 'bbbbbbbbbbb'].every(id => rows.filter(row => row.trackId === id).length >= 2) && rows;
  }, selectionStart), 'both tabs continue reporting after a single activation');
  for (const row of selections) assert.equal(row.selected, row.trackId === 'bbbbbbbbbbb');
  assert.equal((await readSavedTrack())?.trackId, 'bbbbbbbbbbb');
  assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('lastTrack')).lastTrack.trackId), 'bbbbbbbbbbb');
  await secondTab.close();
  await until(async () => await selectedTrack() === 'aaaaaaaaaaa', 'the remaining Music tab is selected after closure');
  await firstTab.close();
});

async function rateAfterClose({ worker, browser, postEvent, selectedTrack, settings }, command, index, watch, ok) {
  await until(async () => !await selectedTrack(), 'all closed players retired');
  settings.homeTrack = { index, watch };
  const before = await worker.evaluate(() => acknowledgments.length);
  await postEvent(command);
  const result = await until(() => worker.evaluate(n => acknowledgments[n], before), 'rating acknowledgement');
  const page = browser.pages().find(p => p.url().startsWith(musicURL));
  assert.ok(page, 'rating reached the restored player');
  const observed = await page.evaluate(command => ({
    id: api.getVideoData().video_id, url: new URL(location.href).searchParams.get('v'),
    clicks: Number(document.body.dataset[command] || 0), playing,
  }), command);
  const id = 'abcde'[index].repeat(11);
  assert.deepEqual({ ok: result.ok, reason: result.reason, ...observed }, {
    ok, reason: ok ? undefined : 'player-changed', id, url: watch ? id : null, clicks: ok ? 1 : 0, playing: false,
  });
}

for (const restoredIndex of [0, 2]) {
  test(`after overlapping closes a Deck rating targets only the last confirmed tab (restore ${restoredIndex})`, async t => {
    const runtime = await createRuntime(t);
    const { browser, worker, readSavedTrack } = runtime;
    const first = await browser.newPage();
    await first.goto(musicURL);
    await first.waitForFunction(() => ready && cued);
    await first.evaluate(() => { initialized = playing = true; index = 0; });
    await until(() => worker.evaluate(async () => (await management.check()).player?.playing), 'first tab playing');
    const second = await browser.newPage();
    await second.goto(musicURL);
    await second.evaluate(() => { initialized = true; index = 1; });
    await until(() => worker.evaluate(() => completedSync.id === 'bbbbbbbbbbb'), 'second tab reported B');
    await first.bringToFront();
    assert.equal((await readSavedTrack()).playerTrackId, 'aaaaaaaaaaa');
    const release = await holdPlayerRead(worker);
    await first.close();
    await second.bringToFront();
    await second.evaluate(() => { index = 2; document.dispatchEvent(new Event('yt-navigate-finish')); });
    await until(() => worker.evaluate(() => completedSync.id === 'ccccccccccc' && !!completedSync.epoch),
      'remaining tab published C while the first read was outstanding');
    await second.close();
    await release();
    await until(async () => !await runtime.selectedTrack(), 'both tabs retired');
    const popup = await worker.evaluate(async () => (await localPlayer.check()).savedPlayer);
    const plugin = await readSavedTrack();
    assert.equal(popup.playerTrackId, 'ccccccccccc');
    assert.equal(plugin.playerTrackId, popup.playerTrackId);
    await rateAfterClose(runtime, 'like', restoredIndex, false, restoredIndex === 2);
  });
}

const form = watch => watch ? 'watch URL' : 'API only';
for (const before of [false, true]) for (const after of [false, true]) {
  for (const same of [true, false]) {
    test(`cold Deck rating from ${form(before)} to ${form(after)} with ${same ? 'the same' : 'a different'} ID`, async t => {
      const runtime = await createRuntime(t);
      const { settings, browser, worker, readSavedTrack } = runtime;
      settings.homeTrack = { index: 2, watch: before };
      const page = await browser.newPage();
      await page.goto(musicURL);
      await until(() => worker.evaluate(() => completedSync.id === 'ccccccccccc' && !!completedSync.epoch),
        'confirmed source before close');
      await page.close();
      const saved = await readSavedTrack();
      assert.equal(before ? saved.trackId : saved.playerTrackId, 'ccccccccccc');
      await rateAfterClose(runtime, before ? 'like' : 'dislike', same ? 2 : 0, after, same);
    });
  }
}

for (const failure of ['single failure', 'persistent failure', 'lost reply']) {
  test(`a close notification with a ${failure} cannot keep a retired playing tab ahead of a paused successor`, async t => {
    const runtime = await createRuntime(t);
    const { worker, browser, settings, readSavedTrack } = runtime;
    settings.homeTrack = { index: 0, watch: false };
    const first = await browser.newPage();
    await first.goto(musicURL);
    await first.evaluate(() => { playing = true; document.dispatchEvent(new Event('yt-navigate-finish')); });
    await until(() => worker.evaluate(async () => (await management.check()).player?.playing), 'playing A');
    await worker.evaluate(failure => {
      const original = fetch;
      globalThis.failedId = null;
      globalThis.fetch = async (url, options) => {
        if (url.endsWith('/player-closed')) {
          const { clientId } = JSON.parse(options.body);
          if (failedId === null || (clientId === failedId && failure === 'persistent failure')) {
            failedId = clientId;
            if (failure === 'lost reply') await original(url, options);
            throw Error('interrupted close');
          }
        }
        return original(url, options);
      };
    }, failure);
    await first.close();
    await until(() => worker.evaluate(() => failedId !== null), 'interrupted close');
    settings.homeTrack = { index: 2, watch: false };
    const next = await browser.newPage();
    await next.goto(musicURL);
    await until(() => worker.evaluate(() => completedSync.id === 'ccccccccccc' && !!completedSync.epoch), 'successor sync');
    assert.equal(await worker.evaluate(async () => (await management.check()).player?.playerTrackId), 'ccccccccccc');
    await next.close();
    await until(async () => !await runtime.selectedTrack(), 'successor retired');
    assert.equal((await readSavedTrack()).playerTrackId, 'ccccccccccc');
    assert.equal(await worker.evaluate(async () => (await lastPlayer.get()).playerTrackId), 'ccccccccccc');
    await rateAfterClose(runtime, 'like', 0, false, false);
  });
}

for (const before of [true, false]) for (const after of [true, false]) {
  test(`delayed independent title from ${form(before)} to ${form(after)} waits for the original song`, async t => {
    const { worker, browser, settings, selectedTrack, postEvent } = await createRuntime(t);
    settings.homeTrack = { index: 2, watch: before };
    const page = await browser.newPage();
    await page.goto(musicURL);
    await until(() => worker.evaluate(() => completedSync.id === 'ccccccccccc' && !!completedSync.epoch), 'source');
    await page.close();
    await until(async () => !await selectedTrack(), 'source retired');
    settings.homeTrack = { index: 2, watch: after };
    settings.apiTitle = '';
    const command = before ? 'like' : 'dislike';
    await postEvent(command);
    const waiting = await until(() => browser.pages().find(p => p.url().startsWith(musicURL)), 'restored tab');
    await waiting.waitForFunction(() => ready && cued);
    assert.equal(await waiting.evaluate(key => document.body.dataset[key], command), undefined);
    assert.deepEqual(await worker.evaluate(() => acknowledgments), []);
    if (before && after) {
      await postEvent('mute');
      await waiting.waitForFunction(() => muted, undefined, { timeout: 3000 });
      const volume = await until(() => worker.evaluate(() => acknowledgments[0]), 'mute while rating waits');
      assert.equal(volume.ok, true);
      assert.equal(await waiting.evaluate(() => document.body.dataset.like), undefined);
    }
    await waiting.evaluate(() => {
      playerTitle = 'Fixture song';
      document.dispatchEvent(new Event('yt-navigate-finish'));
    });
    const ack = await until(() => worker.evaluate(n => acknowledgments[n], Number(before && after)), 'rating accepted');
    assert.equal(ack.ok, true, ack.reason);
    assert.deepEqual(await waiting.evaluate(key => [document.body.dataset[key], playing], command), ['1', false]);
  });
}

for (const playlist of ['PLsame', 'PLother', '']) {
  test(`a saved popup queue command verifies the playlist across URL loss (list=${playlist})`, async t => {
    const { worker, browser, settings, selectedTrack, watch } = await createRuntime(t);
    const page = await browser.newPage();
    await page.goto(watch + '&list=PLsame');
    await until(() => worker.evaluate(() => completedSync.id === 'aaaaaaaaaaa' && !!completedSync.epoch), 'source');
    await page.close();
    await until(async () => !await selectedTrack(), 'source retired');
    settings.apiTitle = '';
    await browser.addInitScript(playlist => {
      document.addEventListener('DOMContentLoaded', () => {
        initialized = true;
        history.replaceState(null, '', '/?list=' + playlist);
      });
    }, playlist);
    const restoring = worker.evaluate(() => localPlayer.savedControl({
      command: 'shuffle', trackKey: 'aaaaaaaaaaa', playlistId: 'PLsame',
    }));
    const waiting = await until(() => browser.pages().find(p => p.url().startsWith(musicURL)), 'restored tab');
    await waiting.waitForFunction(() => ready && cued);
    assert.equal(await waiting.evaluate(() => document.body.dataset.shuffle), undefined);
    await waiting.evaluate(() => {
      playerTitle = 'Fixture song';
      document.dispatchEvent(new Event('yt-navigate-finish'));
    });
    const result = await restoring;
    const same = playlist === 'PLsame';
    assert.equal(result.ok, same, result.reason);
    assert.deepEqual(await waiting.evaluate(() => [Number(document.body.dataset.shuffle || 0), playing]), [Number(same), false]);
  });
}

for (const recover of [true, false]) {
  test(`a missed final sync ${recover ? 'recovers on close' : 'cannot authorize a stale Deck rating'}`, async t => {
    const { worker, browser, settings, selectedTrack, readSavedTrack, postEvent } = await createRuntime(t);
    settings.homeTrack = { index: 0, watch: false };
    const page = await browser.newPage();
    await page.goto(musicURL);
    await until(() => worker.evaluate(() => completedSync.id === 'aaaaaaaaaaa' && !!completedSync.epoch), 'saved A');
    await worker.evaluate(recover => {
      const original = fetch;
      globalThis.fetch = async (url, options) => {
        if (url.endsWith('/sync') && JSON.parse(options.body).state.playerTrackId === 'ccccccccccc') {
          globalThis.droppedSync = true;
          throw Error('unreachable sync');
        }
        // Simulate a peer which only knows how to retire the old player.
        if (!recover && url.endsWith('/player-closed')) {
          const { token, clientId } = JSON.parse(options.body);
          return original(url, { ...options, body: JSON.stringify({ token, clientId }) });
        }
        return original(url, options);
      };
    }, recover);
    await page.evaluate(() => { index = 2; document.dispatchEvent(new Event('yt-navigate-finish')); });
    await until(() => worker.evaluate(() => globalThis.droppedSync), 'lost C');
    await page.close();
    await until(async () => !await selectedTrack(), 'retired');
    assert.equal((await readSavedTrack()).playerTrackId, recover ? 'ccccccccccc' : 'aaaaaaaaaaa');
    assert.equal(await worker.evaluate(async () => (await lastPlayer.get()).playerTrackId), 'ccccccccccc');
    if (recover) return;
    await postEvent('like');
    const ack = await until(() => worker.evaluate(() => acknowledgments[0]), 'mismatch rejected');
    assert.equal(ack.reason, 'player-changed');
    assert.equal(browser.pages().some(p => p.url().startsWith(musicURL)), false);
  });
}

test('closing a waiting rating releases the next saved song without replaying the old input', async t => {
  const { browser, worker, settings, selectedTrack, postEvent } = await createRuntime(t);
  async function save(index, id) {
    settings.apiTitle = 'Fixture song';
    settings.homeTrack = { index, watch: false };
    const page = await browser.newPage();
    await page.goto(musicURL);
    await until(() => worker.evaluate(id => completedSync.id === id && !!completedSync.epoch, id), 'source');
    await page.close();
    await until(async () => !await selectedTrack(), 'retired');
  }
  await save(0, 'aaaaaaaaaaa');
  settings.apiTitle = '';
  await postEvent('like');
  const restored = () => until(() => browser.pages().find(p => p.url().startsWith(musicURL)), 'restored tab');
  const first = await restored();
  await first.waitForFunction(() => ready && cued);
  assert.deepEqual(await worker.evaluate(() => acknowledgments), []);
  await first.close();
  await until(async () => !await selectedTrack(), 'first restore closed');
  await save(2, 'ccccccccccc');
  await postEvent('dislike');
  const second = await restored();
  const results = await until(() => worker.evaluate(() => acknowledgments.length === 2 && acknowledgments), 'both results');
  assert.deepEqual(results.map(result => result.reason || result.ok), ['player-changed', true]);
  assert.deepEqual(await second.evaluate(() => [index, document.body.dataset.like, document.body.dataset.dislike]),
    [2, undefined, '1']);
});

for (const before of [true, false]) for (const after of [true, false]) for (const late of ['match', 'conflict']) {
  test(`queued saved ratings with a delayed artist (${form(before)} to ${form(after)}, ${late})`, async t => {
    const { browser, worker, settings, selectedTrack, postEvent } = await createRuntime(t);
    settings.homeTrack = { index: 2, watch: before };
    const page = await browser.newPage();
    await page.goto(musicURL);
    await until(() => worker.evaluate(() => completedSync.id === 'ccccccccccc' && !!completedSync.epoch), 'source');
    await page.close();
    await until(async () => !await selectedTrack(), 'source closed');
    settings.homeTrack = { index: 2, watch: after };
    await browser.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      document.querySelector('.byline').textContent = '';
    }));
    const command = before ? 'dislike' : 'like';
    // Capture all three before the restored tab publishes a new artist.
    const other = before ? 'like' : 'dislike';
    for (const input of [command, command, other]) await postEvent(input);
    const restored = await until(() => browser.pages().find(p => p.url().startsWith(musicURL)), 'restoring');
    await restored.waitForFunction(() => ready && cued);
    assert.deepEqual(await worker.evaluate(() => acknowledgments), []);
    assert.equal(await restored.evaluate(key => document.body.dataset[key], command), undefined);
    await restored.evaluate(late => {
      document.querySelector('.byline').textContent = late === 'match' ? 'Fixture artist' : 'Other';
      document.dispatchEvent(new Event('yt-navigate-finish'));
    }, late);
    const results = await until(() => worker.evaluate(() => acknowledgments.length === 3 && acknowledgments), 'rating results');
    assert.deepEqual(results.map(ack => ack.reason || ack.ok), Array(3).fill(late === 'match' ? true : 'player-changed'));
    const counts = await restored.evaluate(keys => keys.map(key => Number(document.body.dataset[key] || 0)), [command, other]);
    assert.deepEqual(counts, late === 'match' ? [2, 1] : [0, 0]);
  });
}

for (const outcome of ['match', 'conflict', 'closed']) {
  test(`saved popup Mute waits for the byline on the original page (${outcome})`, async t => {
    const { browser, worker, watch, selectedTrack } = await createRuntime(t);
    const page = await browser.newPage();
    await page.goto(watch);
    await until(() => worker.evaluate(() => completedSync.id === 'aaaaaaaaaaa' && !!completedSync.epoch), 'source');
    await page.close();
    await until(async () => !await selectedTrack(), 'source closed');
    await browser.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
      document.querySelector('.byline').textContent = '';
    }));
    const result = worker.evaluate(() => localPlayer.savedControl({ command: 'mute', trackKey: 'aaaaaaaaaaa' }));
    const restored = await until(() => browser.pages().find(p => p.url() === watch), 'restored popup tab');
    await restored.waitForFunction(() => ready && cued);
    assert.equal(await restored.evaluate(() => document.body.dataset.mute), undefined);
    if (outcome === 'closed') {
      await restored.close();
      assert.equal((await result).reason, 'player-changed');
      assert.equal(browser.pages().some(p => p.url().startsWith(musicURL)), false);
      return;
    }
    await restored.evaluate(outcome => {
      document.querySelector('.byline').textContent = outcome === 'match' ? 'Fixture artist' : 'Other';
    }, outcome);
    const reply = await result;
    assert.equal(reply.reason || reply.ok, outcome === 'match' ? true : 'player-changed');
    assert.equal(await restored.evaluate(() => document.body.dataset.mute), outcome === 'match' ? '1' : undefined);
  });
}

for (const change of ['none', 'song', 'artist']) {
  test(`saved popup rating waiting on an open tab retains its initial selection (${change})`, async t => {
    const { browser, worker, watch } = await createRuntime(t);
    const page = await browser.newPage();
    await page.goto(watch);
    await until(() => worker.evaluate(() => completedSync.id === 'aaaaaaaaaaa' && !!completedSync.epoch), 'source');
    await page.evaluate(() => document.querySelector('ytmusic-like-button-renderer').removeAttribute('like-status'));
    // Hold exactly one retry so both real observations land inside the wait.
    await worker.evaluate(() => {
      const service = MusicDeckLocalPlayer.create({ chrome, pageControls: MusicDeckPageControls, lastPlayer,
        tabCommands: localCommands, wait: ms => globalThis.resumeRating ? new Promise(resolve => setTimeout(resolve, ms)) :
          new Promise(resolve => { globalThis.resumeRating = resolve; }) });
      globalThis.pendingRating = service.savedControl({ command: 'like', trackKey: 'aaaaaaaaaaa' });
    });
    await until(() => worker.evaluate(() => !!globalThis.resumeRating), 'waiting for rating control');
    await page.evaluate(change => {
      if (change === 'song') { index = 1; history.replaceState(null, '', '/watch?v=bbbbbbbbbbb'); }
      if (change === 'artist') document.querySelector('.byline').textContent = 'Other';
    }, change);
    const middle = await worker.evaluate(async () => (await localPlayer.check()).player);
    assert.equal(middle.trackId, change === 'song' ? 'bbbbbbbbbbb' : 'aaaaaaaaaaa');
    assert.equal(middle.artist, change === 'artist' ? 'Other' : 'Fixture artist');
    // A live read observes the change immediately. Only a content sync
    // updates the saved control target. Exercise both writes deterministically.
    const waitForSaved = (key, artist) => until(() => worker.evaluate(async ({ key, artist }) => {
      const saved = await lastPlayer.get();
      return saved?.key === key && saved.artist === artist && !saved.displayOnly;
    }, { key, artist }), 'saved selection ' + key + ' / ' + artist);
    if (change !== 'none') await waitForSaved(middle.trackId, middle.artist);
    await page.evaluate(() => {
      index = 0;
      history.replaceState(null, '', '/watch?v=aaaaaaaaaaa');
      document.querySelector('.byline').textContent = 'Fixture artist';
      document.querySelector('ytmusic-like-button-renderer').setAttribute('like-status', 'INDIFFERENT');
    });
    if (change !== 'none') await waitForSaved('aaaaaaaaaaa', 'Fixture artist');
    const result = await worker.evaluate(async () => { await localPlayer.check(); resumeRating(); return pendingRating; });
    assert.equal(result.reason || result.ok, change === 'none' ? true : 'player-changed');
    assert.equal(await page.evaluate(() => document.body.dataset.like), change === 'none' ? '1' : undefined);
    if (change !== 'none') {
      const fresh = await worker.evaluate(() => localPlayer.savedControl({ command: 'like', trackKey: 'aaaaaaaaaaa' }));
      assert.equal(fresh.ok, true);
      assert.equal(await page.evaluate(() => document.body.dataset.like), '1');
    }
  });
}

test('saved popup queue controls reject changes observed before tab creation returns', async t => {
  const { browser, worker, watch, readSavedTrack } = await createRuntime(t);
  const url = watch + '&list=PLfirst';
  const page = await browser.newPage();
  await page.goto(url);
  await until(async () => (await readSavedTrack())?.playlistId === 'PLfirst', 'saved playlist');
  await closeAfterSync(worker, page);
  await worker.evaluate(() => {
    const create = chrome.tabs.create.bind(chrome.tabs);
    chrome.tabs.create = async options => {
      const tab = await create(options);
      await new Promise(resolve => { globalThis.finishCreate = resolve; });
      return tab;
    };
  });
  for (const command of ['repeat', 'shuffle']) {
    const input = { command, trackKey: 'aaaaaaaaaaa', playlistId: 'PLfirst' };
    const pending = worker.evaluate(input => localPlayer.savedControl(input), input);
    const opened = await until(() => browser.pages().find(p => p.url() === url), 'saved queue tab');
    await opened.waitForFunction(() => ready && cued);
    const read = () => worker.evaluate(async () => (await localPlayer.check()).player);
    const initial = await until(async () => (await read())?.playlistEpoch, 'initial queue');
    await opened.evaluate(() => {
      history.replaceState({}, '', '?v=aaaaaaaaaaa&list=PLsecond');
      history.replaceState({}, '', '?v=aaaaaaaaaaa&list=PLfirst');
    });
    assert.notEqual((await read()).playlistEpoch, initial);
    await worker.evaluate(() => finishCreate());
    assert.deepEqual(await pending, { ok: false, reason: 'player-changed' });
    assert.equal(await opened.evaluate(() => !!(document.body.dataset.repeatModes || document.body.dataset.shuffle)), false);
    assert.equal((await worker.evaluate(input => localPlayer.savedControl(input), input)).ok, true);
    await closeAfterSync(worker, opened);
  }
});
