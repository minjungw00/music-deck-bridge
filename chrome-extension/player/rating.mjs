import { activeBar, ratingControl } from './dom.mjs';
import { matchesTitle, selectionActive } from './selection.mjs';

export function checkRatingTarget(player, target, bar, beforeClick) {
  const { trackId, apiOnly } = target;
  const urlId = new URL(location.href).searchParams.get('v');
  const changed = { ok: false, reason: 'player-changed' };
  if (urlId !== trackId && (!apiOnly || urlId)) return changed;
  const state = bar && player.read({ bar });
  // Only an input that has not yet clicked may request a retry.
  if (!state?.videoId) return beforeClick ? { ok: false, retry: true } : { ok: false, reason: 'playback-unconfirmed' };
  if (state.videoId !== trackId || (beforeClick && !matchesTitle(target, state))) return changed;
  return { ok: true };
}
export function rateCurrentTrack(player, kind, target, dispatchBy) {
  const { rating } = target;
  const bar = activeBar();
  const changed = { ok: false, reason: 'player-changed' };
  const unavailable = { ok: false, retry: true };
  if (!bar) return unavailable;
  // Match the isolated reader's controls. Recheck both identities and
  // click in one task, without yielding to navigation or a new selection.
  const { button, renderer } = ratingControl(kind, bar);
  if (!button) return unavailable;
  const previous = renderer.getAttribute('like-status');
  if (rating && ['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(previous) && previous !== rating) return changed;
  const match = checkRatingTarget(player, target, bar, true);
  if (!match.ok) return match;
  // Only an active isolated listener with the original confirmation
  // cancels this event. A missing listener also cancels the rating.
  if (target.checkId && !selectionActive(target.checkId)) return changed;
  if (dispatchBy && Date.now() >= dispatchBy) return { ok: false, reason: 'command-timeout' };
  button.click();
  return { ok: true };
}
