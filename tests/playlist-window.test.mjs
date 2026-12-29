import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../chrome-extension/background/playlist-tabs.js', import.meta.url), 'utf8');

function windowCheck({ protocol = 'moz-extension:', active = true, minimized = false } = {}) {
  const context = { location: { protocol }, MusicDeckTabCommands: {} };
  vm.runInNewContext(source, context);
  const tab = { id: 8, active, windowId: 3 };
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
  return async (duringWait, restore = false) => {
    const wait = async ms => {
      time += ms;
      duringWait?.({ tab, document, revoke() { authorized = false; } });
    };
    const tabs = context.MusicDeckPlaylistTabs.create({ chrome, wait });
    const ready = await tabs.waitForWindow(tab.id, async () => authorized && time < 800, restore);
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
