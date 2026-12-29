'use strict';
(function (root) {
  const { observedId, normalizePlaylistId, normalizeTrackId, normalizeTrackIdentity, trackKey, artistStatus, restoreStatus } = root.MusicDeckTrackIdentity;
  const { ticks, followsPlaylist, matchesTarget, targetFields, isQueueControl, isRatingCommand, isPlaybackCommand, isVolumeCommand } = root.MusicDeckCommandPolicy;
  const { pageNow } = root.MusicDeckContentMetadata;
  const keyFor = state => trackKey(normalizeTrackIdentity(state));
  function createCommandExecutor({ chrome, metadata, isActive, scheduleSync }) {
    const { track, media, siteVolume, ratingInput } = metadata;
    let volumeTail = { result: Promise.resolve() };
    // MAIN rechecks the isolated selection synchronously before applying
    // an input. A lost confirmation also invalidates a return to the same ID.
    async function sendForSelection(request, guard, queue) {
      if (!guard && !queue) return chrome.runtime.sendMessage(request);
      // Element identity is local to this operation. A redraw that finishes
      // on the same player is harmless, a replacement cannot inherit a click.
      const bar = queue && metadata.activeBar();
      const checkId = root.crypto.randomUUID();
      const verify = event => {
        const latest = root.window.__MUSIC_DECK_BRIDGE_GUARD__;
        if (!isActive()) return;
        if (queue && (!bar || bar !== metadata.activeBar() ||
            !matchesTarget(request.command, queue, queueState(latest)))) return;
        if (guard && (latest?.phase !== 'confirmed' || latest.confirmed.epoch !== guard.confirmed.epoch ||
            normalizeTrackIdentity(track()).artist !== guard.confirmed.artist)) return;
        event.preventDefault();
      };
      root.window.addEventListener(checkId, verify);
      try {
        return await chrome.runtime.sendMessage({ ...request, checkId, ...(guard && { title: guard.confirmed.title }) });
      } finally {
        root.window.removeEventListener(checkId, verify);
      }
    }

    function queueState(guard) {
      const playlist = metadata.playlist.current();
      if (playlist.playlistId || guard?.phase !== 'confirmed') return playlist;
      return { ...playlist, trackEpoch: guard.confirmed.epoch };
    }

    async function command(message) {
      if (!message || typeof message.type !== 'string' || !isActive()) return { ok: false };
      const queue = isQueueControl(message.type);
      const queueStartup = message.queueStartup === true && queue;
      const checkSong = message.playerKey && !followsPlaylist(message.type, message);
      const scopedTrack = checkSong || queueStartup ? track() : null;
      const guard = root.window?.__MUSIC_DECK_BRIDGE_GUARD__;
      const selection = queue && queueState(guard);
      if (queue) {
        // A landing page may acquire a missing list once. Keep the document
        // history even on the very first retry, before any labels exist.
        const waitingList = queueStartup && message.playlistId && !selection.playlistId;
        const expected = waitingList ? { ...message, playlistId: undefined } : message;
        if (!matchesTarget(message.type, expected, selection)) {
          scheduleSync(60);
          return { ok: false, reason: 'player-changed' };
        }
        if (queueStartup && (!scopedTrack.trackConfirmed || waitingList)) {
          return { ok: false, retry: true, playlistEpoch: selection.playlistEpoch,
            ...(selection.playlistId && { playlistId: selection.playlistId }) };
        }
      }
      const saved = message.savedTrackId && guard;
      if (message.savedTrackId && (saved?.phase !== 'confirmed' || !message.trackEpoch ||
          saved.confirmed.epoch !== message.trackEpoch || saved.confirmed.id !== message.savedTrackId)) {
        return { ok: false, reason: 'player-changed' };
      }
      const liveLabels = guard && guard.phase !== 'confirmed' && !message.savedTrackId &&
        !isRatingCommand(message.type) && scopedTrack && keyFor({ ...scopedTrack, trackId: '' });
      if (checkSong && keyFor(scopedTrack) !== message.playerKey && liveLabels !== message.playerKey) {
        scheduleSync(60);
        return { ok: false, reason: 'player-changed' };
      }
      let result, initialState = message.initialState;
      if (isRatingCommand(message.type)) {
        const observed = ratingInput(message.type);
        if (initialState === undefined && guard?.phase === 'confirmed') {
          initialState = observed.value ?? guard.lastRating ?? (message.restoringRating ? undefined : null);
        }
        result = await rateTrack(message, scopedTrack || track(), guard, observed);
      } else if (isVolumeCommand(message.type)) {
        if (message.type === 'mute' && initialState === undefined) {
          initialState = media()?.muted ?? (message.playerKey ? null : undefined);
        }
        result = await changeVolume(message, saved, initialState);
      } else if (isPlaybackCommand(message.type) || message.type === 'playback-result') {
        const originTime = globalThis.performance?.timeOrigin;
        const playlistId = queue && normalizePlaylistId(selection.playlistId);
        const queueTrackId = queue && !playlistId && observedId(guard);
        const request = message.type === 'playback-result'
          ? { type: 'player-playback-result', originTime, pending: message.pending }
          : { type: 'player-playback', originTime, command: message.type, pageClock: message.pageClock, dispatchBy: message.dispatchBy,
              expiresAt: message.expiresAt, dispatchOnly: message.dispatchOnly === true,
              ...(message.savedTrackId && { savedTrackId: message.savedTrackId }),
              ...(queueTrackId && { queueTrackId }), ...(playlistId && { playlistId }),
              ...(queueStartup && { queueStartup }), ...(message.trace === true && { trace: true }) };
        result = await sendForSelection(request, saved, selection) || { ok: false, reason: 'playback-unconfirmed' };
      } else {
        result = { ok: false };
      }
      scheduleSync(60);
      if (result?.retry && initialState !== undefined) return { ...result, initialState };
      return result?.retry && selection ? { ...result, ...targetFields(message.type, selection) } : result;
    }

    function unavailableButton(diagnostic, ready) {
      return ready && diagnostic?.button === 'hidden'
        ? { ok: false, reason: 'player-not-ready', diagnostic } : { ok: false, retry: true, diagnostic };
    }

    async function rateTrack(message, state, guard, observed) {
      if (!message.trackKey) return { ok: false, reason: 'player-not-ready' };
      const identity = normalizeTrackIdentity(state);
      const { title, artist } = identity;
      const key = trackKey(identity);
      const urlId = normalizeTrackId(key);
      const capturedUrl = normalizeTrackId(message.trackKey);
      const trackId = capturedUrl || normalizeTrackId(message.playerTrackId);
      const changed = { ok: false, reason: 'player-changed' };
      if (message.playerTrackId && trackId !== message.playerTrackId) return changed;
      if (message.restoringRating) {
        if (!trackId || (urlId && urlId !== trackId)) return changed;
        // Wait before consulting controls, even when both keys already
        // match. A visible label alone cannot settle a missing API title.
        const status = guard ? restoreStatus(guard, trackId, message.savedArtist) : 'waiting';
        const byline = artistStatus(message.savedArtist, artist);
        if (status === 'changed' || byline === 'changed') return changed;
        if (status === 'waiting' || byline === 'waiting') return { ok: false, retry: true };
      }
      if (!state.title || !state.trackConfirmed) return { ok: false, retry: true };
      if (message.trackKey !== key) {
        // A change in key format alone is harmless for a saved rating.
        // Never derive its target from the player opened by the command.
        const switchedFormat = Boolean(capturedUrl) !== Boolean(urlId);
        const filledArtist = !urlId && message.trackKey === trackKey({ title, artist: '' });
        if (!message.restoringRating || (!switchedFormat && !filledArtist)) return changed;
      }
      const { value: rating, renderer, available, diagnostic } = observed;
      if (!available) return unavailableButton(diagnostic, state.trackConfirmed);
      // A later ID cannot identify the song shown when this input was sent.
      if (!trackId) return { ok: false, reason: 'player-not-ready' };
      if (message.trackEpoch && message.trackEpoch !== guard?.confirmed?.epoch) return { ok: false, reason: 'player-changed' };
      if (guard && (guard.phase !== 'confirmed' || guard.confirmed.id !== trackId ||
          guard.confirmed.title !== title || guard.confirmed.artist !== artist)) {
        if (!message.trackEpoch && (guard.phase === 'observing' || guard.phase === 'empty')) return { ok: false, retry: true };
        return { ok: false, reason: 'player-changed' };
      }
      const target = message.type.toUpperCase();
      if (message.initialState === null) return { ok: false, reason: 'player-not-ready' };
      if (message.initialState !== undefined && rating !== message.initialState) {
        return { ok: false, reason: 'command-superseded' };
      }
      const expected = rating === target ? 'INDIFFERENT' : target;
      const until = ticks() + Math.min((message.expiresAt || Infinity) - pageNow(message.pageClock), 1200);
      function ratingRequest(type, verifyDislike, ratingId) {
        return sendForSelection({ type, command: message.type, trackId, title, apiOnly: !urlId,
          ...(verifyDislike && { verifyDislike: true, ratingId }),
          rating, originTime: globalThis.performance?.timeOrigin,
          pageClock: message.pageClock, dispatchBy: message.dispatchBy ?? message.expiresAt }, type === 'player-rating' && guard);
      }
      // Music may skip immediately after acknowledging Dislike. Latch the
      // first result on the original song before the next polling tick.
      let outcome;
      function observe(records = []) {
        if (outcome || !isActive()) return;
        const after = track();
        if (keyFor(after) !== key) {
          const beforeSkip = expected === 'DISLIKE' && metadata.dislikedBeforeSkip(records, renderer, rating);
          outcome = beforeSkip ? { ok: true } : { ok: false, reason: 'player-changed' };
        } else if (ratingInput(message.type).value === expected && expected !== rating) outcome = { ok: true };
      }
      const observer = metadata.observeRating(renderer, expected === 'DISLIKE', observe);
      try {
        // Only MAIN can check the player API in the same task as the input.
        const response = await ratingRequest('player-rating');
        if (!response?.ok) return response || { ok: false, reason: 'delivery-uncertain' };
        observe(observer?.takeRecords());
        while (!outcome && isActive() && ticks() < until) {
          await new Promise(resolve => setTimeout(resolve, 60));
          observe();
        }
        // A successor can render its rating before its title. Always check
        // a known ID, even for an apparent Dislike followed by a skip.
        const verifyDislike = expected === 'DISLIKE' && response.verifyDislike === true && isActive();
        if (outcome?.ok || verifyDislike) {
          const result = await ratingRequest('player-rating-result', verifyDislike, response.ratingId);
          if (!result?.ok) return { ok: false, reason: result?.reason || 'playback-unconfirmed', diagnostic };
          return { ok: true };
        }
        return outcome || { ok: false, reason: 'playback-unconfirmed', diagnostic };
      } finally { observer?.disconnect(); }
    }

    function changeVolume(message, saved, initialState) {
      if (message.type !== 'mute' && !Number.isFinite(message.amount)) return { ok: false };
      const el = media();
      if (!el) return { ok: false, retry: true };
      if (initialState === null) return { ok: false, reason: 'player-not-ready' };
      if (message.type !== 'mute' && el.readyState > 0) {
        const diagnostic = {};
        siteVolume(undefined, diagnostic);
        if (['hidden', 'disabled', 'ambiguous'].includes(diagnostic.button)) {
          return { ok: false, reason: 'player-not-ready', diagnostic };
        }
      }
      // Only MAIN can distinguish an absent slider from a verified
      // controller in the compact player. Resolve the base value after
      // confirming the preceding write and checking the deadline.
      const prior = volumeTail;
      prior.moreVolume = message.type !== 'mute';
      const slot = volumeTail = {};
      slot.result = prior.result.then(async () => {
        if (!isActive()) return { ok: false };
        if (pageNow(message.pageClock) >= message.dispatchBy) return { ok: false, reason: 'command-timeout' };
        const response = await sendForSelection({
          originTime: globalThis.performance?.timeOrigin, pageClock: message.pageClock, dispatchBy: message.dispatchBy,
          type: 'player-volume', command: message.type, amount: message.amount,
          ...(message.volumeWaitId && { volumeWaitId: message.volumeWaitId }),
          ...(initialState !== undefined && { initialMuted: initialState }),
          ...(message.trace === true && { trace: true }),
          ...(message.savedTrackId && { savedTrackId: message.savedTrackId }),
          ...((slot.moreVolume || message.moreVolume) && message.type !== 'mute' && { moreVolume: true }),
        }, saved);
        if (!response?.ok && !response?.retry && !response?.reason && pageNow(message.pageClock) >= message.dispatchBy) {
          return { ...response, ok: false, reason: 'command-timeout' };
        }
        return response ?? { ok: false };
      }).catch(() => ({ ok: false }));
      return slot.result;
    }
    return command;
  }
  root.MusicDeckContentCommands = Object.freeze({ create: createCommandExecutor });
})(globalThis);
