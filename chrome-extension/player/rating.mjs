import { pageNow } from './timing.mjs';
import { activeBar } from './dom.mjs';
import { buttonlessRating, classicRenderer, ratingControl, ratingValue } from './rating-controls.mjs';
import { matchesTitle, selectionActive } from './selection.mjs';

const changed = { ok: false, reason: 'player-changed' };
const component = node => node?.polymerController || node;

function appState(bar) {
  const apps = document.querySelectorAll('ytmusic-app');
  if (apps.length === 1 && (!bar || apps[0].contains(bar))) return component(apps[0]).store?.getState?.();
}

// Music's classic keyboard shortcuts use the renderer, not the player
// API. Validate the site's own model and all three directions (including
// undo). Never send a service request or write the site's store ourselves.
function ratingHandler(state, renderer, visibleButton = false) {
  const { bar, videoId } = state;
  if (!videoId || !state.ready || !state.responseMatches ||
      !renderer?.matches?.(classicRenderer)) return;
  const owner = component(renderer);
  const model = owner.data;
  const ratingId = model?.target?.videoId;
  if (typeof owner.updateLikeStatus !== 'function' || !ratingId ||
      model.likeCommand || model.dislikeNavigationEndpoint || component(bar).likeButtonRenderer !== model) return;
  const store = appState(bar);
  const overlay = store?.playerPage?.playerOverlay?.playerOverlayRenderer;
  // Music may bind the current overlay's votes to a different video ID.
  // Only accept that mapping on a visible control when the watch page and
  // both player responses independently identify the playing video.
  if (ratingId !== videoId) {
    const endpoint = store?.playerPage?.playerPageWatchNextResponse?.currentVideoEndpoint;
    if (!visibleButton || typeof ratingId !== 'string' || !/^[\w-]{11}$/.test(ratingId) ||
        endpoint?.watchEndpoint?.videoId !== videoId ||
        state.api?.getPlayerResponse?.()?.videoDetails?.videoId !== videoId) return;
  }
  const rating = ratingValue(renderer);
  if (!rating || owner.likeStatus !== rating || (store?.likeStatus?.videos?.[ratingId] ?? model.likeStatus) !== rating ||
      store?.player?.playerResponse?.videoDetails?.videoId !== videoId ||
      overlay?.actions?.[0]?.likeButtonRenderer !== model) return;
  const actions = model.serviceEndpoints;
  if (!Array.isArray(actions) || actions.length !== 3 ||
      !['LIKE', 'DISLIKE', 'INDIFFERENT'].every(status => actions.some(action =>
        action?.likeEndpoint?.status === status && action.likeEndpoint.target?.videoId === ratingId))) return;
  return owner;
}

export function handlerRatingFor(state) {
  const renderer = buttonlessRating(state.bar);
  if (renderer && ratingHandler(state, renderer)) return ratingValue(renderer);
}

function matchesAddress({ trackId, apiOnly }) {
  const id = new URL(location.href).searchParams.get('v');
  return id === trackId || (apiOnly && !id);
}

// Result checks cannot retry an input. Only the pre-dispatch check needs
// a matching title, since a Dislike may already have advanced the label.
export function checkRatingResult(player, target) {
  const bar = activeBar();
  const state = bar && player.read({ bar });
  const { trackId } = target;
  // A verified renderer was not disliked at dispatch. Music can advance
  // the queue before the isolated listener sees the first DOM mutation.
  if (target.verifyDislike) {
    if (appState()?.likeStatus?.videos?.[target.ratingId ?? trackId] === 'DISLIKE') return { ok: true };
    return { ok: false, reason: state?.videoId === trackId ? 'playback-unconfirmed' : 'player-changed' };
  }
  if (!matchesAddress(target)) return changed;
  if (!state?.videoId) return { ok: false, reason: 'playback-unconfirmed' };
  return state.videoId === trackId ? { ok: true } : changed;
}

export function rateCurrentTrack(player, kind, target, { dispatchBy, pageClock }) {
  const bar = activeBar();
  const unavailable = { ok: false, retry: true };
  if (!bar) return unavailable;
  const { button, renderer, folded, rendererOnly } = ratingControl(kind, bar);
  if (!button && !rendererOnly) return unavailable;
  const previous = ratingValue(renderer);
  if (target.rating && previous && previous !== target.rating) return changed;
  const state = player.read({ bar });
  if (!matchesAddress(target)) return changed;
  if (!state.videoId) return unavailable;
  if (state.videoId !== target.trackId || !matchesTitle(target, state)) return changed;
  const owner = component(renderer);
  const model = owner?.data;
  const handler = ratingHandler(state, renderer, !!button && !folded);
  const ratingId = handler ? model.target.videoId : target.trackId;
  if (model?.target && model.target.videoId !== ratingId) return changed;
  if (previous && owner?.likeStatus && owner.likeStatus !== previous) return changed;
  if (Array.isArray(model?.serviceEndpoints) && model.serviceEndpoints.some(action => {
    const id = action?.likeEndpoint?.target?.videoId;
    return id != null && id !== ratingId;
  })) return changed;
  if ((folded || rendererOnly) && (!state.ready || !state.responseMatches)) return changed;
  if (rendererOnly && !handler) return { ok: false, reason: 'player-not-ready' };
  if (handler && previous !== target.rating) return changed;
  // Recheck the original selection immediately before the single input.
  if (target.checkId && !selectionActive(target.checkId)) return changed;
  if (dispatchBy && pageNow(pageClock) >= dispatchBy) return { ok: false, reason: 'command-timeout' };
  if (handler) {
    handler.updateLikeStatus(kind.toUpperCase());
    if (kind === 'dislike' && previous !== 'DISLIKE') return { ok: true, verifyDislike: true, ratingId };
  } else button.click();
  return { ok: true };
}
