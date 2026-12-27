import { siteController } from './site.mjs';
import { isMini, compactMini, miniSelector, miniControls, miniTitle, miniArtist, miniActions, miniMode } from './miniplayer.mjs';

const barSelector = 'ytmusic-player-bar, ' + miniSelector;
function exclusion(bar) {
  if (bar.isConnected === false) return 'detached';
  if (bar.hidden || bar.closest?.('[hidden]')) return 'hidden';
  if (bar.closest?.('[inert]')) return 'inert';
  if (bar.closest?.('[aria-hidden="true"]')) return 'aria-hidden';
  if (bar.checkVisibility?.({ visibilityProperty: true }) === false || bar.getClientRects?.().length === 0) {
    // A display:contents host has no box even when its children do.
    if (globalThis.getComputedStyle?.(bar).display === 'contents' &&
        [...bar.children].some(child => !hidden(child))) return null;
    return 'layout';
  }
  return null;
}

export function resolveBar() {
  const all = [...document.querySelectorAll(barSelector)];
  const bars = all.filter(bar => !exclusion(bar));
  if (bars.length < 2) return { bar: bars[0], all, eligible: bars.length };
  const owners = bars.filter(bar => bar.querySelector('#movie_player') ||
    [...bar.querySelectorAll('video, audio')].some(media => media.readyState > 0));
  return { all, eligible: bars.length, ...(owners.length === 1 ? { bar: owners[0] } : { ambiguous: true }) };
}

export function inspectBar({ bar, all, eligible, ambiguous }) {
  const sample = bar || (all.length === 1 ? all[0] : null);
  return { found: all.length, eligible, ambiguous: !!ambiguous,
    kind: !sample ? null : isMini(sample) ? 'mini' : 'classic',
    layout: isMini(sample) ? (sample.querySelector('.ytMusicSmallViewportMiniplayerPlayPauseButton') ? 'compact' :
      sample.querySelector('.ytmusicPlayerControlsPlayPauseButton') ? 'wide' : null) : null,
    excluded: sample ? exclusion(sample) : null,
    display: sample && getComputedStyle(sample).display,
    hasClientRects: sample && sample.getClientRects().length > 0,
    openShadow: sample && !!sample.shadowRoot,
    toggles: sample && transportButton('toggle', { bar: sample }).count };
}

export function activeBar() { return resolveBar().bar; }
export function mediaFor(bar) {
  const all = [...document.querySelectorAll('video, audio')].filter(item => {
    const owner = item.closest?.(barSelector);
    return !owner || owner === bar;
  });
  return all.find(item => item.readyState > 0 && !item.paused) ||
    all.find(item => item.readyState > 0 && Number.isFinite(item.duration)) || all[0];
}
export function apiFor(bar) {
  const api = bar?.querySelector?.('#movie_player') || document.querySelector('#movie_player');
  const owner = api?.closest?.(barSelector);
  return !owner || owner === bar ? api : null;
}
export function hidden(element) {
  return element.hidden || element.closest?.('[hidden], [inert], [aria-hidden="true"]') ||
    element.checkVisibility?.({ visibilityProperty: true }) === false || element.getClientRects?.().length === 0;
}
export function disabledBy(element) {
  const aria = element.getAttribute('aria-disabled');
  if (element.disabled || element.hasAttribute?.('disabled') || aria === 'true') return 'button';
  if (element.closest?.('[disabled]')) return 'ancestor';
  const owner = element.closest?.('[aria-disabled="true"]');
  if (!owner) return null;
  if (owner.localName !== 'ytmusic-player-bar' || owner.parentElement?.closest('[aria-disabled="true"]')) return 'ancestor';
  return aria === 'false' ? null : 'bar';
}
export function disabled(element) { return Boolean(disabledBy(element)); }
export function usable(button) { return button && !hidden(button) && !disabled(button); }

// Both worlds read the same DOM. Only MAIN can decide whether the
// underlying site API is available once a route has been chosen.
function choose(buttons, lock = disabledBy) {
  const visible = buttons.filter(item => !hidden(item));
  const available = visible.filter(item => !lock(item));
  if (available.length > 1) return { status: 'ambiguous', count: buttons.length };
  const button = available[0];
  const reason = !button && visible.length ? lock(visible[0]) : null;
  return { button, count: buttons.length, disabledBy: reason === 'bar' ? 'ancestor' : reason,
    barOnly: reason === 'bar' && visible.length === 1,
    status: button ? 'enabled' : visible.length ? 'disabled' : buttons.length ? 'hidden' : 'missing' };
}

