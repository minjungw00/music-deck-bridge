'use strict';
(function (root) {
  // Popup injections can read a tab before the regular runtime starts.
  // Observe navigation from the first read, independently of sync throttling.
  function observeQueue(window, document, location, readLabels) {
    let previous, notify;
    const epoch = () => root.crypto?.randomUUID?.();
    function current(labels, interrupted = false) {
      const params = new URL(location.href).searchParams;
      const playlistId = params.get('list') || '';
      const trackId = params.get('v') || '';
      const { title, artist } = labels || readLabels();
      const next = { playlistId, trackId, title, artist };
      // Live lists are exact, including an empty list. A loading document
      // can fill unseen fields once, but losing any value retires the input.
      const listChanged = previous?.playlistId !== playlistId;
      const departed = interrupted || !previous || Object.keys(next).some(key => previous[key] && previous[key] !== next[key]);
      const playlistEpoch = listChanged ? epoch() : previous.playlistEpoch;
      const queueEpoch = departed ? epoch() : previous.queueEpoch;
      const publish = previous && (listChanged || departed);
      previous = { ...next, playlistEpoch, queueEpoch };
      if (publish) notify?.();
      return { playlistId, playlistEpoch, queueEpoch };
    }
    function labelsChanged(records, bar) {
      if (!bar || !records.some(record => record.type !== 'attributes')) return;
      const labels = readLabels(bar);
      // Multiple complete label replacements can arrive in one batch.
      // A removed intermediate label is evidence even if the first and last agree.
      const title = bar.querySelector('.title.ytmusic-player-bar') || bar.querySelector('.title');
      const byline = bar.querySelector('.byline');
      const interrupted = records.some(record => {
        const text = record.type === 'characterData';
        const node = text ? record.target.parentElement : record.target;
        if (!node || (node !== title && node !== byline)) return false;
        if (text ? node.childNodes.length !== 1 :
            record.type !== 'childList' || record.previousSibling || record.nextSibling) return false;
        const old = text ? record.oldValue : [...record.removedNodes].map(item => item.textContent).join('');
        const value = old?.replace(/\s+/g, ' ').trim();
        return value && (node === title ? value !== labels.title : value.split(' • ', 1)[0] !== labels.artist);
      });
      current(labels, interrupted);
    }
    const navigated = () => current();
    window.navigation?.addEventListener('currententrychange', navigated);
    window.addEventListener?.('popstate', navigated);
    document.addEventListener?.('yt-navigate-finish', navigated);
    return { current, labelsChanged, onChange(callback) { notify = callback; } };
  }

  function createMetadataReader({ document, window, location, navigator }) {
    const queue = window.__MUSIC_DECK_BRIDGE_QUEUE__ ||= observeQueue(window, document, location, readLabels);
    const eligibleArt = source => root.MusicDeckArtworkPolicy.parse(source, location.href) !== null;
    function resolveBar() {
      const bars = [...document.querySelectorAll('ytmusic-player-bar')].filter(bar =>
        bar.isConnected !== false && !bar.hidden && !bar.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
        bar.checkVisibility?.({ visibilityProperty: true }) !== false && bar.getClientRects?.().length !== 0);
      if (bars.length < 2) return { bar: bars[0] };
      const owners = bars.filter(bar => bar.querySelector('#movie_player') ||
        [...bar.querySelectorAll('video, audio')].some(media => media.readyState > 0));
      return owners.length === 1 ? { bar: owners[0] } : { ambiguous: true };
    }
    function activeBar() { return resolveBar().bar; }
    function media(bar = activeBar()) {
      const all = [...document.querySelectorAll('video, audio')].filter(item => {
        const owner = item.closest?.('ytmusic-player-bar');
        return !owner || owner === bar;
      });
      return all.find(el => el.readyState > 0 && !el.paused) ||
        all.find(el => el.readyState > 0 && Number.isFinite(el.duration)) || all[0] || null;
    }
    function text(bar, selector) {
      return bar?.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() || '';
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
      // Keep the isolated read aligned with MAIN's volumeControlTarget.
      const sliders = [...(bar?.querySelectorAll('#volume-slider, #expand-volume-slider') || [])]
        .filter(item => item.isConnected !== false).map(button => ({ button }));
      let control = selectButton(sliders);
      if (control.diagnostic.button === 'hidden') {
        const opener = bar.querySelector('.expand-button');
        const menu = bar.querySelector('#expanding-menu, ytmusic-player-expanding-menu');
        if (opener && !selectButton([{ button: opener }]).disabled &&
            (menu?.hidden || menu?.getAttribute('aria-hidden') === 'true')) {
          const proxy = selectButton(sliders.filter(({ button }) => button.id === 'volume-slider'), true);
          if (!proxy.disabled) control = proxy;
        }
      }
      Object.assign(diagnostic, control.diagnostic);
      const slider = control.button;
      const value = slider?.getAttribute('aria-valuenow');
      return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
        ? Math.max(0, Math.min(100, Number(value))) : null;
    }
    function selectButton(candidates, allowLayoutHidden = false) {
      const visible = candidates.filter(({ button }) => !button.hidden &&
        !button.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
        (allowLayoutHidden || (button.checkVisibility?.({ visibilityProperty: true }) !== false &&
          button.getClientRects?.().length !== 0)));
      function lock({ button, renderer }) {
        const aria = button.getAttribute('aria-disabled');
        if (button.disabled || button.hasAttribute?.('disabled') || aria === 'true') return 'button';
        if (renderer?.disabled || renderer?.getAttribute('aria-disabled') === 'true' ||
            button.closest?.('[disabled]')) return 'ancestor';
        const owner = button.closest?.('[aria-disabled="true"]');
        return owner && (aria !== 'false' || owner.localName !== 'ytmusic-player-bar' ||
          owner.parentElement?.closest('[aria-disabled="true"]')) ? 'ancestor' : null;
      }
      const active = visible.find(item => !lock(item));
      const status = active ? 'enabled' : visible.length ? 'disabled' : candidates.length ? 'hidden' : 'missing';
      return { ...(active || visible[0]), disabled: !active,
        diagnostic: { button: status, buttonCount: candidates.length,
          disabledBy: status === 'disabled' ? lock(visible[0]) : null } };
    }
    function muteControl() {
      const bar = activeBar();
      const buttons = bar?.querySelectorAll('.volume, #expand-volume') || [];
      const control = selectButton([...buttons].map(button => ({ button })));
      if (control.diagnostic.button !== 'hidden') return control;
      // In a closed compact player both buttons are hidden by layout.
      // MAIN rechecks the player and uses its explicit mute API.
      const opener = bar?.querySelector('.expand-button');
      return opener && !selectButton([{ button: opener }]).disabled ? { disabled: false } : control;
    }
    function ratingControl(kind, bar = activeBar()) {
      const candidates = [];
      for (const renderer of bar?.querySelectorAll('ytmusic-like-button-renderer') || []) {
        const buttons = renderer.querySelectorAll(`#button-shape-${kind} button, #${kind}-button button, .${kind} button`);
        for (const button of buttons.length ? buttons : renderer.querySelectorAll(`#${kind}-button, .${kind}`)) {
          candidates.push({ button, renderer });
        }
      }
      return selectButton(candidates);
    }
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
    function readLabels(bar = activeBar()) {
      return { title: text(bar, '.title.ytmusic-player-bar') || text(bar, '.title'),
        artist: text(bar, '.byline').split(' • ', 1)[0] };
    }
    function current() {
      const { bar, ambiguous } = resolveBar();
      const el = media(bar);
      const like = ratingControl('like', bar), dislike = ratingControl('dislike', bar);
      const issues = {};
      if (like.disabled) issues.like = ambiguous ? 'ambiguous' : like.diagnostic.button;
      if (dislike.disabled) issues.dislike = ambiguous ? 'ambiguous' : dislike.diagnostic.button;
      const meta = mediaMetadata();
      const labels = readLabels(bar);
      const playerTitle = labels.title;
      const title = playerTitle || meta?.title || '';
      // The wide bar also links the album. Keep the artist credit, including
      // separators between collaborators, identical to the compact byline.
      const artist = labels.artist || meta?.artist || '';
      return {
        pageId: window.__MUSIC_DECK_BRIDGE_PAGE__,
        title, artist, ...getCoverWithFallback(bar), rating: ratingState(like, dislike),
        ...(Object.keys(issues).length && { controlIssues: issues }),
        trackConfirmed: Boolean(playerTitle),
        trackId: new URL(location.href).searchParams.get('v') || '',
        ...queue.current(labels),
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
    return { current, queueSelection: queue.current, labelsChanged: queue.labelsChanged, onQueueChange: queue.onChange,
      activeBar, media, siteVolume, ratingControl, muteControl };
  }
  root.MusicDeckContentMetadata = Object.freeze({ create: createMetadataReader });
})(globalThis);
