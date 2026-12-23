'use strict';

const CONNECTION = new Set(['pairing-required', 'authorization-lost', 'extension-unavailable',
  'bridge-unavailable', 'invalid-protocol', 'protocol-incompatible']);
const PLAYBACK = new Set(['toggle', 'prev', 'next']);

function createDeckHistory({ now = Date.now } = {}) {
  let latest = null, serial = 0, playback = null;
  function clear(id) {
    if (latest && latest.id === id) {
      latest = null;
      playback = null;
    }
  }
  function forBrowser(browser) {
    function reset() {
      if (latest?.browser === browser) clear(latest.id);
    }
    function cancelPlaybackCheck() {
      if (playback?.browser === browser) playback = null;
    }
    return {
      reset, cancelPlaybackCheck,
      fail(failure) {
        playback = null;
        latest = { ...failure, browser, id: ++serial, recovered: false };
      },
      // Capture the existing record at input, so an older success cannot
      // resolve a more recent failure even when acknowledgements arrive late.
      begin(command, entry, deck) {
        if (PLAYBACK.has(command)) cancelPlaybackCheck();
        const record = latest;
        if (!deck || !record || record.recovered || record.browser !== browser) return;
        if (record.error === 'autoplay-blocked') {
          if (!PLAYBACK.has(command)) return;
          const attempt = playback = { browser, tab: entry?.[0], page: entry?.[1].pageId };
          return () => {
            if (playback === attempt) attempt.confirmedAt = now();
          };
        }
        // Opening a tab reaches the extension without testing its page receiver.
        const receiver = ['receiver-unavailable', 'injection-unavailable'].includes(record.error);
        const matches = receiver ? command !== 'open' : CONNECTION.has(record.error) || record.command === command;
        if (!matches) return;
        return () => { if (latest === record) record.recovered = true; };
      },
      observe(entry) {
        if (playback?.browser !== browser || playback.confirmedAt == null || !entry) return;
        const [tab, state] = entry;
        // Toggle also acknowledges Pause. Use only the first fresh player
        // report after the ACK, never a cached frame or a later manual Play.
        if (state.lastMediaSyncAt <= playback.confirmedAt) return;
        if (now() - playback.confirmedAt <= 5000 &&
            (playback.tab == null || playback.tab === tab) &&
            (!playback.page || playback.page === state.pageId) &&
            state.playing && state.playbackConfirmed) latest.recovered = true;
        playback = null;
      },
    };
  }
  return { forBrowser, clear, get latest() { return latest; } };
}

module.exports = { createDeckHistory };
