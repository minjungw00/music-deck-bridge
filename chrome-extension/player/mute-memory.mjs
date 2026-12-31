import { isVolumeSlider } from './dom.mjs';

const slot = Symbol.for('music-deck-bridge.volume');

export function canRestore(entry, state) {
  return entry?.value > 0 && state?.complete && sameMute(entry, state);
}
export function sameMute(a, b) {
  return a.media === b?.media && a.api === b.api && a.track === b.track &&
    a.source === b.source && a.gain === b.gain && a.volume === b.volume;
}

// A mute can span multiple MAIN-world injections. Keep the snapshot on
// the media element so replacing a slider does not lose the exact level.
// Only the entry that installed the listeners can clear its own slot.
export function muteMemory(bar, { before, controller }) {
  const owner = before?.media || bar;
  const saved = owner[slot];
  const owns = entry => owner[slot] === entry;

  function dispatchInput(slider, event) {
    if (saved) saved.ownInput = event;
    try { slider.dispatchEvent(event); }
    finally { if (saved) delete saved.ownInput; }
  }

  return { saved, owns, dispatchInput,
    watch: value => watchMute(bar.ownerDocument || bar, before, controller, value) };
}

function watchMute(target, before, controller, value) {
  const owner = before.media;
  const observer = new AbortController();
  const entry = owner[slot] = { ...before, value, controller, cancel() {
    observer.abort();
    if (owner[slot] === entry) delete owner[slot];
  } };
  const options = { signal: observer.signal };
  // The compact menu can replace the slider while muted.
  const cancelOnInput = event => {
    if (event !== entry.ownInput && event.composedPath().some(isVolumeSlider)) {
      entry.cancel();
    }
  };
  for (const name of ['input', 'pointerdown', 'keydown']) {
    target.addEventListener(name, cancelOnInput, { ...options, capture: true });
  }
  before.media.addEventListener('emptied', entry.cancel, options);
  before.media.addEventListener('volumechange', () => {
    const { muted, volume } = before.media;
    if (!entry.restoring) {
      if (!muted || volume !== before.volume) entry.cancel();
      return;
    }
    // Revoke permission to write the old level without dropping the
    // in-flight guard before we know whether the site stayed unmuted.
    if (volume !== before.volume || (entry.sawUnmute && muted)) entry.value = null;
    if (!muted) entry.sawUnmute = true;
  }, options);
  return entry;
}
