'use strict';
// Command names and popup input validation shared with the bundled plugin.
(function (root) {
  const ratingCommands = new Set(['like', 'dislike']);
  const queueControls = new Set(['repeat', 'shuffle']);
  const volumeAdjustments = new Set(['volume_delta', 'volume_set']);
  const transport = ['toggle', 'prev', 'next'];
  const basicCommands = [...transport, 'mute', ...ratingCommands];
  const legacyCommands = new Set([...basicCommands, 'volume_delta']);
  const standaloneCommands = new Set([...basicCommands, ...queueControls, 'volume_set']);
  const playerCommands = new Set([...standaloneCommands, 'volume_delta']);

  const isRatingCommand = type => ratingCommands.has(type);
  const isQueueControl = type => queueControls.has(type);
  // A popup may still display a snapshot from before a track or queue
  // change. Preserve any extra identity supplied with that input.
  function targetFields(type, player) {
    if (isRatingCommand(type) || type === 'playlist') return {
      ...(player?.playerTrackId && { playerTrackId: player.playerTrackId }),
      ...(player?.trackEpoch && { trackEpoch: player.trackEpoch }),
    };
    if (isQueueControl(type)) return {
      ...(player?.playlistEpoch && { playlistEpoch: player.playlistEpoch }),
      ...(!player?.playlistId && player?.trackEpoch && { trackEpoch: player.trackEpoch }),
      ...(player?.playlistId && { playlistId: player.playlistId }),
    };
    return {};
  }
  // Only an uninterrupted, identified live playlist can outlast a
  // song. Saved restores always require their independent song guard.
  function followsPlaylist(type, input) {
    return isQueueControl(type) && Boolean(input?.playlistId && input.playlistEpoch) && !input.savedTrackId;
  }
  function matchesLivePlayer(type, input, key, player) {
    // Browsing to the destination removes the watch URL. Only the same
    // confirmed player ID and uninterrupted song may survive that transition.
    if (type === 'playlist' && input?.playlist?.mode === 'remove' && input.trackEpoch && !input.playerTrackId &&
        input.trackEpoch === player?.trackEpoch && typeof key === 'string' && /^[\w-]{11}$/.test(key) &&
        player.playerTrackId === key) return true;
    return !!player && typeof key === 'string' && key.length > 0 &&
      (key === player.key || followsPlaylist(type, input)) && matchesTarget(type, input, player);
  }
  // A saved command can create a tab. Bind every such request to the
  // displayed song, including queue, transport and volume controls.
  function savedTargetFields(type, player) {
    // The watch key encodes only the video ID. Preserve the displayed
    // credit before a later publication can replace the saved record.
    return { ...targetFields(type, player), ...(player?.playerTrackId && { playerTrackId: player.playerTrackId }),
      ...(player?.trackId && player.artist && { savedArtist: player.artist }) };
  }
  function matchesTarget(type, input, player) {
    if (isQueueControl(type) && input?.playlistEpoch && !input.playlistId && player?.playlistId && !input.queueStartup) return false;
    return Object.entries(targetFields(type, input)).every(([key, value]) => player?.[key] === value);
  }
  const isVolumeAdjustment = type => volumeAdjustments.has(type);
  const isVolumeCommand = type => type === 'mute' || isVolumeAdjustment(type);
  // The content script can request explicit Play on startup. Only Toggle
  // is exposed to the Deck and popup as a play/pause input.
  const isPlaybackCommand = type => type === 'play' || transport.includes(type) || isQueueControl(type);
  const isBrowserCommand = type => type === 'open' || type === 'playlist' || playerCommands.has(type);
  const isLegacyCommand = type => legacyCommands.has(type);
  function isPopupCommand(type, amount) {
    if (type === 'volume_delta') return Number.isInteger(amount) && amount !== 0 && Math.abs(amount) <= 100;
    if (type === 'volume_set') return Number.isInteger(amount) && amount >= 0 && amount <= 100;
    return playerCommands.has(type);
  }
  const isStandaloneCommand = (type, amount) => standaloneCommands.has(type) && isPopupCommand(type, amount);

  // Both ends of the bridge check the same capabilities and receipts.
  // A read-only toggle can report membership but never a successful edit.
  const playlistModes = new Map([
    ['list', null], ['choose', null], ['save', null],
    ['play', 'playlistActions'], ['remove', 'playlistActions'],
    ['membership', 'playlistMembership'], ['toggle', 'guardedPlaylistToggle'],
  ]);
  const membershipResults = ['present', 'absent', 'duplicate', 'unknown'];
  const saveResults = ['saved', 'exists', 'requested'];
  const removeResults = ['removed', 'requested'];
  const edits = mode => mode === 'save' || mode === 'remove' || mode === 'toggle';
  // The Deck waits longer than the browser's dispatch deadline so that a
  // receipt can still arrive after the last permitted page interaction.
  const ordinaryTiming = Object.freeze({ dispatchMs: 4500, requestMs: 6000 });
  const temporaryReadTiming = Object.freeze({ dispatchMs: 8000, requestMs: 10000 });
  const editTiming = Object.freeze({ dispatchMs: 9000, requestMs: 11000 });
  function playlistTiming(playlist) {
    if (playlist?.mode === 'membership' && playlist.temporaryTab === true) return temporaryReadTiming;
    return edits(playlist?.mode) ? editTiming : ordinaryTiming;
  }
  // A receipt can update a display without establishing a toggle direction.
  // Partial and duplicate matches remain visible. A dispatch alone proves nothing.
  const definiteMembership = status => status === 'present' || status === 'absent';
  // A partial or duplicate match may update an icon, never the edit direction.
  const observedMembership = status => definiteMembership(status) || status === 'found' || status === 'duplicate';
  // A freshly loaded page can still contain the rows from before an
  // unconfirmed edit. Only a different observation can resolve that edit.
  function readStatus(status, before) {
    return observedMembership(status) && status !== before ? status : 'unknown';
  }
  function beforeEdit({ mode, expected }) {
    if (mode === 'save') return 'absent';
    if (mode === 'remove') return 'present';
    if (mode === 'toggle' && definiteMembership(expected)) return expected;
  }
  function membershipAfter(status, previous) {
    // A warning from Add says nothing about how many matches are present.
    if (status === 'exists' && (previous === 'found' || previous === 'duplicate')) return previous;
    if (status === 'saved' || status === 'exists') return 'present';
    if (status === 'removed') return 'absent';
    return observedMembership(status) ? status : 'unknown';
  }
  function validPlaylistResult({ mode, expected }, result) {
    const status = result?.status;
    switch (mode) {
      case 'list': return status === 'list' && Array.isArray(result.options);
      case 'choose': return status === 'choose';
      case 'play': return status === 'playing' || status === 'requested';
      case 'membership': return membershipResults.includes(status);
      case 'remove': return removeResults.includes(status);
      case 'save': return saveResults.includes(status);
      case 'toggle':
        if (status === 'unknown' || status === 'duplicate') return true;
        if (definiteMembership(status)) return status !== expected;
        if (expected === 'present') return removeResults.includes(status);
        return expected === 'absent' && saveResults.includes(status);
      default: return false;
    }
  }
  // The wire format numbers attempts from one. A completed attempt is
  // the index of the next delay. Never advance on interruption or reopen.
  const schedule = [2000, 5000].map((delay, index) => Object.freeze({ attempt: index + 1, delay }));
  // A save can already have reached Music by the time we get its receipt.
  // Move the first read forward without increasing the number of attempts.
  const firstSaveRead = Object.freeze({ attempt: 1, delay: 500 });
  const rechecks = Object.freeze({
    first: before => before === 'absent' ? firstSaveRead : schedule[0],
    lastAttempt: schedule.length,
    next(completed, status, before, elapsed = 0) {
      if (!completed || status !== 'unknown') return;
      const next = schedule[completed];
      if (!next || before !== 'absent') return next;
      // A slow list load can consume the entire interval. Leave a short
      // pause for Music to settle before the final independent read.
      return { ...next, delay: Math.max(500, next.delay - Math.max(0, elapsed)) };
    },
  });
  const playlistPolicy = Object.freeze({
    definiteMembership, observedMembership, readStatus, beforeEdit, membershipAfter,
    // Only a definite observation can give a toggle an edit direction.
    toggleExpectation: status => definiteMembership(status) ? status : 'unknown',
    rechecks, editGuardMs: 10000,
    membershipKey({ playerId, trackEpoch, videoId, id }) {
      return JSON.stringify([String(playerId), trackEpoch, videoId, id]);
    },
    // Only a dispatched edit can invalidate a prior observation. A failed
    // lookup or a request to play a list carries no membership update.
    validMembershipUpdate: status => observedMembership(status) || status === 'edit-uncertain',
    popupMembership: (result, previous) => result.partialMatch ? 'found' : membershipAfter(result.status, previous),
    // Queue IDs can be mixes. Preset destinations must be user playlists.
    validDestination: id => typeof id === 'string' && /^PL[\w-]{1,178}$/.test(id),
    validMode: mode => playlistModes.has(mode),
    validExpectation: expected => expected === 'unknown' || definiteMembership(expected),
    requiresDestination: mode => mode !== 'choose' && mode !== 'list',
    edits, timing: playlistTiming,
    supported(mode, channel) {
      const capability = playlistModes.get(mode);
      return Boolean(channel?.playlist && (capability === null || (capability && channel[capability])));
    },
    validResult: validPlaylistResult,
  });

  // Limits apply to dispatch on an existing player. Confirmation and cold
  // startup have independent deadlines.
  // Opening the playlist chooser also waits for Music to load the account's lists.
  function dispatchBudget({ type, playlist }) {
    if (type === 'playlist') return playlistTiming(playlist).dispatchMs;
    return isVolumeCommand(type) ? 1000 : 2000;
  }
  const canRestoreTab = type => transport.includes(type) || isVolumeCommand(type);
  // Only Open may choose a window for the user. A control needs a unique
  // candidate or affirmative evidence linking it to the captured player.
  function resolveTab(command, tabs, replacementId) {
    const { type, preferredTabId: id, pageId, playerKey, trackKey } = command;
    const direct = tabs.find(tab => tab.id === id);
    if (type === 'playlist' && command.playlist?.mode === 'play' && !tabs.length && id == null) return { create: true };
    if (type === 'open') return { tab: direct || tabs.find(tab => tab.active) || tabs[0] };
    if (isRatingCommand(type) && !trackKey) return { error: 'player-not-ready' };
    if (command.source === 'deck' && !playerKey && !trackKey && canRestoreTab(type)) {
      const sleeping = direct || tabs.find(tab => tab.id === replacementId);
      if (sleeping?.discarded) return { tab: sleeping, waking: true };
    }
    if (direct) return { tab: direct };
    // A tab can close before its final sync reaches the bridge. Only a Deck
    // transport or volume input can open an empty browser in that interval.
    if (!tabs.length && !command.restoredTab && command.source === 'deck' &&
        !playerKey && !trackKey && canRestoreTab(type)) return { create: true };
    if (pageId || command.restoredTab || playerKey || (Number.isInteger(id) && !command.startup)) {
      return { error: 'player-changed' };
    }
    if (tabs.length > 1) return { error: 'target-ambiguous' };
    return { tab: tabs[0] };
  }
  const ticks = () => globalThis.performance?.now?.() ?? Date.now();
  // Anchor the sender's deadline once at receipt, before any local queueing.
  // Each receiving process owns a different performance time origin.
  function receiveBudget(command) {
    const received = Date.now(), start = ticks();
    const remaining = Number.isFinite(command.remainingMs) ? command.remainingMs : Infinity;
    const limit = Number(command.expiresAt) || received + 30000;
    const sent = Math.max(received, limit - remaining);
    const issued = Number.isFinite(command.issuedAt) ? Math.min(received, command.issuedAt - (sent - received)) : received;
    const expiresAt = Math.min(limit, received + Math.min(remaining, 30000));
    function current() {
      if (Date.now() - received >= 30000) return expiresAt;
      return received + (ticks() - start);
    }
    function deadlines(dispatchBy, pageTicks) {
      const wall = Date.now();
      const offset = wall - current();
      // The document took its sample before this response arrived. Counting
      // the return trip twice is conservative and needs no shared origin.
      return { expiresAt: expiresAt + offset, dispatchBy: dispatchBy + offset,
        ...(Number.isFinite(pageTicks) && { pageClock: { wall, ticks: pageTicks } }) };
    }
    return { current, deadlines, issued, expiresAt };
  }
  const api = Object.freeze({ followsPlaylist, matchesLivePlayer, targetFields, savedTargetFields, matchesTarget, ticks, receiveBudget, dispatchBudget, canRestoreTab, resolveTab, isRatingCommand, isQueueControl, isVolumeAdjustment,
    playlistPolicy, isVolumeCommand, isPlaybackCommand, isBrowserCommand,
    isLegacyCommand, isPopupCommand, isStandaloneCommand });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckCommandPolicy = api;
})(globalThis);
