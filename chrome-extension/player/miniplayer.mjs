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
export const miniActions = '.ytMusicMiniPlayerActionBar';

// aria-pressed alone cannot distinguish Repeat All and Repeat One.
// Compare with the site's current translation table in MAIN, without
// exporting labels or guessing a mode when the table is unavailable.
export function miniRepeatMode(button) {
  const label = button.getAttribute('aria-label');
  const messages = globalThis.yt?.msgs_ || globalThis.ytcfg?.msgs;
  if (!label || !messages) return;
  const keys = ['OFF', 'ALL', 'ONE'].filter(key => messages['REPEAT_' + key] === label);
  if (keys.length !== 1 || messages.REPEAT_DISABLED === label) return;
  const pressed = button.getAttribute('aria-pressed');
  if (pressed != null && pressed !== String(keys[0] !== 'OFF')) return;
  return keys[0] === 'OFF' ? 'NONE' : keys[0];
}
