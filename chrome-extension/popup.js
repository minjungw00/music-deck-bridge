'use strict';
const extensionApi = globalThis.browser ?? globalThis.chrome;
const { selectStatus, describePlayer, commandPlayer, buttonState, issueKey } = MusicDeckPopupPlayer;
const $ = id => document.getElementById(id);
const messages = new Map();
function t(key) {
  if (!key) return '';
  if (!messages.has(key)) messages.set(key, extensionApi.i18n.getMessage(key));
  return messages.get(key);
}
document.documentElement.lang = t('uiLanguageCode') || 'en';
document.title = t('extensionName');
for (const id of ['heading', 'companionHint', 'guide', 'connect', 'refresh', 'forget',
  'portLabel', 'savePort', 'portHint', 'settingsSummary', 'connectionStatusLabel',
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
let skippedLocalReads = 0;
// A read started before a track change can finish after the command. Keep
// polling single-flight and replace such a read as soon as it finishes.
let selectionRevision = 0;
// A local response must not unlock ratings on an older bridge snapshot
// (or vice versa). Keep transport available during the refresh.
let bridgeRevision = 0, localRevision = 0;
const pendingControls = new Map();
// Rendering and dispatch share one command per button. Resolve its player
// again on click because the bridge or local route can change between paints.
const controlButtons = [
  { id: 'previous', command: 'prev', label: () => 'previous' },
  { id: 'next', command: 'next', label: () => 'next' },
  { id: 'playPause', command: 'toggle', label: player => player?.playing === true ? 'pause' : 'play' },
  { id: 'mute', command: 'mute', label: player => player?.muted ? 'unmute' : 'mute',
    pressed: player => player?.muted === true },
  { id: 'like', command: 'like', label: () => 'likeLabel', pressed: player => player?.rating === 'LIKE' },
  { id: 'dislike', command: 'dislike', label: () => 'dislikeLabel', pressed: player => player?.rating === 'DISLIKE' },
  { id: 'repeat', command: 'repeat',
    label: player => ({ NONE: 'repeatOff', ALL: 'repeatAll', ONE: 'repeatOne' })[player?.repeatMode] || 'repeatLabel',
    pressed: player => player?.repeatMode === 'ALL' || player?.repeatMode === 'ONE' },
  { id: 'shuffle', command: 'shuffle',
    label: player => player?.shuffleEnabled == null ? 'shuffleLabel' : player.shuffleEnabled ? 'shuffleOn' : 'shuffleOff',
    pressed: player => player?.shuffleEnabled === true },
];
const selectionCommands = ['prev', 'next', 'dislike'];
function playerFor(command) {
  return commandPlayer(command, playback, localStatus?.player);
}
const volume = MusicDeckPopupVolume.create({ group: $('volumeControls'), slider: $('volumeSlider'),
  label: $('volumeValue'), execute: executeControl, onChange: updateControls });

const playlists = MusicDeckPopupPlaylists.create({ runtime: extensionApi.runtime, element: $, translate: t,
  onPlay() { selectionRevision++; connection.refreshLatest(); void refreshLocalPlayer(); } });
function updateControls() {
  const { player: currentPlayer, controlsAvailable, volumeSupported } = playback;
  $('openPlayer').disabled = openingPlayer || closed || localStatus?.reason === 'site-access-required';
  $('openPlayer').setAttribute('aria-busy', String(openingPlayer));
  const enabled = controlsAvailable && currentPlayer && !connection.busy;
  const pending = new Set(pendingControls.values());
  const displayedRevision = currentPlayer?.mode === 'bridge' ? bridgeRevision : localRevision;
  const refreshing = displayedRevision !== selectionRevision;
  renderButtons(enabled, pending, refreshing);
  const hint = t(issueKey('volume', currentPlayer));
  $('volumeSlider').setAttribute('title', hint || t('volumeLabel'));
  volume.render(!enabled || !volumeSupported || Boolean(hint) || !Number.isFinite(currentPlayer?.volume));
  $('volumeLabel').textContent = hint ? t('volumeLabel') + ' · ' + hint : t('volumeLabel');
  const navigating = selectionCommands.some(command => pending.has(command));
  playlists.observe(currentPlayer, enabled && !navigating && !refreshing, connection.busy);
}

function renderButtons(enabled, pending, refreshing) {
  const hiddenControls = [];
  for (const { id, command, label, pressed } of controlButtons) {
    const player = playerFor(command);
    const state = buttonState(command, player, pending, refreshing);
    const button = $(id);
    button.disabled = !enabled || state.disabled;
    button.setAttribute('data-unavailable', String(!enabled || state.unavailable));
    button.setAttribute('aria-busy', String(state.busy));
    if (pressed) button.setAttribute('aria-pressed', String(pressed(player)));

    const name = t(label(player));
    if (state.issue === 'controlHidden') hiddenControls.push(name);
    const hint = t(state.issue);
    const description = hint ? name + ' · ' + hint : name;
    button.setAttribute('aria-label', description);
    button.setAttribute('title', description);

    if (command === 'toggle') {
      $('playIcon').hidden = player?.playing === true;
      $('pauseIcon').hidden = player?.playing !== true;
    } else if (command === 'repeat') {
      button.setAttribute('data-mode', player?.repeatMode || 'unavailable');
      button.setAttribute('data-known', String(player?.repeatMode != null));
    } else if (command === 'shuffle') {
      button.setAttribute('data-known', String(player?.shuffleEnabled != null));
    }
  }
  const notice = $('layoutNotice');
  const message = hiddenControls.length ? hiddenControls.join(', ') + ' · ' + t('controlHidden') : '';
  if (notice.textContent !== message) notice.textContent = message;
  notice.hidden = !message;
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
  $('playerSection').setAttribute('aria-label', t(saved ? 'lastTrackLabel' : 'nowPlayingLabel'));
  volume.observe(player);
  const denied = result?.reason === 'site-access-required';
  const title = playback.title || t('playerWaiting');
  display('accessNotice', denied ? t('siteAccessRequired') : '');
  if ($('trackTitle').textContent !== title) $('trackTitle').textContent = title;
  $('trackTitle').title = title;
  $('trackArtist').title = $('trackArtist').textContent = player?.artist || '';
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
// Keep the one-second bridge check. A matching, fully supported player
// only needs a periodic local cross-check for access and route changes.
function canDeferLocalRead() {
  const bridge = bridgeStatus?.player;
  const local = localStatus?.player;
  return bridgeRevision === selectionRevision && localRevision === selectionRevision &&
    bridgeStatus?.ok && bridgeStatus.active && !bridgeStatus.playerStale && !bridgeStatus.siteAccessRequired &&
    bridgeStatus.popupControls === true && bridgeStatus.popupVolume === true && bridgeStatus.popupQueueControls === true &&
    bridgeStatus.compatibility?.compatible !== false && bridge?.volume > 0 &&
    localStatus?.ok && localStatus.active && bridge.id && bridge.id === local?.id && bridge.key && bridge.key === local.key;
}
async function refreshLocalPlayer() {
  if (closed || localRequests || document.hidden) return;
  const revision = selectionRevision;
  localRequests++;
  try {
    const result = await extensionApi.runtime.sendMessage({ type: 'player-status' });
    if (!closed && revision === selectionRevision) {
      skippedLocalReads = 0;
      localRevision = revision;
      localStatus = result;
      applyPlayback();
    }
  } catch {
    if (!closed && revision === selectionRevision) {
      skippedLocalReads = 0;
      localStatus = null;
      applyPlayback();
    }
  } finally {
    localRequests--;
    if (revision !== selectionRevision) void refreshLocalPlayer();
  }
}
$('artwork').addEventListener('error', clearArtwork);
function display(id, message, ok = false) {
  if (id === 'controlFeedback') {
    $('autoplayHelp').hidden = true;
    $('autoplayHelp').open = false;
  }
  if ($(id).textContent !== message) $(id).textContent = message;
  $(id).style.color = ok === null ? '#bac0ce' : ok ? '#8ceba2' : '#fbabb6';
}
// A silent timeout can have other causes. Offer optional instructions
// without changing browser permissions or issuing another playback input.
function showAutoplayHelp() {
  const browser = MusicDeckPopupConnection.detectBrowser();
  if (browser !== 'firefox' && browser !== 'edge') return;
  $('autoplaySummary').textContent = t('autoplaySummary');
  $('autoplaySteps').textContent = t(browser === 'firefox' ? 'firefoxAutoplay' : 'edgeAutoplay');
  $('autoplayHelp').hidden = false;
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
    if (skippedLocalReads && !canDeferLocalRead()) {
      // Never fall back to a tab snapshot retained across skipped polls.
      skippedLocalReads = 0;
      localStatus = null;
      void refreshLocalPlayer();
    }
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
function refreshPlayers(periodic = false) {
  watchPlayer();
  void connection.refresh();
  if (periodic && skippedLocalReads < 3 && canDeferLocalRead()) skippedLocalReads++;
  else void refreshLocalPlayer();
}
async function executeControl(command, player, extra = {}) {
  const request = ++latestControl;
  const starting = command === 'toggle' && player.playing === false;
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
      const blocked = result?.reason === 'autoplay-blocked';
      const unconfirmedPlay = starting &&
        ['playback-unconfirmed', 'command-timeout', 'delivery-uncertain'].includes(result?.reason);
      const message = blocked ? t('controlAutoplay') :
        result?.reason === 'player-changed' ? t('controlChanged') :
        unconfirmedPlay ? t('controlPlayUnconfirmed') : t('controlFailed');
      display('controlFeedback', message);
      if (blocked || unconfirmedPlay) showAutoplayHelp();
    } else if (command === 'shuffle' && result.queueReordered) {
      display('controlFeedback', t('queueReordered'), true);
    }
    return result;
  } catch {
    if (!closed && request === latestControl) display('controlFeedback', t('controlFailed'));
  } finally {
    if (selectionCommands.includes(command)) selectionRevision++;
    pendingControls.delete(request);
    updateControls();
    if (!closed) { connection.refreshLatest(); void refreshLocalPlayer(); }
  }
}
for (const { id, command } of controlButtons) {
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
const statusTimer = setInterval(() => refreshPlayers(true), 1000);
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
  playlists.close();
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
