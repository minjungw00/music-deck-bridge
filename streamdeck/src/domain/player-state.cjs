'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const { normalizeVolume, normalizePlayerControls } = require('../../../chrome-extension/player-fields.js');
const { normalizeTrackIdentity, trackKey, normalizeControlIssues, observedVolume } = require('../../../chrome-extension/track-identity.js');
const { choosePlayer, LIVE_MS } = require('../../../chrome-extension/player-priority.js');
const PLAYER_STALE_MS = 35000;
// Paused background pages can report once a minute. Allow scheduling
// jitter for the warning only, well inside the 90-second player lease.
const PAUSED_IDLE_MS = 75000;
// Polls keep a tab alive even when it has stopped reporting media.
function isPlayerStale(state, now = monotonicNow()) {
  return now - state?.lastMediaSyncAt >= PLAYER_STALE_MS;
}
function playerFreshness(state, canRefresh, now = monotonicNow()) {
  const playerStale = isPlayerStale(state, now);
  const paused = canRefresh && state?.playing === false;
  const playerIdle = playerStale && (!paused || now - state.lastMediaSyncAt >= PAUSED_IDLE_MS);
  return { playerStale, playerIdle };
}
function normalizePlaybackTime({ positionSeconds, durationSeconds }) {
  if (!Number.isFinite(positionSeconds) || positionSeconds < 0 || !Number.isFinite(durationSeconds) ||
      durationSeconds < 1 || !Number.isSafeInteger(Math.floor(durationSeconds))) return null;
  return { positionSeconds: Math.floor(Math.min(positionSeconds, durationSeconds)), durationSeconds: Math.floor(durationSeconds) };
}
function normalizeState(data, timestamp = monotonicNow()) {
  const s = data && typeof data === 'object' ? data : {};
  const volume = normalizeVolume(observedVolume(s));
  const identity = normalizeTrackIdentity({ title: String(s.title ?? ''), artist: String(s.artist ?? ''),
    trackId: s.trackId, displayOnly: s.displayOnly, playerTrackId: s.playerTrackId, retainedPlayerId: s.retainedPlayerId, playlistId: s.playlistId });
  return {
    ...identity,
    ...(identity.displayOnly && s.queueOnly === true && { queueOnly: true }),
    ...(typeof s.playlistEpoch === 'string' && /^[a-f0-9-]{36}$/.test(s.playlistEpoch) && { playlistEpoch: s.playlistEpoch }),
    ...(typeof s.trackEpoch === 'string' && /^[a-f0-9-]{1,36}$/.test(s.trackEpoch) && { trackEpoch: s.trackEpoch }),
    ...(typeof s.pageId === 'string' && /^[a-f0-9-]{36}$/.test(s.pageId) ? { pageId: s.pageId } : {}),
    ...(typeof s.workerId === 'string' && /^[a-f0-9-]{36}$/.test(s.workerId) ? { workerId: s.workerId } : {}),
    cover: typeof s.cover === 'string' ? s.cover.slice(0, 4096) : '',
    coverFallback: typeof s.coverFallback === 'string' ? s.coverFallback.slice(0, 4096) : '',
    playing: s.playing === true,
    playbackConfirmed: typeof s.playbackConfirmed === 'boolean' ? s.playbackConfirmed : s.playing === true,
    trackConfirmed: s.trackConfirmed === true,
    muted: s.muted === true,
    volume,
    volumeReported: volume !== null,
    standalone: s.standalone === true,
    ...normalizePlayerControls(s),
    ...normalizeControlIssues(s.controlIssues),
    ...normalizePlaybackTime(s),
    lastSeen: timestamp, lastMediaSyncAt: timestamp,
  };
}
function selectPlayer(candidates, now = monotonicNow(), foregroundId, previousId) {
  const eligible = [...candidates].filter(([, state]) => now - state.lastSeen < LIVE_MS);
  // Opening a playlist can publish a queue before the tab has ever had
  // a song. Keep the current player through that foreground change. A
  // player losing its identity mid-track does not carry the queueOnly flag.
  const foreground = candidates.get(foregroundId);
  const previous = candidates.get(previousId);
  if (foreground?.queueOnly && foreground.playlistId && !foreground.title &&
      !foreground.playing && !foreground.standalone && previous?.title && now - previous.lastSeen < LIVE_MS) {
    foregroundId = undefined;
  }
  return choosePlayer(eligible, foregroundId, previousId);
}
module.exports = { isPlayerStale, playerFreshness, normalizeState, normalizePlayerControls, normalizePlaybackTime, selectPlayer, trackKey, LIVE_MS, PLAYER_STALE_MS };
