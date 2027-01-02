import { installPlaylist, installPlaylistControls } from '../helpers/playlist.mjs';
import { installMiniPlayer } from '../helpers/music-page.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime, musicURL, until } from '../helpers/browser-runtime.mjs';

test('document-bound commands follow elapsed time across isolated and MAIN wall clock changes', async t => {
  const { browser, worker, watch, postEvent, selectedTrack } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await until(selectedTrack, 'live player');
  // Vary only the destination clocks. An actual delay must still expire
  // before a write even if both clocks run behind the sending worker.
  await worker.evaluate(() => {
    const send = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = async (id, message, ...rest) => {
      if (message.type === 'bridge-command' && globalThis.deliveryDelay) {
        await new Promise(resolve => setTimeout(resolve, deliveryDelay));
      }
      return send(id, message, ...rest);
    };
  });
  for (const [main, isolated, delay, volume] of [
    [2800, 0, 0, 54], [2800, 2800, 0, 58], [-2800, -2800, 1100, 58], [31000, 0, 0, 58],
  ]) {
    const index = await worker.evaluate(async ([main, isolated, delay]) => {
      const [tab] = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
      for (const [world, jump] of [['MAIN', main], ['ISOLATED', isolated]]) {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, world, args: [jump], func: offset => {
          const original = globalThis.originalNow ??= Date.now;
          Date.now = () => original() + offset;
        } });
      }
      globalThis.deliveryDelay = delay;
      return acknowledgments.length;
    }, [main, isolated, delay]);
    await postEvent('volume_delta');
    const ack = await until(() => worker.evaluate(i => acknowledgments[i], index), 'dial receipt');
    assert.equal(ack.ok, !delay && main < 30000, JSON.stringify({ main, isolated, delay, ack }));
    assert.equal(await page.evaluate(() => Number(slider.value)), volume);
  }
});

test('Deck volume traces distinguish an ignored unmute from a deliberate adjustment', async t => {
  const { browser, bridge, worker, watch, postEvent, selectedTrack, playbackTracing } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(() => {
    initialized = true;
    const media = document.querySelector('audio');
    media.volume = 0.07;
    api.getVolume = () => 7;
    slider.setAttribute('aria-valuenow', slider.value = 27);
    let clicks = 0;
    playerBar.querySelector('.volume').onclick = () => {
      if (++clicks === 2) return;
      media.muted = muted = !muted;
      slider.setAttribute('aria-valuenow', slider.value = muted ? 0 : 25);
    };
  });
  await until(selectedTrack, 'live volume target');
  for (const [index, type] of ['mute', 'mute', 'volume_delta', 'mute', 'volume_delta'].entries()) {
    await postEvent(type);
    const ack = await until(() => worker.evaluate(i => acknowledgments[i], index), type);
    assert.equal(ack.ok, ![1, 2].includes(index), type + ' ' + index);
    assert.equal(await page.evaluate(() => slider.value), [0, 0, 0, 27, 31][index]);
  }
  const rows = await worker.evaluate(() => browserChannel.playbackTrace.filter(e => e.stage === 'volume-result'));
  if (!playbackTracing) return assert.deepEqual(rows, []);
  assert.deepEqual(rows.map(r => [r.action, r.beforeMuted, r.afterMuted, r.before, r.after, r.target, r.writes]), [
    ['mute', false, true, 27, 0, null, 0],
    ['unmute', true, true, 0, 0, 27, 0],
    ['blocked', true, true, 0, 0, null, 0],
    ['unmute', true, false, 0, 27, 27, 1],
    ['adjust', false, false, 27, 31, 31, 1],
  ]);
  for (const { id, type } of rows) {
    for (const stage of ['bridge-queued', 'bridge-delivered', 'bridge-result']) {
      await until(() => bridge.output.includes(JSON.stringify({ id, stage, type }).slice(0, -1)), stage);
    }
  }
});

