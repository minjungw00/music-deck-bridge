import { freePort, manageChild, singlePairingStore } from './helpers/bridge.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket, WebSocketServer } from 'ws';
import { once } from 'node:events';
import { mkdtempSync, rmSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createLastTrack } from '../streamdeck/src/application/last-track.cjs';

const plugin = join(dirname(fileURLToPath(import.meta.url)), '..',
  'streamdeck', 'io.github.minjungw00.musicdeckbridge.sdPlugin', 'bin', 'plugin.js');

async function closePeer(peer) {
  if (!peer || peer.readyState === WebSocket.CLOSED) return;
  // Bound cleanup even if the child stops responding to the close handshake.
  const closed = new Promise(resolve => peer.once('close', resolve));
  const timer = setTimeout(() => peer.terminate(), 1000);
  try { peer.close(1000, 'Test complete'); await closed; }
  finally { clearTimeout(timer); }
}

for (const protectedManifest of [false, true]) {
  test(`standalone SDK bundle routes inspector, key, dial and display events (opaque manifest: ${protectedManifest})`, async t => {
    const tmp = mkdtempSync(join(tmpdir(), 'music-deck-sdk-'));
    const installed = join(tmp, 'io.github.minjungw00.musicdeckbridge.sdPlugin');
    mkdirSync(installed);
    cpSync(join(dirname(plugin), '..'), installed, { recursive: true });
    let origin = 'chrome-extension://' + 'a'.repeat(32);
    const storage = singlePairingStore(tmp);
    storage.saveAuth({ origin, token: 'a'.repeat(64) });
    const lastTrack = createLastTrack({ storage, onChange() {} });
    const artwork = 'data:image/png;base64,' + readFileSync(join(installed, 'imgs/plugin/icon.png')).toString('base64');
    lastTrack.observe({ title: 'Saved song', artist: 'Saved artist', trackId: 'aaaaaaaaaaa', playing: true,
      volume: 37, muted: true, repeatMode: 'ONE', shuffleEnabled: false, rating: 'LIKE',
      positionSeconds: 62, durationSeconds: 240 }, artwork);
    // Exercise the SDK's opaque-manifest path; actual Maker Console DRM still needs a device test.
    if (protectedManifest) writeFileSync(join(installed, 'manifest.json'), 'opaque manifest fixture');
    const bridgePort = await freePort();
    const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    const messages = [];
    const lifecycle = [];
    const errors = [];
    let peer, peerClose, proc, child;
    let output = '';
    function recordError(error) { errors.push(error); lifecycle.push(`error: ${error.stack || error}`); }
    server.on('error', recordError);
    server.on('connection', socket => {
      peer = socket;
      lifecycle.push('WebSocket connected');
      socket.on('error', recordError);
      socket.on('close', (code, reason) => {
        peerClose = { code, reason: reason.toString() };
        lifecycle.push(`WebSocket closed: ${code} ${reason}`);
      });
      socket.on('message', data => {
        try { messages.push(JSON.parse(data.toString())); }
        catch (error) { recordError(error); }
      });
    });
    const diagnostics = () => `${lifecycle.join('\n')}\nPlugin stdout/stderr:\n${output}`;
    t.after(async () => {
      try {
        await closePeer(peer);
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      } finally {
        if (proc) {
          await child.stop();
        }
        rmSync(tmp, { recursive: true, force: true });
        if (!t.passed) t.diagnostic(diagnostics());
      }
    });
    await once(server, 'listening');
    const id = 'io.github.minjungw00.musicdeckbridge';
    const info = { application: { language: 'ko', version: '7.1.0', platform: 'windows', platformVersion: '10' },
      devices: [{ id: 'device', name: 'Stream Deck +', type: 7, size: { columns: 4, rows: 2 } }],
      plugin: { uuid: id, version: '0.5.1.0' } };
    proc = spawn(process.execPath, [join(installed, 'bin/plugin.js'), '-port', String(server.address().port),
      '-pluginUUID', id, '-registerEvent', 'registerPlugin', '-info', JSON.stringify(info)], {
      cwd: installed, env: { ...process.env, APPDATA: tmp, MUSIC_DECK_BRIDGE_DEV_TEST: '1', MUSIC_DECK_BRIDGE_TEST_PIN: '654321', MUSIC_DECK_BRIDGE_TEST_PORT: String(bridgePort) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc.on('error', recordError);
    proc.on('exit', (code, signal) => lifecycle.push(`Plugin exited: code=${code} signal=${signal}`));
    child = manageChild(proc);
    for (const stream of [proc.stdout, proc.stderr]) stream.on('data', b => { output += b; });
    async function waitFor(predicate) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        if (errors.length) throw new AggregateError(errors, diagnostics());
        if (peerClose) throw Error('Unexpected WebSocket close: ' + diagnostics());
        if (proc.exitCode !== null || proc.signalCode !== null) throw Error(diagnostics());
        const result = await predicate();
        if (result) return result;
        await new Promise(resolve => setTimeout(resolve, 20));
      }
      throw Error('SDK event timeout: ' + diagnostics());
    }
    function send(event, name, payload = {}, context = name) {
      assert.equal(peer?.readyState, WebSocket.OPEN, diagnostics());
      peer.send(JSON.stringify({ event, context, device: 'device', action: `${id}.${name}`, payload }),
        error => { if (error) recordError(error); });
    }
    async function post(route, body, timeout = 2000) {
      const response = await fetch(`http://127.0.0.1:${bridgePort}` + route, { method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout) }).catch(error => { throw new Error(`Request to ${route} failed`, { cause: error }); });
      assert.equal(response.status, 200, route);
      return response.json();
    }
    await waitFor(() => messages.find(m => m.event === 'registerPlugin'));
    assert.equal(messages[0].uuid, id);
    for (const name of ['nowplaying', 'toggle', 'prev', 'next', 'mute', 'volumeup', 'volumedown', 'volume', 'trackdial',
      'open', 'like', 'dislike', 'repeat', 'shuffle']) {
      send('willAppear', name, { controller: ['volume', 'trackdial'].includes(name) ? 'Encoder' : 'Keypad',
        settings: { volumeStep: 3 }, coordinates: { column: 0, row: 0 }, state: 0 });
    }
    const toggleImage = (context = 'toggle') => messages.findLast(m => m.event === 'setImage' && m.context === context)?.payload.image;
    const playImage = 'imgs/actions/toggle/key@2x.png';
    const pauseImage = 'imgs/actions/toggle/pause@2x.png';
    const playIcon = 'imgs/actions/toggle/key-overlay.png';
    const pauseIcon = 'imgs/actions/toggle/pause-overlay.png';
    const volumeIcon = 'imgs/actions/volume/key-overlay.png';
    const muteIcon = 'imgs/actions/mute/key-overlay.png';
    const volumeFeedback = (start = 0) => messages.slice(start).findLast(m => m.event === 'setFeedback' && m.context === 'volume')?.payload;
    // Recover the saved track before receiving any browser state. Live playback stays off.
    await waitFor(() => toggleImage() === playImage);
    await waitFor(() => toggleImage('mute') === 'imgs/actions/mute/key@2x.png' &&
      toggleImage('repeat') === 'imgs/actions/repeat/one@2x.png' && toggleImage('shuffle') === 'imgs/actions/shuffle/off@2x.png' &&
      toggleImage('like') === 'imgs/actions/like/selected@2x.png');
    assert.deepEqual(await waitFor(() => volumeFeedback()), { title: 'YouTube Music', icon: muteIcon,
      value: '음소거 37%', indicator: { value: 37, range: { min: 0, max: 100 } } });
    const dialFeedback = () => messages.findLast(m => m.event === 'setFeedback' && m.context === 'trackdial')?.payload;
    const dialLayout = () => messages.findLast(m => m.event === 'setFeedbackLayout' && m.context === 'trackdial')?.payload.layout;
    await waitFor(() => dialLayout() === 'layouts/current-track-info.json' && dialFeedback()?.icon === playIcon);
    assert.equal(dialFeedback().title, 'YouTube Music');
    assert.equal(dialFeedback().value.value, 'Saved song');
    assert.equal(dialFeedback().time, '1:02 / 4:00');
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'title' } });
    await waitFor(() => dialLayout() === 'layouts/current-track-title.json' && !dialFeedback()?.icon);
    assert.equal(dialFeedback().value.value, 'Saved song');
    assert.equal(dialFeedback().time, '1:02 / 4:00');
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'info' } });
    const linked = { keyDisplay: 'linked' };
    send('willAppear', 'prev', { controller: 'Keypad', settings: linked, coordinates: { column: 1, row: 0 } }, 'art-top');
    send('willAppear', 'next', { controller: 'Keypad', settings: linked, coordinates: { column: 2, row: 1 } }, 'art-bottom');
    const svg = context => {
      const image = toggleImage(context);
      return image?.startsWith('data:image/svg+xml;') ? Buffer.from(image.split(',')[1], 'base64').toString() : '';
    };
    await waitFor(() => svg('art-top').includes('x="0" y="0" width="288"') &&
      svg('art-bottom').includes('x="-144" y="-144" width="288"'));
    send('willDisappear', 'next', { controller: 'Keypad', coordinates: { column: 2, row: 1 } }, 'art-bottom');
    await waitFor(() => toggleImage('art-top') === artwork);
    send('willDisappear', 'prev', { controller: 'Keypad', coordinates: { column: 1, row: 0 } }, 'art-top');
    for (const name of ['toggle', 'like', 'dislike', 'open']) {
      await waitFor(() => messages.some(m => m.event === 'setTitle' && m.context === name && m.payload.title === ''));
    }
    send('propertyInspectorDidAppear', 'nowplaying');
    send('sendToPlugin', 'nowplaying', { type: 'generate-pin' });
    const reply = await waitFor(() => messages.find(m => m.event === 'sendToPropertyInspector'));
    assert.equal(reply.context, 'nowplaying');
    assert.equal(reply.payload.pin, '654321');
    assert.ok(reply.payload.expiresAt > Date.now());
    const { token } = await post('/pair', { pin: reply.payload.pin });
    assert.equal(storage.readLastTrack(), null);
    await waitFor(() => volumeFeedback()?.value === 'YTM 없음');
    await waitFor(() => toggleImage('repeat') === 'imgs/actions/repeat/unavailable@2x.png' &&
      toggleImage('shuffle') === 'imgs/actions/shuffle/unavailable@2x.png');
    const state = { title: 'SDK song', artist: 'Artist', playerTrackId: 'bbbbbbbbbbb', playing: true, volume: 50, rating: 'INDIFFERENT' };
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => toggleImage() === pauseImage);
    await waitFor(() => dialFeedback()?.icon === pauseIcon && dialFeedback()?.value?.value === state.title);
    assert.equal(dialFeedback().title, 'YouTube Music');
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'artwork' } });
    await waitFor(() => dialLayout() === 'layouts/current-track-artwork.json' && dialFeedback()?.fallback?.value === pauseIcon);
    assert.equal(dialFeedback().songName.enabled, false, 'song name is hidden by default');
    assert.equal(dialFeedback().artwork.enabled, false);
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'artwork', artworkFit: 'width', artworkShowTitle: true,
      artworkShowArtist: true, artworkTitleBackground: true } });
    await waitFor(() => dialFeedback()?.songName?.enabled === true && dialFeedback()?.songName?.value === state.title + ' — ' + state.artist);
    assert.equal(dialFeedback().songName.background, 'black');
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'artwork', artworkShowTitle: true,
      artworkShowArtist: true, artworkArtistPosition: 'below' } });
    await waitFor(() => dialFeedback()?.songArtist?.enabled === true && dialFeedback()?.songTitleAbove?.value === state.title);
    assert.equal(dialFeedback().songArtist.value, state.artist);
    assert.equal(dialFeedback().songName.enabled, false);
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'artwork', artworkShowTitle: true, artworkTitleMode: 'scroll' } });
    await waitFor(() => dialFeedback()?.songName?.alignment === 'left' && dialFeedback()?.songName?.background === 'transparent');
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'artwork', artworkShowTitle: false } });
    await waitFor(() => dialFeedback()?.songName?.enabled === false);
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'info' } });
    await waitFor(() => dialLayout() === 'layouts/current-track-info.json' && dialFeedback()?.value?.value === state.title);
    await post('/sync', { token, clientId: 2, state: { ...state, standalone: true, playing: false } });
    await waitFor(() => toggleImage() === playImage);
    await post('/player-closed', { token, clientId: 2 });
    await waitFor(() => toggleImage() === pauseImage, 'closed PWA state must not override the remaining player');
    await waitFor(() => messages.some(m => m.event === 'setTitle' && m.context === 'toggle' && m.payload.title === ''));
    await waitFor(() => messages.some(m => m.event === 'setFeedback' && m.context === 'volume' && m.payload.value === '50%'));
    await waitFor(() => messages.some(m => m.event === 'setImage' && m.context === 'nowplaying'));
    const keyTitle = () => messages.findLast(m => m.event === 'setTitle' && m.context === 'nowplaying')?.payload.title;
    const keyImage = () => messages.findLast(m => m.event === 'setImage' && m.context === 'nowplaying')?.payload.image;
    send('didReceiveSettings', 'nowplaying', { settings: { showTitle: false, showArtist: true, titleBackground: true } });
    await waitFor(() => keyTitle() === state.artist && keyImage()?.startsWith('data:image/svg+xml;base64,'));
    send('didReceiveSettings', 'nowplaying', { settings: { showTitle: true, showArtist: false } });
    await waitFor(() => keyTitle() === state.title && !keyImage());
    send('didReceiveSettings', 'nowplaying', { settings: { showTitle: false, showArtist: false, titleBackground: true } });
    await waitFor(() => keyTitle() === '' && !keyImage());
    send('didReceiveSettings', 'nowplaying', { settings: { artistPosition: 'inline' } });
    await waitFor(() => keyTitle() === 'SDK song — …');
    send('didReceiveSettings', 'nowplaying', { settings: {} });
    await waitFor(() => keyTitle() === state.title + '\n' + state.artist);
    async function command(event, name, payload, expected) {
      send(event, name, payload);
      const result = await waitFor(async () => {
        const r = await post('/sync', { token, clientId: 1, state });
        return r.commands.length ? r.commands : null;
      });
      assert.deepEqual(result, Array.isArray(expected) ? expected : [expected]);
    }
    for (const [name, type] of [['nowplaying', 'toggle'], ['toggle', 'toggle'], ['prev', 'prev'], ['next', 'next'], ['mute', 'mute'], ['like', 'like'], ['dislike', 'dislike']]) {
      await command('keyDown', name, {}, { type, amount: 0,
        ...(['like', 'dislike'].includes(type) ? { trackKey: JSON.stringify([state.title, state.artist]), playerTrackId: state.playerTrackId } : {}) });
    }
    assert.equal(toggleImage(), pauseImage, 'key presses must wait for confirmed browser playback state');
    assert.equal(toggleImage('mute'), 'imgs/actions/volume/key@2x.png', 'Mute key presses must wait for confirmed browser mute state');
    await command('keyDown', 'volumeup', {}, { type: 'volume_delta', amount: 3 });
    await command('keyDown', 'volumedown', {}, { type: 'volume_delta', amount: -3 });
    // Reappearing keys and another instance of the same action follow the player.
    send('willDisappear', 'toggle');
    const reappearStart = messages.length;
    send('willAppear', 'toggle', { controller: 'Keypad', settings: {}, state: 0 });
    send('willAppear', 'toggle', { controller: 'Keypad', settings: {}, state: 0 }, 'toggle-2');
    await waitFor(() => messages.slice(reappearStart).some(m => m.event === 'setImage' && m.context === 'toggle' && m.payload.image === pauseImage));
    await waitFor(() => toggleImage('toggle-2') === pauseImage);
    state.playing = false;
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => toggleImage() === playImage && toggleImage('toggle-2') === playImage);
    await waitFor(() => dialFeedback()?.icon === playIcon);
    await waitFor(() => messages.findLast(m => m.event === 'setTitle' && m.context === 'toggle')?.payload.title === '');
    state.playing = true;
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => toggleImage() === pauseImage && toggleImage('toggle-2') === pauseImage);
    send('didReceiveSettings', 'volume', { settings: { volumeStep: 2 } });
    await command('dialRotate', 'volume', { ticks: 2 }, { type: 'volume_delta', amount: 4 });
    await command('dialDown', 'volume', {}, { type: 'mute', amount: 0 });
    assert.equal(volumeFeedback().icon, volumeIcon, 'press alone does not predict mute state');
    state.muted = true;
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => volumeFeedback()?.icon === muteIcon &&
      toggleImage('mute') === 'imgs/actions/mute/key@2x.png');
    state.muted = false;
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => volumeFeedback()?.icon === volumeIcon &&
      toggleImage('mute') === 'imgs/actions/volume/key@2x.png');
    await command('touchTap', 'volume', {}, { type: 'mute', amount: 0 });
    await command('dialRotate', 'trackdial', { ticks: -1 }, { type: 'prev', amount: 0 });
    await command('dialRotate', 'trackdial', { ticks: 1 }, { type: 'next', amount: 0 });
    await command('dialRotate', 'trackdial', { ticks: 3 }, Array.from({ length: 3 }, () => ({ type: 'next', amount: 0 })));
    await command('dialRotate', 'trackdial', { ticks: -3 }, Array.from({ length: 3 }, () => ({ type: 'prev', amount: 0 })));
    await command('dialRotate', 'trackdial', { ticks: 100 }, Array.from({ length: 5 }, () => ({ type: 'next', amount: 0 })));
    await command('dialDown', 'trackdial', {}, { type: 'toggle', amount: 0 });
    await command('touchTap', 'trackdial', {}, { type: 'toggle', amount: 0 });
    send('willDisappear', 'trackdial');
    send('willAppear', 'trackdial', { controller: 'Encoder', coordinates: { column: 1, row: 0 },
      settings: { dialDisplay: 'artwork', artworkFit: 'width', artworkShowTitle: true,
        artworkShowArtist: true, artworkTitleBackground: true, artworkTitleMode: 'truncate' }, state: 0 });
    await waitFor(() => dialLayout() === 'layouts/current-track-artwork.json' && dialFeedback()?.fallback?.value === pauseIcon);
    assert.equal(dialFeedback().songName.enabled, true, 'saved title visibility survives reappearance');
    assert.equal(dialFeedback().songName.value, state.title + ' — ' + state.artist);
    assert.equal(dialFeedback().songName.background, 'black');
    send('didReceiveSettings', 'trackdial', { settings: { dialDisplay: 'info' } });
    await waitFor(() => dialLayout() === 'layouts/current-track-info.json' && dialFeedback()?.icon === pauseIcon);
    const ratingImage = kind => messages.findLast(m => m.event === 'setImage' && m.context === kind)?.payload.image;
    await waitFor(() => ratingImage('like') === 'imgs/actions/like/key@2x.png');
    state.rating = 'LIKE';
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => ratingImage('like') === 'imgs/actions/like/selected@2x.png');
    state.rating = 'DISLIKE';
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => ratingImage('dislike') === 'imgs/actions/dislike/selected@2x.png' &&
      ratingImage('like') === 'imgs/actions/like/key@2x.png');

    async function browserCommand(name, type, preferredTabId) {
      const listening = post('/browser-listen', { token });
      // Listening can register before or after the key press; both paths must work.
      send('keyDown', name, {});
      if (name === 'open') send('keyDown', name, {}); // Repeated launch presses coalesce.
      const { commands } = await listening;
      assert.equal(commands.length, 1);
      assert.equal(commands[0].type, type);
      assert.equal(commands[0].preferredTabId, preferredTabId);
      await post('/browser-result', { token, id: commands[0].id, ok: true });
    }
    await browserCommand('open', 'open', 1);
    await browserCommand('toggle', 'toggle', 1);
    // Equal adjacent turns are separate events. A multi-tick event is one command.
    const turns = [1, 1, 1, 0, 0.5, -2, -1];
    const start = output.length;
    for (const ticks of turns) send('dialRotate', 'volume', { ticks });
    send('dialDown', 'volume');
    const expected = [];
    for (const ticks of [1, 1, 1, -2, -1]) {
      const { commands: [delta] } = await post('/browser-listen', { token });
      assert.equal(delta.type, 'volume_delta');
      assert.equal(delta.amount, ticks * 2);
      assert.equal('dialTicks' in delta, false);
      expected.push({ id: delta.id, stage: 'bridge-queued', type: delta.type, dialTicks: ticks, amount: delta.amount });
      await post('/browser-result', { token, id: delta.id, ok: true });
    }
    const { commands: [press] } = await post('/browser-listen', { token });
    assert.equal(press.type, 'mute');
    await post('/browser-result', { token, id: press.id, ok: true });
    const traces = () => [...output.slice(start).matchAll(/Playback trace (\{[^\n]+\})/g)].map(m => JSON.parse(m[1]));
    if (JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version.endsWith('-dev')) {
      await waitFor(() => traces().some(row => row.id === press.id && row.stage === 'bridge-result'));
      assert.deepEqual(traces().filter(row => 'dialTicks' in row), expected);
    } else {
      assert.deepEqual(traces(), []);
    }
    // A whole-browser exit may lose tab-close notifications. Reconnecting with
    // the current inventory must discard a formerly preferred PWA immediately.
    await post('/sync', { token, clientId: 99, state: { ...state, standalone: true, playing: false } });
    await waitFor(() => toggleImage() === playImage);
    const reconciled = post('/browser-listen', { token, clientIds: [1] });
    await waitFor(() => toggleImage() === pauseImage);
    send('keyDown', 'next', {});
    const resumed = await reconciled;
    assert.equal(resumed.commands[0].preferredTabId, 1);
    await post('/browser-result', { token, id: resumed.commands[0].id, ok: true });
    for (const [name, volume] of [['volumeup', 53], ['volumedown', 50], ['volumeup', 100], ['volumedown', 0]]) {
      await waitFor(() => toggleImage(name) === `imgs/actions/${name}/key@2x.png`);
      const percent = name === 'volumedown';
      send('didReceiveSettings', name, { settings: { volumeStep: 3, volumeShowPercent: percent,
        volumeFeedbackSeconds: percent ? 1 : .5 } });
      if (volume === 0 || volume === 100) {
        state.volume = volume;
        await post('/sync', { token, clientId: 1, state });
      }
      const listening = post('/browser-listen', { token });
      send('keyDown', name, {});
      const { commands: [command] } = await listening;
      assert.equal(command.type, 'volume_delta');
      await post('/browser-result', { token, id: command.id, ok: true });
      assert.equal(toggleImage(name), `imgs/actions/${name}/key@2x.png`, 'ACK alone must not predict a volume');
      state.volume = volume;
      await post('/sync', { token, clientId: 1, state });
      await waitFor(() => toggleImage(name)?.startsWith('data:image/svg+xml;base64,'));
      assert.match(Buffer.from(toggleImage(name).split(',')[1], 'base64').toString(), new RegExp(`>${volume}${percent ? '%' : ''}</text>`));
      await waitFor(() => toggleImage(name) === `imgs/actions/${name}/key@2x.png`);
    }
    send('didReceiveSettings', 'volumeup', { settings: { volumeShowValue: false } });
    await browserCommand('volumeup', 'volume_delta', 1);
    state.volume = 4;
    await post('/sync', { token, clientId: 1, state });
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.equal(toggleImage('volumeup'), 'imgs/actions/volumeup/key@2x.png', 'disabled number feedback retains the icon');
    send('didReceiveSettings', 'volumeup', { settings: { volumeFeedbackSeconds: 0 } });
    await browserCommand('volumeup', 'volume_delta', 1);
    state.volume = 8;
    await post('/sync', { token, clientId: 1, state });
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.equal(toggleImage('volumeup'), 'imgs/actions/volumeup/key@2x.png', 'zero duration keeps the icon while volume controls still work');
    send('willDisappear', 'nowplaying', { controller: 'Keypad', settings: {}, coordinates: { column: 0, row: 0 }, state: 0 });
    const count = messages.length;
    state.title = 'Changed after disappearance';
    await post('/sync', { token, clientId: 1, state });
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.ok(!messages.slice(count).some(m => m.context === 'nowplaying' && m.event === 'setTitle'));
    Object.assign(state, { muted: true, repeatMode: 'ALL', shuffleEnabled: true, positionSeconds: 83, durationSeconds: 240 });
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => volumeFeedback()?.value === '음소거 8%');
    state.positionSeconds = 84;
    await post('/sync', { token, clientId: 1, state });
    await waitFor(() => dialFeedback()?.time === '1:24 / 4:00');
    assert.equal(storage.readLastTrack().track.positionSeconds, 83, 'progress alone awaits its next checkpoint');
    // A full Chrome exit can stop polling without sending a tab-close event.
    await new Promise(resolve => setTimeout(resolve, 3200));
    await waitFor(() => toggleImage() === playImage);
    const offlineStart = messages.length;
    send('willDisappear', 'volume');
    send('willAppear', 'volume', { controller: 'Encoder', settings: { volumeStep: 2 }, state: 0 });
    assert.equal((await waitFor(() => volumeFeedback(offlineStart))).value, '음소거 8%');
    assert.equal(storage.readLastTrack().track.positionSeconds, 84, 'disconnect flushes the latest progress');
    assert.equal(dialFeedback().time, '1:24 / 4:00');
    assert.equal(toggleImage('repeat'), 'imgs/actions/repeat/all@2x.png');
    assert.equal(toggleImage('shuffle'), 'imgs/actions/shuffle/on@2x.png');
    assert.equal(toggleImage('dislike'), 'imgs/actions/dislike/selected@2x.png');
    await post('/player-closed', { token, clientId: 1 });
    assert.equal((await post('/status', { token })).player, null);
    await post('/sync', { token, clientId: 1, state: { ...state, volume: 0, muted: false, rating: 'INDIFFERENT',
      repeatMode: 'NONE', shuffleEnabled: false, positionSeconds: 94 } });
    await waitFor(() => volumeFeedback()?.value === '0%' && volumeFeedback()?.icon === volumeIcon);
    await waitFor(() => dialFeedback()?.time === '1:34 / 4:00');
    const liveControls = post('/browser-listen', { token, repeat: true, shuffle: true, clientIds: [1] }, 6000);
    await waitFor(() => toggleImage('repeat') === 'imgs/actions/repeat/none@2x.png' &&
      toggleImage('shuffle') === 'imgs/actions/shuffle/off@2x.png' && toggleImage('dislike') === 'imgs/actions/dislike/key@2x.png');
    send('keyDown', 'repeat');
    const { commands: [repeat] } = await liveControls;
    assert.equal(repeat.type, 'repeat');
    await post('/browser-result', { token, id: repeat.id, ok: true });
    await post('/unpair', { token });
    await waitFor(() => toggleImage() === playImage && toggleImage('toggle-2') === playImage);
    await waitFor(() => volumeFeedback()?.value === 'YTM 없음');
    await waitFor(() => ratingImage('like') === 'imgs/actions/like/key@2x.png' &&
      ratingImage('dislike') === 'imgs/actions/dislike/key@2x.png');
    // A newly paired browser with zero player tabs still receives the launch request.
    send('willAppear', 'nowplaying', { controller: 'Keypad', settings: {}, state: 0 });
    send('propertyInspectorDidAppear', 'nowplaying');
    const pinStart = messages.length;
    send('sendToPlugin', 'nowplaying', { type: 'generate-pin' });
    await waitFor(() => messages.slice(pinStart).some(m => m.event === 'sendToPropertyInspector' && m.payload.pin === '654321'));
    origin = 'moz-extension://01234567-89ab-4def-9123-123456789abc';
    const pair = await post('/pair', { pin: '654321' });
    const listening = post('/browser-listen', { token: pair.token });
    send('keyDown', 'toggle', {});
    const launch = await listening;
    assert.equal(launch.commands[0].type, 'toggle');
    assert.equal(launch.commands[0].preferredTabId, null);
    await post('/browser-result', { token: pair.token, id: launch.commands[0].id, ok: true });
    async function connection(name = 'nowplaying') {
      const start = messages.length;
      send('propertyInspectorDidAppear', name);
      send('sendToPlugin', name, { type: 'get-connection' });
      return (await waitFor(() => messages.slice(start).find(m => m.event === 'sendToPropertyInspector'))).payload;
    }
    const connected = await connection();
    assert.equal(connected.extensionOnline, true);
    assert.equal(connected.browser, 'firefox');
    assert.equal(connected.pairingRequired, false);
    assert.equal(connected.recentDeckFailure, null);
    const poll = post('/browser-listen', { token: pair.token });
    send('keyDown', 'nowplaying', {});
    const [toggle] = (await poll).commands;
    await post('/browser-result', { token: pair.token, id: toggle.id, ok: false, reason: 'autoplay-blocked' });
    const dial = await connection('trackdial');
    assert.equal(dial.lastCommandError, '');
    assert.ok(Number.isSafeInteger(dial.recentDeckFailure.at));
    assert.ok(Number.isSafeInteger(dial.recentDeckFailure.id));
    assert.deepEqual(dial.recentDeckFailure, { id: dial.recentDeckFailure.id, recovered: false,
      at: dial.recentDeckFailure.at, browser: 'firefox', command: 'toggle', updateRequired: null,
      label: '현재 곡 · 재생 / 일시정지', error: 'autoplay-blocked' });
    const key = await connection();
    assert.equal(key.lastCommandError, 'autoplay-blocked');
    assert.deepEqual(key.recentDeckFailure, dial.recentDeckFailure);
    const retry = post('/browser-listen', { token: pair.token });
    send('keyDown', 'nowplaying', {});
    await post('/browser-result', { token: pair.token, id: (await retry).commands[0].id, ok: true });
    assert.equal((await connection()).lastCommandError, '');
    assert.equal((await connection()).recentDeckFailure.recovered, false);
    await post('/sync', { token: pair.token, clientId: 1, state: { ...state, playing: true, playbackConfirmed: true } });
    assert.equal((await connection()).recentDeckFailure.recovered, true);
    send('sendToPlugin', 'nowplaying', { type: 'clear-deck-failure', id: dial.recentDeckFailure.id });
    await waitFor(() => messages.findLast(m => m.event === 'sendToPropertyInspector')?.payload.recentDeckFailure === null);
    assert.equal((await connection('trackdial')).recentDeckFailure, null);
    await connection();
    // The test host has no browser installation roots. A failed store launch
    // must reach the requesting inspector and leave the active pair intact.
    send('sendToPlugin', 'nowplaying', { type: 'open-extension-store', browser: 'edge' });
    const store = await waitFor(() => messages.find(m => m.event === 'sendToPropertyInspector' && m.payload.type === 'store-result'));
    assert.equal(store.context, 'nowplaying');
    assert.deepEqual(store.payload, { type: 'store-result', browser: 'edge', ok: false });
    assert.equal((await connection()).browser, 'firefox');
    // No action is needed to detect that a reinstalled extension lost its token.
    const missing = await fetch(`http://127.0.0.1:${bridgePort}/status`, { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ token: '' }) });
    assert.equal(missing.status, 401);
    const disconnected = await connection();
    assert.equal(disconnected.paired, true, 'stored credentials are retained');
    assert.equal(disconnected.pairingRequired, true);
    assert.equal(disconnected.extensionOnline, false, 'missing credentials override recent contact');
    const beforePress = messages.length;
    send('keyDown', 'next', {});
    await waitFor(() => messages.slice(beforePress).some(m => m.event === 'showAlert'));
    assert.equal((await connection()).lastCommandError, 'pairing-required');
    // Only an authenticated request restores connectivity; the notice never
    // deletes auth or authorizes its sender.
    await post('/status', { token: pair.token });
    assert.equal((await connection()).extensionOnline, true);
    await new Promise(resolve => setTimeout(resolve, 3200));
    const waiting = await connection();
    assert.equal(waiting.extensionOnline, false, 'old contact alone is not a live connection');
    assert.equal(waiting.browser, 'firefox');
    assert.equal(waiting.pairingRequired, false, 'closing the browser does not invalidate the pairing');
    const activePoll = post('/browser-listen', { token: pair.token }, 15000);
    await new Promise(resolve => setTimeout(resolve, 3200));
    assert.equal((await connection()).extensionOnline, true, 'an idle authenticated long poll stays online');
    const notice = await fetch(`http://127.0.0.1:${bridgePort}/status`, { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ token: '' }) });
    assert.equal(notice.status, 401);
    assert.equal((await connection()).extensionOnline, true, 'an unauthenticated notice cannot displace a live pair');
    send('keyDown', 'next', {});
    const active = await activePoll;
    await post('/browser-result', { token: pair.token, id: active.commands[0].id,
      ok: false, reason: 'receiver-unavailable' });
    assert.equal((await connection('next')).lastCommandError, 'receiver-unavailable');
    assert.equal((await connection()).lastCommandError, '', 'Next failure is not a Now Playing error');
    await post('/status', { token: pair.token, protocolVersion: 1, minProtocolVersion: 1, extensionVersion: '9.1.0' });
    assert.equal((await connection()).compatibility.extensionVersion, '9.1.0');
    assert.equal((await connection()).extensionOnline, true, 'different application versions share protocol 1');
    const incompatible = await fetch(`http://127.0.0.1:${bridgePort}/status`, { method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: pair.token, protocolVersion: 2, minProtocolVersion: 2, extensionVersion: '2.0.0' }) });
    assert.equal(incompatible.status, 409);
    const incompatibleState = await connection();
    assert.equal(incompatibleState.paired, true);
    assert.equal(incompatibleState.compatibility.updateRequired, 'plugin');
    const blockedStart = messages.length;
    send('keyDown', 'next', {});
    await waitFor(() => messages.slice(blockedStart).some(m => m.event === 'showAlert'));
    assert.equal((await connection()).lastCommandError, 'protocol-incompatible');
    await post('/status', { token: pair.token, protocolVersion: 1, minProtocolVersion: 1 });
    assert.equal((await connection()).lastCommandError, '');
    assert.equal((await connection()).extensionOnline, true, 'compatible replacement reuses existing pairing');
    await post('/sync', { token: pair.token, clientId: 1, state });
    send('keyDown', 'next', {});
    const legacyRecovery = await waitFor(async () => {
      const result = await post('/sync', { token: pair.token, clientId: 1, state });
      return result.commands.length ? result : null;
    });
    assert.deepEqual(legacyRecovery.commands, [{ type: 'next', amount: 0 }], 'legacy recovery must not retain modern-browser-only routing');
    // Two profiles can use the same tab ID without sharing a display or queue.
    const firefoxOrigin = origin;
    Object.assign(state, { title: 'FF song', volume: 50, muted: false });
    await post('/sync', { token: pair.token, clientId: 1, state });
    send('sendToPlugin', 'nowplaying', { type: 'generate-pin' });
    await waitFor(() => messages.findLast(m => m.event === 'sendToPropertyInspector')?.payload.pin === '654321');
    origin = 'chrome-extension://' + 'a'.repeat(32);
    const edge = await post('/pair', { pin: '654321', browser: 'edge' });
    await post('/sync', { token: edge.token, clientId: 1, browserCommands: true, state: { ...state, title: 'Edge song', volume: 22 } });
    const targets = await connection();
    assert.equal(targets.browser, 'firefox');
    assert.equal(targets.recentDeckFailure.label, '다음 곡');
    assert.equal(targets.recentDeckFailure.updateRequired, 'plugin');
    assert.deepEqual(targets.targets, [{ browser: 'firefox', online: true }, { browser: 'edge', online: true }]);
    assert.ok(!JSON.stringify(targets).includes(edge.token));
    await waitFor(() => dialFeedback()?.value?.value === state.title && volumeFeedback()?.value === '50%');
    send('sendToPlugin', 'nowplaying', { type: 'select-browser', browser: 'edge' });
    await waitFor(() => dialFeedback()?.value?.value === 'Edge song' && volumeFeedback()?.value === '22%');
    const edgeInspector = await connection('toggle');
    assert.equal(edgeInspector.browser, 'edge');
    assert.deepEqual(edgeInspector.recentDeckFailure, targets.recentDeckFailure);
    assert.equal(edgeInspector.lastCommandError, '');
    // The input arrives between first sync and first poll. Require a real result.
    send('keyDown', 'toggle', {});
    await connection('toggle');
    const [toggleEdge] = (await post('/browser-listen', { token: edge.token })).commands;
    assert.equal(toggleEdge.type, 'toggle');
    await post('/browser-result', { token: edge.token, id: toggleEdge.id,
      ok: false, reason: 'autoplay-blocked' });
    const edgeError = await connection('toggle');
    assert.equal(edgeError.recentDeckFailure.browser, 'edge');
    assert.equal(edgeError.lastCommandError, 'autoplay-blocked');
    origin = firefoxOrigin;
    await post('/sync', { token: pair.token, clientId: 1, browserCommands: true, state: { ...state, title: 'Firefox song', volume: 67 } });
    send('sendToPlugin', 'toggle', { type: 'select-browser', browser: 'firefox' });
    await waitFor(() => dialFeedback()?.value?.value === 'Firefox song' && volumeFeedback()?.value === '67%');
    const switched = await connection('toggle');
    assert.equal(switched.lastCommandError, '');
    assert.deepEqual(switched.recentDeckFailure, edgeError.recentDeckFailure);
    origin = 'chrome-extension://' + 'a'.repeat(32);
    await post('/unpair', { token: edge.token });
    assert.equal((await connection('trackdial')).recentDeckFailure, null);
    // Leave a delivered command waiting for its browser ACK. A lost host
    // must release the listener without waiting for the command timeout.
    origin = firefoxOrigin;
    send('keyDown', 'toggle', {});
    const [pending] = (await post('/browser-listen', { token: pair.token })).commands;
    assert.equal(pending.type, 'toggle');
    const closed = once(proc, 'close', { signal: AbortSignal.timeout(2500) });
    await closePeer(peer);
    assert.equal(peerClose?.code, 1000, diagnostics());
    await closed;
    assert.equal(proc.exitCode, 0, diagnostics());
    assert.equal(storage.readPairings().selected, 'firefox');
    assert.deepEqual(errors, [], diagnostics());
  });
}
