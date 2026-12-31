'use strict';
(function (root) {
  const { playlistPolicy } = root.MusicDeckCommandPolicy;
  const { musicTabs, MUSIC_URL } = root.MusicDeckTabCommands;
  const chromium = root.location?.protocol === 'chrome-extension:';

  // A managed Deck tab can stay open. Temporary tabs belong to one
  // lookup or guarded toggle, until the user takes over.
  function create({ chrome, wait }) {
    async function playlistTabs(id) {
      const tabs = await musicTabs(chrome);
      return tabs?.filter(tab => {
        if (!tab.url) return false;
        const url = new URL(tab.url);
        const lists = url.searchParams.getAll('list');
        return url.pathname === '/playlist' && lists.length === 1 && lists[0] === id;
      });
    }

    const loaded = tab => !tab.discarded && !tab.frozen && tab.status === 'complete';

    // A read or toggle needs one existing, unambiguous playlist document.
    async function playlistTab(id, reportIssue) {
      const matches = await playlistTabs(id);
      const tab = matches?.length === 1 && matches[0];
      if (tab && loaded(tab)) return tab.id;
      if (matches) reportIssue?.(!matches.length ? 'closed' : matches.length > 1 ? 'multiple' : 'incomplete');
      return null;
    }

    // Forget ownership when the user takes over, navigates or closes it.
    const managedLists = new Map();
    const switches = new Map();
    const canTrack = chrome.tabs?.onActivated && chrome.tabs.onRemoved && chrome.tabs.onUpdated;
    if (canTrack) {
      chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
        const change = switches.get(windowId);
        if (change?.selecting && change.target === tabId && !change.activated) {
          change.activated = true;
          return;
        }
        if (change) change.interrupted = true;
        managedLists.delete(tabId);
      });
      chrome.tabs.onRemoved.addListener(tabId => managedLists.delete(tabId));
      chrome.tabs.onUpdated.addListener((tabId, change) => {
        const owner = managedLists.get(tabId);
        if (change.audible || change.pinned || (change.url && change.url !== owner?.url) ||
            (owner?.loaded && change.status === 'loading')) managedLists.delete(tabId);
      });
      chrome.tabs.onMoved?.addListener(tabId => managedLists.delete(tabId));
      chrome.tabs.onDetached?.addListener(tabId => managedLists.delete(tabId));
    }

    async function appOnly(windowId) {
      if (!chromium || !Number.isInteger(windowId)) return false;
      const windows = await chrome.windows.getAll();
      return !windows.some(w => w.type === 'normal') &&
        windows.some(w => w.id === windowId && w.type === 'app' && !w.incognito);
    }

    // A PWA has no tab strip. A dedicated popup owns just its initial tab.
    // Chromium can undo the initial minimization while showing the window,
    // so finish staging on an extension page before loading any playlist.
    async function openWindowList(url, appWindowId, allowed) {
      if (!await appOnly(appWindowId) || !await allowed(true)) return;
      const staging = chrome.runtime.getURL('background/playlist-window.html');
      const win = await chrome.windows.create({ type: 'popup', focused: false, state: 'minimized', url: staging });
      const id = win.tabs?.[0]?.id;
      if (id == null) return;
      const current = async () => {
        const w = await chrome.windows.get(win.id, { populate: true }).catch(() => null);
        if (w?.type !== 'popup' || w.tabs?.length !== 1 || w.tabs[0].id !== id) return;
        const tab = w.tabs[0];
        if (!tab.pinned && !tab.audible && (tab.pendingUrl || tab.url) === staging) return w;
      };
      let navigated = false, corrected = false;
      async function minimizeStagingWindow() {
        const w = await current();
        if (!w) return false;
        if (w.state === 'minimized') return true;
        // A second restore may be intentional. Leave that window alone.
        if (corrected) return false;
        await chrome.windows.update(win.id, { state: 'minimized' });
        corrected = true;
        return true;
      }
      try {
        // Creation can report minimized just before Chromium shows the popup.
        // Correct it early, retaining the full staging delay for late startups.
        await wait(8);
        await minimizeStagingWindow();
        await wait(72);
        if (!await minimizeStagingWindow()) return;
        if (!await allowed(true)) return;
        const ready = await current();
        if (ready?.state !== 'minimized' || ready.focused) return;
        const tab = await chrome.tabs.update(id, { url });
        navigated = true;
        return { tab, windowId: win.id, staging };
      } finally {
        if (!navigated) {
          const w = await current();
          if (w && (!corrected || (w.state === 'minimized' && !w.focused))) {
            await chrome.tabs.remove(id).catch(() => {});
          }
        }
      }
    }

    async function openBackgroundList(url, allowed, appWindowId) {
      const options = { url, active: false };
      // With a PWA focused, Chrome can select the new tab despite active:false
      // if it has to choose the destination window itself.
      if (chromium) {
        const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
        if (!win && Number.isInteger(appWindowId)) {
          return await openWindowList(url, appWindowId, allowed).catch(() => null) || null;
        }
        if (win?.type !== 'normal' || win.incognito || !Number.isInteger(win.id) || win.id < 0) return null;
        options.windowId = win.id;
      }
      if (!await allowed(true)) return;
      const tab = await chrome.tabs.create(options).catch(() => null);
      return tab && { tab };
    }

    async function openMissingList(id, allowed) {
      if ((await playlistTabs(id))?.length !== 0) return;
      const url = MUSIC_URL + 'playlist?list=' + id;
      const { tab } = await openBackgroundList(url, allowed) || {};
      if (canTrack && tab?.id != null && !tab.active) managedLists.set(tab.id, { url });
    }

    // Keep the takeover listeners and cleanup together. Ownership is tied
    // to this operation, even if another check later sees the same tab ID.
    function trackTemporaryList({ tab, windowId, staging }, url) {
      const owner = { url, popup: true, windowId, loaded: false };
      managedLists.set(tab.id, owner);
      const owned = () => managedLists.get(tab.id) === owner;
      const temporaryWindow = windowId != null;
      const stillMinimized = async () => {
        if (!temporaryWindow) return true;
        const win = await chrome.windows.get(windowId, { populate: true }).catch(() => null);
        return win?.state === 'minimized' && !win.focused && win.tabs?.length === 1 && win.tabs[0].id === tab.id;
      };
      const releaseWindow = id => {
        if (id === windowId && owned()) managedLists.delete(tab.id);
      };
      const resized = win => { if (win.state !== 'minimized') releaseWindow(win.id); };
      if (temporaryWindow) {
        chrome.windows.onFocusChanged.addListener(releaseWindow);
        chrome.windows.onBoundsChanged.addListener(resized);
      }
      const untouched = current => owned() && current?.id === tab.id && current.windowId === tab.windowId &&
        (temporaryWindow || (!current.active && !current.highlighted)) && !current.pinned && !current.audible &&
        (!current.pendingUrl || current.pendingUrl === url) &&
        (current.url === url || (!owner.loaded && current.pendingUrl === url &&
          (!current.url || current.url === 'about:blank' || current.url === staging)));
      function markLoaded(current) {
        if (!untouched(current)) return false;
        owner.loaded = true;
        return true;
      }
      async function release() {
        // Losing a tab during cleanup must not change an edit receipt.
        const current = owned() && await stillMinimized() && await chrome.tabs.get(tab.id).catch(() => null);
        if (temporaryWindow) {
          chrome.windows.onFocusChanged.removeListener(releaseWindow);
          chrome.windows.onBoundsChanged.removeListener(resized);
        }
        if (untouched(current)) await chrome.tabs.remove(tab.id).catch(() => {});
        if (owned()) managedLists.delete(tab.id);
      }
      return { valid: owned, isWindow: temporaryWindow, stillMinimized, untouched, markLoaded, release };
    }

    async function withPopupList(id, { allowed, budget, deadline, cached, reportIssue, appWindowId }, run, stale) {
      const matches = await playlistTabs(id);
      if (!matches) return;
      if (matches.length > 1) {
        reportIssue?.('multiple');
        return { ok: true, status: 'unknown' };
      }
      let [tab] = matches;
      // Only a read can request a second document. Keep the original tab
      // intact and reject any other copy, including during the final scan.
      if (stale) {
        const original = managedLists.get(stale.tabId);
        if (tab?.id !== stale.tabId || !loaded(tab) || tab.pendingUrl || original?.popup || original?.refreshing ||
            budget.current() >= stale.end) return;
        tab = undefined;
      }
      const url = MUSIC_URL + 'playlist?list=' + id;
      let temporary;
      if (!tab) {
        const hit = !stale && cached?.();
        if (hit) return hit;
        if (!canTrack || !chrome.tabs.get || !chrome.tabs.remove) return { ok: true, status: 'unknown' };
        const opened = await openBackgroundList(url, allowed, appWindowId);
        if (opened === null) {
          reportIssue?.(stale ? 'incomplete' : 'closed');
          return { ok: true, status: 'unknown' };
        }
        tab = opened?.tab;
        if (tab?.id == null || (tab.active && opened.windowId == null)) return;
        temporary = trackTemporaryList(opened, url);
      }
      const valid = temporary?.valid ?? (() => true);
      async function matchesPair() {
        const copies = await playlistTabs(id);
        return valid() && copies?.length === 2 &&
          copies.some(t => t.id === stale.tabId && loaded(t) && !t.pendingUrl) &&
          copies.some(t => t.id === tab.id && loaded(t) && temporary.untouched(t));
      }
      try {
        // Share a single wait budget between document load and shelf rendering.
        // Keep the original tab binding even if another copy appears.
        const end = stale?.end ?? Math.min(deadline - 2000, budget.current() + 6000);
        const destination = temporary ? url : tab.url;
        while (valid() && budget.current() < end && await allowed()) {
          const current = await chrome.tabs.get(tab.id).catch(() => null);
          if (!current || !valid() || (current.pendingUrl && current.pendingUrl !== destination)) return;
          if (!temporary && current.url !== destination) return;
          if (current.discarded || current.frozen) break;
          if (loaded(current) && !current.pendingUrl && current.url === destination) {
            if (temporary && !temporary.markLoaded(current)) return;
            if (!await allowed(true)) return;
            if (temporary && (!await temporary.stillMinimized() || !valid())) return;
            return await run({ tabId: tab.id, inactive: !current.active,
              temporary: Boolean(temporary), temporaryWindow: !!temporary?.isWindow, valid, end,
              ...(stale && { matchesPair }) });
          }
          await wait(250);
        }
        if (valid() && await allowed(true)) {
          reportIssue?.('incomplete');
          return { ok: true, status: 'unknown' };
        }
      } finally {
        if (temporary) await temporary.release();
      }
    }

    // Reloading replaces the page-local edit guard. Carry the receipt into
    // each replacement document so stale rows cannot reverse a confirmed edit.
    async function refreshManagedList(tabId, { id, videoId }, change) {
      const owner = managedLists.get(tabId);
      if (!owner || owner.popup || owner.url !== MUSIC_URL + 'playlist?list=' + id || owner.refreshing) return;
      const owned = () => managedLists.get(tabId) === owner;
      async function reload() {
        if (!owned() || await playlistTab(id) !== tabId) return false;
        const tab = await chrome.tabs.get(tabId);
        if (!owned() || tab.url !== owner.url || tab.active || tab.highlighted || tab.pinned || tab.audible ||
            tab.discarded || tab.frozen || tab.pendingUrl || tab.status !== 'complete') return false;
        await chrome.tabs.reload(tabId, { bypassCache: true });
        return true;
      }
      owner.refreshing = videoId;
      try {
        await wait(500);
        if (!await reload()) return;
        let retried = false;
        for (let attempt = 0; attempt < 6; attempt++) {
          await wait(650);
          if (!owned()) return;
          const status = await Promise.race([
            readMembership(id, videoId, { refreshing: owner, change }).catch(() => 'unknown'),
            wait(1100),
          ]);
          if (!owned()) return;
          if (status && status !== 'unknown' && status !== change.before) return;
          // Never retry the write. Allow slow loads to settle before one
          // final refresh, and only while this exact tab is still ours.
          const unsettled = attempt >= 1 && (change.before === 'absent' || change.removedEntry);
          if (!retried && (status === change.before || unsettled)) retried = await reload();
        }
      } finally {
        delete owner.refreshing;
      }
    }

    let membershipRevision;
    // Avoid caching an unknown key for 30 seconds just because its first
    // automatic check coincided with our own reload. Only reads wait here.
    async function displayMembership(id, videoId, budget, deadline, reportIssue) {
      const url = MUSIC_URL + 'playlist?list=' + id;
      const end = Math.min(deadline - 1000, budget.current() + 2400);
      while ([...managedLists.values()].some(owner => owner.url === url && owner.refreshing === videoId)) {
        if (budget.current() >= end) {
          reportIssue?.('incomplete');
          return 'unknown';
        }
        await wait(120);
      }
      return readMembership(id, videoId, { reportIssue });
    }

    async function readMembership(id, videoId, { refreshing, change, expectedTabId, reportIssue }) {
      // The popup already reads and publishes its own temporary list.
      // A user taking over the tab releases it for normal observation.
      const expected = managedLists.get(expectedTabId);
      if (expected?.popup || expected?.refreshing === videoId) return;
      const tabId = await playlistTab(id, reportIssue);
      if (tabId == null || (expectedTabId != null && tabId !== expectedTabId)) return 'unknown';
      const owner = managedLists.get(tabId);
      if (refreshing ? owner !== refreshing : owner?.refreshing === videoId) return 'unknown';
      const revision = membershipRevision ??= crypto.randomUUID();
      const [read] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] }, world: 'MAIN', func: root.MusicDeckPageControls.playerPlayback,
        args: [{ type: 'playlist-membership', id, videoId, revision, ...(change && { change }) }],
      });
      if (await playlistTab(id, reportIssue) !== tabId || revision !== membershipRevision) return 'unknown';
      if (read?.result === 'unknown') reportIssue?.('incomplete');
      return playlistPolicy.readStatus(read?.result);
    }

    // Each document needs its own time origin and ticks, with the same
    // command deadline. Never navigate the player to edit a second tab.
    async function playlistPage(tabId, budget, deadline) {
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] }, world: 'ISOLATED',
        func: () => ({ ...window.__MUSIC_DECK_BRIDGE_BIND__?.(), originTime: performance.timeOrigin,
          pageTicks: performance.now() }),
      });
      const binding = frame?.result;
      if (!binding?.originTime) return;
      const timing = budget.deadlines(deadline, binding.pageTicks);
      const target = frame.documentId ? { tabId, documentIds: [frame.documentId] } : { tabId, frameIds: [0] };
      async function invoke(request) {
        // Post-click reads and the stale-list guard cannot trigger a write.
        const dispatchBy = ['edited', 'result'].includes(request.phase) ? timing.expiresAt : timing.dispatchBy;
        const [response] = await chrome.scripting.executeScript({ target, world: 'MAIN',
          func: root.MusicDeckPageControls.playerPlayback,
          args: [{ ...request, originTime: binding.originTime, ...timing, dispatchBy }] });
        return response?.result;
      }
      return { tabId, pageId: binding.pageId, timing, invoke, remaining: () => budget.expiresAt - budget.current() };
    }

    // Firefox can defer menus until a covered window is exposed. Chromium
    // can also put an automatically opened playlist in a minimized window.
    // Only a toggle removal already has an inspected destination there.
    async function hidden(tabId) {
      const [frame] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] }, world: 'ISOLATED', func: () => document.hidden,
      });
      return frame?.result;
    }

    async function waitForWindow(tabId, allowed, restore, edit) {
      let covered = false;
      while (await allowed()) {
        const tab = await chrome.tabs.get(tabId);
        if (covered && !tab.active) return false;
        if (Number.isInteger(tab.windowId) && (await chrome.windows.get(tab.windowId)).state === 'minimized') {
          // The only tab in our minimized popup is active. The window
          // state and ownership, not document.hidden, establish coverage.
          if (edit?.mode === 'remove' && edit.toggle && managedLists.get(tabId)?.windowId === tab.windowId &&
              loaded(tab) && !tab.pendingUrl) {
            edit.minimizedList = true;
            edit.covered = true;
            return allowed(true);
          }
          if (restore === true) {
            if (!await allowed(true)) return false;
            restore = false;
            await chrome.windows.update(tab.windowId, { state: 'normal' });
          } else if (edit?.toggle && edit.mode === 'remove' && (chromium || (edit.covered && !tab.active)) &&
              loaded(tab) && !tab.pendingUrl && await hidden(tabId) === true) {
            edit.covered = true;
            return allowed(true);
          }
        } else {
          if (!tab.active || root.location?.protocol !== 'moz-extension:') return allowed(true);
          const background = await hidden(tabId);
          if (background === false) return allowed(true);
          if (background !== true) return false;
          if (edit) {
            edit.covered = true;
            return allowed(true);
          }
          covered = true;
        }
        await wait(200);
      }
      return false;
    }

    // Track user tab changes from the start of preparation, including
    // the interval before we know whether the menu needs help.
    async function watchSelection(target, covered, inactiveDestination) {
      if (!canTrack) return;
      const { active, windowId } = await chrome.tabs.get(target);
      if (!Number.isInteger(windowId) || switches.has(windowId)) return;
      // Remember even an away-and-back switch. A list observed inactive
      // must still be inactive when we start watching its window.
      if (active) {
        if (!covered || inactiveDestination) return;
        const change = { windowId, target };
        switches.set(windowId, change);
        return change;
      }
      if (covered && !chromium && !inactiveDestination) return;
      const [prior] = await chrome.tabs.query({ windowId, active: true });
      if (!prior?.id || prior.id === target || switches.has(windowId)) return;
      const change = { windowId, target, prior: prior.id };
      switches.set(windowId, change);
      return change;
    }

    // Keep the original preparation alive. Never open a second menu or
    // focus a different window. A user's later selection wins.
    async function revealMenu(change, id, pending, invoke, allowed) {
      const { target, windowId } = change;
      while (await Promise.race([pending.then(() => false), wait(500).then(() => true)])) {
        if (change.interrupted || !await allowed()) return;
        if (await invoke('waiting') !== true) continue;
        const tab = await chrome.tabs.get(target);
        if (tab.active || tab.windowId !== windowId || tab.pendingUrl ||
            (await chrome.windows.get(windowId)).state === 'minimized' ||
            await playlistTab(id) !== target || !await allowed(true) || change.interrupted) return;
        change.url = tab.url;
        change.selecting = true;
        await chrome.tabs.update(target, { active: true });
        return;
      }
    }

    async function restoreSelection(change) {
      const { windowId, prior, target, url } = change;
      try {
        if (!change.selecting || change.interrupted) return;
        const previous = await chrome.tabs.get(prior);
        const current = await chrome.tabs.get(target);
        if (!change.interrupted && previous.windowId === windowId && current.windowId === windowId &&
            current.active && current.url === url && !current.pendingUrl) {
          await chrome.tabs.update(prior, { active: true });
        }
      } catch { /* Closing either tab must not overwrite an edit receipt. */ }
      finally { switches.delete(windowId); }
    }

    async function visitCopies(player, id, budget, deadline, visit) {
      const tabs = (await playlistTabs(id) || []).filter(loaded);
      return Promise.allSettled(tabs.map(async tab => {
        const page = tab.id === player.tabId ? player : await playlistPage(tab.id, budget, deadline);
        if (page) return visit(page);
      }));
    }

    // Any positive match can veto Add. Never combine tabs to infer
    // absence or to authorize a toggle or removal.
    async function alreadyListed(player, request, budget, deadline) {
      const ids = new Set();
      await visitCopies(player, request.id, budget, deadline, async page => {
        if (await page.invoke({ ...request, mode: 'toggle', phase: 'contains' }) === true) ids.add(page.tabId);
      });
      return ids.size > 0 && (await playlistTabs(request.id))?.some(tab => loaded(tab) && ids.has(tab.id));
    }

    // A separate Add can leave a list tab stale. Remove can navigate the
    // player to the destination while an older copy remains in another tab.
    // Mark every loaded copy without activating or refreshing user tabs.
    async function guardEdit(player, request, result, budget, deadline, list) {
      const before = request.mode === 'remove' ? 'present' : 'absent';
      const change = { before, nonce: request.nonce, removedEntry: result.removedEntry,
        confirmedSave: result.status === 'saved' || result.status === 'exists' };
      const mark = async page => {
        await page.invoke({ ...request, mode: 'toggle', phase: 'edited', ...change });
        if (page.tabId !== player.tabId) void refreshManagedList(page.tabId, request, change).catch(() => {});
      };
      const guard = list ? mark(list) : visitCopies(player, request.id, budget, deadline, mark);
      // Losing a tab after delivery must not change or delay its receipt.
      await Promise.race([guard.catch(() => {}), wait(250)]);
    }

    function temporarySelection(tab) {
      const change = switches.get(tab.windowId);
      return change?.selecting && !change.interrupted && change.target === tab.id && change.url === tab.url;
    }

    return {
      playlistTab, playlistPage, openMissingList, displayMembership, withPopupList, appOnly,
      readOpenList: (tabId, id, videoId) => readMembership(id, videoId, { expectedTabId: tabId }),
      isRefreshing: tabId => Boolean(managedLists.get(tabId)?.refreshing),
      invalidateMembership() { membershipRevision = undefined; },
      waitForWindow, watchSelection, revealMenu, restoreSelection, temporarySelection,
      alreadyListed, guardEdit,
    };
  }
  root.MusicDeckPlaylistTabs = Object.freeze({ create });
})(globalThis);
