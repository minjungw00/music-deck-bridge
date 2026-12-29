export { pageNow } from './timing.mjs';
import { resolveBar, activeBar, controlDiagnostic, mediaFor, volumeControlTarget, foldedClassicVolume,
  isVolumeSlider, displayedVolume, songLabels } from './dom.mjs';
import { readRatings, ratingSnapshot, observeRating, dislikedBeforeSkip } from './rating-controls.mjs';
import { createArtworkReader } from './artwork.mjs';
import { expandedPanel, expandedTitle, readable, visible } from './playlist-inspection.mjs';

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

function hasPlaylistOverlay(document) {
  if (visible(document, 'ytmusic-menu-popup-renderer, ytmusic-add-to-playlist-renderer').length) return true;
  // Music marks the chooser aria-hidden before its exit animation releases
  // the layout. Its box is evidence for reading labels only, never for input.
  return [...document.querySelectorAll('ytmusic-add-to-playlist-renderer')].some(dialog =>
    dialog.closest('[aria-hidden="true"]') && !dialog.closest('[hidden], [inert]') &&
    dialog.checkVisibility?.({ visibilityProperty: true }) !== false && dialog.getClientRects().length > 0);
}

export function create(context) {
  // Local popup scans and periodic sync share the document's last bar.
  // A fresh reader cannot identify the original bar behind a modal chooser.
  return context.window.__MUSIC_DECK_BRIDGE_READER__ ??= createReader(context);
}

function createReader({ document, window, location, navigator }) {
  const playlist = observePlaylist(window, document, location);
  const getCoverWithFallback = createArtworkReader(location, mediaMetadata);
  const media = (bar = activeBar()) => mediaFor(bar) ?? null;
  function mediaMetadata() {
    try { return typeof navigator === 'undefined' ? null : navigator.mediaSession?.metadata || null; }
    catch { return null; }
  }
  function siteVolume(bar = activeBar(), diagnostic = {}) {
    const route = volumeControlTarget(bar);
    Object.assign(diagnostic, controlDiagnostic(route));
    if (route.status === 'hidden' && foldedClassicVolume(bar)) diagnostic.button = 'missing';
    const value = displayedVolume(route.button);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
  }

  // Only status publication needs artwork, slider and media details.
  // A command reads its target and, for a rating, the current button state.
  function track(bar = activeBar()) {
    const labels = songLabels(bar);
    const title = bar?.id === 'main-panel' ? expandedTitle(bar, bar.closest('ytmusic-app-layout[inert]')) : labels.title;
    const meta = mediaMetadata();
    return { title: title || meta?.title || '', artist: labels.artist || meta?.artist || '',
      trackConfirmed: Boolean(title), trackId: new URL(location.href).searchParams.get('v') || '' };
  }
  function ratingInput(kind) {
    const { value, [kind]: route } = readRatings(activeBar());
    return { value, renderer: route.renderer, available: route.status === 'enabled' || !!route.rendererOnly,
      diagnostic: controlDiagnostic(route) };
  }
  let lastBar;
  function current() {
    const scope = resolveBar();
    const { bar } = scope;
    // A slow chooser can span several status publications. Continue
    // reading labels from the original bar, never its inactive controls.
    const layout = !scope.eligible && lastBar?.closest?.('ytmusic-app-layout[inert]');
    if (!layout || !readable(lastBar, layout) || !hasPlaylistOverlay(document)) {
      lastBar = bar || expandedPanel(scope);
    }
    const el = media(lastBar);
    return {
      pageId: window.__MUSIC_DECK_BRIDGE_PAGE__,
      ...track(lastBar), ...getCoverWithFallback(bar), ...ratingSnapshot(scope),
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
  return { current, track, ratingInput, playlist, isVolumeSlider, observeRating, dislikedBeforeSkip,
    activeBar, media, siteVolume };
}
