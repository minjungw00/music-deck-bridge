'use strict';
// Composition root in Chrome's isolated world. Every injection includes the manifest's module list.
(() => {
  // Reinjection returns the same isolated-world identity until the document changes.
  if (window.__MUSIC_DECK_BRIDGE_RUNNING__) return window.__MUSIC_DECK_BRIDGE_PAGE__;
  const pageId = window.__MUSIC_DECK_BRIDGE_PAGE__ = globalThis.crypto?.randomUUID?.();
  window.__MUSIC_DECK_BRIDGE_RUNNING__ = true;
  const chrome = globalThis.browser ?? globalThis.chrome;
  const metadata = MusicDeckContentMetadata.create({ document, window, location, navigator });
  MusicDeckContentRuntime.start({ chrome, document, events: globalThis, pageId,
    current: metadata.current, activeBar: metadata.activeBar,
    labelsChanged: metadata.labelsChanged, onQueueChange: metadata.onQueueChange,
    createCommands: options => MusicDeckContentCommands.create({ ...options, chrome, metadata }) });
  return pageId;
})();
