// Maintainer-only DevTools snippet. Run in a separate Music tab with a
// paused track. Reloading or closing the tab discards the preview.
// This changes the rendered view only. It cannot request a different
// experiment allocation or supply missing server-side rating data.
(() => {
  if (window !== window.top || location.origin !== 'https://music.youtube.com') {
    throw Error('Use the top-level YouTube Music page.');
  }
  const views = [
    ['ytmusic-app', 'isMiniplayerEnabled'],
    ['ytmusic-app-layout', 'isWizMiniplayerEnabled'],
    ['ytmusic-player-page', 'isMiniplayerEnabled'],
  ].map(([selector, property]) => {
    const host = document.querySelector(selector);
    const view = host?.polymerController ?? host;
    if (typeof view?.[property] !== 'boolean') throw Error('Unsupported or incomplete Music layout.');
    return { view, property };
  });
  if (views.some(({ view, property }) => view[property])) throw Error('Miniplayer already enabled.');
  if (![-1, 2, 5].includes(document.querySelector('#movie_player')?.getPlayerState?.())) {
    throw Error('Prepare and pause a track first.');
  }
  for (const { view, property } of views) view[property] = true;
})();
