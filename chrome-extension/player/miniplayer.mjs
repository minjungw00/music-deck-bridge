// The slot bar and the expanded player's top bar share a component.
// Bind actions to their named wrappers, never to button order, translated
// titles, artwork controls, or the seek buttons used for podcasts.
export const miniSelector = 'ytmusic-miniplayer[slot="player-bar"], ytmusic-miniplayer.top-player-bar';
export const isMini = bar => bar?.localName === 'ytmusic-miniplayer';
export const miniControls = {
  toggle: '.ytmusicPlayerControlsPlayPauseButton button, .ytMusicSmallViewportMiniplayerPlayPauseButton button',
  prev: '.ytmusicPlayerControlsPreviousButton button',
  next: '.ytmusicPlayerControlsNextButton button, .ytMusicSmallViewportMiniplayerNextButton button',
  mute: '.ytMusicMiniPlayerMuteButton button',
  volume: '.ytMusicMiniPlayerVolumePopup input[type="range"]',
  repeat: '.ytmusicPlayerControlsRepeatButton button',
  shuffle: '.ytmusicPlayerControlsShuffleButton button',
};
export const miniTitle = '.ytmusicTrackInfoTitle';
export const miniArtist = '.ytmusicTrackInfoBylineItem';
export const miniActions = '.ytMusicMiniPlayerActionBar, yt-video-action-bar-view-model';

// The queue is read-only here. An enabled Music button must still
// authorize and perform the action, including remote playback rules.
export function miniMode(command, button, queue) {
  const pressed = button.getAttribute('aria-pressed');
  if (pressed != null && !['true', 'false'].includes(pressed)) return;
  if (command === 'shuffle') {
    const stored = queue?.shuffleEnabled;
    if (typeof stored === 'boolean') return pressed == null || pressed === String(stored) ? stored : undefined;
    if (pressed != null) return pressed === 'true';
    return;
  }
  const label = button.getAttribute('aria-label');
  const messages = globalThis.yt?.msgs_ || globalThis.ytcfg?.msgs;
  if (label && label === messages?.REPEAT_DISABLED) return;
  const keys = label && messages ? ['OFF', 'ALL', 'ONE'].filter(key => messages['REPEAT_' + key] === label) : [];
  if (keys.length > 1) return;
  const translated = keys[0] === 'OFF' ? 'NONE' : keys[0];
  const stored = queue?.repeatMode;
  if (stored != null && (!['NONE', 'ONE', 'ALL'].includes(stored) || (translated && translated !== stored))) return;
  const mode = stored ?? translated;
  if (pressed != null && pressed !== String(mode !== 'NONE')) return;
  return mode;
}
