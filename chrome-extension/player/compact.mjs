import { queueMode, siteController } from './site.mjs';
import { adShowing, apiFor, compactClassic, disabled, mediaFor, transportButton } from './dom.mjs';
import { isMini, compactMini, miniQueueGroups } from './miniplayer.mjs';

// The small Music bar omits controls entirely. Use only the shortcuts
// registered on this player's queue, never a synthetic global key event.
function handler(queue, key) {
  const names = Object.keys(queue).filter(name => /^(?:JSC\$\d+_)?shortcutManager$/.test(name));
  if (names.length !== 1) return;
  const fn = queue[names[0]]?.keyCombinationHandlers?.get(key);
  if (typeof fn === 'function') return fn;
}

function responsiveLayout(bar, command, menuRoute) {
  if (!bar || disabled(bar) || transportButton('toggle', { bar }).status !== 'enabled' ||
      transportButton('next', { bar }).status !== 'enabled') return;
  if (isMini(bar)) {
    if (!compactMini(bar) || bar.querySelector(miniQueueGroups[command] + ', .ytMusicSmallViewportMiniplayerSeekForwardButton')) return;
  } else {
    // The desktop control must be folded by the site stylesheet.
    const selector = command === 'prev' ? '.previous-button' : 'yt-icon-button.' + command + ':not(#expand-' + command + ')';
    const buttons = bar.querySelectorAll(selector);
    const button = buttons[0];
    if (buttons.length !== 1 || disabled(button) || button.closest('[hidden],[aria-hidden="true"],[inert]') ||
        bar.seekControlsEnabled || button.style.display || getComputedStyle(button).visibility !== 'visible') return;
    if (command !== 'prev') {
      const opener = bar.querySelector('.expand-button');
      const expanded = bar.querySelector('#expand-' + command);
      if (menuRoute) {
        if (opener !== menuRoute.opener || expanded !== menuRoute.button ||
            bar.querySelectorAll('#expand-' + command).length !== 1) return;
      } else if ((opener && (disabled(opener) || opener.getClientRects().length)) || (expanded && disabled(expanded))) return;
    }
    const group = button.closest(command === 'prev' ? '.left-controls-buttons' : '#right-controls');
    if (getComputedStyle(button).display !== 'none' &&
        !(group && compactClassic(bar) && getComputedStyle(group).display === 'none')) return;
  }
  return true;
}

function queueRow(item) {
  return item?.playlistPanelVideoRenderer ?? item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
}

function compactPlayer(bar, command, menuRoute) {
  if (!responsiveLayout(bar, command, menuRoute)) return;
  const movie = apiFor(bar), media = mediaFor(bar);
  const { controller, state } = siteController(movie, media) || {};
  const queue = controller?.queue;
  if (!queue || !state || queue.store !== controller.store || (bar.queue && bar.queue !== queue) ||
      state.castStatus?.castConnectionData?.castConnectionState !== 'DISCONNECTED' ||
      state.player?.adPlaying !== false || adShowing() || movie.getAdState?.() > 0 || disabled(movie) ||
      controller.playerApi.isReady?.() !== true || !(media.readyState >= 2) || media.error || media.ended ||
      [...document.querySelectorAll('video, audio')].some(el => el !== media && el.readyState > 0)) return;
  const id = movie.getVideoData()?.video_id;
  const requested = new URL(location.href).searchParams.get('v');
  const items = queue.getItems(), index = queue.getCurrentItemIndex();
  const row = queueRow(items?.[index]);
  if (!/^[\w-]{11}$/.test(id || '') || (requested && requested !== id) || row?.selected !== true ||
      row.videoId !== id || (bar.playerApi && bar.playerApi.getVideoData()?.video_id !== id) ||
      controller.playerApi.getVideoData()?.video_id !== id ||
      !Number.isInteger(index) || index < 0 || !Array.isArray(items) || items !== state.queue?.items ||
      items.some((item, i) => i !== index && queueRow(item)?.selected)) return;
  const restriction = { repeat: 'loopStatus', shuffle: 'shuffleStatus', prev: 'previousStatus' }[command];
  for (const response of [state.player.playerResponse, movie.getPlayerResponse?.()]) {
    if (response?.videoDetails?.videoId && response.videoDetails.videoId !== id) return;
    const status = response?.playabilityStatus;
    if (status?.status && status.status !== 'OK') return;
    const config = status?.transportControlsConfig;
    if (config?.seekBackwardStatus?.replaceDefault || config?.seekForwardStatus?.replaceDefault ||
        config?.playbackRateStatus?.replaceDefault || config?.[restriction]?.disabled) return;
  }
  return { controller, queue, modes: state.queue, index, id };
}

export function compactPrevious(state, status) {
  if (!state.ready || !state.apiReady || !state.responseMatches || ![1, 2, -1].includes(state.state) ||
      status !== (isMini(state.bar) ? 'missing' : 'hidden')) return;
  const site = compactPlayer(state.bar, 'prev');
  if (!site || site.id !== state.videoId) return;
  const time = site.controller.playerApi.getCurrentTime();
  // Music restarts the song after five seconds. At the head of the
  // queue before that threshold the same handler would do nothing.
  if (!Number.isFinite(time) || time < 0) return;
  if (!site.index && time <= 5) return { status: 'disabled', boundary: true };
  const destination = time > 5 ? site.id : queueRow(site.modes.items[site.index - 1])?.videoId;
  if (!/^[\w-]{11}$/.test(destination || '')) return;
  const invoke = handler(site.queue, 'shift+p');
  if (invoke) return { status: 'enabled', input: 'navigate-shortcut', invoke, destination };
}

export function compactMode(command, bar, details, menuRoute) {
  if (!bar || (!menuRoute && (isMini(bar) ? details.button !== 'missing' || details.buttonCount !== 0 :
    details.button !== 'hidden'))) return;
  const site = compactPlayer(bar, command, menuRoute);
  if (!site) return;
  const repeat = command === 'repeat';
  const mode = queueMode(command, site.modes);
  if (mode == null || (repeat ? bar.isRepeatButtonDisabled || bar.isLoopDisabled :
    bar.isShuffleDisabled || bar.isShuffleButtonDisabled)) return;
  if (repeat && document.activeElement?.matches('input,textarea,[contenteditable="true"]')) return;
  const invoke = handler(site.queue, repeat ? 'r' : 's');
  if (!invoke) return;
  details.button = 'enabled';
  return { bar, owner: site.controller, mode, invoke, site };
}
