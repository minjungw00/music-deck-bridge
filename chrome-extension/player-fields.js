'use strict';
// Shared by the worker's last-track cache and the bundled Stream Deck plugin.
(function (root) {
  function normalizeVolume(volume) {
    return Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : null;
  }
  function normalizePlayerControls(state) {
    return {
      rating: ['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(state.rating) ? state.rating : null,
      repeatMode: ['NONE', 'ALL', 'ONE'].includes(state.repeatMode) ? state.repeatMode : null,
      shuffleEnabled: typeof state.shuffleEnabled === 'boolean' ? state.shuffleEnabled : null,
    };
  }

  // Progress and artwork can refresh independently of the interactive controls.
  function controlSignature(state) {
    return JSON.stringify([state.playing, state.muted, state.volume, state.rating, state.repeatMode, state.shuffleEnabled]);
  }
  const api = Object.freeze({ normalizeVolume, normalizePlayerControls, controlSignature });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckPlayerFields = api;
})(globalThis);
