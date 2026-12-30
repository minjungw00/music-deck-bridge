'use strict';
(function (root) {
  function create({ element: $, translate: t, request, editor, sdpi }) {
    let controlKey = '';
    let playlistChoices = [];
    let playlistBrowser = '';
    let playlistTimeout;
    let membershipTimeout;
    const playlistActions = new Set(['playlist', 'playlistremove', 'playlistplay', 'playlistdial']);

    function localize(action, setLabel) {
      const playlistLabel = t(action === 'playlistdial' ? 'playlistStart' : 'playlistRow');
      setLabel('playlistRow', playlistLabel);
      $('playlistDestination').setAttribute('aria-label', playlistLabel);
      $('playlistRefresh').textContent = t('playlistRefresh');
      setLabel('playlistToggle', t('playlistToggle'));
      setLabel('playlistManageTab', t('playlistManageTab'));
      setLabel('playlistSwitchTab', t('playlistSwitchTab'));
      setLabel('playlistRestoreWindow', t('playlistRestoreWindow'));
      setLabel('playlistAutoCheck', t('playlistAutoCheck'));
      setLabel('playlistBackgroundCheck', t('playlistBackgroundCheck'));
      $('playlistCheck').textContent = t('playlistCheck');
    }

    function mount(action) {
      controlKey = action;
      if (!playlistActions.has(controlKey)) return;
      document.body.insertBefore($('playlistSection'), $('keyArtworkSection'));
      $('playlistSection').classList.remove('hidden');
      render();
    }

    function receiveMembership(check) {
      const preset = editor.settings.playlistDestination;
      showMembership(check && check.id === preset?.id && check.browser === preset?.browser ? check.status : undefined);
    }

    function showPlaylistMode() {
      const configured = Boolean(editor.settings.playlistDestination?.id);
      const preset = controlKey === 'playlist' && configured;
      const toggle = preset && $('playlistToggle').value === true;
      $('playlistToggleRow').classList.toggle('hidden', !preset);
      const hint = $('playlistHint');
      const warning = preset ? t(toggle ? 'playlistToggleHint' : 'playlistHint') : '';
      if (hint.textContent !== warning) hint.textContent = warning;
      hint.classList.toggle('hidden', !preset);
      $('playlistManageTabRow').classList.toggle('hidden', !toggle);
      const remove = controlKey === 'playlistremove' && configured;
      $('playlistSwitchTabRow').classList.toggle('hidden', !toggle && !remove);
      $('playlistRestoreWindowRow').classList.toggle('hidden', !preset && !remove);
      $('playlistAutoRow').classList.toggle('hidden', !preset || toggle);
      $('playlistBackgroundRow').classList.toggle('hidden', !preset || (!toggle && $('playlistAutoCheck').value !== true));
    }
    $('playlistAutoCheck').addEventListener('valuechange', showPlaylistMode);
    $('playlistToggle').addEventListener('valuechange', showPlaylistMode);

    function showMembership(status) {
      const visible = ['playlist', 'playlistremove'].includes(controlKey) && !!editor.settings.playlistDestination?.id;
      showPlaylistMode();
      $('playlistCheckRow').classList.toggle('hidden', !visible);
      $('playlistCheck').disabled = status === 'checking';
      const message = visible && status ? t('membership_' + status) : '';
      if ($('playlistMembership').textContent === message) return;
      $('playlistMembership').textContent = message;
      clearTimeout(membershipTimeout);
      if (message) membershipTimeout = setTimeout(() => showMembership(), 7000);
    }

    $('playlistCheck').addEventListener('click', () => {
      const preset = editor.settings.playlistDestination;
      if (!controlKey || !preset?.id || $('playlistCheck').disabled) return;
      showMembership('checking');
      void request('playlist-check', { id: preset.id, browser: preset.browser });
    });

    function render() {
      if (!playlistActions.has(controlKey)) return;
      showMembership();
      const saved = editor.settings.playlistDestination;
      const select = $('playlistDestination');
      if (controlKey === 'playlistdial') {
        const library = editor.settings.playlistLibrary;
        playlistChoices = Array.isArray(library?.options) ? library.options : [];
        playlistBrowser = library?.browser;
      }
      const choices = playlistChoices.slice();
      if (saved?.id && (saved.browser !== playlistBrowser || !choices.some(row => row.id === saved.id))) {
        choices.unshift(saved);
      }
      // Compute repeated titles once even for large libraries.
      const names = new Set();
      const duplicates = new Set();
      for (const row of choices) {
        if (!row) continue;
        if (names.has(row.name)) duplicates.add(row.name);
        names.add(row.name);
      }
      const rows = controlKey === 'playlistdial' && choices.length ? choices : [null, ...choices];
      select.replaceChildren(...rows.map(row => {
        const option = document.createElement('option');
        option.value = row ? JSON.stringify([row.browser || playlistBrowser, row.id]) : '';
        const repeated = row && duplicates.has(row.name);
        option.textContent = row ? row.name + (repeated ? ' · ' + row.id.slice(-6) : '') :
          t(controlKey === 'playlist' ? 'playlistChoose' : 'playlistSelect');
        return option;
      }));
      select.value = saved?.id ? JSON.stringify([saved.browser, saved.id]) : '';
    }

    async function receiveOptions(payload) {
      if (!playlistActions.has(controlKey)) return;
      clearTimeout(playlistTimeout);
      playlistBrowser = payload.browser;
      playlistChoices = payload.ok && Array.isArray(payload.options) ? payload.options.filter(row =>
        typeof row?.name === 'string' && /^PL[\w-]{1,178}$/.test(row.id)) : [];
      const partial = payload.truncated || playlistChoices.length < payload.options?.length;
      let message = !payload.ok ? t('playlistFailed') : partial ?
        t('playlistPartial') : playlistChoices.length ? '' : t('playlistEmpty');
      const dial = controlKey === 'playlistdial' && payload.ok && Array.isArray(payload.options);
      if (dial && partial && editor.settings.playlistLibrary?.options?.length) {
        // render() restores both the library and its browser from the saved settings.
        message = t('playlistKept');
      } else if (dial) {
        const saved = editor.settings.playlistDestination;
        const start = playlistChoices.find(row => playlistBrowser === saved?.browser && row.id === saved.id) || playlistChoices[0];
        const settings = { playlistLibrary: { browser: playlistBrowser, options: playlistChoices },
          playlistDestination: start ? { ...start, browser: playlistBrowser } : null };
        try {
          await sdpi.streamDeckClient.setSettings({ ...editor.settings, ...settings });
          editor.receive(settings);
        } catch { message = t('playlistFailed'); }
      }
      $('playlistRefresh').disabled = false;
      render();
      $('playlistStatus').textContent = message;
    }

    $('playlistRefresh').addEventListener('click', () => {
      if (!playlistActions.has(controlKey) || $('playlistRefresh').disabled) return;
      $('playlistRefresh').disabled = true;
      $('playlistStatus').textContent = t('playlistLoading');
      playlistTimeout = setTimeout(() => receiveOptions({ ok: false }), 8000);
      void request('playlist-options');
    });
    // Keep the native selector and SDPI checkboxes on the same settings snapshot
    // even before Stream Deck echoes the new destination.
    const [, saveDestination] = sdpi.useSettings('playlistDestination', null, 0);
    $('playlistDestination').addEventListener('change', async () => {
      const value = $('playlistDestination').value;
      const row = playlistChoices.find(item => JSON.stringify([playlistBrowser, item.id]) === value);
      if (value && !row) return;
      const playlistDestination = row ? { id: row.id, name: row.name, browser: playlistBrowser } : null;
      try {
        if (controlKey === 'playlistdial') await sdpi.streamDeckClient.setSettings({ ...editor.settings, playlistDestination });
        else await saveDestination(playlistDestination);
        editor.receive({ playlistDestination });
        showMembership();
      } catch {
        render();
        $('playlistStatus').textContent = t('playlistFailed');
      }
    });

    return { localize, mount, render, receiveOptions, receiveMembership };
  }
  root.MusicDeckPlaylistEditor = Object.freeze({ create });
})(globalThis);
