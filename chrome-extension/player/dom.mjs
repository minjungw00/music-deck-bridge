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

export function findButton(selector, { bar } = resolveBar()) {
  return choose([...(bar?.querySelectorAll(selector) || [])]);
}

export function muteControl(bar) {
  const buttons = [...(bar?.querySelectorAll('.volume, #expand-volume') || [])];
  const route = choose(buttons);
  if (route.status !== 'hidden' || !usable(bar.querySelector('.expand-button'))) return route;
  if (!buttons.some(item => !disabled(item))) return { ...route, status: 'disabled', disabledBy: 'button' };
  return { ...route, status: 'enabled', compact: true };
}

export function volumeControlTarget(bar) {
  const sliders = [...(bar?.querySelectorAll('#volume-slider, #expand-volume-slider') || [])]
    .filter(item => item.isConnected !== false);
  const route = choose(sliders);
  // A closed compact menu can proxy through the layout-hidden desktop
  // slider. Explicit visibility locks and disabled controls still apply.
  if (route.status === 'hidden' && usable(bar.querySelector('.expand-button')) &&
      collapsed(bar.querySelector('#expanding-menu, ytmusic-player-expanding-menu'))) {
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
