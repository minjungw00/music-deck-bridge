import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import commandPolicy from '../chrome-extension/command-policy.js';

function loadPlaylistTabs(context) {
  const files = ['background/playlist-selection.js', 'background/playlist-tabs.js'];
  if (context.location.protocol === 'chrome-extension:') files.unshift('background/playlist-window.js');
  for (const file of files) {
    vm.runInNewContext(readFileSync(new URL('../chrome-extension/' + file, import.meta.url), 'utf8'), context, { filename: file });
  }
}

function popupCheck({ existing = 0, loading = false, duringWait, windows, windowClosed = false, timers, waitForTab } = {}) {
  const MUSIC_URL = 'https://music.youtube.com/';
  const url = MUSIC_URL + 'playlist?list=PL_one';
  const tab = { id: 8, url, windowId: 3, active: false, status: loading || !existing ? 'loading' : 'complete' };
  const opened = Array.from({ length: existing }, (_, i) => i ? { ...tab, id: 8 + i } : tab);
  const context = { ...timers, MusicDeckCommandPolicy: commandPolicy, URL, crypto, MusicDeckPageControls: { playerPlayback() {} },
    location: { protocol: windows ? 'chrome-extension:' : 'moz-extension:' },
    MusicDeckTabCommands: { MUSIC_URL, musicTabs: async () => opened.map(t => ({ ...t })) } };
  loadPlaylistTabs(context);
  const listeners = {}, events = [];
  let time = 0, allowed = true;
  const chrome = {
    windows,
    scripting: { executeScript: async () => { events.push('read'); return [{ result: 'present' }]; } },
    tabs: {
      ...Object.fromEntries(['onActivated', 'onRemoved', 'onUpdated', 'onMoved', 'onDetached'].map(name =>
        [name, { addListener(fn) { listeners[name] = fn; } }])),
      create: async options => {
        assert.equal(options.url, url);
        assert.equal(options.active, false);
        if (!windows) assert.equal(options.windowId, undefined);
        events.push('create');
        if (windowClosed) throw Error('Window closed');
        // With a PWA focused, Chrome can select an implicitly placed tab.
        const created = existing ? { ...tab, id: 8 + opened.length } : tab;
        if (windows && options.windowId !== tab.windowId) created.active = true;
        opened.push(created);
        return created;
      },
      get: async id => opened.find(t => t.id === id),
      query: async () => [{ id: 9, active: true, windowId: 3 }],
      remove: async id => events.push('close ' + id),
    },
  };
  const wait = async ms => {
    time += ms;
    duringWait?.(listeners, tab, () => { allowed = false; });
  };
  const tabs = context.MusicDeckPlaylistTabs.create({ chrome, wait: waitForTab || wait });
  const execution = { allowed: async () => allowed, budget: { current: () => time }, deadline: 9000 };
  const issues = [];
  const check = (run = () => events.push('run'), stale) => tabs.withPopupList('PL_one',
    { ...execution, reportIssue: issue => issues.push(issue) }, run, stale);
  return { check, events, tabs, listeners, issues, opened, chrome, execution };
}

