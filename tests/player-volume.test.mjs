import test from 'node:test';
import assert from 'node:assert/strict';
import { playerHarness } from './helpers/player.mjs';

for (const compact of [false, true]) {
  test(`site ${compact ? 'compact' : 'desktop'} volume controls accept exact 1–5 point steps and clamp at limits`, async () => {
    const player = playerHarness({ compact });
    for (const amount of [1, 2, 3, 4, 5, 100, -100, 4]) {
      assert.equal((await player.send({ type: 'player-volume', command: 'volume_delta', amount })).ok, true);
    }
    assert.deepEqual(player.state.changes, [51, 53, 56, 60, 65, 100, 0, 4]);
    assert.equal(player.state.savedVolume, 4);
    assert.equal(player.audio.volume, 0.04 ** 2);
    assert.equal(player.audio.muted, false);
    assert.ok(player.sliders.every(slider => slider.value === 4));
    assert.ok(player.scriptCalls.every(call => call.world === 'MAIN' && call.target.tabId === 55 && call.target.frameIds[0] === 0));
  });
}

test('mute uses the site button and restores its remembered volume', async () => {
  const player = playerHarness();
  await player.send({ type: 'player-volume', command: 'mute' });
  assert.equal(player.audio.muted, true);
  assert.equal(player.sliders[0].value, 0);
  await player.send({ type: 'player-volume', command: 'mute' });
  assert.equal(player.audio.muted, false);
  assert.equal(player.sliders[0].value, 50);
  assert.equal(player.state.muteClicks, 2);
  assert.ok(player.scriptCalls.every(call => call.args.length === 1 && call.args[0].amount === 0));
});

test('volume control rejects unrelated senders and invalid commands without executing page code', async () => {
  const player = playerHarness();
  const command = { type: 'player-volume', command: 'volume_delta', amount: 4 };
  for (const sender of [{}, { tab: { id: 55 }, frameId: 1, url: 'https://music.youtube.com/' },
    { tab: { id: 55 }, frameId: 0, url: 'https://untrusted.test/' }]) {
    assert.equal((await player.send(command, sender)).ok, false);
  }
  for (const invalid of [{ ...command, amount: NaN }, { ...command, amount: '4' }, { ...command, command: 'eval' }]) {
    assert.equal((await player.send(invalid)).ok, false);
  }
  assert.equal(player.scriptCalls.length, 0);
});

test('the worker rejects valid commands sent through the wrong player message', async () => {
  const player = playerHarness();
  for (const [type, commands] of [
    ['player-playback', ['volume_set', 'volume_delta', 'mute', 'like', 'open', 'result']],
    ['player-rating', ['play', 'toggle', 'volume_set', 'open', 'result']],
    ['player-volume', ['play', 'toggle', 'prev', 'next', 'repeat', 'shuffle', 'dislike']],
  ]) {
    for (const command of commands) {
      const response = await player.send({ type, command, amount: 10, trackId: 'aaaaaaaaaaa', rating: 'LIKE' });
      assert.equal(response.ok, false, command);
    }
  }
  assert.equal(player.scriptCalls.length, 0);
});

test('unavailable site controls leave audio unchanged', async () => {
  const player = playerHarness({ available: false });
  assert.equal((await player.send({ type: 'player-volume', command: 'volume_delta', amount: 4 })).ok, false);
  assert.equal(player.audio.volume, 0.25);
  assert.equal(player.state.savedVolume, 50);
});

test('absolute volume accepts zero and endpoints without accumulating deltas', async () => {
  const player = playerHarness();
  for (const amount of [85, 0, 100, 42]) {
    assert.equal((await player.send({ type: 'player-volume', command: 'volume_set', amount })).ok, true);
  }
  assert.deepEqual(player.state.changes, [85, 0, 100, 42]);
  for (const amount of [-1, 101, 0.5, '50']) {
    assert.equal((await player.send({ type: 'player-volume', command: 'volume_set', amount })).ok, false);
  }
});

test('MAIN playback and volume target the sending document when Chrome identifies it', async () => {
  const player = playerHarness();
  const sender = { tab: { id: 55 }, frameId: 0, url: 'https://music.youtube.com/', documentId: 'original' };
  await player.send({ type: 'player-volume', command: 'mute' }, sender);
  await player.send({ type: 'player-playback', command: 'toggle' }, sender);
  assert.equal(player.scriptCalls.length, 2);
  for (const call of player.scriptCalls) assert.deepEqual([...call.target.documentIds], ['original']);
});

