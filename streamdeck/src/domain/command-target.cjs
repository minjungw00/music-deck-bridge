'use strict';
const { isQueueControl, isRatingCommand, canRestoreTab } = require('../../../chrome-extension/command-policy.js');
const { trackKey } = require('./player-state.cjs');

// Keep the input's identity independent of later polls, selection and launch state.
function captureTarget(type, entry, { popup, playerKey, savedTrack, stale, listening }) {
  const state = entry?.[1];
  const track = state?.title ? state : undefined;
  const rating = isRatingCommand(type);
  const song = rating && (track || savedTrack());
  const queue = isQueueControl(type);
  return Object.freeze({
    popup, tabId: entry ? Number(entry[0]) : null,
    pageId: type !== 'open' ? track?.pageId : undefined,
    workerId: state?.workerId,
    trackKey: song?.title ? trackKey(song) : undefined,
    playerKey: playerKey || (queue && track ? trackKey(track) : undefined),
    playlistId: queue ? state?.playlistId : undefined,
    queueStartup: queue && !popup && (!track || !listening),
    refresh: stale, cold: !popup && !track,
  });
}

function restoreBatch(requests, poll, launched) {
  const { clientIds, restarted, workerId } = poll;
  if (!clientIds || (!restarted && !launched)) return;
  for (const request of requests) {
    const { target } = request;
    if (request.state !== 'queued' || request.live || target.popup) continue;
    if (workerId && target.workerId === workerId && target.pageId) continue;
    if (!clientIds.length) request.route = 'startup';
    else if (restarted && clientIds.length === 1 && target.pageId && canRestoreTab(request.type)) {
      request.route = 'restored';
      request.restoredId = clientIds[0];
    }
  }
}

function deliveryPlan(request, poll, selectedEntry) {
  const { target, type, route } = request;
  const { tabId, pageId, trackKey, popup } = target;
  const selected = target.queueStartup && selectedEntry();
  const selectedId = selected ? Number(selected[0]) : null;
  const queueStartup = target.queueStartup && (!target.playerKey ||
    !(poll.clientIds?.includes(tabId) ?? (selectedId === tabId)));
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
      ...(target.playlistId && { playlistId: target.playlistId }),
    },
  };
}
module.exports = { captureTarget, restoreBatch, deliveryPlan };
