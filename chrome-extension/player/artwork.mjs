import { songTitle } from './dom.mjs';

export function createArtworkReader(location, mediaMetadata) {
  const eligibleArt = source => globalThis.MusicDeckArtworkPolicy.parse(source, location.href) !== null;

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
    const title = songTitle(bar);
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
  return getCoverWithFallback;
}