test('real MV3 worker retains cold-tab inputs and safely recovers a replaced receiver', { timeout: 90000 }, async t => {
  const runtime = await createRuntime(t);
  let { browser } = runtime;
  const { bridge, worker, token, origin, postEvent, selectedTrack, readSavedTrack, watch,
    settings, launchBrowser, playbackTracing } = runtime;

  async function closeForInput(type, expectedId) {
    const rating = type === 'like' || type === 'dislike';
    if (rating) {
      // A matching disk record can predate the last input. Close the tab
      // after a fresh confirmed sync, not in the middle of its MAIN read.
      const revision = await worker.evaluate(() => completedSync.revision);
      await until(() => worker.evaluate(({ revision, expectedId }) =>
        completedSync.revision > revision && completedSync.id === expectedId && !!completedSync.epoch,
      { revision, expectedId }), 'fresh confirmation before closing the rating target');
      await until(async () => (await readSavedTrack()).playerTrackId === expectedId, 'saved API rating target');
    }
    for (const page of browser.pages()) if (page.url().startsWith(musicURL)) await page.close();
    if (rating) {
      await until(async () => !await selectedTrack(), 'closed rating target retired');
      assert.equal((await readSavedTrack()).playerTrackId, expectedId, 'confirmed target survives a clean close');
    }
  }
  async function restoreRatingTarget(kind, before, item) {
    // A new player can be cued before reporting the previously observed ID.
    const restoring = await until(() => browser.pages().find(page => page.url().startsWith(musicURL)), 'rating tab')
      .catch(async error => {
        const saved = await readSavedTrack();
        const details = await worker.evaluate(before => ({
          ack: acknowledgments[before], failure: browserChannel.lastFailure,
        }), before);
        t.diagnostic(JSON.stringify({ kind, item, savedId: saved?.playerTrackId,
          displayOnly: saved?.displayOnly, ...details }));
        throw error;
      });
    await restoring.waitForFunction(() => ready && cued);
    assert.equal(await restoring.evaluate(() => api.getVideoData().video_id), '');
    assert.equal(await restoring.evaluate(kind => document.body.dataset[kind], kind), undefined);
    assert.equal(await worker.evaluate(() => acknowledgments.length), before);
    await restoring.evaluate(item => {
      index = item;
      api.getVideoData = () => ({ video_id: tracks[index], title: 'Fixture song' });
    }, item);
  }
  // Every input starts with zero music tabs. Real tab navigation, script injection,
  // runtime messaging, token validation and result ACKs are used without API mocks.
  for (const type of ['toggle', 'nowplaying', 'prev', 'next', 'mute', 'like', 'dislike', 'volume_delta', 'open']) {
    await closeForInput(type, 'ddddddddddd');
    const before = await worker.evaluate(() => acknowledgments.length);
    await postEvent(type);
    if (type === 'like' || type === 'dislike') await restoreRatingTarget(type, before, 3);
    const ack = await until(async () => (await worker.evaluate(() => acknowledgments))[before], `${type} ACK`);
    assert.equal(ack.ok, true, `${type}: ${JSON.stringify(ack)}; ${bridge.output}`);
    const page = await until(() => browser.pages().find(page => page.url().startsWith(musicURL)), 'music tab');
    await page.waitForLoadState();
    const effect = type === 'nowplaying' ? 'toggle' : type;
    if (type !== 'open') assert.equal(await page.evaluate(type => document.body.dataset[type], effect), '1', type);
    assert.equal(await page.evaluate(() => document.body.dataset.early), undefined, 'restored controls must wait for the player');
    assert.equal(await page.evaluate(() => document.body.dataset.uncuedInput), undefined, 'API readiness alone must not authorize playback');
    if (effect === 'toggle') {
      await until(() => worker.evaluate(() => playerSnapshots.some(state => state.playing)), 'MAIN playback state reflected in sync');
      assert.equal(await page.evaluate(() => document.querySelector('audio').paused), true, 'stale media node must not override the site player');
    }
    if (type === 'next') {
      await until(async () => (await readSavedTrack()).playerTrackId === 'ddddddddddd', 'saved Next destination');
    }
    if (type === 'like' || type === 'dislike') assert.equal(await page.evaluate(() => playing), false);
    if (type === 'mute') {
      await until(() => worker.evaluate(() => playerSnapshots.some(state => state.muted)), 'MAIN mute state reflected in sync');
      // This document has only labels so far. It must not inherit the Next
      // destination from the preceding tab. Let Music identify it before close.
      await until(async () => {
        const saved = await readSavedTrack();
        return saved.muted && !saved.playerTrackId;
      }, 'a new tab cannot inherit an API ID from matching labels');
      await page.evaluate(() => { index = 3; initialized = true; });
    }
    assert.equal(browser.pages().filter(page => page.url().startsWith(musicURL)).length, 1);
  }
  const repeatPage = browser.pages().find(page => page.url().startsWith(musicURL));
  const repeatedBefore = await worker.evaluate(() => acknowledgments.length);
  await until(() => worker.evaluate(() => playerSnapshots.at(-1)?.repeatMode === 'NONE'), 'repeat mode sync');
  await postEvent('repeat');
  await postEvent('repeat');
  await until(() => worker.evaluate(before => acknowledgments.length >= before + 2, repeatedBefore), 'two Repeat ACKs');
  assert.equal(await repeatPage.evaluate(() => document.body.dataset.repeatModes), ' ALL ONE');
  assert.ok(await worker.evaluate(before => acknowledgments.slice(before, before + 2).every(result => result.ok), repeatedBefore));
  await until(() => worker.evaluate(() => playerSnapshots.at(-1)?.repeatMode === 'ONE'), 'observed repeat sync');
  await repeatPage.locator('.repeat').click();
  await until(() => worker.evaluate(() => playerSnapshots.at(-1)?.repeatMode === 'NONE'), 'web repeat state sync');
  await repeatPage.evaluate(() => { playerBar.isRepeatButtonDisabled = true; });
  await until(() => worker.evaluate(() => playerSnapshots.at(-1)?.repeatMode === null), 'disabled repeat state sync');
  await repeatPage.evaluate(() => { playerBar.isRepeatButtonDisabled = false; });
  await until(() => worker.evaluate(() => playerSnapshots.at(-1)?.shuffleEnabled === false), 'shuffle mode sync');
  let beforeShuffle = await worker.evaluate(() => acknowledgments.length);
  await postEvent('shuffle');
  assert.equal((await until(() => worker.evaluate(before => acknowledgments[before], beforeShuffle), 'Shuffle ACK')).ok, true);
  await until(() => worker.evaluate(() => playerSnapshots.at(-1)?.shuffleEnabled === true), 'observed shuffle sync');
  await repeatPage.evaluate(() => { playerBar.shuffleOn = false; legacyShuffle = true; });
  await until(() => worker.evaluate(() => playerSnapshots.at(-1)?.shuffleEnabled === false), 'legacy shuffle mode sync');
  beforeShuffle = await worker.evaluate(() => acknowledgments.length);
  await postEvent('shuffle');
  assert.equal((await until(() => worker.evaluate(before => acknowledgments[before], beforeShuffle), 'Legacy Shuffle ACK')).ok, true);
  assert.equal(await repeatPage.evaluate(() => shuffleOrder.join('')), 'cba');

  // A second launch reuses the existing music tab; a normal input keeps working.
  for (const type of ['open', 'next']) {
    const before = await worker.evaluate(() => acknowledgments.length);
    await postEvent(type);
    assert.equal((await until(async () => (await worker.evaluate(() => acknowledgments))[before], `${type} reuse ACK`)).ok, true);
    assert.equal(browser.pages().filter(page => page.url().startsWith(musicURL)).length, 1);
  }
  // Launch with each button, then operate both transport keys on that same tab.
  // The page model ignores navigation before first playback and cues (pauses)
  // each destination, exposing failures hidden by the old track-ID-only ACK.
  for (const launch of ['toggle', 'nowplaying', 'prev', 'next', 'mute', 'like', 'dislike', 'volume_delta', 'open']) {
    await closeForInput(launch, 'bbbbbbbbbbb');
    let before = await worker.evaluate(() => acknowledgments.length);
    await postEvent(launch);
    if (launch === 'like' || launch === 'dislike') await restoreRatingTarget(launch, before, 1);
    assert.equal((await until(async () => (await worker.evaluate(() => acknowledgments))[before], `${launch} launch ACK`)).ok, true);
    const page = await until(() => browser.pages().find(page => page.url().startsWith(musicURL)), 'music tab');
    await page.waitForLoadState();
    if (launch === 'like' || launch === 'dislike') {
      assert.equal(await page.evaluate(kind => document.body.dataset[kind], launch), '1');
      assert.equal(await page.evaluate(() => playing), false);
    }
    // First queue item at time zero: Previous restarts it without a new ID.
    await page.evaluate(() => { index=0;time=0; });
    for (const type of ['prev', 'next']) {
      const clicks = await page.evaluate(type => Number(document.body.dataset[type] || 0), type);
      before = await worker.evaluate(() => acknowledgments.length);
      await postEvent(type);
      const ack = await until(async () => (await worker.evaluate(() => acknowledgments))[before], `${launch} then ${type} ACK`);
      if (!ack.ok) {
        const timing = await page.evaluate(() => ({ ready, cued,
          elapsedMs: Math.round(performance.now()), wallMs: Math.round(Date.now() - performance.timeOrigin) }));
        t.diagnostic(JSON.stringify({ launch, type, timing, failure: await worker.evaluate(() => browserChannel.lastFailure) }));
      }
      assert.equal(ack.ok, true, JSON.stringify(ack));
      assert.equal(await page.evaluate(type => Number(document.body.dataset[type]), type), clicks+1, 'navigate once');
      assert.equal(await page.evaluate(() => document.querySelector('#movie_player').getPlayerState()), 1, 'destination is playing before ACK');
      assert.equal(await page.evaluate(() => document.body.dataset.ignoredNavigation), undefined);
    }
    assert.equal(browser.pages().filter(page => page.url().startsWith(musicURL)).length, 1);
  }
  // The reported startup shape: restored ID, UNSTARTED and no media. The
  // first API request and synthetic Play control have no effect. A later Play
  // request starts it without a second physical input or replayed navigation.
  settings.restored = true;
  settings.ignoredStartupRequests = 1;
  for (const type of ['toggle', 'nowplaying', 'prev', 'next']) {
    for (const page of browser.pages()) if (page.url().startsWith(musicURL)) await page.close();
    const before = await worker.evaluate(() => acknowledgments.length);
    await postEvent(type);
    const result = await until(async () => (await worker.evaluate(() => acknowledgments))[before], `${type} restored startup ACK`);
    assert.equal(result.ok, true, JSON.stringify(result));
    const page = browser.pages().find(page => page.url().startsWith(musicURL));
    assert.equal(await page.evaluate(() => playing), true);
    const plays = type === 'prev' || type === 'next' ? '3' : '2';
    assert.equal(await page.evaluate(() => document.body.dataset.playRequest), plays);
    assert.equal(await page.evaluate(() => document.body.dataset.ignoredStartupRequest), '1');
    assert.equal(await page.evaluate(() => document.body.dataset.apiUserActive), 'false');
    assert.equal(await page.evaluate(() => document.body.dataset.apiUserEverActive), 'false');
    assert.equal(await page.evaluate(() => document.body.dataset.ignoredRestoredClick), undefined);
    assert.equal(await page.evaluate(() => document.body.dataset.toggle), undefined);
    if (type === 'prev' || type === 'next') assert.equal(await page.evaluate(type => document.body.dataset[type], type), '1');
    const paused = await worker.evaluate(() => acknowledgments.length);
    await postEvent('toggle');
    assert.equal((await until(async () => (await worker.evaluate(() => acknowledgments))[paused], 'Pause after restored startup')).ok, true);
    assert.equal(await page.evaluate(() => playing), false);
    assert.equal(await page.evaluate(() => document.body.dataset.toggle), '1', 'Pause still uses the site control');
    assert.equal(await page.evaluate(() => document.body.dataset.playRequest), plays, 'Pause did not issue Play');
  }
  settings.restored = false;
  settings.ignoredStartupRequests = 0;
  const bufferingPage = browser.pages().find(page => page.url().startsWith(musicURL));
  await bufferingPage.evaluate(() => { playing=true;buffering=true; });
  const bufferingClicks = await bufferingPage.evaluate(() => document.body.dataset.toggle);
  const beforePause = await worker.evaluate(() => acknowledgments.length);
  await postEvent('toggle');
  await until(() => bufferingPage.evaluate(() => document.body.dataset.ignoredBufferingPause), 'buffering Pause request');
  await bufferingPage.evaluate(() => { buffering=false; });
  const pauseAck = await until(async () => (await worker.evaluate(() => acknowledgments))[beforePause], 'buffering Pause recovery ACK');
  assert.equal(pauseAck.ok, true, JSON.stringify(pauseAck));
  assert.deepEqual(await bufferingPage.evaluate(() => [playing, document.body.dataset.ignoredBufferingPause,
    document.body.dataset.pauseRequest, document.body.dataset.toggle]), [false, '1', '2', bufferingClicks]);
  // Navigation changes the ID but leaves the destination UNSTARTED. Its first
  // Play is ignored; recovery must not click Previous/Next a second time.
  const destinationPage = browser.pages().find(page => page.url().startsWith(musicURL));
  await destinationPage.evaluate(() => {
    index=2;playing=true;destinationUnstarted=true;ignoredDestinationPlays=1;
  });
  for (const type of ['prev', 'next']) {
    await destinationPage.evaluate(() => { playing=true; });
    const clicks = await destinationPage.evaluate(type => Number(document.body.dataset[type] || 0), type);
    const plays = await destinationPage.evaluate(() => Number(document.body.dataset.playRequest || 0));
    const ignored = await destinationPage.evaluate(() => Number(document.body.dataset.ignoredDestinationRequest || 0));
    const before = await worker.evaluate(() => acknowledgments.length);
    await postEvent(type);
    const result = await until(async () => (await worker.evaluate(() => acknowledgments))[before], `${type} destination recovery ACK`);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(await destinationPage.evaluate(() => playing), true);
    assert.equal(await destinationPage.evaluate(type => Number(document.body.dataset[type]), type), clicks+1);
    assert.equal(await destinationPage.evaluate(() => Number(document.body.dataset.playRequest)), plays+2);
    assert.equal(await destinationPage.evaluate(() => Number(document.body.dataset.ignoredDestinationRequest)), ignored+1);
    const paused = await worker.evaluate(() => acknowledgments.length);
    await postEvent('toggle');
    assert.equal((await until(async () => (await worker.evaluate(() => acknowledgments))[paused], 'Pause after destination recovery')).ok, true);
    await new Promise(resolve => setTimeout(resolve, 1100));
    assert.equal(await destinationPage.evaluate(() => playing), false);
    assert.equal(await destinationPage.evaluate(() => Number(document.body.dataset.playRequest)), plays+2);
  }
  await destinationPage.evaluate(() => { destinationUnstarted=false; });
  // Previous can leave the same item/position and omit seek events. Its result
  // must not hold subsequent controls or let an old monitor undo a later Pause.
  const controlled = browser.pages().find(page => page.url().startsWith(musicURL));
  // No Deck input supersedes this monitor. A site-only Pause must still win.
  await controlled.evaluate(() => {
    index=0;time=0;playing=false;initialized=true;stallPrevious=true;seekSignal=false;
  });
  const beforeSitePause = await worker.evaluate(() => acknowledgments.length);
  const previousClicks = await controlled.evaluate(() => Number(document.body.dataset.previousAttempt || 0));
  await postEvent('prev');
  await until(() => controlled.evaluate(n => playing && Number(document.body.dataset.previousAttempt) === n + 1,
    previousClicks), 'unconfirmed Previous playing at zero');
  await controlled.locator('.play-pause-button').click();
  const interrupted = await until(async () => (await worker.evaluate(() => acknowledgments))[beforeSitePause],
    'site Pause stops Previous recovery');
  assert.equal(interrupted.reason, 'command-superseded');
  assert.equal(await controlled.evaluate(() => playing), false);

  const pauseDelays = [];
  for (const stall of [true, false]) {
    await controlled.evaluate(stall => {
      index=0;time=0;playing=true;initialized=true;stallPrevious=stall;seekSignal=false;
    }, stall);
    const before = await worker.evaluate(() => acknowledgments.length);
    const attempts = await controlled.evaluate(() => Number(document.body.dataset.previousAttempt || 0));
    await postEvent('prev');
    await until(() => controlled.evaluate(attempts => Number(document.body.dataset.previousAttempt) === attempts+1, attempts), 'Previous dispatched');
    if (!stall) {
      await until(() => controlled.evaluate(() => playing), 'same-item playback recovered without seek event');
    }
    const start = performance.now();
    await postEvent('toggle');
    await until(() => controlled.evaluate(() => !playing), 'Pause overtakes old outcome verification');
    const delay = Math.round(performance.now() - start);
    pauseDelays.push(delay);
    assert.ok(delay < 1000, 'Pause must not wait for a ten-second result timeout');
    await until(async () => (await worker.evaluate(() => acknowledgments.length)) >= before+2, 'both final results');
    const replies = await worker.evaluate(before => acknowledgments.slice(before), before);
    assert.ok(replies.some(reply => reply.ok));
    assert.ok(replies.some(reply => !reply.ok && reply.reason === 'command-superseded'));
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.equal(await controlled.evaluate(() => playing), false, 'old verification did not resume after Pause');
    const next = await worker.evaluate(() => acknowledgments.length);
    await postEvent('next');
    assert.equal((await until(async () => (await worker.evaluate(() => acknowledgments))[next], 'Next after interrupted Previous')).ok, true);
  }
  t.diagnostic(`Modeled stalled/no-seek Previous: Pause observed after ${pauseDelays.join('/')} ms; older monitors did not resume playback.`);
  assert.equal(await worker.evaluate(() => legacyPollsStarted), 0, 'modern controls must not consume connections with per-tab long polls');
  // Contrast a received request with the pre-delivery race below. A disabled
  // Next must never start playback, even when reloading makes Next available.
  await controlled.evaluate(() => {
    playing=false;
    document.querySelector('.next-button').disabled=true;
  });
  const beforeReload = await worker.evaluate(() => acknowledgments.length);
  const sequence = await controlled.evaluate(() => globalThis[Symbol.for('music-deck-bridge.playback')].sequence);
  await postEvent('next');
  await until(() => controlled.evaluate(n => globalThis[Symbol.for('music-deck-bridge.playback')].sequence > n, sequence),
    'Next accepted by the old document');
  await controlled.waitForTimeout(300);
  assert.equal(await controlled.evaluate(() => playing), false);
  await controlled.reload();
  const lost = await until(async () => (await worker.evaluate(() => acknowledgments))[beforeReload], 'reload outcome');
  assert.equal(lost.ok, false);
  await until(() => controlled.evaluate(() => ready && cued), 'replacement document ready');
  assert.deepEqual(await controlled.evaluate(() => [playing, !!document.body.dataset.next, !!document.body.dataset.playRequest]),
    [false, false, false]);

  // Force a genuine missing receiver by removing it from the actual isolated
  // world once. This is a pre-delivery failure, unlike a lost execution reply.
  await controlled.evaluate(() => { window.beforeReceiverLoss = true; });
  const navigation = await worker.evaluate(async () => {
    const original = chrome.tabs.sendMessage.bind(chrome.tabs);
    let calls = 0;
    chrome.tabs.sendMessage = async (...args) => {
      if (++calls === 1) {
        await chrome.tabs.update(args[0], { url: 'about:blank' });
        await new Promise(resolve => setTimeout(resolve, 100));
        setTimeout(() => { void chrome.tabs.update(args[0], { url: 'https://music.youtube.com/' }); }, 100);
      }
      return original(...args);
    };
    try { return { ok: await performBrowserCommand({ id: 'replaced-document', type: 'next' }), calls }; }
    finally { chrome.tabs.sendMessage = original; }
  });
  assert.equal(navigation.ok, false, 'a command for the old page cannot cross a navigation');
  assert.equal(navigation.calls, 1);
  // Cancellation can finish while the tab is still on about:blank. A new
  // input at that point would legitimately open another Music tab.
  await controlled.waitForFunction(() => !window.beforeReceiverLoss && typeof ready !== 'undefined' && ready && cued);
  const music = controlled;
  assert.equal(await music.evaluate(() => document.body.dataset.next), undefined);
  assert.ok(await worker.evaluate(() => performBrowserCommand({ id: 'fresh-document', type: 'next' })));
  assert.equal(browser.pages().filter(page => page.url().startsWith(musicURL)).length, 1);
  assert.equal(await music.evaluate(() => document.body.dataset.next), '1', 'no duplicate effect after navigation');
  // Keep the real extension popup open while content metadata changes. No
  // manual status click or popup reopen should be needed to see the new track.
  const { popupEvaluate, lastStatus, close } = await toolbarPopup(browser, worker, origin);
  async function popupQueueControls(mode, repeat, shuffle) {
    await until(() => popupEvaluate(`playback.player?.mode === "${mode}" && !document.getElementById("repeat").disabled`), 'popup repeat ready');
    await popupEvaluate('document.getElementById("repeat").click()');
    await until(() => music.evaluate(desired => playerBar.repeatMode === desired, repeat), 'popup repeat executed');
    await until(() => popupEvaluate(`document.getElementById("repeat").dataset.mode === "${repeat}"`), 'popup repeat state');
    await until(() => popupEvaluate('!document.getElementById("shuffle").disabled'), 'popup shuffle ready');
    await popupEvaluate('document.getElementById("shuffle").click()');
    await until(() => music.evaluate(desired => playerBar.shuffleOn === desired, shuffle), 'popup shuffle executed');
    await until(() => popupEvaluate(`document.getElementById("shuffle").getAttribute("aria-pressed") === "${shuffle}"`), 'popup shuffle state');
  }
  try {
    await until(async () => (await popupEvaluate()).includes('Fixture song'), 'initial popup track');
    await music.evaluate(() => {
      playerTitle = 'Updated fixture song';
      document.querySelector('ytmusic-player-bar .title').textContent = playerTitle;
    });
    await until(async () => (await popupEvaluate()).includes('Updated fixture song'), 'live popup track');
    for (const desired of [false, true]) {
      await until(() => popupEvaluate('!document.getElementById("playPause").disabled'), 'popup playback ready');
      await popupEvaluate('document.getElementById("playPause").click()');
      await until(() => music.evaluate(desired => playing === desired, desired), 'popup playback state');
      await until(() => popupEvaluate(`!document.getElementById("playPause").disabled && document.getElementById("${desired ? 'pauseIcon' : 'playIcon'}").getClientRects().length > 0`), 'observed popup playback icon');
    }
    for (const [button, delta] of [['previous', -1], ['next', 1]]) {
      const before = await music.evaluate(() => index);
      await until(() => popupEvaluate(`!document.getElementById("${button}").disabled`), 'popup navigation ready');
      await popupEvaluate(`document.getElementById("${button}").click()`);
      await until(() => music.evaluate(expected => index === expected && playing, before + delta), 'popup navigation and playback');
      // This fixture keeps the title unchanged on navigation. A rating
      // against the previous popup snapshot must be rejected.
      const destination = await music.evaluate(() => api.getVideoData().video_id);
      assert.ok(destination);
      await until(() => popupEvaluate(`playback.player?.playerTrackId === ${JSON.stringify(destination)}`), 'popup navigation track ID');
    }
    for (const [button, rating] of [['like', 'LIKE'], ['dislike', 'DISLIKE']]) {
      await until(() => popupEvaluate(`!document.getElementById("${button}").disabled`), 'popup rating ready');
      await popupEvaluate(`document.getElementById("${button}").click()`);
      await until(() => music.evaluate(rating => document.querySelector('ytmusic-like-button-renderer').getAttribute('like-status') === rating, rating), 'popup site rating');
      await until(() => popupEvaluate(`document.getElementById("${button}").getAttribute("aria-pressed") === "true"`), 'observed popup rating');
    }
    for (const amount of [0, 83]) {
      await until(() => popupEvaluate('!document.getElementById("volumeSlider").disabled'), 'popup volume ready');
      await popupEvaluate(`(() => { const slider=document.getElementById("volumeSlider"); slider.value=${amount}; slider.dispatchEvent(new Event("input",{bubbles:true})); slider.dispatchEvent(new Event("change",{bubbles:true})); })()`);
      await until(() => music.evaluate(expected => Number(document.querySelector('#volume-slider').value) === expected, amount), 'popup site volume');
      await until(() => popupEvaluate(`!volume.sending && !volume.editing && document.getElementById("volumeValue").textContent === "${amount}%"`), 'observed popup volume');
    }
    for (const desired of [true, false]) {
      await until(() => popupEvaluate('!document.getElementById("mute").disabled'), 'popup mute ready');
      await popupEvaluate('document.getElementById("mute").click()');
      await until(() => music.evaluate(desired => muted === desired, desired), 'popup site mute');
      await until(() => popupEvaluate(`document.getElementById("mute").getAttribute("aria-pressed") === "${desired}"`), 'observed popup mute');
    }
    await popupQueueControls('bridge', 'ALL', true);
    assert.equal(await popupEvaluate(`[...document.querySelectorAll(".media-button")].filter(button => {
      const icons = [...button.querySelectorAll('svg[aria-hidden="true"]')].filter(icon => icon.getClientRects().length);
      return icons.length === 1 && icons[0].getBBox().width > 0;
    }).length`), 9, 'each media control has one visible inline glyph');
    const beforeLocal = await worker.evaluate(() => acknowledgments.length);
    await bridge.stop();
    await worker.evaluate(() => chrome.storage.local.remove('bridgeToken'));
    await until(() => popupEvaluate('playback.player?.mode === "local" && !document.getElementById("playPause").disabled'), 'standalone fallback after stopping plugin');
    for (const desired of [false, true]) {
      await popupEvaluate('document.getElementById("playPause").click()');
      await until(() => music.evaluate(desired => playing === desired, desired), 'standalone playback');
      await until(() => popupEvaluate('!document.getElementById("playPause").disabled'), 'standalone playback completion');
    }
    await until(() => popupEvaluate('playback.player?.mode === "local" && !document.getElementById("volumeSlider").disabled'), 'standalone volume ready');
    await popupEvaluate('(() => { const slider=document.getElementById("volumeSlider"); slider.value=37; slider.dispatchEvent(new Event("input",{bubbles:true})); slider.dispatchEvent(new Event("change",{bubbles:true})); })()');
    await until(() => music.evaluate(() => Number(document.querySelector('#volume-slider').value) === 37), 'standalone volume');
    await until(() => popupEvaluate('!volume.sending'), 'standalone volume completion');
    await popupEvaluate('document.getElementById("mute").click()');
    await until(() => music.evaluate(() => muted), 'standalone mute');
    await popupEvaluate('document.getElementById("like").click()');
    await until(() => music.evaluate(() => document.querySelector('ytmusic-like-button-renderer').getAttribute('like-status') === 'LIKE'), 'standalone rating');
    await popupQueueControls('local', 'ONE', false);
    assert.equal(await worker.evaluate(() => acknowledgments.length), beforeLocal, 'standalone inputs do not enter the stopped bridge channel');
    assert.equal(await worker.evaluate(() => pairedToken()), '', 'standalone controls need no pairing token');
    await worker.evaluate(token => chrome.storage.local.set({ bridgeToken: token }), token);
    await bridge.start();
    await until(() => popupEvaluate('playback.player?.mode === "bridge"'), 'bridge route recovery');
    const recoveredPlayer = await worker.evaluate(async token => (await post('/status', { token })).player, token);
    assert.equal(recoveredPlayer.volume, 37);
    assert.equal(recoveredPlayer.muted, true);
    assert.equal(recoveredPlayer.playing, true);
    assert.equal(recoveredPlayer.rating, 'LIKE');
  } catch (error) {
    t.diagnostic(`Last toolbar popup status: ${lastStatus()}`);
    const controls = await popupEvaluate(`[playback.player?.mode, playback.player?.controlIssues,
      document.getElementById("volumeSlider").disabled, volume.sending, volume.editing,
      document.getElementById("controlFeedback").textContent]`).catch(() => null);
    const clockDeltaMs = await music.evaluate(() => Math.round(Date.now() - performance.timeOrigin - performance.now()));
    t.diagnostic(`Toolbar controls: ${JSON.stringify(controls)}, wall clock delta ${clockDeltaMs} ms`);
    throw error;
  }
  finally {
    await close();
  }
  const nextBeforeMismatch = await music.evaluate(() => document.body.dataset.next);
  const compatibility = await worker.evaluate(async token => {
    const current = await post('/status', { token });
    const original = fetch;
    try {
      globalThis.fetch = async (...args) => {
        const response = await original(...args);
        if (!args[0].endsWith('/status')) return response;
        return new Response(JSON.stringify({ ...await response.json(), pluginVersion: '2.0.0',
          protocolVersion: 2, minProtocolVersion: 2 }), { status: 200 });
      };
      let blocked;
      try { await post('/status', { token }); } catch (error) { blocked = error.compatibility; }
      const executed = await performBrowserCommand({ id: 'incompatible', type: 'next' });
      const selected = await localPlayer.check();
      const localDuringMismatch = await localPlayer.control({ command: 'mute', playerId: selected.player.id, trackKey: selected.player.key });
      globalThis.fetch = original;
      await post('/status', { token });
      return { current: current.compatibility, blocked, executed, localDuringMismatch: localDuringMismatch.ok, token: await pairedToken(), recovered: bridgeClient.compatibility };
    } finally { globalThis.fetch = original; }
  }, token);
  assert.equal(compatibility.current.compatible, true);
  assert.equal(compatibility.blocked.updateRequired, 'extension');
  assert.equal(compatibility.executed, false);
  assert.equal(compatibility.localDuringMismatch, true, 'bridge protocol blocking does not disable independently authorized local controls');
  assert.equal(compatibility.token, token);
  assert.equal(compatibility.recovered.compatible, true);
  assert.equal(await music.evaluate(() => document.body.dataset.next), nextBeforeMismatch, 'incompatible input had no page effect');
  // Inject a script failure in the local page model to verify diagnostics travel
  // through the actual MAIN/content/worker result path without raw error text.
  await music.evaluate(() => {
    const button = document.querySelector('ytmusic-player-bar .play-pause-button');
    globalThis.originalPlayClick = button.click;
    button.click = () => { throw new TypeError('DO_NOT_RETAIN_PAGE_ERROR_TEXT'); };
  });
  const prior = await worker.evaluate(() => acknowledgments.length);
  try {
    assert.equal(await music.evaluate(() => playing), true, 'the failed toggle requests Pause');
    await postEvent('toggle');
    const result = await until(async () => (await worker.evaluate(() => acknowledgments))[prior], 'diagnostic failure ACK');
    assert.equal(result.reason, 'player-error');
    const diagnostic = await worker.evaluate(() => browserChannel.lastFailure);
    assert.equal(diagnostic.source, 'exception');
    assert.equal(diagnostic.exception, 'TypeError');
    assert.equal(diagnostic.errorPhase, 'pause-button');
    assert.equal(diagnostic.inputState, 1);
    assert.equal(diagnostic.inputHasTrack, true);
    assert.equal(diagnostic.inputMediaReady, 4);
    assert.equal(diagnostic.inputAction, 'pause-button');
    assert.equal(diagnostic.inputApi, 'movie-player');
    assert.equal(typeof diagnostic.inputUserActive, 'boolean');
    assert.equal(typeof diagnostic.inputUserEverActive, 'boolean');
    assert.equal(JSON.stringify(diagnostic).includes('DO_NOT_RETAIN'), false);
  } finally {
    await music.evaluate(() => { document.querySelector('ytmusic-player-bar .play-pause-button').click = globalThis.originalPlayClick; delete globalThis.originalPlayClick; });
  }
  const beforeSeek = await worker.evaluate(() => playerSnapshots.length);
  await music.evaluate(() => { time = 62; document.querySelector('audio').dispatchEvent(new Event('seeked')); });
  await until(() => worker.evaluate(start => playerSnapshots.slice(start).some(state => state.positionSeconds === 62), beforeSeek),
    'playback position sync');
  const version = browser.browser().version();
  await browser.close();
  browser = null;
  const savedTrack = await until(async () => {
    const track = await readSavedTrack();
    return track.positionSeconds === 62 && track;
  }, 'latest track snapshot after Chromium exits');
  assert.equal(savedTrack.durationSeconds, 180);
  assert.equal(savedTrack.repeatMode, 'ONE');
  assert.equal(savedTrack.shuffleEnabled, false);
  assert.equal(savedTrack.rating, 'LIKE');

  // Key presses happen before Chromium starts. The bridge's test launcher is
  // a no-op, so restart the paired profile after its native launch delay.
  settings.delayedQueue = true;
  await postEvent('repeat');
  await postEvent('shuffle');
  await new Promise(resolve => setTimeout(resolve, 2200));
  browser = await launchBrowser();
  const queuePage = await until(() => browser.pages().find(page => page.url().startsWith(musicURL)), 'queue input opens a music tab');
  await until(async () => {
    const track = await readSavedTrack();
    return track.repeatMode === 'ALL' && track.shuffleEnabled === true;
  }, 'both deferred queue controls are observed');
  assert.deepEqual(await queuePage.evaluate(() => ({ repeat: document.body.dataset.repeatModes,
    shuffle: document.body.dataset.shuffle, playing, playRequests: document.body.dataset.playRequest })),
  { repeat: ' ALL', shuffle: '1', playing: false, playRequests: undefined });
  t.diagnostic(`Chromium ${version}; Repeat and Shuffle pressed before browser startup each changed the restored player once. Fixture DOM; actual YouTube Music and Windows launch remain manual checks.`);

  for (const [pressBeforeConnect, count] of [[true, 3], [false, 4]]) {
    await browser.close();
    browser = null;
    settings.restored = true;
    settings.delayedQueue = false;
    settings.holdStartup = true;
    await postEvent('toggle');
    await new Promise(resolve => setTimeout(resolve, 2200));
    if (pressBeforeConnect) for (let index = 1; index < count; index++) await postEvent('toggle');
    browser = await launchBrowser();
    const startupWorker = browser.serviceWorkers()[0] || await browser.waitForEvent('serviceworker');
    const page = await until(() => browser.pages().find(page => page.url().startsWith(musicURL)), 'playback opens Music')
      .catch(async error => {
        const failure = await startupWorker.evaluate(() => browserChannel.lastFailure?.reason).catch(() => 'worker closed');
        t.diagnostic(`Startup with ${count} toggles, last worker failure: ${failure ?? 'none'}`);
        t.diagnostic(bridge.output.split('\n').filter(line => line.includes('Playback trace') ||
          line.includes('Browser command')).slice(-12).join('\n'));
        throw error;
      });
    await until(() => page.evaluate(() => document.body.dataset.playRequest === '1' && !playing), 'first Play is sent but has not started');
    if (!pressBeforeConnect) for (let index = 1; index < count; index++) await postEvent('toggle');
    await postEvent('volume_delta');
    await postEvent('repeat');
    await until(() => page.evaluate(() => document.body.dataset.volume_delta === '1' && playerBar.repeatMode === 'ALL'),
      'volume and repeat still execute while playback toggles are waiting');
    if (playbackTracing) {
      await until(() => startupWorker.evaluate(count =>
        browserChannel.playbackTrace.filter(event => event.stage === 'player-received').length === count, count),
      'every toggle reaches the player before playback starts');
    }
    assert.deepEqual(await page.evaluate(() => playbackInputs.slice()), ['play']);
    await page.evaluate(() => { playing = true; initialized = true; });
    const expectedInputs = Array.from({ length: count }, (_, index) => index % 2 === 0 ? 'play' : 'pause');
    await until(() => page.evaluate(count => playbackInputs.length >= count, count), 'all playback inputs reach the player');
    if (playbackTracing) {
      const results = await until(() => startupWorker.evaluate(count => {
        const rows = browserChannel.playbackTrace.filter(event => event.stage === 'player-result');
        return rows.length === count || rows.some(row => row.result !== 'ok') ? rows : null;
      }, count), 'every playback result is traced');
      const states = [-1, ...expectedInputs.map(input => input === 'play' ? 1 : 2)];
      assert.deepEqual(results.map(({ type, held, result, inputState, state }) => [type, held, result, inputState, state]),
        states.slice(1).map((state, index) => [index === 0 ? 'play' : 'toggle', index > 0, 'ok', states[index], state]));
      assert.deepEqual(results.map(({ inputAction }) => inputAction), expectedInputs.map(input => `${input}-api`));
      for (const { id } of results) {
        assert.match(bridge.output, new RegExp(`Playback trace {"id":"${id}","stage":"bridge-queued"`));
        assert.match(bridge.output, new RegExp(`Playback trace {"id":"${id}","stage":"bridge-delivered"`));
      }
    }
    assert.deepEqual(await page.evaluate(() => playbackInputs.slice()), expectedInputs);
    assert.equal(await page.evaluate(() => playing), count % 2 === 1);
    assert.equal(await page.evaluate(() => document.body.dataset.toggle), undefined);
    assert.equal(await page.evaluate(() => document.body.dataset.ignoredResumeClick), undefined);
  }
  t.diagnostic('Three presses before Chrome connected and four during modeled startup each alternated playback after confirmation. Volume and Repeat applied during both waits.');

  // Restoring a watch URL distinguishes session restoration from opening a
  // new Music home tab. The launcher is still the bridge's test substitute.
  settings.holdStartup = false;
  for (const delay of [50, 2200]) {
    const beforeRestore = browser.pages().find(page => page.url().startsWith(musicURL));
    await beforeRestore.goto(watch);
    const lastWorker = browser.serviceWorkers()[0];
    await until(() => lastWorker.evaluate(async token =>
      (await post('/status', { token })).player?.key === 'aaaaaaaaaaa', token), 'watch tab published before restart');
    await browser.close();
    browser = null;
    await postEvent('toggle');
    await new Promise(resolve => setTimeout(resolve, delay));
    browser = await launchBrowser(true);
    const resumed = await until(() => browser.pages().find(page => page.url() === watch), 'session restored the watch tab');
    await resumed.waitForLoadState();
    await until(() => resumed.evaluate(() => playing), 'startup input reached the restored tab');
    assert.deepEqual(await resumed.evaluate(() => playbackInputs.slice()), ['play']);
    assert.equal(browser.pages().filter(page => page.url().startsWith(musicURL)).length, 1);
  }

  // Chromium can replace a discarded tab while the existing poll is open.
  const activeWorker = browser.serviceWorkers()[0];
  const background = browser.pages().find(page => page.url() === watch);
  await background.goto(watch);
  await background.waitForFunction(() => ready && cued && !playing);
  await until(() => activeWorker.evaluate(async token =>
    (await post('/status', { token })).player?.key === 'aaaaaaaaaaa', token), 'tab published before discard');
  const blank = await browser.newPage();
  await blank.bringToFront();
  const discarded = await activeWorker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
    return (await chrome.tabs.discard(tab.id)).discarded;
  });
  assert.equal(discarded, true);
  await postEvent('mute');
  await until(() => activeWorker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
    return tab.active && !tab.discarded;
  }), 'first Deck input woke the discarded tab');
  const awake = await until(() => browser.pages().find(page => page.url() === watch), 'woken tab');
  await awake.waitForFunction(() => typeof muted !== 'undefined' && muted, null, { timeout: 5000 });
  assert.equal(await awake.evaluate(() => playing), false);
});

