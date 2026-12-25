'use strict';
// Composition root in Chrome's isolated world. Every injection includes the manifest's module list.
(() => {
  const metadata = MusicDeckContentMetadata.create({ document, window, location, navigator });
  if (!window.__MUSIC_DECK_BRIDGE_RUNNING__) {
    window.__MUSIC_DECK_BRIDGE_RUNNING__ = true;
    const pageId = window.__MUSIC_DECK_BRIDGE_PAGE__ = globalThis.crypto?.randomUUID?.();
    const chrome = globalThis.browser ?? globalThis.chrome;
    MusicDeckContentRuntime.start({ chrome, document, events: globalThis, pageId,
      current: metadata.current, activeBar: metadata.activeBar, onPlaylistChange: metadata.playlist.onChange,
      isVolumeSlider: metadata.isVolumeSlider,
      createCommands: options => MusicDeckContentCommands.create({ ...options, chrome, metadata }) });
  }
  // Bind the document and queue in the same task, before worker authorization
  // or message delivery can yield to another navigation.
  const { playlistEpoch } = metadata.playlist.current();
  return { pageId: window.__MUSIC_DECK_BRIDGE_PAGE__, firstEpoch: metadata.playlist.firstEpoch, playlistEpoch };
})();
