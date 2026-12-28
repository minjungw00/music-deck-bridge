'use strict';
/* Property inspector using the official sdpi-components controls and Stream Deck client. */
const client = SDPIComponents.streamDeckClient;
const $ = id => document.getElementById(id);
const strings = MusicDeckInspectorStrings;
const { keyDisplay, currentTrackKeySettings } = MusicDeckKeyDisplay;
let language = 'en';
let currentStatus = null;
let statusPoll = null;
let responseTimer = null;
let connectedToHost = false;
let portIsDirty = false;
let volumeKey = false;
let currentTrackKey = false;
let queueKey = '';
let playlistChoices = [];
let playlistBrowser = '';
let playlistTimeout;
let membershipTimeout;
const playlistHints = new Map([['playlist', 'playlistHint'], ['playlistremove', 'playlistRemoveHint'],
  ['playlistplay', 'playlistPlayHint'], ['playlistdial', 'playlistDialHint']]);

function showPlaylistMode() {
  const preset = controlKey === 'playlist' && !!editor.settings.playlistDestination?.id;
  const toggle = preset && $('playlistToggle').value === true;
  $('playlistToggleRow').classList.toggle('hidden', !preset);
  $('playlistToggleHint').classList.toggle('hidden', !preset);
  $('playlistManageTabRow').classList.toggle('hidden', !toggle);
  const remove = controlKey === 'playlistremove' && !!editor.settings.playlistDestination?.id;
  $('playlistSwitchTabRow').classList.toggle('hidden', !toggle && !remove);
  $('playlistRestoreWindowRow').classList.toggle('hidden', !preset && !remove);
  $('playlistHint').classList.toggle('hidden', toggle);
  const auto = preset && !toggle;
  $('playlistAutoRow').classList.toggle('hidden', !auto);
  $('playlistAutoHint').classList.toggle('hidden', !auto);
}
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
  if (!preset?.id || !connectedToHost || $('playlistCheck').disabled) return;
  showMembership('checking');
  void requestConnection('playlist-check', { id: preset.id, browser: preset.browser });
});

function renderPlaylists() {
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
  const rows = controlKey === 'playlistdial' && choices.length ? choices : [null, ...choices];
  select.replaceChildren(...rows.map(row => {
    const option = document.createElement('option');
    option.value = row ? JSON.stringify([row.browser || playlistBrowser, row.id]) : '';
    const repeated = row && choices.some(other => other !== row && other.name === row.name);
    option.textContent = row ? row.name + (repeated ? ' · ' + row.id.slice(-6) : '') :
      t(controlKey === 'playlist' ? 'playlistChoose' : 'playlistSelect');
    return option;
  }));
  select.value = saved?.id ? JSON.stringify([saved.browser, saved.id]) : '';
}

async function receivePlaylists(payload) {
  clearTimeout(playlistTimeout);
  playlistBrowser = payload.browser;
  playlistChoices = payload.ok && Array.isArray(payload.options) ? payload.options.filter(row =>
    typeof row?.name === 'string' && /^PL[\w-]{1,178}$/.test(row.id)) : [];
  let message = !payload.ok ? t('playlistFailed') : payload.truncated ?
    t('playlistPartial') : playlistChoices.length ? '' : t('playlistEmpty');
  if (controlKey === 'playlistdial' && payload.ok && Array.isArray(payload.options)) {
    const saved = editor.settings.playlistDestination;
    const start = playlistChoices.find(row => playlistBrowser === saved?.browser && row.id === saved.id) || playlistChoices[0];
    const settings = { playlistLibrary: { browser: playlistBrowser, options: playlistChoices },
      playlistDestination: start ? { ...start, browser: playlistBrowser } : null };
    try {
      await client.setSettings({ ...editor.settings, ...settings });
      editor.receive(settings);
    } catch { message = t('playlistFailed'); }
  }
  $('playlistRefresh').disabled = false;
  renderPlaylists();
  $('playlistStatus').textContent = message;
}

