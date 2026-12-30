'use strict';
(function (root) {
  function create({ element: $, translate: t, request, editor, sdpi, updateKeyArtworkOptions }) {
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
      for (const [row, id] of [['playlistModeRow', 'playlistMode'], ['playlistAutoRow', 'playlistLookup']]) {
        setLabel(row, t(id));
        $(id).setAttribute('aria-label', t(id));
      }
      for (const id of ['playlistAdd', 'playlistToggle', 'playlistOff', 'playlistOpen', 'playlistTemporary',
        'playlistAdvancedLabel', 'playlistManageHint']) $(id).textContent = t(id);
      setLabel('playlistManageTab', t('playlistManageTab'));
      setLabel('playlistSwitchTab', t('playlistSwitchTab'));
      setLabel('playlistRestoreWindow', t('playlistRestoreWindow'));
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
      showMembership(check && check.id === preset?.id && check.browser === preset?.browser ? check : undefined);
    }

    function showPlaylistMode() {
      const settings = editor.settings;
      const configured = Boolean(settings.playlistDestination?.id);
      const preset = controlKey === 'playlist' && configured;
      const toggle = MusicDeckKeyDisplay.requiresPlaylistIcon(controlKey, settings);
      const remove = controlKey === 'playlistremove' && configured;
      const automatic = toggle || settings.playlistAutoCheck === true;
      $('playlistModeRow').classList.toggle('hidden', !preset);
      $('playlistMode').value = toggle ? 'toggle' : 'add';
      $('playlistHint').textContent = preset ? t(toggle ? 'playlistToggleHint' : 'playlistHint') : '';
      $('playlistHint').classList.toggle('hidden', !preset);
      $('playlistAutoRow').classList.toggle('hidden', !preset);
      $('playlistOff').hidden = $('playlistOff').disabled = toggle;
      $('playlistLookup').value = !automatic ? 'off' : settings.playlistBackgroundCheck === true ? 'temporary' : 'open';
      $('playlistAdvanced').classList.toggle('hidden', !preset && !remove);
      $('playlistManageTabRow').classList.toggle('hidden', !toggle);
      $('playlistSwitchTabRow').classList.toggle('hidden', !toggle && !remove);
      $('playlistRestoreWindowRow').classList.toggle('hidden', !preset && !remove);
      showTabPriority();
      $('playlistCheckRow').classList.toggle('hidden', !preset && !remove);
      updateKeyArtworkOptions();
    }
    function showTabPriority() {
      const keepOpen = MusicDeckKeyDisplay.requiresPlaylistIcon(controlKey, editor.settings) && $('playlistManageTab').value === true;
      $('playlistManageHint').classList.toggle('hidden', !keepOpen);
    }
    $('playlistManageTab').addEventListener('valuechange', showTabPriority);

    // Keep the original per-key flags. Stage related fields in SDPI's shared
    // settings before saving the last change, so the host sees one update.
    const writers = new Map(['playlistToggle', 'playlistAutoCheck', 'playlistBackgroundCheck'].map(key => [
      key, { stage: sdpi.useSettings(key, null, 0, false)[1], save: sdpi.useSettings(key, null, 0)[1] },
    ]));
    async function changeMode(patch) {
      const changes = Object.entries(patch).filter(([key, value]) => editor.settings[key] !== value);
      try {
        for (const [index, [key, value]] of changes.entries()) {
          const writer = writers.get(key);
          await (index === changes.length - 1 ? writer.save(value) : writer.stage(value));
        }
        editor.receive(patch);
        showMembership();
      } catch {
        $('playlistStatus').textContent = t('playlistFailed');
      }
      showPlaylistMode();
    }
    $('playlistMode').addEventListener('change', () => changeMode({ playlistToggle: $('playlistMode').value === 'toggle' }));
    $('playlistLookup').addEventListener('change', () => {
      const value = $('playlistLookup').value;
      // A toggle always checks. Preserve the Add-only preference while toggling.
      if (editor.settings.playlistToggle === true && value === 'off') return showPlaylistMode();
      return changeMode({
        ...(editor.settings.playlistToggle !== true && { playlistAutoCheck: value !== 'off' }),
        playlistBackgroundCheck: value === 'temporary',
      });
    });

    const issueLabels = { unpaired: 'unpaired', player: 'playerMissing', access: 'siteAccessRequired' };
    function showMembership(check) {
      const visible = ['playlist', 'playlistremove'].includes(controlKey) && !!editor.settings.playlistDestination?.id;
      const checking = check?.status === 'checking';
      $('playlistCheck').disabled = checking;
      const issue = check?.status === 'unknown' && check.issue;
      const label = issue ? issueLabels[issue] || 'membership_' + issue : 'membership_' + check?.status;
      const message = visible && check ? t(label) || t('membership_unknown') : '';
      if ($('playlistMembership').textContent === message) return;
      $('playlistMembership').textContent = message;
      clearTimeout(membershipTimeout);
      if (message) membershipTimeout = setTimeout(() => showMembership(), checking ? 11000 : 7000);
    }

    $('playlistCheck').addEventListener('click', () => {
      const preset = editor.settings.playlistDestination;
      if (!controlKey || !preset?.id || $('playlistCheck').disabled) return;
      showMembership({ status: 'checking' });
      void request('playlist-check', { id: preset.id, browser: preset.browser });
    });

    function render() {
      if (!playlistActions.has(controlKey)) return;
      showPlaylistMode();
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
        showPlaylistMode();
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
