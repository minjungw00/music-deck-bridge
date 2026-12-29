'use strict';
(function (root) {
  const { isQueueControl, isPlaybackCommand, isVolumeCommand, isRatingCommand } = root.MusicDeckCommandPolicy;
  function createMessageRouter({ chrome, client, pageControls, management, players, localPlayer, diagnostics }) {
    const { playerPlayback } = pageControls;
    const managementMethods = Object.freeze({ __proto__: null, pair: 'pair', check: 'check',
      'get-port': 'getPort', 'set-port': 'setPort', unpair: 'unpair', control: 'control', artwork: 'artwork' });
    function inject(target, request) {
      return chrome.scripting.executeScript({ target, world: 'MAIN', func: playerPlayback, args: [request] });
    }
    function runPlayback(target, request, respond) {
      const phase = ['result', 'rating-result'].includes(request.type) ? 'result' : 'dispatch';
      const failed = source => ({ ok: false, reason: 'playback-unconfirmed', diagnostic: { phase, source } });
      inject(target, request)
        .then(results => respond(results[0]?.result || failed('missing-result')),
          () => respond(failed('script-execution')));
      return true;
    }
    function validCheckId(value) {
      return typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
    }

    function pageTiming({ pageClock, originTime }) {
      if (!Number.isFinite(originTime) || !Number.isFinite(pageClock?.wall) ||
          !Number.isFinite(pageClock.ticks)) return {};
      return { pageClock: { wall: pageClock.wall, ticks: pageClock.ticks } };
    }

    function handleRating(target, msg, respond) {
      const trackId = root.MusicDeckTrackIdentity.normalizeTrackId(msg.trackId);
      const checking = msg.type === 'player-rating-result';
      if (!trackId || !isRatingCommand(msg.command) ||
          ![null, 'LIKE', 'DISLIKE', 'INDIFFERENT'].includes(msg.rating)) {
        respond({ ok: false }); return false;
      }
      const identity = { trackId, rating: msg.rating, apiOnly: msg.apiOnly === true };
      if (checking && msg.verifyDislike === true && msg.command === 'dislike' &&
          ['LIKE', 'INDIFFERENT'].includes(msg.rating)) {
        identity.verifyDislike = true;
        if (msg.ratingId !== undefined) {
          identity.ratingId = root.MusicDeckTrackIdentity.normalizeTrackId(msg.ratingId);
          if (!identity.ratingId) return forbidden(respond);
        }
      }
      if (typeof msg.title === 'string') identity.title = msg.title.slice(0, 180);
      if (!checking && msg.checkId !== undefined) {
        if (!validCheckId(msg.checkId)) {
          respond({ ok: false, reason: 'player-changed' }); return false;
        }
        identity.checkId = msg.checkId;
      }
      return runPlayback(target, { type: checking ? 'rating-result' : msg.command, identity, ...pageTiming(msg),
        dispatchBy: checking ? null : msg.dispatchBy ?? null, originTime: msg.originTime ?? null }, respond);
    }

    function handlePlayback(target, msg, respond, selection) {
      if (!isPlaybackCommand(msg.command)) { respond({ ok: false }); return false; }
      const request = { type: msg.command, ...pageTiming(msg), expiresAt: msg.expiresAt ?? null,
        dispatchBy: msg.dispatchBy ?? null, originTime: msg.originTime ?? null };
      if (isQueueControl(msg.command)) {
        request.queueStartup = msg.queueStartup === true;
        if (msg.playlistId != null) {
          request.playlistId = root.MusicDeckTrackIdentity.normalizePlaylistId(msg.playlistId);
          if (!request.playlistId) { respond({ ok: false, reason: 'player-changed' }); return false; }
        }
        if (!selection && msg.checkId !== undefined) {
          const id = root.MusicDeckTrackIdentity.normalizeTrackId(msg.queueTrackId);
          if (!validCheckId(msg.checkId) || (msg.queueTrackId != null && !id)) {
            respond({ ok: false, reason: 'player-changed' }); return false;
          }
          selection = { checkId: msg.checkId, queueTrackId: id };
        }
      } else {
        request.dispatchOnly = msg.dispatchOnly === true;
        request.trace = msg.trace === true;
      }
      if (selection) request.selection = selection;
      return runPlayback(target, request, respond);
    }

    function handleVolume(target, msg, respond, selection) {
      if (!isVolumeCommand(msg.command) ||
          (msg.command !== 'mute' && !Number.isFinite(msg.amount)) ||
          (msg.command === 'volume_set' && (!Number.isInteger(msg.amount) || msg.amount < 0 || msg.amount > 100))) {
        respond({ ok: false, error: 'Invalid volume command' });
        return false;
      }
      const request = { type: msg.command, ...pageTiming(msg), amount: msg.command === 'mute' ? 0 : msg.amount,
        dispatchBy: msg.dispatchBy ?? null, originTime: msg.originTime ?? null, moreVolume: msg.moreVolume === true };
      if (msg.command === 'mute' && typeof msg.initialMuted === 'boolean') request.initialMuted = msg.initialMuted;
      if (validCheckId(msg.volumeWaitId)) request.volumeWaitId = msg.volumeWaitId;
      if (msg.trace === true) request.trace = true;
      if (selection) request.selection = selection;
      inject(target, request).then(results => respond(results[0]?.result ?? { ok: false }))
        .catch(() => respond({ ok: false }));
      return true;
    }

    function forbidden(respond) {
      respond({ ok: false, error: 'Forbidden message' });
      return false;
    }

    const localActions = new Map([
      ['player-status', () => localPlayer.check()],
      ['open-player', () => localPlayer.open()],
      ['saved-control', msg => localPlayer.savedControl(msg)],
      ['local-control', msg => localPlayer.control(msg)],
      ['popup-playlist', msg => localPlayer.playlist(msg)],
    ]);
    function handlePopup(msg, respond) {
      if (msg?.type === 'diagnostics') {
        diagnostics(msg.playerId).then(report => respond({ ok: true, report }), () => respond({ ok: false }));
        return true;
      }
      const action = localActions.get(msg?.type);
      if (localPlayer && action) {
        Promise.resolve().then(() => action(msg)).then(respond).catch(() => respond({ ok: false, reason: 'player-unavailable' }));
        return true;
      }
      const method = managementMethods[msg?.type];
      if (!method) return forbidden(respond);
      Promise.resolve().then(() => management[method](msg)).then(respond).catch(error => respond(client.failure(error)));
      return true;
    }

    function handleResult(target, msg, respond) {
      if (!Number.isSafeInteger(msg.pending) || msg.pending <= 0) return forbidden(respond);
      return runPlayback(target, { type: 'result', receipt: msg.pending, originTime: msg.originTime ?? null }, respond);
    }
    const playerActions = new Map([
      ['player-playback', handlePlayback],
      ['player-playback-result', handleResult],
      ['player-volume', handleVolume],
      ['player-rating', handleRating],
      ['player-rating-result', handleRating],
    ]);
    function onMessage(msg, sender, respond) {
      const tabId = sender.tab?.id;
      const musicTab = sender.tab && sender.url?.startsWith('https://music.youtube.com/');
      const mainFrame = musicTab && Number.isInteger(tabId) && sender.frameId === 0;
      const type = msg?.type;
      const action = playerActions.get(type);
      if (action && client.blocked() && !localPlayer?.controlling(tabId)) {
        respond({ ok: false, reason: 'protocol-incompatible' }); return false;
      }
      // Ratings carry their own identity, independent of saved playback.
      const savedId = msg?.savedTrackId;
      let selection;
      if (savedId != null && (!mainFrame || action !== handleRating)) {
        if (!mainFrame || !root.MusicDeckTrackIdentity.normalizeTrackId(savedId) ||
            !validCheckId(msg.checkId) || typeof msg.title !== 'string' || !msg.title) {
          respond({ ok: false, reason: 'player-changed' }); return false;
        }
        selection = { trackId: savedId, title: msg.title.slice(0, 180), checkId: msg.checkId };
      }
      if (!sender.tab) return handlePopup(msg, respond);
      if (!musicTab) return forbidden(respond);
      if (type === 'sync' || type === 'listen') {
        players.synchronize(type, msg.state, sender).then(respond).catch(() => respond({ paired: false, commands: [] }));
        return true;
      }
      if (!mainFrame || !action) return forbidden(respond);

      const target = sender.documentId && globalThis.location?.protocol !== 'moz-extension:' ?
        { tabId, documentIds: [sender.documentId] } : { tabId, frameIds: [0] };
      return action(target, msg, respond, selection);
    }

    return { onMessage, onRemoved: players.onRemoved };
  }
  root.MusicDeckMessageRouter = Object.freeze({ create: createMessageRouter });
})(globalThis);
