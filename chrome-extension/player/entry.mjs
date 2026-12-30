import { playlistAction, playlistObservation } from './playlist.mjs';
import { inspectPlaylist, playlistShape } from './playlist-inspection.mjs';
import { inspectMembership, popupMembership } from './playlist-membership.mjs';
import { pageNow } from './timing.mjs';
import { resolveBar, inspectBar } from './dom.mjs';
import { ratingControl } from './rating-controls.mjs';
import { observe, started, transportRoute, playbackTime } from './state.mjs';
import { createPlayer } from './selection.mjs';
import { checkRatingResult, rateCurrentTrack, handlerRatingFor } from './rating.mjs';
import { volumeRoutes } from './volume-routes.mjs';
import { controlPlayerVolume } from './volume.mjs';
import { readQueueControl, scheduleQueueChange } from './queue.mjs';
import { readCompletion } from './playback-order.mjs';
import { transport } from './transport.mjs';

// The worker constructs one serializable request per injection. Each
// handler reads only the options for its command.
export async function execute(request) {
  const { type, selection, originTime, dispatchBy } = request;
  if (type === 'playlist-membership') return inspectMembership(request);
  if (type === 'popup-membership') return popupMembership(request);
  const player = createPlayer(type === 'inspect' ? 'state' : type, selection);
  if (player.guarded && !player.matches(player.read())) return { ok: false, reason: 'player-changed' };
  if (type === 'volume_delta' || type === 'volume_set' || type === 'mute') {
    return controlPlayerVolume(player, request);
  }
  // Also guard frame-based injection on browsers without a document target.
  if (originTime && originTime !== globalThis.performance?.timeOrigin) {
    return { ok: false, reason: 'player-changed', diagnostic: { documentChanged: true } };
  }
  if (dispatchBy && pageNow(request.pageClock) >= dispatchBy) return { ok: false, reason: 'command-timeout' };
  if (type === 'playlist') return playlistAction(request);
  if (type === 'rating-result') return checkRatingResult(player, request.identity);
  if (type === 'like' || type === 'dislike') return rateCurrentTrack(player, type, request.identity, request);
  if (type === 'state' || type === 'inspect') {
    const result = playerSnapshot(player, type === 'inspect', request.inspectPlaylist);
    if (request.watchPlaylist) result.playlistShape = observe(playlistShape);
    return result;
  }
  const key = Symbol.for('music-deck-bridge.playback');
  const control = globalThis[key] ||= { sequence: 0, latest: 0, interrupt: 0,
    dispatch: Promise.resolve(), results: new Map() };
  if (type === 'result') return readCompletion(control, request.receipt);
  if (type === 'repeat' || type === 'shuffle') {
    return scheduleQueueChange(player, control, request);
  }
  if (!['play', 'toggle', 'next', 'prev'].includes(type)) return { ok: false };
  return transport(player, control, request);
}

function playerSnapshot(player, diagnostics, includePlaylist) {
  const scope = resolveBar();
  const state = player.read(scope);
  const issues = {};
  const controls = {};
  function inspect(action, probe) {
    const status = scope.ambiguous ? 'ambiguous' : observe(probe, 'missing');
    if (diagnostics) controls[action] = status;
    if (status !== 'enabled') issues[action] = status;
  }
  function mode(action) {
    const details = {};
    const route = readQueueControl(action, details, scope);
    inspect(action, () => details.button);
    return route?.mode ?? null;
  }
  const repeatMode = mode('repeat');
  const shuffleEnabled = mode('shuffle');
  for (const type of ['prev', 'next', 'toggle']) inspect(type, () => transportRoute(type, state).status);
  const volume = observe(() => volumeRoutes(scope.bar));
  inspect('volume', () => volume?.volumeStatus ?? 'missing');
  inspect('mute', () => volume?.status ?? 'missing');
  const handlerRating = observe(() => handlerRatingFor(state));
  if (diagnostics) {
    for (const kind of ['like', 'dislike']) inspect(kind, () => handlerRating ? 'enabled' : ratingControl(kind, scope.bar).status);
    const api = { source: state.apiSource };
    for (const name of ['playVideo', 'pauseVideo', 'previousVideo', 'nextVideo', 'mute', 'unMute', 'getVolume', 'setVolume']) {
      api[name] = observe(() => typeof state.api?.[name] === 'function', false);
    }
    return { bar: inspectBar(scope), controls, api,
      ...(includePlaylist && { playlist: observe(() => inspectPlaylist(scope, state), null) }) };
  }
  const observed = (!scope.eligible && playlistObservation()) || state;
  return { observedTrackId: observed.videoId, ...(observed.videoTitle !== '' && { observedTitle: observed.videoTitle }),
    ...(handlerRating && { handlerRating }),
    playing: observed.playing, playbackConfirmed: observed.playable && started(observed), muted: observed.muted,
    ...(volume?.volumeStatus === 'enabled' && { volume: volume.control.displayed }),
    repeatMode, shuffleEnabled, ...(Object.keys(issues).length && { controlIssues: issues }),
    ...playbackTime(observed) };
}