test('the worker injects the playlist probe only in development diagnostics', async t => {
  const { browser, worker, watch, selectedTrack } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await until(selectedTrack, 'live player');
  const inspect = () => worker.evaluate(async () => {
    const { player } = await management.check();
    return MusicDeckCommandDiagnostics.inspect(chrome, player.id);
  });
  const dev = await worker.evaluate(() => chrome.runtime.getManifest().version_name?.endsWith('-dev'));
  if (dev) {
    await page.evaluate(() => {
      const dialog = document.createElement('ytmusic-add-to-playlist-renderer');
      const row = document.createElement('ytmusic-playlist-add-to-option-renderer');
      row.innerHTML = '<button>private name</button>';
      row.data = { playlistId: 'private_list' };
      dialog.data = { playlists: [{ playlistAddToOptionRenderer: row.data }] };
      dialog.append(row);
      document.body.append(dialog);
      history.replaceState(null, '', '/playlist?list=private_list');
      document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span class="second-subtitle">1,001 songs</span></ytmusic-responsive-header-renderer>
      <ytmusic-playlist-shelf-renderer>
        <ytmusic-responsive-list-item-renderer><a href="/watch?v=aaaaaaaaaaa">private title</a></ytmusic-responsive-list-item-renderer>
      </ytmusic-playlist-shelf-renderer>`);
      document.querySelector('ytmusic-playlist-shelf-renderer').data = { playlistId: 'private_list', contents: [
        { musicResponsiveListItemRenderer: { playlistItemData: { videoId: 'aaaaaaaaaaa' } } },
        { continuationItemRenderer: { token: 'private_token' } },
      ] };
    });
    const report = await inspect();
    assert.equal(report.playlist.options, 1);
    assert.equal(report.playlist.distinctIds, 1);
    assert.equal(report.playlist.linkedOptions, 1);
    assert.equal(report.playlist.membershipSignals, 0);
    assert.equal(report.playlist.pageLinked, true);
    assert.equal(report.playlist.trackRows, 1);
    assert.equal(report.playlist.identifiedTracks, 1);
    assert.equal(report.playlist.repeatedTrackIds, 0);
    assert.equal(report.playlist.declaredTracks, 1001);
    assert.equal(report.playlist.modelTracks, 1);
    assert.equal(report.playlist.hasContinuation, true);
    assert.equal(report.playlist.coverage, 'partial');
    assert.equal(report.playlist.pageHidden, await page.evaluate(() => document.hidden));
    assert.ok(Number.isInteger(report.playlist.scanMs));
    assert.equal(report.playlist.scanStopped, null);
    assert.doesNotMatch(JSON.stringify(report), /private|aaaaaaaaaaa/);
  } else assert.equal('playlist' in await inspect(), false);
});

test('paired Deck and standalone popup follow the active miniplayer through a responsive redraw', async t => {
  const { browser, settings, watch, worker, selectedTrack, postEvent } = await createRuntime(t);
  settings.followPlayback = true;
  const page = await browser.newPage();
  await page.goto(watch);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(installMiniPlayer);
  await until(selectedTrack, 'selected mini');
  const status = () => worker.evaluate(async () => (await management.check()).player);
  await until(async () => (await status())?.volume === 26, 'mini slider');
  const initial = await status();
  const inspect = () => worker.evaluate(id => MusicDeckCommandDiagnostics.inspect(chrome, id), initial.id);
  const wideInfo = await inspect();
  assert.equal(wideInfo.bar.layout, 'wide');
  assert.equal(wideInfo.controls.toggle, 'enabled');
  assert.equal(wideInfo.api.source, 'movie-player');
  assert.equal(initial.title, 'Fixture song');
  assert.equal(initial.artist, 'Fixture artist');
  assert.equal(initial.repeatMode, 'NONE');
  assert.equal(initial.shuffleEnabled, false);
  assert.equal(initial.rating, 'INDIFFERENT');
  let index = 0;
  async function key(type) {
    await postEvent(type);
    const ack = await until(() => worker.evaluate(i => acknowledgments[i], index), type);
    index++;
    assert.equal(ack.ok, true, JSON.stringify({ type, ack }));
  }
  for (const type of ['toggle', 'toggle', 'mute', 'mute', 'volume_delta', 'shuffle', 'shuffle',
    'repeat', 'repeat', 'repeat', 'like', 'like', 'dislike', 'dislike']) await key(type);
  const actions = await page.evaluate(() => ({ ...document.body.dataset }));
  for (const [name, count] of Object.entries({ toggle: 1, pauseRequest: 1, mute: 2, volume_delta: 1,
    shuffle: 2, repeat: 3, like: 2, dislike: 2 })) assert.equal(actions[name], String(count), name);
  assert.equal((await status()).volume, 30);
  await page.evaluate(() => renderMini(true));
  await until(async () => (await status())?.controlIssues?.prev === 'missing', 'compact layout');
  const compact = await status();
  assert.equal((await inspect()).bar.layout, 'compact');
  assert.equal(compact.volume, null);
  assert.equal(compact.controlIssues.toggle, undefined);
  assert.equal(compact.controlIssues.next, undefined);
  // The isolated reader still sees no range. Both worker paths must
  // publish the validated MAIN percentage and allow a fresh input.
  await page.evaluate(() => {
    const host = document.createElement('ytmusic-player');
    api.before(host);
    host.append(api);
    const media = api.firstChild;
    const player = { volume: 19, muted: false };
    const store = host.store = { getState: () => ({ player }) };
    media.volume = 0.04;
    host.playerApi = api;
    host.playerController = { playerApi: api, store, updateVolume(level, silent = false) {
      player.muted = media.muted = muted = silent;
      player.volume = level;
      media.volume = level === 19 ? 0.04 : 0.06;
      record('site');
    } };
  });
  await until(async () => (await status())?.volume === 19, 'compact site percentage');
  await key('volume_delta');
  await until(async () => (await status())?.volume === 23, 'compact dial');
  await key('mute');
  await key('mute');
  assert.equal(await page.evaluate(() => document.body.dataset.site), '3');
  await worker.evaluate(async () => {
    const current = (await localPlayer.check()).player;
    if (current.volume !== 23 || current.muted) throw Error('stale local percentage');
    const result = await localPlayer.control({ command: 'volume_set', amount: 19, playerId: current.id, trackKey: current.key });
    if (!result.ok) throw Error(result.reason);
  });
  await until(async () => (await status())?.volume === 19, 'local volume confirmation');
  await page.evaluate(() => {
    const host = api.parentElement;
    host.replaceWith(api);
  });
  await worker.evaluate(async () => {
    const current = (await localPlayer.check()).player;
    const result = await localPlayer.control({ command: 'toggle', playerId: current.id, trackKey: current.key });
    if (!result.ok) throw Error(result.reason);
  });
  assert.equal(await page.evaluate(() => playing), true);
  await key('toggle');
  assert.equal(await page.evaluate(() => playing), false);
  await page.evaluate(() => {
    history.replaceState({}, '', '/');
    renderMini(false);
  });
  await until(async () => (await status())?.volume === 26, 'wide again');
  await key('next');
  assert.equal(await page.evaluate(() => index), 1);
  await key('prev');
  assert.equal(await page.evaluate(() => index), 0);
});

for (const mini of [false, true]) {
  test('pending Deck inputs respect site changes on the ' + (mini ? 'mini' : 'classic') + ' player', async t => {
    const { browser, settings, watch, postEvent, worker } = await createRuntime(t);
    settings.followPlayback = true;
    const page = await browser.newPage();
    await page.goto(watch);
    await page.waitForFunction(() => ready && cued);
    if (mini) await page.evaluate(installMiniPlayer);
    await page.evaluate(() => { initialized = playing = true; });
    const status = () => worker.evaluate(async () => (await management.check()).player);
    await until(async () => {
      const p = await status();
      return p?.playing && p.rating === 'INDIFFERENT' && p.volume === (mini ? 26 : 50);
    }, 'published player');
    // Suspend only responses that prove the first attempt made no input.
    await worker.evaluate(() => {
      const send = chrome.tabs.sendMessage.bind(chrome.tabs);
      chrome.tabs.sendMessage = async (...args) => {
        const response = await send(...args);
        if (args[1].type === 'bridge-command' && response?.retry) {
          await new Promise(resolve => { globalThis.releaseRetry = resolve; });
        }
        return response;
      };
    });
    for (const changed of [true, false]) for (const type of ['toggle', 'mute', 'like', 'dislike']) {
      await t.test(type + (changed ? ' superseded' : ' unchanged'), async () => {
        const sequence = await page.evaluate(({ mini, type, changed }) => {
          const selectors = mini ? { toggle: '.ytmusicPlayerControlsPlayPauseButton button', mute: '.ytMusicMiniPlayerMuteButton button',
            like: 'like-button-view-model button', dislike: 'dislike-button-view-model button' } :
            { toggle: '.play-pause-button', mute: '.volume', like: '#button-shape-like button', dislike: '#button-shape-dislike button' };
          const button = document.querySelector(selectors[type]);
          const parent = button.parentElement;
          button.remove();
          if (type === 'mute' && !changed) document.querySelector('audio').muted = muted = false;
          window.restoreButton = () => {
            if (!changed) return parent.append(button);
            if (type === 'toggle') playing = false;
            else if (type === 'mute') document.querySelector('audio').muted = muted = true;
            else if (mini) {
              document.querySelector('.ytMusicMiniPlayerActionBar button').ariaPressed = 'false';
              button.ariaPressed = 'true';
            } else document.querySelector('ytmusic-like-button-renderer').setAttribute('like-status', type.toUpperCase());
            parent.append(button);
          };
          return window[Symbol.for('music-deck-bridge.playback')]?.sequence ?? 0;
        }, { mini, type, changed });
        await postEvent(type);
        if (type === 'toggle') {
          await page.waitForFunction(prev => window[Symbol.for('music-deck-bridge.playback')]?.sequence > prev, sequence);
        } else await until(() => worker.evaluate(() => !!globalThis.releaseRetry), 'pre-input retry');
        await page.evaluate(() => restoreButton());
        await worker.evaluate(() => { globalThis.releaseRetry?.(); delete globalThis.releaseRetry; });
        const ack = await until(() => worker.evaluate(() => acknowledgments.shift()), type);
        const actions = await page.evaluate(() => ({ ...document.body.dataset }));
        if (changed) {
          assert.equal(ack.reason, 'command-superseded');
          assert.deepEqual(actions, {});
        } else {
          assert.equal(ack.ok, true, JSON.stringify(ack));
          assert.equal(actions[type], '1');
        }
        if (type === 'like' || type === 'dislike') {
          await until(async () => (await status()).rating === type.toUpperCase(), 'published ' + type);
        }
      });
    }
  });
}

test('paired playlist key sends one request for a live song through the bundled bridge', async t => {
  const { browser, bridge, worker, token, watch, origin, postEvent, selectedTrack } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.evaluate(installPlaylist);
  await until(selectedTrack, 'live player');
  await until(() => worker.evaluate(async token => (await post('/status', { token })).player?.trackEpoch, token), 'song confirmed');
  const event = (event, payload) => bridge.post('/__test/event', { token, event: {
    event, context: 'playlist', action: 'io.github.minjungw00.musicdeckbridge.playlist', payload,
  } }, { origin });
  await page.waitForFunction(() => ready && cued);
  await event('willAppear', { settings: { playlistDestination: { browser: 'chrome', id: 'PL_second', name: 'Same title' } } });
  await event('sendToPlugin', { type: 'playlist-options' });
  const list = await until(() => worker.evaluate(() => acknowledgments[0]), 'playlist options');
  assert.deepEqual(list.playlist, { status: 'list', truncated: false, options: [
    { id: 'PL_first', name: 'Same title' }, { id: 'PL_second', name: 'Same title' },
  ] });
  assert.deepEqual(await page.evaluate(() => presses), []);
  // Delay the observation independently of delivery. Even a suspended
  // notification must leave a receipt for the one already dispatched edit.
  await worker.evaluate(() => {
    const execute = chrome.scripting.executeScript.bind(chrome.scripting);
    globalThis.readResults = 0;
    chrome.scripting.executeScript = async input => {
      if (input.args?.[0]?.phase === 'result') {
        readResults++;
        chrome.scripting.executeScript = execute;
        return new Promise(() => {});
      }
      return execute(input);
    };
  });
  await postEvent('playlist');
  const ack = await until(() => worker.evaluate(() => acknowledgments[1]), 'playlist ACK');
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(ack.playlist.status, 'requested');
  assert.equal(await worker.evaluate(() => readResults), 1);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_second']);
  await page.evaluate(() => {
    rows[1].querySelector('button').addEventListener('click', () => {
      document.body.insertAdjacentHTML('beforeend', `
        <yt-notification-action-renderer><tp-yt-paper-toast class="paper-toast-open">
          <span id="text">Saved to Same title</span><button>Change</button>
        </tp-yt-paper-toast></yt-notification-action-renderer>`);
    }, { once: true });
  });
  await postEvent('playlist');
  const repeat = await until(() => worker.evaluate(() => acknowledgments[2]), 'pending edit');
  assert.deepEqual(repeat.playlist, { status: 'requested' });
  assert.deepEqual(await page.evaluate(() => presses), ['PL_second']);
  // A later manual attempt is allowed after the unconfirmed edit guard expires.
  await page.waitForTimeout(10100);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_second']);
  await postEvent('playlist');
  const saved = await until(() => worker.evaluate(() => acknowledgments[3]), 'save result');
  assert.deepEqual(saved.playlist, { status: 'saved' });
  // A library item without a title must not inherit a stale chooser label.
  await page.evaluate(() => {
    delete document.querySelector('ytmusic-guide-section-renderer').data.items[1].guideEntryRenderer.formattedTitle;
  });
  await event('sendToPlugin', { type: 'playlist-options' });
  const partial = await until(() => worker.evaluate(() => acknowledgments[4]), 'partial options');
  assert.deepEqual(partial.playlist, { status: 'list', truncated: true,
    options: [{ id: 'PL_first', name: 'Same title' }] });
  await event('didReceiveSettings', { settings: {} });
  await postEvent('playlist');
  await until(() => page.evaluate(() => !picker.hidden), 'manual chooser');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_second', 'PL_second']);
});

async function ordinaryPlaylistKeys(t, playlistIds, { confirmSave = true } = {}) {
  const { browser, bridge, worker, token, watch, origin, settings } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(installPlaylist, playlistIds);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(confirmSave => {
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle">1 song</span></ytmusic-responsive-header-renderer>`);
    if (confirmSave) rows[0].querySelector('button').addEventListener('click', () => {
      document.body.insertAdjacentHTML('beforeend', `<yt-notification-action-renderer>
        <tp-yt-paper-toast class="paper-toast-open"><span id="text">Saved to Same title</span></tp-yt-paper-toast>
        </yt-notification-action-renderer>`);
    });
    api.playVideo();
    document.dispatchEvent(new Event('yt-navigate-finish'));
  }, confirmSave);
  await until(() => worker.evaluate(async token => (await post('/status', { token })).player?.trackEpoch, token), 'song');
  settings.homeTrack = { index: 1, watch: false };
  const list = await browser.newPage();
  await list.goto(musicURL + 'playlist?list=PL_first');
  await list.waitForFunction(() => ready && cued);
  await list.evaluate(installPlaylistControls);
  await list.evaluate(() => {
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle" id="total">0 songs</span></ytmusic-responsive-header-renderer>`);
    const row = trackRow;
    const contents = shelf.data.contents;
    window.showSong = present => {
      total.textContent = present ? '1 song' : '0 songs';
      shelf.replaceChildren(...(present ? [row] : []));
      shelf.data.contents = present ? contents : [];
    };
    showSong(false);
  });
  const playlistDestination = { browser: 'chrome', id: 'PL_first', name: 'Same title' };
  const send = (context, event, payload = {}) => bridge.post('/__test/event', { token, event: {
    event, context, action: 'io.github.minjungw00.musicdeckbridge.' + (context === 'remove' ? 'playlistremove' : 'playlist'), payload,
  } }, { origin });
  let index = 0;
  const receipt = async status => {
    const result = await until(() => worker.evaluate(i => acknowledgments[i], index), 'receipt ' + index);
    index++;
    assert.equal(result.playlist?.status, status, JSON.stringify(result));
    await new Promise(resolve => setTimeout(resolve, 220));
  };
  const show = key => send(key, 'willAppear', { settings: { playlistDestination, playlistToggle: key === 'toggle' } });
  await show('add');
  await show('remove');
  const returnToPlayer = async () => {
    const before = await worker.evaluate(() => completedSync.revision);
    await page.evaluate(url => {
      history.replaceState(null, '', url);
      document.dispatchEvent(new Event('yt-navigate-finish'));
    }, watch);
    await until(() => worker.evaluate(n => completedSync.revision > n && completedSync.id === 'aaaaaaaaaaa', before),
      'player sync after leaving the playlist');
  };
  return { browser, origin, page, list, worker, token, send, receipt, show, returnToPlayer };
}

test('toolbar ratings and playlists work when Music displays a featured artist omitted by the player', async t => {
  const { browser, origin, page, worker } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  const title = 'Fixture song (feat. Guest Artist)';
  await page.evaluate(title => {
    playerTitle = 'Fixture song';
    playerBar.querySelector('.title').textContent = title;
    playerBar.queue.getItems = () => [{ videoId: tracks[index], title }];
    document.dispatchEvent(new Event('yt-navigate-finish'));
  }, title);
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(async () => await ui() === title, 'full Music title');
    await until(() => ui('["like","dislike","lists"].every(id => !document.getElementById(id).disabled)'), 'song controls');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "absent"'), 'playlist check');
    await ui('document.querySelector(".membership").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "present"'), 'playlist save');
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  } finally { await close(); }
});

