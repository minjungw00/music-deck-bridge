import { dispatchCovered } from './playlist-covered.mjs';
import { visible } from './playlist-inspection.mjs';
import { pageNow } from './timing.mjs';

const normalize = text => text.replace(/\s+/g, ' ').trim();
const selector = 'yt-notification-action-renderer tp-yt-paper-toast, ytmusic-notification-text-renderer tp-yt-paper-toast';

function notifications() {
  const messages = new Map();
  for (const toast of visible(document, selector)) {
    if (!toast.opened && !toast.classList.contains('paper-toast-open')) continue;
    // Read only the notification, excluding Change, Undo and other actions.
    const label = toast.querySelector('#text') || toast.querySelector('#label');
    const subtitle = toast.querySelector('#sub-text:not([hidden])');
    if (label) messages.set(toast, normalize(label.textContent + ' ' + (subtitle?.textContent || '')));
  }
  return messages;
}

function classify(message, destination, mode) {
  const text = message.replace(/[.!]$/, '');
  if (mode === 'remove') {
    if (destination && [normalize(destination) + '에서 삭제되었습니다', 'Removed from ' + normalize(destination)].includes(text)) {
      return 'removed';
    }
    if (/^(?:재생목록에서 (?:트랙이 |곡이 )?(?:삭제|제거)되었습니다|Removed from playlist)$/i.test(text)) return 'removed';
    if (/^(?:재생목록에서 (?:삭제|제거)하지 못했습니다|Couldn't remove from playlist)$/i.test(text)) return 'failed';
    return;
  }
  if (/^(?:이미 재생목록에 추가된 트랙입니다|(?:This )?(?:song|track) is already in (?:this|the) playlist|Already in playlist)$/i.test(text)) {
    return 'exists';
  }
  if (/^(?:재생목록에 추가하지 못했습니다|재생목록에 저장하지 못했습니다|Couldn't (?:add to|save to) playlist)$/i.test(text)) {
    return 'failed';
  }
  // A generic "Saved" can belong to another action in the same tab.
  const name = normalize(destination);
  for (const title of [name, '"' + name + '"', '“' + name + '”', '‘' + name + '’']) {
    if (text === 'Saved to ' + title || text === 'Added to ' + title ||
        text === title + '에 저장되었습니다' || text === title + ' 재생목록에 저장되었습니다' ||
        text === title + '에 추가되었습니다' || text === title + ' 저장되었습니다') return 'saved';
  }
}

// Covered Music windows can publish a notification without painting it.
function watchAppNotification(signal, receive) {
  document.addEventListener('yt-action', event => {
    if (event.target.localName !== 'ytmusic-app' || event.detail?.actionName !== 'yt-open-popup-action') return;
    const popup = event.detail.args?.[0]?.openPopupAction?.popup;
    const runs = popup?.notificationActionRenderer?.responseText?.runs;
    if (Array.isArray(runs) && runs.every(run => typeof run?.text === 'string')) {
      receive(normalize(runs.map(run => run.text).join('')));
    }
  }, { capture: true, signal });
}

// A notification while opening the chooser is not a receipt for an ID.
// It can only move an unconfirmed save to read-only verification sooner.
export function watchDirectSave({ options, truncated }, id, signal) {
  if (truncated) return;
  const destination = options.find(row => row.id === id)?.name;
  if (!destination || options.some(row => row.id !== id && normalize(row.name) === normalize(destination))) return;
  const before = notifications();
  let announced = false;
  if (signal) watchAppNotification(signal, text => {
    if (classify(text, destination, 'save') === 'saved') announced = true;
  });
  return () => {
    if (announced) return true;
    for (const [toast, text] of notifications()) {
      if (before.get(toast) !== text && classify(text, destination, 'save') === 'saved') return true;
    }
    return false;
  };
}

// The site can reuse a toast or insert one synchronously during the click.
// Keep the text in the page. Only a bounded result code crosses the bridge.
const receipt = Symbol.for('music-deck-bridge.playlist-receipt');

export function takeEditResult({ nonce, id, mode, videoId }) {
  const saved = window[receipt];
  if (!saved || saved.nonce !== nonce || saved.id !== id || saved.mode !== mode || saved.videoId !== videoId) return;
  delete window[receipt];
  return saved;
}

export function editAndObserve(choice, request) {
  const before = notifications();
  const now = () => pageNow(request.pageClock);
  const end = Math.min(now() + 1600, (request.expiresAt ?? Infinity) - 300);
  if (now() >= request.dispatchBy) return 'failed';
  let complete;
  const result = new Promise(resolve => { complete = resolve; });
  const observer = new MutationObserver(records => {
    // Ignore unrelated player progress and animation changes.
    if (records.some(record => record.type !== 'attributes' ||
        record.target.closest('tp-yt-paper-toast, yt-notification-action-renderer, ytmusic-notification-text-renderer'))) check();
  });
  const timer = setTimeout(() => finish(observedResult()), Math.max(0, end - now()));
  // Give Music a chance to reject an optimistic update. A complete
  // change can then settle removal even if no notification is rendered.
  const verify = choice.removed && setTimeout(() => {
    if (observedResult() === 'removed') finish('removed');
  }, 400);
  function observedResult() {
    return choice.removed?.() ? 'removed' : 'requested';
  }
  const events = new AbortController();
  function cleanup() {
    observer.disconnect();
    events.abort();
    clearTimeout(timer);
    clearTimeout(verify);
  }
  function finish(status) {
    cleanup();
    complete(status);
  }
  function check() {
    if (now() >= end) return finish(observedResult());
    const statuses = new Set();
    for (const [toast, text] of notifications()) {
      if (before.get(toast) === text) continue;
      const status = classify(text, choice.name, request.mode);
      if (status) statuses.add(status);
    }
    if (statuses.size) finish(statuses.size === 1 ? statuses.values().next().value : 'requested');
  }
  for (const event of ['pointerdown', 'keydown', 'click']) {
    window.addEventListener(event, e => { if (e.isTrusted) finish('requested'); },
      { capture: true, signal: events.signal });
  }
  // A covered tab may publish Music's notification but never paint the
  // toast. Only consider new app notifications during this edit.
  if (choice.covered) {
    watchAppNotification(events.signal, text => {
      if (now() >= end) return;
      const status = classify(text, choice.covered.name, request.mode);
      if (status) finish(status);
    });
  }
  observer.observe(document.body, { childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ['aria-hidden', 'hidden', 'class'] });
  try {
    if (choice.covered) {
      if (!dispatchCovered(choice.covered)) { cleanup(); return 'failed'; }
    } else choice.button.click();
  } catch (error) { cleanup(); throw error; }
  check();
  if (!request.deferResult) return result;
  // A throttled page may not run its observation timer in time for the
  // bridge. Acknowledge only after click() returned, then observe separately.
  const { nonce, id, mode, videoId } = request;
  window[receipt] = { nonce, id, mode, videoId, result, entry: choice.entry };
  return 'sent';
}
