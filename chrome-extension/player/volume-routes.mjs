import { adShowing, mediaFor, apiFor, muteControl, transportButton,
  volumeControlTarget, displayedVolume, foldedClassicVolume } from './dom.mjs';
import { isMini, compactMini } from './miniplayer.mjs';
import { siteController } from './site.mjs';

function supportsMute(api) {
  return typeof api?.mute === 'function' && typeof api?.unMute === 'function';
}
export function mediaMuteState(bar) {
  const media = mediaFor(bar);
  const api = apiFor(bar);
  let apiMuted;
  try { apiMuted = api?.isMuted?.(); } catch { /* optional */ }
  return { media, api, muted: media?.muted, apiMuted };
}

// The slider and player use different scales. Capture the exact UI value,
// never infer a percentage from the media gain or the player's integer.
export function muteSnapshot(bar) {
  const state = mediaMuteState(bar);
  if (typeof state.muted !== 'boolean') return null;
  const { media, api } = state;
  state.source = media.currentSrc;
  state.volume = media.volume;
  // A visible button can still be verified from the media element alone.
  // Only a complete player observation permits writing a saved percentage.
  state.conflict = typeof state.apiMuted === 'boolean' && state.apiMuted !== state.muted;
  try {
    state.track = api?.getVideoData?.()?.video_id;
    state.gain = api?.getVolume?.();
  } catch { /* optional */ }
  state.complete = state.apiMuted === state.muted && Boolean(state.track) &&
    Number.isFinite(state.gain) && Number.isFinite(state.volume);
  return state;
}
export function consistentMuteSnapshot(bar) {
  const state = muteSnapshot(bar);
  return state?.conflict ? null : state;
}
// Raw range events use player gain on some Music clients. A matching
// value at a single point (especially 0 or 100) cannot establish the curve.
function linearRange(state, base) {
  try {
    return globalThis.ytcfg?.get?.('EXPERIMENT_FLAGS')?.music_web_enable_exponential_volume_control === false &&
      state && !state.muted && !state.conflict && Number.isFinite(state.gain) && state.gain === base;
  } catch { return false; }
}

function compactVolume(bar, before, controller) {
  try {
    const folded = isMini(bar) ? compactMini(bar) &&
      !bar.querySelector('.ytMusicMiniPlayerVolumePopup, .ytMusicMiniPlayerMuteButton') : foldedClassicVolume(bar);
    return folded &&
      transportButton('toggle', { bar }).status === 'enabled' &&
      !before.api.closest('[inert],[disabled],[aria-disabled="true"]') &&
      !adShowing() && !(before.api.getAdState?.() > 0) && controller.playerApi.isReady?.() === true &&
      before.media.readyState > 0 && !before.media.error &&
      ![...document.querySelectorAll('video, audio')].some(el => el !== before.media && el.readyState > 0);
  } catch { return false; }
}

export function volumeRoutes(bar) {
  const before = muteSnapshot(bar);
  const route = muteControl(bar);
  const slider = volumeControlTarget(bar);
  let status = route.status, volumeStatus = slider.status;
  if (status === 'enabled') {
    if (!before || before.conflict) status = 'missing';
    else if (route.compact && (!before.complete || !before.media.readyState || !supportsMute(before.api))) {
      status = 'hidden';
    }
  }
  const site = before && siteController(before.api, before.media);
  const controller = typeof site?.controller.updateVolume === 'function' ? site.controller : null;
  const state = site?.state?.player;
  const level = state?.volume;
  const consistent = controller && before.complete && !before.conflict &&
    state?.muted === before.muted && Number.isInteger(level) && level >= 0 && level <= 100;
  const mini = isMini(bar);
  // The small variant intentionally omits both controls. Require positive
  // ownership, a live player and the known compact layout for that exception.
  const folded = mini ? status === 'missing' && !route.count && !slider.count :
    status === 'hidden' && volumeStatus === 'hidden';
  const compact = consistent && folded && compactVolume(bar, before, controller);
  if (compact) {
    volumeStatus = 'enabled';
    if (level > 0) status = 'enabled';
  }
  const displayed = compact ? (before.muted ? 0 : level) : displayedVolume(slider.button);
  if (volumeStatus === 'enabled' && mini && !controller && !linearRange(before, displayed)) volumeStatus = 'disabled';
  const current = compact ? displayed : Number(slider.button?.value);
  const control = Number.isFinite(current) ? { slider: slider.button, current, displayed } : null;
  if (volumeStatus === 'enabled' && (!control || !Number.isFinite(displayed) || displayed < 0 || displayed > 100)) {
    volumeStatus = 'missing';
  }
  if (volumeStatus === 'enabled' && consistent && !before.muted && level !== displayed) volumeStatus = 'ambiguous';
  return { route, before, status, volumeStatus, control, controller,
    level: consistent ? level : null, compact: !!compact };
}
