import { siteQueue, queueMode } from './site.mjs';
import { isMini, miniSelector, miniControls, miniTitle, miniArtist, miniMode } from './miniplayer.mjs';

export const barSelector = 'ytmusic-player-bar, ' + miniSelector;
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
  if (!owners.length && bars.length === 2) {
    const bar = compactMirrorOwner(bars);
    if (bar) return { all, eligible: bars.length, bar };
  }
  return { all, eligible: bars.length, ...(owners.length === 1 ? { bar: owners[0] } : { ambiguous: true }) };
}

// Music mounts a second copy of the compact bar inside the player page.
// Only collapse this specific pair sharing one external player and layout.
function compactMirrorOwner(bars) {
  const top = bars.find(bar => bar.matches?.('ytmusic-player-bar#top-player-bar'));
  const main = bars.find(bar => bar.matches?.('ytmusic-app-layout > ytmusic-player-bar:not(#top-player-bar)'));
  const page = top?.closest('ytmusic-player-page');
  if (!page || !main || page.closest('ytmusic-app-layout') !== main.parentElement ||
      !compactClassic(top) || !compactClassic(main) || top.playerApi !== main.playerApi) return;
  const movies = document.querySelectorAll('#movie_player');
  if (movies.length !== 1 || !main.parentElement.contains(movies[0]) || movies[0].closest(barSelector)) return;
  const { title, artist } = songLabels(main);
  const mirror = songLabels(top);
  if (title && title === mirror.title && artist === mirror.artist) return main;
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
export function chooseControl(buttons, lock = disabledBy) {
  const visible = buttons.filter(item => !hidden(item));
  const available = visible.filter(item => !lock(item));
  if (available.length > 1) return { status: 'ambiguous', count: buttons.length };
  const button = available[0];
  const reason = !button && visible.length ? lock(visible[0]) : null;
  return { button, count: buttons.length, disabledBy: reason === 'bar' ? 'ancestor' : reason,
    barOnly: reason === 'bar' && visible.length === 1,
    status: button ? 'enabled' : visible.length ? 'disabled' : buttons.length ? 'hidden' : 'missing' };
}

export function controlDiagnostic({ status, count, disabledBy }) {
  return { button: status, buttonCount: count, disabledBy };
}

const classicTransport = { next: '.next-button', prev: '.previous-button', toggle: '.play-pause-button' };

export function transportButton(type, { bar } = resolveBar()) {
  const selectors = isMini(bar) ? miniControls : classicTransport;
  const selector = selectors[type === 'play' ? 'toggle' : type];
  return chooseControl([...(bar?.querySelectorAll(selector) || [])]);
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
  const route = chooseControl(buttons);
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
  const route = chooseControl(sliders);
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

export function queueRoute(command, details, { bar, ambiguous }) {
  if (isMini(bar)) {
    const route = chooseControl([...bar.querySelectorAll(miniControls[command])]);
    const { button } = route;
    Object.assign(details, controlDiagnostic(route));
    if (!button) return null;
    const site = siteQueue(apiFor(bar), mediaFor(bar));
    const mode = miniMode(command, button, site?.modes);
    if (mode == null) { details.button = 'missing'; return null; }
    return { bar, button, owner: bar, mode, site: queueMode(command, site?.modes) === mode ? site : undefined };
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
    let lock = disabledBy(button);
    if (opener && !lock) {
      lock = disabledBy(opener);
      for (const other of buttons) {
        if (lock) break;
        if (other !== button) lock = disabledBy(other);
      }
    }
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
