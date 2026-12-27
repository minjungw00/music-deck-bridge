import { activeBar, ratingControl, ratingValue } from './dom.mjs';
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
export function ratingHandler(state, renderer) {
  const { bar, videoId } = state;
  if (!videoId || !state.ready || !state.responseMatches ||
      !renderer?.matches?.('ytmusic-like-button-renderer#like-button-renderer.thumbs')) return;
  const owner = component(renderer);
  const model = owner.data;
  if (typeof owner.updateLikeStatus !== 'function' || model?.target?.videoId !== videoId ||
      model.likeCommand || model.dislikeNavigationEndpoint || component(bar).likeButtonRenderer !== model) return;
  const store = appState(bar);
  const overlay = store?.playerPage?.playerOverlay?.playerOverlayRenderer;
  const rating = ratingValue(renderer);
  if (!rating || owner.likeStatus !== rating || (store?.likeStatus?.videos?.[videoId] ?? model.likeStatus) !== rating ||
      store?.player?.playerResponse?.videoDetails?.videoId !== videoId ||
      overlay?.actions?.[0]?.likeButtonRenderer !== model) return;
  const actions = model.serviceEndpoints;
  if (!Array.isArray(actions) || actions.length !== 3 ||
      !['LIKE', 'DISLIKE', 'INDIFFERENT'].every(status => actions.some(action =>
        action?.likeEndpoint?.status === status && action.likeEndpoint.target?.videoId === videoId))) return;
  return owner;
}

export function checkRatingTarget(state, target, beforeInput) {
  const { trackId, apiOnly } = target;
  // A verified renderer was not disliked at dispatch. Music can advance
  // the queue before the isolated listener sees the first DOM mutation.
  if (!beforeInput && target.verifyDislike) {
    if (appState()?.likeStatus?.videos?.[trackId] === 'DISLIKE') return { ok: true };
    return { ok: false, reason: state?.videoId === trackId ? 'playback-unconfirmed' : 'player-changed' };
  }
  const urlId = new URL(location.href).searchParams.get('v');
  if (urlId !== trackId && (!apiOnly || urlId)) return changed;
  // A result check must never retry a dispatched input.
  if (!state?.videoId) return beforeInput ? { ok: false, retry: true } : { ok: false, reason: 'playback-unconfirmed' };
  if (state.videoId !== trackId || (beforeInput && !matchesTitle(target, state))) return changed;
  return { ok: true };
}

export function rateCurrentTrack(player, kind, target, dispatchBy) {
  const bar = activeBar();
  const unavailable = { ok: false, retry: true };
  if (!bar) return unavailable;
  const { button, renderer, folded, rendererOnly } = ratingControl(kind, bar);
  if (!button && !rendererOnly) return unavailable;
  const previous = ratingValue(renderer);
  if (target.rating && previous && previous !== target.rating) return changed;
  const state = player.read({ bar });
  const match = checkRatingTarget(state, target, true);
  if (!match.ok) return match;
  const owner = component(renderer);
  const model = owner?.data;
  if (model?.target && model.target.videoId !== target.trackId) return changed;
  if (previous && owner?.likeStatus && owner.likeStatus !== previous) return changed;
  if (Array.isArray(model?.serviceEndpoints) && model.serviceEndpoints.some(action => {
    const id = action?.likeEndpoint?.target?.videoId;
    return id != null && id !== target.trackId;
  })) return changed;
  if ((folded || rendererOnly) && (!state.ready || !state.responseMatches)) return changed;
  const handler = ratingHandler(state, renderer);
  if (rendererOnly && !handler) return { ok: false, reason: 'player-not-ready' };
  if (handler && previous !== target.rating) return changed;
  // Recheck the original selection immediately before the single input.
  if (target.checkId && !selectionActive(target.checkId)) return changed;
  if (dispatchBy && Date.now() >= dispatchBy) return { ok: false, reason: 'command-timeout' };
  if (handler) {
    handler.updateLikeStatus(kind.toUpperCase());
    if (kind === 'dislike' && previous !== 'DISLIKE') return { ok: true, verifyDislike: true };
  } else button.click();
  return { ok: true };
}
