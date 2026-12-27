'use strict';
const extensionApi = globalThis.browser ?? globalThis.chrome;
const { selectStatus, describePlayer, commandPlayer, buttonState, issueKey } = MusicDeckPopupPlayer;
const $ = id => document.getElementById(id);
const asset = path => extensionApi.runtime.getURL?.(path) || path;
const messages = new Map();
function t(key) {
  if (!key) return '';
  if (!messages.has(key)) messages.set(key, extensionApi.i18n.getMessage(key));
  return messages.get(key);
}
const coverMessages = new Map([
  ['missing', 'coverMissing'], ['blocked', 'coverBlocked'], ['ready', 'coverReady'],
  ['downloading', 'coverDownloading'], ['waiting', 'coverWaiting'], ['failed', 'coverFailed'],
].map(([code, key]) => [code, t(key)]));
document.documentElement.lang = t('uiLanguageCode') || 'en';
document.title = t('extensionName');
for (const id of ['heading', 'subtitle', 'companionHint', 'guide', 'connect', 'refresh', 'forget',
  'portLabel', 'savePort', 'portHint', 'nowPlayingLabel', 'settingsSummary', 'connectionStatusLabel',
  'likeLabel', 'dislikeLabel', 'openPlayer', 'copyDiagnostics']) {
  $(id).textContent = t(id);
}
$('installPluginLabel').textContent = t('installPlugin');
$('openStreamDeckLabel').textContent = t('openStreamDeck');
$('pinLabel').textContent = t('pin');

let latestRequest = 0;
let portRevision = 0;
let pendingActions = 0;
let statusRequests = 0;
let closed = false;
let playback = describePlayer(null);
let openingPlayer = false;
let settingsInitialized = false;
let settingsTouched = false;
let unpairPending = false;
let artworkKey = '';
let artworkRevision = 0;
let latestControl = 0;
let localStatus = null;
let bridgeStatus = null;
let localRequests = 0;
// A read started before a track change can finish after the command. Keep
// polling single-flight and replace such a read as soon as it finishes.
let selectionRevision = 0;
// A local response must not unlock ratings on an older bridge snapshot
// (or vice versa). Keep transport available during the refresh.
let bridgeRevision = 0, localRevision = 0;
const pendingControls = new Map();
const controlButtons = { previous: 'prev', playPause: 'toggle', next: 'next', like: 'like', dislike: 'dislike',
  repeat: 'repeat', shuffle: 'shuffle', mute: 'mute' };
function playerFor(command) {
  return commandPlayer(command, playback, localStatus?.player);
}
const volume = MusicDeckPopupVolume.create({ slider: $('volumeSlider'), label: $('volumeValue'),
  execute: executeControl, onChange: updateControls });
