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

  // Keep route selection, local polling and snapshot lifetimes together.
  function createPlayerReads({ runtime, isClosed, render }) {
    let localStatus = null;
    let bridgeStatus = null;
    let reading = false;
    let skippedLocalReads = 0;
    // A read started before a track change can finish after the command. Keep
    // polling single-flight and replace such a read as soon as it finishes.
    let selectionRevision = 0;
    // A local response must not unlock ratings on an older bridge snapshot
    // (or vice versa). Keep transport available during the refresh.
    let bridgeRevision = 0, localRevision = 0;

    function applyPlayback() {
      render(selectStatus(bridgeStatus, localStatus), bridgeStatus);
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
    async function refreshLocal(periodic = false) {
      if (periodic && skippedLocalReads < 3 && canDeferLocalRead()) {
        skippedLocalReads++;
        return;
      }
      if (isClosed() || reading || document.hidden) return;
      const revision = selectionRevision;
      reading = true;
      try {
        const result = await runtime.sendMessage({ type: 'player-status' });
        if (!isClosed() && revision === selectionRevision) {
          skippedLocalReads = 0;
          localRevision = revision;
          localStatus = result;
          applyPlayback();
        }
      } catch {
        if (!isClosed() && revision === selectionRevision) {
          skippedLocalReads = 0;
          localStatus = null;
          applyPlayback();
        }
      } finally {
        reading = false;
        if (revision !== selectionRevision) void refreshLocal();
      }
    }

    function onBridgeStatus({ result, revision, unpaired }) {
      bridgeStatus = result;
      if (revision !== undefined) bridgeRevision = revision;
      if (skippedLocalReads && !canDeferLocalRead()) {
        // Never fall back to a tab snapshot retained across skipped polls.
        skippedLocalReads = 0;
        localStatus = null;
        void refreshLocal();
      }
      if (unpaired && localStatus?.savedPlayer) localStatus = { ...localStatus, savedPlayer: null };
      applyPlayback();
    }

    return {
      refreshLocal, onBridgeStatus,
      get local() { return localStatus; },
      selection: () => ({ revision: selectionRevision, local: localStatus, closed: isClosed() }),
      refreshing: player => (player?.mode === 'bridge' ? bridgeRevision : localRevision) !== selectionRevision,
      invalidate() { selectionRevision++; },
      clear() {
        selectionRevision++;
        bridgeStatus = localStatus = null;
        applyPlayback();
      },
    };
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

  root.MusicDeckPopupPlayer = Object.freeze({ createPlayerReads, selectStatus, describePlayer, commandPlayer, buttonState, issueKey });
})(globalThis);
