'use strict';
const { playlistModes, dialSelection } = require('../domain/playlists.cjs');
const { ellipsis } = require('./track-text.cjs');
const { requiresPlaylistIcon } = require('../../io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/key-display.js');

const membershipIcons = {
  waiting: 'working', checking: 'checking', pending: 'pending', present: 'saved',
  found: 'found', duplicate: 'exists', unknown: 'requested',
};

function playlistIndicator(kind, { playlistFeedback: feedback, playlistStatus, settings }) {
  // A short-lived action result takes precedence over the last observation.
  let indicator = membershipIcons[feedback] || feedback || membershipIcons[playlistStatus];
  if (feedback === 'removed') indicator = kind === 'playlist' ? 'key' : 'saved';
  if (feedback === 'playing') indicator = 'saved';
  if (feedback === 'requested' && (kind === 'playlist' || kind === 'playlistremove')) indicator = 'pending';
  if (indicator === 'saved' && kind === 'playlist' && settings.playlistToggle === true) return 'removable';
  return indicator;
}

function playlistKeyDisplay(kind, item, artwork, tr) {
  if (!playlistModes.has(kind)) return;
  const { settings, playlistFeedback: feedback } = item;
  const indicator = playlistIndicator(kind, item);
  const icon = indicator && indicator !== 'choose' ? `imgs/actions/playlist/${indicator}@2x.png` : null;
  // Keep the destination visible unless feedback would have no visible icon.
  const label = settings.playlistDestination?.name;
  const requiredIcon = requiresPlaylistIcon(kind, settings);
  const textFeedback = feedback && (feedback === 'choose' || (artwork && !settings.keyArtworkShowIcon && !requiredIcon));
  const title = textFeedback ? tr('playlist_' + feedback) : typeof label === 'string' ? ellipsis(label, 9) : '';
  return { icon, title, requiredIcon };
}

function playlistDialFeedback(item, icon, tr) {
  const selected = dialSelection(item);
  return {
    title: 'YouTube Music', icon,
    value: selected?.name || tr('playlist_title'),
    time: item.playlistFeedback ? tr('playlist_' + item.playlistFeedback) :
      selected ? `${selected.index + 1} / ${selected.count}` : tr('playlist_load'),
  };
}

module.exports = { playlistKeyDisplay, playlistDialFeedback };