// Observed in Music: the player retains gain 7 across mute, but renders 25
// when unmuting a slider previously set to 26 or 27.
// Use the same elapsed clock for slider timers and synthetic deadlines.
// The explicit clock-step tests inject their own wall clock below.
const sliderClock = { now: () => performance.timeOrigin + performance.now() };
function roundedPlayer(options) {
  const p = playerHarness({ date: sliderClock, ...options });
  const gain = n => n <= 25 ? 6 : n <= 27 ? 7 : n <= 30 ? 8 : 9;
  let media = Object.assign(new EventTarget(), p.audio, { volume: 0.07 });
  const api = { isMuted: () => media.muted, getVolume: () => Math.round(media.volume * 100),
    getVideoData: () => ({ video_id: 'aaaaaaaaaaa' }) };
  p.setDocument({ querySelector: selector => selector === '#movie_player' ? api : null,
    querySelectorAll: selector => selector === 'video, audio' ? [media] : [] });
  const display = value => { for (const s of p.sliders) s._value = value; };
  display(27);
  const slider = p.sliders[0];
  for (const item of p.sliders) {
    item.dispatchEvent = event => {
      assert.equal(event.type, 'change');
      assert.ok(item.getClientRects().length, 'only the active slider should receive a change');
      p.state.changes.push(item.value);
      media.volume = gain(item.value) / 100;
      display(item.value);
    };
  }
  p.button.click = () => {
    p.state.muteClicks++;
    media.muted = !media.muted;
    display(media.muted ? 0 : 25);
    media.dispatchEvent(new Event('volumechange'));
  };
  const send = async (command = 'mute', amount) => {
    const result = await p.send({ type: 'player-volume', command, amount });
    assert.equal(result.ok, true);
  };
  return { ...p, send, request: p.send, slider, api, display, get media() { return media; },
    replace() { media = Object.assign(new EventTarget(), media); } };
}

test('unmute restores the exact slider before the next relative adjustment', async () => {
  const p = roundedPlayer();
  await p.send();
  assert.equal(p.slider.value, 0);
  await p.send();
  assert.equal(p.slider.value, 27);
  assert.equal(p.media.volume, 0.07);
  await p.send('volume_delta', 4);
  assert.deepEqual(p.state.changes, [27, 31]);
  assert.equal(p.media.volume, 0.09);
  assert.equal(p.state.muteClicks, 2);
});

for (const [command, amount] of [['volume_delta', 4], ['volume_set', 31]]) {
  test(`${command} rejects an unexpected mute or delayed rollback without replaying input`, async () => {
    for (const mode of ['muted', 'api-muted', 'late mute', 'late revert']) {
      const p = roundedPlayer();
      const change = p.slider.dispatchEvent;
      p.slider.dispatchEvent = event => {
        change(event);
        if (mode === 'muted') p.media.muted = true;
        if (mode === 'api-muted') p.api.isMuted = () => true;
        if (mode === 'late mute') setTimeout(() => { p.media.muted = true; p.display(0); }, 48);
        if (mode === 'late revert') setTimeout(() => p.display(27), 85);
      };
      const result = await p.request({ type: 'player-volume', command, amount });
      assert.equal(result.ok, false, mode);
      assert.deepEqual(p.state.changes, [31]);
      assert.equal(p.state.muteClicks, 0);
    }
  });

  test(`${command} requires confirmation from the active slider without repeating input`, async () => {
    for (const mode of ['revert', 'deferred revert', 'ignored', 'unavailable', 'wrong layout', 'delayed']) {
      const p = roundedPlayer();
      let changes = 0;
      let reported = 27;
      p.slider.getAttribute = name => name === 'aria-valuenow' ? String(reported) : null;
      p.slider.dispatchEvent = () => {
        changes++;
        if (mode === 'revert') p.display(27);
        if (mode === 'deferred revert') {
          reported = 31;
          setTimeout(() => { reported = 27; p.display(27); }, 10);
        }
        if (mode === 'unavailable') p.slider.disabled = true;
        if (mode === 'wrong layout') {
          p.slider.getClientRects = () => [];
          p.sliders[1].getClientRects = () => [{}];
        }
        if (mode === 'delayed') setTimeout(() => { reported = 31; }, 45);
      };
      const result = await p.request({ type: 'player-volume', command, amount });
      assert.equal(result.ok, mode === 'delayed', mode);
      assert.equal(changes, 1, mode);
      if (result.ok) assert.equal(reported, 31);
    }
  });
}

