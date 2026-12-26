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
$('launchLabel').textContent = t('launchBrowser');

let latestRequest = 0;
let portRevision = 0;
let pendingActions = 0;
let statusRequests = 0;
let closed = false;
let playback = describePlayer(null);
let openingPlayer = false;
let settingsInitialized = false;
let settingsTouched = false;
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
  $(id).style.color = ok ? '#8ceba2' : '#fbabb6';
}
function info(message, ok = false) { display('feedback', message, ok); }
function setBridgeStatus(result) {
  bridgeStatus = result;
  applyPlayback();
  if (!result?.ok) display('status', result?.reason === 'bridge-access-unconfirmed' ?
    t('bridgeAccessCheck') : result?.error || t('unknown'));
}
function showConnectedStatus(r) {
  if (r.siteAccessRequired || localStatus?.reason === 'site-access-required') return display('status', t('player'), true);
  if (!r.active) return display('status', t('paired'), true);
  const cover = coverMessages.get(r.coverStatus) || coverMessages.get('waiting');
  const data = `${t('player')} · ${r.standalone ? t('app') : t('tab')}` +
    (r.coverStatus === 'ready' ? '' : `\n${t('artwork')}: ${cover}`) +
    (r.popupControls === true || localStatus?.active ? '' : `\n${t('controlUpdate')}`);
  display('status', r.playerStale ? `${data}\n${t('stale')}` : data, !r.playerStale);
}
function actionFailure(result) {
  if (result?.reason !== 'bridge-access-unconfirmed') return info(result?.error || t('fail'));
  // Keep the warning in live status so the next check can clear it.
  info('');
  setBridgeStatus(result);
}
function onAction(id, handler) {
  $(id).addEventListener('click', async () => {
    const request = ++latestRequest;
    latestControl++;
    pendingActions++;
    updateControls();
    try { await handler(request); }
    finally { pendingActions--; updateControls(); }
  });
}
function showVersions(value) {
  $('versions').textContent = value ? `${t('pluginLabel')} ${value.pluginVersion || '—'} · ${t('extensionLabel')} ${value.extensionVersion || '—'}\n${t('protocolLabel')}: ${value.negotiatedProtocolVersion || '—'}${value.legacy ? ` (${t('legacyProtocol')})` : ''}` : '';
}
const launcher = $('launchBrowser');
const agent = globalThis.navigator?.userAgent || '';
const firefox = globalThis.location?.protocol === 'moz-extension:';
launcher.value = firefox ? 'firefox' : agent.includes('Edg/') ? 'edge' : agent.includes('OPR/') ? 'opera' :
  agent.includes('Vivaldi/') ? 'vivaldi' : globalThis.navigator?.brave ? 'brave' : 'chrome';
launcher.disabled = firefox;
if (firefox) launcher.selectedOptions[0].hidden = false;
let launcherTouched = false;
launcher.addEventListener('change', () => { launcherTouched = true; });
onAction('connect', async request => {
  const pin = $('pin').value.trim();
  if (!/^\d{6}$/.test(pin)) return info(t('invalid'));
  info(t('checking'));
  try {
    const response = await extensionApi.runtime.sendMessage({ type:'pair', pin, browser: launcher.value });
    if (request !== latestRequest) return;
    showVersions(response?.compatibility);
    if (!response?.ok) return actionFailure(response);
    $('pin').value = '';
    info(t(localStatus?.reason === 'site-access-required' ? 'player' : 'connected'), true);
  } catch (e) { if (request === latestRequest) info(e.message); }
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
    if (!launcherTouched && r?.browser && !firefox) launcher.value = r.browser;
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
onAction('forget', async request => {
  try {
    const result = await extensionApi.runtime.sendMessage({ type:'unpair' });
    if (request !== latestRequest) return;
    if (!result?.ok) return actionFailure(result);
    showVersions(null);
    bridgeStatus = null;
    if (localStatus?.savedPlayer) localStatus = { ...localStatus, savedPlayer: null };
    applyPlayback();
    display('status', '');
    info(t('removed'), true);
  } catch (error) { if (request === latestRequest) info(error.message); }
});
$('port').addEventListener('input', () => { portRevision++; });
onAction('savePort', async request => {
  const revision = ++portRevision;
  const port = Number($('port').value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return info(t('portInvalid'));
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'set-port', port });
    if (request !== latestRequest) return;
    if (!result?.ok) return actionFailure(result);
    if (revision === portRevision) $('port').value = String(result.port);
    info(result.localOnly ? t('portLocal') : `${t('portSaved')} ${result.port}`, !result.localOnly);
  } catch (error) { if (request === latestRequest) info(error.message); }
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
