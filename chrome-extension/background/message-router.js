'use strict';
(function (root) {
  const { isQueueControl, isPlaybackCommand, isVolumeCommand, isRatingCommand } = root.MusicDeckCommandPolicy;
  function createMessageRouter({ chrome, client, pageControls, management, players, localPlayer, diagnostics }) {
    const { playerPlayback } = pageControls;
    const managementMethods = Object.freeze({ __proto__: null, pair: 'pair', check: 'check',
      'get-port': 'getPort', 'set-port': 'setPort', unpair: 'unpair', control: 'control', artwork: 'artwork' });
    function runPlayback(target, args, respond) {
      const phase = ['result', 'rating-result'].includes(args[0]) ? 'result' : 'dispatch';
      const failed = source => ({ ok: false, reason: 'playback-unconfirmed', diagnostic: { phase, source } });
      chrome.scripting.executeScript({ target, world: 'MAIN', func: playerPlayback, args })
        .then(results => respond(results[0]?.result || failed('missing-result')),
          () => respond(failed('script-execution')));
      return true;
    }
    function validCheckId(value) {
      return typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
    }
    function onMessage(msg, sender, respond) {
      const tabId = sender.tab?.id;
      const target = sender.documentId && globalThis.location?.protocol !== 'moz-extension:' ?
        { tabId, documentIds: [sender.documentId] } : { tabId, frameIds: [0] };
      const musicTab = sender.tab && sender.url?.startsWith('https://music.youtube.com/');
      const mainFrame = musicTab && Number.isInteger(tabId) && sender.frameId === 0;
      if (client.blocked() && !localPlayer?.controlling(tabId) && ['player-playback', 'player-playback-result', 'player-volume', 'player-rating', 'player-rating-result'].includes(msg?.type)) {
        respond({ ok: false, reason: 'protocol-incompatible' }); return false;
      }
      if (mainFrame && (msg?.type === 'player-rating' || msg?.type === 'player-rating-result')) {
        const trackId = root.MusicDeckTrackIdentity.normalizeTrackId(msg.trackId);
        const checking = msg.type === 'player-rating-result';
        if (!trackId || !isRatingCommand(msg.command) ||
            ![null, 'LIKE', 'DISLIKE', 'INDIFFERENT'].includes(msg.rating)) {
          respond({ ok: false }); return false;
        }
        const identity = { trackId, rating: msg.rating, apiOnly: msg.apiOnly === true };
        if (typeof msg.title === 'string') identity.title = msg.title.slice(0, 180);
        if (!checking && msg.checkId !== undefined) {
          if (!validCheckId(msg.checkId)) {
            respond({ ok: false, reason: 'player-changed' }); return false;
          }
          identity.checkId = msg.checkId;
        }
        return runPlayback(target, [checking ? 'rating-result' : msg.command, identity, false, false, false,
          checking ? null : msg.dispatchBy ?? null, msg.originTime ?? null], respond);
      }
      const savedId = msg?.savedTrackId;
      let selection;
      if (savedId != null) {
        if (!mainFrame || !root.MusicDeckTrackIdentity.normalizeTrackId(savedId) ||
            !validCheckId(msg.checkId) || typeof msg.title !== 'string' || !msg.title) {
          respond({ ok: false, reason: 'player-changed' }); return false;
        }
        selection = { trackId: savedId, title: msg.title.slice(0, 180), checkId: msg.checkId };
      }
      if (msg?.type === 'player-playback' && mainFrame) {
        if (!isPlaybackCommand(msg.command)) { respond({ ok: false }); return false; }
        const args = [msg.command, msg.expiresAt, msg.dispatchOnly === true,
          msg.queueStartup === true, msg.trace === true, msg.dispatchBy ?? null, msg.originTime ?? null];
        let playlistId = null;
        if (isQueueControl(msg.command) && msg.playlistId != null) {
          playlistId = root.MusicDeckTrackIdentity.normalizePlaylistId(msg.playlistId);
          if (!playlistId) { respond({ ok: false, reason: 'player-changed' }); return false; }
        }
        if (isQueueControl(msg.command) && !selection && msg.checkId !== undefined) {
          const id = root.MusicDeckTrackIdentity.normalizeTrackId(msg.queueTrackId);
          if (!validCheckId(msg.checkId) || (msg.queueTrackId != null && !id)) {
            respond({ ok: false, reason: 'player-changed' }); return false;
          }
          selection = { checkId: msg.checkId, queueTrackId: id };
        }
        if (playlistId || selection) args.push(false, playlistId);
        if (selection) args.push(selection);
        return runPlayback(target, args, respond);
      }
      if (msg?.type === 'player-playback-result' && mainFrame && Number.isSafeInteger(msg.pending) && msg.pending > 0) {
        return runPlayback(target, ['result', msg.pending, false, false, false, null, msg.originTime ?? null], respond);
      }
      if (msg?.type === 'player-volume' && mainFrame) {
        if (!isVolumeCommand(msg.command) ||
            (msg.command !== 'mute' && !Number.isFinite(msg.amount)) ||
            (msg.command === 'volume_set' && (!Number.isInteger(msg.amount) || msg.amount < 0 || msg.amount > 100))) {
          respond({ ok: false, error: 'Invalid volume command' });
          return false;
        }
        chrome.scripting.executeScript({
          target,
          world: 'MAIN',
          func: playerPlayback,
          args: [msg.command, msg.command === 'mute' ? 0 : msg.amount, false, false, false, msg.dispatchBy ?? null,
            msg.originTime ?? null, msg.moreVolume === true, ...(selection ? [null, selection] : [])],
        }).then(results => {
          const result = results[0]?.result;
          respond(result?.reason === 'player-changed' ? { ok: false, reason: result.reason } : { ok: result === true });
        })
          .catch(() => respond({ ok: false }));
        return true;
      }
      if (msg?.type === 'diagnostics' && !sender.tab) {
        respond({ ok: true, report: diagnostics() });
        return false;
      }
      const managementMethod = managementMethods[msg?.type];
      if (localPlayer && !sender.tab && ['player-status', 'local-control', 'saved-control', 'open-player'].includes(msg?.type)) {
        const operation = msg.type === 'player-status' ? () => localPlayer.check() :
          msg.type === 'open-player' ? () => localPlayer.open() :
            msg.type === 'saved-control' ? () => localPlayer.savedControl(msg) : () => localPlayer.control(msg);
        Promise.resolve().then(operation).then(respond).catch(() => respond({ ok: false, reason: 'player-unavailable' }));
        return true;
      }
      if (managementMethod && !sender.tab) {
        Promise.resolve().then(() => management[managementMethod](msg)).then(respond).catch(error => respond(client.failure(error)));
        return true;
      }
      if (['sync', 'listen'].includes(msg?.type) && musicTab) {
        players.synchronize(msg.type, msg.state, sender).then(respond).catch(() => respond({ paired: false, commands: [] }));
        return true;
      }
      respond({ ok: false, error: 'Forbidden message' });
      return false;
    }

    return { onMessage, onRemoved: players.onRemoved };
  }
  root.MusicDeckMessageRouter = Object.freeze({ create: createMessageRouter });
})(globalThis);
