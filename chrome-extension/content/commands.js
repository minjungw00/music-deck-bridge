'use strict';
(function (root) {
  const { normalizeTrackIdentity, trackKey } = root.MusicDeckTrackIdentity;
  const isQueueControl = type => type === 'repeat' || type === 'shuffle';
  const keyFor = state => trackKey(normalizeTrackIdentity(state));
  // MutationObserver delivers a whole batch after the site has already
  // selected Next. Only count a Dislike transition before the first title
  // or byline mutation, never a rating copied from the destination song.
  function dislikedBeforeSkip(records, renderer, previous) {
    const change = records.findIndex(record => record.type !== 'attributes');
    if (change < 1) return false;
    const ratings = records.filter(record => record.target === renderer && record.attributeName === 'like-status');
    const first = ratings[0];
    if (!first || first.oldValue !== previous || records.indexOf(first) >= change) return false;
    const value = ratings.length > 1 ? ratings[1].oldValue : renderer.getAttribute('like-status');
    return value === 'DISLIKE';
  }

  function createCommandExecutor({ chrome, document, metadata, isActive, scheduleSync }) {
    const { current, media, siteVolume, ratingControl } = metadata;
    let volumeCommands = Promise.resolve();
    async function command(message) {
      if (!message || typeof message.type !== 'string' || !isActive()) return { ok: false };
      const queueStartup = message.queueStartup === true && isQueueControl(message.type);
      const scopedTrack = message.playerKey || queueStartup ? current() : null;
      if (queueStartup && !scopedTrack.trackConfirmed) return { ok: false, retry: true };
      if (message.playerKey && keyFor(scopedTrack) !== message.playerKey) {
        scheduleSync(60);
        return { ok: false, reason: 'player-changed' };
      }
      const el = media();
      let result = { ok: false };
      switch (message.type) {
        case 'play':
        case 'toggle':
        case 'next':
        case 'prev':
        case 'repeat':
        case 'shuffle':
          result = await chrome.runtime.sendMessage({ type: 'player-playback', command: message.type,
            originTime: globalThis.performance?.timeOrigin, dispatchBy: message.dispatchBy, expiresAt: message.expiresAt, dispatchOnly: message.dispatchOnly === true,
            ...(queueStartup ? { queueStartup: true } : {}), ...(message.trace === true ? { trace: true } : {}) });
          result = result || { ok: false, reason: 'playback-unconfirmed' };
          break;
        case 'playback-result':
          result = await chrome.runtime.sendMessage({ type: 'player-playback-result', originTime: globalThis.performance?.timeOrigin, pending: message.pending });
          result = result || { ok: false, reason: 'playback-unconfirmed' };
          break;
        case 'like':
        case 'dislike': {
          const state = scopedTrack || current();
          if (!state.title) { result = { ok: false, retry: true }; break; }
          if (message.trackKey ? message.trackKey !== keyFor(state) : !message.allowCurrentTrack) break;
          const { button, renderer, disabled, diagnostic } = ratingControl(message.type);
          if (!button || disabled) {
            result = state.trackConfirmed && diagnostic.button === 'hidden'
              ? { ok: false, reason: 'player-not-ready', diagnostic } : { ok: false, retry: true, diagnostic };
            break;
          }
          const target = message.type.toUpperCase();
          const expected = state.rating === target ? 'INDIFFERENT' : target;
          const until = Math.min(message.expiresAt || Infinity, Date.now() + 1200);
          // Music may skip immediately after acknowledging Dislike. Latch the
          // first result on the original song before the next polling tick.
          const key = keyFor(state);
          let outcome;
          function observe(records = []) {
            if (outcome || !isActive()) return;
            const after = current();
            if (keyFor(after) !== key) {
              outcome = expected === 'DISLIKE' && dislikedBeforeSkip(records, renderer, state.rating)
                ? { ok: true } : { ok: false, reason: 'player-changed' };
            } else if (after.rating === expected && after.rating !== state.rating) outcome = { ok: true };
          }
          const observer = renderer && typeof MutationObserver !== 'undefined' ? new MutationObserver(observe) : null;
          try {
            observer?.observe(renderer, { subtree: true, attributeOldValue: true, attributeFilter: ['like-status', 'aria-pressed'] });
            if (observer && expected === 'DISLIKE') {
              const bar = renderer.closest('ytmusic-player-bar');
              for (const label of bar.querySelectorAll('.title, .byline')) {
                observer.observe(label, { subtree: true, childList: true, characterData: true });
              }
            }
            button.click();
            observe(observer?.takeRecords());
            while (!outcome && isActive() && Date.now() < until) {
              await new Promise(resolve => setTimeout(resolve, 60));
              observe();
            }
            result = outcome || { ok: false, reason: 'playback-unconfirmed', diagnostic };
          } finally { observer?.disconnect(); }
          break;
        }
        case 'mute':
        case 'volume_set':
        case 'volume_delta': {
          if (message.type !== 'mute' && !Number.isFinite(message.amount)) break;
          if (!el) { result = { ok: false, retry: true }; break; }
          if (message.type !== 'mute') {
            const diagnostic = {};
            const volume = siteVolume(undefined, diagnostic);
            if (el.readyState > 0 && ['hidden', 'disabled'].includes(diagnostic.button)) {
              result = { ok: false, reason: 'player-not-ready', diagnostic };
              break;
            }
            if (volume === null) { result = { ok: false, retry: true }; break; }
          }
          if (message.type === 'mute') {
            const { disabled, diagnostic } = metadata.muteControl();
            if (disabled) {
              result = diagnostic?.button === 'hidden' && el.readyState > 0
                ? { ok: false, reason: 'player-not-ready', diagnostic } : { ok: false, retry: true, diagnostic };
              break;
            }
          }
          const operation = volumeCommands.then(async () => {
            if (!isActive()) return { ok: false };
            if (Date.now() >= message.dispatchBy) return { ok: false, reason: 'command-timeout' };
            const response = await chrome.runtime.sendMessage({
              originTime: globalThis.performance?.timeOrigin, dispatchBy: message.dispatchBy,
              type: 'player-volume', command: message.type, amount: message.amount,
            });
            if (!response?.ok && Date.now() >= message.dispatchBy) return { ok: false, reason: 'command-timeout' };
            return { ok: response?.ok === true };
          }).catch(() => ({ ok: false }));
          volumeCommands = operation;
          result = await operation;
          break;
        }
      }
      scheduleSync(60);
      return result;
    }
    return command;
  }
  root.MusicDeckContentCommands = Object.freeze({ create: createCommandExecutor });
})(globalThis);
