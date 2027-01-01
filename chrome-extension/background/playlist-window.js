'use strict';
(function (root) {
  // Only Chromium packages load this module. Firefox uses ordinary playlist tabs.
  function create({ chrome, wait }) {
    async function appOnly(windowId) {
      if (!Number.isInteger(windowId)) return false;
      const windows = await chrome.windows.getAll();
      return !windows.some(w => w.type === 'normal') &&
        windows.some(w => w.id === windowId && w.type === 'app' && !w.incognito);
    }

    // A PWA has no tab strip. A dedicated popup owns just its initial tab.
    // Chromium can undo the initial minimization while showing the window,
    // so finish staging on an extension page before loading any playlist.
    async function open(url, appWindowId, allowed) {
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

    function watch(windowId, release) {
      const releaseIfOwned = id => { if (id === windowId) release(); };
      const resized = win => { if (win.state !== 'minimized') releaseIfOwned(win.id); };
      chrome.windows.onFocusChanged.addListener(releaseIfOwned);
      chrome.windows.onBoundsChanged.addListener(resized);
      return () => {
        chrome.windows.onFocusChanged.removeListener(releaseIfOwned);
        chrome.windows.onBoundsChanged.removeListener(resized);
      };
    }

    return { appOnly, open, watch };
  }
  root.MusicDeckPlaylistWindow = Object.freeze({ create });
})(globalThis);
