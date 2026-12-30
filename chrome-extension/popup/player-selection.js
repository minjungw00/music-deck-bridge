'use strict';
(function (root) {
  const { isRatingCommand, isQueueControl, matchesLivePlayer } = root.MusicDeckCommandPolicy;
  const { unreadableVolume, observedVolume, restorableTrackId, normalizeTrackId } = root.MusicDeckTrackIdentity;

  function selectStatus(bridgeStatus, localStatus) {
    if (localStatus?.reason === 'site-access-required') return localStatus;
    const paired = bridgeStatus?.ok && bridgeStatus.active ? bridgeStatus : null;
    const liveBridge = paired && !paired.playerStale ? paired : null;
    const controlledBridge = liveBridge?.popupControls === true && liveBridge.popupVolume === true ? liveBridge : null;
    const localPlayer = localStatus?.ok && localStatus.active ? localStatus : null;
    // Some plugins report zero without forwarding layout issues. Trust only
    // a live observation of the same tab and track, keeping the bridge route.
    const bridge = controlledBridge?.player;
    const local = localPlayer?.player;
    const issue = local?.controlIssues?.volume;
    if (bridge?.volume === 0 && !bridge.controlIssues?.volume && unreadableVolume(issue) &&
        bridge.id && bridge.id === local.id && bridge.key && bridge.key === local.key && local.volume === null) {
      return { ...controlledBridge, player: { ...bridge, controlIssues: { ...bridge.controlIssues, volume: issue } } };
    }
    const saved = localStatus?.ok && localStatus.savedPlayer ? localStatus : null;
    return controlledBridge || localPlayer || liveBridge || saved || paired || localStatus;
  }

  function describePlayer(result) {
    const saved = result?.ok && !result.active && result.savedPlayer;
    const player = result?.ok && result.active && result.player ? { ...result.player, mode: result.mode || 'bridge' } :
      saved ? { ...saved, id: 'saved', mode: 'saved', playing: false } : null;
    if (player) player.volume = observedVolume(player);
    if (saved || result?.playerStale) delete player?.controlIssues;
    return {
      player,
      saved: Boolean(saved),
      controlsAvailable: result?.popupControls === true && (!saved || !!restorableTrackId(saved)) &&
        (!result.playerStale || result.canRefreshPlayer === true) && result.compatibility?.compatible !== false,
      volumeSupported: result?.popupVolume === true,
      queueSupported: result?.popupQueueControls === true,
      // Older compatible plugins can report a title without a controllable player.
      title: player?.title || (result?.ok && result.active ? result.track : ''),
      artworkKey: player?.coverKey && (saved || result.coverStatus === 'ready') ?
        JSON.stringify([player.mode, player.id, player.key, player.coverKey]) : '',
    };
  }

  function commandPlayer(command, { player, queueSupported }, local) {
    if (!isQueueControl(command) || player?.mode !== 'bridge' || queueSupported) return player;
    return local && local.id === player.id && matchesLivePlayer(command, player, player.key, local) ? { ...local, mode: 'local' } : null;
  }

  function issueKey(command, player) {
    const issue = player?.controlIssues?.[command];
    if (['hidden', 'disabled', 'missing', 'ambiguous'].includes(issue)) {
      return 'control' + issue[0].toUpperCase() + issue.slice(1);
    }
  }

  // Navigation may bypass a slow rating, but a rating must wait for the next
  // track. Only the command actually in flight should appear busy.
  function buttonState(command, player, pending, refreshingSelection = false) {
    const rating = isRatingCommand(command);
    const moving = command === 'next' || command === 'prev';
    const navigating = pending.has('next') || pending.has('prev');
    const issue = issueKey(command, player);
    const unavailable = !player || Boolean(issue) ||
      (rating && (player.rating == null || !(normalizeTrackId(player.key) || normalizeTrackId(player.playerTrackId)))) ||
      (command === 'repeat' && player.repeatMode == null) ||
      (command === 'shuffle' && player.shuffleEnabled == null);
    const busy = pending.has(command);
    const disabled = unavailable || busy ||
      (moving && (navigating || pending.has('toggle'))) ||
      (rating && (refreshingSelection || navigating || pending.has('like') || pending.has('dislike')));
    return { unavailable, busy, disabled, issue };
  }

  root.MusicDeckPopupPlayer = Object.freeze({ selectStatus, describePlayer, commandPlayer, buttonState, issueKey });
})(globalThis);
