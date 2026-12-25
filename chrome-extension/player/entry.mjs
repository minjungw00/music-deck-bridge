import { activeBar, resolveBar, findButton, volumeControlTarget } from './dom.mjs';
import { observe, started, canUsePlaybackApi, playbackTime } from './state.mjs';
import { createPlayer } from './selection.mjs';
import { checkRatingTarget, rateCurrentTrack } from './rating.mjs';
import { muteTarget, controlPlayerVolume } from './volume.mjs';
import { readQueueControl, scheduleQueueChange } from './queue.mjs';
import { readCompletion, transport } from './transport.mjs';

// Only the worker boundary uses positional arguments. Route each action
// with its own input and lifetime, keeping page state inside the injection.
export async function execute(type, argument, dispatchOnly = false, queueStartup = false, trace = false,
  dispatchBy, originTime, moreVolume = false, playlistId, selection) {
  const player = createPlayer(type, selection);
  if (player.guarded && !player.matches(player.read())) return { ok: false, reason: 'player-changed' };
  if (type === 'volume_delta' || type === 'volume_set' || type === 'mute') {
    return controlPlayerVolume(player, { type, amount: argument, dispatchBy, originTime, moreVolume });
  }
  // Also guard frame-based injection on browsers without a document target.
  if (originTime && originTime !== globalThis.performance?.timeOrigin) {
    return { ok: false, reason: 'player-changed', diagnostic: { documentChanged: true } };
  }
  if (dispatchBy && Date.now() >= dispatchBy) return { ok: false, reason: 'command-timeout' };
  if (type === 'rating-result') return checkRatingTarget(player, argument, activeBar(), false);
  if (type === 'like' || type === 'dislike') return rateCurrentTrack(player, type, argument, dispatchBy);
  if (type === 'state') return playerSnapshot(player);
  const expiresAt = argument;
  const key = Symbol.for('music-deck-bridge.playback');
  const control = globalThis[key] ||= { sequence: 0, latest: 0, interrupt: 0,
    dispatch: Promise.resolve(), results: new Map() };
  if (type === 'result') return readCompletion(control, argument);
  if (type === 'repeat' || type === 'shuffle') {
    return scheduleQueueChange(player, control, { type, playlistId, expiresAt, dispatchBy, queueStartup });
  }
  if (!['play', 'toggle', 'next', 'prev'].includes(type)) return { ok: false };
  return transport(player, control, { type, expiresAt, dispatchBy, dispatchOnly, trace });
}

function playerSnapshot(player) {
  const scope = resolveBar();
  const state = player.read(scope);
  const issues = {};
  function inspect(action, probe) {
    const status = scope.ambiguous ? 'ambiguous' : observe(probe, 'missing');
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
  inspect('prev', () => findButton('.previous-button', scope).status);
  inspect('next', () => findButton('.next-button', scope).status);
  inspect('toggle', () => {
    const toggle = findButton('.play-pause-button', scope);
    return toggle.barOnly && canUsePlaybackApi(state, 'state') ? 'enabled' : toggle.status;
  });
  inspect('volume', () => volumeControlTarget(scope.bar).status);
  inspect('mute', () => muteTarget(scope.bar).status);
  return { observedTrackId: state.videoId, ...(state.videoTitle !== '' && { observedTitle: state.videoTitle }),
    playing: state.playing, playbackConfirmed: state.playable && started(state), muted: state.muted,
    repeatMode, shuffleEnabled, ...(Object.keys(issues).length && { controlIssues: issues }),
    ...playbackTime(state) };
}