async function toolbarPopup(browser, worker, origin) {
  // Chromium exposes the toolbar popup as a CDP target without a Playwright
  // page event. A regular extension tab has a different runtime message sender.
  const popupSession = await browser.browser().newBrowserCDPSession();
  await worker.evaluate(() => chrome.action.openPopup());
  const popup = await until(async () => (await popupSession.send('Target.getTargets')).targetInfos
    .find(target => target.url === `${origin}/popup.html`), 'toolbar popup target');
  const { sessionId } = await popupSession.send('Target.attachToTarget', { targetId: popup.targetId, flatten: false });
  let popupCommand = 0, popupStatus = '';
  async function send(method, params) {
    const id = ++popupCommand;
    let listener;
    const response = new Promise(resolve => {
      listener = event => {
        const message = JSON.parse(event.message);
        if (event.sessionId === sessionId && message.id === id) resolve(message);
      };
      popupSession.on('Target.receivedMessageFromTarget', listener);
    });
    try {
      await popupSession.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) });
      const message = await response;
      assert.equal(message.error, undefined);
      assert.equal(message.result.exceptionDetails, undefined);
      return message.result;
    } finally { popupSession.off('Target.receivedMessageFromTarget', listener); }
  }
  async function popupEvaluate(expression = 'document.getElementById("trackTitle")?.textContent || ""') {
    const { result } = await send('Runtime.evaluate', { expression, returnByValue: true });
    return popupStatus = result.value;
  }
  async function close() {
    await popupSession.send('Target.closeTarget', { targetId: popup.targetId });
    await popupSession.detach();
  }
  return { popupEvaluate, lastStatus: () => popupStatus, send, close };
}

test('the volume slider shares a row with active song actions during pointer and keyboard edits', async t => {
  const { browser, origin, page, worker } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  const { popupEvaluate: ui, send, close } = await toolbarPopup(browser, worker, origin);
  const press = async (key, windowsVirtualKeyCode) => {
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode });
    }
  };
  try {
    await until(() => ui('!$("lists").disabled && !$("volumeSlider").disabled'), 'live controls');
    await ui('$("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "absent"'), 'playlist check');
    const position = () => ui(`["mute","like","dislike","lists","library"].map(id => {
      const { x, y } = $(id).getBoundingClientRect();
      return [x, y];
    })`);
    const initial = await position();
    const mouse = (type, x, y) => send('Input.dispatchMouseEvent', {
      type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1,
    });
    const [[x, y]] = initial;
    const feedback = () => ui(`[getComputedStyle($("mute").querySelector("svg")).visibility,
      getComputedStyle($("volumeValue")).display, $("volumeValue").textContent === $("volumeSlider").value + "%"]`);
    const expanded = () => ui('getComputedStyle($("volumeSlider")).opacity === "1"');
    const collapsed = () => ui('getComputedStyle($("volumeSlider")).opacity === "0"');
    assert.ok(await collapsed());
    await mouse('mouseMoved', x + 22, y + 22);
    await until(expanded, 'speaker hover');
    assert.deepEqual(await feedback(), ['visible', 'none', true]);
    const [left, right] = await ui('[$("volumeSlider").getBoundingClientRect().left, $("volumeSlider").getBoundingClientRect().right]');
    assert.ok(left > x + 44 && right < initial[1][0]);
    await mouse('mousePressed', (left + right) / 2, y + 22);
    assert.deepEqual(await feedback(), ['hidden', 'block', true]);
    assert.equal(await ui(`["like","dislike","lists"].every(id => {
      const button = $(id), rect = button.getBoundingClientRect();
      return !button.disabled && button.contains(document.elementFromPoint(rect.x + 22, rect.y + 22));
    })`), true);
    assert.deepEqual(await position(), initial);
    await mouse('mouseReleased', (left + right) / 2, y + 22);
    assert.deepEqual(await feedback(), ['visible', 'none', true]);
    await mouse('mouseMoved', 1, 1);
    await until(collapsed, 'pointer left');
    await ui('$("mute").focus()');
    await press('Tab', 9);
    await until(expanded, 'keyboard focus');
    assert.equal(await ui('document.activeElement === $("volumeSlider")'), true);
    const level = await ui('Number($("volumeSlider").value)');
    await press('ArrowRight', 39);
    assert.deepEqual(await feedback(), ['hidden', 'block', true]);
    await until(() => page.evaluate(value => Number(slider.value) === value, level + 1), 'volume input');
    await until(async () => (await feedback())[0] === 'visible', 'speaker restored');
    await press('Tab', 9);
    await until(collapsed, 'focus left');
    assert.equal(await ui('!$("library").hidden && document.activeElement === $("like")'), true);
    assert.deepEqual(await position(), initial);
    assert.deepEqual(await page.evaluate(() => presses), []);
  } finally { await close(); }
});

for (const input of ['pointer', 'space']) {
  test(`popup cannot turn a check into a save while holding ${input}`, async t => {
    const { browser, origin, page, list, worker } = await ordinaryPlaylistKeys(t);
    await list.evaluate(() => { shelf.hidden = true; });
    await page.bringToFront();
    const { popupEvaluate: ui, send, close } = await toolbarPopup(browser, worker, origin);
    try {
      await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
      await ui('document.getElementById("lists").click()');
      await until(() => ui('document.querySelector(".membership")?.dataset.state === "unknown"'), 'check button');
      const point = await ui(`(() => {
        const button = document.querySelector('.membership');
        button.focus();
        window.clicks = [];
        button.addEventListener('click', event => clicks.push(event.isTrusted));
        const box = button.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      })()`);
      const press = down => input === 'pointer'
        ? send('Input.dispatchMouseEvent', { ...point, type: down ? 'mousePressed' : 'mouseReleased',
          button: 'left', buttons: down ? 1 : 0, clickCount: 1 })
        : send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await press(true);
      await list.evaluate(() => { shelf.hidden = false; });
      await until(() => ui('document.querySelector(".membership").dataset.state === "absent"'), 'plus button');
      await press(false);
      await until(() => ui('clicks.length === 1 && !document.getElementById("playlistRows").inert'), 'finished check');
      assert.deepEqual(await page.evaluate(() => presses), []);
      await press(true);
      await press(false);
      await until(() => ui('document.querySelector(".membership").dataset.state === "present"'), 'fresh save');
      assert.deepEqual(await ui('clicks'), [true, true]);
      assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
    } finally { await close(); }
  });
}

for (const during of [false, true]) {
  test('Deck Add refreshes the popup ' + (during ? 'during a scan and resumes other rows' : 'after all rows were checked'), async t => {
    const { browser, origin, page, list, worker, send, receipt } =
      await ordinaryPlaylistKeys(t, during ? ['PL_first', 'PL_second'] : ['PL_first']);
    if (during) {
      await list.evaluate(() => { shelf.hidden = true; });
      await browser.addInitScript(`if (location.search === '?list=PL_second') {
        document.addEventListener('DOMContentLoaded', () => {
          (${installPlaylistControls})();
          shelf.data.playlistId = 'PL_second';
          shelf.hidden = false;
          document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
            '<span class="second-subtitle">1 song</span></ytmusic-responsive-header-renderer>');
        });
      }`);
      await worker.evaluate(() => {
        const execute = chrome.scripting.executeScript.bind(chrome.scripting);
        chrome.scripting.executeScript = (info, ...args) => {
          if (info.args?.[0]?.type === 'popup-membership') globalThis.scanning = true;
          return execute(info, ...args);
        };
      });
    }
    await page.bringToFront();
    const opened = [];
    browser.on('page', tab => opened.push(tab));
    const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
    const states = () => ui('[...document.querySelectorAll(".membership")].map(b => b.dataset.state).join()');
    try {
      await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
      await ui('document.getElementById("lists").click()');
      if (during) await until(() => worker.evaluate(() => globalThis.scanning), 'automatic read');
      else await until(async () => await states() === 'absent', 'initial empty list');
      await send('add', 'keyDown');
      await receipt('saved');
      await list.evaluate(() => { shelf.hidden = false; showSong(true); });
      await until(async () => await states() === (during ? 'present,present' : 'present'), 'updated popup');
      await until(() => opened.every(tab => tab.isClosed()), 'released lookup tabs');
      assert.equal(opened.length, during ? 1 : 0);
      assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
      assert.deepEqual(await list.evaluate(() => operations), []);
    } finally { await close(); }
  });
}

test('a change in an open Music playlist updates the Deck without a popup or an edit command', async t => {
  const { page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await list.evaluate(() => showSong(true));
  await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'present')),
    'open playlist update');
  await page.waitForTimeout(220); // Allow the Deck's 120 ms paint cycle.
  assert.deepEqual(await worker.evaluate(() => acknowledgments.map(a => a.playlist?.status)), ['absent']);
  assert.deepEqual(await list.evaluate(() => operations), []);
  await send('toggle', 'keyDown');
  await receipt('removed');
  assert.deepEqual(await list.evaluate(() => operations), ['remove:set-1']);
  assert.deepEqual(await page.evaluate(() => presses), []);
});

test('Next after invoking Save keeps the pending edit on the departing song', async t => {
  const { page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await page.evaluate(() => {
    saveItem.onclick = () => { saveMenu.hidden = true; presses.push('chooser'); };
  });
  await send('toggle', 'keyDown');
  await until(() => page.evaluate(() => presses.length === 1), 'site save invoked');
  await page.locator('.next-button').first().click();
  await page.evaluate(() => {
    api.playVideo();
    history.replaceState(null, '', '/watch?v=' + tracks[index]);
    document.dispatchEvent(new Event('yt-navigate-finish'));
    rows[0].data.addToPlaylistServiceEndpoint = {
      playlistEditEndpoint: { actions: [{ addedVideoId: 'aaaaaaaaaaa' }] },
    };
    const options = picker.data;
    picker.data = null;
    setTimeout(() => { picker.hidden = false; window.lateChooser = true; }, 120);
    setTimeout(() => { picker.data = options; }, 230);
  });
  await receipt('requested');
  await until(() => page.evaluate(() => window.lateChooser && picker.hidden), 'departing song chooser dismissed');
  await until(() => worker.evaluate(() => completedSync.id === 'bbbbbbbbbbb'), 'next song');
  await receipt('absent');
  await page.evaluate(() => {
    control('prev');
    api.playVideo();
    history.replaceState(null, '', '/watch?v=' + tracks[index]);
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await receipt('unknown');
  await send('toggle', 'keyDown');
  await receipt('unknown');
  assert.deepEqual(await page.evaluate(() => presses), ['chooser']);
  assert.deepEqual(await list.evaluate(() => operations), []);
});

async function coverDirectSave(page, worker) {
  await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    if (!tab.active) throw Error('expected an active player');
    for (const world of ['ISOLATED', 'MAIN']) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, world,
        func: () => { Object.defineProperty(document, 'hidden', { value: true }); } });
    }
  }, page.url());
  await page.evaluate(() => {
    actionsMenu.parentNode.data = { items: [{ menuNavigationItemRenderer: saveItem.data }] };
    customElements.define('ytmusic-playlist-add-to-option-renderer', class extends HTMLElement {});
    customElements.define('ytmusic-menu-navigation-item-renderer', class extends HTMLElement {
      connectedCallback() {
        if (this.id) return;
        this.innerHTML = '<a id="navigation-endpoint">Save</a>';
        this.onclick = () => saveItem.onclick();
      }
    });
  });
}

test('a direct save reflected in the destination settles a toggle before the chooser deadline', t => directSave(t, false));
test('a direct save in a covered player settles from one matching destination read', t => directSave(t, true));

async function directSave(t, covered) {
  const { page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  if (covered) await coverDirectSave(page, worker);
  await page.evaluate(() => {
    saveItem.onclick = () => { saveMenu.hidden = true; presses.push('chooser'); };
  });
  await send('toggle', 'keyDown');
  await until(() => page.evaluate(() => presses.length === 1), 'site save invoked');
  const start = performance.now();
  await list.evaluate(() => showSong(true));
  await receipt('present');
  const elapsed = performance.now() - start;
  t.diagnostic(`Direct save observed in ${Math.round(elapsed)} ms`);
  assert.ok(elapsed < 5000, 'a verified match should not wait for the nine-second timeout');
  assert.deepEqual(await page.evaluate(() => presses), ['chooser']);
  assert.deepEqual(await list.evaluate(() => operations), []);
}

test('an unchanged destination keeps a slow chooser eligible for one toggle save', async t => {
  const { page, list, send, receipt, show } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await page.evaluate(() => {
    saveItem.onclick = () => {
      saveMenu.hidden = true;
      presses.push('chooser');
      setTimeout(() => { picker.hidden = false; }, 1800);
    };
  });
  await send('toggle', 'keyDown');
  await receipt('saved');
  assert.deepEqual(await page.evaluate(() => presses), ['chooser', 'PL_first']);
  assert.deepEqual(await list.evaluate(() => operations), []);
});

test('a missing chooser after Save starts read-only Deck checks and blocks a second Add', async t => {
  const { page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await page.evaluate(() => {
    saveItem.onclick = () => { saveMenu.hidden = true; presses.push('chooser'); };
  });
  await send('toggle', 'keyDown');
  await receipt('requested');
  await send('add', 'keyDown');
  await receipt('requested');
  await receipt('unknown');
  await list.evaluate(() => showSong(true));
  await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'present')),
    'late membership after chooser timeout');
  assert.deepEqual(await page.evaluate(() => presses), ['chooser']);
  assert.deepEqual(await list.evaluate(() => operations), []);
});

test('unconfirmed Add suppresses a second key for the same destination only', async t => {
  const { page, send, receipt, show } = await ordinaryPlaylistKeys(t, ['PL_first', 'PL_second'], { confirmSave: false });
  await page.bringToFront();
  await show('another');
  await send('add', 'keyDown');
  await receipt('requested');
  await send('another', 'keyDown');
  await receipt('requested');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  await send('another', 'didReceiveSettings', { settings: {
    playlistDestination: { browser: 'chrome', id: 'PL_second', name: 'Same title' },
  } });
  await send('another', 'keyDown');
  await receipt('requested');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first', 'PL_second']);
});

test('a Deck Add warning preserves partial and duplicate popup matches', async t => {
  const { browser, origin, page, list, worker, send, receipt } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await list.evaluate(() => { showSong(true); total.textContent = '80 songs'; });
  await page.bringToFront();
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    for (const state of ['found', 'duplicate']) {
      if (state === 'duplicate') {
        await list.evaluate(() => {
          const copy = trackRow.cloneNode(true);
          copy.data = structuredClone(trackRow.data);
          copy.data.playlistItemData.playlistSetVideoId = 'set-2';
          shelf.data.contents.push({ musicResponsiveListItemRenderer: copy.data });
          shelf.append(copy);
          total.textContent = '2 songs';
        });
      }
      await ui('document.getElementById("lists").click()');
      await until(() => ui('document.querySelector(".membership")?.dataset.state === "' + state + '"'), state);
      await send('add', 'keyDown');
      await receipt('exists');
      assert.equal(await ui('document.querySelector(".membership").dataset.state'), state);
      await ui('document.getElementById("lists").click()');
    }
    assert.deepEqual(await page.evaluate(() => presses), []);
  } finally { await close(); }
});

async function delayedPlaylist(t, remove = false, firstReadDelay = 0) {
  const { page, list, browser, worker, origin } = await ordinaryPlaylistKeys(t, ['PL_first'], { confirmSave: false });
  await list.close();
  await page.bringToFront();
  await browser.addInitScript(`if (location.pathname === '/playlist') document.addEventListener('DOMContentLoaded', () => {
    (${installPlaylistControls})();
    shelf.hidden = false;
    const present = ${remove} !== Boolean(localStorage.getItem('fixtureChanged'));
    if (${remove}) {
      // The site accepts one removal but delays both the notice and row change.
      Object.defineProperty(document, 'hidden', { value: true });
      openRow.closest('ytmusic-menu-renderer').data = { items: [{ menuServiceItemRenderer: removeItem.data }] };
      customElements.define('ytmusic-menu-service-item-renderer', class extends HTMLElement {
        connectedCallback() {
          if (!this.id) this.onclick = () => localStorage.setItem('removals', String(Number(localStorage.removals || 0) + 1));
        }
      });
    }
    if (!present) {
      shelf.data.contents = [];
      shelf.replaceChildren();
    }
    document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
      '<span class="second-subtitle">' + (present ? '1 song' : '0 songs') + '</span></ytmusic-responsive-header-renderer>');
  })`);
  const tabs = [];
  browser.on('page', tab => tabs.push(tab));
  async function open() {
    const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    return { ui, close };
  }
  const panel = await open();
  const { ui } = panel;
  const before = remove ? 'present' : 'absent';
  await until(() => ui('document.querySelector(".membership")?.dataset.state === "' + before + '"'), 'initial membership');
  if (firstReadDelay) await worker.evaluate(delay => {
    const execute = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = async request => {
      if (request.args?.[0]?.type === 'popup-membership') {
        chrome.scripting.executeScript = execute;
        await new Promise(resolve => setTimeout(resolve, delay));
      }
      return execute(request);
    };
  }, firstReadDelay);
  await ui('document.querySelector(".membership").click()');
  if (remove) await ui('document.querySelector(".confirm").click()');
  await until(() => ui('document.querySelector(".membership").dataset.phase === "pending"'), 'unconfirmed edit');
  return { page, tabs, open, panel, worker };
}