test('an opted-in app-only check loads a minimized window and preserves user takeovers', async () => {
  for (const action of ['complete', 'cancel', 'restore', 'move', 'navigate', 'extra tab',
    'resize', 'late startup', 'restore during staging', 'navigate during staging']) {
    const handlers = new Map();
    const event = name => ({ addListener: fn => handlers.set(name, fn), removeListener: () => handlers.delete(name) });
    const win = { id: 4, type: 'popup', state: 'minimized', tabs: [] };
    const corrections = [];
    function duringWait() {
      const elapsed = execution.budget.current();
      if (action === 'navigate during staging') win.tabs[0].pendingUrl = 'https://example.org/';
      if (action !== 'late startup' || elapsed >= 70) {
        if (!corrections.length || action === 'restore during staging') win.state = 'normal';
      }
    }
    const windows = {
      onFocusChanged: event('focus'), onBoundsChanged: event('resize'),
      getLastFocused: async () => null, getAll: async () => [{ type: 'app', id: 7 }],
      async create(options) {
        events.push(options.state, options.focused);
        win.tabs.push({ id: 12, windowId: 4, url: options.url, active: true, highlighted: true, status: 'complete' });
        return win;
      },
      get: async () => win,
      update: async (_, change) => {
        corrections.push(execution.budget.current());
        return Object.assign(win, change);
      },
    };
    const { tabs, events, chrome, execution, opened, listeners } = popupCheck({ windows, duringWait });
    chrome.runtime = { getURL: path => 'chrome-extension://fixture/' + path };
    chrome.tabs.update = async (id, change) => {
      assert.ok(execution.budget.current() >= 80);
      assert.equal(win.state, 'minimized');
      const tab = Object.assign(win.tabs[0], change);
      opened.push(tab);
      return tab;
    };
    execution.appWindowId = 7;
    execution.allowed = async () => action !== 'cancel' || !win.tabs.length;
    await tabs.withPopupList('PL_one', execution, async ({ temporaryWindow, valid, inactive, tabId }) => {
      assert.equal(temporaryWindow, true);
      assert.equal(inactive, false);
      if (action === 'complete') {
        const edit = { toggle: true, mode: 'remove' };
        assert.equal(await tabs.waitForWindow(tabId, execution.allowed, true, edit), true);
        assert.equal(edit.minimizedList, true);
        assert.equal(edit.covered, true);
        assert.equal(win.state, 'minimized');
      }
      events.push('read');
      if (action === 'restore') handlers.get('focus')(4);
      if (action === 'resize') handlers.get('resize')({ id: 4, state: 'normal' });
      if (action === 'move') listeners.onDetached(12);
      if (action === 'navigate') opened[0].pendingUrl = 'https://example.org/';
      if (action === 'extra tab') win.tabs.push({ id: 13 });
      if (['restore', 'resize', 'move'].includes(action)) assert.equal(valid(), false);
    });
    if (action.endsWith('during staging')) {
      assert.deepEqual(events, ['minimized', false], action);
    } else {
      assert.deepEqual(events, ['minimized', false, ...(action === 'cancel' ? [] : ['read']),
        ...(['complete', 'cancel', 'late startup'].includes(action) ? ['close 12'] : [])], action);
    }
    assert.equal(corrections.length, action === 'navigate during staging' ? 0 : 1, action);
    if (action === 'complete') assert.ok(corrections[0] < 20, 'correct within the first frame or two');
    assert.equal(handlers.size, 0);
  }
});

for (const os of ['win', 'linux']) test(`only adjacent opted-in reads can reuse the staging window on ${os}`, async () => {
  for (const action of ['reuse', 'other song', 'toggle', 'disabled', 'restore', 'navigate', 'move', 'cancel', 'failed navigation']) {
    const timers = new Set(), focus = new Set(), bounds = new Set(), windows = new Map();
    const event = set => ({ addListener: fn => set.add(fn), removeListener: fn => set.delete(fn) });
    const { chrome, execution, opened, listeners, tabs } = popupCheck({
      timers: { setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn) },
      windows: {
        onFocusChanged: event(focus), onBoundsChanged: event(bounds),
        getAll: async () => [{ type: 'app', id: 7 }, ...windows.values()],
        getLastFocused: async () => [...windows.values()].find(w => w.type === 'normal'),
        get: async id => windows.get(id),
        async create({ url, type, state, focused }) {
          assert.equal(type, os === 'win' ? 'normal' : 'popup');
          assert.equal(state, 'minimized');
          assert.equal(focused, os === 'win' ? undefined : false);
          const id = windows.size + 10;
          const tab = { id, windowId: id, url, status: 'complete', active: true };
          opened.push(tab);
          windows.set(id, { id, type, tabs: [tab], state });
          return windows.get(id);
        },
      },
    });
    const staging = 'chrome-extension://fixture/background/playlist-window.html';
    chrome.runtime = { getURL: path => 'chrome-extension://fixture/' + path, getPlatformInfo: async () => ({ os }) };
    chrome.tabs.update = async (id, { url }) => {
      if (action === 'failed navigation' && url.endsWith('PL_two')) throw Error('navigation failed');
      listeners.onUpdated(id, { url, status: 'loading' });
      return Object.assign(await chrome.tabs.get(id), { url });
    };
    chrome.tabs.remove = async id => windows.delete(id);
    execution.appWindowId = 7;
    execution.windowGroup = 'song1';
    const reads = [];
    const read = id => tabs.withPopupList(id, execution, ({ tabId }) => reads.push(tabId));
    await read('PL_one');
    assert.equal(await tabs.appOnly(7), true);
    await tabs.openMissingList('PL_unrelated', async () => true);
    assert.equal(opened.length, 1, 'a managed key cannot add a tab to the temporary window');
    assert.equal(opened[0].url, staging);
    assert.equal(timers.size, 1);
    if (action === 'restore') for (const fn of focus) fn(10);
    if (action === 'navigate') opened[0].pendingUrl = 'https://example.org/';
    if (action === 'move') listeners.onDetached(10);
    if (action === 'other song') execution.windowGroup = 'song2';
    if (action === 'toggle') delete execution.windowGroup;
    if (action === 'disabled') delete execution.appWindowId;
    if (action === 'cancel') execution.allowed = async () => false;
    await read('PL_two');
    for (const fn of timers) fn();
    await new Promise(resolve => setImmediate(resolve));
    const taken = ['restore', 'move', 'navigate'].includes(action);
    assert.deepEqual(reads, action === 'reuse' ? [10, 10] :
      ['toggle', 'other song'].includes(action) ? [10, 11] : [10], action);
    assert.deepEqual([...windows.keys()], taken ? [10] : [], action);
    assert.equal(focus.size + bounds.size, 0, action);
  }
});