$('playlistRefresh').addEventListener('click', () => {
  if (!connectedToHost || !playlistHints.has(controlKey) || $('playlistRefresh').disabled) return;
  $('playlistRefresh').disabled = true;
  $('playlistStatus').textContent = t('playlistLoading');
  playlistTimeout = setTimeout(() => receivePlaylists({ ok: false }), 8000);
  void requestConnection('playlist-options');
});
// Keep the native selector and SDPI checkboxes on the same settings snapshot
// even before Stream Deck echoes the new destination.
const [, saveDestination] = SDPIComponents.useSettings('playlistDestination', null, 0);
$('playlistDestination').addEventListener('change', async () => {
  const value = $('playlistDestination').value;
  const row = playlistChoices.find(item => JSON.stringify([playlistBrowser, item.id]) === value);
  if (value && !row) return;
  const playlistDestination = row ? { id: row.id, name: row.name, browser: playlistBrowser } : null;
  try {
    if (controlKey === 'playlistdial') await client.setSettings({ ...editor.settings, playlistDestination });
    else await saveDestination(playlistDestination);
    editor.receive({ playlistDestination });
    showMembership();
  } catch {
    renderPlaylists();
    $('playlistStatus').textContent = t('playlistFailed');
  }
});
let controlKey = '';
const connectionSection = $('connectionSection');
const connectionEnd = connectionSection.nextElementSibling;
const guideBrowser = $('guideBrowser');
const targetBrowser = $('targetBrowser');
const browsers = new Map(Array.from(guideBrowser.options, option => [option.value, option.textContent]));
const { validVolume, validDuration, createVolumeEditor } = MusicDeckVolumeEditor;
const editor = createVolumeEditor({
  onValue(value) { $('volumeStep').value = String(value); updateVolumeLabel(); },
  onPreview(value) {
    if (connectedToHost) void client.send('sendToPlugin', { type: 'volume-preview', value }).catch(() => {});
  },
  onDurationValue(value) { $('volumeFeedbackSeconds').value = String(value); updateDurationLabel(); },
  onDurationPreview(value) {
    if (connectedToHost) void client.send('sendToPlugin', { type: 'volume-duration-preview', value }).catch(() => {});
  },
  onSave(settings) {
    if (connectedToHost) void client.setSettings(settings).catch(() => {});
  },
});

