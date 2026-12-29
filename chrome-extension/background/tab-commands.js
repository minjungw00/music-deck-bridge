'use strict';
(function (root) {
  const { targetFields, ticks, receiveBudget, resolveTab, isBrowserCommand, isQueueControl, isRatingCommand, isVolumeCommand, isVolumeAdjustment, dispatchBudget } = root.MusicDeckCommandPolicy;
  const { normalizePlaylistId, normalizeTrackId, restorableTrackId, restoreArtist } = root.MusicDeckTrackIdentity;
  const MUSIC_URL = 'https://music.youtube.com/';
  const musicPattern = MUSIC_URL + '*';
  async function hasMusicAccess(chrome) {
    try { return await chrome.permissions.contains({ origins: [musicPattern] }); }
    catch { return null; } // Unknown in diagnostics. Commands still require a confirmed grant.
  }
  // A withheld host is indistinguishable from an empty URL-filtered query.
  // Keep that state separate from [] so it can never trigger a restore.
  async function musicTabs(chrome) {
    if (!await hasMusicAccess(chrome)) return null;
    return chrome.tabs.query({ url: musicPattern });
  }
  const commandOrigin = source => ['deck', 'popup', 'standalone'].includes(source) ? source : 'unknown';
  const savedDeckTarget = command => command.source === 'deck' && command.preferredTabId == null &&
    !command.pageId && !command.playerKey && !command.trackEpoch;

  // A just-created tab may still be absent from the URL filter. After
  // binding a document, disappearance from that filter is always terminal.
  async function tabStatus(tabs, music, { tabId, pageId }) {
    const tab = music.find(item => item.id === tabId);
    if (tab) return tab.discarded ? 'lost' : 'present';
    if (!pageId && tabs.get) {
      const opening = await tabs.get(tabId).catch(() => null);
      if (opening?.status === 'loading' && !opening.discarded) return 'loading';
    }
    return 'lost';
  }

  // Retries belong to one input. Its tab binding is shared by queued
  // restores, but the first observed control value belongs to this request.
  function createTabInput(command, target, decision, { queueStartup, restoringRating, savedArtist, traceId }) {
    const fields = targetFields(command.type, command);
    function bind(binding) {
      const page = typeof binding === 'string' ? binding : binding?.pageId;
      if (queueStartup && binding?.playlistEpoch) {
        // A new tab belongs to the command from its first observation.
        // An existing tab may have an unrelated earlier history.
        fields.playlistEpoch ??= decision.tab ? binding.playlistEpoch : binding.firstEpoch;
        if (fields.playlistEpoch !== binding.playlistEpoch) return false;
      }
      if ((command.restoredTab || decision.waking) && !page) return false;
      if (target.pageId && target.pageId !== page) return false;
      if (typeof page === 'string') target.pageId = page;
      return true;
    }
    function remember(result) {
      // null is an observed unreadable value. Never replace it on a retry.
      if ((command.type === 'mute' || isRatingCommand(command.type)) && fields.initialState === undefined) {
        fields.initialState = result.initialState;
      }
      if (isQueueControl(command.type)) {
        for (const [key, value] of Object.entries(targetFields(command.type, result))) fields[key] ??= value;
      }
    }
    function payload(opened, moreVolume) {
      // A worker restart alone does not mean that Music was reloaded.
      const restored = command.restoredTab && command.resumeFromPageId && command.resumeFromPageId !== target.pageId;
      const type = command.type === 'toggle' && (opened || restored) ? 'play' : command.type;
      return {
        type, amount: command.amount, trackKey: command.trackKey, ...fields,
        ...(restoringRating && { restoringRating: true, savedArtist }),
        ...(command.source === 'standalone' && command.savedTrackId && {
          savedTrackId: command.savedTrackId, trackEpoch: command.trackEpoch,
        }),
        ...(moreVolume && isVolumeAdjustment(type) && { moreVolume: true }),
        ...(command.playerKey && { playerKey: command.playerKey }),
        ...(queueStartup && { queueStartup: true }),
        ...(traceId && { trace: true }),
      };
    }
    return { bind, remember, payload };
  }

  function createCommandQueue(execute, diagnostics) {
    // Playback ordering is owned by the MAIN player queue. Serialize only
    // related controls here, so a missing rating cannot hold up Pause.
    const pending = new Map(), active = new Set();
    // Include queued commands and requests that have not yet received a
    // document ID. A closed tab can never become ready on a later retry.
    function invalidate(tabId) {
      for (const slot of active) {
        if (slot.target.tabId === tabId) slot.cancel();
        else if (slot.target.tabId == null) slot.target.lost.add(tabId);
      }
    }
    function onUpdated(id, change) {
      if (change.discarded || (change.url && !change.url.startsWith(MUSIC_URL))) invalidate(id);
    }

    function queueKey(command) {
      const type = command.type;
      const group = isRatingCommand(type) ? 'rating' : isVolumeCommand(type) ? 'volume' :
        isQueueControl(type) ? type : null;
      const restoring = pending.get('saved-rating');
      const followsRestore = group === 'rating' && (savedDeckTarget(command) ||
        (restoring && restoring.target.tabId === command.preferredTabId));
      const live = group && Number.isInteger(command.preferredTabId) && !command.nativeLaunched &&
        !command.startup && !command.queueStartup;
      return followsRestore ? 'saved-rating' : live ? [command.preferredTabId, command.pageId, group].join('/') : null;
    }

    async function performBrowserCommand(command, stillPaired = async () => true, diagnostic = {}, onAccepted = () => {}) {
      if (!isBrowserCommand(command?.type)) return false;
      const budget = receiveBudget(command);
      const { type } = command;
      const key = queueKey(command);
      let released = false;
      function release() {
        if (released) return;
        released = true;
        onAccepted();
      }
      const prior = key && pending.get(key);
      // Requests can queue before create() returns. Share the binding so
      // none of them can start a second restore after a close or reload.
      const target = prior && savedDeckTarget(command) ? prior.target :
        { tabId: command.preferredTabId, pageId: command.pageId, lost: new Set() };
      const slot = { ordered: !!key, target };
      slot.bindTab = (tabId, pageId) => {
        target.tabId = tabId;
        target.pageId = pageId;
        if (slot.canceled) return false;
        if (!target.lost.has(tabId)) return true;
        // The tab disappeared while create() was in flight.
        for (const other of active) if (other.target === target) other.cancel();
        return false;
      };
      const canceled = new Promise(resolve => {
        slot.cancel = () => {
          if (slot.canceled) return;
          slot.canceled = true;
          if (pending.get(key) === slot) pending.delete(key);
          diagnostic.reason = slot.delivering ? 'delivery-uncertain' : 'player-changed';
          diagnostics.saveFailure(type, { reason: diagnostic.reason, origin: commandOrigin(command.source),
            diagnostic: { documentChanged: true }, elapsedMs: Math.min(60000, Math.max(0, budget.current() - budget.issued)) });
          resolve(false);
        };
      });
      active.add(slot);
      const run = () => !slot.canceled && execute({ command, stillPaired, diagnostic, onAccepted: release, budget, slot });
      if (prior) {
        prior.moreVolume = isVolumeAdjustment(type);
        if (prior.moreVolume && prior.delivering) prior.notifyVolume?.();
        release();
      }
      slot.result = Promise.race([canceled, prior ? prior.result.then(run, run) : run()]);
      if (key) pending.set(key, slot);
      try { return await slot.result; }
      finally {
        active.delete(slot);
        if (pending.get(key) === slot) pending.delete(key);
      }
    }

    return { perform: performBrowserCommand, invalidate, onUpdated };
  }

  function createTabCommandExecutor({ chrome, contentScripts, lastPlayer, blocked = () => false }) {
    const diagnostics = root.MusicDeckCommandDiagnostics.create();
    const development = (globalThis.MusicDeckBuildVersion || chrome.runtime.getManifest?.().version_name)?.endsWith('-dev');
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    // An outstanding poll can still target the ID that Chromium discarded.
    // A replacement event alone is insufficient (e.g. prerender activation).
    const replacements = new Map();
    function onReplaced(added, removed) {
      replacements.set(removed, { added, at: ticks() });
      if (replacements.size > 64) replacements.delete(replacements.keys().next().value);
    }

    // A hidden tab can batch even 16 ms timers on whole seconds. While one
    // volume operation is outstanding, let the worker wake its elapsed-time
    // check. No wake can issue an input or confirm a value.
    async function deliver(tabId, pageId, command, timing, slot, id) {
      let timer;
      if (pageId && timing.pageClock && isVolumeCommand(command.type)) {
        const volumeWaitId = command.volumeWaitId = globalThis.crypto.randomUUID();
        const until = ticks() + 1000;
        const signal = type => {
          void chrome.tabs.sendMessage(tabId, { type, pageId, volumeWaitId }, { frameId: 0 }).catch(() => {});
        };
        const check = () => {
          if (slot.canceled || ticks() >= until) return;
          signal('bridge-volume-check');
          timer = setTimeout(check, 40);
        };
        if (slot.ordered && isVolumeAdjustment(command.type) && !slot.moreVolume) {
          slot.notifyVolume = () => {
            signal('bridge-volume-next');
            clearTimeout(timer);
            timer = setTimeout(check, 32);
          };
        }
        timer = setTimeout(check, command.moreVolume || command.type === 'mute' ? 32 : 130);
      }
      try {
        return await chrome.tabs.sendMessage(tabId, { type: 'bridge-command', id, pageId,
          ...timing, dispatchOnly: true, command }, { frameId: 0 });
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        slot.notifyVolume = undefined;
      }
    }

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
    async function playlistTab(id) {
      const matches = await playlistTabs(id);
      const tab = matches?.length === 1 && matches[0];
      return tab && loaded(tab) ? tab.id : null;
    }

    // Only a key press with the option enabled may open a missing list.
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
        if (change.audible || (change.url && change.url !== managedLists.get(tabId)?.url)) managedLists.delete(tabId);
      });
    }

    async function openMissingList(id, allowed) {
      if ((await playlistTabs(id))?.length !== 0 || !await allowed(true)) return;
      const url = MUSIC_URL + 'playlist?list=' + id;
      const tab = await chrome.tabs.create({ url, active: false });
      if (canTrack && tab?.id != null && !tab.active) managedLists.set(tab.id, { url });
    }

    // The first load can still reflect the pre-edit server state. Retry
    // only the read, once, on positive evidence of that exact stale state.
    async function refreshManagedList(tabId, { id, videoId }, before) {
      const owner = managedLists.get(tabId);
      if (!owner || owner.url !== MUSIC_URL + 'playlist?list=' + id || owner.refreshing) return;
      const owned = () => managedLists.get(tabId) === owner;
      async function reload(bypassCache) {
        if (!owned() || await playlistTab(id) !== tabId) return false;
        const tab = await chrome.tabs.get(tabId);
        if (!owned() || tab.url !== owner.url || tab.active || tab.audible ||
            tab.discarded || tab.frozen || tab.pendingUrl || tab.status !== 'complete') return false;
        await chrome.tabs.reload(tabId, { bypassCache });
        return true;
      }
      owner.refreshing = videoId;
      try {
        await wait(500);
        if (!await reload(false)) return;
        let retried = false;
        for (let attempt = 0; attempt < 6; attempt++) {
          await wait(650);
          if (!owned()) return;
          const status = await Promise.race([readMembership(id, videoId, owner), wait(1100)]);
          if (!status) return;
          if (status === 'unknown') continue;
          if (status !== before || retried || !await reload(true)) return;
          retried = true;
        }
      } finally {
        delete owner.refreshing;
      }
    }

    let membershipRevision;
    // Avoid caching an unknown key for 30 seconds just because its first
    // automatic check coincided with our own reload. Only reads wait here.
    async function displayMembership(id, videoId, budget, deadline) {
      const url = MUSIC_URL + 'playlist?list=' + id;
      const end = Math.min(deadline - 1000, budget.current() + 2400);
      while ([...managedLists.values()].some(owner => owner.url === url && owner.refreshing === videoId)) {
        if (budget.current() >= end) return 'unknown';
        await wait(120);
      }
      return readMembership(id, videoId);
    }

    async function readMembership(id, videoId, refreshing) {
      const tabId = await playlistTab(id);
      if (tabId == null) return 'unknown';
      const owner = managedLists.get(tabId);
      if (refreshing ? owner !== refreshing : owner?.refreshing === videoId) return 'unknown';
      const revision = membershipRevision ??= crypto.randomUUID();
      const [read] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] }, world: 'MAIN', func: root.MusicDeckPageControls.playerPlayback,
        args: [{ type: 'playlist-membership', id, videoId, revision }],
      });
      if (await playlistTab(id) !== tabId || revision !== membershipRevision) return 'unknown';
      return ['present', 'absent', 'duplicate'].includes(read?.result) ? read.result : 'unknown';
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

    // A minimized Music window can defer opening a menu until restoration.
    // Do not focus a tab. Restore only on explicit opt-in, at most once.
    async function waitForWindow(tabId, allowed, restore) {
      while (await allowed()) {
        const tab = await chrome.tabs.get(tabId);
        if (!Number.isInteger(tab.windowId) || (await chrome.windows.get(tab.windowId)).state !== 'minimized') {
          return allowed(true);
        }
        if (restore === true && await allowed(true)) {
          restore = false;
          await chrome.windows.update(tab.windowId, { state: 'normal' });
        }
        await wait(200);
      }
      return false;
    }

    // Track user tab changes from the start of preparation, including
    // the interval before we know whether the menu needs help.
    async function watchSelection(target) {
      const { active, windowId } = await chrome.tabs.get(target);
      if (active || !Number.isInteger(windowId)) return;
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

    async function editPlaylist(page, request, options, allowed, verify, onAccepted) {
      const invoke = phase => page.invoke({ ...request, phase });
      const change = request.mode === 'remove' && options.switchTab === true && canTrack
        ? await watchSelection(page.tabId) : undefined;
      let prepared, committed = false;
      try {
        const pending = invoke('prepare');
        if (change) await revealMenu(change, request.id, pending, invoke, allowed);
        prepared = await pending;
        if (!prepared?.ok || prepared.status !== 'ready') return prepared;
        const verdict = await verify();
        if (verdict === 'exists') return { ok: true, status: 'exists' };
        if (!verdict || change?.interrupted) return { ok: false, reason: 'player-changed' };
        membershipRevision = undefined;
        committed = true;
        const pendingClick = page.invoke({ ...request, phase: 'commit', deferResult: true });
        onAccepted();
        const click = await pendingClick;
        if (!click?.ok || click.status !== 'sent') return click;
        // A page timer can stall after the site receives the click. Reserve
        // time for cleanup and the ACK, and never dispatch a second edit.
        const limit = Math.max(0, Math.min(1900, page.remaining() - 800));
        const status = await Promise.race([invoke('result').catch(() => null), wait(limit)]);
        if (status === 'failed') return { ok: false, reason: 'player-rejected' };
        const confirmed = request.mode === 'remove' ? status === 'removed' : ['saved', 'exists'].includes(status);
        // Keep the occurrence ID inside the extension. Only a confirmed
        // removal can invalidate that particular row in another tab.
        if (confirmed && status === 'removed') return { ok: true, status, removedEntry: click.entry };
        return { ok: true, status: confirmed ? status : 'requested' };
      } finally {
        if (prepared?.status === 'ready' && !committed) await invoke('cancel').catch(() => {});
        if (change) await restoreSelection(change);
      }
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
      const mark = page => page.invoke({ ...request, mode: 'toggle', phase: 'edited', before,
        removedEntry: result.removedEntry,
        confirmedSave: result.status === 'saved' || result.status === 'exists' });
      const guard = list ? mark(list) : visitCopies(player, request.id, budget, deadline, mark);
      // Losing a tab after delivery must not change or delay its receipt.
      await Promise.race([guard.catch(() => {}), wait(250)]);
    }

    // Decide once from a fresh scan. A changed list or song cancels the
    // prepared edit instead of reversing it or retrying a click.
    async function togglePlaylist(player, request, budget, deadline, allowed, onAccepted, options) {
      const { id } = request;
      const sameSong = async () => (await player.invoke({ ...request, mode: 'membership', phase: 'verify' }))?.ok;
      if (!await sameSong()) return;
      const tabId = await playlistTab(id);
      if (tabId == null) {
        if (options.manageTab === true) await openMissingList(id, allowed);
        return { ok: true, status: 'unknown' };
      }
      if (managedLists.get(tabId)?.refreshing) return { ok: true, status: 'unknown' };
      const list = tabId === player.tabId ? player : await playlistPage(tabId, budget, deadline);
      if (!list) return;
      const inspect = () => list.invoke({ ...request, phase: 'inspect' });
      const status = await inspect();
      if (!['present', 'absent'].includes(status)) {
        return { ok: true, status: status === 'duplicate' ? 'duplicate' : 'unknown' };
      }
      // Never invert the action shown on the Deck. An unknown or stale
      // indication makes this press a read, even if the list is now complete.
      if (status !== request.expected) return { ok: true, status };
      const remove = status === 'present';
      const page = remove ? list : player;
      const edit = { ...request, mode: remove ? 'remove' : 'save', toggle: true,
        remote: remove && tabId !== player.tabId };
      if (!await waitForWindow(page.tabId, allowed, options.restoreWindow) || !await sameSong() ||
          await playlistTab(id) !== tabId || await inspect() !== status) return;
      const verify = async () => await playlistTab(id) === tabId && await inspect() === status &&
        await allowed(true) && await sameSong();
      const result = await editPlaylist(page, edit, options, allowed, verify, onAccepted);
      const valid = remove ? ['removed', 'requested'] : ['saved', 'exists', 'requested'];
      if (result?.ok === false) return result;
      if (!result?.ok || !valid.includes(result.status)) return { ok: false, reason: 'delivery-uncertain' };
      await guardEdit(player, edit, result, budget, deadline, list);
      if (options.manageTab === true && tabId !== player.tabId) {
        void refreshManagedList(tabId, request, status).catch(() => {});
      }
      return result;
    }

    // Only playlist playback can start without a live song. Edits must
    // recheck the original document, pairing and song before the only write.
    async function playlist(tab, command, diagnostic, allowed, budget, onAccepted) {
      const { mode, id } = command.playlist || {};
      const videoId = normalizeTrackId(command.playerTrackId || command.playerKey);
      if (command.source !== 'deck' || !['choose', 'list', 'save', 'remove', 'play', 'membership', 'toggle'].includes(mode)) return false;
      if (['save', 'remove', 'play', 'membership', 'toggle'].includes(mode) && !/^PL./.test(normalizePlaylistId(id))) return false;
      if (mode === 'play' && !tab && command.preferredTabId == null && !command.pageId) {
        if (!await allowed(true)) return false;
        await chrome.tabs.create({ url: MUSIC_URL + 'watch?list=' + id });
        diagnostic.playlist = { status: 'requested' };
        return true;
      }
      if (!tab || tab.discarded || tab.frozen || tab.status === 'loading') return false;
      if (mode !== 'play' && (!command.pageId || !command.trackEpoch || !videoId ||
          tab.id !== command.preferredTabId)) return false;
      const deadline = Math.min(budget.expiresAt, budget.issued + dispatchBudget('playlist', mode));
      const player = await playlistPage(tab.id, budget, deadline);
      if (!player || (command.pageId && player.pageId !== command.pageId)) return false;
      if (command.refreshPlayer) {
        const refreshed = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-refresh', pageId: player.pageId,
          ...player.timing }, { frameId: 0 }).catch(() => null);
        if (!refreshed?.ok) return false;
      }
      if (!await allowed(true)) return false;
      const request = { type: 'playlist', mode, id, videoId, nonce: crypto.randomUUID() };
      const invoke = phase => player.invoke({ ...request, phase });
      if (mode === 'toggle') {
        if (!['present', 'absent', 'unknown'].includes(command.playlist.expected)) return false;
        request.expected = command.playlist.expected;
        const result = await togglePlaylist(player, request, budget, deadline, allowed, onAccepted, command.playlist);
        if (!result?.ok) {
          diagnostic.reason = ['player-rejected', 'delivery-uncertain', 'command-timeout'].includes(result?.reason)
            ? result.reason : budget.current() >= deadline ? 'command-timeout' : 'player-changed';
          return false;
        }
        diagnostic.playlist = { status: result.status };
        return true;
      }
      if (mode === 'membership') {
        onAccepted();
        if (!(await invoke('prepare'))?.ok) return false;
        const status = await displayMembership(id, videoId, budget, deadline);
        if (!await allowed(true) || !(await invoke('verify'))?.ok) return false;
        diagnostic.playlist = { status };
        return true;
      }
      if (mode === 'play' || mode === 'remove') onAccepted();
      if (mode === 'choose') membershipRevision = undefined;
      if (mode === 'save' && await alreadyListed(player, request, budget, deadline)) {
        if (!await allowed(true) || !(await player.invoke({ ...request, mode: 'membership', phase: 'verify' }))?.ok) return false;
        diagnostic.playlist = { status: 'exists' };
        return true;
      }
      if (['save', 'remove'].includes(mode) && !await waitForWindow(tab.id, allowed, command.playlist.restoreWindow)) {
        diagnostic.reason ||= budget.current() >= deadline ? 'command-timeout' : 'player-changed';
        return false;
      }
      const verify = async () => {
        const exists = mode === 'save' && await alreadyListed(player, request, budget, deadline);
        if (!await allowed(true)) return false;
        return exists ? 'exists' : true;
      };
      const result = ['save', 'remove'].includes(mode)
        ? await editPlaylist(player, request, command.playlist, allowed, verify, onAccepted)
        : await invoke('prepare');
      if (!result?.ok) {
        diagnostic.reason = ['player-changed', 'command-timeout'].includes(result?.reason) ? result.reason : 'player-rejected';
        return false;
      }
      if (mode === 'list' && result.status === 'list' && Array.isArray(result.options)) {
        const options = [];
        // Bound the UTF-8 payload below the local bridge's request limit.
        let bytes = 0;
        for (const row of result.options) {
          if (!/^PL./.test(normalizePlaylistId(row?.id)) || typeof row.name !== 'string') continue;
          const item = { id: row.id, name: row.name.slice(0, 120) };
          bytes += new TextEncoder().encode(JSON.stringify(item)).length + 1;
          if (bytes > 13000) break;
          options.push(item);
        }
        diagnostic.playlist = { status: 'list', options, truncated: options.length < result.options.length };
      } else if (mode === 'choose' && result.status === 'choose' ||
          mode === 'play' && ['playing', 'requested'].includes(result.status) ||
          mode === 'remove' && ['removed', 'requested'].includes(result.status) ||
          mode === 'save' && ['requested', 'saved', 'exists'].includes(result.status)) {
        if (mode === 'save' || mode === 'remove') await guardEdit(player, request, result, budget, deadline);
        // Earlier development plugins only accept requested and exists.
        const legacy = command.playlist.reportResult !== true && result.status === 'saved';
        diagnostic.playlist = { status: legacy ? 'requested' : result.status };
      } else return false;
      return true;
    }

    async function execute({ command, stillPaired, diagnostic, onAccepted, budget, slot }) {
      const { current, deadlines, issued, expiresAt } = budget;
      const start = current();
      const origin = commandOrigin(command.source);
      function reportFailure(reason, details) {
        const issue = root.MusicDeckTrackIdentity.controlIssue(details?.button);
        if (issue) diagnostic.controlIssue = issue;
        diagnostics.saveFailure(command.type, { reason, diagnostic: details, origin,
          queueMs: Math.min(60000, Math.max(0, start - issued)),
          elapsedMs: Math.min(60000, Math.max(0, current() - issued)) });
        return failWithoutTrace(reason);
      }
      const failWithoutTrace = reason => { diagnostic.reason = reason; return false; };
      const traceId = development && (command.type === 'toggle' || isVolumeCommand(command.type)) &&
        /^[a-f0-9]{24}$/.test(command.id) ? command.id : null;
      diagnostics.recordTrace(traceId, 'extension-received', { type: command.type });
      const queueStartup = isQueueControl(command.type) && command.queueStartup === true;
      // Only a Deck rating captured without a live player may cross from
      // a watch URL to an API-only player or back during restoration.
      const savedDeck = savedDeckTarget(command);
      const restoringRating = savedDeck && isRatingCommand(command.type);
      let deadline = expiresAt;
      let retries = 0, lastRetry;
      const retryLater = () => wait(Math.min(200, Math.max(0, deadline - current())));
      // A loading tab can hold the next browser poll until the first player
      // receipt. Recheck authorization during retries to keep contact live.
      let checkInAt = start + 1500;
      async function allowed(confirm = false) {
        const now = current();
        if (slot.canceled || blocked() || now >= deadline) return false;
        if (confirm || now >= checkInAt) {
          confirm = true;
          checkInAt = now + 1500;
        }
        if (!await stillPaired(confirm)) return false;
        if (confirm && !await hasMusicAccess(chrome)) {
          diagnostic.reason = 'site-access-required';
          return false;
        }
        return !slot.canceled && !blocked() && current() < deadline;
      }
      const denied = () => {
        if (slot.canceled) return false;
        const reason = blocked() ? 'protocol-incompatible' : ['bridge-unavailable', 'player-changed', 'site-access-required'].includes(diagnostic.reason) ? diagnostic.reason :
          current() >= deadline ? 'command-timeout' : 'authorization-lost';
        // The last observation is authoritative when time runs out before
        // a readiness retry can send an input. A first dispatch timeout is distinct.
        if (reason === 'command-timeout' && diagnostic.reason === 'player-not-ready') return notReady();
        return reportFailure(reason);
      };
      if (!await allowed()) return denied();
      const tabs = await musicTabs(chrome);
      if (!tabs) return reportFailure('site-access-required');
      if (slot.canceled) return false;
      const replacement = replacements.get(command.preferredTabId);
      const decision = resolveTab(command, tabs, replacement && ticks() - replacement.at < 45000
        ? replacement.added : undefined);
      let tab = decision.tab;
      const initialPage = decision.waking || decision.create ? undefined : slot.target.pageId;
      function changedDocument() {
        return reportFailure('player-changed', { documentChanged: true });
      }
      if (decision.error === 'player-changed') return changedDocument();
      if (decision.error) return reportFailure(decision.error);
      if (command.type === 'playlist') {
        deadline = Math.min(expiresAt, issued + dispatchBudget(command.type, command.playlist?.mode));
        slot.delivering = true;
        return playlist(tab, command, diagnostic, allowed, budget, onAccepted);
      }
      if (savedDeck && slot.target.tabId != null && slot.target.tabId !== tab?.id) return changedDocument();
      if (tab) slot.target.tabId = tab.id;
      let savedArtist;
      // Check before opening or activating anything. The new tab can replace
      // the saved record, so it cannot prove what was selected at capture.
      if (restoringRating || (savedDeck && queueStartup && command.playlistId)) {
        const saved = await lastPlayer.get();
        if (slot.canceled) return false;
        const id = normalizeTrackId(command.trackKey) || normalizeTrackId(command.playerTrackId);
        if (!saved || saved.displayOnly || (restoringRating
          ? !id || restorableTrackId(saved) !== id
          : saved.playlistId !== command.playlistId)) {
          return reportFailure('player-changed');
        }
        if (restoringRating) {
          // Older senders may omit the credit. Bind it once for all
          // pending ratings in this restore, before the first tab opens.
          savedArtist = restoreArtist(command, saved, slot.target.savedArtist);
          if (savedArtist === null) return reportFailure('player-changed');
          slot.target.savedArtist ||= savedArtist;
        }
      }
      let opened = command.nativeLaunched === true;
      if (!tab) {
        if (!await allowed(true)) return denied();
        const videoId = command.type === 'open' ? normalizeTrackId(command.videoId) : '';
        const list = normalizePlaylistId(command.playlistId);
        const url = videoId ? `${MUSIC_URL}watch?v=${videoId}${list ? `&list=${list}` : ''}` : MUSIC_URL;
        tab = await chrome.tabs.create({ url, active: true });
        opened = true;
      }
      if (!slot.bindTab(tab.id, initialPage)) return false;
      const resuming = tab.discarded || tab.frozen || tab.status === 'loading';
      if (command.type === 'open' || resuming) {
        if (!await allowed(true)) return denied();
        await chrome.tabs.update(tab.id, { active: true });
        if (slot.canceled) return false;
        if (Number.isInteger(tab.windowId)) await chrome.windows.update(tab.windowId, { focused: true });
        if (slot.canceled) return false;
        if (command.type === 'open') {
          diagnostic.openedTabId = tab.id;
          diagnostic.createdTab = !decision.tab;
          return true;
        }
      }
      if (!opened && !resuming && !queueStartup && !command.startup) {
        deadline = Math.min(expiresAt, issued + dispatchBudget(command.type));
        if (slot.ordered) onAccepted();
      }
      async function retryUndelivered(reason) {
        // Navigation away can hide the new URL from onUpdated. Recheck
        // the original tab even if the first injection never succeeded.
        const music = await musicTabs(chrome);
        if (!music) return reportFailure('site-access-required');
        const status = await tabStatus(chrome.tabs, music, slot.target);
        if (slot.canceled) return false;
        if (status === 'lost') return changedDocument();
        diagnostic.reason = reason;
        await retryLater();
        return true;
      }
      function notReady() {
        return reportFailure('player-not-ready', {
          phase: 'prepare', source: 'observation', ...lastRetry, readinessRetries: retries });
      }
      const input = createTabInput(command, slot.target, decision, { queueStartup, restoringRating, savedArtist, traceId });
      while (await allowed()) {
        // Injection can fail harmlessly while a tab is loading. Do not retry an
        // ambiguously delivered input. Missing receivers and explicit not-ready
        // replies are safe to retry because neither has performed the input.
        let timing;
        try {
          const frame = { target: { tabId: tab.id, frameIds: [0] }, world: 'ISOLATED' };
          // A live command already has a document ID. Ask the installed reader
          // for a fresh binding before falling back to the full module list.
          let binding;
          if (slot.target.pageId) {
            const injected = await chrome.scripting.executeScript({ ...frame,
              func: () => window.__MUSIC_DECK_BRIDGE_BIND__?.() ?? null });
            binding = injected?.[0]?.result;
          }
          if (!binding && !slot.canceled) {
            const injected = await chrome.scripting.executeScript({ ...frame, files: contentScripts });
            binding = injected?.[0]?.result;
          }
          if (slot.canceled) return false;
          if (!input.bind(binding)) return changedDocument();
          timing = deadlines(deadline, slot.target.pageId && binding?.pageTicks);
        } catch {
          if (slot.canceled) return false;
          if (!await retryUndelivered('injection-unavailable')) return false;
          continue;
        }
        const { pageId } = slot.target;
        if (command.refreshPlayer) {
          if (!command.pageId || !command.playerKey) return failWithoutTrace('player-not-ready');
          const refreshed = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-refresh', pageId,
            ...timing }, { frameId: 0 }).catch(() => null);
          if (slot.canceled) return false;
          if (!refreshed?.ok) return failWithoutTrace(refreshed?.reason || 'player-not-ready');
        }
        // Recheck the selected tab and track after any forced publication.
        if (!await allowed(true)) return denied();
        const payload = input.payload(opened, slot.moreVolume);
        const { type } = payload;
        let result;
        let accepted = false;
        try {
          slot.delivering = true;
          result = await deliver(tab.id, pageId, payload, timing, slot, command.id);
          if (slot.canceled) return false;
          if (result?.pending) {
            // Receipt starts an ordered MAIN-world dispatch operation. Keep its
            // final ACK separate so the listener can receive later controls.
            accepted = true;
            diagnostics.recordTrace(traceId, 'player-received', { type });
            onAccepted();
            result = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-command-result', pageId,
              id: command.id, ...timing }, { frameId: 0 });
          }
        } catch (error) {
          if (slot.canceled) return false;
          // A new tab can navigate between injection and messaging. Chrome's
          // missing-receiver error guarantees that this input was not delivered.
          // A closed/lost reply after delivery remains ambiguous and is not retried.
          if (!accepted && String(error?.message).includes('Receiving end does not exist')) {
            slot.delivering = false;
            if (!await retryUndelivered('receiver-unavailable')) return false;
            continue;
          }
          if (accepted) return reportFailure('delivery-uncertain', { phase: 'result', source: 'result-transport' });
          return failWithoutTrace('delivery-uncertain');
        }
        if (slot.canceled) return false;
        slot.delivering = false;
        diagnostics.recordResult(traceId, type, result);
        if (result?.ok) {
          if (type === 'shuffle' && result.queueReordered === true) diagnostic.queueReordered = true;
          return true;
        }
        if (result?.retry !== true) return reportFailure(result?.reason || 'player-rejected', result?.diagnostic);
        lastRetry = result.diagnostic;
        // Older content may ask us to retry even after accepting navigation.
        // Its preparatory Play may have run. Never send it to a new document.
        if (accepted) return notReady();
        input.remember(result);
        // The tab and document are now pinned and no click was made.
        // Keep this rating in order while allowing transport and volume
        // through the browser poll during the metadata wait.
        if (restoringRating && pageId) onAccepted();
        retries++;
        diagnostic.reason = 'player-not-ready';
        await retryLater();
      }
      if (slot.canceled) return false;
      if (diagnostic.reason === 'player-not-ready') return notReady();
      return reportFailure(diagnostic.reason || 'command-timeout');
    }

    function temporarySelection(tab) {
      const change = switches.get(tab.windowId);
      return change?.selecting && !change.interrupted && change.target === tab.id && change.url === tab.url;
    }

    return { ...createCommandQueue(execute, diagnostics), onReplaced, temporarySelection,
      get lastFailure() { return diagnostics.lastFailure; },
      get playbackTrace() { return diagnostics.playbackTrace; } };
  }

  root.MusicDeckTabCommands = Object.freeze({ create: createTabCommandExecutor, MUSIC_URL, tabStatus, musicTabs, hasMusicAccess });
})(globalThis);
