'use strict';
const { createPairing } = require('./pairing.cjs');
const { createDeckHistory } = require('./deck-history.cjs');

// Each browser has its own token, command channels, registry and artwork.
function createBrowserSessions({ storage, createRuntime, onTargetChange, testPin, now }) {
  const pairing = createPairing({ testPin, now });
  const saved = storage.readPairings();
  const { baseBrowser } = saved;
  let { pairings, selected } = saved;
  const runtimes = new Map();
  const history = createDeckHistory();

  function commit(next, browser) {
    // Commit selection and credentials together before changing the live sessions.
    storage.savePairings({ selected: browser, baseBrowser, pairings: next });
    pairings = next;
    selected = browser;
  }
  function runtime(browser) {
    if (!runtimes.has(browser)) {
      const track = browser === baseBrowser ? undefined : browser;
      const scoped = {
        readAuth: () => pairings.get(browser),
        saveAuth(auth) { commit(new Map(pairings).set(browser, auth), selected ?? browser); },
        removeAuth() {
          const next = new Map(pairings);
          next.delete(browser);
          commit(next, selected === browser ? next.keys().next().value : selected);
        },
        readLastTrack: () => storage.readLastTrack(track),
        saveLastTrack: record => storage.saveLastTrack(record, track),
      };
      runtimes.set(browser, createRuntime(scoped, history.forBrowser(browser)));
    }
    return runtimes.get(browser);
  }
  const current = () => runtime(selected ?? 'chrome');
  function switched(previous) {
    previous.commands.cancelDeck();
    previous.lastTrack.flush();
    onTargetChange();
  }
  for (const browser of pairings.keys()) runtime(browser);

  return {
    generatePin: pairing.generatePin,
    get pendingPin() { return pairing.snapshot; },
    get current() { return current(); },
    get recentDeckFailure() { return history.latest; },
    clearDeckFailure: history.clear,
    get all() { return runtimes.values(); },
    get targets() {
      return [...pairings.keys()].map(browser => ({ browser, online: runtime(browser).session.extensionOnline() }));
    },
    select(browser) {
      if (!pairings.has(browser)) return false;
      if (browser === selected) return true;
      const previous = current();
      commit(pairings, browser);
      switched(previous);
      return true;
    },
    pair(body, origin) {
      return pairing.redeem(body, origin, (browser, specified) => {
        // An automatically detected Chromium brand can be shared by multiple
        // browsers. Never replace a registration on that evidence alone.
        if (body.autoBrowser === true && !specified && pairings.has(browser)) {
          return { status: 409, data: { error: 'Browser already paired', errorCode: 'browser-conflict' } };
        }
        const previous = current();
        const target = runtime(browser);
        const result = target.session.acceptPair(body, origin, browser);
        if (result.status === 200) {
          // A status check before the new Chromium profile paired may have
          // reported an empty token under the existing browser's origin.
          for (const auth of pairings.values()) {
            if (auth.origin === origin) runtime(auth.browser).session.clearMissingCredentials();
          }
          if (target === current()) switched(previous);
        }
        return result;
      });
    },
    unpair(target) {
      const active = target === current();
      target.session.unpair();
      pairing.clear();
      if (active) switched(target);
    },
    authenticate(body, origin) {
      // Store-installed Chromium extensions can share the same origin and tab IDs.
      for (const browser of pairings.keys()) {
        const target = runtime(browser);
        if (target.session.authorized(body, origin)) return target;
      }
    },
    missingCredentials(origin) {
      const matches = [...pairings.values()].filter(auth => auth.origin === origin);
      if (matches.length === 1) runtime(matches[0].browser).session.missingCredentials(origin);
    },
    notifyPortChange() {
      for (const target of runtimes.values()) target.commands.notifyPortChange();
    },
  };
}

module.exports = { createBrowserSessions };