test('a slow popup save check leaves only the remaining wait for a second read', async t => {
  const { page, tabs, panel: { ui, close } } = await delayedPlaylist(t, false, 3000);
  try {
    await until(() => tabs.length === 3 && tabs.every(tab => tab.isClosed()), 'slow first read');
    const finished = performance.now();
    await page.evaluate(() => localStorage.setItem('fixtureChanged', '1'));
    await until(() => tabs.length === 4, 'start of final read');
    assert.ok(performance.now() - finished < 4000, 'did not add another five seconds');
    await until(() => ui('document.querySelector(".membership").dataset.state === "present"'), 'final read');
    assert.equal(tabs.length, 4);
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  } finally { await close(); }
});

test('a closed list can still show the old count on the first read after a popup save', async t => {
  const { page, tabs, panel: { ui, close } } = await delayedPlaylist(t);
  try {
    await until(() => tabs.length === 3 && tabs.every(tab => tab.isClosed()), 'first read after clicking');
    assert.equal(await ui('document.querySelector(".membership").dataset.state'), 'unknown');
    await page.evaluate(() => localStorage.setItem('fixtureChanged', '1'));
    await until(() => ui('document.querySelector(".membership").dataset.state === "present"'), 'second read');
    assert.equal(tabs.length, 4);
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  } finally { await close(); }
});

for (const remove of [false, true]) {
  test('reopening the toolbar resumes an unconfirmed ' + (remove ? 'removal' : 'save'), async t => {
    const { page, tabs, open, panel, worker } = await delayedPlaylist(t, remove);
    await panel.close();
    // Observe both requests on one clock, even across popup lifetimes.
    await worker.evaluate(() => {
      globalThis.rechecks = [];
      chrome.runtime.onConnect.addListener(port => {
        if (port.name !== 'popup-membership') return;
        port.onMessage.addListener(({ id, attempt }) => {
          if (id === 'PL_first' && attempt) rechecks.push({ attempt, start: performance.now() });
        });
      });
    });
    let popup = await open();
    try {
      await until(() => tabs.length === 3 && tabs.every(tab => tab.isClosed()), 'first stale read');
      await until(() => popup.ui('document.querySelector(".membership")?.dataset.phase === "pending"'), 'still pending');
      assert.equal(await popup.ui('document.querySelector(".membership").dataset.state'), 'unknown');
      // A save counts the wait to open a closed list and the read itself
      // toward five seconds. A removal waits five seconds after the read.
      const firstReadDone = await worker.evaluate(() => performance.now());
      if (remove) {
        await popup.close();
        popup = await open();
        await until(() => popup.ui('document.querySelector(".membership")?.dataset.phase === "pending"'), 'second wait');
      }
      await page.evaluate(() => localStorage.setItem('fixtureChanged', '1'));
      const after = remove ? 'absent' : 'present';
      await until(() => popup.ui('document.querySelector(".membership")?.dataset.state === "' + after + '"'), 'late change');
      const requests = await worker.evaluate(() => rechecks);
      assert.deepEqual(requests.map(r => r.attempt), [1, 2]);
      const elapsed = requests[1].start - (remove ? firstReadDone : requests[0].start);
      assert.ok(elapsed >= 4500, `second check started too early after ${Math.round(elapsed)} ms`);
      assert.equal(tabs.length, 4);
      assert.ok(tabs.every(tab => tab.isClosed()));
      assert.deepEqual(await page.evaluate(() => presses), remove ? [] : ['PL_first']);
      assert.equal(await page.evaluate(() => Number(localStorage.removals || 0)), remove ? 1 : 0);
    } finally { await popup.close(); }
  });
}

for (const confirmSave of [true, false]) {
  test('a stale open list after a Deck save resolves in ' + (confirmSave ? 'the popup' : 'a temporary key check'), async t => {
    const { browser, origin, page, list, worker, send, receipt } =
      await ordinaryPlaylistKeys(t, ['PL_first'], { confirmSave });
    await page.bringToFront();
    // Only a new document shows the saved row. The original is a user tab.
    await browser.addInitScript(`if (location.search === '?list=PL_first') {
      document.addEventListener('DOMContentLoaded', () => {
        (${installPlaylistControls})();
        shelf.hidden = false;
        document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
          '<span class="second-subtitle">1 song</span></ytmusic-responsive-header-renderer>');
      });
    }`);
    const opened = [];
    browser.on('page', tab => opened.push(tab));
    await send('toggle', 'willAppear', { settings: {
      playlistToggle: true, playlistBackgroundCheck: !confirmSave, playlistManageTab: true,
      playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'Same title' },
    } });
    await receipt('absent');
    await send('toggle', 'keyDown');
    await receipt(confirmSave ? 'saved' : 'requested');
    assert.equal(opened.length, 0);
    if (confirmSave) {
      const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
      try {
        await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
        await ui('document.getElementById("lists").click()');
        await until(() => ui('document.querySelector(".membership")?.dataset.state === "present"'), 'verified save');
        await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'present')),
          'fresh membership sent to Deck');
      } finally { await close(); }
    } else {
      await receipt('present');
    }
    assert.equal(opened.length, 1);
    assert.ok(opened[0].isClosed());
    assert.deepEqual(await list.evaluate(() => [total.textContent, operations]), ['0 songs', []]);
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
    // A fresh observation cannot itself authorize a removal on the old tab.
    await list.evaluate(() => {
      document.hasFocus = () => false;
      musicApp.addEventListener('yt-navigate', () => showSong(true), { once: true });
    });
    await send('toggle', 'keyDown');
    await receipt('removed');
    assert.deepEqual(await list.evaluate(() => operations), ['browse:VLPL_first', 'remove:set-1']);
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  });
}

test('a later external removal clears a stale save on the popup and Deck without another edit', async t => {
  const { browser, origin, page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await send('toggle', 'keyDown');
  await receipt('saved');
  // The user tab never saw the addition. A fresh document shows it until
  // another client removes it. Leave the old tab and its guard intact.
  await browser.addInitScript(`if (location.search === '?list=PL_first') {
    document.addEventListener('DOMContentLoaded', () => {
      (${installPlaylistControls})();
      shelf.hidden = false;
      const removed = localStorage.getItem('externalRemoval');
      if (removed) { shelf.replaceChildren(); shelf.data.contents = []; }
      document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
        '<span class="second-subtitle">' + (removed ? '0 songs' : '1 song') + '</span></ytmusic-responsive-header-renderer>');
    });
  }`);
  const copies = [];
  browser.on('page', tab => copies.push(tab));
  async function check(status) {
    await worker.evaluate(() => { playlistUpdates.length = 0; });
    const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
    try {
      await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
      await ui('document.getElementById("lists").click()');
      await until(() => ui(`document.querySelector(".membership")?.dataset.state === "${status}"`), 'popup ' + status);
      await until(() => worker.evaluate(status =>
        playlistUpdates.some(u => u.id === 'PL_first' && u.status === status), status), 'Deck ' + status);
    } finally { await close(); }
  }
  await check('present');
  await page.evaluate(() => localStorage.setItem('externalRemoval', '1'));
  await page.waitForTimeout(10100);
  await check('absent');
  assert.equal(copies.length, 3);
  assert.ok(copies.every(tab => tab.isClosed()));
  await check('absent');
  assert.equal(copies.length, 3, 'the old guard was retired');
  assert.deepEqual(await list.evaluate(() => operations), []);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
});

test('a popup save updates the Deck toggle before its next periodic check', async t => {
  const { browser, origin, page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "absent"'), 'initial empty list');
    await ui('document.querySelector(".membership").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "present"'), 'popup save');
    // Keep Music's list stale until the receipt has reached the plugin.
    await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'present')),
      'confirmed popup update');
    await page.waitForTimeout(220);
    await list.evaluate(() => showSong(true));
    assert.deepEqual(await list.evaluate(() => operations), []);
    await send('toggle', 'keyDown');
    await receipt('removed');
    assert.deepEqual(await list.evaluate(() => operations), ['remove:set-1']);
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  } finally { await close(); }
});

test('a direct save toast starts popup verification early but only a matching row confirms the key', t => directHint(t, false));
test('a direct save in a covered popup starts verification without confirming membership or retrying', t => directHint(t, true));

async function directHint(t, covered) {
  const { browser, origin, page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  if (covered) await coverDirectSave(page, worker);
  await page.evaluate(() => {
    saveItem.onclick = () => {
      saveMenu.hidden = true;
      presses.push('chooser');
      if (document.hidden) {
        const popup = { notificationActionRenderer: { responseText: { runs: [{ text: 'Saved to Same title' }] } } };
        musicApp.dispatchEvent(new CustomEvent('yt-action', { bubbles: true,
          detail: { actionName: 'yt-open-popup-action', args: [{ openPopupAction: { popup } }] } }));
        return;
      }
      document.body.insertAdjacentHTML('beforeend', `<yt-notification-action-renderer>
        <tp-yt-paper-toast class="paper-toast-open"><span id="text">Same title에 저장되었습니다.</span></tp-yt-paper-toast>
      </yt-notification-action-renderer>`);
    };
  });
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "absent"'), 'initial empty list');
    const start = performance.now();
    await ui('document.querySelector(".membership").click()');
    await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'edit-uncertain')),
      'early unconfirmed popup update');
    assert.ok(performance.now() - start < 5000, 'do not wait for chooser timeout after a matching toast');
    await until(() => ui('document.querySelector(".membership")?.dataset.phase === "pending"'), 'pending receipt');
    assert.equal(await ui('document.querySelector(".membership").dataset.state'), 'unknown');
    assert.equal(await worker.evaluate(() => playlistUpdates.some(u => u.status === 'present')), false);
    await send('add', 'keyDown');
    await receipt('requested');
    await list.evaluate(() => showSong(true));
    await until(() => ui('document.querySelector(".membership").dataset.state === "present"'), 'confirmed popup');
    await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'present')),
      'confirmed key');
    assert.deepEqual(await page.evaluate(() => presses), ['chooser']);
  } finally { await close(); }
}

test('a lone Deck save lets a closed list settle before opening its first verification tab', async t => {
  const { page, list, browser, send, receipt } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await list.close();
  await page.bringToFront();
  await browser.addInitScript(`if (location.pathname === '/playlist') document.addEventListener('DOMContentLoaded', () => {
    (${installPlaylistControls})();
    shelf.hidden = false;
    if (!localStorage.savedAt) {
      shelf.replaceChildren();
      shelf.data.contents = [];
    }
    const ready = localStorage.savedAt && Date.now() - Number(localStorage.savedAt) >= 1500;
    document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
      '<span class="second-subtitle">' + (ready ? '1 song' : '0 songs') +
      '</span></ytmusic-responsive-header-renderer>');
  });`);
  await page.evaluate(() => {
    saveItem.onclick = () => {
      saveMenu.hidden = true;
      presses.push('chooser');
      localStorage.savedAt = String(Date.now());
      document.body.insertAdjacentHTML('beforeend', `<yt-notification-action-renderer>
        <tp-yt-paper-toast class="paper-toast-open"><span id="text">Saved to Same title</span></tp-yt-paper-toast>
      </yt-notification-action-renderer>`);
    };
  });
  await send('toggle', 'willAppear', { settings: { playlistToggle: true, playlistBackgroundCheck: true,
    playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'Same title' } } });
  await receipt('absent');
  const opened = [];
  browser.on('page', tab => opened.push(tab));
  await send('toggle', 'keyDown');
  await receipt('requested');
  await receipt('present');
  assert.equal(opened.length, 2);
  assert.ok(opened.every(tab => tab.isClosed()));
  assert.deepEqual(await page.evaluate(() => presses), ['chooser']);
});

test('a trailing playlist header lets the queued reader verify the save in a fresh tab', async t => {
  const { browser, origin, page, list, worker, send, receipt } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await page.bringToFront();
  await send('toggle', 'willAppear', { settings: { playlistToggle: true, playlistBackgroundCheck: true,
    playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'Same title' } } });
  await receipt('absent');
  await list.close();
  await page.evaluate(() => {
    saveItem.onclick = () => {
      saveMenu.hidden = true;
      presses.push('chooser');
      localStorage.afterSave = '0';
      document.body.insertAdjacentHTML('beforeend', `<yt-notification-action-renderer>
        <tp-yt-paper-toast class="paper-toast-open"><span id="text">Same title에 저장되었습니다.</span></tp-yt-paper-toast>
      </yt-notification-action-renderer>`);
    };
  });
  await browser.addInitScript(`if (location.pathname === '/playlist') document.addEventListener('DOMContentLoaded', () => {
    (${installPlaylistControls})();
    shelf.hidden = false;
    if (!localStorage.afterSave) {
      shelf.replaceChildren();
      shelf.data.contents = [];
    } else localStorage.afterSave = String(Number(localStorage.afterSave) + 1);
    document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
      '<span class="second-subtitle">' + (localStorage.afterSave === '2' ? '1 song' : '0 songs') +
      '</span></ytmusic-responsive-header-renderer>');
  })`);
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  const opened = [];
  browser.on('page', tab => opened.push(tab));
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    const state = () => ui('document.querySelector(".membership")?.dataset.state');
    await until(async () => await state() === 'absent', 'initial empty list');
    await ui('document.querySelector(".membership").click()');
    await until(() => page.evaluate(() => localStorage.afterSave === '1'), 'first verification');
    const first = performance.now();
    assert.equal(await state(), 'unknown');
    await until(async () => await state() === 'present', 'fresh aligned result');
    assert.ok(performance.now() - first < 5000, 'the stale tab should not consume the full load budget');
    assert.equal(await page.evaluate(() => localStorage.afterSave), '2');
    assert.deepEqual(await page.evaluate(() => presses), ['chooser']);
    assert.ok(opened.every(tab => tab.isClosed()));
  } finally { await close(); }
});

test('a popup save without a notification invalidates the paired key without retrying the click', async t => {
  const { browser, origin, page, list, worker, send, receipt, show } =
    await ordinaryPlaylistKeys(t, ['PL_first'], { confirmSave: false });
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "absent"'), 'initial empty list');
    await ui('document.querySelector(".membership").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "unknown"'), 'unconfirmed save');
    await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'edit-uncertain')),
      'unconfirmed popup update');
    assert.equal(await ui('document.querySelector(".membership").dataset.phase'), 'pending');
    await ui('document.querySelector(".membership").click()');
    await send('add', 'keyDown');
    await receipt('requested');
    assert.equal(await ui('document.querySelector(".membership").dataset.phase'), 'pending');
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
    await send('toggle', 'keyDown');
    await receipt('unknown');
    await list.evaluate(() => showSong(true));
    await until(() => ui('document.querySelector(".membership").dataset.state === "present"'), 'late update');
  } finally { await close(); }
  assert.deepEqual(await list.evaluate(() => operations), []);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
});

test('a pending popup save resolves by a visible-row read without a paired key or a second click', async t => {
  const { browser, origin, page, list, worker } = await ordinaryPlaylistKeys(t, ['PL_first'], { confirmSave: false });
  await page.bringToFront();
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "absent"'), 'empty list');
    await ui('document.querySelector(".membership").click()');
    await until(() => ui('document.querySelector(".membership").dataset.phase === "pending"'), 'waiting for change');
    const pending = performance.now();
    await list.evaluate(() => showSong(true));
    await until(() => ui('document.querySelector(".membership").dataset.state === "present"'), 'read after edit');
    assert.ok(performance.now() - pending < 1600, 'confirm a new row before the former two-second wait');
    assert.equal(await ui('document.getElementById("playlistResult").textContent'), '');
    assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
    assert.deepEqual(await list.evaluate(() => operations), []);
  } finally { await close(); }
});

test('a Deck toggle cancels a stale popup removal prompt and checks the changed list', async t => {
  const { browser, origin, page, list, worker, send, receipt, show } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await list.evaluate(() => showSong(true));
  await page.bringToFront();
  await show('toggle');
  await receipt('present');
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "present"'), 'initial match');
    await ui('document.querySelector(".membership").click()');
    assert.equal(await ui('document.querySelector(".confirm").hidden'), false);
    await send('toggle', 'keyDown');
    await receipt('removed');
    // The receipt should reach the popup before Music updates its row.
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "absent"'), 'removal receipt');
    await list.evaluate(() => showSong(false));
    assert.equal(await ui('document.querySelector(".confirm").hidden'), true);
    assert.deepEqual(await list.evaluate(() => operations), ['remove:set-1']);
    assert.deepEqual(await page.evaluate(() => presses), []);
  } finally { await close(); }
});

test('popup rechecks a partially rendered playlist after its remaining rows arrive', async t => {
  const { browser, origin, page, list, worker } = await ordinaryPlaylistKeys(t);
  await list.evaluate(() => { total.textContent = '1 song'; });
  await page.bringToFront();
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.state === "unknown"'), 'partial list');
    await page.waitForTimeout(450);
    await list.evaluate(() => showSong(true));
    await until(() => ui('document.querySelector(".membership").dataset.state === "present"'), 'complete list');
    assert.deepEqual(await page.evaluate(() => presses), []);
    assert.deepEqual(await list.evaluate(() => operations), []);
  } finally { await close(); }
});

test('toolbar lists never invoke Save and survive a temporary player lock', async t => {
  const { browser, origin, worker, watch } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(installPlaylist);
  await page.evaluate(() => {
    const layout = document.createElement('ytmusic-app-layout');
    document.body.append(layout);
    layout.append(actionsMenu.closest('ytmusic-player-bar'), api);
    actionsMenu.addEventListener('click', () => presses.push('menu'));
    saveItem.onclick = () => presses.push('auto-save');
    api.playVideo();
    api.pauseVideo();
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('document.getElementById("lists")?.disabled === false'), 'live song');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelectorAll(".playlist-row").length === 2'), 'library');
    await until(() => ui('document.getElementById("library").getAttribute("aria-busy") === "false"'), 'list result');
    assert.equal(await ui('document.querySelectorAll(".playlist-row").length'), 2);
    assert.deepEqual(await page.evaluate(() => [presses, picker.hidden, saveMenu.hidden]), [[], true, true]);
    await page.evaluate(() => {
      // Simulate a separate Music chooser finishing its exit animation.
      picker.hidden = false;
      picker.setAttribute('aria-hidden', 'true');
      document.querySelector('ytmusic-app-layout').inert = true;
      document.dispatchEvent(new Event('yt-navigate-finish'));
    });
    await until(() => ui('playerReads.local?.player?.controlIssues?.like === "missing"'), 'inactive controls');
    await page.evaluate(() => {
      picker.hidden = true;
      document.querySelector('ytmusic-app-layout').inert = false;
      document.dispatchEvent(new Event('yt-navigate-finish'));
    });
    await until(() => ui('playerReads.local?.player?.trackEpoch && !playerReads.local.player.controlIssues?.like'), 'unlocked bar');
    assert.equal(await ui('document.getElementById("library").hidden'), false);
    await page.evaluate(() => {
      control('next');
      history.replaceState(null, '', '/watch?v=' + tracks[index]);
      document.dispatchEvent(new Event('yt-navigate-finish'));
    });
    await until(() => ui('playback.player?.key === "bbbbbbbbbbb"'), 'changed song');
    assert.equal(await ui('document.getElementById("library").hidden'), false);
    assert.equal(await ui('document.querySelectorAll(".playlist-row").length'), 2);
    assert.deepEqual(await page.evaluate(() => presses), []);
  } finally { await close(); }
});