test('a focused Chrome PWA keeps fresh playlist checks in a normal window', async () => {
  const windows = { async getLastFocused(filter) {
    return filter?.windowTypes?.join() === 'normal' ? { id: 3, type: 'normal' } : { id: 7, type: 'app' };
  } };
  const { check, events } = popupCheck({ existing: 1, windows });
  await check(async ({ matchesPair }) => {
    assert.equal(await matchesPair(), true);
    events.push('read');
  }, { tabId: 8, end: 2300 });
  assert.deepEqual(events, ['create', 'read', 'close 9']);

  const closed = popupCheck({ windows, duringWait: (_, tab) => { tab.status = 'complete'; } });
  await closed.check();
  assert.deepEqual(closed.events, ['create', 'run', 'close 8']);
  const managed = popupCheck({ windows });
  await managed.tabs.openMissingList('PL_one', async () => true);
  assert.equal(managed.opened[0].active, false);
  assert.deepEqual(managed.events, ['create']);
});

test('background checks never fall back to an implicit Chrome tab without a suitable window', async () => {
  for (const target of [undefined, { id: 7, type: 'app' }, { id: 3, type: 'normal', incognito: true }]) {
    const windows = { async getLastFocused() {
      if (!target) throw Error('No normal window');
      return target;
    } };
    const { check, tabs, events, issues } = popupCheck({ windows });
    assert.equal((await check()).status, 'unknown');
    assert.deepEqual(issues, ['closed']);
    await tabs.openMissingList('PL_one', async () => true);
    assert.deepEqual(events, []);
  }
});

test('losing the destination window cancels the fresh read without retrying in the PWA', async () => {
  const windows = { getLastFocused: async () => ({ id: 3, type: 'normal' }) };
  const { check, events, issues } = popupCheck({ existing: 1, windows, windowClosed: true });
  const result = await check(undefined, { tabId: 8, end: 2300 });
  assert.equal(result.status, 'unknown');
  assert.deepEqual(issues, ['incomplete']);
  assert.deepEqual(events, ['create']);
});

test('a save check requires the original tab and its untouched temporary copy throughout', async () => {
  for (const change of ['third copy', 'replacement', 'activation', 'navigation']) {
    const { check, events, opened, listeners } = popupCheck({ existing: 1 });
    await check(async ({ tabId, matchesPair, end }) => {
      assert.equal(end, 2300);
      assert.equal(await matchesPair(), true);
      if (change === 'third copy') opened.push({ ...opened[0], id: 10 });
      if (change === 'replacement') opened[0].id = 11;
      if (change === 'activation') listeners.onActivated({ tabId, windowId: 3 });
      if (change === 'navigation') opened[1].pendingUrl = 'https://example.org/';
      assert.equal(await matchesPair(), false, change);
    }, { tabId: 8, end: 2300 });
    assert.deepEqual(events, ['activation', 'navigation'].includes(change) ? ['create'] : ['create', 'close 9']);
  }
});