function updateIcon(id, path) {
  const source = asset(path);
  if ($(id).getAttribute('src') !== source) $(id).src = source;
}
function updateControls() {
  const { player: currentPlayer, controlsAvailable, volumeSupported } = playback;
  $('openPlayer').disabled = openingPlayer || closed || localStatus?.reason === 'site-access-required';
  $('openPlayer').setAttribute('aria-busy', String(openingPlayer));
  const enabled = controlsAvailable && currentPlayer && !pendingActions;
  const pending = new Set(pendingControls.values());
  const displayedRevision = currentPlayer?.mode === 'bridge' ? bridgeRevision : localRevision;
  for (const [id, command] of Object.entries(controlButtons)) {
    const state = buttonState(command, enabled && playerFor(command), pending, displayedRevision !== selectionRevision);
    const button = $(id);
    button.disabled = state.disabled;
    button.setAttribute('data-unavailable', String(state.unavailable));
    button.setAttribute('aria-busy', String(state.busy));
  }
  const hint = t(issueKey('volume', currentPlayer));
  $('volumeSlider').setAttribute('title', hint || t('volumeLabel'));
  volume.render(!enabled || !volumeSupported || Boolean(hint) || !Number.isFinite(currentPlayer?.volume));
  $('volumeLabel').textContent = hint ? t('volumeLabel') + ' · ' + hint : t('volumeLabel');
  renderButtonLabelsAndIcons(currentPlayer);
}
function renderButtonLabelsAndIcons(currentPlayer) {
  const playing = currentPlayer?.playing === true;
  const repeat = playerFor('repeat')?.repeatMode;
  const shuffle = playerFor('shuffle')?.shuffleEnabled;
  const repeatLabel = ({ NONE: t('repeatOff'), ALL: t('repeatAll'), ONE: t('repeatOne') })[repeat] || t('repeatLabel');
  const shuffleLabel = shuffle == null ? t('shuffleLabel') : shuffle ? t('shuffleOn') : t('shuffleOff');
  const hiddenControls = [];
  for (const [id, label] of [['previous', t('previous')], ['next', t('next')], ['playPause', playing ? t('pause') : t('play')],
    ['mute', currentPlayer?.muted ? t('unmute') : t('mute')], ['like', t('likeLabel')], ['dislike', t('dislikeLabel')],
    ['repeat', repeatLabel], ['shuffle', shuffleLabel]]) {
    const command = controlButtons[id];
    const issue = issueKey(command, playerFor(command));
    if (issue === 'controlHidden') hiddenControls.push(label);
    const hint = t(issue);
    const description = hint ? label + ' · ' + hint : label;
    $(id).setAttribute('aria-label', description);
    $(id).setAttribute('title', description);
  }
  const notice = $('layoutNotice');
  const message = hiddenControls.length ? hiddenControls.join(', ') + ' · ' + t('controlHidden') : '';
  if (notice.textContent !== message) notice.textContent = message;
  notice.hidden = !message;
  $('playIcon').hidden = playing;
  $('pauseIcon').hidden = !playing;
  for (const id of ['like', 'dislike']) {
    const selected = currentPlayer?.rating === id.toUpperCase();
    $(id).setAttribute('aria-pressed', String(selected));
    updateIcon(id + 'Icon', `icons/controls/${id}${selected ? '-selected' : ''}.png`);
  }
  $('mute').setAttribute('aria-pressed', String(currentPlayer?.muted === true));
  $('repeat').setAttribute('aria-pressed', String(repeat === 'ALL' || repeat === 'ONE'));
  $('shuffle').setAttribute('aria-pressed', String(shuffle === true));
  updateIcon('repeatIcon', `icons/controls/repeat-${repeat?.toLowerCase() || 'unavailable'}.png`);
  updateIcon('shuffleIcon', `icons/controls/shuffle-${shuffle == null ? 'unavailable' : shuffle ? 'on' : 'off'}.png`);
  updateIcon('muteIcon', `icons/controls/${currentPlayer?.muted ? 'mute' : 'volume'}.png`);
}

