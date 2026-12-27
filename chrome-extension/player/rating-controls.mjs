// DOM-only rating routes shared by the isolated reader and MAIN.
// Keep page-owned objects and actions in rating.mjs.
import { adShowing, barSelector, chooseControl, compactClassic, disabled, disabledBy, songTitle, transportButton } from './dom.mjs';
import { compactMini, isMini, miniActions, miniArtist, miniTitle } from './miniplayer.mjs';

export const classicRenderer = 'ytmusic-like-button-renderer#like-button-renderer.thumbs';

function visibleWithin(element, renderer, checkLocks = false) {
  for (let node = element; node !== renderer; node = node.parentElement) {
    if (checkLocks && disabled(node)) return false;
    const style = getComputedStyle(node);
    if (style.visibility !== 'visible' || style.display === 'none') return false;
  }
  return true;
}

// Only the site's responsive fold may hide this group or its parent.
function ratingGroup(bar, renderer, mini) {
  const group = mini ? 'yt-video-action-bar-view-model.ytMusicMiniPlayerActionBar' : classicRenderer;
  if (!renderer.matches?.(group) || bar.querySelectorAll(group).length !== 1 ||
      renderer.closest(barSelector) !== bar || renderer.style.display ||
      disabled(renderer) || renderer.closest('[hidden], [inert], [aria-hidden="true"]') || !ratingValue(renderer) ||
      !songTitle(bar, true) || adShowing() || transportButton('toggle', { bar }).status !== 'enabled') return false;
  for (let node = renderer; node !== bar; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.visibility !== 'visible') return false;
    if (node !== renderer && style.display === 'none' &&
        !(node.matches('.middle-controls-buttons') && compactClassic(bar))) return false;
  }
  return true;
}

function foldedRating(bar, renderer, mini) {
  if (!ratingGroup(bar, renderer, mini) || getComputedStyle(renderer).display !== 'none') return false;
  for (const kind of ['like', 'dislike']) {
    const buttons = renderer.querySelectorAll(mini ? kind + '-button-view-model button' : '#button-shape-' + kind + ' button');
    if (buttons.length !== 1 || disabled(buttons[0]) ||
        buttons[0].closest('[hidden], [inert], [aria-hidden="true"], [aria-disabled="true"]')) return false;
    if (!visibleWithin(buttons[0], renderer)) return false;
  }
  return true;
}

// Empty yt-button-shape wrappers do not handle clicks. Only consider a
// complete pair of empty shapes or a renderer with neither button.
export function buttonlessRating(bar, groups = bar?.querySelectorAll('ytmusic-like-button-renderer')) {
  if (isMini(bar) || groups?.length !== 1) return;
  const renderer = groups[0];
  if (renderer.querySelector('button, [role="button"], #like-button, #dislike-button, [hidden], [inert], ' +
      '[disabled], [aria-disabled="true"], [aria-hidden="true"]') || !ratingGroup(bar, renderer, false)) return;
  const shapes = renderer.querySelectorAll('yt-button-shape, .like, .dislike, #button-shape-like, #button-shape-dislike');
  if (shapes.length) {
    if (shapes.length !== 2 || !['like', 'dislike'].every(kind =>
      renderer.querySelector('yt-button-shape#button-shape-' + kind + '.' + kind))) return;
    for (const shape of shapes) {
      if (!visibleWithin(shape, renderer, true)) return;
    }
  }
  return renderer;
}

function ratingGroups(bar) {
  return bar?.querySelectorAll(isMini(bar) ? miniActions : 'ytmusic-like-button-renderer') || [];
}

export function ratingControl(kind, bar, groups = ratingGroups(bar)) {
  const owners = new Map();
  const mini = isMini(bar);
  for (const renderer of groups) {
    if (mini) {
      for (const button of renderer.querySelectorAll(kind + '-button-view-model button')) owners.set(button, renderer);
      continue;
    }
    const buttons = renderer.querySelectorAll(`#button-shape-${kind} button, #${kind}-button button, .${kind} button`);
    for (const button of buttons.length ? buttons : renderer.querySelectorAll(`#${kind}-button, .${kind}`)) {
      if (button.localName === 'yt-button-shape') continue;
      owners.set(button, renderer);
    }
  }
  const route = chooseControl([...owners.keys()], button => {
    const owner = owners.get(button);
    return owner.disabled || owner.getAttribute('aria-disabled') === 'true' ? 'ancestor' : disabledBy(button);
  });
  // A classic renderer can own the shortcut handler without either
  // button. Its status alone never authorizes a vote. MAIN must verify it.
  const candidate = !route.count && buttonlessRating(bar, groups);
  if (candidate) return { ...route, renderer: candidate, rendererOnly: true };
  if (!route.count && compactMini(bar) && !bar.querySelector(miniActions)) {
    // This layout omits the entire group. Offer the window-size guidance
    // instead of retrying the vote after a subsequent layout change.
    return { status: 'hidden', count: 0 };
  }
  if (route.status === 'hidden' && owners.size === 1) {
    const [[button, renderer]] = owners;
    if (foldedRating(bar, renderer, mini)) return { status: 'enabled', count: 1, renderer, button, folded: true };
  }
  const renderer = owners.get(route.button);
  if (mini && renderer && !ratingValue(renderer)) return { status: 'ambiguous', count: route.count };
  return { ...route, renderer };
}

