'use strict';
(function (root) {
  const { restorableTrackId } = root.MusicDeckTrackIdentity;

  function create({ runtime, element: $, translate: t, onPlay }) {
    const button = $('lists'), panel = $('library'), rows = $('playlistRows');
    let target, selection, opening, busy = false, confirmation;
    let revision = 0;
    const entries = [];
    let port, timer, checking, sequence = 0;
    function label(node, text) {
      node.title = text;
      node.setAttribute('aria-label', text);
    }
    label(button, t('playlists'));
    $('libraryTitle').textContent = t('playlists');
    const notify = (key, name) => {
      $('playlistResult').textContent = key ? (name ? name + ' · ' : '') + t(key) : '';
    };

    function stopChecks() {
      if (timer) clearTimeout(timer);
      timer = undefined;
      if (!checking) return;
      checking = undefined;
      try { port?.postMessage({ cancel: true }); } catch { /* disconnected */ }
    }
    function checkVisible() {
      timer = undefined;
      if (!target || !opening || busy || confirmation || document.hidden || !runtime.connect) return;
      const bounds = rows.getBoundingClientRect();
      const visible = entries.filter(row => {
        const box = row.node.getBoundingClientRect();
        const center = (box.top + box.bottom) / 2;
        return center >= bounds.top && center < bounds.bottom;
      }).slice(0, 3);
      if (checking && visible.includes(checking.row)) return;
      stopChecks();
      const row = visible.find(item => !item.checked);
      if (!row) return;
      try {
        if (!port) {
          const channel = runtime.connect({ name: 'popup-membership' });
          channel.onDisconnect.addListener(() => {
            if (channel === port) port = checking = undefined;
          });
          channel.onMessage.addListener(({ seq, status }) => {
            if (channel !== port || checking?.seq !== seq) return;
            const { row } = checking;
            checking = undefined;
            row.checked = true;
            membership(row, status);
            checkVisible();
          });
          port = channel;
        }
        checking = { row, seq: ++sequence };
        port.postMessage({ seq: sequence, id: row.id, videoId: restorableTrackId(target) });
      } catch { checking = undefined; }
    }
    function scheduleChecks() {
      if (!entries.length || !target || busy || confirmation || !runtime.connect) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(checkVisible, 200);
    }
    rows.addEventListener('scroll', scheduleChecks, { passive: true });

    function invalidate() {
      stopChecks();
      revision++;
      confirmation = undefined;
      entries.length = 0;
      rows.textContent = '';
    }
    function close() {
      invalidate();
      port?.disconnect();
      port = undefined;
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
      if (opening && (document.hidden || reset || (next && player.id !== opening.playerId))) {
        close();
      } else if (opening && entries.length && (changed || next !== selection)) {
        // Keep the destinations and scroll position, never a confirmation
        // or a membership result from a previous song.
        stopChecks();
        revision++;
        if (confirmation) cancel(confirmation, false);
        if (next) opening.song = song(player);
        for (const row of entries) {
          row.checked = row.matched = false;
          membership(row, 'unknown');
        }
        rows.inert = busy || !next;
        notify(next ? null : 'playlistWorking');
      } else if (opening && (changed || next !== selection)) {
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
      const refresh = changed || next !== selection;
      selection = next;
      target = next && player;
      settle();
      if (refresh) scheduleChecks();
    }

    function confirm(row, mode) {
      if (confirmation) cancel(confirmation, false);
      stopChecks();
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
        scheduleChecks();
      }
      notify();
    }
    function membership(row, status) {
      const known = status === 'present' || status === 'absent';
      // A partial or duplicate match must never become permission to add
      // just because a later read lost the destination tab.
      if (known) row.matched = status === 'present';
      if (status === 'duplicate' || status === 'found') row.matched = true;
      row.state = known ? status : 'unknown';
      const partial = status === 'found' || status === 'duplicate';
      row.action.dataset.state = partial ? status : row.state;
      const key = { present: 'playlistConfirm', absent: 'playlistAdd', duplicate: 'playlistDuplicate',
        found: 'playlistPresent' }[status] || 'playlistCheck';
      label(row.action, row.name + ' · ' + t(key) + (partial ? ' · ' + t('playlistCheck') : ''));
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
        notify(status === 'playing' ? 'playlistPlaying' : 'playlistRequested', row.name);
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
      const state = { saved: 'present', exists: 'present', removed: 'absent' }[status] || status;
      membership(row, result.partialMatch ? 'found' : state);
      const message = { saved: 'playlistSaved', exists: 'playlistPresent', removed: 'playlistRemoved',
        present: 'playlistPresent', absent: 'playlistAbsent', requested: 'playlistRequested',
        duplicate: 'playlistDuplicate' }[status];
      notify(message || 'playlistIncomplete', row.name);
    }

    async function run(mode, row) {
      if (!target || !opening || busy || document.hidden) return;
      if (mode !== 'list') opening.retryUntil = 0;
      const issued = revision;
      stopChecks();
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
        scheduleChecks();
      }
    }

    button.addEventListener('click', () => {
      if (opening) return close();
      if (busy || button.disabled || document.hidden) return;
      opening = { playerId: target.id, song: song(target), retryUntil: Date.now() + 3000 };
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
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