test('toolbar playlists scroll independently after three rows and keep the last playlist playable', async t => {
  const { browser, origin, worker, watch } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.waitForFunction(() => ready && cued);
  const ids = Array.from({ length: 30 }, (_, i) => 'PL_list_' + i);
  await page.evaluate(installPlaylist, ids);
  await page.evaluate(installPlaylistControls);
  await page.evaluate(() => {
    api.playVideo();
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('document.getElementById("lists")?.disabled === false'), 'live song');
    await ui('document.getElementById("lists").click()');
    await until(async () => (await ui('document.querySelectorAll(".playlist-row").length')) === ids.length, 'all playlists');
    const bounds = await ui(`(() => {
      const rows = document.getElementById('playlistRows');
      const top = element => element.getBoundingClientRect().top;
      const bottom = element => element.getBoundingClientRect().bottom;
      const header = document.getElementById('libraryTitle');
      const before = top(header);
      const firstThree = bottom(rows.children[2]) - top(rows);
      rows.scrollTop = rows.scrollHeight;
      return { firstThree, height: rows.clientHeight, overflow: getComputedStyle(rows).overflowY,
        scrolled: rows.scrollTop > 0, lastVisible: bottom(rows.lastElementChild) <= bottom(rows),
        headerMoved: top(header) !== before };
    })()`);
    assert.equal(bounds.height, bounds.firstThree);
    assert.equal(bounds.overflow, 'auto');
    assert.ok(bounds.scrolled && bounds.lastVisible && !bounds.headerMoved);
    await ui('document.querySelector(".playlist-row:last-child .playlist-play").click()');
    await until(() => page.evaluate(id => operations.includes('play:' + id), ids.at(-1)), 'last playlist');
  } finally { await close(); }
});

test('a prefixed title on a new song resumes automatic Deck membership checks without an edit', async t => {
  const { page, list, send, receipt, worker } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await list.evaluate(() => showSong(true));
  await send('toggle', 'willAppear', { settings: { playlistToggle: true, playlistBackgroundCheck: true,
    playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'Same title' } } });
  await receipt('present');
  await page.evaluate(() => {
    control('next');
    api.playVideo();
    history.replaceState(null, '', '/');
    const videoId = tracks[index], channelId = 'UC' + 'a'.repeat(22), author = 'Fixture artist';
    const title = 'Collection - New song';
    playerBar.querySelector('.title').textContent = title;
    api.getVideoData = () => ({ video_id: videoId, title: 'New song', author });
    api.getPlayerResponse = () => ({ videoDetails: { videoId, title: 'New song', author, channelId } });
    playerBar.queue = { getCurrentItemIndex: () => index, getItems: () => [{}, { videoId, title,
      navigationEndpoint: { watchEndpoint: { videoId } },
      longBylineText: { runs: [{ text: author, navigationEndpoint: { browseEndpoint: { browseId: channelId } } }] } }] };
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await receipt('absent');
  assert.equal(await worker.evaluate(() => completedSync.id), 'bbbbbbbbbbb');
  assert.deepEqual(await page.evaluate(() => presses), []);
});

test('an opted-in Deck key checks in a temporary tab on a new song and rechecks before a single save', async t => {
  const { page, list, browser, worker, send, receipt } = await ordinaryPlaylistKeys(t, ['PL_first']);
  await list.close();
  await page.bringToFront();
  await browser.addInitScript(`if (location.pathname === '/playlist') {
    document.addEventListener('DOMContentLoaded', () => {
      (${installPlaylistControls})();
      shelf.hidden = false;
      trackRow.querySelector('a').href = '/watch?v=bbbbbbbbbbb';
      trackRow.data.playlistItemData.videoId = 'bbbbbbbbbbb';
      shelf.data.contents[0].musicResponsiveListItemRenderer = trackRow.data;
      document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
        '<span class="second-subtitle">1 song</span></ytmusic-responsive-header-renderer>');
    });
  }`);
  const opened = [];
  browser.on('page', tab => opened.push(tab));
  const settings = { playlistToggle: true, playlistBackgroundCheck: true,
    playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'Same title' } };
  await send('toggle', 'willAppear', { settings });
  await receipt('absent');
  assert.equal(opened.length, 1);
  assert.ok(opened[0].isClosed());
  assert.deepEqual(await page.evaluate(() => presses), []);
  await send('toggle', 'keyDown');
  await receipt('saved');
  assert.equal(opened.length, 2);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  await page.evaluate(() => {
    control('next');
    history.replaceState(null, '', '/watch?v=' + tracks[index]);
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await receipt('present');
  assert.equal(opened.length, 3);
  assert.ok(opened.every(tab => tab.isClosed()));
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  assert.equal(await worker.evaluate(() => acknowledgments.length), 3);
});

test('popup scans visible rows, reuses complete lists on a song change and cancels on close', async t => {
  const { browser, origin, worker, watch } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(installPlaylist, ['PL_one', 'PL_two', 'PL_three', 'PL_four', 'PL_slow', 'PL_last']);
  await page.evaluate(() => {
    api.playVideo();
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await browser.addInitScript(`if (location.pathname === '/playlist') {
    document.addEventListener('DOMContentLoaded', () => {
      (${installPlaylistControls})();
      const id = new URLSearchParams(location.search).get('list');
      shelf.data.playlistId = id;
      const track = id === 'PL_two' ? 'bbbbbbbbbbb' : 'aaaaaaaaaaa';
      trackRow.querySelector('a').href = '/watch?v=' + track;
      trackRow.data.playlistItemData.videoId = track;
      shelf.data.contents[0].musicResponsiveListItemRenderer = trackRow.data;
      document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
        '<span class="second-subtitle">' + (id === 'PL_four' ? 2 : 1) + ' songs</span></ytmusic-responsive-header-renderer>');
      shelf.hidden = id === 'PL_slow';
    });
  }`);
  const opened = [];
  browser.on('page', tab => opened.push(tab));
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  const states = () => ui('[...document.querySelectorAll(".membership")].map(b => b.dataset.state).join()');
  const loaded = async (expected, count) => {
    await until(async () => await states() === expected, expected);
    await until(() => opened.every(t => t.isClosed()), 'released temporary tabs');
    assert.equal(opened.length, count);
  };
  try {
    await until(() => ui('document.getElementById("lists").disabled === false'), 'live player');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelector(".membership")?.dataset.phase === "checking"'), 'active lookup');
    assert.equal(await ui('document.querySelectorAll(".membership")[1].dataset.phase'), 'waiting');
    await loaded('present,absent,present,unknown,unknown,unknown', 3);
    await ui('document.getElementById("playlistRows").scrollTop = 50');
    await loaded('present,absent,present,found,unknown,unknown', 4);
    await ui('document.querySelectorAll(".membership")[2].click()');
    assert.equal(await ui('document.querySelectorAll(".confirm")[2].hidden'), false);
    await page.evaluate(() => {
      control('next');
      history.replaceState(null, '', '/watch?v=' + tracks[index]);
      document.dispatchEvent(new Event('yt-navigate-finish'));
    });
    await until(() => ui('playback.player?.key === "bbbbbbbbbbb"'), 'new player selection');
    await until(() => opened.length >= 5, 'reload partial list only');
    await loaded('unknown,present,absent,unknown,unknown,unknown', 5);
    assert.equal(await ui('document.querySelectorAll(".confirm")[2].hidden'), true);
    assert.equal(await ui('document.getElementById("playlistRows").scrollTop'), 50);
    assert.deepEqual(await page.evaluate(() => presses), []);
    await ui('document.getElementById("playlistRows").scrollTop = 150');
    await until(() => opened.length >= 6, 'slow lookup');
  } finally { await close(); }
  await until(() => opened.every(t => t.isClosed()), 'disconnect closes the last tab');
  await page.waitForTimeout(450);
  assert.equal(opened.length, 6);
  assert.deepEqual(await page.evaluate(() => presses), []);
});

test('popup checks only the chosen closed playlist, then rechecks before editing and cleans up', async t => {
  const { browser, origin, worker, watch } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.waitForFunction(() => ready && cued);
  await page.evaluate(installPlaylist, ['PL_first', 'PL_second', 'PL_other', 'PL_partial']);
  await page.evaluate(() => {
    rows[2].querySelector('button').addEventListener('click', () => {
      document.body.insertAdjacentHTML('beforeend', `<yt-notification-action-renderer>
        <tp-yt-paper-toast class="paper-toast-open"><span id="text">Saved to Same title</span></tp-yt-paper-toast>
        </yt-notification-action-renderer>`);
    });
    api.playVideo();
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await browser.addInitScript(`if (location.pathname === '/playlist') {
    document.addEventListener('DOMContentLoaded', () => {
      (${installPlaylistControls})();
      const id = new URLSearchParams(location.search).get('list');
      shelf.data.playlistId = id;
      const count = id === 'PL_second' || id === 'PL_partial' ? 2 : 1;
      if (id === 'PL_other' && !localStorage.getItem('addedElsewhere')) {
        trackRow.querySelector('a').href = '/watch?v=bbbbbbbbbbb';
        trackRow.data.playlistItemData.videoId = 'bbbbbbbbbbb';
        shelf.data.contents[0].musicResponsiveListItemRenderer = trackRow.data;
      }
      if (id === 'PL_second') {
        const copy = trackRow.cloneNode(true);
        copy.data = structuredClone(trackRow.data);
        copy.data.playlistItemData.playlistSetVideoId = 'set-2';
        shelf.data.contents.push({ musicResponsiveListItemRenderer: copy.data });
        shelf.append(copy);
      }
      document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
        '<span class="second-subtitle">' + count + ' songs</span></ytmusic-responsive-header-renderer>');
      // Headless Chromium otherwise exposes inactive documents as visible.
      Object.defineProperty(document, 'hidden', { value: true });
      const menuButton = document.getElementById('openRow');
      menuButton.onclick = () => localStorage.setItem('menu', 'opened');
      menuButton.closest('ytmusic-menu-renderer').data = { items: [{ menuServiceItemRenderer: removeItem.data }] };
      customElements.define('ytmusic-menu-service-item-renderer', class extends HTMLElement {
        connectedCallback() {
          if (!this.id) this.onclick = () => {
            const entry = this.data.serviceEndpoint.playlistEditEndpoint.actions[0].setVideoId;
            localStorage.setItem('removed', 'remove:' + entry);
            trackRow.remove();
            shelf.data.contents = [];
            document.querySelector('.second-subtitle').textContent = '0 songs';
          };
        }
      });
      setTimeout(() => { shelf.hidden = false; }, 450);
    });
  }`);
  const opened = [];
  browser.on('page', tab => opened.push(tab));
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('document.getElementById("lists")?.disabled === false'), 'live song');
    await ui('document.getElementById("lists").click()');
    await until(() => ui('document.querySelectorAll(".playlist-row").length === 4'), 'four playlists');
    assert.equal(await ui('document.getElementById("playlistResult").textContent'), '');
    assert.equal(await ui('!!document.getElementById("libraryHint")'), false);
    assert.equal(opened.length, 0);
    const click = (i, selector = 'membership') => ui(`document.querySelectorAll(".playlist-row")[${i}].querySelector(".${selector}").click()`);
    const check = async (i, state, count) => {
      await until(() => ui(`document.querySelectorAll(".membership")[${i}].dataset.state === "${state}" &&
        !document.getElementById("playlistRows").inert`), state);
      await until(() => opened.length === count && opened.every(tab => tab.isClosed()), 'temporary tabs closed');
      assert.equal(await page.evaluate(() => document.hidden), false);
    };
    await click(0);
    await check(0, 'present', 1);
    assert.equal(await ui('document.querySelectorAll(".membership")[1].dataset.state'), 'unknown');
    await click(1);
    await check(1, 'duplicate', 2);
    assert.equal(await ui('getComputedStyle(document.querySelector("[data-state=duplicate] .duplicate")).display !== "none"'), true);
    await click(0);
    await click(0, 'cancel');
    assert.equal(await ui('document.getElementById("playlistResult").textContent'), '');
    assert.equal(opened.length, 2);
    assert.deepEqual(await page.evaluate(() => [presses, localStorage.getItem('removed')]), [[], null]);
    await click(0);
    await click(0, 'confirm');
    await check(0, 'absent', 3);
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('removed'), localStorage.getItem('menu')]),
      ['remove:set-1', null]);
    await click(3);
    await check(3, 'found', 4);
    await click(2);
    await check(2, 'absent', 5);
    await page.evaluate(() => localStorage.setItem('addedElsewhere', '1'));
    await click(2);
    await check(2, 'present', 6);
    assert.deepEqual(await page.evaluate(() => presses), []);
    await page.evaluate(() => localStorage.removeItem('addedElsewhere'));
    await click(2);
    await click(2, 'confirm');
    await check(2, 'absent', 7);
    await click(2);
    await check(2, 'present', 8);
    assert.deepEqual(await page.evaluate(() => presses), ['PL_other']);
  } finally { await close(); }
});

for (const mode of ['bridge', 'local']) {
  test(`toolbar playlists check, edit and play by ID in ${mode} mode`, async t => {
    const { browser, origin, page, list, worker } = await ordinaryPlaylistKeys(t);
    if (mode === 'local') await worker.evaluate(() => chrome.storage.local.remove('bridgeToken'));
    // Music disables the layout while its chooser is open. The popup's
    // pre-commit scan must still read the original bar in either mode.
    await page.evaluate(() => {
      const layout = document.createElement('ytmusic-app-layout');
      document.body.append(layout);
      layout.append(actionsMenu.closest('ytmusic-player-bar'));
      actionsMenu.addEventListener('click', () => { layout.inert = true; });
      picker.addEventListener('click', () => { layout.inert = false; });
    });
    await page.bringToFront();
    const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
    try {
      await until(() => ui(`!document.getElementById("lists")?.disabled && playback.player?.mode === "${mode}"`), 'live song');
      await ui('document.getElementById("lists").click()');
      await until(() => ui('document.querySelectorAll(".playlist-row").length === 2'), 'two editable playlists');
      const first = 'document.querySelector(".membership[data-state=absent]").parentElement';
      const second = 'document.querySelector(".membership[data-state=unknown]").parentElement';
      await ui(`window.firstRow = ${first}; window.secondRow = ${second}; void 0`);
      const click = (row, button) => ui(`${row}Row.querySelector(".${button}").click()`);
      const waitState = state => until(() => ui(`firstRow.querySelector(".membership").dataset.state === "${state}" && !firstRow.parentElement.inert`), state);
      const waitConfirm = row => until(() => ui(`!${row}Row.querySelector(".confirm").hidden`), 'explicit confirmation');
      assert.notEqual(await ui('firstRow.textContent'), await ui('secondRow.textContent'));
      await click('second', 'membership');
      await waitConfirm('second');
      await click('second', 'cancel');
      assert.deepEqual(await page.evaluate(() => presses), []);
      await ui('for (let i=0; i<2; i++) firstRow.querySelector(".membership").click()');
      await waitState('present');
      assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
      await list.evaluate(() => showSong(true));
      await click('first', 'membership');
      await waitConfirm('first');
      await click('first', 'cancel');
      assert.deepEqual(await list.evaluate(() => operations), []);
      await click('first', 'membership');
      await click('first', 'confirm');
      await waitState('absent');
      assert.deepEqual(await list.evaluate(() => operations), ['remove:set-1']);
      await click('second', 'membership');
      await waitConfirm('second');
      assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
      if (mode === 'local') {
        await click('second', 'confirm');
        await until(() => page.evaluate(() => presses.includes('PL_second')), 'explicit unverified add');
        await until(() => ui('!secondRow.parentElement.inert'), 'add finished');
        assert.deepEqual(await page.evaluate(() => presses), ['PL_first', 'PL_second']);
      } else {
        await click('second', 'cancel');
      }
      await click('second', 'playlist-play');
      await until(() => page.evaluate(() => operations.includes('play:PL_second')), 'play selected playlist');
    } catch (error) {
      t.diagnostic(JSON.stringify(await ui('[playback.player,document.getElementById("library").innerText]')));
      throw error;
    } finally { await close(); }
  });
}

async function installHiddenRemoval(list) {
  await list.evaluate(() => {
    showSong(true);
    openRow.onclick = () => operations.push('menu');
    openRow.closest('ytmusic-menu-renderer').data = { items: [{ menuServiceItemRenderer: removeItem.data }] };
    customElements.define('ytmusic-menu-service-item-renderer', class extends HTMLElement {
      connectedCallback() {
        if (!this.id) this.onclick = () => {
          operations.push(this.data.serviceEndpoint.playlistEditEndpoint.actions[0].setVideoId);
          showSong(false);
        };
      }
    });
  });
}

for (const delayed of [true, false]) {
  test(`popup reuses an inactive playlist for ${delayed ? 'a delayed membership check' : 'menu-free removal'}`, async t => {
    const { browser, origin, page, list, worker } = await ordinaryPlaylistKeys(t);
    await installHiddenRemoval(list);
    await list.evaluate(delayed => {
      Object.defineProperty(document, 'hidden', { value: true });
      shelf.hidden = delayed;
      history.replaceState(null, '', '/playlist?list=PL_first&feature=shared');
    }, delayed);
    await page.bringToFront();
    const url = list.url();
    await worker.evaluate(async url => {
      const [tab] = await chrome.tabs.query({ url });
      if (tab.active) throw Error('expected an inactive playlist');
      globalThis.tabChanges = [];
      chrome.tabs.onActivated.addListener(() => tabChanges.push('activate'));
      chrome.tabs.onCreated.addListener(() => tabChanges.push('create'));
      chrome.tabs.onRemoved.addListener(() => tabChanges.push('close'));
    }, url);
    const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
    try {
      await until(() => ui('!document.getElementById("lists")?.disabled'), 'live song');
      await ui('document.getElementById("lists").click()');
      await until(() => ui('document.querySelectorAll(".playlist-row").length === 2'), 'playlists');
      const state = () => ui('document.querySelector(".membership").dataset.state');
      assert.equal(await state(), delayed ? 'unknown' : 'present');
      await ui('document.querySelector(".membership").click()');
      if (delayed) await list.evaluate(() => { setTimeout(() => { shelf.hidden = false; }, 450); });
      else await ui('document.querySelector(".confirm").click()');
      await until(() => ui('!document.getElementById("playlistRows").inert'), 'playlist operation');
      assert.equal(await state(), delayed ? 'present' : 'absent', await ui('document.getElementById("playlistResult").innerText'));
      assert.equal(await ui('document.querySelector(".confirm").hidden'), true);
      assert.deepEqual(await list.evaluate(() => operations), delayed ? [] : ['set-1']);
      assert.deepEqual(await page.evaluate(() => presses), []);
      assert.equal(list.url(), url);
      assert.deepEqual(await worker.evaluate(() => tabChanges), []);
    } finally { await close(); }
  });
}

async function minimizedPlaylist(t) {
  const { page, list, worker, show, send, receipt } = await ordinaryPlaylistKeys(t);
  await installHiddenRemoval(list);
  await page.bringToFront();
  await show('toggle');
  await receipt('present');
  await worker.evaluate(async url => {
    // Headless Chromium reports even the background document as visible.
    // Simulate minimization consistently in the worker and both page worlds.
    const [tab] = await chrome.tabs.query({ url });
    if (tab.active) throw Error('expected an inactive playlist');
    for (const world of ['ISOLATED', 'MAIN']) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, world,
        func: () => { Object.defineProperty(document, 'hidden', { value: true }); } });
    }
    globalThis.focusChanges = [];
    chrome.windows.get = async () => ({ state: 'minimized' });
    chrome.windows.update = async () => focusChanges.push('restore');
    chrome.tabs.update = async () => focusChanges.push('select');
  }, list.url());
  return { page, list, worker, send, receipt };
}

