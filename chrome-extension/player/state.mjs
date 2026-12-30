import { siteController } from './site.mjs';
import { compactPrevious } from './compact.mjs';
import { resolveBar, mediaFor, apiFor, adShowing, disabled, songTitle, songLabels, transportButton } from './dom.mjs';

// The site mounts independent controls at different times. A property
// can exist before its owner is ready. Only read-only probes may fall
// back here. Never retry a write or click after a thrown exception.
export function observe(read, fallback) {
  try { return read(); } catch { return fallback; }
}

export function sameOwner(target, state) {
  return target.bar === state.bar && target.api === state.api &&
    (target.api != null || target.media === state.media);
}
export function samePlayer(target, state) {
  if (!sameOwner(target, state) || (Number.isInteger(target.index) && target.index !== state.index)) return false;
  if (!target.key || target.key === state.key) return true;
  // A cued player can expose its video ID only after playback starts.
  return !target.videoId && Boolean(state.videoId) && target.media === state.media &&
    target.key === target.mediaSource && target.mediaSource === state.mediaSource;
}
export function started(state) {
  return Number.isFinite(state.state) ? state.state === 1 : state.playing && state.media?.readyState >= 2;
}

function hasMatchingMedia(api, videoId, media, playing) {
  if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId) ||
      !(media?.readyState >= 2) || media.ended || media.error ||
      media.paused !== !playing) return false;
  return observe(() => !adShowing() && !(api.getAdState?.() > 0), false);
}

// Never bootstrap navigation or guess a toggle from stale media.
function canUsePlaybackApi(state) {
  if (!state.ready || !state.apiReady || ![-1, 1, 2].includes(state.state) ||
      !hasMatchingMedia(state.api, state.videoId, state.media, state.playing)) return false;
  return observe(() => typeof state.api[state.playing ? 'pauseVideo' : 'playVideo'] === 'function', false);
}

// A missing UI is not evidence that a random media node is the player.
// Require one site API owning the only loaded media. Never bypass a known
// disabled, hidden, inert, or ambiguous control, or infer a queue action.
function independentPlayback(state) {
  const movie = apiFor(state.bar);
  if (!movie?.contains(state.media) || document.querySelectorAll('#movie_player').length !== 1 ||
      movie.closest('[disabled], [aria-disabled="true"], [inert]')) return false;
  if (movie !== state.api && siteController(movie, state.media)?.controller.playerApi !== state.api) return false;
  if (state.bar) {
    // An empty known wrapper is a pending render. Unknown controls with
    // explicit locks cannot safely be classified as unrelated to playback.
    if (disabled(state.bar) || state.bar.shadowRoot || state.bar.querySelector(
      '.ytmusicPlayerControlsPlayPauseButton, .ytMusicSmallViewportMiniplayerPlayPauseButton, ' +
      'button:disabled, button[aria-disabled="true"], button[hidden], [inert] button')) return false;
  } else if (document.querySelector('ytmusic-player-bar, ytmusic-miniplayer, .play-pause-button')) return false;
  if ([...document.querySelectorAll('video, audio')].some(media => media !== state.media && media.readyState > 0)) return false;
  const requested = new URL(location.href).searchParams.get('v');
  return (!requested || requested === state.videoId) && state.responseMatches;
}

// Music can report UNSTARTED for an already loaded song. This is enough
// for a user-requested start, never for cueing or navigating the queue.
function canStartLoadedTrack(api, videoId, media, response) {
  if (!hasMatchingMedia(api, videoId, media, false)) return false;
  const id = observe(() => response?.videoDetails?.videoId, null);
  return id === undefined || id === videoId;
}

export function playbackTime({ ready, playable, api, media, position }) {
  if (!ready || !playable || !Number.isFinite(position) || position < 0) return null;
  let duration;
  try { duration = api?.getDuration?.(); } catch { /* Use the media element instead. */ }
  if (!Number.isFinite(duration) || duration <= 0) duration = media?.duration;
  return Number.isFinite(duration) && duration > 0 ? { positionSeconds: position, durationSeconds: duration } : null;
}

function readQueue(bar) {
  try {
    if (typeof bar?.queue?.getItems !== 'function') return { status: 'unknown' };
    const items = bar.queue.getItems();
    return { status: items?.length ? 'ready' : 'empty', items };
  } catch { return { status: 'error' }; }
}

