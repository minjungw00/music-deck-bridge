'use strict';
(function (root) {
  const browserNames = new Map([['chrome', 'Chrome'], ['edge', 'Edge'], ['brave', 'Brave'],
    ['vivaldi', 'Vivaldi'], ['opera', 'Opera'], ['firefox', 'Firefox']]);
  function detectBrowser() {
    if (globalThis.location?.protocol === 'moz-extension:') return 'firefox';
    const nav = globalThis.navigator;
    const brands = nav?.userAgentData?.brands?.map(item => item.brand) || [];
    const agent = nav?.userAgent || '';
    if (brands.includes('Microsoft Edge') || agent.includes('Edg/')) return 'edge';
    if (brands.includes('Opera') || agent.includes('OPR/')) return 'opera';
    if (brands.includes('Vivaldi') || agent.includes('Vivaldi/')) return 'vivaldi';
    if (brands.includes('Brave') || nav?.brave) return 'brave';
    return 'chrome';
  }

  function create({ element: $, translate: t, display, runtime, selection, onStatus, onActivity }) {
    const coverMessages = new Map([
      ['missing', 'coverMissing'], ['blocked', 'coverBlocked'], ['ready', 'coverReady'],
      ['downloading', 'coverDownloading'], ['waiting', 'coverWaiting'], ['failed', 'coverFailed'],
    ].map(([code, key]) => [code, t(key)]));
    $('installPluginLabel').textContent = t('installPlugin');
    $('openStreamDeckLabel').textContent = t('openStreamDeck');
    $('pinLabel').textContent = t('pin');

    let latestRequest = 0;
    let portRevision = 0;
    let pendingActions = 0;
    let statusRequests = 0;
    let refreshPending = false;
    let initialExpansionPending = true;
    let unpairPending = false;
    $('settingsSummary').addEventListener('click', () => { initialExpansionPending = false; });

    function info(message, ok = false) { display('feedback', message, ok); }
    function showPairing(paired, revoked = false) {
      for (const id of ['companionHint', 'installPlugin', 'pinLabel', 'guide', 'pin', 'connect']) $(id).hidden = paired;
      // A failed local cleanup can be retried even after revocation succeeded.
      $('forget').hidden = !paired && !revoked && !unpairPending && !selection().local?.savedPlayer;
    }
    function setBridgeStatus(result, revision) {
      if (result?.ok || typeof result?.paired === 'boolean') showPairing(result.ok || result.paired, result.revoked);
      onStatus({ result, revision });
      if (result?.ok) return;
      if (result?.reason === 'bridge-access-unconfirmed') return display('status', t('bridgeAccessCheck'));
      if (result?.paired === false) {
        const message = result.revoked ? result.error || t('notPaired') : t('notConnected');
        return display('status', $('feedback').textContent ? '' : message, result.revoked ? false : null);
      }
      display('status', result?.error || t('unknown'));
    }
    function showConnectedStatus(r) {
      const browser = browserNames.get(r.browser);
      const prefix = browser ? browser + ' · ' : '';
      const localStatus = selection().local;
      if (r.justPaired || r.siteAccessRequired || localStatus?.reason === 'site-access-required' || (!r.active && localStatus?.active)) {
        return display('status', prefix + t('player'), true);
      }
      if (!r.active) return display('status', prefix + t('paired'), true);
      const cover = coverMessages.get(r.coverStatus) || coverMessages.get('waiting');
      const data = `${prefix}${t('player')} · ${r.standalone ? t('app') : t('tab')}` +
        (r.coverStatus === 'ready' ? '' : `\n${t('artwork')}: ${cover}`) +
        (r.popupControls === true || localStatus?.active ? '' : `\n${t('controlUpdate')}`);
      const idle = r.playerIdle ?? r.playerStale;
      display('status', idle ? `${data}\n${t('stale')}` : data, !idle);
    }

    function actionFailure(result) {
      if (result?.reason !== 'bridge-access-unconfirmed') return info(result?.error || t('fail'));
      // Keep the warning in live status so the next check can clear it.
      info('');
      setBridgeStatus(result);
    }
    function onSettingsAction(id, handler) {
      $(id).addEventListener('click', async () => {
        const request = ++latestRequest;
        pendingActions++;
        onActivity(true);
        async function send(message, onSuccess) {
          const result = await runtime.sendMessage(message);
          if (request !== latestRequest) return;
          // A rejected pairing can still report a protocol mismatch.
          if (message.type === 'pair') showVersions(result?.compatibility);
          if (!result?.ok) return actionFailure(result);
          onSuccess(result);
        }
        try { await handler(send); }
        catch (error) { if (request === latestRequest) info(error.message); }
        finally { pendingActions--; onActivity(false); }
      });
    }
    function showVersions(value) {
      const versions = value ? `${t('pluginLabel')} ${value.pluginVersion || '—'} · ${t('extensionLabel')} ${value.extensionVersion || '—'}` : '';
      const protocol = value?.legacy || value?.compatible === false ?
        `\n${t('protocolLabel')}: ${value.negotiatedProtocolVersion || '—'}${value.legacy ? ` (${t('legacyProtocol')})` : ''}` : '';
      $('versions').textContent = versions + protocol;
    }

    onSettingsAction('connect', send => {
      const pin = $('pin').value.trim();
      if (!/^\d{6}$/.test(pin)) return info(t('invalid'));
      info(t('checking'));
      return send({ type: 'pair', pin, browser: detectBrowser(), autoBrowser: true }, () => {
        $('pin').value = '';
        unpairPending = false;
        info('');
        $('connectionSettings').open = false;
        initialExpansionPending = false;
        setBridgeStatus({ ok: true, justPaired: true });
      });
    });

    function refreshLatest() {
      if (statusRequests) refreshPending = true;
      else void refresh();
    }
    async function refresh(automatic = true) {
      const { closed, revision } = selection();
      if (closed || (automatic && (pendingActions || statusRequests || document.hidden))) return;
      refreshPending = false;
      // Background reads cannot supersede a user action, including a pending write.
      const request = automatic ? latestRequest : ++latestRequest;
      if (!automatic) info('');
      function current() {
        const latest = selection();
        return !latest.closed && request === latestRequest && revision === latest.revision;
      }
      statusRequests++;
      try {
        const r = await runtime.sendMessage({ type: 'check' });
        if (!current()) return;
        showVersions(r?.compatibility);
        setBridgeStatus(r, revision);
        if (initialExpansionPending) {
          $('connectionSettings').open = !r?.ok && !selection().local?.active;
          initialExpansionPending = false;
        }
      } catch (e) {
        if (current()) {
          onStatus({ result: null });
          display('status', e.message);
        }
      } finally {
        statusRequests--;
        if (!statusRequests && (refreshPending || (request === latestRequest && revision !== selection().revision))) void refresh();
      }
    }
    $('refresh').addEventListener('click', () => refresh(false));
    onSettingsAction('forget', send => {
      unpairPending = true;
      return send({ type: 'unpair' }, () => {
        unpairPending = false;
        showVersions(null);
        onStatus({ result: null, unpaired: true });
        showPairing(false);
        display('status', '');
        info(t('removed'), true);
      });
    });
    $('port').addEventListener('input', () => { portRevision++; });
    onSettingsAction('savePort', send => {
      const revision = ++portRevision;
      const port = Number($('port').value);
      if (!Number.isInteger(port) || port < 1024 || port > 65535) return info(t('portInvalid'));
      return send({ type: 'set-port', port }, result => {
        if (revision === portRevision) $('port').value = String(result.port);
        info(result.localOnly ? t('portLocal') : `${t('portSaved')} ${result.port}`, !result.localOnly);
      });
    });
    (async () => {
      const revision = portRevision;
      try {
        const saved = await runtime.sendMessage({ type: 'get-port' });
        if (saved?.ok && revision === portRevision) $('port').value = String(saved.port);
      } catch {}
    })();

    return { refresh, refreshLatest, setBridgeStatus, showConnectedStatus, get busy() { return pendingActions > 0; } };
  }
  root.MusicDeckPopupConnection = Object.freeze({ create, detectBrowser });
})(globalThis);