function clearArtwork() {
  $('artwork').hidden = true;
  $('artwork').removeAttribute('src');
  $('coverFallback').hidden = false;
}
async function loadArtwork(player, key, revision) {
  try {
    if (player.mode !== 'bridge') {
      const url = MusicDeckArtworkPolicy.parse(player.coverKey);
      if (!url) return;
      $('artwork').src = url.href;
      $('artwork').hidden = false;
      $('coverFallback').hidden = true;
      return;
    }
    const result = await extensionApi.runtime.sendMessage({ type: 'artwork', playerId: player.id,
      trackKey: player.key, coverKey: player.coverKey });
    if (closed || key !== artworkKey || revision !== artworkRevision) return;
    const image = result?.image;
    // Only the plugin's bounded raster cache is accepted; never load arbitrary
    // page URLs or SVG into the popup, or grant extra CDN host permissions.
    if (result.ok && typeof image === 'string' && image.length <= 2800000 &&
        /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) {
      $('artwork').src = image;
      $('artwork').hidden = false;
      $('coverFallback').hidden = true;
    }
  } catch { /* Keep the placeholder; playback does not depend on artwork. */ }
}
function showPlayer(result) {
  playback = describePlayer(result);
  const { player, saved, artworkKey: key } = playback;
  $('nowPlayingLabel').textContent = saved ? t('lastTrackLabel') : t('nowPlayingLabel');
  volume.observe(player);
  const denied = result?.reason === 'site-access-required';
  const title = playback.title || t('playerWaiting');
  display('accessNotice', denied ? t('siteAccessRequired') : '');
  if ($('trackTitle').textContent !== title) $('trackTitle').textContent = title;
  $('trackArtist').textContent = player?.artist || '';
  if (key !== artworkKey) {
    artworkKey = key;
    const revision = ++artworkRevision;
    clearArtwork();
    if (key) void loadArtwork(player, key, revision);
  }
  updateControls();
}
function applyPlayback() {
  showPlayer(selectStatus(bridgeStatus, localStatus));
  if (bridgeStatus?.ok) showConnectedStatus(bridgeStatus);
}
async function refreshLocalPlayer() {
  if (closed || localRequests || document.hidden) return;
  const revision = selectionRevision;
  localRequests++;
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'player-status' });
    if (!closed && revision === selectionRevision) {
      localRevision = revision;
      localStatus = result;
      applyPlayback();
    }
  } catch {
    if (!closed && revision === selectionRevision) { localStatus = null; applyPlayback(); }
  } finally {
    localRequests--;
    if (revision !== selectionRevision) void refreshLocalPlayer();
  }
}
$('artwork').addEventListener('error', clearArtwork);
$('settingsSummary').addEventListener('click', () => { settingsTouched = true; });
function display(id, message, ok = false) {
  if ($(id).textContent !== message) $(id).textContent = message;
  $(id).style.color = ok === null ? '#bac0ce' : ok ? '#8ceba2' : '#fbabb6';
}
function info(message, ok = false) { display('feedback', message, ok); }
function showPairing(paired, revoked = false) {
  for (const id of ['companionHint', 'installPlugin', 'pinLabel', 'guide', 'pin', 'connect']) $(id).hidden = paired;
  // A failed local cleanup can be retried even after revocation succeeded.
  $('forget').hidden = !paired && !revoked && !unpairPending && !localStatus?.savedPlayer;
}
function setBridgeStatus(result) {
  if (result?.ok || typeof result?.paired === 'boolean') showPairing(result.ok || result.paired, result.revoked);
  bridgeStatus = result;
  applyPlayback();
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
    latestControl++;
    pendingActions++;
    updateControls();
    async function send(message, onSuccess) {
      const result = await extensionApi.runtime.sendMessage(message);
      if (request !== latestRequest) return;
      // A rejected pairing can still report a protocol mismatch.
      if (message.type === 'pair') showVersions(result?.compatibility);
      if (!result?.ok) return actionFailure(result);
      onSuccess(result);
    }
    try { await handler(send); }
    catch (error) { if (request === latestRequest) info(error.message); }
    finally { pendingActions--; updateControls(); }
  });
}
function showVersions(value) {
  const versions = value ? `${t('pluginLabel')} ${value.pluginVersion || '—'} · ${t('extensionLabel')} ${value.extensionVersion || '—'}` : '';
  const protocol = value?.legacy || value?.compatible === false ?
    `\n${t('protocolLabel')}: ${value.negotiatedProtocolVersion || '—'}${value.legacy ? ` (${t('legacyProtocol')})` : ''}` : '';
  $('versions').textContent = versions + protocol;
}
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
onSettingsAction('connect', send => {
  const pin = $('pin').value.trim();
  if (!/^\d{6}$/.test(pin)) return info(t('invalid'));
  info(t('checking'));
  return send({ type: 'pair', pin, browser: detectBrowser(), autoBrowser: true }, () => {
    $('pin').value = '';
    unpairPending = false;
    info('');
    $('connectionSettings').open = false;
    settingsInitialized = true;
    setBridgeStatus({ ok: true, justPaired: true });
  });
});
async function refreshStatus(automatic = false) {
  if (closed || (automatic && (pendingActions || statusRequests || document.hidden))) return;
  // Background reads cannot supersede a user action, including a pending write.
  const request = automatic ? latestRequest : ++latestRequest;
  if (!automatic) info('');
  const revision = selectionRevision;
  statusRequests++;
  try {
    const r = await extensionApi.runtime.sendMessage({ type:'check' });
    if (closed || request !== latestRequest || revision !== selectionRevision) return;
    showVersions(r?.compatibility);
    bridgeRevision = revision;
    setBridgeStatus(r);
    if (!settingsInitialized) {
      if (!settingsTouched) $('connectionSettings').open = !r?.ok && !localStatus?.active;
      settingsInitialized = true;
    }
  } catch (e) {
    if (!closed && request === latestRequest && revision === selectionRevision) { bridgeStatus = null; applyPlayback(); display('status', e.message); }
  }
  finally {
    statusRequests--;
    if (request === latestRequest && revision !== selectionRevision) void refreshStatus(true);
  }
}
$('refresh').addEventListener('click', () => refreshStatus());
onSettingsAction('forget', send => {
  unpairPending = true;
  return send({ type: 'unpair' }, () => {
    unpairPending = false;
    showVersions(null);
    bridgeStatus = null;
    if (localStatus?.savedPlayer) localStatus = { ...localStatus, savedPlayer: null };
    applyPlayback();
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
    const saved = await extensionApi.runtime.sendMessage({ type: 'get-port' });
    if (saved?.ok && revision === portRevision) $('port').value = String(saved.port);
  } catch {}
})();
async function executeControl(command, player, extra = {}) {
  const request = ++latestControl;
  pendingControls.set(request, command);
  display('controlFeedback', '');
  updateControls();
  try {
    const type = { local: 'local-control', saved: 'saved-control', bridge: 'control' }[player.mode];
    const fields = player.mode === 'saved' ? MusicDeckCommandPolicy.savedTargetFields : MusicDeckCommandPolicy.targetFields;
    const result = await extensionApi.runtime.sendMessage({ type, command,
      playerId: player.id, trackKey: player.key, ...fields(command, player), ...extra });
    if (closed || request !== latestControl) return result;
    if (!result?.ok) {
      if (result?.reason === 'bridge-access-unconfirmed') setBridgeStatus(result);
      if (result?.reason === 'site-access-required') {
        display('accessNotice', t('siteAccessRequired'));
        return result;
      }
      const message = result?.reason === 'autoplay-blocked' ? t('controlAutoplay') :
        result?.reason === 'player-changed' ? t('controlChanged') : t('controlFailed');
      display('controlFeedback', message);
    } else if (command === 'shuffle' && result.queueReordered) {
      display('controlFeedback', t('queueReordered'), true);
    }
    return result;
  } catch {
    if (!closed && request === latestControl) display('controlFeedback', t('controlFailed'));
  } finally {
    if (['prev', 'next', 'dislike'].includes(command)) selectionRevision++;
    pendingControls.delete(request);
    updateControls();
    if (!closed) { void refreshStatus(true); void refreshLocalPlayer(); }
  }
}
for (const [id, command] of Object.entries(controlButtons)) {
  $(id).addEventListener('click', async () => {
    const player = playerFor(command);
    if ($(id).disabled || !player || closed || document.hidden) return;
    await executeControl(command, player);
  });
}
$('openPlayer').addEventListener('click', async () => {
  if ($('openPlayer').disabled || closed) return;
  openingPlayer = true;
  const request = ++latestControl;
  display('controlFeedback', '');
  updateControls();
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'open-player' });
    if (!closed && request === latestControl && !result?.ok) {
      if (result?.reason === 'site-access-required') display('accessNotice', t('siteAccessRequired'));
      else display('controlFeedback', t('openPlayerFailed'));
    }
  } catch {
    if (!closed && request === latestControl) display('controlFeedback', t('openPlayerFailed'));
  } finally {
    openingPlayer = false;
    if (!closed) { updateControls(); void refreshStatus(true); void refreshLocalPlayer(); }
  }
});
clearArtwork();
showPlayer(null);
$('refresh').click();
void refreshLocalPlayer();
const statusTimer = setInterval(() => { void refreshStatus(true); void refreshLocalPlayer(); }, 1000);
// A browser may keep the toolbar document alive while it is hidden.
// Drop the displayed target until a fresh read establishes the selection.
document.addEventListener?.('visibilitychange', () => {
  if (closed) return;
  if (document.hidden) {
    selectionRevision++;
    bridgeStatus = localStatus = null;
    applyPlayback();
  } else {
    void refreshStatus(true);
    void refreshLocalPlayer();
  }
});
window.addEventListener('pagehide', () => {
  closed = true;
  volume.close();
  clearInterval(statusTimer);
}, { once: true });

$('copyDiagnostics').addEventListener('click', async () => {
  const status = $('copyStatus'), fallback = $('diagnosticText');
  fallback.hidden = true;
  status.textContent = '';
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'diagnostics', playerId: playback.player?.id });
    if (!result?.ok || !result.report) throw Error();
    const report = JSON.stringify(result.report, null, 2);
    try {
      await navigator.clipboard.writeText(report);
      status.textContent = t('diagnosticsCopied');
    } catch {
      fallback.value = report;
      fallback.hidden = false;
      fallback.select();
      status.textContent = t('copyManually');
    }
  } catch { status.textContent = t('fail'); }
});
