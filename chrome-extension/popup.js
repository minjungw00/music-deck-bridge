'use strict';
const extensionApi = globalThis.browser ?? globalThis.chrome;
const { selectStatus, describePlayer, commandPlayer } = MusicDeckPopupPlayer;
const $ = id => document.getElementById(id);
const asset = path => extensionApi.runtime.getURL?.(path) || path;
const language = extensionApi.i18n.getMessage('uiLanguageCode') || 'en';
const text = Object.fromEntries(
  ["heading","subtitle","companionHint","installPlugin","guide","pin","connect","refresh","forget","portLabel","savePort","portHint","portInvalid","portSaved","portLocal","invalid","checking","fail","connected","unknown","player","app","tab","current","waiting","artwork","stale","paired","removed","nowPlayingLabel","playerWaiting","settingsSummary","connectionStatusLabel","previous","next","play","pause","likeLabel","dislikeLabel","controlFailed","controlAutoplay","controlChanged","controlUpdate","volumeLabel","mute","unmute","openPlayer","openPlayerFailed",
    "repeatLabel","repeatOff","repeatAll","repeatOne","shuffleLabel","shuffleOff","shuffleOn","queueReordered","lastTrackLabel","openStreamDeck"]
    .map(key => [key, extensionApi.i18n.getMessage(key)])
);
const coverMessages = new Map([
  ['missing', 'coverMissing'], ['blocked', 'coverBlocked'], ['ready', 'coverReady'],
  ['downloading', 'coverDownloading'], ['waiting', 'coverWaiting'], ['failed', 'coverFailed'],
].map(([code, key]) => [code, extensionApi.i18n.getMessage(key)]));
document.documentElement.lang = language;
document.title = extensionApi.i18n.getMessage('extensionName');
for (const [id, key] of [['heading','heading'],['subtitle','subtitle'],['companionHint','companionHint'],['installPluginLabel','installPlugin'],['openStreamDeckLabel','openStreamDeck'],['guide','guide'],['pinLabel','pin'],['connect','connect'],['refresh','refresh'],['forget','forget'],['portLabel','portLabel'],['savePort','savePort'],['portHint','portHint'],['nowPlayingLabel','nowPlayingLabel'],['settingsSummary','settingsSummary'],['connectionStatusLabel','connectionStatusLabel'],['likeLabel','likeLabel'],['dislikeLabel','dislikeLabel'],['openPlayer','openPlayer']]) {
  $(id).textContent = text[key];
}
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
  $('openPlayer').disabled = openingPlayer || closed;
  $('openPlayer').setAttribute('aria-busy', String(openingPlayer));
  const enabled = controlsAvailable && currentPlayer && !pendingActions;
  const busy = [...pendingControls.values()];
  for (const [id, command] of Object.entries(controlButtons)) {
    const player = playerFor(command);
    const unavailable = !enabled || !player || (['like', 'dislike'].includes(command) && player.rating == null) ||
      (command === 'repeat' && player.repeatMode == null) || (command === 'shuffle' && player.shuffleEnabled == null);
    // Keep navigation available during a slow rating or queue change.
    // Avoid changing the target track underneath a pending playback input.
    const navigating = busy.includes('next') || busy.includes('prev');
    const moving = command === 'next' || command === 'prev';
    const rating = command === 'like' || command === 'dislike';
    $(id).disabled = unavailable || busy.includes(command) ||
      (moving && (navigating || busy.includes('toggle'))) ||
      (rating && (navigating || busy.includes('like') || busy.includes('dislike')));
    $(id).setAttribute('data-unavailable', String(Boolean(unavailable)));
    $(id).setAttribute('aria-busy', String(busy.includes(command)));
  }
  volume.render(!enabled || !volumeSupported || !Number.isFinite(currentPlayer?.volume));
  const playing = currentPlayer?.playing === true;
  const repeat = playerFor('repeat')?.repeatMode;
  const shuffle = playerFor('shuffle')?.shuffleEnabled;
  const repeatLabel = ({ NONE: text.repeatOff, ALL: text.repeatAll, ONE: text.repeatOne })[repeat] || text.repeatLabel;
  const shuffleLabel = shuffle == null ? text.shuffleLabel : shuffle ? text.shuffleOn : text.shuffleOff;
  for (const [id, label] of [['previous', text.previous], ['next', text.next], ['playPause', playing ? text.pause : text.play],
    ['mute', currentPlayer?.muted ? text.unmute : text.mute], ['like', text.likeLabel], ['dislike', text.dislikeLabel],
    ['repeat', repeatLabel], ['shuffle', shuffleLabel]]) {
    $(id).setAttribute('aria-label', label);
    $(id).setAttribute('title', label);
  }
  $('playIcon').hidden = playing;
  $('pauseIcon').hidden = !playing;
  $('like').setAttribute('aria-pressed', String(currentPlayer?.rating === 'LIKE'));
  $('dislike').setAttribute('aria-pressed', String(currentPlayer?.rating === 'DISLIKE'));
  updateIcon('likeIcon', `icons/controls/like${currentPlayer?.rating === 'LIKE' ? '-selected' : ''}.png`);
  updateIcon('dislikeIcon', `icons/controls/dislike${currentPlayer?.rating === 'DISLIKE' ? '-selected' : ''}.png`);
  $('mute').setAttribute('aria-pressed', String(currentPlayer?.muted === true));
  $('repeat').setAttribute('aria-pressed', String(repeat === 'ALL' || repeat === 'ONE'));
  $('shuffle').setAttribute('aria-pressed', String(shuffle === true));
  updateIcon('repeatIcon', `icons/controls/repeat-${repeat?.toLowerCase() || 'unavailable'}.png`);
  updateIcon('shuffleIcon', `icons/controls/shuffle-${shuffle == null ? 'unavailable' : shuffle ? 'on' : 'off'}.png`);
  updateIcon('muteIcon', `icons/controls/${currentPlayer?.muted ? 'mute' : 'volume'}.png`);
  $('volumeLabel').textContent = text.volumeLabel;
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
  $('nowPlayingLabel').textContent = saved ? text.lastTrackLabel : text.nowPlayingLabel;
  volume.observe(player);
  const title = playback.title || text.playerWaiting;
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
}
async function refreshLocalPlayer() {
  if (closed || localRequests || document.hidden) return;
  const revision = selectionRevision;
  localRequests++;
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'player-status' });
    if (!closed && revision === selectionRevision) { localStatus = result; applyPlayback(); }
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
  $('versions').textContent = value ? `${extensionApi.i18n.getMessage('pluginLabel')} ${value.pluginVersion || '—'} · ${extensionApi.i18n.getMessage('extensionLabel')} ${value.extensionVersion || '—'}\n${extensionApi.i18n.getMessage('protocolLabel')}: ${value.negotiatedProtocolVersion || '—'}${value.legacy ? ` (${extensionApi.i18n.getMessage('legacyProtocol')})` : ''}` : '';
}
const launcher = $('launchBrowser');
$('launchLabel').textContent = extensionApi.i18n.getMessage('launchBrowser');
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
  if (!/^\d{6}$/.test(pin)) return info(text.invalid);
  info(text.checking);
  try {
    const response = await extensionApi.runtime.sendMessage({ type:'pair', pin, browser: launcher.value });
    if (request !== latestRequest) return;
    showVersions(response?.compatibility);
    if (!response?.ok) return info(response?.error || text.fail);
    $('pin').value = '';
    info(text.connected, true);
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
    bridgeStatus = r;
    applyPlayback();
    if (!settingsInitialized) {
      if (!settingsTouched) $('connectionSettings').open = !r?.ok && !localStatus?.active;
      settingsInitialized = true;
    }
    if (!r?.ok) return display('status', r?.error || text.unknown);
    if (!r.active) return display('status', text.paired, true);
    const cover = coverMessages.get(r.coverStatus) || coverMessages.get('waiting');
    const data = `${text.player} · ${r.standalone ? text.app : text.tab}` +
      (r.coverStatus === 'ready' ? '' : `\n${text.artwork}: ${cover}`) +
      (r.popupControls === true || localStatus?.active ? '' : `\n${text.controlUpdate}`);
    display('status', r.playerStale ? `${data}\n${text.stale}` : data, !r.playerStale);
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
    if (!result?.ok) return info(result?.error || text.fail);
    showVersions(null);
    bridgeStatus = null;
    if (localStatus?.savedPlayer) localStatus = { ...localStatus, savedPlayer: null };
    applyPlayback();
    display('status', '');
    info(text.removed, true);
  } catch (error) { if (request === latestRequest) info(error.message); }
});
$('port').addEventListener('input', () => { portRevision++; });
onAction('savePort', async request => {
  const revision = ++portRevision;
  const port = Number($('port').value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return info(text.portInvalid);
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'set-port', port });
    if (request !== latestRequest) return;
    if (!result?.ok) return info(result?.error || text.fail);
    if (revision === portRevision) $('port').value = String(result.port);
    info(result.localOnly ? text.portLocal : `${text.portSaved} ${result.port}`, !result.localOnly);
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
      const result = await extensionApi.runtime.sendMessage({ type, command,
        playerId: player.id, trackKey: player.key, ...extra });
      if (closed || request !== latestControl) return result;
      if (!result?.ok) {
        const message = result?.reason === 'autoplay-blocked' ? text.controlAutoplay :
          result?.reason === 'player-changed' ? text.controlChanged : text.controlFailed;
        display('controlFeedback', message);
      } else if (command === 'shuffle' && result.queueReordered) {
        display('controlFeedback', text.queueReordered, true);
      }
      return result;
    } catch {
      if (!closed && request === latestControl) display('controlFeedback', text.controlFailed);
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
  if (openingPlayer || closed) return;
  openingPlayer = true;
  const request = ++latestControl;
  display('controlFeedback', '');
  updateControls();
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'open-player' });
    if (!closed && request === latestControl && !result?.ok) display('controlFeedback', text.openPlayerFailed);
  } catch {
    if (!closed && request === latestControl) display('controlFeedback', text.openPlayerFailed);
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

$('copyDiagnostics').textContent = extensionApi.i18n.getMessage('copyDiagnostics');
$('copyDiagnostics').addEventListener('click', async () => {
  const status = $('copyStatus'), fallback = $('diagnosticText');
  fallback.hidden = true;
  status.textContent = '';
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'diagnostics' });
    if (!result?.ok || !result.report) throw Error();
    const report = JSON.stringify(result.report, null, 2);
    try {
      await navigator.clipboard.writeText(report);
      status.textContent = extensionApi.i18n.getMessage('diagnosticsCopied');
    } catch {
      fallback.value = report;
      fallback.hidden = false;
      fallback.select();
      status.textContent = extensionApi.i18n.getMessage('copyManually');
    }
  } catch { status.textContent = text.fail; }
});
