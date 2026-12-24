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
  const isVolumeAdjustment = type => volumeAdjustments.has(type);
  const isVolumeCommand = type => type === 'mute' || isVolumeAdjustment(type);
  // The content script can request explicit Play on startup. Only Toggle
  // is exposed to the Deck and popup as a play/pause input.
  const isPlaybackCommand = type => type === 'play' || transport.includes(type) || isQueueControl(type);
  const isBrowserCommand = type => type === 'open' || playerCommands.has(type);
  const isLegacyCommand = type => legacyCommands.has(type);
  function isPopupCommand(type, amount) {
    if (type === 'volume_delta') return Number.isInteger(amount) && amount !== 0 && Math.abs(amount) <= 100;
    if (type === 'volume_set') return Number.isInteger(amount) && amount >= 0 && amount <= 100;
    return playerCommands.has(type);
  }
  const isStandaloneCommand = (type, amount) => standaloneCommands.has(type) && isPopupCommand(type, amount);

  // Limits apply to dispatch on an existing player. Confirmation and cold
  // startup have independent deadlines.
  const dispatchBudget = type => isVolumeCommand(type) ? 1000 : 2000;
  const canRestoreTab = type => transport.includes(type) || isVolumeCommand(type);
  // Only Open may choose a window for the user. A control needs a unique
  // candidate or affirmative evidence linking it to the captured player.
  function resolveTab(command, tabs, replacementId) {
    const { type, preferredTabId: id, pageId, playerKey, trackKey } = command;
    const direct = tabs.find(tab => tab.id === id);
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
  const api = Object.freeze({ dispatchBudget, canRestoreTab, resolveTab, isRatingCommand, isQueueControl, isVolumeAdjustment,
    isVolumeCommand, isPlaybackCommand, isBrowserCommand,
    isLegacyCommand, isPopupCommand, isStandaloneCommand });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckCommandPolicy = api;
})(globalThis);
