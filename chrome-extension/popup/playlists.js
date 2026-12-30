'use strict';
(function (root) {
  const { restorableTrackId } = root.MusicDeckTrackIdentity;
  const { playlistPolicy } = root.MusicDeckCommandPolicy;

  function sameSong(target, update) {
    return target && update && String(update.playerId) === String(target.id) &&
      update.trackEpoch === target.trackEpoch && update.videoId === restorableTrackId(target);
  }

  function visibleRows(rows, entries) {
    const bounds = rows.getBoundingClientRect();
    const visible = [];
    for (const row of entries) {
      const box = row.node.getBoundingClientRect();
      const center = (box.top + box.bottom) / 2;
      if (center >= bounds.top && center < bounds.bottom) visible.push(row);
      if (visible.length === 3) break;
    }
    return visible;
  }

  // Keep one read in flight. Cancelling a read retains the panel's cache,
  // while disconnecting releases it along with the worker port.
  function createChecks({ runtime, rows, entries, player, membership, invalidateRow, phase, receive }) {
    let port, timer, checking, sequence = 0;

    function stop() {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (!checking) return;
      phase(checking.row, checking.row.retry ? 'pending' : 'waiting');
      checking = undefined;
      try { port?.postMessage({ cancel: true }); } catch { /* disconnected */ }
    }

    function connect() {
      const channel = runtime.connect({ name: 'popup-membership' });
      channel.onDisconnect.addListener(() => {
        if (channel === port) {
          port = undefined;
          if (checking) {
            const { row } = checking;
            checking = undefined;
            row.checked = true;
            membership(row, 'unknown');
          }
        }
      });
      channel.onMessage.addListener(({ seq, status, resume, id, update, receipt }) => {
        if (channel !== port) return;
        if (update) {
          const target = player();
          if (!sameSong(target, update) || !playlistPolicy.observedMembership(update.status)) return;
          const row = entries.find(item => item.id === update.id);
          if (!row || row.before === update.status) return;
          if (checking?.row === row) stop();
          receive(row, update.status);
          schedule();
          return;
        }
        if (resume) {
          if (!checking && !id) return;
          stop();
          const row = id && entries.find(item => item.id === id);
          if (row) invalidateRow(row, receipt);
          schedule();
          return;
        }
        if (!checking || checking.seq !== seq) return;
        const { row } = checking;
        checking = undefined;
        receive(row, status);
        checkVisible();
      });
      return channel;
    }

    function checkVisible() {
      const target = player();
      if (!target || document.hidden) return;
      const visible = visibleRows(rows, entries);
      if (checking && visible.includes(checking.row)) return;
      stop();
      const row = visible.find(item => !item.checked);
      if (!row) return;
      listen();
      if (!port) {
        row.checked = true;
        membership(row, 'unknown');
        return;
      }
      try {
        phase(row, 'checking');
        checking = { row, seq: ++sequence };
        port.postMessage({ seq: sequence, id: row.id, videoId: restorableTrackId(target),
          playerId: target.id, trackEpoch: target.trackEpoch,
          ...(row.before && { before: row.before, attempt: row.retry }) });
      } catch {
        checking = undefined;
        row.checked = true;
        membership(row, 'unknown');
      }
    }

    function schedule() {
      if (!entries.length || !player() || !runtime.connect) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(checkVisible, 200);
    }

    function disconnect() {
      port?.disconnect();
      port = undefined;
    }
    function listen() {
      // Even a fully resolved list can change when a Deck key is pressed.
      if (!runtime.connect) return;
      try { port ??= connect(); } catch { /* retry on the next check */ }
    }
    return { listen, schedule, stop, disconnect };
  }

  function create({ runtime, element: $, translate: t, onPlay }) {
    const button = $('lists'), panel = $('library'), rows = $('playlistRows');
    let target, selection, opening, busy = false, confirmation, resultId;
    let revision = 0;
    const entries = [];
    const checks = createChecks({
      runtime, rows, entries, membership, phase, receive,
      player: () => opening && !busy && !confirmation && target,
      invalidateRow(row, receipt) {
        if (confirmation === row) cancel(row, false);
        if (resultId === row.id) notify();
        const previous = row.action.dataset.state;
        resetRow(row);
        if (!sameSong(target, receipt)) return;
        if (receipt.status === 'edit-uncertain') recheck(row, receipt.before);
        else if (playlistPolicy.observedMembership(receipt.status)) {
          receive(row, receipt.alreadyListed ? playlistPolicy.membershipAfter('exists', previous) : receipt.status);
        }
      },
    });
    rows.addEventListener('scroll', checks.schedule, { passive: true });

    function label(node, text) {
      node.title = text;
      node.setAttribute('aria-label', text);
    }
    label(button, t('playlists'));
    $('libraryTitle').textContent = t('playlists');
    const notify = (key, row) => {
      resultId = row?.id;
      $('playlistResult').textContent = key ? (row?.name ? row.name + ' · ' : '') + t(key) : '';
    };

    function invalidate() {
      checks.stop();
      revision++;
      confirmation = undefined;
      for (const row of entries) clearTimeout(row.retryTimer);
      entries.length = 0;
      rows.textContent = '';
    }
    function close() {
      invalidate();
      checks.disconnect();
      opening = undefined;
      panel.hidden = true;
      button.disabled = busy || !target;
      button.setAttribute('aria-expanded', 'false');
    }
    const song = player => JSON.stringify([player.id, restorableTrackId(player), player.title, player.artist]);
    function reportInterruption() {
      const remaining = opening.retryUntil - Date.now();
      if (remaining <= 0) return notify('controlChanged');
      // A failed read can precede the status poll that restores the song.
      // Only show an error if this exact read is still unresolved.
      const interrupted = revision;
      notify('playlistWorking');
      setTimeout(() => {
        if (interrupted === revision) notify('controlChanged');
      }, remaining);
    }
    function settle() {
      button.disabled = !opening && (busy || !target);
      if (!opening?.pending || busy || !target || document.hidden) return;
      opening.pending = false;
      // An interrupted lookup may restart once, only on a fresh binding.
      // Never reopen Music's menus on a later visit or replay an action.
      if (Date.now() > opening.retryUntil) return notify('controlChanged');
      opening.retryUntil = 0;
      void run('list');
    }
    function observe(player, enabled, reset) {
      const next = enabled && !reset && player.mode !== 'saved' && player.trackEpoch && restorableTrackId(player)
        ? JSON.stringify([player.id, player.key, player.trackEpoch, player.playerTrackId]) : null;
      const changed = next && opening && song(player) !== opening.song;
      const refresh = changed || next !== selection;
      if (opening && (document.hidden || reset || (next && player.id !== opening.playerId))) {
        close();
      } else if (opening && entries.length && refresh) {
        // Keep the destinations and scroll position, never a confirmation
        // or a membership result from a previous song.
        checks.stop();
        revision++;
        if (confirmation) cancel(confirmation, false);
        if (next) opening.song = song(player);
        for (const row of entries) {
          row.matched = false;
          resetRow(row);
        }
        rows.inert = busy || !next;
        notify(next ? null : 'playlistWorking');
      } else if (opening && refresh) {
        // A status poll may lose the player during a modal transition.
        // Drop every row and confirmation before accepting a new epoch.
        invalidate();
        if (changed) {
          opening.song = song(player);
          opening.retryUntil = Date.now() + 3000;
        }
        opening.pending = true;
        if (!next) reportInterruption();
      }
      selection = next;
      target = next && player;
      settle();
      if (refresh) checks.schedule();
    }

    function confirm(row, mode) {
      if (confirmation) cancel(confirmation, false);
      checks.stop();
      confirmation = row;
      row.action.hidden = row.play.hidden = true;
      row.cancel.hidden = row.confirm.hidden = false;
      row.confirm.textContent = t(mode === 'save' ? 'playlistAdd' : 'playlistRemove');
      label(row.confirm, row.name + ' · ' + row.confirm.textContent);
      row.mode = mode;
      notify(mode === 'save' ? 'playlistUncertain' : 'playlistConfirm');
      row.confirm.setAttribute('aria-describedby', 'playlistResult');
      row.cancel.focus();
    }
    function cancel(row, resume = true) {
      confirmation = undefined;
      row.action.hidden = row.play.hidden = false;
      row.cancel.hidden = row.confirm.hidden = true;
      if (resume) {
        row.action.focus();
        checks.schedule();
      }
      notify();
    }
    function phase(row, value) {
      row.action.dataset.phase = value;
      row.action.setAttribute('aria-busy', String(value === 'checking'));
      if (value) label(row.action, row.name + ' · ' + t(value === 'pending' ? 'playlistRequested' : 'playlistWorking'));
    }
    function resetRow(row) {
      row.checked = false;
      membership(row, 'unknown');
    }
    // Retries only enter the visible-row reader. They cannot replay a click.
    function recheck(row, before, { attempt, delay } = playlistPolicy.rechecks[0]) {
      row.before = before;
      row.checked = true;
      row.retry = attempt;
      phase(row, 'pending');
      row.retryTimer = setTimeout(() => {
        row.checked = false;
        checks.schedule();
      }, delay);
    }
    function receive(row, status) {
      if (row.retry && status === row.before) status = 'unknown';
      const next = row.retry && playlistPolicy.rechecks[row.retry];
      if (next && status === 'unknown') return recheck(row, row.before, next);
      if (row.retry && resultId === row.id && status !== 'unknown') notify();
      row.checked = true;
      membership(row, status);
    }
    function membership(row, status) {
      clearTimeout(row.retryTimer);
      row.retry = 0;
      row.before = undefined;
      phase(row, '');
      const known = playlistPolicy.definiteMembership(status);
      const partial = status === 'found' || status === 'duplicate';
      // A partial or duplicate match must never become permission to add
      // just because a later read lost the destination tab.
      if (known) row.matched = status === 'present';
      if (partial) row.matched = true;
      row.state = known ? status : 'unknown';
      row.action.dataset.state = partial ? status : row.state;
      const key = { present: 'playlistConfirm', absent: 'playlistAdd', duplicate: 'playlistDuplicate',
        found: 'playlistPresent' }[status] || 'playlistCheck';
      label(row.action, row.name + ' · ' + t(key) + (partial ? ' · ' + t('playlistCheck') : ''));
      if (!row.checked && !partial && runtime.connect) phase(row, 'waiting');
    }
    function bindMembership(row) {
      // A native click fires on release. A check that becomes Add while the
      // button is held must never inherit permission to save the song.
      let pressed;
      const begin = () => { pressed = { revision, state: row.action.dataset.state }; };
      row.action.addEventListener('pointerdown', event => {
        if (event.button === 0) begin();
      });
      row.action.addEventListener('pointercancel', () => { pressed = undefined; });
      row.action.addEventListener('keydown', event => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        if (event.repeat) event.preventDefault();
        else begin();
      });
      row.action.addEventListener('click', () => {
        const start = pressed;
        pressed = undefined;
        if (start && (start.revision !== revision || start.state !== row.action.dataset.state)) return;
        if (row.retry) return notify('playlistRequested', row);
        if (row.state === 'present') confirm(row, 'toggle');
        else void run('toggle', row);
      });
    }
    function render(result) {
      const names = new Set(), repeated = new Set();
      for (const { name } of result.options) {
        if (names.has(name)) repeated.add(name);
        names.add(name);
      }
      for (const item of result.options) {
        const node = $('playlistRow').content.firstElementChild.cloneNode(true);
        const name = repeated.has(item.name) ? item.name + ' · ' + item.id.slice(-6) : item.name;
        const title = node.querySelector('.playlist-name');
        title.textContent = name;
        title.title = name;
        const row = { name, node, id: item.id, checked: ['present', 'absent', 'duplicate'].includes(item.membership),
          action: node.querySelector('.membership'),
          play: node.querySelector('.playlist-play'), cancel: node.querySelector('.cancel'),
          confirm: node.querySelector('.confirm') };
        membership(row, item.membership);
        if (item.recheck && runtime.connect) {
          row.matched = item.recheck.before === 'present';
          recheck(row, item.recheck.before, item.recheck);
        }
        label(row.play, name + ' · ' + t('play'));
        row.cancel.textContent = t('playlistCancel');
        row.cancel.addEventListener('click', () => cancel(row));
        row.confirm.addEventListener('click', () => {
          if (confirmation === row) void run(row.mode, row);
        });
        bindMembership(row);
        row.play.addEventListener('click', () => void run('play', row));
        entries.push(row);
        rows.append(node);
      }
      notify(result.truncated ? 'playlistPartial' : result.options.length ? null : 'playlistEmpty');
    }

    function outcome(row, mode, result) {
      const { status } = result;
      if (mode === 'list') return render(result);
      if (mode === 'play') {
        notify(status === 'playing' ? 'playlistPlaying' : 'playlistRequested', row);
        onPlay();
        return;
      }
      row.checked = true;
      if (mode === 'toggle' && status === 'unknown' && row.state === 'unknown' && !result.partialMatch && !row.matched) {
        // A question mark never writes. A separate explicit press can
        // request one ordinary Add even if the destination is not open.
        confirm(row, 'save');
        return;
      }
      const before = playlistPolicy.beforeEdit({ mode, expected: row.state });
      membership(row, playlistPolicy.popupMembership(result, row.action.dataset.state));
      if (status === 'requested' && runtime.connect) recheck(row, before);
      const message = { saved: 'playlistSaved', exists: 'playlistPresent', removed: 'playlistRemoved',
        present: 'playlistPresent', absent: 'playlistAbsent', requested: 'playlistRequested',
        duplicate: 'playlistDuplicate' }[status];
      notify(message || 'playlistIncomplete', row);
    }

    async function run(mode, row) {
      if (!target || !opening || busy || document.hidden) return;
      if (mode !== 'list') opening.retryUntil = 0;
      const issued = revision;
      checks.stop();
      if (confirmation) cancel(confirmation, false);
      busy = true;
      panel.setAttribute('aria-busy', 'true');
      rows.inert = true;
      notify('playlistWorking');
      try {
        const result = await runtime.sendMessage({ type: 'popup-playlist', mode, id: row?.id,
          ...(mode === 'toggle' && { expected: row.state }),
          playerId: target.id, trackKey: target.key, trackEpoch: target.trackEpoch, playerTrackId: target.playerTrackId });
        if (issued !== revision) return;
        rows.inert = false;
        if (result?.ok && result.playlist) outcome(row, mode, result.playlist);
        else if (result?.reason === 'player-changed') reportInterruption();
        else notify('playlistFailed');
      } catch {
        if (issued === revision) notify('playlistFailed');
      } finally {
        busy = false;
        rows.inert = !target;
        panel.setAttribute('aria-busy', 'false');
        settle();
        checks.schedule();
      }
    }

    button.addEventListener('click', () => {
      if (opening) return close();
      if (busy || button.disabled || document.hidden) return;
      opening = { playerId: target.id, song: song(target), retryUntil: Date.now() + 3000 };
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      checks.listen();
      void run('list');
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !opening) return;
      event.preventDefault();
      if (confirmation) cancel(confirmation);
      else { close(); button.focus(); }
    });
    return { observe, close };
  }
  root.MusicDeckPopupPlaylists = Object.freeze({ create });
})(globalThis);