function normalizedTitle(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

// Music can include a featured artist in its queue and bar while the
// player omits that credit. Keep the full title for the final input check.
function hasFeaturedCredit(playerTitle, queueTitle, bar) {
  return queueTitle.startsWith(playerTitle) &&
    /^ ?\((?:feat\.?|ft\.?|featuring) [^()\s][^()]*\)$/i.test(queueTitle.slice(playerTitle.length)) &&
    songTitle(bar, true) === queueTitle;
}

// A Music queue label may include a prefix omitted by both player sources.
// A suffix match alone cannot distinguish different recordings of a song.
function hasQueuePrefix(video, details, row, playerTitle, queueTitle, bar) {
  if (!row || !queueTitle.endsWith(' - ' + playerTitle) || songTitle(bar, true) !== queueTitle ||
      row.navigationEndpoint?.watchEndpoint?.videoId !== row.videoId) return false;
  const artist = normalizedTitle(details.author);
  const credit = row.longBylineText?.runs?.[0];
  return Boolean(artist) && artist === normalizedTitle(video.author) && artist === songLabels(bar).artist &&
    artist === normalizedTitle(credit?.text) && /^UC[\w-]{22}$/.test(details.channelId) &&
    credit.navigationEndpoint?.browseEndpoint?.browseId === details.channelId;
}

// The queue index can lag, and even the selected ID may occur twice.
// Missing evidence ('') allows a cached title. Conflicts (null) revoke it.
function currentTitle(video, response, items, id, bar, index) {
  if (!id) return '';
  const details = response?.videoDetails;
  const videoTitle = normalizedTitle(video?.title);
  const responseTitle = details?.videoId === id ? normalizedTitle(details.title) : '';
  if (videoTitle && responseTitle && videoTitle !== responseTitle) return null;
  const playerTitle = videoTitle || responseTitle;
  let queueTitle = '';
  let selected;
  const rows = Array.isArray(items) ? items : Object.values(items ?? {});
  for (let position = 0; position < rows.length; position++) {
    const item = rows[position];
    const row = item?.playlistPanelVideoRenderer ??
      item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer ?? item;
    if (row?.videoId !== id) continue;
    const title = row.title;
    const value = Array.isArray(title?.runs) ? title.runs.map(run => run?.text).join('') : title?.simpleText ?? title;
    const label = normalizedTitle(value);
    if (!label) continue;
    if (queueTitle && queueTitle !== label) return null;
    if (position === index) selected = row;
    queueTitle = label;
  }
  if (playerTitle && queueTitle && playerTitle !== queueTitle) {
    if (details?.videoId && details.videoId !== id) return null;
    if (!hasFeaturedCredit(playerTitle, queueTitle, bar) &&
        !(videoTitle && responseTitle && hasQueuePrefix(video, details, selected, playerTitle, queueTitle, bar))) return null;
  }
  return (queueTitle || playerTitle).slice(0, 256);
}

export function readPlayer(type, selection, { bar } = resolveBar()) {
  const barApi = observe(() => bar?.playerApi);
  const api = [barApi, apiFor(bar)]
    .find(item => observe(() => typeof item?.getPlayerState === 'function', false));
  const apiSource = !api ? 'none' : api === barApi ? 'player-bar' : 'movie-player';
  const media = mediaFor(bar);
  // A failed readiness or playability check still blocks input.
  const state = observe(() => api?.getPlayerState());
  const video = observe(() => api?.getVideoData?.());
  const videoId = observe(() => video?.video_id) || '';
  // Report the same media flag that determines the direction of a mute
  // request. A conflicting API flag can block input but cannot confirm it.
  const muted = typeof media?.muted === 'boolean' ? media.muted : observe(() => api?.isMuted?.()) === true;
  const time = observe(() => api?.getCurrentTime?.());
  const apiReady = Boolean(api && Number.isFinite(state) &&
    observe(() => typeof api.isReady !== 'function' || api.isReady(), false));
  const response = observe(() => api?.getPlayerResponse?.(), { playabilityStatus: { status: 'ERROR' } });
  const status = observe(() => response?.playabilityStatus?.status, 'ERROR');
  const playable = !status || status === 'OK';
  const playing = Number.isFinite(state) ? state === 1 || state === 3 :
    Boolean(media && !media.paused && !media.ended);
  const { status: queue, items } = readQueue(bar);
  const index = observe(() => bar?.queue?.getCurrentItemIndex?.());
  const videoTitle = selection?.trackId || type === 'state' || type === 'like' || type === 'dislike'
    ? observe(() => currentTitle(video, response, items, videoId, bar, index), null) : '';
  const queueReady = queue === 'ready' || queue === 'unknown';
  const loaded = api ? apiReady && Boolean(videoId || media?.readyState > 0) : media?.readyState > 0;
  // The popup's state probe checks the same loaded-track toggle route.
  // Navigation and initial cueing still require a usable queue.
  const currentTrack = !queueReady && (type === 'toggle' || type === 'play' || type === 'state') &&
    (playing || (media?.readyState >= 2 && (!api || state === 2)) ||
      (state === -1 && canStartLoadedTrack(api, videoId, media, response)));
  const ready = Boolean(playable && loaded && (queueReady || currentTrack));
  const position = Number.isFinite(time) ? time : media?.currentTime;
  const mediaSource = media?.currentSrc || media?.src || '';
  return { bar, api, apiSource, media, mediaSource, ready, apiReady, queueReady, queue, playable, playing, state, index,
    videoTitle, responseMatches: observe(() => !response?.videoDetails?.videoId || response.videoDetails.videoId === videoId, false),
    videoId: typeof videoId === 'string' && /^[\w-]{11}$/.test(videoId) ? videoId : '',
    muted, mediaPaused: media?.paused,
    key: videoId || mediaSource,
    time: position || 0, position };
}

// The snapshot and the last synchronous dispatch check share this choice.
// Held toggles may use an explicit API action while the button lags.
export function transportRoute(type, state, held = false) {
  const match = transportButton(type, state);
  const { button } = match;
  const navigation = type === 'next' || type === 'prev';
  if (navigation) {
    const route = type === 'prev' && !button && observe(() => compactPrevious(state, match.status));
    if (route) return route;
    return { ...match, input: 'navigate-button' };
  }
  const explicit = (button ? state.playing : match.barOnly ||
    (match.status === 'missing' && observe(() => independentPlayback(state), false))) && canUsePlaybackApi(state);
  if (!button && !explicit) return match;
  const bufferingPause = type === 'toggle' && state.state === 3 &&
    /^[\w-]{11}$/.test(state.key) && typeof state.api?.pauseVideo === 'function';
  const startup = state.ready && state.state === -1 && !(state.media?.readyState > 0);
  const useApi = explicit || (held && state.ready);
  const pause = bufferingPause || (useApi && state.playing && typeof state.api?.pauseVideo === 'function');
  const play = (useApi || startup) && !state.playing && typeof state.api?.playVideo === 'function';
  const input = pause ? 'pause-api' : play ? 'play-api' : state.playing ? 'pause-button' : 'play-button';
  return { ...match, status: 'enabled', input, bufferingPause };
}
