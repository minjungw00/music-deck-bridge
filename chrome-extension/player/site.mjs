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
