'use strict';
const { targetFields, savedTargetFields, isQueueControl, isRatingCommand, canRestoreTab } = require('../../../chrome-extension/command-policy.js');
const { trackKey, knownTrackId, restorableTrackId } = require('../../../chrome-extension/track-identity.js');

// Keep the input's identity independent of later polls, selection and launch state.
function captureTarget(type, entry, { popup, playerKey, savedTrack, stale, listening }) {
  const state = entry?.[1];
  const track = state?.title ? state : undefined;
  const rating = isRatingCommand(type);
  const queue = isQueueControl(type);
  const saved = !state?.displayOnly && !track && (rating || (queue && !popup)) ? savedTrack() : null;
  const song = track || (rating && restorableTrackId(saved) ? saved : null);
  const queueSource = (track || state?.playlistId) ? state : saved;
  const fields = rating && !track ? savedTargetFields : targetFields;
  return Object.freeze({
    popup, tabId: entry ? Number(entry[0]) : null,
    pageId: type !== 'open' ? track?.pageId : undefined,
    workerId: state?.workerId,
    trackKey: rating && song?.title && knownTrackId(song) ? trackKey(song) : undefined,
    playerKey: playerKey || (queue && track ? trackKey(track) : undefined),
    ...fields(type, rating ? song : queueSource),
    queueStartup: queue && !popup && (!track || !listening),
    refresh: stale, cold: !popup && !track,
  });
}

function publishedByWorker(target, workerId) {
  return Boolean(workerId && target.pageId && target.workerId === workerId);
}

// A tab ID can survive a restart. Only the exact snapshot left by the
// previous worker is eligible until a new publication replaces it.
function restoringPlayer({ clientIds, workerId, restarted }, previous, selectedEntry) {
  if (clientIds?.length !== 1 || (!restarted && !previous)) return;
  const entry = selectedEntry();
  const state = entry?.[1];
  if (!state?.pageId || Number(entry[0]) !== clientIds[0]) return;
  if (restarted ? !publishedByWorker(state, workerId) : previous === state) return state;
}

function restoreBatch(requests, poll, launched) {
  const { clientIds, restarted, workerId } = poll;
  if (!clientIds || (!restarted && !launched)) return;
  for (const request of requests) {
    const { target } = request;
    if (request.state !== 'queued' || request.live || target.popup) continue;
    if (publishedByWorker(target, workerId)) continue;
    if (!clientIds.length) request.route = 'startup';
    else if (clientIds.length === 1) {
      const restoreTransport = restarted && target.pageId && canRestoreTab(request.type);
      const restoreQueue = target.queueStartup && target.playerKey && target.playlistId && target.tabId !== clientIds[0];
      if (restoreTransport || restoreQueue) {
        request.route = 'restored';
        request.restoredId = clientIds[0];
      }
    }
  }
}

function deliveryPlan(request, poll, selectedEntry) {
  const { target, type, route } = request;
  const { tabId, pageId, trackKey, popup } = target;
  const selected = target.queueStartup && selectedEntry();
  const selectedId = selected ? Number(selected[0]) : null;
  const originalPresent = poll.clientIds?.includes(tabId) ?? (selectedId === tabId);
  // A pause between polls is not evidence of a browser restart. Only a
  // reconciled startup or a playlist-bound restore may release a live tab.
  if (target.queueStartup && target.playerKey && !originalPresent && route === 'live') {
    return { error: 'player-changed' };
  }
  const queueStartup = target.queueStartup && (!target.playerKey || !originalPresent);
  if (type === 'playlist' && (!poll.playlist || !poll.strictTargets || route !== 'live' ||
      (request.playlist.mode === 'toggle' && !poll.guardedPlaylistToggle) ||
      (request.playlist.mode === 'membership' && !poll.playlistMembership) ||
      (['play', 'remove'].includes(request.playlist.mode) && !poll.playlistActions))) {
    return { error: 'target-update-required' };
  }
  if (isQueueControl(type) && (!poll[type] || (queueStartup && !poll.queueStartup))) {
    return { error: type + '-update-required' };
  }
  const restored = route === 'restored';
  const startup = route !== 'live';
  const preferredTabId = restored ? request.restoredId : queueStartup ? null : tabId;
  const playerKey = queueStartup ? undefined : target.playerKey;
  const refreshPlayer = Boolean(playerKey && target.refresh);
  if (refreshPlayer && (!poll.refreshPlayer || !pageId)) return { error: 'player-not-ready' };
  // Older workers may discard the rating key when opening a replacement tab.
  if ((!popup && isRatingCommand(type) || target.playlistId) && !poll.strictTargets) return { error: 'target-update-required' };
  if (!poll.strictTargets && type !== 'open' && poll.clientIds?.length > 1 && !poll.clientIds.includes(preferredTabId)) {
    return { error: 'target-ambiguous' };
  }
  return {
    live: request.live || (!startup && !queueStartup && Boolean(pageId)),
    fields: { preferredTabId, source: popup ? 'popup' : 'deck',
      ...(startup && { startup: true }), ...(restored && { restoredTab: true }),
      ...(pageId && !queueStartup && !startup && { pageId }),
      ...(trackKey && { trackKey }), ...(playerKey && { playerKey }),
      ...(refreshPlayer && { refreshPlayer: true }), ...(queueStartup && { queueStartup: true }),
      // A restored document must confirm the captured list, then bind its
      // own epoch. An ordinary polling gap keeps the original epoch.
      ...targetFields(type, queueStartup && startup ? { playlistId: target.playlistId } : target),
      ...(target.savedArtist && { savedArtist: target.savedArtist }),
    },
  };
}
module.exports = { captureTarget, restoringPlayer, restoreBatch, deliveryPlan };
