import { samePlayer, sameOwner, started } from './state.mjs';
import { ticks } from './timing.mjs';

// The site can report UNSTARTED for a paused, loaded track. Require
// continuity with observed playback/buffering in this phase so that
// a fresh cue or a changed destination can still start.
export function navigationPauseGuard(origin) {
  let active;
  return state => {
    if (state.playing) active = state;
    if (!active) return false;
    // Only buffering on the original selection after a navigation click
    // can precede a new, initially paused destination.
    if (state.state === 2) {
      const changed = (active.videoId && state.videoId && active.videoId !== state.videoId) ||
        (Number.isInteger(active.index) && Number.isInteger(state.index) && active.index !== state.index);
      return !(origin && active.state === 3 && samePlayer(origin, active) && changed);
    }
    return state.state === -1 && state.mediaPaused && state.media?.readyState >= 2 && !state.media.ended &&
      state.media === active.media && state.mediaSource && state.mediaSource === active.mediaSource &&
      samePlayer(active, state);
  };
}

export function canRecoverStartup(state) {
  return state.ready && state.state === -1 && !(state.media?.readyState > 0) &&
    /^[\w-]{11}$/.test(state.key) && typeof state.api?.playVideo === 'function';
}

function autoplayDenied(media) {
  try {
    const policy = globalThis.navigator?.getAutoplayPolicy?.(media);
    return policy === 'disallowed' || (policy === 'allowed-muted' && !media.muted && media.volume > 0);
  } catch { return false; }
}

export function observePlayback(type, before, recoverBufferedPause, currentTime) {
  const policyCheckAt = currentTime() + 650;
  const desiredPlaying = type === 'play' || !before.playing;
  let pausedSince;
  function confirmedPause(after) {
    if (!after.api) return after.mediaPaused === true && !after.media.ended;
    if (after.state === 2) return true;
    // Some loaded players expose -1 for both initial and paused media.
    // Require an actual playing-to-paused transition on the same source.
    // A temporary loss of state during buffering cannot qualify.
    if (before.state !== 1 || before.mediaPaused !== false || !before.mediaSource ||
        after.state !== -1 || !after.apiReady || after.media !== before.media ||
        after.mediaSource !== before.mediaSource || !after.mediaPaused ||
        after.media.readyState < 2 || after.media.ended || !samePlayer(before, after)) {
      pausedSince = undefined;
      return false;
    }
    pausedSince ??= ticks();
    return ticks() - pausedSince >= 240;
  }
  return (after, { latest }) => {
    if (desiredPlaying ? started(after) : confirmedPause(after)) {
      return samePlayer(before, after) ? 'confirmed' : 'player-changed';
    }
    // Give the site its normal click first. Some Firefox players silently
    // stay unstarted instead of reporting onAutoplayBlocked.
    if (desiredPlaying && currentTime() >= policyCheckAt && after.media === before.media &&
        after.media?.paused && after.media.readyState >= 2 && [-1, 2, 5].includes(after.state) &&
        samePlayer(before, after) && autoplayDenied(after.media)) return 'autoplay-blocked';
    if (recoverBufferedPause) {
      if (!latest || !sameOwner(before, after) || after.key !== before.key || after.index !== before.index) {
        recoverBufferedPause = false;
      } else if (after.ready && started(after)) {
        // Retry an ignored buffering Pause once after the same track starts.
        recoverBufferedPause = false;
        return 'pause';
      }
    }
  };
}

// Recovery is single-use per destination. Only record a Play after an
// actual input. The monitor never clicks or calls a player API.
export function observeNavigation(type, before, destination) {
  let navigated = false, recoveryStarted = false, observedPlaying = false;
  const paused = navigationPauseGuard(before);
  const played = new Set();
  return (after, { seeked, canPlay }) => {
    // A shortcut may be ignored. A subsequent, unrelated navigation
    // must never authorize Play on the user's new selection.
    if (destination && after.videoId !== destination) {
      if (after.videoId && after.videoId !== before.videoId) return 'player-changed';
      return paused(after) ? 'command-superseded' : undefined;
    }
    navigated ||= Boolean((before.key && after.key && before.key !== after.key) ||
      (Number.isInteger(before.index) && Number.isInteger(after.index) && before.index !== after.index) ||
      (before.key === after.key && type === 'prev' && after.time < 2 && (after.time < before.time || seeked)));
    if (navigated && started(after)) return 'confirmed';
    observedPlaying ||= started(after);
    if (paused(after) || (observedPlaying && !after.playing && samePlayer(before, after))) {
      return 'command-superseded';
    }
    if ((destination && !navigated) || after.playing || !after.ready || played.size >= 2) return;
    const key = JSON.stringify([after.key, after.index]);
    if (played.has(key) || !canPlay()) return;
    played.add(key);
    if (navigated && !recoveryStarted && canRecoverStartup(after)) {
      recoveryStarted = true;
      return 'start';
    }
    return 'play';
  };
}
