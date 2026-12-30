'use strict';
(function (root) {
  // A toggle always checks membership, including on profiles created
  // before playlistAutoCheck existed. A dormant background flag alone
  // never authorizes opening a tab.
  function playlistKeySettings(kind, settings) {
    const configured = Boolean(settings.playlistDestination?.id);
    const preset = kind === 'playlist' && configured;
    const remove = kind === 'playlistremove' && configured;
    const toggle = preset && settings.playlistToggle === true;
    const automatic = toggle || (preset && settings.playlistAutoCheck === true);
    const lookup = !automatic ? 'off' : settings.playlistBackgroundCheck === true ? 'temporary' : 'open';
    return { preset, remove, toggle, lookup };
  }

  const api = Object.freeze({ playlistKeySettings });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MusicDeckPlaylistSettings = api;
})(globalThis);