test('popup leaves existing playlists alone, including ambiguous destinations', async () => {
  for (const existing of [1, 2]) {
    const { check, events, issues } = popupCheck({ existing });
    const result = await check();
    assert.deepEqual(issues, existing === 1 ? [] : ['multiple']);
    assert.deepEqual(events, existing === 1 ? ['run'] : []);
    if (existing > 1) assert.equal(result.status, 'unknown');
  }
});

test('open-list observations skip a popup-owned tab until the user takes it over', async () => {
  const { check, tabs, listeners, events } = popupCheck({ duringWait: (_, tab) => { tab.status = 'complete'; } });
  await check(async ({ tabId }) => {
    assert.equal(await tabs.readOpenList(tabId, 'PL_one', 'aaaaaaaaaaa'), undefined);
    listeners.onActivated({ tabId, windowId: 3 });
    assert.equal(await tabs.readOpenList(tabId, 'PL_one', 'aaaaaaaaaaa'), 'present');
  });
  assert.deepEqual(events, ['create', 'read']);
});

test('a queued check with no time left for loading does not open a temporary tab', async () => {
  const { check, execution, events, issues } = popupCheck();
  execution.deadline = 2000;
  assert.equal((await check()).status, 'unknown');
  assert.deepEqual(events, []);
  assert.deepEqual(issues, ['incomplete']);
});

test('popup waits for a loading user tab and stops on navigation or timeout without closing it', async () => {
  for (const scenario of ['ready', 'navigate', 'timeout']) {
    const { check, events } = popupCheck({ existing: 1, loading: true, duringWait: (_, tab) => {
      if (scenario === 'ready') tab.status = 'complete';
      if (scenario === 'navigate') tab.url += '&list=PL_other';
    } });
    const result = await check();
    assert.deepEqual(events, scenario === 'ready' ? ['run'] : []);
    if (scenario === 'timeout') assert.equal(result.status, 'unknown');
  }
});

test('only a known inactive destination can start a covered edit in another tab', async () => {
  for (const windows of [undefined, {}]) {
    const { check, tabs, listeners, events } = popupCheck({ existing: 1, windows });
    await check(async ({ tabId, inactive }) => {
      assert.equal(await tabs.watchSelection(tabId, true), undefined);
      const change = await tabs.watchSelection(tabId, true, inactive);
      assert.equal(change.prior, 9);
      listeners.onActivated({ tabId, windowId: 3 });
      listeners.onActivated({ tabId: 9, windowId: 3 });
      assert.equal(change.interrupted, true);
      await tabs.restoreSelection(change);
    });
    assert.deepEqual(events, []);
  }
});

test('popup cleans up on timeout, cancellation or a failed operation', async () => {
  for (const duringWait of [undefined, (_, tab, revoke) => revoke()]) {
    const { check, events } = popupCheck({ duringWait });
    const result = await check();
    assert.equal(result?.status, duringWait ? undefined : 'unknown');
    assert.deepEqual(events, ['create', 'close 8']);
  }
  const { check, events } = popupCheck({ duringWait: (_, tab) => { tab.status = 'complete'; } });
  await assert.rejects(check(async () => { throw new Error('interrupted'); }), /interrupted/);
  assert.deepEqual(events, ['create', 'close 8']);
});

test('completion wakes only the owned temporary tab and rechecks ownership before inspecting', async () => {
  for (const takeover of [false, true]) {
    const waiting = Promise.withResolvers();
    const fallback = Promise.withResolvers();
    const { check, events, listeners, opened } = popupCheck({
      waitForTab() { waiting.resolve(); return fallback.promise; },
    });
    const done = check();
    await waiting.promise;
    opened[0].status = 'complete';
    listeners.onUpdated(9, { status: 'complete' });
    await new Promise(setImmediate);
    assert.deepEqual(events, ['create']);
    listeners.onUpdated(8, { status: 'complete' });
    if (takeover) listeners.onActivated({ tabId: 8, windowId: 3 });
    await new Promise(setImmediate);
    const beforePoll = [...events];
    fallback.resolve();
    await done;
    assert.deepEqual(beforePoll, takeover ? ['create'] : ['create', 'run', 'close 8']);
  }
});

