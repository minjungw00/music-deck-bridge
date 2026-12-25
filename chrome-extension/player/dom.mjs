export function resolveBar() {
  const bars = [...document.querySelectorAll('ytmusic-player-bar')].filter(bar =>
    bar.isConnected !== false && !bar.hidden && !bar.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
    bar.checkVisibility?.({ visibilityProperty: true }) !== false && bar.getClientRects?.().length !== 0);
  if (bars.length < 2) return { bar: bars[0] };
  const owners = bars.filter(bar => bar.querySelector('#movie_player') ||
    [...bar.querySelectorAll('video, audio')].some(media => media.readyState > 0));
  return owners.length === 1 ? { bar: owners[0] } : { ambiguous: true };
}
export function activeBar() { return resolveBar().bar; }
export function mediaFor(bar) {
  const all = [...document.querySelectorAll('video, audio')].filter(item => {
    const owner = item.closest?.('ytmusic-player-bar');
    return !owner || owner === bar;
  });
  return all.find(item => item.readyState > 0 && !item.paused) ||
    all.find(item => item.readyState > 0 && Number.isFinite(item.duration)) || all[0];
}
export function apiFor(bar) {
  const api = bar?.querySelector?.('#movie_player') || document.querySelector('#movie_player');
  const owner = api?.closest?.('ytmusic-player-bar');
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
  const button = visible.find(item => !lock(item));
  const reason = !button && visible.length ? lock(visible[0]) : null;
  return { button, count: buttons.length, disabledBy: reason === 'bar' ? 'ancestor' : reason,
    barOnly: reason === 'bar' && visible.length === 1,
    status: button ? 'enabled' : visible.length ? 'disabled' : buttons.length ? 'hidden' : 'missing' };
}

export function transportButton(type, { bar } = resolveBar()) {
  const selector = type === 'next' ? '.next-button' : type === 'prev' ? '.previous-button' : '.play-pause-button';
  return choose([...(bar?.querySelectorAll(selector) || [])]);
}

export function muteControl(bar) {
  const buttons = [...(bar?.querySelectorAll('.volume, #expand-volume') || [])];
  const route = choose(buttons);
  if (route.status !== 'hidden' || !usable(menuOpener(bar))) return route;
  if (!buttons.some(item => !disabled(item))) return { ...route, status: 'disabled', disabledBy: 'button' };
  return { ...route, status: 'enabled', compact: true };
}

const sliderSelector = '#volume-slider, #expand-volume-slider';
export function isVolumeSlider(node) {
  return node?.matches?.(sliderSelector) ?? (node?.id === 'volume-slider' || node?.id === 'expand-volume-slider');
}

export function displayedVolume(slider) {
  const value = slider?.getAttribute('aria-valuenow');
  return value == null || value === '' ? null : Number(value);
}

export function volumeControlTarget(bar) {
  const sliders = [...(bar?.querySelectorAll(sliderSelector) || [])]
    .filter(item => item.isConnected !== false);
  const route = choose(sliders);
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

export function ratingControl(kind, bar = activeBar()) {
  const owners = new Map();
  for (const renderer of bar?.querySelectorAll('ytmusic-like-button-renderer') || []) {
    const buttons = renderer.querySelectorAll(`#button-shape-${kind} button, #${kind}-button button, .${kind} button`);
    for (const button of buttons.length ? buttons : renderer.querySelectorAll(`#${kind}-button, .${kind}`)) {
      owners.set(button, renderer);
    }
  }
  const route = choose([...owners.keys()], button => {
    const owner = owners.get(button);
    return owner.disabled || owner.getAttribute('aria-disabled') === 'true' ? 'ancestor' : disabledBy(button);
  });
  return { ...route, renderer: owners.get(route.button) };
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
  const primary = bar?.querySelector('.title.ytmusic-player-bar');
  const title = labelText(primary);
  return title || (primary && requirePrimary ? '' : labelText(bar?.querySelector('.title')));
}

export function songLabels(bar) {
  const byline = labelText(bar?.querySelector('.byline'));
  return { title: songTitle(bar), artist: byline.split(/ •(?: |$)/, 1)[0] };
}

export function ratingValue(renderer) {
  const value = renderer?.getAttribute('like-status');
  return ['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(value) ? value : null;
}

export function observeRating(renderer, detectSkip, observe) {
  if (!renderer || typeof MutationObserver === 'undefined') return null;
  const observer = new MutationObserver(observe);
  observer.observe(renderer, { subtree: true, attributeOldValue: true, attributeFilter: ['like-status', 'aria-pressed'] });
  if (detectSkip) {
    const bar = renderer.closest('ytmusic-player-bar');
    for (const label of bar.querySelectorAll('.title, .byline')) {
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
  const ratings = records.filter(record => record.target === renderer && record.attributeName === 'like-status');
  const first = ratings[0];
  if (!first || first.oldValue !== previous || records.indexOf(first) >= change) return false;
  const value = ratings.length > 1 ? ratings[1].oldValue : ratingValue(renderer);
  return value === 'DISLIKE';
}

export function queueRoute(command, details, { bar, ambiguous }) {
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
    details.button = 'enabled';
    details.disabledBy = null;
    if (command === 'repeat' ? ['NONE', 'ALL', 'ONE'].includes(mode) : typeof mode === 'boolean') {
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
