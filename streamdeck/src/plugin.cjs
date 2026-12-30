'use strict';
// Composition root. Stream Deck runs the bundled entry point on Node.js 24.
const { createFileStore } = require('./adapters/file-store.cjs');
const { createHttpBridge } = require('./adapters/http-bridge.cjs');
const { createDeckAdapter } = require('./adapters/streamdeck.cjs');
const { createCoverStore } = require('./adapters/cover-store.cjs');
const { createCommandService } = require('./application/command-service.cjs');
const { createBrowserSessions } = require('./application/browser-sessions.cjs');
const { createSessionCoordinator } = require('./application/session-coordinator.cjs');
const { createPlayerRegistry } = require('./application/player-registry.cjs');
const { createPortService } = require('./application/port-service.cjs');
const { createDeckController } = require('./application/deck-controller.cjs');
const { createLastTrack } = require('./application/last-track.cjs');
const { createPaintScheduler } = require('./presentation/paint-scheduler.cjs');
const { createRenderer, needsMarquee, translate, MARQUEE_STEP_MS } = require('./presentation/renderer.cjs');
const { actionName } = require('./domain/actions.cjs');
const { launchBrowser, openExtensionStore } = require('./launch-browser.cjs');
const { fitDialArtwork } = require('./dial-artwork.cjs');
const { keyTextBackground } = require('./key-background.cjs');
const { volumeKeyImage } = require('./volume-key-image.cjs');
const version = require('../../package.json').version;
const isTest = process.env.MUSIC_DECK_BRIDGE_DEV_TEST === '1';

const displayed = new Map();
let marqueeTimer, refreshTimer, stopping = false;
const paint = createPaintScheduler(() => {
  for (const { lastTrack, session, players } of browsers.all) {
    if (lastTrack.hasPending && (!session.extensionOnline() || !players.selected())) lastTrack.flush();
  }
  controller.refreshPlaylists();
  renderer.paint();
});
const drawSoon = paint.request;
function log(message) {
  console.log('[Music Deck Bridge]', message);
  deck.writeLog(message);
}

const storage = createFileStore({ testPort: isTest ? process.env.MUSIC_DECK_BRIDGE_TEST_PORT : undefined });
function createRuntime(storage, history) {
  const lastTrack = createLastTrack({ storage, onChange: drawSoon,
    onError: () => log('Unable to update the saved last track.') });
  const players = createPlayerRegistry({ onChange: drawSoon, onControlChange: paint.controls, onObserved: entry => {
    history.observe(entry);
    // A fresh 0/100 snapshot can confirm a bounded volume input without changing
    // the registry's display signature. Wake only keys waiting for that snapshot.
    if ([...displayed.values()].some(item => item.volumeFeedback?.awaitingSnapshot())) paint.controls();
    const state = entry?.[1];
    if (state?.title) {
      const image = covers.image(state.cover);
      lastTrack.observe(state, image);
      if (state.cover && !image) void covers.load(state.cover, state.coverFallback);
    }
  } });
  const commands = createCommandService({ selectedEntry: players.selected, savedTrack: () => lastTrack.snapshot, log, history,
    tracePlayback: version.endsWith('-dev'),
    getSession: () => session.access, launch: isTest ? async () => {} : launchBrowser });
  const covers = createCoverStore({ selectedSource: () => players.selected()?.[1].cover,
    onChange: drawSoon, onLoaded: lastTrack.observeArtwork });
  const session = createSessionCoordinator({ storage, commands, players, covers, lastTrack, version, onChange: drawSoon });
  return { session, players, commands, covers, lastTrack };
}
const browsers = createBrowserSessions({ storage, createRuntime,
  testPin: isTest ? process.env.MUSIC_DECK_BRIDGE_TEST_PIN : undefined,
  onTargetChange() {
    for (const item of displayed.values()) {
      delete item.volumeFeedback;
      delete item.membership;
    }
    drawSoon();
  } });
const deck = createDeckAdapter({ onEvent: event => controller.handle(event),
  onConnected: drawSoon, onDisconnected: shutdown, log, isTest });
const transport = createHttpBridge({ browsers, version, isTest,
  playlistKeys: () => controller.playlistKeys(), observeMembership: update => controller.observeMembership(update),
  getPorts: () => ports, onDeckEvent: event => controller.handle(event) });
const ports = createPortService({ initialPort: storage.readPort(), savePort: storage.savePort,
  bindPort: transport.bind, notifyPortChange: browsers.notifyPortChange, log });
const controller = createDeckController({ displayed, browsers, ports,
  openStore: isTest ? browser => openExtensionStore(browser, { env: {} }) : openExtensionStore,
  output: deck, onChange: drawSoon, version });
const selectedDisplayEntry = () => {
  const { lastTrack, session, players } = browsers.current;
  return lastTrack.snapshot && !session.extensionOnline() ? null : players.selected();
};
const renderer = createRenderer({ displayed, covers: {
    image: source => browsers.current.covers.image(source),
    load: (source, fallback) => browsers.current.covers.load(source, fallback),
  }, actionName,
  selectedEntry: selectedDisplayEntry,
  lastTrack: () => browsers.current.lastTrack.snapshot, repeatAvailable: () => !browsers.current.commands.repeatError,
  shuffleAvailable: () => !browsers.current.commands.shuffleError,
  online: () => deck.online, tr: key => translate(deck.locale, key), fitDialArtwork, keyTextBackground, volumeKeyImage,
  output: {
    sendStream: deck.send,
    setTitle: (context, title) => deck.send({ event: 'setTitle', context, payload: { title } }),
    setImage: (context, image) => deck.send({ event: 'setImage', context, payload: image ? { image } : {} }),
    setFeedback: (context, payload) => deck.send({ event: 'setFeedback', context, payload }),
  } });

function shutdown() {
  if (stopping) return;
  stopping = true;
  paint.stop();
  clearInterval(marqueeTimer);
  clearInterval(refreshTimer);
  for (const { commands, lastTrack } of browsers.all) {
    commands.shutdown();
    lastTrack.flush();
  }
  void ports.close();
  // Do not let an in-flight artwork download outlive the host indefinitely.
  setTimeout(() => process.exit(process.exitCode ?? 0), 1000).unref();
}

try {
  if (isTest) browsers.generatePin();
  void ports.start();
  marqueeTimer = setInterval(() => {
    if (needsMarquee(displayed, actionName)) drawSoon();
  }, MARQUEE_STEP_MS);
  marqueeTimer.unref();
  // Refresh displays as inactive player leases expire.
  refreshTimer = setInterval(() => { if (displayed.size || [...browsers.all].some(target => target.lastTrack.hasPending)) drawSoon(); }, 2000).unref();
  deck.connect();
} catch (error) { log(`Startup failure: ${error.stack}`); process.exitCode = 1; shutdown(); }
