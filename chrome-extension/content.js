'use strict';
// Keep the reader and its playlist history local to the isolated document.
(() => {
  if (!window.__MUSIC_DECK_BRIDGE_RUNNING__) {
    const metadata = MusicDeckContentMetadata.create({ document, window, location, navigator });
    window.__MUSIC_DECK_BRIDGE_RUNNING__ = true;
    const pageId = window.__MUSIC_DECK_BRIDGE_PAGE__ = globalThis.crypto?.randomUUID?.();
    const chrome = globalThis.browser ?? globalThis.chrome;
    MusicDeckContentRuntime.start({ chrome, document, events: globalThis, pageId,
      current: metadata.current, activeBar: metadata.activeBar, onPlaylistChange: metadata.playlist.onChange,
      isVolumeSlider: metadata.isVolumeSlider,
      createCommands: options => MusicDeckContentCommands.create({ ...options, chrome, metadata }) });
    // Re-read the queue on every command, even if no navigation event fired.
    window.__MUSIC_DECK_BRIDGE_BIND__ = () => {
      const { playlistEpoch } = metadata.playlist.current();
      return { pageId, pageTicks: globalThis.performance?.now?.(), firstEpoch: metadata.playlist.firstEpoch, playlistEpoch };
    };
  }
  return window.__MUSIC_DECK_BRIDGE_BIND__?.();
})();