test('a minimized background playlist toggle uses one matching removal without activating its tab', async t => {
  const { page, list, worker, send, receipt } = await minimizedPlaylist(t);
  await send('toggle', 'keyDown');
  await receipt('removed');
  assert.deepEqual(await worker.evaluate(() => focusChanges), []);
  assert.deepEqual(await list.evaluate(() => operations), ['set-1']);
  assert.deepEqual(await page.evaluate(() => presses), []);
});

test('a mismatched hidden removal waits for manual restoration before using the original menu', async t => {
  const { list, worker, send, receipt } = await minimizedPlaylist(t);
  await list.evaluate(() => {
    const data = structuredClone(removeItem.data);
    data.serviceEndpoint.playlistEditEndpoint.actions[0].setVideoId = 'different-entry';
    openRow.closest('ytmusic-menu-renderer').data = { items: [{ menuServiceItemRenderer: data }] };
    openRow.onclick = () => { operations.push('menu'); removeMenu.hidden = false; };
  });
  await worker.evaluate(() => {
    globalThis.minimizedChecks = 0;
    chrome.windows.get = async () => ({ state: ++minimizedChecks > 2 ? 'normal' : 'minimized' });
  });
  await send('toggle', 'keyDown');
  await receipt('removed');
  assert.deepEqual(await worker.evaluate(() => [minimizedChecks, focusChanges]), [3, []]);
  assert.deepEqual(await list.evaluate(() => operations), ['menu', 'remove:set-1']);
});

async function revealSavedRowOnBrowse(list) {
  await list.evaluate(() => {
    // Headless Chromium can report both documents as focused.
    document.hasFocus = () => false;
    musicApp.addEventListener('yt-navigate', () => setTimeout(() => {
      showSong(true);
      trackRow.data.playlistItemData.playlistSetVideoId = 'new-entry';
      shelf.data.contents[0].musicResponsiveListItemRenderer.playlistItemData.playlistSetVideoId = 'new-entry';
      edit.actions[0].setVideoId = 'new-entry';
    }, 120), { once: true });
  });
}

test('a second playlist toggle reads the saved row once before removing it without a tab reload', async t => {
  const { page, list, show, send, receipt } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await send('toggle', 'keyDown');
  await receipt('saved');
  assert.deepEqual(await list.evaluate(() => [total.textContent, operations]), ['0 songs', []]);
  await revealSavedRowOnBrowse(list);
  await send('toggle', 'keyDown');
  await receipt('removed');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  assert.deepEqual(await list.evaluate(() => operations), ['browse:VLPL_first', 'remove:new-entry']);
});

test('a Deck toggle removes a newly saved row from an inactive hidden list without opening its menu', async t => {
  const { page, list, worker, send, receipt } = await ordinaryPlaylistKeys(t);
  await installHiddenRemoval(list);
  await list.evaluate(() => {
    showSong(false);
    Object.defineProperty(document, 'hidden', { value: true });
  });
  await page.bringToFront();
  await send('toggle', 'willAppear', { settings: {
    playlistToggle: true, playlistSwitchTab: true, playlistManageTab: true, playlistBackgroundCheck: true,
    playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'Same title' },
  } });
  await receipt('absent');
  await send('toggle', 'keyDown');
  await receipt('saved');
  await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    if (tab.active) throw Error('expected an inactive playlist');
    globalThis.activations = [];
    chrome.tabs.onActivated.addListener(event => activations.push(event.tabId));
  }, list.url());
  await revealSavedRowOnBrowse(list);
  await send('toggle', 'keyDown');
  await receipt('removed');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  assert.deepEqual(await list.evaluate(() => operations), ['browse:VLPL_first', 'new-entry']);
  assert.deepEqual(await worker.evaluate(() => activations), []);
});

test('a toggle recovers a saved row ahead of the playlist header before one removal', async t => {
  const { page, list, show, send, receipt } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await send('toggle', 'keyDown');
  await receipt('saved');
  await list.evaluate(() => {
    document.hasFocus = () => false;
    showSong(true);
    total.textContent = '0 songs';
    musicApp.addEventListener('yt-navigate', () => {
      // The replacement occurrence is the only valid removal target.
      trackRow.data.playlistItemData.playlistSetVideoId = 'replacement';
      shelf.data.contents[0].musicResponsiveListItemRenderer.playlistItemData.playlistSetVideoId = 'replacement';
      edit.actions[0].setVideoId = 'replacement';
      setTimeout(() => { total.textContent = '1 song'; }, 100);
    }, { once: true });
  });
  await send('toggle', 'keyDown');
  await receipt('removed');
  assert.deepEqual(await list.evaluate(() => operations), ['browse:VLPL_first', 'remove:replacement']);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
});

test('an unknown playlist toggle can recover a save but the press only updates the indicator', async t => {
  const { page, list, show, send, receipt } = await ordinaryPlaylistKeys(t);
  await show('toggle');
  await receipt('absent');
  await send('toggle', 'keyDown');
  await receipt('saved');
  await list.evaluate(() => { document.hasFocus = () => true; });
  await send('toggle', 'keyDown');
  await receipt('unknown');
  assert.deepEqual(await list.evaluate(() => operations), []);
  await list.evaluate(() => {
    document.hasFocus = () => false;
    musicApp.addEventListener('yt-navigate', () => showSong(true), { once: true });
  });
  await send('toggle', 'keyDown');
  await receipt('present');
  assert.deepEqual(await list.evaluate(() => operations), ['browse:VLPL_first']);
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
});

test('a toggle recovers a stale count after confirmed removal without reversing an unknown key', async t => {
  const { page, list, show, send, receipt } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await list.evaluate(() => {
    showSong(true);
    document.hasFocus = () => false;
    removeItem.addEventListener('click', () => {
      showSong(false);
      total.textContent = '1 song';
    });
  });
  await show('toggle');
  await receipt('present');
  await send('toggle', 'keyDown');
  await receipt('removed');
  await list.evaluate(() => { document.hasFocus = () => true; });
  await send('toggle', 'keyDown');
  await receipt('unknown');
  await list.evaluate(() => {
    document.hasFocus = () => false;
    musicApp.addEventListener('yt-navigate', () => showSong(false), { once: true });
  });
  await send('toggle', 'keyDown');
  await receipt('absent');
  assert.deepEqual(await list.evaluate(() => operations), ['remove:set-1', 'browse:VLPL_first']);
  assert.deepEqual(await page.evaluate(() => presses), []);
  await send('toggle', 'keyDown');
  await receipt('saved');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
});

test('ordinary Add checks for a known match across multiple copies without authorizing a toggle', async t => {
  const { browser, page, list, send, receipt, show } = await ordinaryPlaylistKeys(t);
  const extra = await browser.newPage();
  await extra.goto(list.url());
  await extra.waitForFunction(() => ready && cued);
  await extra.evaluate(installPlaylistControls);
  await extra.evaluate(() => { shelf.hidden = false; });
  await send('add', 'keyDown');
  await receipt('exists'); // Only the second copy has the song, in a partial list.
  await extra.evaluate(() => { shelf.replaceChildren(); shelf.data.contents = []; });
  await send('add', 'keyDown');
  await receipt('saved');
  await send('add', 'keyDown');
  await receipt('exists'); // Both copies still show zero, but the save was confirmed.
  await show('toggle');
  await receipt('unknown');
  await send('toggle', 'keyDown');
  await receipt('unknown');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  assert.deepEqual(await extra.evaluate(() => operations), []);
});

test('ordinary Add can restore a confirmed removal while another tab still shows the exact old entry', async t => {
  const { page, list, send, receipt } = await ordinaryPlaylistKeys(t);
  await list.evaluate(() => showSong(true));
  await send('remove', 'keyDown');
  await receipt('removed');
  // The player navigated to the list. Only its copy catches up.
  await page.evaluate(() => {
    const row = trackRow;
    shelf.replaceChildren();
    shelf.data.contents = [];
    document.querySelector('.second-subtitle').textContent = '0 songs';
    // After re-adding, only the header updates until Music reopens the list.
    rows[0].querySelector('button').addEventListener('click', () => {
      document.querySelector('.second-subtitle').textContent = '1 song';
    });
    musicApp.addEventListener('yt-navigate', () => {
      row.data.playlistItemData.playlistSetVideoId = edit.actions[0].setVideoId = 'set-2';
      shelf.data.contents = [{ musicResponsiveListItemRenderer: structuredClone(row.data) }];
      shelf.append(row);
    });
  });
  await send('add', 'keyDown');
  await receipt('saved');
  await send('add', 'keyDown');
  await receipt('exists');
  assert.deepEqual(await page.evaluate(() => [presses, operations]), [['PL_first'], ['browse:VLPL_first', 'remove:set-1']]);
  await send('remove', 'keyDown');
  await receipt('removed');
  assert.deepEqual(await page.evaluate(() => operations),
    ['browse:VLPL_first', 'remove:set-1', 'browse:VLPL_first', 'remove:set-2']);
});

test('ordinary Add ignores only the confirmed removed entry after leaving the playlist', async t => {
  const { page, list, returnToPlayer, send, receipt } = await ordinaryPlaylistKeys(t);
  await list.evaluate(() => showSong(true));
  await send('remove', 'keyDown');
  await receipt('removed');
  await returnToPlayer();
  await send('add', 'keyDown');
  await receipt('saved');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
});

test('ordinary playlist edits protect other keys against stale rows until the destination catches up', async t => {
  const { page, list, returnToPlayer, send, receipt, show } = await ordinaryPlaylistKeys(t);
  await show('toggle');
  await receipt('absent');
  await send('add', 'keyDown');
  await receipt('saved');
  await send('toggle', 'keyDown');
  await receipt('unknown');
  await send('add', 'keyDown');
  await receipt('exists');
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  await list.evaluate(() => showSong(true));
  await send('toggle', 'keyDown');
  await receipt('present');
  await send('remove', 'keyDown');
  await receipt('removed');
  // Remove navigated the player to a second copy. Return to the original
  // watch URL so only the old tab remains, still showing the removed song.
  await returnToPlayer();
  await send('toggle', 'keyDown');
  await receipt('unknown');
  await list.evaluate(() => showSong(false));
  await send('toggle', 'keyDown');
  await receipt('absent');
  assert.deepEqual(await page.evaluate(() => [presses, operations]), [['PL_first'], ['browse:VLPL_first', 'remove:set-1']]);
  assert.deepEqual(await list.evaluate(() => operations), []);
});

test('paired playlist removal, play key and push-only dial deliver distinct operations', async t => {
  const { browser, bridge, worker, token, watch, origin, selectedTrack } = await createRuntime(t);
  const page = await browser.newPage();
  await page.goto(watch);
  await page.evaluate(installPlaylistControls);
  await until(selectedTrack, 'selected song');
  await page.waitForFunction(() => ready && cued);
  await until(() => worker.evaluate(async token => (await post('/status', { token })).player?.trackEpoch, token), 'song confirmed');
  const options = [{ id: 'PL_first', name: '가요' }, { id: 'PL_second', name: '팝' }];
  const settings = { playlistLibrary: { browser: 'chrome', options }, playlistDestination: { browser: 'chrome', ...options[0] } };
  const send = (context, event, payload = {}) => bridge.post('/__test/event', { token, event: {
    event, context, action: 'io.github.minjungw00.musicdeckbridge.' + context, payload,
  } }, { origin });
  const ack = i => until(() => worker.evaluate(i => acknowledgments[i], i), 'ACK ' + i);
  for (const context of ['playlistremove', 'playlistplay', 'playlistdial']) await send(context, 'willAppear', { settings });
  await send('playlistremove', 'keyDown');
  const result = await ack(0);
  assert.equal(result.playlist?.status, 'removed', JSON.stringify(result));
  await send('playlistdial', 'dialRotate', { ticks: -1 });
  await send('playlistdial', 'touchTap');
  assert.deepEqual(await page.evaluate(() => operations), ['browse:VLPL_first', 'remove:set-1']);
  await send('playlistdial', 'dialDown');
  assert.equal((await ack(1)).playlist?.status, 'playing');
  await send('playlistplay', 'keyDown');
  assert.equal((await ack(2)).playlist?.status, 'playing');
  assert.deepEqual(await page.evaluate(() => operations), ['browse:VLPL_first', 'remove:set-1', 'play:PL_second', 'play:PL_first']);
  await page.close();
  await until(async () => !await selectedTrack(), 'closed playlist tab retired');
  await send('playlistplay', 'keyDown');
  assert.equal((await ack(3)).playlist?.status, 'requested');
  await until(() => browser.pages().some(tab => tab.url() === musicURL + 'watch?list=PL_first'), 'preset playlist opened');
});

test('a credit change on the same video cancels a prepared toggle and identifies the changed epoch', async t => {
  const { page, list, worker, token, show, send, receipt } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  const player = () => worker.evaluate(async token => (await post('/status', { token })).player, token);
  const original = await player();
  await worker.evaluate(() => {
    const execute = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = async input => {
      const result = await execute(input);
      const request = input.args?.[0];
      if (request?.mode === 'save' && request.phase === 'prepare') {
        chrome.scripting.executeScript = execute;
        await new Promise(resolve => { globalThis.resumeSave = resolve; });
      }
      return result;
    };
  });
  await send('toggle', 'keyDown');
  await until(() => worker.evaluate(() => !!globalThis.resumeSave), 'save prepared');
  await page.evaluate(() => { document.querySelector('ytmusic-player-bar .byline').textContent = 'New credit'; });
  const current = await until(async () => {
    const snapshot = await player();
    return snapshot?.artist === 'New credit' && snapshot.trackEpoch && snapshot;
  }, 'new credit published');
  assert.equal(current.id, original.id);
  assert.equal(current.key, original.key);
  assert.notEqual(current.trackEpoch, original.trackEpoch);
  await worker.evaluate(() => resumeSave());
  const ack = await until(() => worker.evaluate(() => acknowledgments[1]), 'rejected toggle');
  assert.equal(ack.reason, 'player-changed');
  assert.deepEqual(await page.evaluate(() => [presses, picker.hidden]), [[], true]);
  assert.deepEqual(await list.evaluate(() => operations), []);
  if (await worker.evaluate(() => chrome.runtime.getManifest().version_name?.endsWith('-dev'))) {
    const failure = await worker.evaluate(() => browserChannel.lastFailure);
    assert.equal(failure.playlistStage, 'track');
    assert.deepEqual(failure.playlistTrack, { key: 'same', playerTrackId: 'absent', trackEpoch: 'changed', videoId: 'same' });
    assert.doesNotMatch(JSON.stringify(failure), /aaaaaaaaaaa|New credit|Fixture artist|PL_first/);
  }
});

test('a destination change during save records the rejected toggle stage without a second edit', async t => {
  const { page, list, worker, show, send, receipt } = await ordinaryPlaylistKeys(t);
  await page.bringToFront();
  await show('toggle');
  await receipt('absent');
  await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    const execute = chrome.scripting.executeScript.bind(chrome.scripting);
    chrome.scripting.executeScript = async input => {
      const result = await execute(input);
      const request = input.args?.[0];
      if (request?.mode === 'save' && request.phase === 'prepare') {
        chrome.scripting.executeScript = execute;
        await execute({ target: { tabId: tab.id }, world: 'MAIN', func: () => showSong(true) });
      }
      return result;
    };
  }, list.url());
  await send('toggle', 'keyDown');
  const ack = await until(() => worker.evaluate(() => acknowledgments[1]), 'changed playlist');
  assert.equal(ack.reason, 'player-changed');
  assert.deepEqual(await page.evaluate(() => [presses, picker.hidden]), [[], true]);
  const failure = await worker.evaluate(() => browserChannel.lastFailure);
  if (await worker.evaluate(() => chrome.runtime.getManifest().version_name?.endsWith('-dev'))) {
    assert.equal(failure?.playlistStage, 'destination');
    assert.doesNotMatch(JSON.stringify(failure), /PL_first|aaaaaaaaaaa|Same title/);
  }
});

test('a playing tab blocks a playlist edit on a differently cued paused PWA', async t => {
  const { browser, bridge, worker, token, watch, origin, settings, playbackTracing } = await createRuntime(t);
  const app = await browser.newPage();
  await app.goto(watch);
  await app.waitForFunction(() => ready && cued);
  await app.evaluate(installPlaylist);
  await worker.evaluate(async watch => {
    const [tab] = await chrome.tabs.query({ url: watch });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'ISOLATED', func: () => {
      window.matchMedia = query => ({ matches: query === '(display-mode: standalone)' });
      document.dispatchEvent(new Event('yt-navigate-finish'));
    } });
  }, watch);
  const status = () => worker.evaluate(token => post('/status', { token }), token);
  await until(async () => (await status()).standalone, 'paused PWA');
  settings.homeTrack = { index: 1, watch: false };
  const tab = await browser.newPage();
  await tab.goto(musicURL);
  await tab.waitForFunction(() => ready && cued);
  await tab.evaluate(() => api.playVideo());
  await until(async () => (await status()).playlistConflict, 'different playing song');
  assert.equal((await status()).standalone, true);
  const send = (event, payload) => bridge.post('/__test/event', { token, event: {
    event, context: 'playlist-conflict', action: 'io.github.minjungw00.musicdeckbridge.playlist', payload,
  } }, { origin });
  await send('willAppear', { settings: { playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'List' } } });
  await send('keyDown');
  const result = await until(() => worker.evaluate(() => acknowledgments[0]), 'edit blocked');
  assert.equal(result.reason, 'player-changed');
  assert.deepEqual(await app.evaluate(() => [saveMenu.hidden, picker.hidden, presses]), [true, true, []]);
  if (playbackTracing) assert.equal(await worker.evaluate(() => browserChannel.lastFailure?.playlistStage), 'conflict');
});

