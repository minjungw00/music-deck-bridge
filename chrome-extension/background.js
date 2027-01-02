'use strict';
// Classic MV3 composition root. The modules expose factories without starting work on import.
if (typeof importScripts === 'function') importScripts('protocol.js', 'artwork-policy.js', 'command-policy.js', 'track-identity.js', 'player-priority.js', 'player-fields.js',
  'background/bridge-client.js', 'background/command-diagnostics.js', 'background/tab-commands.js',
  'background/playlist-sync.js', 'background/playlist-window.js', 'background/playlist-selection.js', 'background/playlist-tabs.js',
  'background/popup-membership.js', 'background/playlist-commands.js', 'background/browser-channel.js',
  'background/track-memory.js', 'background/page-controls.js', 'background/last-player.js', 'background/local-player.js', 'background/management-service.js',
  'background/player-sync-service.js', 'background/message-router.js');

const isFirefox = globalThis.location?.protocol === 'moz-extension:';
const extensionApi = isFirefox ? globalThis.browser : chrome;
const privateStorage = isFirefox ? MusicDeckFirefoxStorage.create(indexedDB) : null;
const bridgeClient = MusicDeckBridgeClient.create({ chrome: extensionApi, protocol: MusicDeckProtocol, privateStorage,
  fetch: (...args) => fetch(...args) });
const contentScripts = extensionApi.runtime.getManifest().content_scripts[0].js;
const lastPlayer = MusicDeckLastPlayer.create({ storage: privateStorage || extensionApi.storage.local,
  scripting: extensionApi.scripting, tabs: extensionApi.tabs, session: extensionApi.storage.session,
  ready: bridgeClient.storageReady });
const playlistSync = MusicDeckPlaylistSync.create(bridgeClient, update => playlistCommands.observe?.(update));
const playlistCommands = MusicDeckPlaylistCommands.create(extensionApi, playlistSync.publish);
const tabCommands = MusicDeckTabCommands.create({ chrome: extensionApi, contentScripts, lastPlayer,
  runPlaylist: playlistCommands.execute, blocked: bridgeClient.blocked });
const browserChannel = MusicDeckBrowserChannel.create({ chrome: extensionApi, client: bridgeClient, tabCommands });
const localCommands = MusicDeckTabCommands.create({ chrome: extensionApi, contentScripts,
  runPlaylist: playlistCommands.executePopup });
const localPlayer = MusicDeckLocalPlayer.create({ chrome: extensionApi, pageControls: MusicDeckPageControls, lastPlayer,
  tabCommands: localCommands });
const management = MusicDeckManagementService.create({ client: bridgeClient, browserChannel, lastPlayer,
  hasMusicAccess: () => MusicDeckTabCommands.hasMusicAccess(extensionApi),
  translate: key => extensionApi.i18n?.getMessage?.(key) || '' });
const players = MusicDeckPlayerSyncService.create({ chrome: extensionApi, client: bridgeClient,
  browserChannel, pageControls: MusicDeckPageControls, lastPlayer, playlistSync,
  temporarySelection: playlistCommands.temporarySelection,
  readOpenList: playlistCommands.readOpenList });
const router = MusicDeckMessageRouter.create({ chrome: extensionApi, client: bridgeClient,
  pageControls: MusicDeckPageControls, management, players, localPlayer,
  diagnostics: async playerId => {
    const manifest = extensionApi.runtime.getManifest();
    const report = failure => {
      if (!failure) return null;
      const { observedAt, ...fields } = failure;
      return { ...fields, ageSeconds: Math.max(0, Math.floor((Date.now() - observedAt) / 1000)) };
    };
    const agent = globalThis.navigator?.userAgent || '';
    const [music, bridge] = await Promise.all([
      MusicDeckTabCommands.hasMusicAccess(extensionApi), bridgeClient.hasBridgeAccess(),
    ]);
    return { extension: globalThis.MusicDeckBuildVersion || manifest.version_name || manifest.version,
      engine: isFirefox ? 'Firefox' : 'Chromium', engineMajor: Number(agent.match(/(?:Chrome|Firefox)\/(\d+)/)?.[1]) || null,
      protocolVersion: bridgeClient.compatibility?.negotiatedProtocolVersion ?? null,
      hostPermissions: { music, bridge },
      currentPlayer: music ? await MusicDeckCommandDiagnostics.inspect(extensionApi, playerId) : null,
      bridge: report(tabCommands.lastFailure), standalone: report(localCommands.lastFailure) };
  } });
extensionApi.runtime.onMessage.addListener(router.onMessage);
function retireTab(tabId) {
  tabCommands.invalidate(tabId);
  localCommands.invalidate(tabId);
  router.onRemoved(tabId);
}
extensionApi.tabs?.onRemoved?.addListener(retireTab);
extensionApi.tabs?.onUpdated?.addListener((id, change) => {
  tabCommands.onUpdated(id, change);
  localCommands.onUpdated(id, change);
});
extensionApi.tabs?.onReplaced?.addListener((added, removed) => {
  tabCommands.onReplaced(added, removed);
  retireTab(removed);
});

// Named operations are also used by the real MV3 integration fixture.
const { post, pairedToken, configuredPort, setLocalPort } = bridgeClient;
const startBrowserListener = browserChannel.start;
const performBrowserCommand = tabCommands.perform;

// Reinject into existing YouTube Music tabs after an extension update or Chrome startup.
// A manifest content_script only runs on NEW document loads; already-open PWA windows
// otherwise keep an invalidated extension context until manually refreshed.
async function ensureMusicScripts() {
  try {
    const tabs = await MusicDeckTabCommands.musicTabs(extensionApi);
    if (!tabs) return;
    for (const tab of tabs) {
      if (!Number.isInteger(tab.id) || tab.discarded) continue;
      try {
        await extensionApi.scripting.executeScript({ target: { tabId: tab.id }, files: contentScripts, world: 'ISOLATED' });
      } catch { /* Permissions, navigation or a sleeping PWA can prevent reinjection. */ }
    }
  } catch { /* Chrome restarting or the extension host unavailable. */ }
}
function refreshMusicAccess() {
  void browserChannel.refreshAccess().catch(() => {});
  void ensureMusicScripts();
}
extensionApi.permissions?.onAdded?.addListener(refreshMusicAccess);
extensionApi.permissions?.onRemoved?.addListener(refreshMusicAccess);
function maintainConnection() {
  void extensionApi.alarms.create('pwa-check', { periodInMinutes: 1 });
  void ensureMusicScripts();
  void browserChannel.start();
}
extensionApi.runtime.onInstalled.addListener(maintainConnection);
extensionApi.runtime.onStartup.addListener(maintainConnection);
extensionApi.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === 'pwa-check') {
    void ensureMusicScripts();
    void browserChannel.start();
  }
});
// Listen even when no YouTube Music content script exists.
void browserChannel.start();