test('popup abandons a temporary tab after user interaction even when its final state looks unchanged', async () => {
  for (const duringWait of [
    l => l.onActivated({ tabId: 8, windowId: 3 }),
    l => l.onUpdated(8, { url: 'https://example.org/' }),
    l => l.onUpdated(8, { pinned: true }),
    l => l.onUpdated(8, { audible: true }),
    l => l.onMoved(8),
    l => l.onDetached(8),
    l => l.onRemoved(8),
    (_, tab) => { tab.pendingUrl = 'https://example.org/'; },
  ]) {
    const { check, events } = popupCheck({ duringWait });
    await check();
    assert.deepEqual(events, ['create']);
  }
});

test('a menu switch restores the prior tab unless the user switched away and back', async () => {
  for (const interrupted of [false, true]) {
    const { tabs, opened, listeners, chrome, execution } = popupCheck({ existing: 1 });
    const [list] = opened;
    const prior = { id: 9, windowId: list.windowId, active: true };
    const selections = [];
    chrome.windows = { get: async () => ({ state: 'normal' }) };
    chrome.tabs.get = async id => id === prior.id ? prior : list;
    function activate(tabId) {
      list.active = tabId === list.id;
      prior.active = tabId === prior.id;
      listeners.onActivated({ tabId, windowId: list.windowId });
    }
    chrome.tabs.update = async id => { selections.push(id); activate(id); };
    const change = await tabs.watchSelection(list.id, false, true);
    await tabs.revealMenu(change, 'PL_one', new Promise(() => {}), async () => true, execution.allowed);
    assert.equal(tabs.temporarySelection(list), true);
    if (interrupted) {
      activate(prior.id);
      activate(list.id);
      assert.equal(tabs.temporarySelection(list), false);
    }
    await tabs.restoreSelection(change);
    assert.deepEqual(selections, interrupted ? [list.id] : [list.id, prior.id]);
    assert.equal(list.active, interrupted);
    assert.ok(!tabs.temporarySelection(list));
  }
});