test('returning to a song after two stale managed reloads cannot offer a second save', async t => {
  const { browser, worker, origin, page, list: initial, send, receipt } =
    await ordinaryPlaylistKeys(t, ['PL_first'], { confirmSave: false });
  await initial.close();
  await page.bringToFront();
  // Music accepts the click without a toast. Only a separate, fresh document
  // shows the saved song. The extension-owned tab keeps returning old rows.
  await browser.addInitScript(`if (location.search === '?list=PL_first') {
    document.addEventListener('DOMContentLoaded', () => {
      (${installPlaylistControls})();
      shelf.hidden = false;
      const present = localStorage.saved && !sessionStorage.original;
      if (!present) { shelf.replaceChildren(); shelf.data.contents = []; }
      document.body.insertAdjacentHTML('beforeend', '<ytmusic-responsive-header-renderer>' +
        '<span class="second-subtitle">' + (present ? '1 song' : '0 songs') + '</span></ytmusic-responsive-header-renderer>');
    });
  }`);
  await page.evaluate(() => rows[0].querySelector('button').addEventListener('click', () => { localStorage.saved = '1'; }));
  const settings = { playlistToggle: true, playlistManageTab: true,
    playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'Same title' } };
  await send('toggle', 'willAppear', { settings });
  await receipt('unknown');
  await send('toggle', 'keyDown');
  await receipt('unknown');
  const list = await until(() => browser.pages().find(tab => tab.url() === musicURL + 'playlist?list=PL_first'), 'managed tab');
  await list.waitForFunction(() => ready && cued);
  await list.evaluate(() => {
    sessionStorage.original = '1';
    document.dispatchEvent(new Event('yt-navigate-finish'));
  });
  await until(() => worker.evaluate(() => playlistUpdates.some(u => u.status === 'absent')), 'initial absence');
  await page.waitForTimeout(250);
  const change = async (direction, id) => {
    await page.evaluate(direction => {
      control(direction);
      api.playVideo();
      history.replaceState(null, '', '/watch?v=' + tracks[index]);
      document.dispatchEvent(new Event('yt-navigate-finish'));
    }, direction);
    await until(() => worker.evaluate(id => completedSync.id === id, id), 'song changed');
  };
  let reloads = 0;
  list.on('domcontentloaded', () => reloads++);
  await send('toggle', 'keyDown');
  await until(() => page.evaluate(() => !!localStorage.saved), 'save dispatched');
  await change('next', 'bbbbbbbbbbb');
  await receipt('requested');
  await until(() => reloads >= 2, 'both managed reloads');
  await list.waitForFunction(() => ready && cued);
  const copies = [];
  browser.on('page', tab => copies.push(tab));
  const beforeReturn = await worker.evaluate(() => acknowledgments.length);
  await change('prev', 'aaaaaaaaaaa');
  // This key only permits open-tab checks. Neither the automatic read nor
  // a second press may infer absence from the reloaded rows.
  const nextResult = index => until(() => worker.evaluate(i => acknowledgments[i], index), 'toggle result');
  assert.equal((await nextResult(beforeReturn)).playlist?.status, 'unknown');
  await send('toggle', 'keyDown');
  assert.equal((await nextResult(beforeReturn + 1)).playlist?.status, 'unknown');
  assert.equal(copies.length, 0);
  const { popupEvaluate: ui, close } = await toolbarPopup(browser, worker, origin);
  try {
    await until(() => ui('!document.getElementById("lists").disabled'), 'live player');
    await ui('document.getElementById("lists").click()');
    const status = await until(() => ui('document.querySelector(".membership")?.dataset.state')
      .then(s => ['present', 'absent'].includes(s) && s), 'verified membership');
    assert.equal(status, 'present');
    await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'present')),
      'fresh result sent to Deck');
  } finally { await close(); }
  assert.equal(reloads, 2);
  assert.equal(copies.length, 1);
  assert.ok(copies[0].isClosed());
  assert.deepEqual(await page.evaluate(() => presses), ['PL_first']);
  assert.deepEqual(await list.evaluate(() => [shelf.children.length, operations]), [0, []]);
  assert.equal(browser.pages().filter(tab => tab.url() === list.url()).length, 1);
});

test('opted-in playlist key opens only on press, restores once, and refreshes only its untouched list tab', async t => {
  const { browser, bridge, worker, token, watch, origin, settings } = await createRuntime(t);
  const source = await browser.newPage();
  await source.goto(watch);
  await source.waitForFunction(() => ready && cued);
  await source.evaluate(() => { api.playVideo(); document.dispatchEvent(new Event('yt-navigate-finish')); });
  await until(() => worker.evaluate(async token => (await post('/status', { token })).player?.playing, token), 'source');
  settings.homeTrack = { index: 1, watch: false };
  const url = musicURL + 'playlist?list=PL_first';
  const send = (event, payload) => bridge.post('/__test/event', { token, event: {
    event, context: 'managed', action: 'io.github.minjungw00.musicdeckbridge.playlist', payload,
  } }, { origin });
  let next = 0;
  const ack = async expected => {
    const result = await until(() => worker.evaluate(i => acknowledgments[i], next), 'receipt ' + next);
    next++;
    assert.equal(result.playlist?.status, expected, JSON.stringify(result));
    await new Promise(resolve => setTimeout(resolve, 220));
  };
  await send('willAppear', { settings: { playlistToggle: true, playlistManageTab: true, playlistRestoreWindow: true,
    playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'List' } } });
  await ack('unknown');
  assert.equal(browser.pages().some(page => page.url() === url), false);
  await send('keyDown');
  await ack('unknown');
  const list = await until(() => browser.pages().find(page => page.url() === url), 'new list tab');
  const expectPresent = async () => {
    await list.evaluate(() => document.dispatchEvent(new Event('yt-navigate-finish')));
    await until(() => worker.evaluate(() => playlistUpdates.some(u => u.id === 'PL_first' && u.status === 'present')),
      'fresh membership from the loaded list');
    await source.waitForTimeout(220);
    assert.deepEqual(await list.evaluate(() => operations), []);
  };
  const setup = async () => {
    await list.waitForFunction(() => ready && cued);
    await list.evaluate(installPlaylistControls);
    await list.evaluate(() => {
      shelf.hidden = false;
      document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
        <span class="second-subtitle">1 song</span></ytmusic-responsive-header-renderer>`);
    });
  };
  await setup();
  await expectPresent();
  await worker.evaluate(() => {
    const get = chrome.windows.get.bind(chrome.windows);
    const update = chrome.windows.update.bind(chrome.windows);
    globalThis.restores = [];
    chrome.windows.get = async () => ({ state: 'minimized' });
    chrome.windows.update = async (id, options) => {
      restores.push(options);
      chrome.windows.get = get;
      chrome.windows.update = update;
    };
  });
  const reloaded = list.waitForEvent('domcontentloaded', { timeout: 8000 });
  await send('keyDown');
  await Promise.all([ack('removed'), reloaded]);
  assert.deepEqual(await worker.evaluate(() => restores), [{ state: 'normal' }]);
  assert.equal(browser.pages().filter(page => page.url() === url).length, 1);
  // Simulate a first read that predates the removal. No new input may
  // be needed for recovery and a second write must never occur.
  const refreshed = list.waitForEvent('domcontentloaded', { timeout: 8000 });
  await setup();
  await send('sendToPlugin', { type: 'playlist-check', browser: 'chrome', id: 'PL_first' });
  await refreshed;
  await setup();
  await list.evaluate(() => {
    const item = { playlistItemData: { videoId: 'bbbbbbbbbbb', playlistSetVideoId: 'set-2' } };
    trackRow.querySelector('a').href = '/watch?v=bbbbbbbbbbb';
    trackRow.data = item;
    shelf.data.contents = [{ musicResponsiveListItemRenderer: item }];
  });
  await ack('absent');
  await worker.evaluate(() => { playlistUpdates.length = 0; });
  await list.reload();
  await setup();
  await list.bringToFront();
  await source.bringToFront();
  // The reloaded document has the same length but now contains this song.
  // Its observation must repaint the key before the only removal press.
  await expectPresent();
  await send('keyDown');
  await ack('removed');
  assert.deepEqual(await list.evaluate(() => operations), ['remove:set-1']);
  assert.equal(source.url(), watch);
});

test('a stalled row menu can temporarily select its tab only by opt-in and respects later user selection', async t => {
  const { browser, bridge, worker, token, watch, origin, settings } = await createRuntime(t);
  const source = await browser.newPage();
  await source.goto(watch);
  await source.waitForFunction(() => ready && cued);
  await source.evaluate(() => { api.playVideo(); document.dispatchEvent(new Event('yt-navigate-finish')); });
  await until(() => worker.evaluate(async token => (await post('/status', { token })).player?.playing, token), 'source');
  settings.homeTrack = { index: 1, watch: false };
  const url = musicURL + 'playlist?list=PL_first';
  const list = await browser.newPage();
  await list.goto(url);
  await list.waitForFunction(() => ready && cued);
  await list.evaluate(installPlaylistControls);
  await list.evaluate(() => {
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `<ytmusic-responsive-header-renderer>
      <span class="second-subtitle">1 song</span></ytmusic-responsive-header-renderer>`);
    openRow.onclick = () => { operations.push('menu'); };
  });
  const other = await browser.newPage();
  await source.bringToFront();
  const active = () => worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
  const original = await active();
  const target = await worker.evaluate(async url => (await chrome.tabs.query({ url }))[0].id, url);
  const send = (event, payload) => bridge.post('/__test/event', { token, event: {
    event, context: 'switch', action: 'io.github.minjungw00.musicdeckbridge.playlist', payload,
  } }, { origin });
  let next = 0;
  const ack = async () => {
    const result = await until(() => worker.evaluate(i => acknowledgments[i], next), 'receipt ' + next);
    next++;
    await new Promise(resolve => setTimeout(resolve, 220));
    return result;
  };
  const preset = { playlistToggle: true, playlistDestination: { browser: 'chrome', id: 'PL_first', name: 'List' } };
  await send('willAppear', { settings: preset });
  assert.equal((await ack()).playlist.status, 'present');
  await send('keyDown');
  await until(() => list.evaluate(() => operations.length), 'menu opened');
  await new Promise(resolve => setTimeout(resolve, 800));
  assert.equal(await active(), original);
  await list.evaluate(() => { removeMenu.hidden = false; edit.actions[0].setVideoId = 'wrong'; });
  assert.equal((await ack()).ok, false);
  await list.evaluate(() => { removeMenu.hidden = true; edit.actions[0].setVideoId = 'set-1'; });
  await send('willDisappear');
  await send('willAppear', { settings: { ...preset, playlistSwitchTab: true } });
  assert.equal((await ack()).playlist.status, 'present');
  await send('keyDown');
  await until(async () => await active() === target, 'temporary tab');
  await other.bringToFront();
  const chosen = await active();
  await list.evaluate(() => { removeMenu.hidden = false; });
  assert.equal((await ack()).ok, false);
  assert.equal(await active(), chosen);
  await list.evaluate(() => { removeMenu.hidden = true; });
  await source.bringToFront();
  // Wait for the failure badge to expire and the key to repaint the
  // automatic membership check. A manual receipt alone isn't a frame.
  assert.equal((await ack()).playlist.status, 'present');
  const selected = () => worker.evaluate(async token => (await post('/status', { token })).player, token);
  await source.evaluate(() => { api.pauseVideo(); document.dispatchEvent(new Event('yt-navigate-finish')); });
  await until(async () => {
    const player = await selected();
    return player?.id === String(original) && !player.playing;
  }, 'paused source');
  await send('keyDown');
  await until(async () => await active() === target, 'second temporary tab');
  // Both tabs are paused. Publishing foreground observations while the
  // menu is stalled must not hand selection to the helper tab.
  await list.evaluate(() => document.dispatchEvent(new Event('yt-navigate-finish')));
  await new Promise(resolve => setTimeout(resolve, 1100));
  assert.equal((await selected()).id, String(original));
  await list.evaluate(() => { removeMenu.hidden = false; });
  assert.equal((await ack()).playlist.status, 'removed');
  assert.equal(await active(), original);
  assert.deepEqual(await list.evaluate(() => operations), ['menu', 'menu', 'menu', 'remove:set-1']);
});

test('a paired toggle scans the open playlist afresh and edits only the selected song across tabs', async t => {
  const { browser, bridge, worker, token, watch, origin, settings } = await createRuntime(t);
  const source = await browser.newPage();
  await source.goto(watch);
  await source.waitForFunction(() => ready && cued);
  await source.evaluate(installPlaylist);
  await source.evaluate(() => {
    const layout = document.createElement('ytmusic-app-layout');
    document.body.append(layout);
    layout.append(actionsMenu.closest('ytmusic-player-bar'));
    actionsMenu.addEventListener('click', () => {
      layout.inert = true;
      // Keep the popup open across the regular 800 ms player publication.
      saveItem.hidden = true;
      setTimeout(() => { saveItem.hidden = false; }, 1050);
    });
    picker.addEventListener('click', () => { layout.inert = false; });
    api.playVideo();
    document.dispatchEvent(new Event('yt-navigate-finish'));
    rows[0].querySelector('button').addEventListener('click', () => {
      document.body.insertAdjacentHTML('beforeend', `
        <yt-notification-action-renderer><tp-yt-paper-toast class="paper-toast-open">
          <span id="text">Saved to Same title</span>
        </tp-yt-paper-toast></yt-notification-action-renderer>`);
    });
  });
  await until(() => worker.evaluate(async token => {
    const player = (await post('/status', { token })).player;
    return player?.playing && player.trackEpoch;
  }, token), 'playing source');
  settings.homeTrack = { index: 1, watch: false };
  const url = musicURL + 'playlist?list=PL_first';
  const created = browser.waitForEvent('page');
  const tab = await worker.evaluate(async url => (await chrome.tabs.create({ url, active: false })).id, url);
  const list = await created;
  await list.waitForURL(url);
  await list.waitForFunction(() => ready && cued);
  await list.evaluate(installPlaylistControls);
  await list.evaluate(() => {
    shelf.hidden = false;
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-responsive-header-renderer><span class="second-subtitle" id="count">1 song</span></ytmusic-responsive-header-renderer>`);
    const row = document.getElementById('trackRow');
    window.populate = (ids, total = ids.length) => {
      shelf.replaceChildren();
      if (ids.length) shelf.append(row);
      count.textContent = total + ' songs';
      shelf.data.contents = ids.map((videoId, index) => {
        const item = index ? document.createElement('ytmusic-responsive-list-item-renderer') : row;
        if (index) { item.textContent = 'Another song'; shelf.append(item); }
        else item.querySelector('a').href = '/watch?v=' + videoId;
        item.data = { playlistItemData: { videoId, playlistSetVideoId: 'set-' + (index + 1) } };
        return { musicResponsiveListItemRenderer: structuredClone(item.data) };
      });
    };
    const layout = document.createElement('ytmusic-app-layout');
    document.body.append(layout);
    layout.append(count.parentElement, shelf);
    openRow.addEventListener('click', () => { layout.inert = true; });
    removeItem.addEventListener('click', () => { layout.inert = false; });
    populate(['aaaaaaaaaaa']);
  });
  const send = (event, payload) => bridge.post('/__test/event', { token, event: {
    event, context: 'toggle-list', action: 'io.github.minjungw00.musicdeckbridge.playlist', payload,
  } }, { origin });
  let next = 0;
  const ack = async () => {
    const result = await until(() => worker.evaluate(i => acknowledgments[i], next), 'receipt ' + next);
    next++;
    // The worker records the ACK before the plugin's 120 ms paint cycle.
    await new Promise(resolve => setTimeout(resolve, 220));
    return result;
  };
  const playlistDestination = { browser: 'chrome', id: 'PL_first', name: 'Same title' };
  await send('willAppear', { settings: { playlistAutoCheck: true, playlistDestination } });
  assert.equal((await ack()).playlist?.status, 'present');
  await send('keyDown');
  assert.equal((await ack()).playlist?.status, 'exists');
  await list.evaluate(() => populate(['aaaaaaaaaaa'], 100));
  await send('keyDown');
  assert.equal((await ack()).playlist?.status, 'exists');
  assert.deepEqual(await source.evaluate(() => [presses, saveMenu.hidden, picker.hidden]), [[], true, true]);
  await list.evaluate(() => populate(['aaaaaaaaaaa']));
  await send('willDisappear');
  await send('willAppear', { settings: { playlistToggle: true, playlistDestination } });
  assert.equal((await ack()).playlist?.status, 'present');
  await list.evaluate(() => { openRow.disabled = true; });
  await send('keyDown');
  assert.equal((await ack()).reason, 'player-rejected');
  await list.evaluate(() => { openRow.disabled = false; });
  const press = async expected => {
    await send('keyDown');
    const result = await ack();
    assert.equal(result.playlist?.status, expected, JSON.stringify(result));
  };
  await list.evaluate(() => populate(['aaaaaaaaaaa', 'aaaaaaaaaaa']));
  await press('duplicate');
  await list.evaluate(() => populate(['aaaaaaaaaaa'], 2));
  await send('keyDown');
  assert.deepEqual((await ack()).playlist, { status: 'unknown', partialMatch: true });
  await send('sendToPlugin', { type: 'playlist-check', browser: 'chrome', id: 'PL_first' });
  assert.deepEqual((await ack()).playlist, { status: 'unknown', partialMatch: true });
  await list.evaluate(() => populate(['aaaaaaaaaaa', 'aaaaaaaaaaa'], 3));
  await press('duplicate');
  assert.deepEqual(await list.evaluate(() => operations), []);
  assert.deepEqual(await source.evaluate(() => presses), []);
  await list.evaluate(() => populate([]));
  await press('absent'); // Unknown becomes a plus, without adding.
  await list.evaluate(() => populate(['aaaaaaaaaaa']));
  await press('present'); // The plus must not remove a newly added song.
  assert.deepEqual(await list.evaluate(() => operations), []);
  await list.evaluate(() => populate(['bbbbbbbbbbb']));
  await press('absent'); // A stale check must not add it back either.
  assert.deepEqual(await source.evaluate(() => presses), []);
  await worker.evaluate(() => {
    const get = chrome.windows.get.bind(chrome.windows);
    globalThis.minimizedChecks = 0;
    chrome.windows.get = async id => {
      minimizedChecks++;
      if (minimizedChecks <= 2) return { state: 'minimized' };
      chrome.windows.get = get;
      return get(id);
    };
  });
  await send('keyDown');
  await until(() => worker.evaluate(() => minimizedChecks > 0), 'waiting for restore');
  assert.equal(await source.evaluate(() => saveMenu.hidden && picker.hidden && !presses.length), true);
  const restored = await ack();
  assert.equal(restored.playlist?.status, 'saved', JSON.stringify(restored));
  assert.equal(await worker.evaluate(() => minimizedChecks), 3);
  await press('unknown'); // The other tab still shows the pre-save list.
  await list.evaluate(() => populate(['aaaaaaaaaaa']));
  await press('present');
  await press('removed');
  await press('unknown');
  assert.deepEqual(await source.evaluate(() => [presses, location.href, playing]), [['PL_first'], watch, true]);
  assert.deepEqual(await list.evaluate(() => [operations, location.href, api.getVideoData().video_id]),
    [['remove:set-1'], url, 'bbbbbbbbbbb']);
  assert.equal(await worker.evaluate(async tab => (await chrome.tabs.get(tab)).active, tab), false);
  await list.evaluate(() => populate(['bbbbbbbbbbb']));
  await send('sendToPlugin', { type: 'playlist-check', browser: 'chrome', id: 'PL_first' });
  assert.equal((await ack()).playlist?.status, 'absent');
  // The menu opens for the right row, then the loaded list becomes partial.
  await list.evaluate(() => {
    populate(['aaaaaaaaaaa']);
    openRow.addEventListener('click', () => { count.textContent = '2 songs'; });
  });
  await press('present');
  await send('keyDown');
  assert.equal((await ack()).ok, false);
  assert.deepEqual(await list.evaluate(() => operations), ['remove:set-1']);
  await list.close();
  await press('unknown');
  assert.deepEqual(await source.evaluate(() => presses), ['PL_first']);
});
