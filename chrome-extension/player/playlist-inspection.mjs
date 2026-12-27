import { chooseControl, hidden, usable } from './dom.mjs';

// A snapshot of the UI the tester opened. A popup may belong to a different
// song or a library row. None of these observations authorizes a click.
function visible(root, selector) {
  return [...root.querySelectorAll(selector)].filter(node => !hidden(node));
}

function label(item) {
  return (item.getAttribute('aria-label') || item.querySelector('.text')?.textContent ||
    item.textContent || '').trim().replace(/\s+/g, ' ');
}

function optionId(option) {
  const candidates = [option.getAttribute('playlist-id'), option.getAttribute('data-playlist-id')];
  for (const link of option.querySelectorAll('a[href]')) {
    const url = new URL(link.href, location.href);
    if (url.origin === 'https://music.youtube.com' && url.pathname === '/playlist') {
      candidates.push(...url.searchParams.getAll('list'));
    }
  }
  const ids = new Set(candidates.filter(id => /^[\w-]{1,180}$/.test(id || '')));
  if (ids.size === 1) return [...ids][0];
}

export function inspectPlaylist({ bar, ambiguous }) {
  const menuButton = ambiguous ? 'ambiguous' : chooseControl([
    ...(bar?.querySelectorAll('ytmusic-menu-renderer.menu button, .menu[role="button"]') || []),
  ]).status;
  const menus = visible(document, 'ytmusic-menu-popup-renderer');
  const dialogs = visible(document, 'ytmusic-add-to-playlist-renderer');
  const summary = { menuButton, menus: menus.length, dialogs: dialogs.length };
  if (menus.length === 1) {
    // The Korean queue command also contains "재생목록에 추가".
    const items = visible(menus[0], 'ytmusic-menu-service-item-renderer').filter(usable);
    const labels = items.map(label);
    summary.saveItems = labels.filter(text => ['재생목록에 저장', 'Save to playlist', 'Add to playlist'].includes(text)).length;
    summary.queueItems = labels.filter(text => ['현재 재생목록에 추가', 'Add to queue'].includes(text)).length;
  }
  if (dialogs.length === 1) {
    const options = visible(dialogs[0], 'ytmusic-playlist-add-to-option-renderer');
    summary.options = options.length;
    summary.distinctIds = new Set(options.map(optionId).filter(Boolean)).size;
    summary.selectionSignals = options.filter(option => {
      const selector = '[aria-checked="true"], [aria-checked="false"], [aria-pressed="true"], [aria-pressed="false"]';
      return option.matches(selector) || visible(option, selector).length > 0;
    }).length;
  }
  return summary;
}
