import { resolveBar, activeBar, mediaFor, volumeControlTarget, ratingControl, foldedClassicVolume,
  isVolumeSlider, displayedVolume, songLabels, observeRating, dislikedBeforeSkip, ratingValue } from './dom.mjs';
import { createArtworkReader } from './artwork.mjs';

// A document owns one playlist selection. The first list may arrive
// after startup. Once a known list is lost or replaced, even returning
// to it cannot revive an earlier input. Live inputs also compare IDs.
function observePlaylist(window, document, location) {
  const epoch = () => globalThis.crypto?.randomUUID?.();
  const firstEpoch = epoch();
  let selection, notify;
  function current() {
    const playlistId = new URL(location.href).searchParams.get('list') || '';
    if (selection?.playlistId !== playlistId) {
      const previous = selection;
      const playlistEpoch = previous?.playlistId ? epoch() : previous?.playlistEpoch ?? firstEpoch;
      selection = { playlistId, playlistEpoch };
      if (previous) notify?.();
    }
    return selection;
  }
  window.navigation?.addEventListener('currententrychange', current);
  window.addEventListener?.('popstate', current);
  document.addEventListener?.('yt-navigate-finish', current);
  return { current, firstEpoch, onChange(callback) { notify = callback; } };
}

export function create({ document, window, location, navigator }) {
  const playlist = window.__MUSIC_DECK_BRIDGE_PLAYLIST__ ||= observePlaylist(window, document, location);
  const getCoverWithFallback = createArtworkReader(location, mediaMetadata);
  const media = (bar = activeBar()) => mediaFor(bar) ?? null;
  function mediaMetadata() {
    try { return typeof navigator === 'undefined' ? null : navigator.mediaSession?.metadata || null; }
    catch { return null; }
  }
  function siteVolume(bar = activeBar(), diagnostic = {}) {
    const route = volumeControlTarget(bar);
    Object.assign(diagnostic, describe(route).diagnostic);
    if (route.status === 'hidden' && foldedClassicVolume(bar)) diagnostic.button = 'missing';
    const value = displayedVolume(route.button);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
  }

  function describe({ button, renderer, rendererOnly, status, count, disabledBy }) {
    return { button, renderer, rendererOnly, disabled: status !== 'enabled',
      diagnostic: { button: status, buttonCount: count, disabledBy } };
  }
  const ratingButton = (kind, bar) => describe(ratingControl(kind, bar));
  function ratingState(like, dislike) {
    if (like.disabled && dislike.disabled) return null;
    const value = ratingValue((like.disabled ? dislike : like).renderer);
    if (value) return value;
    const liked = like.button?.getAttribute('aria-pressed');
    const disliked = dislike.button?.getAttribute('aria-pressed');
    if (liked === 'true') return 'LIKE';
    if (disliked === 'true') return 'DISLIKE';
    return liked === 'false' && disliked === 'false' ? 'INDIFFERENT' : null;
  }
  // Only status publication needs artwork, slider and media details.
  // A command reads its target and, for a rating, the current button state.
  function track(bar = activeBar()) {
    const { title, artist } = songLabels(bar);
    const meta = mediaMetadata();
    return { title: title || meta?.title || '', artist: artist || meta?.artist || '',
      trackConfirmed: Boolean(title), trackId: new URL(location.href).searchParams.get('v') || '' };
  }
  function rating({ bar, ambiguous } = resolveBar()) {
    const like = ratingButton('like', bar), dislike = ratingButton('dislike', bar);
    const issues = {};
    if (like.disabled) issues.like = ambiguous ? 'ambiguous' : like.diagnostic.button;
    if (dislike.disabled) issues.dislike = ambiguous ? 'ambiguous' : dislike.diagnostic.button;
    const rendererRating = like.rendererOnly && dislike.rendererOnly && ratingValue(like.renderer);
    return { rating: ratingState(like, dislike), ...(rendererRating && { rendererRating }),
      ...(Object.keys(issues).length && { controlIssues: issues }) };
  }
  function current() {
    const scope = resolveBar();
    const { bar } = scope;
    const el = media(bar);
    return {
      pageId: window.__MUSIC_DECK_BRIDGE_PAGE__,
      ...track(bar), ...getCoverWithFallback(bar), ...rating(scope),
      ...playlist.current(),
      playing: el ? !el.paused && !el.ended : false,
      playbackConfirmed: Boolean(el && el.readyState >= 2 && !el.paused && !el.ended),
      muted: el ? !!el.muted : false,
      // Music maps the slider percentage to a nonlinear media gain.
      volume: siteVolume(bar),
      ...(el?.readyState > 0 && Number.isFinite(el.duration) && el.duration > 0 && Number.isFinite(el.currentTime)
        ? { positionSeconds: el.currentTime, durationSeconds: el.duration } : {}),
      standalone: window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        window.matchMedia('(display-mode: window-controls-overlay)').matches,
    };
  }
  return { current, track, rating, playlist, isVolumeSlider, observeRating, dislikedBeforeSkip,
    activeBar, media, siteVolume, ratingControl: ratingButton };
}