test('a rejected slider assignment cannot become the base of the next relative step', async () => {
  const p = roundedPlayer();
  let reported = 27;
  p.slider.getAttribute = name => name === 'aria-valuenow' ? String(reported) : null;
  p.slider.dispatchEvent = () => {};
  const failed = await p.request({ type: 'player-volume', command: 'volume_set', amount: 50 });
  assert.equal(failed.ok, false);
  p.slider.dispatchEvent = () => { reported = p.slider.value; };
  await p.send('volume_delta', 4);
  assert.equal(reported, 31);
});

test('an unconfirmed assignment cannot become the remembered pre-mute percentage', async () => {
  const p = roundedPlayer();
  let reported = 27;
  p.slider.getAttribute = name => name === 'aria-valuenow' ? String(reported) : null;
  const change = p.slider.dispatchEvent;
  p.slider.dispatchEvent = () => {};
  assert.equal((await p.request({ type: 'player-volume', command: 'volume_set', amount: 90 })).ok, false);
  p.slider.dispatchEvent = event => { change(event); reported = p.slider.value; };
  await p.send();
  await p.send();
  assert.equal(reported, 27);
  assert.equal(p.media.volume, 0.07);
});

test('unmute cannot claim restoration when only the written property changed', async () => {
  const p = roundedPlayer();
  let reported = 27;
  p.slider.getAttribute = name => name === 'aria-valuenow' ? String(reported) : null;
  await p.send();
  reported = 25;
  p.slider.dispatchEvent = () => {};
  const result = await p.request({ type: 'player-volume', command: 'mute', dispatchBy: sliderClock.now() + 160 });
  assert.equal(result.ok, false);
  assert.equal(p.media.muted, false);
  assert.equal(p.state.muteClicks, 2);
});

for (const compact of [true, false]) {
  test(`unmute reselects the ${compact ? 'compact' : 'desktop'} slider after a layout change`, async () => {
    const p = roundedPlayer();
    const [desktop, menu] = p.sliders;
    let expanded = !compact;
    desktop.getClientRects = () => expanded ? [] : [{}];
    menu.getClientRects = () => expanded ? [{}] : [];
    await p.send();
    expanded = compact;
    await p.send();
    await p.send('volume_delta', 4);
    assert.deepEqual(p.state.changes, [27, 31]);
  });
}

test('restore waits for a delayed site unmute without clicking twice', async () => {
  const p = roundedPlayer();
  await p.send();
  const click = p.button.click;
  p.button.click = () => setTimeout(click, 30);
  await p.send();
  assert.equal(p.slider.value, 27);
  assert.equal(p.state.muteClicks, 2);
});

for (const [command, amount] of [['volume_delta', 4], ['volume_set', 31]]) {
  test(`a rejected ${command} while muted preserves the original level only for an unchanged player`, async () => {
    for (const mode of ['ignored', 'gain', 'manual', 'track', 'accepted']) {
      const p = roundedPlayer();
      await p.send();
      const change = p.slider.dispatchEvent;
      p.slider.dispatchEvent = () => {
        p.display(mode === 'accepted' ? p.slider.value : 0);
        if (mode === 'gain') p.media.volume = 0.09;
        if (mode === 'manual') p.slider.dispatchInput();
        if (mode === 'track') p.api.getVideoData = () => ({ video_id: 'bbbbbbbbbbb' });
      };
      const result = await p.request({ type: 'player-volume', command, amount });
      assert.equal(result.ok, mode === 'accepted');
      p.slider.dispatchEvent = change;
      await p.send();
      assert.equal(p.slider.value, mode === 'ignored' ? 27 : 25, mode);
      assert.equal(p.state.muteClicks, 2);
    }
  });
}

