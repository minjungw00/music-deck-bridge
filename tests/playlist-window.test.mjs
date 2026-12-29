import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../chrome-extension/background/playlist-tabs.js', import.meta.url), 'utf8');

function windowCheck({ protocol = 'moz-extension:', active = true, minimized = false } = {}) {
  const context = { location: { protocol }, MusicDeckTabCommands: {} };
  vm.runInNewContext(source, context);
  const tab = { id: 8, active, windowId: 3, status: 'complete' };
  const document = { hidden: true };
  let time = 0, restored = 0, authorized = true;
  const chrome = {
    tabs: { get: async () => tab },
    windows: {
      get: async () => ({ state: minimized ? 'minimized' : 'normal' }),
      update: async (id, options) => {
        assert.equal(id, tab.windowId);
        assert.deepEqual({ ...options }, { state: 'normal' });
        restored++;
        minimized = false;
      },
    },
    scripting: { executeScript: async ({ func, world, target }) => {
      assert.equal(world, 'ISOLATED');
      assert.equal(target.tabId, tab.id);
      return [{ result: vm.runInNewContext('(' + func + ')()', { document }) }];
    } },
  };
  return async (duringWait, restore = false, edit) => {
    const wait = async ms => {
      time += ms;
      duringWait?.({ tab, document, revoke() { authorized = false; } });
    };
    const tabs = context.MusicDeckPlaylistTabs.create({ chrome, wait });
    const ready = await tabs.waitForWindow(tab.id, async () => authorized && time < 800, restore, edit);
    return { ready, restored, waited: time > 0 };
  };
}

test('a covered active Firefox tab cannot open a playlist menu until visible', async () => {
  assert.deepEqual(await windowCheck()(), { ready: false, restored: 0, waited: true });
  const reveal = ({ document }) => { document.hidden = false; };
  assert.deepEqual(await windowCheck()(reveal), { ready: true, restored: 0, waited: true });
  assert.deepEqual(await windowCheck({ minimized: true })(reveal, true), { ready: true, restored: 1, waited: true });
});

test('switching away or losing authorization while covered cancels menu preparation', async () => {
  assert.equal((await windowCheck()(({ tab }) => { tab.active = false; })).ready, false);
  assert.equal((await windowCheck()(({ revoke }) => revoke())).ready, false);
});

test('inactive playlist tabs and Chromium keep their existing background menu path', async () => {
  for (const options of [{ active: false }, { protocol: 'chrome-extension:' }]) {
    assert.deepEqual(await windowCheck(options)(), { ready: true, restored: 0, waited: false });
  }
});

test('a covered active Firefox tab can prepare a menu-free edit before becoming visible', async () => {
  const edit = { mode: 'save' };
  assert.deepEqual(await windowCheck()(null, false, edit), { ready: true, restored: 0, waited: false });
  assert.equal(edit.covered, true);
  for (const options of [{ active: false }, { protocol: 'chrome-extension:' }, { minimized: true }]) {
    const command = { mode: 'remove' };
    const result = await windowCheck(options)(null, false, command);
    assert.equal(command.covered, undefined);
    assert.equal(result.ready, !options.minimized);
  }
});

test('a minimized Chromium toggle can remove without restoring, but other edits still wait', async () => {
  const options = { protocol: 'chrome-extension:', minimized: true };
  for (const active of [true, false]) {
    const edit = { mode: 'remove', toggle: true };
    assert.deepEqual(await windowCheck({ ...options, active })(null, false, edit),
      { ready: true, restored: 0, waited: false });
    assert.equal(edit.covered, true);
  }
  for (const edit of [{ mode: 'save', toggle: true }, { mode: 'remove' }, undefined]) {
    assert.deepEqual(await windowCheck(options)(null, false, edit), { ready: false, restored: 0, waited: true });
  }
  const restore = { mode: 'remove', toggle: true };
  assert.deepEqual(await windowCheck(options)(null, true, restore), { ready: true, restored: 1, waited: true });
  assert.equal(restore.covered, undefined);
});

async function coveredEdit({ switchAt, fallback = true }) {
  const context = vm.createContext({
    location: { protocol: 'moz-extension:' }, URL, crypto, TextEncoder,
    MusicDeckTabCommands: { musicTabs: async () => [] }, MusicDeckPageControls: {},
    setTimeout: fn => queueMicrotask(fn),
  });
  for (const path of ['command-policy', 'track-identity', 'background/playlist-tabs', 'background/playlist-commands']) {
    vm.runInContext(readFileSync(new URL('../chrome-extension/' + path + '.js', import.meta.url), 'utf8'), context);
  }
  const tab = { id: 8, active: true, windowId: 3, status: 'complete' };
  const document = { hidden: true };
  const calls = [];
  let activate, callsToAllowed = 0;
  function select(id) {
    tab.active = id === tab.id;
    activate({ windowId: tab.windowId, tabId: id });
  }
  const chrome = {
    tabs: {
      get: async () => ({ ...tab }), onActivated: { addListener(fn) { activate = fn; } },
      onUpdated: { addListener() {} }, onRemoved: { addListener() {} },
    },
    windows: { get: async () => ({ state: 'normal' }) },
    scripting: { executeScript: async ({ func, world, args }) => {
      if (world === 'ISOLATED') {
        const window = { __MUSIC_DECK_BRIDGE_BIND__: () => ({ pageId: 'page' }) };
        return [{ result: vm.runInNewContext('(' + func + ')()', { document, window, performance }) }];
      }
      const [request] = args;
      const phase = request.phase;
      calls.push(phase === 'prepare' && request.covered ? 'covered' : phase);
      if (phase === 'prepare') {
        if (request.covered) {
          if (switchAt === 'prepare' || switchAt === 'return') select(9);
          if (switchAt === 'return') select(tab.id);
          if (fallback) {
            document.hidden = !tab.active;
            return [{ result: { ok: false, status: 'needs-window' } }];
          }
        }
        return [{ result: { ok: true, status: 'ready' } }];
      }
      return [{ result: { ok: true, status: 'saved' } }];
    } },
  };
  const diagnostic = {};
  await context.MusicDeckPlaylistCommands.create(chrome).execute(tab, {
    source: 'deck', preferredTabId: 8, pageId: 'page', trackEpoch: 'aa', playerKey: 'aaaaaaaaaaa',
    playlist: { mode: 'save', id: 'PL_one', reportResult: true },
  }, diagnostic, {
    allowed: async () => {
      if (switchAt === 'verify' && calls.length && !document.hidden && tab.active) select(9);
      return ++callsToAllowed < 20;
    },
    onAccepted() {}, deadline: 9000, budget: { current: () => 0, deadlines: () => ({ dispatchBy: 9000 }) },
  });
  return { calls, reason: diagnostic.reason };
}

test('a tab change during covered preparation prevents fallback and commit even after switching back', async () => {
  for (const switchAt of ['prepare', 'return', 'verify']) {
    assert.deepEqual(await coveredEdit({ switchAt }), { calls: ['covered'], reason: 'player-changed' }, switchAt);
  }
  assert.deepEqual(await coveredEdit({ switchAt: 'prepare', fallback: false }),
    { calls: ['covered', 'cancel'], reason: 'player-changed' });
});

test('uncovering the same Firefox tab allows one visible fallback and one commit', async () => {
  assert.deepEqual(await coveredEdit({}), { calls: ['covered', 'prepare', 'commit'], reason: undefined });
});
