import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
const { launchBrowser, openExtensionStore } = createRequire(import.meta.url)('../streamdeck/src/launch-browser.cjs');
const { createDeckController } = createRequire(import.meta.url)('../streamdeck/src/application/deck-controller.cjs');

for (const root of ['LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432']) {
  test(`launches Chrome from ${root} with only the fixed music URL and no shell`, async () => {
    const executable = join('/Chrome installation with spaces', 'Google', 'Chrome', 'Application', 'chrome.exe');
    let launched, unref = false;
    await launchBrowser({ platform: 'win32', env: { [root]: '/Chrome installation with spaces' },
      exists: path => path === executable,
      spawnProcess: (...args) => {
        launched = args;
        const child = new EventEmitter();
        child.unref = () => { unref = true; };
        queueMicrotask(() => child.emit('spawn'));
        return child;
      } });
    assert.deepEqual(launched, [executable, ['https://music.youtube.com/'],
      { cwd: dirname(executable), detached: true, stdio: 'ignore', shell: false }]);
    assert.equal(unref, true);
  });
}

test('missing Chrome and process launch errors are reported without a default-browser fallback', async () => {
  await assert.rejects(launchBrowser({ platform: 'win32', env: {}, exists: () => false }), /not found/);
  await assert.rejects(launchBrowser({ platform: 'linux' }), /Windows/);
  await assert.rejects(launchBrowser({ platform: 'win32', env: { PROGRAMFILES: '/programs' }, exists: () => true,
    spawnProcess: () => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit('error', Error('Permission denied')));
      return child;
    } }), /Permission denied/);
});

test('paired startup wakes Chrome without racing the extension to create a music tab', async () => {
  let args;
  await launchBrowser({ openMusic: false, platform: 'win32', env: { PROGRAMFILES: '/programs' },
    exists: () => true, spawnProcess: (executable, argv, options) => {
      assert.equal(options.cwd, dirname(executable));
      args = argv;
      const child = new EventEmitter(); child.unref = () => {};
      queueMicrotask(() => child.emit('spawn')); return child;
    } });
  assert.deepEqual(args, []);
});

test('browser selection uses fixed executables and never falls back to Chrome or a caller path', async () => {
  for (const [browser, path] of [
    ['edge', 'Microsoft/Edge/Application/msedge.exe'], ['opera', 'Programs/Opera/opera.exe'],
    ['brave', 'BraveSoftware/Brave-Browser/Application/brave.exe'],
    ['vivaldi', 'Vivaldi/Application/vivaldi.exe'], ['firefox', 'Mozilla Firefox/firefox.exe'],
  ]) {
    const target = join('Apps', path);
    await launchBrowser({ browser, platform: 'win32', env: { LOCALAPPDATA: 'Apps' }, openMusic: false,
      exists: file => file === target || file.endsWith('chrome.exe'),
      spawnProcess: (file, args, options) => {
        assert.equal(file, target);
        assert.deepEqual(args, []);
        assert.equal(options.cwd, dirname(target), 'a running browser must not hold the plugin directory open');
        assert.equal(options.shell, false);
        const child = new EventEmitter(); child.unref = () => {};
        queueMicrotask(() => child.emit('spawn')); return child;
      } });
  }
  await assert.rejects(launchBrowser({ browser: '../example.exe', platform: 'win32', exists: () => true }), /Unsupported/);
});

test('inspector opens only the fixed store listing in the selected Chromium browser', async () => {
  const calls = [];
  const options = {
    platform: 'win32', env: { PROGRAMFILES: 'Apps' }, exists: () => true,
    spawnProcess(...args) {
      calls.push(args);
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('spawn'));
      return child;
    },
  };
  const request = browser => new Promise(resolve => {
    const controller = createDeckController({
      openStore: name => openExtensionStore(name, options), output: { send: resolve },
    });
    controller.handle({ event: 'sendToPlugin', action: 'io.github.minjungw00.musicdeckbridge.toggle', context: 'key',
      payload: { type: 'open-extension-store', browser, url: 'https://example.org', args: ['--other'] } });
  });
  for (const [browser, path] of [
    ['chrome', 'Google/Chrome/Application/chrome.exe'], ['edge', 'Microsoft/Edge/Application/msedge.exe'],
    ['brave', 'BraveSoftware/Brave-Browser/Application/brave.exe'], ['opera', 'Programs/Opera/opera.exe'],
    ['vivaldi', 'Vivaldi/Application/vivaldi.exe'],
  ]) {
    const reply = await request(browser);
    assert.deepEqual(reply.payload, { type: 'store-result', browser, ok: true });
    assert.equal(calls.length, 1);
    const [file, args, flags] = calls.pop();
    assert.equal(file, join('Apps', path));
    assert.equal(flags.cwd, dirname(file), 'opening the store must not lock the plugin directory');
    assert.equal(flags.shell, false);
    assert.equal(args.length, 1);
    const url = new URL(args[0]);
    assert.equal(url.origin + url.pathname, 'https://chromewebstore.google.com/detail/ldipcjgadbppphalmibkofhigjffnlca');
  }
  for (const browser of ['firefox', '../other.exe', '', 'unknown']) {
    assert.equal((await request(browser)).payload.ok, false);
  }
  await assert.rejects(openExtensionStore('edge', { ...options, exists: path => path.endsWith('chrome.exe') }), /not found/);
  assert.equal(calls.length, 0);
});