const t = key => strings[language][key];
const linkedArtwork = MusicDeckLinkedArtworkEditor.create({ element: $, request: requestConnection, translate: t });
function setLabel(id, value) {
  const element = $(id);
  element.setAttribute('label', value);
  // The bundled SDPI localized-label comparator misses changed labels. Force a
  // render without changing value/defaults or causing a settings save.
  element.requestUpdate?.();
}
function localize() {
  document.documentElement.lang = MusicDeckLanguage.html(language);
  document.title = `Music Deck Bridge – ${t('settingsTitle')}`;
  setLabel('playlistRow', t('playlistRow'));
  $('playlistDestination').setAttribute('aria-label', t('playlistRow'));
  $('playlistRefresh').textContent = t('playlistRefresh');
  setLabel('playlistToggle', t('playlistToggle'));
  $('playlistToggleHint').textContent = t('playlistToggleHint');
  setLabel('playlistManageTab', t('playlistManageTab'));
  setLabel('playlistSwitchTab', t('playlistSwitchTab'));
  setLabel('playlistRestoreWindow', t('playlistRestoreWindow'));
  setLabel('playlistAutoCheck', t('playlistAutoCheck'));
  $('playlistAutoHint').textContent = t('playlistAutoHint');
  $('playlistCheck').textContent = t('playlistCheck');
  $('playlistHint').textContent = t(playlistHints.get(controlKey) || 'playlistHint');
  setLabel('keyDisplayRow', t('keyDisplay'));
  $('optKeyIcon').textContent = t('keyDisplayIcon');
  $('optKeyArtwork').textContent = t('dialArtwork');
  $('optKeyLinked').textContent = t('keyDisplayLinked');
  setLabel('keyArtworkIconRow', t('dialArtwork'));
  setLabel('keyArtworkShowIcon', t('keyArtworkShowIcon'));
  setLabel('keyArtworkIconPositionRow', t('keyArtworkIconPosition'));
  for (const position of ['TopLeft', 'TopCenter', 'TopRight', 'MiddleLeft', 'Center', 'MiddleRight', 'BottomLeft',
    'BottomCenter', 'BottomRight']) $('optIcon' + position).textContent = t('icon' + position);
  setLabel('albumGroupRow', t('albumGroup'));
  $('albumGroup').setAttribute('placeholder', t('albumGroupAuto'));
  $('albumGroupHint').textContent = t('albumGroupHint');
  setLabel('linkedArtworkFitRow', t('artworkFit'));
  $('linkedArtworkFit').setAttribute('aria-label', t('artworkFit'));
  $('optLinkedFitHeight').textContent = t('artworkHeight');
  $('optLinkedFitWidth').textContent = t('artworkWidth');
  setLabel('linkedGapHorizontalRow', t('linkedGapHorizontal'));
  setLabel('linkedGapVerticalRow', t('linkedGapVertical'));
  $('linkedGapHint').textContent = t('linkedGapHint');
  $('applyLinkedGap').textContent = t('applyPort');
  setLabel('titleModeRow', t('titleRow'));
  $('optTruncate').textContent = t('truncate');
  $('optScroll').textContent = t('scroll');
  $('titleHint').textContent = t('titleHint');
  setLabel('keyTitleRow', t('artworkTitle'));
  setLabel('showTitle', t('artworkShowTitle'));
  setLabel('keyArtistRow', t('artworkArtist'));
  setLabel('showArtist', t('artworkShowArtist'));
  setLabel('keyBackgroundRow', t('artworkBackground'));
  setLabel('titleBackground', t('artworkShowBackground'));
  for (const [row, below, inline] of [['keyArtistPositionRow', 'optKeyArtistBelow', 'optKeyArtistInline'],
    ['artworkArtistPositionRow', 'optArtworkArtistBelow', 'optArtworkArtistInline']]) {
    setLabel(row, t('artistPosition'));
    $(below).textContent = t('artistBelow'); $(inline).textContent = t('artistInline');
  }
  setLabel('dialDisplayRow', t('dialDisplayRow'));
  $('optDialTitle').textContent = t('dialTitle');
  $('optDialInfo').textContent = t('dialInfo');
  $('optDialArtwork').textContent = t('dialArtwork');
  $('dialDisplayHint').textContent = t('dialDisplayHint');
  setLabel('infoTitleModeRow', t('titleRow'));
  $('optInfoTruncate').textContent = t('truncate');
  $('optInfoScroll').textContent = t('scroll');
  setLabel('artworkFitRow', t('artworkFit'));
  $('optArtworkWidth').textContent = t('artworkWidth');
  $('optArtworkHeight').textContent = t('artworkHeight');
  $('artworkFitHint').textContent = t('artworkFitHint');
  setLabel('artworkTitleRow', t('artworkTitle'));
  setLabel('artworkShowTitle', t('artworkShowTitle'));
  setLabel('artworkArtistRow', t('artworkArtist'));
  setLabel('artworkShowArtist', t('artworkShowArtist'));
  setLabel('artworkBackgroundRow', t('artworkBackground'));
  setLabel('artworkTitleBackground', t('artworkShowBackground'));
  setLabel('artworkTitleModeRow', t('artworkTitleMode'));
  $('optArtworkTruncate').textContent = t('truncate');
  $('optArtworkScroll').textContent = t('scroll');
  setLabel('volumeRow', t(volumeKey ? 'volumeKeyRow' : 'volumeRow'));
  $('volumeStep').setAttribute('aria-label', t(volumeKey ? 'volumeKeyRow' : 'volumeRow'));
  $('volumeHint').textContent = t(volumeKey ? 'volumeKeyHint' : 'volumeHint');
  for (const id of ['volumeValueRow', 'volumePercentRow']) setLabel(id, t(id));
  for (const id of ['volumeShowValue', 'volumeShowPercent']) setLabel(id, t(id));
  setLabel('feedbackDurationRow', t('feedbackDurationRow'));
  $('volumeFeedbackSeconds').setAttribute('aria-label', t('feedbackDurationRow'));
  $('feedbackDurationMin').textContent = `0${t('feedbackDurationUnit')}`;
  $('feedbackDurationMax').textContent = `3${t('feedbackDurationUnit')}`;
  $('feedbackDurationHint').textContent = t('feedbackDurationHint');
  setLabel('guideRow', t('guideRow'));
  setLabel('targetRow', t('targetRow'));
  targetBrowser.setAttribute('aria-label', t('targetRow'));
  $('targetHint').textContent = t('targetHint');
  guideBrowser.setAttribute('aria-label', t('guideRow'));
  $('installExtension').textContent = t('installExtension');
  showGuide();
  setLabel('pinRow', t('pinRow'));
  $('generatePin').textContent = t('generate');
  $('pinOptionsLabel').textContent = t('pinOptions');
  $('pinHint').textContent = t('pinHint');
  $('pinBrowser').setAttribute('aria-label', t('pinOptions'));
  $('pinBrowser').replaceChildren(...[['', t('pinAuto')], ...browsers].map(([value, name]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = name;
    return option;
  }));
  $('clearFailure').textContent = t('clearFailure');
  setLabel('portRow', t('portRow'));
  $('applyPort').textContent = t('applyPort');
  if (!$('portStatus').dataset?.hasResult) $('portStatus').textContent = t('portHint');
  if (!currentStatus) $('pairState').textContent = t('checking');
  updateVolumeLabel();
  updateDurationLabel();
  // SDPI caches option labels separately from the original option nodes.
  for (const id of ['keyDisplay', 'keyArtworkIconPosition', 'linkedArtworkFit', 'artistPosition', 'titleMode', 'dialDisplay', 'infoTitleMode', 'artworkFit',
    'artworkArtistPosition', 'artworkTitleMode']) $(id).refresh?.();
}
function updateVolumeLabel() {
  const value = validVolume($('volumeStep').value) ?? 4;
  $('stepLabel').textContent = `${Number.isFinite(value) ? Math.max(1, Math.min(5, value)) : 4}%`;
}
function updateVolumeFeedbackOptions(showValue = $('volumeShowValue').value) {
  $('volumePercentRow').classList.toggle('hidden', showValue === false);
  $('volumeDurationOptions').classList.toggle('hidden', showValue === false);
}
function updateDurationLabel() {
  const label = `${validDuration($('volumeFeedbackSeconds').value) ?? 2}${t('feedbackDurationUnit')}`;
  $('feedbackDurationLabel').textContent = label;
  $('volumeFeedbackSeconds').setAttribute('aria-valuetext', label);
}
$('volumeShowValue').addEventListener('valuechange', () => {
  editor.receive({ volumeShowValue: $('volumeShowValue').value !== false });
  updateVolumeFeedbackOptions();
});
$('volumeShowPercent').addEventListener('valuechange', () => {
  editor.receive({ volumeShowPercent: $('volumeShowPercent').value === true });
});
function updateArtworkOptions(mode = $('dialDisplay').value, showTitle = $('artworkShowTitle').value, showArtist = $('artworkShowArtist').value) {
  $('infoTitleModeRow').classList.toggle('hidden', mode === 'artwork');
  $('artworkOptions').classList.toggle('hidden', mode !== 'artwork');
  $('artworkTextOptions').classList.toggle('hidden', mode !== 'artwork' || showTitle !== true);
  $('artworkArtistPositionRow').classList.toggle('hidden', mode !== 'artwork' || showTitle !== true || showArtist !== true);
}
function updateKeyArtworkOptions(settings = editor.settings) {
  const track = currentTrackKey ? currentTrackKeySettings(settings) : null;
  const mode = track?.mode ?? keyDisplay(settings);
  const artwork = mode !== 'icon';
  $('keyArtworkIconRow').classList.toggle('hidden', !artwork);
  $('keyArtworkIconPositionRow').classList.toggle('hidden', !artwork || settings.keyArtworkShowIcon !== true);
  $('albumGroupOptions').classList.toggle('hidden', mode !== 'linked');
  $('trackSection').classList.toggle('hidden', !currentTrackKey);
  if (track) {
    $('showTitle').defaultValue = track.showTitle;
    $('showArtist').defaultValue = track.showArtist;
    $('keyArtistPositionRow').classList.toggle('hidden', !track.showArtist);
  }
  $('volumeFeedbackOptions').classList.toggle('hidden', !volumeKey || artwork);
}
function updateKeyArtworkFromControls() {
  updateKeyArtworkOptions({ ...editor.settings, keyDisplay: $('keyDisplay').value,
    keyArtworkShowIcon: $('keyArtworkShowIcon').value, keyShowTitle: $('showTitle').value,
    keyShowArtist: $('showArtist').value });
}
$('keyDisplay').addEventListener('valuechange', updateKeyArtworkFromControls);
$('keyArtworkShowIcon').addEventListener('valuechange', updateKeyArtworkFromControls);
$('dialDisplay').addEventListener('valuechange', () => updateArtworkOptions());
$('artworkShowTitle').addEventListener('valuechange', () => updateArtworkOptions());
$('artworkShowArtist').addEventListener('valuechange', () => updateArtworkOptions());
$('showArtist').addEventListener('valuechange', () => {
  const artist = $('showArtist');
  $('keyArtistPositionRow').classList.toggle('hidden', !(artist.value ?? artist.defaultValue));
});
function prioritizeConnection(connected) {
  const body = document.body;
  const target = connected ? connectionEnd : body.firstElementChild;
  if (target !== connectionSection && connectionSection.nextElementSibling !== target) {
    if (typeof body.moveBefore === 'function') body.moveBefore(connectionSection, target);
    else body.insertBefore(connectionSection, target);
  }
  connectionSection.classList.toggle('connection-first', !connected);
}
function pairedBrowser(status) {
  return status?.paired && browsers.has(status.browser) ? status.browser : null;
}
function showTargets(payload, browser) {
  const targets = (payload.targets || []).filter(target => browsers.has(target.browser));
  $('targetSection').classList.toggle('hidden', !browser || !targets.length);
  const signature = JSON.stringify(targets);
  // Polling must not close a dropdown while the user is making a selection.
  if (targetBrowser.dataset.targets !== signature) {
    targetBrowser.replaceChildren(...targets.map(target => {
      const option = document.createElement('option');
      option.value = target.browser;
      option.textContent = browsers.get(target.browser) + ' · ' + t(target.online ? 'targetOnline' : 'targetWaiting');
      return option;
    }));
    targetBrowser.dataset.targets = signature;
  }
  if (browser && targetBrowser.value !== browser) targetBrowser.value = browser;
  if (payload.selectionFailed !== undefined) {
    $('targetHint').textContent = t(payload.selectionFailed ? 'selectionFailed' : 'targetHint');
  }
}
targetBrowser.addEventListener('change', async () => {
  const browser = targetBrowser.value;
  if (!currentStatus?.targets?.some(target => target.browser === browser)) return;
  try { await client.send('sendToPlugin', { type: 'select-browser', browser }); }
  catch {
    targetBrowser.value = pairedBrowser(currentStatus);
    $('targetHint').textContent = t('selectionFailed');
  }
});
function showPairHint() {
  const hints = [t('pairHint').replace('{browser}', browsers.get(currentStatus?.pinBrowser) || browsers.get(guideBrowser.value))];
  if (currentStatus?.paired && currentStatus.pin) hints.push(t('switchHint'));
  const text = hints.join(' ');
  if ($('pairHint').textContent !== text) $('pairHint').textContent = text;
}
function showGuide() {
  const browser = guideBrowser.value;
  $('installExtension').inert = browser === 'firefox';
  const note = browser === 'edge' ? t('edgeInstall') : browser === 'vivaldi' ? t('vivaldiInstall') : '';
  $('companionHint').textContent = browser === 'firefox' ? t('firefoxInstall') :
    [t('companionHint').replace('{browser}', browsers.get(browser)), note].filter(Boolean).join(' ');
  showPairHint();
}
function storeFailed(browser) {
  if (browser === guideBrowser.value && browser !== 'firefox') {
    $('companionHint').textContent = t('storeOpenFailed').replace('{browser}', browsers.get(browser));
  }
}
// Store launches use the guide selection independently of the Deck target.
guideBrowser.addEventListener('change', showGuide);
function protocolHint(compatibility) {
  if (compatibility?.updateRequired === 'plugin') return t('updatePlugin');
  if (compatibility?.updateRequired === 'extension') return t('updateExtension');
  return t('protocolInvalid');
}
function commandHint(error, browser, compatibility, issue = compatibility?.controlIssue) {
  if (['hidden', 'disabled', 'missing', 'ambiguous'].includes(issue)) {
    return t('control' + issue[0].toUpperCase() + issue.slice(1));
  }
  if (error === 'site-access-required') return t('siteAccessRequired');
  if (error === 'target-ambiguous') return t('commandAmbiguous');
  if (error === 'target-update-required') return t('commandTargetUpdate');
  if (error === 'player-changed') return t('commandChanged');
  if (error === 'command-timeout') return t('commandTimeout');
  if (error === 'autoplay-blocked') return t(browser === 'firefox' ? 'firefoxAutoplay' : 'commandAutoplay');
  if (['pairing-required', 'authorization-lost'].includes(error)) return t('commandPairing');
  if (['extension-unavailable', 'browser-api-failed', 'bridge-unavailable'].includes(error)) return t('commandExtension');
  if (['delivery-uncertain', 'playback-unconfirmed'].includes(error)) return t('commandDelivery');
  if (['protocol-incompatible', 'invalid-protocol'].includes(error)) {
    return protocolHint(compatibility);
  }
  for (const key of ['repeat', 'shuffle']) {
    if (error === key + '-update-required') return t(key + 'Update');
    if (error === key + '-unavailable') return t(key + 'Unavailable');
  }
  return t('commandPlayer');
}
function showRecentFailure(failure) {
  const panel = $('recentFailure');
  const browser = failure?.browser;
  panel.hidden = !browsers.has(browser);
  if (panel.hidden) {
    panel.open = false;
    if (panel.dataset.record) {
      delete panel.dataset.record;
      delete panel.dataset.recovered;
      $('failureRecovery').textContent = '';
      $('failureTitle').textContent = $('failureInfo').textContent = $('failureHint').textContent = '';
    }
    return;
  }
  const record = JSON.stringify(failure);
  if (panel.dataset.record === record) return;
  panel.dataset.record = record;
  panel.dataset.recovered = String(failure.recovered === true);
  const time = new Date(failure.at).toLocaleString(MusicDeckLanguage.html(language));
  $('failureTitle').textContent = t('recentFailure') + ' · ' + browsers.get(browser);
  $('failureInfo').textContent = `${time}\n${failure.label} (${failure.error})`;
  const recoveryKey = failure.error === 'site-access-required' ? 'siteAccessRecovered' : 'failureRecovered';
  $('failureRecovery').textContent = failure.recovered ? t(recoveryKey) : '';
  $('failureHint').hidden = Boolean(failure.recovered);
  $('failureHint').textContent = failure.recovered ? '' : commandHint(failure.error, browser, failure);
}
function connectionLabel(payload, error) {
  if (payload.compatibility?.compatible === false) return protocolHint(payload.compatibility);
  if (payload.pin) return t('pinIssued');
  if (!payload.paired) return t('unpaired');
  if (payload.pairingRequired) return t('commandPairing') + ' (pairing-required)';
  if (!payload.extensionOnline) return t('extensionMissing');
  if (payload.siteAccessRequired) return t('extensionConnected');
  if (!payload.playerActive) return t('playerMissing');
  if (payload.playerStale) return t('sleeping');
  return t(error === 'autoplay-blocked' ? 'extensionConnected' : 'connected');
}
function commandLabel(payload, browser, queueError, error) {
  const { compatibility } = payload;
  if (compatibility?.compatible === false || payload.pairingRequired) return '';
  if (payload.siteAccessRequired || error === 'site-access-required') return t('siteAccessRequired') + ' (site-access-required)';
  if (queueError) {
    const issue = queueError === queueKey + '-unavailable' ? payload.controlIssues?.[queueKey] : null;
    return commandHint(queueError, browser, compatibility, issue);
  }
  if (!error) {
    const issue = payload.extensionOnline && payload.playerActive && !payload.playerStale && payload.controlIssues?.[controlKey];
    return issue === 'hidden' ? t('controlHidden') : '';
  }
  const hint = commandHint(error, browser, compatibility, payload.lastControlIssue);
  return `${t('commandFailed')} ${hint} (${error})`;
}
function showConnection(payload) {
  const check = payload.playlistMembership;
  const preset = editor.settings.playlistDestination;
  showMembership(check && check.id === preset?.id && check.browser === preset?.browser ? check.status : undefined);
  const browser = pairedBrowser(payload);
  const switched = browser && browser !== pairedBrowser(currentStatus);
  currentStatus = payload;
  showTargets(payload, browser);
  if (switched) {
    guideBrowser.value = browser;
    showGuide();
  } else showPairHint();
  const connected = payload.paired && payload.extensionOnline && payload.bridgeOnline !== false && payload.compatibility?.compatible !== false;
  prioritizeConnection(connected);
  const queueError = connected && queueKey ? payload[queueKey + 'Error'] : null;
  const error = payload.lastCommandError;
  const compatibility = payload.compatibility;
  const commandStatus = commandLabel(payload, browser, queueError, error);
  if ($('commandStatus').textContent !== commandStatus) $('commandStatus').textContent = commandStatus;
  showRecentFailure(payload.recentDeckFailure);
  $('versionInfo').textContent = `${t('pluginLabel')} ${payload.pluginVersion || '—'} · ${t('extensionLabel')} ${compatibility?.extensionVersion || '—'} · ${t('protocolLabel')} ${compatibility?.negotiatedProtocolVersion || '—'}${compatibility?.legacy ? ` (${t('legacyProtocol')})` : ''}`;
  // PIN redemption is shared and can happen while the selected browser sleeps.
  $('pinOutput').textContent = /^\d{6}$/.test(payload.pin) ? payload.pin : '';
  if (!portIsDirty && Number.isInteger(payload.serverPort)) {
    $('serverPort').value = String(payload.serverPort);
  }
  if (payload.bridgeOnline === false && payload.portError) {
    $('portStatus').textContent = `${t('portOffline')} ${payload.portError}`;
  }
  let status = connectionLabel(payload, error);
  const label = browsers.get(payload.pin ? payload.pinBrowser : browser);
  if (label) status = label + ' · ' + status;
  if ($('pairState').textContent !== status) $('pairState').textContent = status;
  if (responseTimer) { clearTimeout(responseTimer); responseTimer = null; }
}
async function requestConnection(type='get-connection', fields = {}) {
  if (!connectedToHost) return;
  try { await client.send('sendToPlugin', { type, ...fields }); }
  catch { $('pairState').textContent = t('offline'); prioritizeConnection(false); }
}
client.sendToPropertyInspector.subscribe(msg => {
  if (msg.payload?.type === 'store-result' && !msg.payload.ok) storeFailed(msg.payload.browser);
  if (msg.payload?.type === 'playlist-options' && playlistHints.has(controlKey)) void receivePlaylists(msg.payload);
  if (msg.payload?.type === 'connection') {
    showConnection(msg.payload);
    linkedArtwork.receive(msg.payload);
  }
  if (msg.payload?.type === 'port-result') {
    const result = msg.payload;
    if (result.ok) {
      portIsDirty = false;
      $('serverPort').value = String(result.serverPort);
      $('portStatus').textContent = `${t('portSaved')} ${result.serverPort}`;
    } else {
      $('portStatus').textContent = `${t('portFailed')} ${result.error || ''}`;
    }
    $('portStatus').dataset.hasResult = 'true';
  }
});
client.didReceiveSettings.subscribe(msg => {
  // Native range is manually synchronized; sdpi-select persists titleMode/dialDisplay.
  editor.receive(msg.payload?.settings);
  if (playlistHints.has(controlKey)) renderPlaylists();
  updateVolumeFeedbackOptions(editor.settings.volumeShowValue !== false);
  updateArtworkOptions(editor.settings.dialDisplay || 'info', editor.settings.artworkShowTitle === true, editor.settings.artworkShowArtist === true);
  updateKeyArtworkOptions(msg.payload?.settings || {});
});
$('installExtension').addEventListener('click', async () => {
  const browser = guideBrowser.value;
  if (!browsers.has(browser) || browser === 'firefox') return;
  showGuide();
  try { await client.send('sendToPlugin', { type: 'open-extension-store', browser }); }
  catch { storeFailed(browser); }
});
$('generatePin').addEventListener('click', () => {
  const browser = $('pinOptions').open && $('pinBrowser').value;
  $('pinOutput').textContent = '';
  $('pinOptions').open = false;
  $('pinBrowser').value = '';
  void requestConnection('generate-pin', browsers.has(browser) ? { browser } : {});
});
$('clearFailure').addEventListener('click', () => {
  const id = currentStatus?.recentDeckFailure?.id;
  if (Number.isSafeInteger(id)) void requestConnection('clear-deck-failure', { id });
});
// Read event.target.value from the native input while persistence is pending.
$('volumeStep').addEventListener('input', event => editor.input(event.target.value));
$('volumeStep').addEventListener('change', event => editor.change(event.target.value));
$('volumeFeedbackSeconds').addEventListener('input', event => editor.durationInput(event.target.value));
$('volumeFeedbackSeconds').addEventListener('change', event => editor.durationChange(event.target.value));
$('serverPort').addEventListener('input', () => { portIsDirty = true; });
$('applyPort').addEventListener('click', () => {
  const port = Number($('serverPort').value);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    $('portStatus').textContent = t('portInvalid');
    return;
  }
  $('portStatus').textContent = t('checking');
  void client.send('sendToPlugin', { type: 'set-port', port }).catch(() => {
    $('portStatus').textContent = t('offline');
  });
});
void (async () => {
  try {
    const { info, actionInfo } = await client.getConnectionInfo();
    connectedToHost = true;
    editor.receive(actionInfo?.payload?.settings || {});
    updateVolumeFeedbackOptions(editor.settings.volumeShowValue !== false);
    updateArtworkOptions(editor.settings.dialDisplay || 'info', editor.settings.artworkShowTitle === true, editor.settings.artworkShowArtist === true);
    language = MusicDeckLanguage.resolve(info?.application?.language);
    const action = actionInfo?.action || '';
    volumeKey = action.endsWith('.volumeup') || action.endsWith('.volumedown');
    currentTrackKey = action.endsWith('.nowplaying');
    controlKey = volumeKey ? 'volume' : currentTrackKey ? 'toggle' : action.split('.').pop();
    if (currentTrackKey) {
      $('optKeyIcon').value = 'icon';
      $('keyDisplay').setAttribute('default', 'artwork');
    }
    queueKey = action.endsWith('.repeat') ? 'repeat' : action.endsWith('.shuffle') ? 'shuffle' : '';
    localize();
    if (playlistHints.has(controlKey)) {
      document.body.insertBefore($('playlistSection'), $('keyArtworkSection'));
      $('playlistSection').classList.remove('hidden');
      renderPlaylists();
    }
    if (action && !['volume', 'trackdial', 'playlistdial'].includes(action.split('.').pop())) $('keyArtworkSection').classList.remove('hidden');
    if (action.endsWith('.trackdial')) $('dialSection').classList.remove('hidden');
    if (volumeKey || action.endsWith('.volume')) $('volumeSection').classList.remove('hidden');
    if (volumeKey) $('volumeFeedbackOptions').classList.remove('hidden');
    updateKeyArtworkOptions();
    // Recover from races where the plugin answers before the inspector is ready.
    responseTimer = setTimeout(() => {
      if (!currentStatus) { $('pairState').textContent = t('bridgeWait'); prioritizeConnection(false); }
    }, 3500);
    await requestConnection();
    setTimeout(() => { if (!currentStatus) void requestConnection(); }, 700);
    statusPoll = setInterval(() => { void requestConnection(); }, 1000);
    setTimeout(updateVolumeLabel, 250);
  } catch {
    $('pairState').textContent = t('offline');
    prioritizeConnection(false);
  }
})();
window.addEventListener('pagehide', () => { if (statusPoll) clearInterval(statusPoll); if (responseTimer) clearTimeout(responseTimer); });
