'use strict';
let previewPaired = true;
let previewPort = 17864;
let previewPlaying = true;
let previewRating = 'INDIFFERENT';
let previewRepeatMode = 'NONE';
let previewShuffleEnabled = false;
let previewVolume = 50;
let previewMuted = false;
const previewLists = ['K-Pop', 'Pop', 'J-Pop'].map((name, index) => ({
  name, id: 'PL_preview_' + index, membership: index === 1 ? 'present' : 'absent'
}));
const nextPreviewRepeatMode = { NONE: 'ALL', ALL: 'ONE', ONE: 'NONE' };
Object.defineProperty(globalThis, 'chrome', { configurable: true, value: {
  i18n: {
    getUILanguage: () => previewFixture.locale,
    getMessage: key => previewFixture.catalog[key]?.message || '',
  },
  runtime: {
    async sendMessage(message) {
    if (message.type === 'get-port') return { ok: true, port: previewPort };
    if (message.type === 'set-port') { previewPort = message.port; return { ok: true, port: previewPort }; }
    if (message.type === 'unpair') { previewPaired = false; return { ok: true }; }
    if (message.type === 'pair') previewPaired = true;
    if (message.type === 'popup-playlist') {
      if (message.mode === 'list') return { ok: true, playlist: { options: previewLists } };
      if (message.mode === 'play') {
        previewPlaying = true;
        return { ok: true, playlist: { status: 'playing' } };
      }
      const row = previewLists.find(item => item.id === message.id);
      row.membership = row.membership === 'present' ? 'absent' : 'present';
      return { ok: true, playlist: { status: row.membership === 'present' ? 'saved' : 'removed' } };
    }
    if (message.type === 'artwork') return { ok: true, image: previewFixture.cover };
    if (['control', 'local-control'].includes(message.type)) {
      if (message.command === 'toggle') previewPlaying = !previewPlaying;
      if (message.command === 'mute') previewMuted = !previewMuted;
      if (message.command === 'volume_set') previewVolume = message.amount;
      if (message.command === 'repeat') previewRepeatMode = nextPreviewRepeatMode[previewRepeatMode];
      if (message.command === 'shuffle') previewShuffleEnabled = !previewShuffleEnabled;
      if (['like', 'dislike'].includes(message.command)) {
        const rating = message.command === 'like' ? 'LIKE' : 'DISLIKE';
        previewRating = previewRating === rating ? 'INDIFFERENT' : rating;
      }
      return { ok: previewPaired || message.type === 'local-control' };
    }
    return { ok: previewPaired || message.type === 'player-status', mode: message.type === 'player-status' ? 'local' : 'bridge', error: previewFixture.catalog.unknown.message,
      active: true, standalone: false, track: previewFixture.title, coverStatus: 'ready',
      popupControls: true, popupVolume: true, popupQueueControls: true,
      player: { id: '1', key: 'previewSong', trackEpoch: 1, title: previewFixture.title,
        artist: previewFixture.artist, playing: previewPlaying, rating: previewRating,
        repeatMode: previewRepeatMode, shuffleEnabled: previewShuffleEnabled,
        volume: previewVolume, muted: previewMuted, coverKey: message.type === 'player-status' ? previewFixture.localCover || '' : 'preview-cover' },
      compatibility: { pluginVersion: previewFixture.version, extensionVersion: previewFixture.extensionVersion,
        negotiatedProtocolVersion: previewFixture.protocol } };
  } },
} });
