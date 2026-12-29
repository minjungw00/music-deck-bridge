'use strict';
(function (root) {
  const { restorableTrackId } = root.MusicDeckTrackIdentity;

  function create({ runtime, element: $, translate: t, onPlay }) {
    const button = $('lists'), panel = $('library'), rows = $('playlistRows');
    let target, selection, open = false, busy = false, confirmation;
    let revision = 0;
    function label(node, text) {
      node.title = text;
      node.setAttribute('aria-label', text);
    }
    label(button, t('playlists'));
    $('libraryTitle').textContent = t('playlists');
    $('libraryHint').textContent = t('playlistCurrent');
    const notify = (key, name) => {
      $('playlistResult').textContent = (name ? name + ' · ' : '') + t(key);
    };

    function close() {
      revision++;
      confirmation = undefined;
      open = false;
      panel.hidden = true;
      button.disabled = busy || !target;
      button.setAttribute('aria-expanded', 'false');
      rows.textContent = '';
    }
    function observe(player, enabled) {
      const next = enabled && player.mode !== 'saved' && player.trackEpoch && restorableTrackId(player)
        ? JSON.stringify([player.id, player.key, player.trackEpoch, player.playerTrackId]) : null;
      if (next !== selection) close();
      selection = next;
      target = next && player;
      button.disabled = !target || (busy && !open);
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
      notify('playlistHint');
    }
    function membership(row, status) {
      const known = status === 'present' || status === 'absent';
      // A partial or duplicate match must never become permission to add
      // just because a later read lost the destination tab.
      if (known) row.matched = status === 'present';
      if (status === 'duplicate' || status === 'found') row.matched = true;
      row.state = known ? status : 'unknown';
      row.action.dataset.state = row.state;
      const key = !known ? 'playlistCheck' : status === 'present' ? 'playlistConfirm' : 'playlistAdd';
      label(row.action, row.name + ' · ' + t(key));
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
      notify(result.truncated ? 'playlistPartial' : result.options.length ? 'playlistHint' : 'playlistEmpty');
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
      if (!target || !open || busy || document.hidden) return;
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
        else notify(result?.reason === 'player-changed' ? 'controlChanged' : 'playlistFailed');
      } catch {
        if (issued === revision) notify('playlistFailed');
      } finally {
        busy = false;
        rows.inert = false;
        panel.setAttribute('aria-busy', 'false');
        button.disabled = !target;
      }
    }

    button.addEventListener('click', () => {
      if (open) return close();
      if (busy || button.disabled || document.hidden) return;
      open = true;
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      void run('list');
    });
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !open) return;
      event.preventDefault();
      if (confirmation) cancel(confirmation);
      else { close(); button.focus(); }
    });
    return { observe, close };
  }
  root.MusicDeckPopupPlaylists = Object.freeze({ create });
})(globalThis);