for (const [command, amount] of [['volume_delta', -4], ['volume_set', 0]]) {
  test(`${command} at the muted lower bound keeps the exact level without writing zero`, async () => {
    const p = roundedPlayer();
    await p.send();
    const change = p.slider.dispatchEvent;
    let writes = 0;
    p.slider.dispatchEvent = () => { writes++; };
    await p.send(command, amount);
    assert.equal(p.media.muted, true);
    assert.equal(p.api.getVolume(), 7);
    p.slider.dispatchEvent = change;
    await p.send();
    assert.equal(p.slider.value, 27);
    assert.equal(writes, 0);
  });
}

const volumeRequest = (p, command, amount, budget = 250) =>
  p.request({ type: 'player-volume', command, amount, dispatchBy: sliderClock.now() + budget });

test('a deliberate step from mute still starts at zero', async () => {
  const p = roundedPlayer();
  await p.send();
  await p.send('volume_delta', 4);
  assert.deepEqual(p.state.changes, [4]);
});

for (const cause of ['disabled', 'hidden', 'conflicting API']) {
  test(`a pre-click unmute rejection (${cause}) protects the level until explicit retry`, async () => {
    const p = roundedPlayer();
    await p.send();
    const isMuted = p.api.isMuted;
    if (cause === 'conflicting API') p.api.isMuted = () => false;
    else p.button[cause] = true;
    const rejected = await p.request({ type: 'player-volume', command: 'mute', trace: true });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.reason, 'player-not-ready');
    assert.equal(rejected.diagnostic.button, cause === 'conflicting API' ? 'missing' : cause);
    assert.notEqual(rejected.retry, true);
    assert.equal(rejected.trace.action, 'blocked');
    assert.equal(p.state.muteClicks, 1);
    p.api.isMuted = isMuted;
    p.button.disabled = p.button.hidden = false;
    for (const amount of [4, -4, 1]) assert.equal((await volumeRequest(p, 'volume_delta', amount)).ok, false);
    assert.deepEqual(p.state.changes, []);
    await p.send();
    await p.send('volume_delta', 4);
    assert.deepEqual(p.state.changes, [27, 31]);
    assert.equal(p.state.muteClicks, 2);
  });
}

test('a pre-click failure also protects a site mute without granting permission to restore a level', async () => {
  const p = roundedPlayer();
  p.button.click();
  p.button.disabled = true;
  assert.equal((await volumeRequest(p, 'mute')).ok, false);
  p.button.disabled = false;
  assert.equal((await volumeRequest(p, 'volume_delta', 4)).ok, false);
  await p.send();
  assert.equal(p.slider.value, 25);
  assert.deepEqual(p.state.changes, []);
});

test('rejecting mute on an unmuted player does not block a later deliberate muted step', async () => {
  const p = roundedPlayer();
  p.button.disabled = true;
  const initial = await volumeRequest(p, 'mute');
  assert.equal(initial.ok, false);
  assert.equal(initial.retry, true);
  p.button.disabled = false;
  p.button.click();
  await p.send('volume_delta', 4);
  assert.deepEqual(p.state.changes, [4]);
});

test('a genuine zero and deliberate muted steps on a new selection remain adjustable', async () => {
  const zero = playerHarness();
  zero.setSiteVolume(0);
  zero.audio.muted = false;
  assert.equal((await zero.send({ type: 'player-volume', command: 'volume_delta', amount: 4 })).ok, true);
  assert.deepEqual(zero.state.changes, [4]);
  for (const reset of ['manual', 'track', 'source', 'media']) {
    const p = roundedPlayer();
    await p.send();
    p.button.click = () => {};
    assert.equal((await volumeRequest(p, 'mute', 0, 80)).ok, false);
    if (reset === 'manual') p.slider.dispatchInput();
    if (reset === 'track') p.api.getVideoData = () => ({ video_id: 'bbbbbbbbbbb' });
    if (reset === 'source') p.media.currentSrc = 'fixture://other';
    if (reset === 'media') p.replace();
    await p.send('volume_delta', 4);
    assert.deepEqual(p.state.changes, [4], reset);
  }
});

test('an ignored unmute protects the same mute across a dial burst until explicit retry', async () => {
  for (const complete of [true, false]) {
    const p = roundedPlayer();
    if (!complete) p.api.getVideoData = () => ({});
    await p.send();
    const click = p.button.click;
    p.button.click = () => {};
    assert.equal((await volumeRequest(p, 'mute', 0, 80)).ok, false);
    for (const amount of [4, -4, 2]) assert.equal((await volumeRequest(p, 'volume_delta', amount)).ok, false);
    assert.deepEqual(p.state.changes, []);
    p.button.click = click;
    await p.send();
    await p.send('volume_delta', 4);
    assert.equal(p.slider.value, complete ? 31 : 29);
  }
});