export function ratingValue(renderer) {
  if (renderer?.matches?.(miniActions)) {
    const pressed = kind => {
      const buttons = renderer.querySelectorAll(kind + '-button-view-model button');
      return buttons.length === 1 ? buttons[0].getAttribute('aria-pressed') : null;
    };
    const like = pressed('like'), dislike = pressed('dislike');
    if (like === 'true' && dislike === 'false') return 'LIKE';
    if (dislike === 'true' && like === 'false') return 'DISLIKE';
    return like === 'false' && dislike === 'false' ? 'INDIFFERENT' : null;
  }
  const value = renderer?.getAttribute('like-status');
  return ['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(value) ? value : null;
}

export function observeRating(renderer, detectSkip, observe) {
  if (!renderer || typeof MutationObserver === 'undefined') return null;
  const observer = new MutationObserver(observe);
  observer.observe(renderer, { subtree: true, attributeOldValue: true, attributeFilter: ['like-status', 'aria-pressed'] });
  if (detectSkip) {
    const bar = renderer.closest(barSelector);
    for (const label of bar.querySelectorAll(isMini(bar) ? miniTitle + ', ' + miniArtist : '.title, .byline')) {
      observer.observe(label, { subtree: true, childList: true, characterData: true });
    }
  }
  return observer;
}

// Mutation order can rule out a Dislike shown after the new title.
// It cannot establish which song the player API was reporting.
export function dislikedBeforeSkip(records, renderer, previous) {
  const change = records.findIndex(record => record.type !== 'attributes');
  if (change < 1) return false;
  if (renderer.matches?.(miniActions)) {
    if (previous !== 'LIKE' && previous !== 'INDIFFERENT') return false;
    // The next song can reset both buttons in this same observer batch.
    // Its first write's oldValue is the state at the label boundary.
    function pressedAtSkip(kind, initial, expected) {
      const buttons = renderer.querySelectorAll(kind + '-button-view-model button');
      if (buttons.length !== 1) return false;
      const button = buttons[0];
      let value = button.getAttribute('aria-pressed');
      for (let i = records.length - 1; i > change; i--) {
        const mutation = records[i];
        if (mutation.target === button && mutation.attributeName === 'aria-pressed') value = mutation.oldValue;
      }
      if (value !== String(expected)) return false;
      const first = records.find(record => record.target === button && record.attributeName === 'aria-pressed');
      return first ? first.oldValue === String(initial) : initial === expected;
    }
    return pressedAtSkip('dislike', false, true) && pressedAtSkip('like', previous === 'LIKE', false);
  }
  const ratings = records.filter(record => record.target === renderer && record.attributeName === 'like-status');
  const first = ratings[0];
  if (!first || first.oldValue !== previous || records.indexOf(first) >= change) return false;
  const value = ratings.length > 1 ? ratings[1].oldValue : ratingValue(renderer);
  return value === 'DISLIKE';
}

function ratingState(like, dislike) {
  if (like.status !== 'enabled' && dislike.status !== 'enabled') return null;
  const value = ratingValue((like.status !== 'enabled' ? dislike : like).renderer);
  if (value) return value;
  const liked = like.button?.getAttribute('aria-pressed');
  const disliked = dislike.button?.getAttribute('aria-pressed');
  if (liked === 'true') return 'LIKE';
  if (disliked === 'true') return 'DISLIKE';
  return liked === 'false' && disliked === 'false' ? 'INDIFFERENT' : null;
}

// A command and its observer must use the same renderer and starting
// value. MAIN still resolves the live route again just before dispatch.
export function readRatings(bar) {
  const groups = ratingGroups(bar);
  const like = ratingControl('like', bar, groups);
  const dislike = like.rendererOnly ? like : ratingControl('dislike', bar, groups);
  const value = like.rendererOnly ? ratingValue(like.renderer) : ratingState(like, dislike);
  return { like, dislike, value };
}

export function ratingSnapshot({ bar, ambiguous }) {
  const { like, dislike, value } = readRatings(bar);
  const issues = {};
  if (like.status !== 'enabled') issues.like = ambiguous ? 'ambiguous' : like.status;
  if (dislike.status !== 'enabled') issues.dislike = ambiguous ? 'ambiguous' : dislike.status;
  // Never publish a buttonless candidate before MAIN verifies the handler.
  const fields = like.rendererOnly ? { rating: null, rendererRating: value } : { rating: value };
  return { ...fields, ...(Object.keys(issues).length && { controlIssues: issues }) };
}
