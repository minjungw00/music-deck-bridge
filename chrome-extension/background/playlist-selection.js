'use strict';
(function (root) {
  const chromium = root.location?.protocol === 'chrome-extension:';

  // At most one pending menu switch per window. A user's activation
  // interrupts the switch even if they later return to the same tab.
  function create({ chrome, wait, playlistTab, canTrack, loaded, ownsWindow }) {
    const switches = new Map();

    function acceptActivation({ tabId, windowId }) {
      const change = switches.get(windowId);
      if (!change) return false;
      if (change.selecting && change.target === tabId && !change.activated) {
        change.activated = true;
        return true;
      }
      change.interrupted = true;
      return false;
    }

    // An active tab can still be fully covered. Edge can create the Save
    // menu in that state without painting any of its items.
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
          // The only tab in our minimized window is active. The window
          // state and ownership, not document.hidden, establish coverage.
          if (edit?.mode === 'remove' && edit.toggle && ownsWindow(tabId, tab.windowId) &&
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
          const checkVisibility = root.location?.protocol === 'moz-extension:' || (chromium && edit?.mode === 'save');
          if (!tab.active || !checkVisibility) return allowed(true);
          const background = await hidden(tabId);
          if (background === false) return allowed(true);
          if (background !== true) return false;
          if (edit && !edit.visibleMenu) {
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
      if (covered && !inactiveDestination) return;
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

    function temporarySelection(tab) {
      const change = switches.get(tab.windowId);
      return change?.selecting && !change.interrupted && change.target === tab.id && change.url === tab.url;
    }

    return { acceptActivation, waitForWindow, watchSelection, revealMenu, restoreSelection, temporarySelection };
  }
  root.MusicDeckPlaylistSelection = Object.freeze({ create });
})(globalThis);
