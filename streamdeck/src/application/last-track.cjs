'use strict';
const { createHash } = require('node:crypto');
const { normalizeTrackIdentity, trackKey, retainPlayerId } = require('../../../chrome-extension/track-identity.js');
const { rasterSize } = require('../domain/raster-artwork.cjs');
const { normalizePlayerControls, normalizePlaybackTime } = require('../domain/player-state.cjs');
const PROGRESS_SAVE_MS = 10000;
const VOLUME_SETTLE_MS = 300;
const VOLUME_SAVE_MS = 1000;
const TRACK_FIELDS = ['title', 'artist', 'trackId', 'displayOnly', 'playerTrackId', 'retainedPlayerId', 'playlistId', 'image', 'muted', 'rating', 'repeatMode', 'shuffleEnabled', 'durationSeconds'];

function volumeFields({ volume, muted, volumeReported }) {
  if (volumeReported === false || !Number.isInteger(volume) || volume < 0 || volume > 100) return null;
  return { volume, muted: muted === true };
}

function controlFields(state, previous) {
  const fields = {};
  for (const [key, value] of Object.entries(normalizePlayerControls(state))) {
    const carry = key === 'rating' || state.playlistId === previous?.playlistId;
    const confirmed = value ?? (carry ? previous?.[key] : undefined);
    if (confirmed != null) fields[key] = confirmed;
  }
  return fields;
}

function sameTrackFields(a, b) {
  return a && b && TRACK_FIELDS.every(field => a[field] === b[field]);
}

function createLastTrack({ storage, onChange, onError = () => {}, now = Date.now }) {
  const pairScope = () => {
    const auth = storage.readAuth();
    return auth ? createHash('sha256').update(auth.token).digest('hex') : '';
  };
  const saved = storage.readLastTrack();
  let scope = pairScope();
  const persisted = scope && scope === saved?.scope ? saved.track : null;
  const identity = normalizeTrackIdentity(persisted);
  let snapshot = identity.title ? {
    ...identity,
    image: rasterSize(persisted.image) ? persisted.image : '',
    ...volumeFields(persisted),
    ...controlFields(persisted),
    ...normalizePlaybackTime(persisted),
  } : null;
  let sourcePage;
  let confirmedKey = snapshot ? trackKey(snapshot) : '';
  let coverSource = '';
  let savedSnapshot = snapshot;
  let lastSavedAt = now();
  let volumeTimer;
  function cancelVolumeSave() {
    clearTimeout(volumeTimer);
    volumeTimer = undefined;
  }
  function save(record) {
    try { storage.saveLastTrack(record); return true; }
    catch { onError(); return false; }
  }
  function flush() {
    cancelVolumeSave();
    if (snapshot !== savedSnapshot && save({ scope, track: snapshot })) {
      savedSnapshot = snapshot;
      lastSavedAt = now();
    }
  }
  function update(track, paused = false) {
    const volumeChanged = snapshot?.volume !== track.volume;
    if (volumeChanged || !sameTrackFields(snapshot, track) || snapshot.positionSeconds !== track.positionSeconds) {
      snapshot = track;
      onChange();
    }
    // The disk record includes artwork. Coalesce slider movement without
    // delaying live feedback, pause, mute, track changes or disconnection.
    const elapsed = now() - lastSavedAt;
    if (paused || !sameTrackFields(savedSnapshot, snapshot) || elapsed >= PROGRESS_SAVE_MS) return flush();
    if (savedSnapshot.volume === snapshot.volume) return cancelVolumeSave();
    if (elapsed >= VOLUME_SAVE_MS) return flush();
    if (volumeChanged || !volumeTimer) {
      cancelVolumeSave();
      volumeTimer = setTimeout(flush, Math.min(VOLUME_SETTLE_MS, VOLUME_SAVE_MS - elapsed));
      volumeTimer.unref?.();
    }
  }
  return {
    observe(state, image = '') {
      if (!scope || !state?.title) return;
      if (state.displayOnly) {
        coverSource = state.cover || '';
        sourcePage = state.pageId;
        confirmedKey = '';
        update({ title: state.title, artist: state.artist, trackId: '', displayOnly: true,
          image: image && rasterSize(image) ? image : '', ...volumeFields(state),
          ...(state.queueOnly && controlFields({ ...state, rating: null })) }, true);
        return;
      }
      // A missing ID can constrain live input on the same document only.
      // It cannot identify a new tab or authorize a cold rating.
      const samePage = sourcePage === state.pageId;
      if (samePage && state.playlistId === snapshot?.playlistId) state = retainPlayerId(state, snapshot);
      const key = trackKey(state);
      const sameTrack = !state.displayOnly && !snapshot?.displayOnly && key === confirmedKey && state.playerTrackId === snapshot?.playerTrackId &&
        (samePage || !!state.trackId || (!!state.playerTrackId && !state.retainedPlayerId));
      if (!state.trackConfirmed && !(state.playbackConfirmed ?? state.playing) && !sameTrack) return;
      const previous = sameTrack ? snapshot : null;
      const cached = previous?.image || '';
      const volume = volumeFields(state) ?? (previous && volumeFields(previous));
      const time = normalizePlaybackTime(state) ?? (previous && normalizePlaybackTime(previous));
      coverSource = state.cover || (sameTrack ? coverSource : '');
      sourcePage = state.pageId;
      confirmedKey = key;
      update({ title: state.title, artist: state.artist, trackId: state.trackId,
        ...(state.playerTrackId && { playerTrackId: state.playerTrackId }),
        ...(state.retainedPlayerId && { retainedPlayerId: true }),
        ...(state.playlistId && { playlistId: state.playlistId }),
        image: image && (image === cached || rasterSize(image)) ? image : cached,
        ...volume, ...controlFields(state, previous), ...time }, !state.playing);
    },
    observeArtwork(source, image) {
      if (snapshot && source && source === coverSource && image !== snapshot.image && rasterSize(image)) {
        update({ ...snapshot, image });
      }
    },
    get snapshot() { return snapshot; },
    get hasPending() { return snapshot !== savedSnapshot; },
    flush,
    resetPair() {
      cancelVolumeSave();
      scope = pairScope();
      snapshot = savedSnapshot = null;
      sourcePage = undefined;
      confirmedKey = coverSource = '';
      save(null);
      onChange();
    },
  };
}

module.exports = { createLastTrack };
