'use strict';
(function (root) {
  // Only Chromium packages load this module. Firefox uses ordinary playlist tabs.
  function create({ chrome, wait }) {
    // A minimized normal window on Windows is still private to its key.
    // Never treat it as a user window for another key or for the popup.
    const dedicated = new Set();
    let windowType;
    async function stagingType() {
      if (!windowType) {
        const platform = await chrome.runtime.getPlatformInfo?.().catch(() => null);
        windowType = platform?.os === 'win' ? 'normal' : 'popup';
      }
      return windowType;
    }
    async function appOnly(windowId) {
      if (!Number.isInteger(windowId)) return false;
      const windows = await chrome.windows.getAll();
      return !windows.some(w => w.type === 'normal' && !dedicated.has(w.id)) &&
        windows.some(w => w.id === windowId && w.type === 'app' && !w.incognito);
    }

    async function current({ windowId, id, staging, owned }) {
      const w = await chrome.windows.get(windowId, { populate: true }).catch(() => null);
      if (!w || w.type !== windowType || w.tabs?.length !== 1 || w.tabs[0].id !== id || !owned()) return;
      const tab = w.tabs[0];
      if (!tab.pinned && !tab.audible && (tab.pendingUrl || tab.url) === staging) return w;
    }

    // Keep only the empty staging page between adjacent reads. Never retain
    // a Music document or its membership result for the next key.
    let idle;
    async function closeIdle(entry) {
      const w = await current(entry);
      if (w?.state === 'minimized' && !w.focused && entry.owned()) {
        await chrome.tabs.remove(entry.id).catch(() => {});
      }
      entry.detach();
    }

    async function park(entry) {
      if (idle || !await chrome.tabs.update(entry.id, { url: entry.staging }).catch(() => null)) return false;
      idle = entry;
      entry.timer = setTimeout(() => {
        if (idle !== entry) return;
        idle = undefined;
        void closeIdle(entry);
      }, 350);
      return true;
    }

    async function reuse(entry, url, allowed) {
      idle = undefined;
      clearTimeout(entry.timer);
      let tab;
      try {
        // The previous list must have left the tab before handing it over.
        let w = await current(entry);
        if (w?.tabs[0].pendingUrl) await wait(80);
        if (!await allowed(true)) return;
        w = await current(entry);
        if (w?.state !== 'minimized' || w.focused || w.tabs[0].pendingUrl || !entry.owned()) return;
        entry.owner.url = url;
        tab = await chrome.tabs.update(entry.id, { url });
        if (entry.owned()) return { tab, windowId: entry.windowId, staging: entry.staging };
      } finally {
        if (tab) entry.detach();
        else await closeIdle(entry);
      }
    }

    // On Windows the popup show path can briefly display a full-size window.
    // Let the browser use its native minimized startup for a normal window.
    async function open(url, appWindowId, allowed, group) {
      const type = await stagingType();
      if (!await appOnly(appWindowId) || !await allowed(true)) return;
      if (group && idle?.group === group) return reuse(idle, url, allowed);
      const staging = chrome.runtime.getURL('background/playlist-window.html');
      const options = { type, state: 'minimized', url: staging };
      if (type === 'popup') options.focused = false;
      const win = await chrome.windows.create(options);
      const id = win.tabs?.[0]?.id;
      if (id == null) return;
      dedicated.add(win.id);
      const entry = { windowId: win.id, id, staging, owned: () => true };
      let navigated = false, corrected = false;
      async function minimizeStagingWindow() {
        const w = await current(entry);
        if (!w) return false;
        if (w.state === 'minimized') return true;
        if (type === 'normal') return false;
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
        const ready = await current(entry);
        if (ready?.state !== 'minimized' || ready.focused) return;
        const tab = await chrome.tabs.update(id, { url });
        navigated = true;
        return { tab, windowId: win.id, staging };
      } finally {
        if (!navigated) {
          const w = await current(entry);
          dedicated.delete(win.id);
          if (w && ((type === 'popup' && !corrected) || (w.state === 'minimized' && !w.focused))) {
            await chrome.tabs.remove(id).catch(() => {});
          }
        }
      }
    }

    function watch(windowId, release) {
      dedicated.add(windowId);
      const releaseIfOwned = id => { if (id === windowId) release(); };
      const resized = win => { if (win.state !== 'minimized') releaseIfOwned(win.id); };
      chrome.windows.onFocusChanged.addListener(releaseIfOwned);
      chrome.windows.onBoundsChanged.addListener(resized);
      return () => {
        dedicated.delete(windowId);
        chrome.windows.onFocusChanged.removeListener(releaseIfOwned);
        chrome.windows.onBoundsChanged.removeListener(resized);
      };
    }

    return { appOnly, open, park, watch, owns: id => dedicated.has(id) };
  }
  root.MusicDeckPlaylistWindow = Object.freeze({ create });
})(globalThis);
