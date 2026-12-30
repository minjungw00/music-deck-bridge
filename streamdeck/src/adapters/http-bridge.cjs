'use strict';
const http = require('node:http');
const protocol = require('../../../chrome-extension/protocol.js');
const { matchesLivePlayer, isPopupCommand, isRatingCommand, isVolumeAdjustment } = require('../../../chrome-extension/command-policy.js');
const { normalizeTrackId } = require('../../../chrome-extension/track-identity.js');
const { validOrigin } = require('../domain/credentials.cjs');
const { playerFreshness, trackKey } = require('../domain/player-state.cjs');
const LOCALHOST = '127.0.0.1';

function createHttpBridge({ browsers, getPorts, onDeckEvent, playlistKeys, observeMembership, version, isTest = false }) {
  function sendHttp(res, status, data, origin) {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (validOrigin(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
      headers['Access-Control-Allow-Headers'] = 'Content-Type';
      headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
    }
    res.writeHead(status, headers);
    res.end(JSON.stringify(validOrigin(origin) && data && typeof data === 'object' ?
      { ...data, pluginVersion: version, ...protocol.descriptor,
        ...((status >= 200 && status < 300) || status === 409 ? { serverPort: getPorts().port } : {}) } : data));
  }
  function getBody(req) {
    return new Promise((resolve, reject) => {
      const parts = []; let total = 0;
      req.on('data', chunk => {
        total += chunk.length;
        if (total > 16000) { reject(new Error('Request too large')); req.destroy(); return; }
        parts.push(chunk);
      });
      req.on('end', () => {
        try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); }
        catch { reject(new Error('Invalid JSON')); }
      });
      req.on('error', reject);
    });
  }
  async function requestHandler(req, res) {
    const origin = req.headers.origin;
    // Reject regular web sites, even when localhost can be reached from the browser.
    if (!validOrigin(origin)) return sendHttp(res, 403, { error: 'Extension origin required' });
    if (req.method === 'OPTIONS') return sendHttp(res, 204, {}, origin);
    if (req.method !== 'POST') return sendHttp(res, 405, { error: 'POST only' }, origin);
    let body;
    try { body = await getBody(req); } catch { return sendHttp(res, 400, { error: 'Bad request' }, origin); }
    if (!body || typeof body !== 'object') return sendHttp(res, 400, { error: 'Bad JSON' }, origin);
    if (req.url === '/pair') {
      const result = browsers.pair(body, origin);
      return sendHttp(res, result.status, result.data, origin);
    }
    const target = browsers.authenticate(body, origin);
    if (!target) {
      // A reinstalled extension can report absent credentials, but cannot revoke
      // the stored pair or displace a live authenticated browser channel.
      if (req.url === '/status' && body.token === '') browsers.missingCredentials(origin);
      return sendHttp(res, 401, { error: 'Not paired, or extension ID changed' }, origin);
    }
    const { session, commands } = target;
    // Injected Deck inputs do not prove that the extension is still online.
    if (!(isTest && req.url === '/__test/event')) session.contact();
    if (req.url === '/unpair') {
      browsers.unpair(target);
      return sendHttp(res, 200, { ok: true }, origin);
    }
    if (!session.checkProtocol(body)) return sendHttp(res, 409, { error: 'Incompatible bridge protocol',
      errorCode: session.compatibility.errorCode, compatibility: session.compatibility }, origin);
    if (req.url === '/configure-port') {
      const result = await getPorts().change(body.port);
      return sendHttp(res, result.ok ? 200 : 409, result, origin);
    }
    if (req.url === '/status') {
      if (body.refreshAccess === true) commands.refreshBrowserPoll();
      return sendHttp(res, 200, playerStatus(target), origin);
    }
    if (req.url === '/control' || req.url === '/artwork') {
      return handlePopup(req.url, body, target, httpChannel(res, origin));
    }
    if (req.url === '/browser-listen') return listenBrowser(body, target, httpChannel(res, origin));
    if (req.url === '/browser-result') {
      commands.acknowledge(body.id, body.ok, body.reason, body.queueReordered, body.controlIssue, body.playlist);
      return sendHttp(res, 200, { ok: true }, origin);
    }
    if (req.url === '/playlist-membership') {
      const ok = target === browsers.current && observeMembership?.(body) === true;
      return sendHttp(res, 200, { ok }, origin);
    }
    if (['/player-closed', '/listen', '/sync'].includes(req.url)) {
      return handlePlayer(req.url, body, target, httpChannel(res, origin));
    }
    if (isTest && req.url === '/__test/event') {
      onDeckEvent(body.event);
      return sendHttp(res, 200, { ok: true }, origin);
    }
    if (isTest && req.url === '/__test/command') {
      return sendHttp(res, 200, { accepted: commands.addLegacy(body.type, body.amount) }, origin);
    }
    return sendHttp(res, 404, { error: 'Unknown endpoint' }, origin);
  }

  function playerStatus({ players, session, commands, covers }) {
    const chosen = players.selected();
    const { canRefreshPlayer } = commands;
    return { paired: true, browser: session.access.browser, compatibility: session.compatibility, active: !!chosen,
      popupControls: true, popupVolume: true, popupQueueControls: true, player: chosen ? playerInfo(chosen) : null,
      track: chosen ? chosen[1].title : '', standalone: chosen ? chosen[1].standalone : false,
      ...(chosen && players.playlistConflict(...chosen) && { playlistConflict: true }),
      extensionOnline: session.extensionOnline(),
      ...(commands.siteAccessRequired && { siteAccessRequired: true }),
      ...playerFreshness(chosen?.[1], canRefreshPlayer),
      canRefreshPlayer,
      coverDetected: Boolean(chosen?.[1].cover),
      coverStatus: covers.status(chosen?.[1].cover) };
  }

  async function handlePopup(path, body, { players, commands, covers }, channel) {
    if (path === '/control' && !isPopupCommand(body.command, body.amount)) {
      return channel.reply({ error: 'Invalid popup command' }, 400);
    }
    if (path === '/control' && commands.siteAccessRequired) {
      return channel.reply({ ok: false, reason: 'site-access-required' });
    }
    const chosen = players.selected();
    const player = chosen && playerInfo(chosen);
    // Bind popup operations to the displayed player and track. Never apply a
    // late rating to a different song or silently select a different tab.
    if (!player || String(body.playerId) !== player.id ||
        (path === '/control' ? !matchesLivePlayer(body.command, body, body.trackKey, player) : body.trackKey !== player.key)) {
      return channel.reply({ ok: false, reason: 'player-changed' });
    }
    if (path === '/artwork') {
      const image = body.coverKey === player.coverKey ? covers.image(chosen[1].cover) : '';
      return channel.reply({ ok: true, image });
    }
    if (isRatingCommand(body.command) && (chosen[1].rating === null ||
        (!normalizeTrackId(body.trackKey) && !normalizeTrackId(body.playerTrackId)))) {
      return channel.reply({ ok: false, reason: 'player-not-ready' });
    }
    // A concurrent Deck input can change the global error before this reply.
    const action = {};
    const ok = await commands.request(body.command, isVolumeAdjustment(body.command) ? body.amount : 0,
      { playerKey: player.key, action });
    const reason = ok === null ? 'command-superseded' : commands.errorFor(action) || 'command-failed';
    return channel.reply({ ok: ok === true, ...(!ok && { reason }),
      ...(ok && body.command === 'shuffle' && commands.queueReorderedFor(action) && { queueReordered: true }) });
  }

  function validClientIds(ids) {
    return Array.isArray(ids) && ids.length <= 1024 &&
      ids.every(id => Number.isSafeInteger(id) && id >= 0 && id < 1e12);
  }

  function listenBrowser(body, { players, commands, session }, channel) {
    if (body.workerId !== undefined && (typeof body.workerId !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(body.workerId))) return channel.reply({ error: 'Invalid worker ID' }, 400);
    // Reconcile after Chrome/worker restart too: tab-close notifications can be
    // lost when the whole browser exits, leaving a closed PWA preferred
    // until its old metadata lease expires.
    if (body.siteAccess !== false && body.clientIds !== undefined) {
      if (!validClientIds(body.clientIds)) return channel.reply({ error: 'Invalid clients' }, 400);
      players.reconcile(body.clientIds);
    }
    return commands.listenBrowser({ ...channel, onDelivery: session.contact }, {
      ...protocol.readBrowserCapabilities(body), workerId: body.workerId,
      siteAccess: body.siteAccess, clientIds: body.siteAccess === false ? undefined : body.clientIds,
    });
  }

  function handlePlayer(path, body, target, channel) {
    const { players, commands } = target;
    const clientId = String(body.clientId ?? '');
    if (!/^\d{1,12}$/.test(clientId)) return channel.reply({ error: 'Invalid client' }, 400);
    if (path === '/listen') {
      if (!players.touch(clientId)) return channel.reply({ commands: [], idle: true });
      return commands.listen(clientId, channel);
    }
    function retire(id) {
      players.remove(id);
      commands.removePlayer(id);
    }
    // A close request or its reply may have been lost. Apply all removals
    // before selecting and saving this snapshot, within the same session.
    const { closedClientIds } = body;
    if (closedClientIds !== undefined) {
      if (!validClientIds(closedClientIds) || closedClientIds.includes(Number(clientId))) {
        return channel.reply({ error: 'Invalid closed clients' }, 400);
      }
      for (const id of new Set(closedClientIds)) retire(String(id));
    }
    const ack = closedClientIds ? { retired: true } : {};
    if (path === '/player-closed') {
      // A final snapshot repairs a lost publication without dispatching
      // legacy commands. Never expose the closing client to another request.
      if (body.state) players.sync(clientId, body.state, body.foreground);
      retire(clientId);
      return channel.reply({ ok: true, ...ack });
    }
    if (body.browserCommands === true) commands.expectBrowserChannel();
    const selected = players.sync(clientId, body.state, body.foreground);
    const keys = selected && body.playlistUpdates === true && target === browsers.current && playlistKeys?.();
    return channel.reply({ commands: commands.dispatch(clientId), selected, ...ack,
      ...(keys?.length && { playlistKeys: keys }) });
  }

  function makeServer() {
    return http.createServer((req, res) => { void requestHandler(req, res).catch(() => {
      if (!res.headersSent) sendHttp(res, 500, { error: 'Internal error' }, req.headers.origin);
    }); });
  }
  function playerInfo([id, state]) {
    return { id: String(id), key: trackKey(state),
      ...(state.trackEpoch && { trackEpoch: state.trackEpoch }),
      ...(state.playerTrackId && { playerTrackId: state.playerTrackId }),
      ...(state.playlistId && { playlistId: state.playlistId }),
      ...(state.playlistEpoch && { playlistEpoch: state.playlistEpoch }),
      title: state.title, artist: state.artist, playing: state.playing, rating: state.rating, volume: state.volume, muted: state.muted,
      ...(state.controlIssues && { controlIssues: state.controlIssues }),
      repeatMode: state.repeatMode, shuffleEnabled: state.shuffleEnabled, coverKey: state.cover };
  }
  function bindPort(port) {
    return new Promise((resolve, reject) => {
      const server = makeServer();
      server.once('error', e => { server.close(); reject(e); });
      server.listen(port, LOCALHOST, () => resolve(server));
    });
  }
  function httpChannel(res, origin) {
    return { reply: (message, status = 200) => {
      if (!res.destroyed && !res.writableEnded) sendHttp(res, status, message, origin);
    }, onClose: callback => res.once('close', callback) };
  }
  return { bind: bindPort };
}
module.exports = { createHttpBridge };
