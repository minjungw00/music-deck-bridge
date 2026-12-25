'use strict';
const { monotonicNow } = require('../domain/clock.cjs');

const CONNECTION = new Set(['pairing-required', 'authorization-lost', 'extension-unavailable',
  'bridge-unavailable', 'invalid-protocol', 'protocol-incompatible']);
const PLAYBACK = new Set(['toggle', 'prev', 'next']);

function recoveryScope(command, amount, error) {
  if (error === 'site-access-required') return 'site-access';
  if (CONNECTION.has(error)) return 'connection';
  if (['receiver-unavailable', 'injection-unavailable'].includes(error)) return 'receiver';
  if (error === 'autoplay-blocked') return 'autoplay';
  if (command === 'volume_delta') return amount > 0 ? 'volumeup' : 'volumedown';
  return command;
}

function createDeckHistory({ now = monotonicNow } = {}) {
  let latest = null, serial = 0;
  function clear(id) {
    if (latest?.id === id) latest = null;
  }
  function forBrowser(browser) {
    // A bounded set of shared recovery flags lets related keys clear their own
    // warnings without retaining action instances or a list of past errors.
    const pending = new Map();
    let playback = null;
    function resolve(flag, id) {
      if (flag.id !== id || pending.get(flag.scope) !== flag) return;
      flag.recovered = true;
      pending.delete(flag.scope);
      if (latest?.id === id) latest.recovered = true;
    }
    function cancelPlaybackCheck() { playback = null; }
    return {
      reset() {
        if (latest?.browser === browser) latest = null;
        pending.clear();
        cancelPlaybackCheck();
      },
      cancelPlaybackCheck,
      confirmSiteAccess() {
        const flag = pending.get('site-access');
        if (flag) resolve(flag, flag.id);
      },
      fail(failure, amount) {
        const scope = recoveryScope(failure.command, amount, failure.error);
        if (scope === 'autoplay') cancelPlaybackCheck();
        latest = { ...failure, browser, id: ++serial, recovered: false };
        const flag = pending.get(scope) || { scope, recovered: false };
        flag.id = latest.id;
        pending.set(scope, flag);
        return flag;
      },
      begin(command, entry, deck, amount) {
        if (PLAYBACK.has(command)) cancelPlaybackCheck();
        if (!deck || !pending.size) return;
        // Capture each generation before dispatch. Late acknowledgements must
        // not resolve failures that occurred while the command was in flight.
        const scopes = ['connection', 'site-access', recoveryScope(command, amount)];
        if (command !== 'open') scopes.push('receiver');
        const matches = scopes.map(scope => pending.get(scope)).filter(Boolean).map(flag => [flag, flag.id]);
        let attempt;
        if (PLAYBACK.has(command) && pending.has('autoplay')) {
          const flag = pending.get('autoplay');
          attempt = playback = { flag, id: flag.id, tab: entry?.[0], page: entry?.[1].pageId };
        }
        return () => {
          for (const [flag, id] of matches) resolve(flag, id);
          if (attempt && playback === attempt) attempt.confirmedAt = now();
        };
      },
      observe(entry) {
        if (playback?.confirmedAt == null || !entry) return;
        const [tab, state] = entry;
        if (state.lastMediaSyncAt <= playback.confirmedAt) return;
        if (now() - playback.confirmedAt > 5000 || !state.playing ||
            (playback.tab != null && playback.tab !== tab) ||
            (playback.page && playback.page !== state.pageId)) {
          cancelPlaybackCheck();
          return;
        }
        // An unconfirmed playing frame can still be buffering. Bind a newly
        // opened player before waiting for its next report.
        playback.tab ??= tab;
        playback.page ??= state.pageId;
        if (state.playbackConfirmed) {
          resolve(playback.flag, playback.id);
          cancelPlaybackCheck();
        }
      },
    };
  }
  return { forBrowser, clear, get latest() { return latest; } };
}

module.exports = { createDeckHistory };