const classicTransport = { next: '.next-button', prev: '.previous-button', toggle: '.play-pause-button' };

export function transportButton(type, { bar } = resolveBar()) {
  const selectors = isMini(bar) ? miniControls : classicTransport;
  const selector = selectors[type === 'play' ? 'toggle' : type];
  return choose([...(bar?.querySelectorAll(selector) || [])]);
}

// The mobile-style classic bar keeps the desktop controls in the DOM
// under folded groups. Identify it by the active replacement, not width.
export function compactClassic(bar) {
  return bar?.hasAttribute?.('is-mweb-player-bar-modernization-enabled') &&
    transportButton('toggle', { bar }).button?.id === 'play-pause-button-mweb';
}

export function foldedClassicVolume(bar) {
  if (!compactClassic(bar)) return false;
  const group = bar.querySelector('#right-controls');
  if (!group || getComputedStyle(group).display !== 'none') return false;
  return ['#volume-slider', '.volume'].every(selector => {
    const targets = group.querySelectorAll(selector);
    return targets.length === 1 && !disabled(targets[0]) &&
      !targets[0].closest('[hidden],[aria-hidden="true"],[inert]');
  });
}

export function muteControl(bar) {
  const buttons = [...(bar?.querySelectorAll(isMini(bar) ? miniControls.mute : '.volume, #expand-volume') || [])];
  const route = choose(buttons);
  if (isMini(bar) || route.status !== 'hidden' || !usable(menuOpener(bar))) return route;
  if (!buttons.some(item => !disabled(item))) return { ...route, status: 'disabled', disabledBy: 'button' };
  return { ...route, status: 'enabled', compact: true };
}

const sliderSelector = '#volume-slider, #expand-volume-slider';
export function isVolumeSlider(node) {
  return node?.matches?.(sliderSelector + ', ' + miniControls.volume) ?? (node?.id === 'volume-slider' || node?.id === 'expand-volume-slider');
}

export function displayedVolume(slider) {
  const value = slider?.getAttribute('aria-valuenow');
  return value == null || value === '' ? null : Number(value);
}

export function volumeControlTarget(bar) {
  const sliders = [...(bar?.querySelectorAll(isMini(bar) ? miniControls.volume : sliderSelector) || [])]
    .filter(item => item.isConnected !== false);
  const route = choose(sliders);
  if (isMini(bar)) {
    // The native range lives inside a hover popup. Only use that specific
    // closed popup when its mute trigger is visible and interactive.
    const slider = sliders[0];
    if (route.status === 'hidden' && sliders.length === 1 && !disabled(slider) &&
        !slider.closest('[hidden], [inert], [aria-hidden="true"]') &&
        getComputedStyle(slider.closest('.ytMusicMiniPlayerVolumePopup')).display === 'none' &&
        muteControl(bar).button) return { ...route, status: 'enabled', button: slider };
    return route;
  }
  // A closed compact menu can proxy through the layout-hidden desktop
  // slider. Explicit visibility locks and disabled controls still apply.
  if (route.status === 'hidden' && usable(menuOpener(bar)) &&
      collapsed(bar.querySelector(menuSelector))) {
    const slider = sliders.find(item => item.id === 'volume-slider' && !item.hidden &&
      !item.closest?.('[hidden], [inert], [aria-hidden="true"]') && !disabled(item));
    if (slider) return { ...route, button: slider, status: 'enabled' };
  }
  return route;
}

export function collapsed(menu) {
  return menu?.hidden || menu?.getAttribute('aria-hidden') === 'true';
}

// Only the site's responsive fold may hide this group or its parent.
function ratingGroup(bar, renderer, mini) {
  const group = mini ? 'yt-video-action-bar-view-model.ytMusicMiniPlayerActionBar' :
    'ytmusic-like-button-renderer#like-button-renderer.thumbs';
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
    for (let node = buttons[0]; node !== renderer; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.visibility !== 'visible' || style.display === 'none') return false;
    }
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
      for (let node = shape; node !== renderer; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (disabled(node) || style.visibility !== 'visible' || style.display === 'none') return;
      }
    }
  }
  return renderer;
}

