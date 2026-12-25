import { resolveBar, activeBar, mediaFor, volumeControlTarget, muteControl, ratingControl } from './dom.mjs';

const clean = text => text.replace(/\s+/g, ' ').trim();
const artistCredit = text => clean(text).split(/ •(?: |$)/, 1)[0];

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
  const eligibleArt = source => globalThis.MusicDeckArtworkPolicy.parse(source, location.href) !== null;

  const media = (bar = activeBar()) => mediaFor(bar) ?? null;
  function text(bar, selector) {
    return clean(bar?.querySelector(selector)?.textContent || '');
  }
  function improveCoverResolution(source) {
    if (!eligibleArt(source)) return '';
    const url = new URL(source, location.href);
    // YT Music commonly uses ...=w60-h60-l90-rj or ...=s120-c on
    // lh*.googleusercontent.com. Ask the same artwork CDN for a 512px source.
    if (/^(?:lh\d+|yt3)\.googleusercontent\.com$/.test(url.hostname) || url.hostname === 'yt3.ggpht.com') {
      url.pathname = url.pathname.replace(/=w(\d+)-h(\d+)(?=-|$)/, (whole, w, h) =>
        Math.min(Number(w), Number(h)) < 512 ? '=w512-h512' : whole);
      url.pathname = url.pathname.replace(/=s(\d+)(?=-|$)/, (whole, n) =>
        Number(n) < 512 ? '=s512' : whole);
    }
    return url.href;
  }
  function artCandidatesFromNode(node) {
    const out = [];
    for (const src of [node.currentSrc, node.getAttribute?.('src'), node.getAttribute?.('data-src'),
      node.getAttribute?.('data-thumb'), node.src]) {
      if (src && eligibleArt(src)) out.push(new URL(src, location.href).href);
    }
    // srcset frequently provides significantly better source candidates.
    const srcset = node.getAttribute?.('srcset') || node.srcset || '';
    for (const part of srcset.split(',')) {
      const url = part.trim().split(/\s+/)[0];
      if (url && eligibleArt(url)) out.push(new URL(url, location.href).href);
    }
    return out;
  }
  function getArtFromElement(element) {
    if (!element) return '';
    const nodes = element.matches?.('img') ? [element] : [...element.querySelectorAll('img, source')];
    const images = nodes.flatMap(artCandidatesFromNode);
    if (images.length) return images.sort((a,b) => estimatedPixels(b) - estimatedPixels(a))[0];
    // Thumbnail may be represented by CSS background-image.
    const candidates = [element, ...element.querySelectorAll('[style*="background-image"]')].slice(0, 10);
    for (const node of candidates) {
      const css = node.style?.backgroundImage || '';
      const url = css.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
      if (url && eligibleArt(url)) return new URL(url, location.href).href;
    }
    return '';
  }
  function estimatedPixels(url) {
    const wh = url.match(/=w(\d+)-h(\d+)/);
    if (wh) return Math.min(+wh[1], +wh[2]);
    const s = url.match(/=s(\d+)/);
    return s ? +s[1] : 0;
  }
  function mediaMetadata() {
    try { return typeof navigator === 'undefined' ? null : navigator.mediaSession?.metadata || null; }
    catch { return null; }
  }
  function getCoverWithFallback(bar) {
    const selectors = [
      '#thumbnail',
      '.thumbnail-image-wrapper',
      '.thumbnail',
      '.image',
      'img',
    ];
    let raw = '';
    for (const selector of selectors) {
      raw = getArtFromElement(bar?.querySelector(selector));
      if (raw) break;
    }
    const meta = mediaMetadata();
    const title = text(bar, '.title.ytmusic-player-bar') ||
      text(bar, '.title');
    // Avoid using stale Media Session artwork immediately after track changes.
    const metaMatches = !raw || !title || !meta?.title || title.trim() === String(meta.title).trim();
    if (metaMatches) {
      const arts = [...(meta?.artwork || [])].filter(a => eligibleArt(a.src));
      arts.sort((a, b) => {
        const size = a => Number(String(a.sizes || '').split('x')[0]) || estimatedPixels(a.src);
        return size(b) - size(a);
      });
      if (arts[0] && (!raw || estimatedPixels(arts[0].src) > estimatedPixels(raw))) raw = arts[0].src;
    }
    return { cover: improveCoverResolution(raw), coverFallback: raw };
  }
  function siteVolume(bar = activeBar(), diagnostic = {}) {
    const route = volumeControlTarget(bar);
    Object.assign(diagnostic, describe(route).diagnostic);
    const value = route.button?.getAttribute('aria-valuenow');
    return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
      ? Math.max(0, Math.min(100, Number(value))) : null;
  }

  function describe({ button, renderer, status, count, disabledBy }) {
    return { button, renderer, disabled: status !== 'enabled',
      diagnostic: { button: status, buttonCount: count, disabledBy } };
  }
  const ratingButton = (kind, bar) => describe(ratingControl(kind, bar));
  function ratingState(like, dislike) {
    if (like.disabled && dislike.disabled) return null;
    const value = (like.disabled ? dislike : like).renderer?.getAttribute('like-status');
    if (['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(value)) return value;
    const liked = like.button?.getAttribute('aria-pressed');
    const disliked = dislike.button?.getAttribute('aria-pressed');
    if (liked === 'true') return 'LIKE';
    if (disliked === 'true') return 'DISLIKE';
    return liked === 'false' && disliked === 'false' ? 'INDIFFERENT' : null;
  }
  // Only status publication needs artwork, slider and media details.
  // A command reads its target and, for a rating, the current button state.
  function track(bar = activeBar()) {
    const title = text(bar, '.title.ytmusic-player-bar') || text(bar, '.title');
    const artist = artistCredit(text(bar, '.byline'));
    const meta = mediaMetadata();
    return { title: title || meta?.title || '', artist: artist || meta?.artist || '',
      trackConfirmed: Boolean(title), trackId: new URL(location.href).searchParams.get('v') || '' };
  }
  function rating({ bar, ambiguous } = resolveBar()) {
    const like = ratingButton('like', bar), dislike = ratingButton('dislike', bar);
    const issues = {};
    if (like.disabled) issues.like = ambiguous ? 'ambiguous' : like.diagnostic.button;
    if (dislike.disabled) issues.dislike = ambiguous ? 'ambiguous' : dislike.diagnostic.button;
    return { rating: ratingState(like, dislike), ...(Object.keys(issues).length && { controlIssues: issues }) };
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
  return { current, track, rating, playlist,
    activeBar, media, siteVolume, ratingControl: ratingButton, muteControl: () => describe(muteControl(activeBar())) };
}