test('a site rollback during unmute cannot release a step from zero or reuse the interrupted correction', async () => {
  for (const mode of ['same level', 'changed level', 'missing track']) {
    const p = roundedPlayer();
    if (mode === 'missing track') p.api.getVideoData = () => ({});
    await p.send();
    const click = p.button.click;
    p.button.click = () => {
      click();
      setTimeout(() => {
        if (mode === 'changed level') p.media.volume = 0.12;
        click();
      }, 45);
    };
    assert.equal((await volumeRequest(p, 'mute', 0)).ok, false);
    assert.equal(p.media.muted, true);
    assert.equal((await volumeRequest(p, 'volume_delta', 4)).ok, false);
    assert.deepEqual(p.state.changes, mode === 'missing track' ? [] : [27]);
    p.button.click = click;
    await p.send();
    assert.equal(p.slider.value, 25);
    await p.send('volume_delta', 4);
    assert.equal(p.slider.value, 29);
  }
});

test('unmute never releases a zero slider hiding positive gain, even without a usable snapshot', async () => {
  for (const phase of ['before mute', 'before unmute', 'after click', 'complete']) {
    const p = roundedPlayer();
    const loseTrack = () => { p.api.getVideoData = () => ({}); };
    if (phase === 'before mute') loseTrack();
    await p.send();
    if (phase === 'before unmute') loseTrack();
    p.button.click = () => {
      if (phase === 'after click') loseTrack();
      p.media.muted = false;
    };
    assert.equal((await volumeRequest(p, 'mute', 0, 90)).ok, false, phase);
    for (const amount of [4, -4]) assert.equal((await volumeRequest(p, 'volume_delta', amount)).ok, false, phase);
    assert.deepEqual(p.state.changes, []);
    p.display(27);
    await p.send('volume_delta', 4);
    assert.deepEqual(p.state.changes, [31]);
  }
});

test('unmute without metadata waits for a consistent rendered level and never writes an inferred gain', async () => {
  const p = roundedPlayer();
  p.api.getVideoData = () => ({});
  await p.send();
  let published = 0;
  p.slider.getAttribute = () => String(published);
  p.button.click = () => {
    p.media.muted = false;
    p.display(25);
    setTimeout(() => { published = 25; }, 65);
  };
  await p.send();
  assert.equal(published, 25);
  assert.deepEqual(p.state.changes, []);
});

test('a concurrent relative step cannot cancel unmute, an explicit set can recover a failed one', async () => {
  const p = roundedPlayer();
  await p.send();
  const click = p.button.click;
  p.button.click = () => setTimeout(click, 65);
  const unmute = p.send();
  assert.equal((await volumeRequest(p, 'volume_delta', 4)).ok, false);
  await unmute;
  assert.deepEqual(p.state.changes, [27]);
  p.button.click = click;
  await p.send();
  p.button.click = () => {};
  assert.equal((await volumeRequest(p, 'mute', 0, 80)).ok, false);
  await p.send('volume_set', 36);
  await p.send('volume_delta', 4);
  assert.deepEqual(p.state.changes, [27, 36, 40]);
});

test('a failed unmute preserves the exact level for a later explicit retry only', async () => {
  for (const intervening of ['none', 'input', 'track', 'gain', 'manual cycle']) {
    const p = roundedPlayer();
    await p.send();
    const click = p.button.click;
    p.button.click = () => { p.state.muteClicks++; };
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await p.request({ type: 'player-volume', command: 'mute', dispatchBy: sliderClock.now() + 80 });
      assert.equal(result.ok, false);
      assert.equal(p.media.muted, true);
      assert.equal(p.state.muteClicks, 2 + attempt);
    }
    p.button.click = click;
    if (intervening === 'input') p.slider.dispatchInput();
    if (intervening === 'track') p.api.getVideoData = () => ({ video_id: 'bbbbbbbbbbb' });
    if (intervening === 'gain') p.media.volume = 0.12;
    if (intervening === 'manual cycle') { click(); click(); }
    await p.send();
    assert.equal(p.slider.value, intervening === 'none' ? 27 : 25, intervening);
    await p.send('volume_delta', 4);
    assert.equal(p.slider.value, intervening === 'none' ? 31 : 29, intervening);
  }
});