export function ratingControl(kind, bar = activeBar()) {
  const owners = new Map();
  const mini = isMini(bar);
  const groups = bar?.querySelectorAll(mini ? miniActions : 'ytmusic-like-button-renderer') || [];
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
  const route = choose([...owners.keys()], button => {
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

const menuSelector = '#expanding-menu, ytmusic-player-expanding-menu';
const menuOpener = bar => bar.querySelector('.expand-button');

export function ownsMenu({ bar, menu, opener }) {
  return bar.contains(menu) && menuOpener(bar) === opener && usable(opener);
}

export function adShowing() {
  return Boolean(document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting'));
}

function labelText(node) {
  return node?.textContent?.replace(/\s+/g, ' ').trim() || '';
}

// A visible fallback title is useful for display while the main label
// mounts. A blank primary label must still withhold song authorization.
export function songTitle(bar, requirePrimary = false) {
  if (isMini(bar)) return labelText(bar.querySelector(miniTitle));
  const primary = bar?.querySelector('.title.ytmusic-player-bar');
  const title = labelText(primary);
  return title || (primary && requirePrimary ? '' : labelText(bar?.querySelector('.title')));
}

export function songLabels(bar) {
  const byline = labelText(bar?.querySelector(isMini(bar) ? miniArtist : '.byline'));
  return { title: songTitle(bar), artist: byline.split(/ •(?: |$)/, 1)[0] };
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

export function queueRoute(command, details, { bar, ambiguous }) {
  if (isMini(bar)) {
    const route = choose([...bar.querySelectorAll(miniControls[command])]);
    const { button, status, count, disabledBy } = route;
    Object.assign(details, { button: status, buttonCount: count, disabledBy });
    if (!button) return null;
    const site = siteController(apiFor(bar), mediaFor(bar));
    const queue = site && site.controller.queue?.store === site.controller.store ? site.state?.queue : undefined;
    const mode = miniMode(command, button, queue);
    if (mode == null) { details.button = 'missing'; return null; }
    return { bar, button, owner: bar, mode };
  }
  const buttons = [...(bar?.querySelectorAll(`yt-icon-button.${command}, #expand-${command}`) || [])];
  const visible = buttons.filter(item => !hidden(item));
  details.buttonCount = buttons.length;
  details.button = ambiguous ? 'ambiguous' : buttons.length ? 'hidden' : 'missing';
  for (const button of visible.length ? visible : buttons) {
    const nested = button.closest('ytmusic-player-controls');
    const owner = nested && (command === 'repeat' ? nested.repeatMode != null : nested.shuffleOn != null)
      ? nested : bar;
    const locked = [bar, nested].some(item => command === 'repeat' ? item?.isRepeatButtonDisabled === true :
      item?.isShuffleDisabled === true || item?.isShuffleButtonDisabled === true);
    const menu = button.closest(menuSelector);
    let opener;
    if (!visible.length) {
      if (!collapsed(menu) || button.id !== 'expand-' + command || button.hidden ||
          button.closest('[inert]') || button.closest('[hidden], [aria-hidden="true"]') !== menu) continue;
      opener = menuOpener(bar);
      if (!opener || hidden(opener)) continue;
    }
    const lock = disabledBy(button) || (opener && disabledBy(opener));
    if (locked || lock) {
      details.button = 'disabled';
      details.disabledBy = locked || lock === 'button' ? 'button' : 'ancestor';
      continue;
    }
    const mode = command === 'repeat' ? owner.repeatMode : shuffleMode(owner, button);
    details.button = 'missing';
    details.disabledBy = null;
    if (command === 'repeat' ? ['NONE', 'ALL', 'ONE'].includes(mode) : typeof mode === 'boolean') {
      details.button = 'enabled';
      return { bar, owner, button, mode, menu, opener };
    }
  }
  return null;
}
function shuffleMode(owner, button) {
  const pressed = button.getAttribute('aria-pressed') ?? button.querySelector?.('button')?.getAttribute('aria-pressed');
  if (pressed === 'true' || pressed === 'false') return pressed === 'true';
  return owner.shuffleOn;
}
