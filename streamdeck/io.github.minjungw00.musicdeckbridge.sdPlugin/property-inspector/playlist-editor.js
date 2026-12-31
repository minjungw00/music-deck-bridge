'use strict';
(function (root) {
  function create({ element: $, translate: t, request, editor, sdpi, browsers, updateKeyArtworkOptions }) {
    let controlKey = '';
    let activeBrowser = null;
    let loadedLibrary;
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
      for (const id of ['playlistAdd', 'playlistToggle', 'playlistOff', 'playlistOpen',
        'playlistAdvancedLabel', 'playlistManageHint']) $(id).textContent = t(id);
      setLabel('playlistManageTab', t('playlistManageTab'));
      setLabel('playlistTemporaryWindow', t('playlistTemporaryWindow'));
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

    function keySettings() {
      return MusicDeckPlaylistSettings.playlistKeySettings(controlKey, editor.settings);
    }

    function showPlaylistMode() {
      const { preset, toggle, remove, lookup } = keySettings();
      $('playlistModeRow').classList.toggle('hidden', !preset);
      $('playlistMode').value = toggle ? 'toggle' : 'add';
      $('playlistHint').textContent = preset ? t(toggle ? 'playlistToggleHint' : 'playlistHint') : '';
      $('playlistHint').classList.toggle('hidden', !preset);
      $('playlistAutoRow').classList.toggle('hidden', !preset);
      $('playlistOff').hidden = $('playlistOff').disabled = toggle;
      $('playlistTemporary').textContent = t(toggle ? 'playlistTemporaryRecommended' : 'playlistTemporary');
      $('playlistLookup').value = lookup;
      $('playlistAdvanced').classList.toggle('hidden', !preset && !remove);
      $('playlistManageTabRow').classList.toggle('hidden', !toggle);
      $('playlistTemporaryWindowRow').classList.toggle('hidden',
        lookup !== 'temporary' || editor.settings.playlistDestination?.browser === 'firefox');
      $('playlistSwitchTabRow').classList.toggle('hidden', !toggle && !remove);
      $('playlistRestoreWindowRow').classList.toggle('hidden', !preset && !remove);
      showTabPriority();
      $('playlistCheckRow').classList.toggle('hidden', !preset && !remove);
      updateKeyArtworkOptions();
    }
    function showTabPriority() {
      const keepOpen = keySettings().toggle && $('playlistManageTab').value === true;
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
    $('playlistMode').addEventListener('change', () => {
      const toggle = $('playlistMode').value === 'toggle';
      // Both modes share the effective lookup. Entering toggle from Off must
      // never reactivate a dormant temporary-tab flag from an older profile.
      const patch = { playlistToggle: toggle, playlistAutoCheck: true };
      if (keySettings().lookup === 'off' && editor.settings.playlistBackgroundCheck === true) {
        patch.playlistBackgroundCheck = false;
      }
      return changeMode(patch);
    });
    $('playlistLookup').addEventListener('change', () => {
      const value = $('playlistLookup').value;
      if (keySettings().toggle && value === 'off') return showPlaylistMode();
      return changeMode({
        playlistAutoCheck: value !== 'off',
        playlistBackgroundCheck: value === 'temporary',
      });
    });

    const issueLabels = { unpaired: 'unpaired', player: 'playerMissing', access: 'siteAccessRequired' };
    function showMembership(check) {
      const { preset, remove } = keySettings();
      const checking = check?.status === 'checking';
      $('playlistCheck').disabled = checking;
      const issue = check?.status === 'unknown' && check.issue;
      const label = issue ? issueLabels[issue] || 'membership_' + issue : 'membership_' + check?.status;
      const message = (preset || remove) && check ? t(label) || t('membership_unknown') : '';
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

    // A dial navigates its saved library. Buttons only keep the choices
    // loaded during this editing session. Rendering never changes either.
    function currentLibrary() {
      const library = controlKey === 'playlistdial' ? editor.settings.playlistLibrary : loadedLibrary;
      return { browser: library?.browser, options: Array.isArray(library?.options) ? library.options : [] };
    }

    function optionValue(browser, id) {
      return JSON.stringify([browser, id]);
    }

    function setBrowser(browser) {
      if (activeBrowser === browser) return;
      const switched = Boolean(activeBrowser);
      activeBrowser = browser;
      if (!playlistActions.has(controlKey)) return;
      const previous = currentLibrary().browser;
      if (switched || (previous && browser !== previous)) {
        clearTimeout(playlistTimeout);
        $('playlistRefresh').disabled = false;
        loadedLibrary = undefined;
        $('playlistStatus').textContent = '';
      }
      render();
    }

    function render() {
      if (!playlistActions.has(controlKey)) return;
      showPlaylistMode();
      showMembership();
      const saved = editor.settings.playlistDestination;
      const select = $('playlistDestination');
      const dial = controlKey === 'playlistdial';
      const { browser: playlistBrowser, options: playlistChoices } = currentLibrary();
      const browser = activeBrowser || playlistBrowser;
      const changedBrowser = saved?.id && browser && saved.browser !== browser;
      select.disabled = Boolean(dial && changedBrowser);
      $('playlistBrowserHint').textContent = changedBrowser ?
        t(!dial && playlistChoices.length ? 'playlistReselect' : 'playlistReload') : '';
      // Compute repeated titles once even for large libraries.
      const names = new Set();
      const duplicates = new Set();
      for (const row of playlistChoices) {
        if (!row) continue;
        if (names.has(row.name)) duplicates.add(row.name);
        names.add(row.name);
      }
      const rows = dial && playlistChoices.length ? playlistChoices : [null, ...playlistChoices];
      const options = rows.map(row => {
        const option = document.createElement('option');
        option.value = row ? optionValue(playlistBrowser, row.id) : '';
        const repeated = row && duplicates.has(row.name);
        option.textContent = row ? row.name + (repeated ? ' · ' + row.id.slice(-6) : '') :
          t(controlKey === 'playlist' ? 'playlistChoose' : 'playlistSelect');
        return option;
      });
      const value = saved?.id ? optionValue(saved.browser, saved.id) : '';
      // A saved preset outside the loaded library is a display value only.
      if (value) {
        let selected = options.find(option => option.value === value);
        if (!selected) {
          selected = document.createElement('option');
          selected.hidden = selected.disabled = true;
          selected.value = value;
          selected.textContent = saved.name;
          options.unshift(selected);
        }
        if (changedBrowser) selected.textContent = (browsers.get(saved.browser) || saved.browser) + ' · ' + selected.textContent;
      }
      select.replaceChildren(...options);
      select.value = value;
    }

    async function saveDialLibrary(browser, options) {
      const saved = editor.settings.playlistDestination;
      const start = options.find(row => row.id === saved?.id) || options[0];
      const settings = {
        playlistLibrary: { browser, options },
        playlistDestination: start ? { ...start, browser } : null,
      };
      await sdpi.streamDeckClient.setSettings({ ...editor.settings, ...settings });
      editor.receive(settings);
    }

    async function receiveOptions(payload) {
      if (!playlistActions.has(controlKey)) return;
      if (activeBrowser && payload.browser && payload.browser !== activeBrowser) return;
      clearTimeout(playlistTimeout);
      const { browser } = payload;
      const received = payload.ok && Array.isArray(payload.options);
      const valid = received ? payload.options.filter(row =>
        typeof row?.name === 'string' && /^PL[\w-]{1,178}$/.test(row.id)) : [];
      const options = Array.from(new Map(valid.map(row => [row.id, row])).values());
      const partial = payload.truncated || valid.length < payload.options?.length;
      let message = !payload.ok ? t('playlistFailed') : partial ?
        t('playlistPartial') : options.length ? '' : t('playlistEmpty');
      if (controlKey !== 'playlistdial') {
        loadedLibrary = { browser, options };
      } else if (received && partial && currentLibrary().options.length) {
        message = t('playlistKept');
      } else if (received) {
        try { await saveDialLibrary(browser, options); }
        catch { message = t('playlistFailed'); }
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
      const select = $('playlistDestination');
      const value = select.value;
      const { browser, options } = currentLibrary();
      const row = options.find(item => optionValue(browser, item.id) === value);
      if (select.disabled || select.selectedIndex === -1 || (value && !row)) return render();
      const playlistDestination = row ? { id: row.id, name: row.name, browser } : null;
      try {
        if (controlKey === 'playlistdial') await sdpi.streamDeckClient.setSettings({ ...editor.settings, playlistDestination });
        else await saveDestination(playlistDestination);
        editor.receive({ playlistDestination });
        render();
      } catch {
        render();
        $('playlistStatus').textContent = t('playlistFailed');
      }
    });

    return { localize, mount, render, setBrowser, receiveOptions, receiveMembership };
  }
  root.MusicDeckPlaylistEditor = Object.freeze({ create });
})(globalThis);