test('restore waits for a late slider render on a replacement control', async () => {
  const p = roundedPlayer();
  await p.send();
  p.button.click = () => {
    p.state.muteClicks++;
    p.media.muted = false;
    p.sliders.length = 0;
    setTimeout(() => {
      p.sliders.push({ ...p.slider, value: 25, dispatchEvent() { p.state.changes.push(this.value); } });
    }, 420);
  };
  await p.send();
  await p.send('volume_delta', 4);
  assert.deepEqual(p.state.changes, [27, 31]);
  assert.equal(p.state.muteClicks, 2);
});

for (const delay of [80, 250, 420]) {
  test(`a second rounded render at ${delay} ms settles before the next step`, async () => {
    const p = roundedPlayer();
    await p.send();
    const change = p.slider.dispatchEvent;
    let rendered = false;
    p.slider.dispatchEvent = event => {
      change(event);
      if (p.state.changes.length === 1) setTimeout(() => { rendered = true; p.display(25); }, delay);
    };
    await p.send();
    assert.equal(rendered, true, 'unmute released the queued step before the delayed render');
    await p.send('volume_delta', 4);
    assert.deepEqual(p.state.changes, [27, 27, 31]);
    assert.equal(p.state.muteClicks, 2);
  });
}

test('a late slider and a second rounding settle before the next dial step', async () => {
  const p = roundedPlayer();
  await p.send();
  p.button.click = () => {
    p.state.muteClicks++;
    p.media.muted = false;
    setTimeout(() => p.display(25), 590);
  };
  const change = p.slider.dispatchEvent;
  p.slider.dispatchEvent = event => {
    change(event);
    if (p.state.changes.length === 1) setTimeout(() => p.display(25), 250);
  };
  const result = await p.request({ type: 'player-volume', command: 'mute', dispatchBy: sliderClock.now() + 1000 });
  assert.equal(result.ok, true);
  await p.send('volume_delta', 4);
  assert.deepEqual(p.state.changes, [27, 27, 31]);
  assert.equal(p.slider.value, 31);
  assert.equal(p.state.muteClicks, 2);
});

test('late changes from a user or another song cannot trigger a second correction', async () => {
  for (const cause of ['input', 'track', 'gain', 'unrelated value', 'bridge']) {
    const p = roundedPlayer();
    await p.send();
    const unmute = p.request({ type: 'player-volume', command: 'mute' });
    await new Promise(resolve => setTimeout(resolve, 220));
    if (cause === 'input') p.slider.dispatchInput();
    if (cause === 'track') p.api.getVideoData = () => ({ video_id: 'bbbbbbbbbbb' });
    if (cause === 'gain') p.media.volume = 0.12;
    if (cause === 'bridge') await p.send('volume_set', 26);
    else p.display(cause === 'unrelated value' ? 26 : 25);
    const result = await unmute;
    assert.equal(result.ok, cause !== 'unrelated value', cause);
    assert.deepEqual(p.state.changes, cause === 'bridge' ? [27, 26] : [27], cause);
  }
});

test('an initially correct slider can still be rounded late by the site', async () => {
  const p = roundedPlayer();
  await p.send();
  p.button.click = () => {
    p.media.muted = false;
    p.display(27);
    setTimeout(() => p.display(25), 250);
  };
  await p.send();
  await new Promise(resolve => setTimeout(resolve, 110));
  await p.send('volume_delta', 4);
  assert.deepEqual(p.state.changes, [27, 31]);
});

test('a manual adjustment on a new slider cancels any pending correction', async () => {
  const p = roundedPlayer();
  await p.send();
  const replacement = { ...p.slider, value: 0, dispatchEvent() { p.state.changes.push(this.value); } };
  p.button.click = () => {
    p.media.muted = false;
    p.sliders[0] = replacement;
    setTimeout(() => { replacement.value = 26; replacement.dispatchInput(); }, 30);
  };
  await p.send();
  assert.equal(replacement.value, 26);
  assert.deepEqual(p.state.changes, []);
});

