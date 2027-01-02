'use strict';
(function (root) {
  const { playlistPolicy, ticks } = root.MusicDeckCommandPolicy;
  const { normalizeTrackId } = root.MusicDeckTrackIdentity;
  const { MUSIC_URL, musicTabs } = root.MusicDeckTabCommands;

  function listResult({ options: rows, truncated }) {
    const options = [];
    // Bound the UTF-8 payload below the local bridge's request limit.
    let bytes = 0;
    for (const row of rows) {
      if (!playlistPolicy.validDestination(row?.id) || typeof row.name !== 'string') continue;
      const item = { id: row.id, name: row.name.slice(0, 120) };
      bytes += new TextEncoder().encode(JSON.stringify(item)).length + 1;
      if (bytes > 13000) break;
      options.push(item);
    }
    return { status: 'list', options, truncated: truncated === true || options.length < rows.length };
  }

  // Older plugins still see a read-only unknown, never permission to remove.
  function membershipResult(status) {
    return status === 'found' ? { status: 'unknown', partialMatch: true } : { status };
  }

  function playerIdentity(command) {
    return { playerId: command.preferredTabId, trackEpoch: command.trackEpoch,
      videoId: normalizeTrackId(command.playerTrackId || command.playerKey) };
  }

  // A newly opened destination has no page-local edit guard. Keep one
  // guard across keys and panels, even when no key polls the list.
  function createEditGuard() {
    const pending = new Map();
    const { membershipKey, rechecks } = playlistPolicy;
    function keyFor(command, id = command.playlist.id) {
      return membershipKey({ ...playerIdentity(command), id });
    }
    function lookup(command, id) {
      const edit = pending.get(keyFor(command, id));
      if (edit && edit.pageId === command.pageId && edit.until > ticks()) return edit;
    }
    function record(command, status) {
      if (!playlistPolicy.edits(command.playlist.mode)) return;
      if (status === 'requested') {
        const now = ticks();
        for (const [key, edit] of pending) if (edit.until <= now) pending.delete(key);
        const before = playlistPolicy.beforeEdit(command.playlist);
        const { attempt, delay } = rechecks.first(before);
        // A new document can keep Music's pre-save total for its entire
        // lifetime. Give it time to settle before loading a closed list.
        const openAfter = before === 'absent' ? now + 2000 : 0;
        pending.set(keyFor(command), { pageId: command.pageId, before, openAfter,
          attempt, due: now + delay, until: now + playlistPolicy.editGuardMs });
      } else if (['saved', 'exists', 'removed'].includes(status)) {
        pending.delete(keyFor(command));
      }
    }

    // Only completed reads consume an attempt. Closing the popup must not
    // restart the wait, extend the guard or authorize another click.
    function onRecheck(message, status, elapsed) {
      const edit = pending.get(membershipKey(message));
      if (!edit || edit.before !== message.before || edit.attempt !== message.attempt) return;
      const next = rechecks.next(edit.attempt, status, edit.before, elapsed);
      // A conclusive or final read allows an immediate check on reopen,
      // without starting another retry sequence.
      edit.attempt = next?.attempt ?? rechecks.lastAttempt;
      edit.due = next ? ticks() + next.delay : 0;
    }
    function resumeChecks(command, rows) {
      for (const row of rows) {
        const edit = lookup(command, row.id);
        if (!edit) continue;
        if (playlistPolicy.readStatus(row.membership, edit.before) !== 'unknown') continue;
        // Never publish the state from before an unconfirmed edit.
        delete row.membership;
        row.recheck = { before: edit.before, attempt: edit.attempt, delay: Math.max(0, edit.due - ticks()) };
      }
    }
    const openAfter = key => pending.get(key)?.openAfter;
    return { lookup, record, onRecheck, resumeChecks, openAfter };
  }

  function create(chrome, publishMembership) {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const tabs = root.MusicDeckPlaylistTabs.create({ chrome, wait });
    const edits = createEditGuard();

    async function editPlaylist(page, request, options, execution, verify, { inactiveDestination, checkSave } = {}) {
      const { allowed, onAccepted, budget, deadline } = execution;
      const invoke = phase => page.invoke({ ...request, phase });
      const covered = request.covered === true;
      const change = covered || (request.mode === 'remove' && options.switchTab === true)
        ? await tabs.watchSelection(page.tabId, covered, inactiveDestination) : undefined;
      const changed = { ok: false, reason: 'player-changed' };
      if (covered && !change) return changed;
      async function prepare() {
        execution.stage = 'prepare';
        const pending = invoke('prepare');
        if (checkSave) {
          // A slow or absent chooser need not hide an already updated list.
          // Keep the original deadline and never retry the Save action.
          let active = true;
          async function probe() {
            if (await invoke('waiting') === true && active && await checkSave() && active) await invoke('listed');
          }
          const timer = setTimeout(() => void probe().catch(() => {}), 1200);
          try { return await pending; }
          finally { active = false; clearTimeout(timer); }
        }
        // An inactive document can still be visible. Only a page actually
        // waiting for the ordinary row menu can request a tab switch.
        if (change?.prior && options.switchTab === true) {
          await tabs.revealMenu(change, request.id, pending, invoke, allowed);
        }
        return pending;
      }
      let prepared, committed = false;
      try {
        prepared = await prepare();
        if (change?.interrupted) return changed;
        // No edit was dispatched. Fall back to the visible menu only if the
        // window is uncovered in time and the original target still matches.
        if (covered && prepared?.status === 'needs-window') {
          if (request.minimizedList) return changed;
          delete request.covered;
          request.visibleMenu = !change.prior;
          const selected = async confirm => !change.interrupted && await allowed(confirm) && !change.interrupted;
          const save = request.mode === 'save' ? request : undefined;
          if (!await tabs.waitForWindow(page.tabId, selected, false, save)) {
            return { ok: false, reason: budget.current() >= deadline ? 'command-timeout' : 'player-changed' };
          }
          const verdict = await verify();
          if (verdict === 'exists') return { ok: true, status: 'exists' };
          if (!verdict || change.interrupted) return changed;
          prepared = await prepare();
        }
        // The chooser itself may have changed membership. Reuse the normal
        // pending receipt and read-only checks, without sending a commit.
        if (prepared?.ok && prepared.status === 'requested') tabs.invalidateMembership();
        if (!prepared?.ok || prepared.status !== 'ready') return prepared;
        const verdict = await verify();
        if (verdict === 'exists') return { ok: true, status: 'exists' };
        if (!verdict || change?.interrupted) return changed;
        tabs.invalidateMembership();
        committed = true;
        execution.stage = 'commit';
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
        if (change) await tabs.restoreSelection(change);
      }
    }

    // Decide once from a fresh scan. A changed list or song cancels the
    // prepared edit instead of reversing it or retrying a click.
    async function togglePlaylist(player, request, options, execution, popup) {
      const { allowed, budget, deadline } = execution;
      const { id } = request;
      async function sameSong() {
        execution.stage = 'source';
        return (await player.invoke({ ...request, mode: 'membership', phase: 'verify' }))?.ok;
      }
      if (!await sameSong()) return;
      execution.stage = 'destination';
      const tabId = await tabs.playlistTab(id);
      if (popup && (popup.tabId !== tabId || !popup.valid())) return;
      if (tabId == null) {
        if (options.manageTab === true) await tabs.openMissingList(id, allowed);
        return { ok: true, status: 'unknown' };
      }
      if (tabs.isRefreshing(tabId)) return { ok: true, status: 'unknown' };
      const list = tabId === player.tabId ? player : await tabs.playlistPage(tabId, budget, deadline);
      if (!list) return;
      const inspect = () => list.invoke({ ...request, phase: 'inspect' });
      // Only the initial key press may ask a separate list to catch up.
      // Preparation and commit must continue to verify the same rows.
      let status = await list.invoke({ ...request, phase: 'inspect', recoverEdit: tabId !== player.tabId });
      // A loaded tab can still be waiting for Music to render its rows.
      // Retry only the read in this document, never recovery or an edit.
      while (popup && status === 'unknown' && budget.current() < popup.end) {
        await wait(250);
        if (!await allowed() || await tabs.playlistTab(id) !== tabId || !popup.valid()) return;
        status = await inspect();
      }
      if (popup && (!await allowed(true) || !popup.valid())) return;
      if (!playlistPolicy.definiteMembership(status)) {
        return { ok: true, status: ['duplicate', 'found'].includes(status) ? status : 'unknown' };
      }
      // Never invert the action shown on the Deck. An unknown or stale
      // indication makes this press a read, even if the list is now complete.
      if (status !== request.expected) return { ok: true, status };
      if (execution.pendingBefore === status) {
        execution.repeated = true;
        return { ok: true, status: 'requested' };
      }
      const remove = status === 'present';
      const page = remove ? list : player;
      const edit = { ...request, mode: remove ? 'remove' : 'save', toggle: true,
        remote: remove && tabId !== player.tabId };
      // Selecting a tab in a covered window may not make its menu paint.
      // Prefer the inspected row command while the list is inactive.
      const inactiveDestination = remove && (popup ? popup.inactive :
        edit.remote && (await chrome.tabs.get(tabId)).active === false);
      if (inactiveDestination) edit.covered = true;
      const sameList = async () => {
        execution.stage = 'destination';
        return await tabs.playlistTab(id) === tabId && await inspect() === status &&
          (!popup || popup.valid());
      };
      execution.stage = 'window';
      if (!await tabs.waitForWindow(page.tabId, allowed, options.restoreWindow && !popup?.temporaryWindow, edit) ||
          !await sameSong() || !await sameList()) return;
      const verify = async () => await sameList() && await allowed(true) && await sameSong() &&
        (!popup || popup.valid());
      let observed = false;
      async function checkSave() {
        observed = (!popup || popup.valid()) && await allowed(true) &&
          await tabs.playlistTab(id) === tabId && await inspect() === 'present' &&
          await tabs.playlistTab(id) === tabId && await allowed(true) && (!popup || popup.valid());
        return observed;
      }
      const result = await editPlaylist(page, edit, options, execution, verify, {
        inactiveDestination, checkSave: remove ? undefined : checkSave,
      });
      if (result?.ok === false) return result;
      if (observed && result?.ok && result.status === 'present') {
        tabs.invalidateMembership();
        return result;
      }
      if (!result?.ok || !playlistPolicy.validResult(edit, result)) return { ok: false, reason: 'delivery-uncertain' };
      await tabs.guardEdit(player, edit, result, budget, deadline, list);
      return result;
    }

    // The chooser lists destinations, not reliable membership. Read only
    // already open lists, with bounded work even for a large account.
    async function popupList(result, command, execution) {
      const { videoId } = playerIdentity(command);
      const list = listResult(result);
      list.options = [...new Map(list.options.map(row => [row.id, row])).values()];
      const open = new Set((await musicTabs(chrome) || []).map(tab => {
        if (!tab.url) return;
        const url = new URL(tab.url);
        if (url.pathname === '/playlist') return url.searchParams.get('list');
      }));
      const visible = list.options.slice(0, 3).filter(row => open.has(row.id));
      await Promise.all(visible.map(async row => {
        row.membership = await tabs.displayMembership(row.id, videoId, execution.budget, execution.deadline)
          .catch(() => 'unknown');
      }));
      edits.resumeChecks(command, list.options);
      return list;
    }

    // Only playlist playback can start without a live song. Edits must
    // recheck the original document, pairing and song before the only write.
    async function dispatch(tab, command, diagnostic, execution) {
      const { allowed, budget, deadline, onAccepted } = execution;
      const { mode, id } = command.playlist || {};
      const videoId = normalizeTrackId(command.playerTrackId || command.playerKey);
      if (!playlistPolicy.validMode(mode)) return false;
      if (playlistPolicy.requiresDestination(mode) && !playlistPolicy.validDestination(id)) return false;
      if (mode === 'play' && !tab && command.preferredTabId == null && !command.pageId) {
        if (!await allowed(true)) return false;
        await chrome.tabs.create({ url: MUSIC_URL + 'watch?list=' + id });
        diagnostic.playlist = { status: 'requested' };
        return true;
      }
      if (!tab || tab.discarded || tab.frozen || tab.status === 'loading') return false;
      if (command.source === 'deck' && command.playlist.temporaryWindow === true &&
          (command.playlist.temporaryTab === true || command.playlist.manageTab === true)) {
        execution.appWindowId = tab.windowId;
      }
      if (mode !== 'play' && (!command.pageId || !command.trackEpoch || !videoId ||
          tab.id !== command.preferredTabId)) return false;
      const player = await tabs.playlistPage(tab.id, budget, deadline);
      if (!player || (command.pageId && player.pageId !== command.pageId)) return false;
      if (command.refreshPlayer) {
        const refreshed = await chrome.tabs.sendMessage(tab.id, { type: 'bridge-refresh', pageId: player.pageId,
          ...player.timing }, { frameId: 0 }).catch(() => null);
        if (!refreshed?.ok) return false;
      }
      if (!await allowed(true)) return false;
      const request = { type: 'playlist', mode, id, videoId, nonce: crypto.randomUUID() };
      const invoke = phase => player.invoke({ ...request, phase });
      if (playlistPolicy.edits(mode)) execution.pendingBefore = edits.lookup(command)?.before;
      if (mode === 'toggle') {
        if (!playlistPolicy.validExpectation(command.playlist.expected)) return false;
        request.expected = command.playlist.expected;
        const toggle = scope => togglePlaylist(player, request, command.playlist, execution, scope);
        const temporary = command.source === 'popup' || command.playlist.temporaryTab === true ||
          (command.playlist.manageTab === true && await tabs.appOnly(execution.appWindowId));
        const result = temporary ? await tabs.withPopupList(id, execution, scope =>
          toggle(scope.temporary || command.source === 'popup' ? scope : undefined)) : await toggle();
        if (!result?.ok) {
          diagnostic.reason = ['player-rejected', 'delivery-uncertain', 'command-timeout'].includes(result?.reason)
            ? result.reason : budget.current() >= deadline ? 'command-timeout' : 'player-changed';
          return false;
        }
        diagnostic.playlist = membershipResult(result.status === execution.pendingBefore ? 'unknown' : result.status);
        return true;
      }
      if (mode === 'membership') {
        onAccepted();
        if (!(await invoke('prepare'))?.ok) return false;
        const query = { id, playerId: tab.id, trackEpoch: command.trackEpoch, videoId };
        // Only consecutive read-only Deck checks of the same song can share a popup.
        if (Number.isInteger(execution.appWindowId)) {
          execution.windowGroup = JSON.stringify([tab.windowId, tab.id, command.pageId, command.trackEpoch, videoId]);
        }
        let issue;
        const reportIssue = cause => { issue = cause; };
        const status = command.playlist.temporaryTab === true && previews
          ? await previews.readDeck(query, { ...execution, reportIssue })
          : await tabs.displayMembership(id, videoId, budget, deadline, reportIssue);
        if (!await allowed(true) || !(await invoke('verify'))?.ok) return false;
        if (!active) previews?.observe({ ...query, status });
        diagnostic.playlist = membershipResult(status);
        if (status === 'unknown' && issue) diagnostic.playlist.issue = issue;
        return true;
      }
      if (mode === 'play' || mode === 'remove') onAccepted();
      if (mode === 'choose') tabs.invalidateMembership();
      if (mode === 'save' && await tabs.alreadyListed(player, request, budget, deadline)) {
        if (!await allowed(true) || !(await player.invoke({ ...request, mode: 'membership', phase: 'verify' }))?.ok) return false;
        diagnostic.playlist = { status: 'exists' };
        return true;
      }
      const editing = mode === 'save' || mode === 'remove';
      if (editing && execution.pendingBefore === playlistPolicy.beforeEdit(command.playlist)) {
        if (!(await player.invoke({ ...request, mode: 'membership', phase: 'verify' }))?.ok || !await allowed(true)) return false;
        execution.repeated = true;
        diagnostic.playlist = { status: 'requested' };
        return true;
      }
      if (editing && !await tabs.waitForWindow(tab.id, allowed, command.playlist.restoreWindow, request)) {
        diagnostic.reason ||= budget.current() >= deadline ? 'command-timeout' : 'player-changed';
        return false;
      }
      const verify = async () => {
        const exists = mode === 'save' && await tabs.alreadyListed(player, request, budget, deadline);
        if (!await allowed(true)) return false;
        return exists ? 'exists' : true;
      };
      const result = editing
        ? await editPlaylist(player, request, command.playlist, execution, verify)
        : await invoke('prepare');
      if (!result?.ok) {
        diagnostic.reason = ['player-changed', 'command-timeout'].includes(result?.reason) ? result.reason : 'player-rejected';
        return false;
      }
      if (!playlistPolicy.validResult(request, result)) return false;
      if (mode === 'list') {
        diagnostic.playlist = command.source === 'popup' ? await popupList(result, command, execution) : listResult(result);
        if (command.source === 'popup' && !await allowed(true)) return false;
      } else {
        if (editing) await tabs.guardEdit(player, request, result, budget, deadline);
        // Earlier development plugins only accept requested and exists.
        const legacy = command.playlist.reportResult !== true && result.status === 'saved';
        diagnostic.playlist = { status: legacy ? 'requested' : result.status };
      }
      return true;
    }

    // Both routes operate the same Music menus. Do not queue a second
    // edit behind an in-flight request or replay it after popup closure.
    let active = false;
    const previews = chrome.runtime?.onConnect && root.MusicDeckPopupMembership.create({
      chrome, tabs, wait, busy: () => active, publishMembership, onRecheck: edits.onRecheck, openAfter: edits.openAfter,
    });
    function editUpdate(command, result) {
      const status = result.status === 'requested' ? 'edit-uncertain' : playlistPolicy.popupMembership(result);
      return { ...playerIdentity(command), id: command.playlist.id, status,
        ...(status === 'edit-uncertain' && { before: playlistPolicy.beforeEdit(command.playlist) }),
        ...(result.status === 'exists' && { alreadyListed: true }) };
    }
    function sharePopupResult(command, result) {
      if (!publishMembership || !result) return;
      const player = playerIdentity(command);
      if (result.status === 'list') {
        for (const row of result.options) {
          if (row.membership) publishMembership({ ...player, id: row.id, status: row.membership });
        }
      } else if (playlistPolicy.edits(command.playlist.mode)) {
        publishMembership(editUpdate(command, result));
      }
    }
    function handler(source) {
      return async (tab, command, diagnostic, execution) => {
        if (command.source !== source) return false;
        const exclusive = command.playlist?.mode !== 'membership';
        if (exclusive && active) { diagnostic.reason = 'player-not-ready'; return false; }
        if (exclusive) active = true;
        try {
          if (exclusive && previews) await previews.pause(command.playlist);
          const ok = await dispatch(tab, command, diagnostic, execution);
          if (ok && !execution.repeated) {
            edits.record(command, diagnostic.playlist?.status);
            if (source === 'popup') sharePopupResult(command, diagnostic.playlist);
          }
          return ok;
        } finally {
          if (exclusive) {
            active = false;
            // Resume even on failure. Only a Deck operation can invalidate
            // an already displayed row independently of the popup's own result.
            const edit = !execution.repeated && source === 'deck' && playlistPolicy.edits(command.playlist?.mode);
            const update = edit && diagnostic.playlist && editUpdate(command, diagnostic.playlist);
            const refresh = edit && (execution.stage === 'commit' || playlistPolicy.validMembershipUpdate(update?.status));
            previews?.resume(refresh ? command.playlist.id : undefined, refresh && update);
          }
        }
      };
    }
    async function readOpenList(tabId, id, videoId) {
      if (active) return;
      const status = await tabs.readOpenList(tabId, id, videoId);
      if (!active) return status;
    }
    return { execute: handler('deck'), executePopup: handler('popup'), temporarySelection: tabs.temporarySelection,
      readOpenList, observe: previews?.observe };
  }
  root.MusicDeckPlaylistCommands = Object.freeze({ create });
})(globalThis);
