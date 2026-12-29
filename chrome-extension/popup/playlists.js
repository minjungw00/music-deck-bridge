'use strict';
(function (root) {
  const { restorableTrackId } = root.MusicDeckTrackIdentity;

  function create({ runtime, element: $, translate: t, onPlay }) {
    const button = $('lists'), panel = $('library'), rows = $('playlistRows');
    let target, selection, opening, busy = false, confirmation;
    let revision = 0;
    function label(node, text) {
      node.title = text;
      node.setAttribute('aria-label', text);
    }
    label(button, t('playlists'));
    $('libraryTitle').textContent = t('playlists');
    const notify = (key, name) => {
      $('playlistResult').textContent = key ? (name ? name + ' · ' : '') + t(key) : '';
    };

    function invalidate() {
      revision++;
      confirmation = undefined;
      rows.textContent = '';
    }
    function close() {
      invalidate();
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
      if (opening && (document.hidden || reset || (next && song(player) !== opening.song))) {
        close();
      } else if (opening && next !== selection) {
        // A status poll may lose the player during a modal transition.
        // Drop every row and confirmation before accepting a new epoch.
        invalidate();
        opening.pending = true;
        if (!next) reportInterruption();
      }
      selection = next;
      target = next && player;
      settle();
    }

    function confirm(row, mode) {
      if (confirmation) cancel(confirmation);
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
    function cancel(row) {
      confirmation = undefined;
      row.action.hidden = row.play.hidden = false;
      row.cancel.hidden = row.confirm.hidden = true;
      row.action.focus();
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
        const row = { name, id: item.id, action: node.querySelector('.membership'),
          play: node.querySelector('.playlist-play'), cancel: node.querySelector('.cancel'),
          confirm: node.querySelector('.confirm') };
        membership(row, item.membership);
        label(row.play, name + ' · ' + t('play'));
        row.cancel.textContent = t('playlistCancel');
        row.cancel.addEventListener('click', () => cancel(row));
        row.confirm.addEventListener('click', () => {
          if (confirmation === row) void run(row.mode, row);
        });
        row.action.addEventListener('click', () => {
          if (row.state === 'present') confirm(row, 'toggle');
          else void run('toggle', row);
        });
        row.play.addEventListener('click', () => void run('play', row));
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
      if (confirmation) cancel(confirmation);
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
        rows.inert = false;
        panel.setAttribute('aria-busy', 'false');
        settle();
      }
    }

    button.addEventListener('click', () => {
      if (opening) return close();
      if (busy || button.disabled || document.hidden) return;
      opening = { song: song(target), retryUntil: Date.now() + 3000 };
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