test('restoration never keeps writing a rejected value', async () => {
  const p = roundedPlayer();
  await p.send();
  p.slider.dispatchEvent = () => { p.state.changes.push(p.slider.value); p.display(25); };
  const result = await p.request({ type: 'player-volume', command: 'mute', dispatchBy: sliderClock.now() + 180 });
  assert.equal(result.ok, false);
  assert.equal(p.media.muted, false);
  assert.equal(p.state.muteClicks, 2);
  assert.ok(p.state.changes.length <= 2);
});

test('unmute measures render time independently of clock changes and never extends dispatch', async () => {
  for (const [jump, budget, expected] of [[1762, 4000, [27]], [1762, 1000, []], [-1762, 60, []]]) {
    let offset = 0;
    const date = { now: () => performance.timeOrigin + performance.now() + offset };
    const p = roundedPlayer({ date });
    await p.send();
    p.button.click = () => {
      p.media.muted = false;
      offset = jump;
      setTimeout(() => p.display(25), 120);
    };
    const result = await p.request({ type: 'player-volume', command: 'mute', dispatchBy: date.now() + budget });
    assert.deepEqual(p.state.changes, expected, String(jump));
    assert.equal(result.ok, expected.length > 0);
  }
});

test('a slider that renders after the deadline receives no correction', async () => {
  const p = roundedPlayer();
  await p.send();
  p.button.click = () => { p.media.muted = false; };
  const result = await p.request({ type: 'player-volume', command: 'mute', dispatchBy: sliderClock.now() + 120 });
  assert.equal(result.ok, false);
  p.display(25);
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.deepEqual(p.state.changes, []);
});

test('an intervening gain, media, track, source or manual mute cycle invalidates the saved slider', async () => {
  for (const change of [
    p => { p.media.volume = 0.12; },
    p => p.replace(),
    p => { p.api.getVideoData = () => ({ video_id: 'bbbbbbbbbbb' }); },
    p => { p.media.currentSrc = 'fixture://other'; },
    p => { p.button.click(); p.button.click(); },
    p => p.send('volume_set', 26),
  ]) {
    const p = roundedPlayer();
    await p.send();
    await change(p);
    await p.send();
    assert.equal(p.slider.value, 25, String(change));
    assert.ok(!p.state.changes.includes(27));
  }
});

test('unmute never writes a saved volume after a newer input', async () => {
  const p = roundedPlayer();
  await p.send();
  p.button.click = () => { p.media.muted = false; };
  const unmute = p.send();
  await new Promise(resolve => setTimeout(resolve, 15));
  await p.send('volume_set', 26);
  await unmute;
  assert.deepEqual(p.state.changes, [26]);
});

test('a delayed mute can still restore the previous value after the site confirms mute', async () => {
  const p = roundedPlayer();
  const click = p.button.click;
  p.button.click = () => setTimeout(click, 25);
  await p.send();
  assert.equal(p.media.muted, true);
  await p.send();
  assert.equal(p.slider.value, 27);
});

test('a volume change during unmute wins even when the player rounds both values to the same gain', async () => {
  const p = roundedPlayer();
  await p.send();
  p.button.click = () => {
    p.media.muted = false;
    setTimeout(() => { p.display(26); p.slider.dispatchInput(); }, 25);
  };
  await p.send();
  assert.equal(p.slider.value, 26);
  assert.deepEqual(p.state.changes, []);
});

test('a visible button with incomplete metadata requires a real mute transition', async () => {
  const p = roundedPlayer();
  p.api.getVideoData = () => ({});
  p.api.getVolume = () => { throw Error('gain unavailable'); };
  const click = p.button.click;
  p.button.click = () => { p.state.muteClicks++; };
  const ignored = await p.request({ type: 'player-volume', command: 'mute', dispatchBy: sliderClock.now() + 180 });
  assert.equal(ignored.ok, false);
  assert.equal(p.state.muteClicks, 1);
  assert.equal(p.media.muted, false);
  p.button.click = click;
  await p.send();
  assert.equal(p.media.muted, true);
  await p.send();
  assert.equal(p.media.muted, false);
  assert.deepEqual(p.state.changes, [], 'insufficient evidence to restore an old gain');
});

test('an unobservable mute never clicks blindly or reports success', async () => {
  const p = playerHarness();
  p.setDocument({ querySelector: () => null, querySelectorAll: () => [] });
  const result = await p.send({ type: 'player-volume', command: 'mute' });
  assert.equal(result.ok, false);
  assert.equal(p.state.muteClicks, 0);
});