function windowCheck({ protocol = 'moz-extension:', active = true, minimized = false } = {}) {
  const context = { MusicDeckCommandPolicy: commandPolicy, location: { protocol }, MusicDeckTabCommands: {} };
  loadPlaylistTabs(context);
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

test('inactive tabs and Chromium operations without a Save keep the ordinary menu path', async () => {
  for (const options of [{ active: false }, { protocol: 'chrome-extension:' }]) {
    assert.deepEqual(await windowCheck(options)(), { ready: true, restored: 0, waited: false });
  }
});

test('Chromium uses a covered save only for the active hidden document, including a toggle', async () => {
  const protocol = 'chrome-extension:';
  for (const toggle of [false, true]) {
    for (const active of [true, false]) {
      const edit = { mode: 'save', toggle };
      const result = await windowCheck({ protocol, active })(null, false, edit);
      assert.deepEqual(result, { ready: true, restored: 0, waited: false });
      assert.equal(Boolean(edit.covered), active);
    }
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

test('a minimized Firefox window only allows the preselected menu-free inactive removal', async () => {
  for (const active of [false, true]) {
    for (const covered of [false, true]) {
      const check = windowCheck({ active, minimized: true });
      const result = await check(null, false, { mode: 'remove', toggle: true, covered });
      assert.equal(result.ready, covered && !active);
      assert.equal(result.restored, 0);
    }
  }
});

async function coveredEdit({ switchAt, protocol = 'moz-extension:', fallback = true, remote = false, switchTab = false,
  hidden = true, reveal = true }) {
  const tab = { id: 8, active: true, windowId: 3, status: 'complete' };
  const list = { ...tab, id: 9, active: false, url: 'https://music.youtube.com/playlist?list=PL_one' };
  const context = vm.createContext({
    location: { protocol }, URL, crypto, TextEncoder,
    MusicDeckTabCommands: { musicTabs: async () => remote ? [list] : [] }, MusicDeckPageControls: {},
    setTimeout: setImmediate,
  });
  for (const path of ['command-policy', 'track-identity']) {
    vm.runInContext(readFileSync(new URL('../chrome-extension/' + path + '.js', import.meta.url), 'utf8'), context);
  }
  loadPlaylistTabs(context);
  vm.runInContext(readFileSync(new URL('../chrome-extension/background/playlist-commands.js', import.meta.url), 'utf8'), context);
  const document = { hidden };
  const calls = [];
  let activate, callsToAllowed = 0;
  function select(id) {
    tab.active = id === tab.id;
    list.active = id === list.id;
    activate({ windowId: tab.windowId, tabId: id });
  }
  const chrome = {
    tabs: {
      get: async id => ({ ...(id === tab.id ? tab : list) }), query: async () => [tab],
      update: async () => assert.fail('unexpected tab switch'),
      onActivated: { addListener(fn) { activate = fn; } },
      onUpdated: { addListener() {} }, onRemoved: { addListener() {} },
    },
    windows: { get: async () => ({ state: 'normal' }) },
    scripting: { executeScript: async ({ func, world, args, target }) => {
      if (world === 'ISOLATED') {
        const window = { __MUSIC_DECK_BRIDGE_BIND__: () => ({ pageId: 'page' }) };
        return [{ result: vm.runInNewContext('(' + func + ')()', { document, window, performance }) }];
      }
      const [request] = args;
      const phase = request.phase;
      if (remote) {
        assert.equal(target.tabId, phase === 'verify' ? tab.id : list.id);
        if (phase === 'inspect') return [{ result: 'present' }];
        if (phase === 'verify' || phase === 'edited') return [{ result: { ok: true } }];
        if (phase === 'commit') {
          calls.push(request.covered ? 'direct' : 'menu');
          return [{ result: { ok: true, status: 'removed' } }];
        }
      }
      calls.push(phase === 'prepare' && request.covered ? 'covered' : phase);
      if (phase === 'prepare') {
        if (request.covered) {
          if (switchAt === 'prepare' || switchAt === 'return') select(9);
          if (switchAt === 'return') select(tab.id);
          if (fallback) {
            if (reveal) document.hidden = !tab.active;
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
    playlist: remote ? { mode: 'toggle', expected: 'present', id: 'PL_one', switchTab } :
      { mode: 'save', id: 'PL_one', reportResult: true },
  }, diagnostic, {
    allowed: async () => {
      if (switchAt === 'verify' && calls.length && !document.hidden && tab.active) select(9);
      return ++callsToAllowed < 20;
    },
    onAccepted() {}, deadline: 9000, budget: { current: () => 0, deadlines: () => ({ dispatchBy: 9000 }) },
  });
  return { calls, reason: diagnostic.reason };
}

for (const protocol of ['moz-extension:', 'chrome-extension:']) {
  test(`${protocol} Deck toggle removes from an inactive list without waiting for a menu or selecting the tab`, async () => {
    for (const switchTab of [false, true]) {
      const options = { protocol, remote: true, switchTab, fallback: false };
      assert.deepEqual(await coveredEdit(options), { calls: ['covered', 'direct'], reason: undefined });
      assert.deepEqual(await coveredEdit({ ...options, switchAt: 'return' }),
        { calls: ['covered', 'cancel'], reason: 'player-changed' });
    }
    assert.deepEqual(await coveredEdit({ protocol, remote: true }), { calls: ['covered', 'prepare', 'menu'], reason: undefined });
  });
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

test('a covered Chromium save never opens a normal menu until exposed or retries a commit', async () => {
  const protocol = 'chrome-extension:';
  assert.deepEqual(await coveredEdit({ protocol, hidden: false }), { calls: ['prepare', 'commit'], reason: undefined });
  assert.deepEqual(await coveredEdit({ protocol, fallback: false }), { calls: ['covered', 'commit'], reason: undefined });
  assert.deepEqual(await coveredEdit({ protocol, reveal: false }), { calls: ['covered'], reason: 'player-changed' });
  assert.deepEqual(await coveredEdit({ protocol }), { calls: ['covered', 'prepare', 'commit'], reason: undefined });
  assert.deepEqual(await coveredEdit({ protocol, fallback: false, switchAt: 'return' }),
    { calls: ['covered', 'cancel'], reason: 'player-changed' });
});
