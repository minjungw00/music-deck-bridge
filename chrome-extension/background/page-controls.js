'use strict';
(function (root) {
  // Runs in the page's MAIN world: Polymer slider properties belong to the site,
  // and are not visible through the content script's isolated DOM wrappers.
  async function controlPlayerVolume(type, amount, dispatchBy, originTime) {
    if ((originTime && originTime !== globalThis.performance?.timeOrigin) ||
        (dispatchBy && Date.now() >= dispatchBy)) return false;
    const bar = document.querySelector('ytmusic-player-bar');
    if (!bar) return false;
    const selector = '#volume-slider, #expand-volume-slider';
    const slot = Symbol.for('music-deck-bridge.volume');
    const control = volumeControl();
    const saved = bar[slot];
    const deadline = ms => Math.min(dispatchBy || Infinity, Date.now() + ms);
    const wait = () => new Promise(resolve => setTimeout(resolve, 16));
    if (type !== 'mute') return adjustVolume();

    const target = muteTarget();
    if (!target) return false;
    const { before, button } = target;
    const muting = !before.muted;
    const restore = saved && !saved.restoring && matches(saved, before) && !muting;
    if (restore) saved.restoring = true;
    else saved?.cancel();
    const canRemember = muting && before.complete && control?.displayed > 0 && control.displayed <= 100;
    const entry = canRemember ? remember(before) : restore && saved;

    // Keep the content script's volume queue ordered through a delayed
    // transition. Never repeat a click or write after a newer user input.
    const until = deadline(restore ? 800 : 350);
    const waitForSlider = restore && sliderConfirmation(entry.value, button, until);
    function samePlayer(state) {
      return state?.media === before.media && state.api === before.api &&
        document.querySelector('ytmusic-player-bar') === bar;
    }
    let keep = false;
    try {
      if (button) button.click();
      else if (muting) before.api.mute();
      else before.api.unMute();
      while ((!entry || bar[slot] === entry) && Date.now() < until) {
        const after = before.media.muted === muting && observation();
        if (after) {
          if (!samePlayer(after)) return false;
          if (!entry || !matches(entry, after)) break;
          if (muting) {
            keep = true;
            break;
          }
          entry.sawUnmute = true;
          if (!waitForSlider()) break;
        }
        await wait();
      }
      const final = observation();
      if (restore && bar[slot] === entry && matches(entry, final) &&
          !confirmed(volumeControl(), entry.value)) return false;
      return samePlayer(final) && final.muted === muting;
    } finally {
      // An ignored click leaves the original mute in effect. Only an explicit
      // subsequent command may retry it, while the same mute is still intact.
      if (restore && bar[slot] === entry && !entry.sawUnmute && before.media.muted) {
        const current = observation();
        if (samePlayer(current) && matches(entry, current)) {
          entry.restoring = false;
          keep = true;
        }
      }
      if (entry && !keep) entry.cancel();
    }

    function volumeControl() {
      const sliders = [...bar.querySelectorAll(selector)].filter(item => item.isConnected !== false);
      const slider = sliders.find(item => item.getClientRects().length) || sliders[0];
      const current = Number(slider?.value);
      if (!slider || slider.disabled || slider.getAttribute?.('aria-disabled') === 'true' ||
          !Number.isFinite(current)) return null;
      const aria = slider.getAttribute('aria-valuenow');
      const displayed = aria == null || aria === '' ? null : Number(aria);
      return { slider, sliders, current, displayed };
    }
    function confirmed(active, value) {
      return active?.current === value && active.displayed === value;
    }

    function writeVolume({ slider, sliders }, next) {
      // A slider's 5-point step would round away the dial's 1–4 point steps.
      for (const item of sliders) item.step = 1;
      slider.value = next;
      // Use the same handler as a mouse/keyboard change. The site owns its volume
      // curve, saved volume, mute state and both desktop/compact slider displays.
      slider.dispatchEvent(new Event('change', { bubbles: true }));
    }

    async function adjustVolume() {
      if (!['volume_delta', 'volume_set'].includes(type) || !Number.isFinite(amount) || !control) return false;
      saved?.cancel();
      // An ignored change can leave our property assignment in place. Use the
      // percentage published to the Deck as the base for the next dial step.
      const base = control.displayed;
      if (!Number.isFinite(base) || base < 0 || base > 100) return false;
      const next = Math.max(0, Math.min(100, type === 'volume_set' ? amount : base + amount));
      const until = deadline(120);
      writeVolume(control, next);
      // Let the site's change handler settle. Never resend a relative input.
      do {
        await wait();
        if (document.querySelector('ytmusic-player-bar') !== bar) return false;
        if (confirmed(volumeControl(), next)) return true;
      } while (Date.now() < until);
      return false;
    }

    function muteTarget() {
      const visible = item => !item.hidden && !item.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
        item.checkVisibility?.({ visibilityProperty: true }) !== false;
      const enabled = item => !item.disabled && item.getAttribute('aria-disabled') !== 'true' &&
        !item.closest?.('[disabled], [hidden], [inert], [aria-hidden="true"]') &&
        (!item.closest?.('[aria-disabled="true"]') ||
          (item.getAttribute('aria-disabled') === 'false' && item.closest('[aria-disabled="true"]') === bar &&
           !bar.parentElement?.closest('[aria-disabled="true"]')));
      const buttons = [...bar.querySelectorAll('.volume, #expand-volume')];
      const button = buttons.find(item => visible(item) && enabled(item));

      const before = observation();
      if (!before) return null;
      if (!button) {
        // Never click a hidden control or bypass a disabled one. Only a live
        // compact player with its menu closed can use this fallback.
        const opener = bar.querySelector('.expand-button');
        if (!opener || !visible(opener) || !enabled(opener) || buttons.some(visible) ||
            !buttons.some(enabled) || !before.complete || !before.media.readyState ||
            typeof before.api.mute !== 'function' || typeof before.api.unMute !== 'function') return null;
      }
      return { before, button };
    }

    // The slider and player use different scales. Capture the exact UI value,
    // never infer a percentage from the media gain or the player's integer.
    function observation() {
      const all = [...document.querySelectorAll('video, audio')];
      const media = all.find(el => el.readyState > 0 && !el.paused) ||
        all.find(el => el.readyState > 0 && Number.isFinite(el.duration)) || all[0];
      if (typeof media?.muted !== 'boolean') return null;
      const api = document.querySelector('#movie_player');
      const state = { media, api, muted: media.muted, source: media.currentSrc, volume: media.volume };
      // A visible button can still be verified from the media element alone.
      // Only a complete player observation permits writing a saved percentage.
      try { state.apiMuted = api?.isMuted?.(); } catch { /* optional */ }
      if (typeof state.apiMuted === 'boolean' && state.apiMuted !== state.muted) return null;
      try {
        state.track = api?.getVideoData?.()?.video_id;
        state.gain = api?.getVolume?.();
      } catch { /* optional */ }
      state.complete = state.apiMuted === state.muted && Boolean(state.track) &&
        Number.isFinite(state.gain) && Number.isFinite(state.volume);
      return state;
    }
    function matches(a, b) {
      return b?.complete && a.media === b.media && a.api === b.api && a.track === b.track &&
        a.source === b.source && a.gain === b.gain && a.volume === b.volume;
    }

    function remember(before) {
      const controller = new AbortController();
      const entry = bar[slot] = { ...before, value: control.displayed, cancel() {
        controller.abort();
        if (bar[slot] === entry) delete bar[slot];
      } };
      const options = { signal: controller.signal };
      // The compact menu can replace the slider while muted.
      const cancelOnInput = event => {
        if (event.composedPath().some(item => item.id === 'volume-slider' || item.id === 'expand-volume-slider')) {
          entry.cancel();
        }
      };
      for (const name of ['input', 'pointerdown', 'keydown']) {
        bar.addEventListener(name, cancelOnInput, { ...options, capture: true });
      }
      before.media.addEventListener('emptied', entry.cancel, options);
      before.media.addEventListener('volumechange', () => {
        if (before.media.volume !== before.volume || (!before.media.muted && !entry.restoring)) entry.cancel();
        else if (!before.media.muted) entry.sawUnmute = true;
        else if (entry.sawUnmute) entry.cancel();
      }, options);
      return entry;
    }

    function sliderConfirmation(value, button, until) {
      let stableSince = null;
      let rounded;
      let writes = 0;
      return function waitForSlider() {
        const active = volumeControl();
        if (active?.current === value) {
          if (!confirmed(active, value)) {
            stableSince = null;
            return true;
          }
          stableSince ??= Date.now();
          // A second render can follow several hundred ms after the first
          // apparent success. Hold the volume queue while another correction
          // is possible. Never schedule a write after returning to the caller.
          const settleMs = writes < 2 ? 500 : 140;
          return Date.now() - stableSince < settleMs;
        }
        stableSince = null;
        // A visible button normally renders a positive value after unmute.
        // The closed compact menu's API can leave the desktop mute's zero
        // indefinitely, even after the original gain is confirmed above.
        if (!active || active.current < 0 || (button && active.current === 0)) return true;
        // Music can render the rounded value again after handling change.
        // Allow one repeat of that value, never chase unrelated changes.
        rounded ??= active.current;
        if (active.current !== rounded || writes >= 2 || Date.now() >= until) return false;
        writeVolume(active, value);
        writes++;
        return true;
      };
    }
  }

  root.MusicDeckPageControls = Object.freeze({ playerPlayback: root.MusicDeckPlayerPlayback.run, controlPlayerVolume });
})(globalThis);
