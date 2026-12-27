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
document.documentElement.lang = t('uiLanguageCode') || 'en';
document.title = t('extensionName');
for (const id of ['heading', 'companionHint', 'guide', 'connect', 'refresh', 'forget',
  'portLabel', 'savePort', 'portHint', 'nowPlayingLabel', 'settingsSummary', 'connectionStatusLabel',
  'likeLabel', 'dislikeLabel', 'openPlayer', 'copyDiagnostics']) {
  $(id).textContent = t(id);
}

let closed = false;
let playback = describePlayer(null);
let openingPlayer = false;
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
  const enabled = controlsAvailable && currentPlayer && !connection.busy;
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
  const label = $('nowPlayingLabel');
  label.textContent = saved ? t('lastTrackLabel') : t('nowPlayingLabel');
  label.hidden = !saved;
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
  if (bridgeStatus?.ok) connection.showConnectedStatus(bridgeStatus);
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
function display(id, message, ok = false) {
  if ($(id).textContent !== message) $(id).textContent = message;
  $(id).style.color = ok === null ? '#bac0ce' : ok ? '#8ceba2' : '#fbabb6';
}
// Connection reads and player reads have separate queues. A new selection
// invalidates both, but a settings write only supersedes bridge reads.
const connection = MusicDeckPopupConnection.create({
  runtime: extensionApi.runtime, element: $, translate: t, display,
  selection: () => ({ revision: selectionRevision, local: localStatus, closed }),
  onActivity(starting) {
    if (starting) latestControl++;
    updateControls();
  },
  onStatus({ result, revision, unpaired }) {
    bridgeStatus = result;
    if (revision !== undefined) bridgeRevision = revision;
    if (unpaired && localStatus?.savedPlayer) localStatus = { ...localStatus, savedPlayer: null };
    applyPlayback();
  },
});
let updates;
function watchPlayer() {
  if (updates || closed || document.hidden || !extensionApi.runtime.connect) return;
  try {
    const port = extensionApi.runtime.connect({ name: 'player-updates' });
    port.onDisconnect.addListener(() => {
      if (updates === port) updates = null;
    });
    port.onMessage.addListener(tabId => {
      const player = playback.player;
      if (updates === port && !closed && !document.hidden && !pendingControls.size &&
          player?.mode === 'bridge' && player.id === String(tabId)) connection.refreshLatest();
    });
    updates = port;
  } catch { /* The regular status timer also retries after a worker restart. */ }
}
function refreshPlayers() {
  watchPlayer();
  void connection.refresh();
  void refreshLocalPlayer();
}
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
      if (result?.reason === 'bridge-access-unconfirmed') connection.setBridgeStatus(result);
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
    if (!closed) { connection.refreshLatest(); void refreshLocalPlayer(); }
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
    if (!closed) { updateControls(); refreshPlayers(); }
  }
});
clearArtwork();
showPlayer(null);
watchPlayer();
$('refresh').click();
void refreshLocalPlayer();
const statusTimer = setInterval(refreshPlayers, 1000);
// A browser may keep the toolbar document alive while it is hidden.
// Drop the displayed target until a fresh read establishes the selection.
document.addEventListener?.('visibilitychange', () => {
  if (closed) return;
  if (document.hidden) {
    selectionRevision++;
    bridgeStatus = localStatus = null;
    applyPlayback();
  } else {
    refreshPlayers();
  }
});
window.addEventListener('pagehide', () => {
  closed = true;
  updates?.disconnect();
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
