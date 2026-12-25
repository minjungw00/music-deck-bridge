'use strict';
(function (root) {
  const { observedId, queueEpoch, normalizePlaylistId, normalizeTrackId, normalizeTrackIdentity, trackKey, artistStatus, restoreStatus } = root.MusicDeckTrackIdentity;
  const { ticks, matchesTarget, targetFields, isQueueControl, isRatingCommand, isPlaybackCommand, isVolumeCommand } = root.MusicDeckCommandPolicy;
  const keyFor = state => trackKey(normalizeTrackIdentity(state));
  // Mutation order can rule out a Dislike shown after the new title.
  // It cannot establish which song the player API was reporting.
  function dislikedBeforeSkip(records, renderer, previous) {
    const change = records.findIndex(record => record.type !== 'attributes');
    if (change < 1) return false;
    const ratings = records.filter(record => record.target === renderer && record.attributeName === 'like-status');
    const first = ratings[0];
    if (!first || first.oldValue !== previous || records.indexOf(first) >= change) return false;
    const value = ratings.length > 1 ? ratings[1].oldValue : renderer.getAttribute('like-status');
    return value === 'DISLIKE';
  }

  function createCommandExecutor({ chrome, metadata, isActive, scheduleSync }) {
    const { current, media, siteVolume, ratingControl } = metadata;
    let volumeTail = { result: Promise.resolve() };
    // MAIN rechecks the isolated selection synchronously before applying
    // an input. A lost confirmation also invalidates a return to the same ID.
    async function sendForSelection(request, guard, queue) {
      if (!guard && !queue) return chrome.runtime.sendMessage(request);
      const checkId = root.crypto.randomUUID();
      const verify = event => {
        const latest = root.window.__MUSIC_DECK_BRIDGE_GUARD__;
        if (!isActive()) return;
        if (queue && !matchesTarget(request.command, queue, queueState(metadata.queueSelection(), latest))) return;
        if (guard && (latest?.phase !== 'confirmed' || latest.confirmed.epoch !== guard.confirmed.epoch ||
            normalizeTrackIdentity(current()).artist !== guard.confirmed.artist)) return;
        event.preventDefault();
      };
      root.window.addEventListener(checkId, verify);
      try {
        return await chrome.runtime.sendMessage({ ...request, checkId, ...(guard && { title: guard.confirmed.title }) });
      } finally {
        root.window.removeEventListener(checkId, verify);
      }
    }

    function queueState(state, guard) {
      const trackEpoch = guard?.phase === 'confirmed' ? guard.confirmed.epoch : undefined;
      return { playlistId: state.playlistId, playlistEpoch: state.playlistEpoch, queueEpoch: queueEpoch(state, guard), trackEpoch };
    }

    async function command(message) {
      if (!message || typeof message.type !== 'string' || !isActive()) return { ok: false };
      const queue = isQueueControl(message.type);
      const queueStartup = message.queueStartup === true && queue;
      const scopedTrack = message.playerKey || queue ? current() : null;
      const guard = root.window?.__MUSIC_DECK_BRIDGE_GUARD__;
      const selection = queue && queueState(scopedTrack, guard);
      if (queue) {
        // A landing page may acquire a missing list once. Keep the document
        // history even on the very first retry, before any labels exist.
        const waitingList = queueStartup && message.playlistId && !selection.playlistId && !message.playlistEpoch;
        const expected = waitingList ? { ...message, playlistId: undefined } : message;
        if (!matchesTarget(message.type, expected, selection)) {
          scheduleSync(60);
          return { ok: false, reason: 'player-changed' };
        }
        if (queueStartup && (!scopedTrack.trackConfirmed || waitingList)) {
          return { ok: false, retry: true, queueEpoch: selection.queueEpoch,
            ...(selection.playlistId && { playlistEpoch: selection.playlistEpoch }) };
        }
      }
      const saved = message.savedTrackId && guard;
      if (message.savedTrackId && (saved?.phase !== 'confirmed' || !message.trackEpoch ||
          saved.confirmed.epoch !== message.trackEpoch || saved.confirmed.id !== message.savedTrackId)) {
        return { ok: false, reason: 'player-changed' };
      }
      const liveLabels = guard && guard.phase !== 'confirmed' && !message.savedTrackId &&
        !isRatingCommand(message.type) && scopedTrack && keyFor({ ...scopedTrack, trackId: '' });
      if (message.playerKey && keyFor(scopedTrack) !== message.playerKey && liveLabels !== message.playerKey) {
        scheduleSync(60);
        return { ok: false, reason: 'player-changed' };
      }
      let result;
      if (isRatingCommand(message.type)) {
        result = await rateTrack(message, scopedTrack || current(), guard);
      } else if (isVolumeCommand(message.type)) {
        result = await changeVolume(message, saved);
      } else if (isPlaybackCommand(message.type) || message.type === 'playback-result') {
        const originTime = globalThis.performance?.timeOrigin;
        const playlistId = queue && normalizePlaylistId(scopedTrack.playlistId);
        const queueTrackId = queue && observedId(guard);
        const request = message.type === 'playback-result'
          ? { type: 'player-playback-result', originTime, pending: message.pending }
          : { type: 'player-playback', originTime, command: message.type, dispatchBy: message.dispatchBy,
              expiresAt: message.expiresAt, dispatchOnly: message.dispatchOnly === true,
              ...(message.savedTrackId && { savedTrackId: message.savedTrackId }),
              ...(queueTrackId && { queueTrackId }), ...(playlistId && { playlistId }),
              ...(queueStartup && { queueStartup }), ...(message.trace === true && { trace: true }) };
        result = await sendForSelection(request, saved, selection) || { ok: false, reason: 'playback-unconfirmed' };
      } else {
        result = { ok: false };
      }
      scheduleSync(60);
      return result?.retry && selection ? { ...result, ...targetFields(message.type, selection) } : result;
    }

    function unavailableButton(diagnostic, ready) {
      return ready && diagnostic?.button === 'hidden'
        ? { ok: false, reason: 'player-not-ready', diagnostic } : { ok: false, retry: true, diagnostic };
    }

    async function rateTrack(message, state, guard) {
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
      const { button, renderer, disabled, diagnostic } = ratingControl(message.type);
      if (!button || disabled) return unavailableButton(diagnostic, state.trackConfirmed);
      // A later ID cannot identify the song shown when this input was sent.
      if (!trackId) return { ok: false, reason: 'player-not-ready' };
      if (message.trackEpoch && message.trackEpoch !== guard?.confirmed?.epoch) return { ok: false, reason: 'player-changed' };
      if (guard && (guard.phase !== 'confirmed' || guard.confirmed.id !== trackId ||
          guard.confirmed.title !== title || guard.confirmed.artist !== artist)) {
        if (!message.trackEpoch && (guard.phase === 'observing' || guard.phase === 'empty')) return { ok: false, retry: true };
        return { ok: false, reason: 'player-changed' };
      }
      const target = message.type.toUpperCase();
      const expected = state.rating === target ? 'INDIFFERENT' : target;
      const until = ticks() + Math.min((message.expiresAt || Infinity) - Date.now(), 1200);
      function ratingRequest(type) {
        return sendForSelection({ type, command: message.type, trackId, title, apiOnly: !urlId,
          rating: state.rating, originTime: globalThis.performance?.timeOrigin,
          dispatchBy: message.dispatchBy ?? message.expiresAt }, type === 'player-rating' && guard);
      }
      // Music may skip immediately after acknowledging Dislike. Latch the
      // first result on the original song before the next polling tick.
      let outcome;
      function observe(records = []) {
        if (outcome || !isActive()) return;
        const after = current();
        if (keyFor(after) !== key) {
          const beforeSkip = expected === 'DISLIKE' && dislikedBeforeSkip(records, renderer, state.rating);
          outcome = beforeSkip ? { ok: true } : { ok: false, reason: 'player-changed' };
        } else if (after.rating === expected && after.rating !== state.rating) outcome = { ok: true };
      }
      const observer = renderer && typeof MutationObserver !== 'undefined' ? new MutationObserver(observe) : null;
      try {
        observer?.observe(renderer, { subtree: true, attributeOldValue: true, attributeFilter: ['like-status', 'aria-pressed'] });
        if (observer && expected === 'DISLIKE') {
          const bar = renderer.closest('ytmusic-player-bar');
          for (const label of bar.querySelectorAll('.title, .byline')) {
            observer.observe(label, { subtree: true, childList: true, characterData: true });
          }
        }
        // Only MAIN can check the player API in the same task as the click.
        const response = await ratingRequest('player-rating');
        if (!response?.ok) return response || { ok: false, reason: 'delivery-uncertain' };
        observe(observer?.takeRecords());
        while (!outcome && isActive() && ticks() < until) {
          await new Promise(resolve => setTimeout(resolve, 60));
          observe();
        }
        // A successor can render its rating before its title. Always check
        // a known ID, even for an apparent Dislike followed by a skip.
        if (outcome?.ok) {
          const result = await ratingRequest('player-rating-result');
          if (!result?.ok) return { ok: false, reason: result?.reason || 'playback-unconfirmed', diagnostic };
        }
        return outcome || { ok: false, reason: 'playback-unconfirmed', diagnostic };
      } finally { observer?.disconnect(); }
    }

    function changeVolume(message, saved) {
      if (message.type !== 'mute' && !Number.isFinite(message.amount)) return { ok: false };
      const el = media();
      if (!el) return { ok: false, retry: true };
      if (message.type === 'mute') {
        const { disabled, diagnostic } = metadata.muteControl();
        if (disabled) return unavailableButton(diagnostic, el.readyState > 0);
      } else {
        const diagnostic = {};
        const volume = siteVolume(undefined, diagnostic);
        if (el.readyState > 0 && ['hidden', 'disabled'].includes(diagnostic.button)) {
          return { ok: false, reason: 'player-not-ready', diagnostic };
        }
        if (volume === null) return { ok: false, retry: true };
      }
      // The player must confirm the previous write before the next relative
      // adjustment can read its base value. Check expiry after waiting.
      const prior = volumeTail;
      prior.moreVolume = message.type !== 'mute';
      const slot = volumeTail = {};
      slot.result = prior.result.then(async () => {
        if (!isActive()) return { ok: false };
        if (Date.now() >= message.dispatchBy) return { ok: false, reason: 'command-timeout' };
        const response = await sendForSelection({
          originTime: globalThis.performance?.timeOrigin, dispatchBy: message.dispatchBy,
          type: 'player-volume', command: message.type, amount: message.amount,
          ...(message.savedTrackId && { savedTrackId: message.savedTrackId }),
          ...((slot.moreVolume || message.moreVolume) && message.type !== 'mute' && { moreVolume: true }),
        }, saved);
        if (response?.reason === 'player-changed') return { ok: false, reason: response.reason };
        if (!response?.ok && Date.now() >= message.dispatchBy) return { ok: false, reason: 'command-timeout' };
        return { ok: response?.ok === true };
      }).catch(() => ({ ok: false }));
      return slot.result;
    }
    return command;
  }
  root.MusicDeckContentCommands = Object.freeze({ create: createCommandExecutor });
})(globalThis);
