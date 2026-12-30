// MAIN only. Resolve the Music controller from the player that owns this
// document's media. Never cache a site object across renders or injections.
export function siteController(api, media) {
  try {
    const host = api?.closest?.('ytmusic-player');
    const owner = host?.polymerController || host;
    if (!owner?.playerApi || !api.contains(media) || document.querySelectorAll('#movie_player').length !== 1) return;
    const matches = Object.keys(owner)
      .filter(key => /^(?:JSC\$\d+_)?playerController$/.test(key))
      .map(key => owner[key])
      .filter(item => item?.playerApi === owner.playerApi);
    if (matches.length !== 1) return;
    const controller = matches[0];
    if (owner.store && owner.store !== controller.store) return;
    const state = owner.store?.getState?.();
    return { controller, state };
  } catch { /* An incomplete component supplies no alternative route. */ }
}

// A queue object can survive changes to the immutable store snapshot.
// Remember the owners, then read the current snapshot on each observation.
export function siteQueue(api, media) {
  const site = siteController(api, media);
  const controller = site?.controller;
  const queue = controller?.queue;
  if (!queue || !controller.store || queue.store !== controller.store || !site.state?.queue) return;
  return { controller, queue, modes: site.state.queue };
}

export function queueRow(item) {
  return item?.playlistPanelVideoRenderer ?? item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
}

export function queueMode(command, modes) {
  if (command === 'repeat') {
    if (['NONE', 'ALL', 'ONE'].includes(modes?.repeatMode)) return modes.repeatMode;
  } else if (typeof modes?.shuffleEnabled === 'boolean') return modes.shuffleEnabled;
}
