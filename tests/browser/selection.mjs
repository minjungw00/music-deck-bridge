import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuntime, musicURL, until } from '../helpers/browser-runtime.mjs';

test('the popup reopens a paused watch track and waits for a delayed title', async t => {
  const { browser, worker, watch, readSavedTrack, settings } = await createRuntime(t);
  const restored = await browser.newPage();
  await restored.goto(watch);
  await until(() => worker.evaluate(async () => (await chrome.storage.local.get('lastTrack')).lastTrack?.trackId === 'aaaaaaaaaaa'),
    'Chrome saves a restored selection before playback');
  await until(async () => (await readSavedTrack())?.trackId === 'aaaaaaaaaaa',
    'bridge saves a restored selection before playback');
  assert.equal(await restored.evaluate(() => playing), false);
  await restored.close();
  assert.equal((await worker.evaluate(() => localPlayer.check())).savedPlayer?.key, 'aaaaaaaaaaa');
  assert.deepEqual(await worker.evaluate(() => localPlayer.savedControl({ command: 'toggle', trackKey: 'aaaaaaaaaaa' })), { ok: true });
  const reopened = await until(() => browser.pages().find(page => page.url() === watch), 'reopened saved track');
  assert.equal(await reopened.evaluate(() => playing), true);
  await reopened.close();
  settings.delayedTitle = true;
  const restoring = worker.evaluate(() => localPlayer.savedControl({ command: 'mute', trackKey: 'aaaaaaaaaaa' }));
  const waiting = await until(() => browser.pages().find(page => page.url() === watch), 'delayed title tab');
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

test('closing during the final player read blocks stale and refreshed popup ratings', async t => {
  const { browser, worker, watch, readSavedTrack } = await createRuntime(t);
  // Hold one real MAIN read until Chromium has retired its tab. A matching
  // title and stale watch URL must not leave a clickable saved rating.
  const closingPage = await browser.newPage();
  await closingPage.goto(watch);
  await until(async () => (await readSavedTrack())?.trackId === 'aaaaaaaaaaa' &&
    await worker.evaluate(async () => MusicDeckTrackIdentity.restorableTrackId(await lastPlayer.get()) === 'aaaaaaaaaaa'),
  'both stores confirmed the original selection');
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'https://music.youtube.com/*' });
    const original = chrome.scripting.executeScript;
    chrome.scripting.executeScript = async options => {
      if (options.target.tabId === tab.id && options.world === 'MAIN' && options.args?.[0] === 'state') {
        chrome.scripting.executeScript = original;
        await new Promise(resolve => {
          function removed(id) {
            if (id !== tab.id) return;
            chrome.tabs.onRemoved.removeListener(removed);
            delete globalThis.readHeld;
            resolve();
          }
          chrome.tabs.onRemoved.addListener(removed);
          globalThis.readHeld = true;
        });
      }
      return original.call(chrome.scripting, options);
    };
  });
  await until(() => worker.evaluate(() => globalThis.readHeld), 'last player read started');
  assert.equal(await closingPage.evaluate(() => { index = 1; return api.getVideoData().video_id; }), 'bbbbbbbbbbb');
  await closingPage.close();
  await until(async () => (await readSavedTrack())?.displayOnly, 'bridge withdrew the interrupted track');
  const interruptedSaved = await worker.evaluate(async () => (await localPlayer.check()).savedPlayer);
  assert.equal(interruptedSaved.displayOnly, true);
  assert.equal(interruptedSaved.trackId, '');
  await until(() => worker.evaluate(async () => (await chrome.storage.local.get('lastTrack')).lastTrack.displayOnly),
    'the popup persisted the interrupted selection for display only');
  for (const [trackKey, reason] of [['aaaaaaaaaaa', 'player-changed'], [interruptedSaved.key, 'player-not-ready']]) {
    const result = await worker.evaluate(trackKey => localPlayer.savedControl({ command: 'like', trackKey }), trackKey);
    assert.deepEqual(result, { ok: false, reason });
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
