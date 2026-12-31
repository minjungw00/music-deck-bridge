import { coveredSave } from './playlist-covered.mjs';
import { chooseControl, resolveBar, usable } from './dom.mjs';
import { containsTrack, inspectToggle } from './playlist-membership.mjs';
import { currentVideo, expandedPanel, expandedTitle, expectPlaylistChange,
  menuItems, model, playlistMenu, playlistRows, readable, visible } from './playlist-inspection.mjs';
import { readPlayer } from './state.mjs';
import { pageNow } from './timing.mjs';
import { editAndObserve, takeEditResult } from './playlist-result.mjs';
import { cancelPlaylistRefresh, playPlaylist, prepareRemoval, readEditedPlaylist, refreshCoveredPlaylist,
  removalEvidence, sameRemoval } from './playlist-commands.mjs';

const pending = Symbol.for('music-deck-bridge.playlist');
const menus = () => visible(document, 'ytmusic-menu-popup-renderer');
const choosers = () => visible(document, 'ytmusic-add-to-playlist-renderer');
const failure = { ok: false, reason: 'player-rejected' };
const needsWindow = { ok: false, status: 'needs-window' };
const changed = { ok: false, reason: 'player-changed' };
const timeout = { ok: false, reason: 'command-timeout' };

// Background timers can be clamped to a second. Wake on rendering as
// well, keeping a fallback for model changes that do not touch the DOM.
function waitForRender() {
  return new Promise(resolve => {
    const observer = new MutationObserver(done);
    const timer = setTimeout(done, 50);
    function done() {
      observer.disconnect();
      clearTimeout(timer);
      resolve();
    }
    observer.observe(document.body, { subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'disabled', 'aria-disabled', 'class', 'style'] });
  });
}

function destinationName(id, data, videoId, label) {
  if (!/^PL[\w-]{1,178}$/.test(id) || id !== data?.playlistId || data.isEditable === false) return;
  // Reject a stale destination or a different song even if the label matches.
  const edit = data.addToPlaylistServiceEndpoint?.playlistEditEndpoint;
  if (edit?.playlistId != null && edit.playlistId !== id) return;
  if (Array.isArray(edit?.actions) && edit.actions.some(action =>
    action?.removedVideoId != null || (action?.addedVideoId != null && action.addedVideoId !== videoId))) return;
  const name = label || data.title?.simpleText || data.title?.runs?.map(run => run.text).join('');
  if (typeof name === 'string' && name.trim()) return name.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120);
}

function destinations(dialog, videoId) {
  const { rows, linked } = playlistRows(dialog);
  const choices = [];
  for (const { option, id, data } of rows) {
    if (!linked(id)) continue;
    const name = destinationName(id, data, videoId, option.querySelector('#title')?.textContent);
    if (!name) continue;
    const button = chooseControl([...option.querySelectorAll('button')]).button;
    if (button) choices.push({ id, option, button, data, name });
  }
  return choices;
}

// Opening Music's Save menu can immediately edit the last-used list.
// Read only the library already loaded in the desktop and compact guides.
function libraryPlaylists() {
  const names = new Map();
  let truncated = false;
  function collect(entry) {
    const browse = entry?.navigationEndpoint?.browseEndpoint?.browseId;
    if (typeof browse !== 'string' || !/^VLPL[\w-]{1,178}$/.test(browse) || entry.isEditable === false) return;
    const id = browse.slice(2);
    const play = entry.mouseOverButton?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchPlaylistEndpoint;
    const title = entry.formattedTitle;
    const text = title?.simpleText ?? (Array.isArray(title?.runs) && title.runs.map(run => run?.text).join(''));
    const name = typeof text === 'string' && text.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120);
    // Both guides can be mounted. Reject conflicting copies, even if
    // another copy later repeats one of the titles.
    if (!name || (play?.playlistId != null && play.playlistId !== id) ||
        (names.has(id) && names.get(id) !== name)) {
      names.set(id, null);
      truncated = true;
    } else names.set(id, name);
  }
  for (const section of document.querySelectorAll('ytmusic-guide-section-renderer')) {
    const data = model(section);
    if (data?.continuations?.length) truncated = true;
    if (Array.isArray(data?.items)) {
      for (const item of data.items) collect(item?.guideEntryRenderer);
    }
  }
  for (const row of document.querySelectorAll('ytmusic-guide-entry-renderer')) collect(model(row));
  const options = [];
  for (const [id, name] of names) if (name) options.push({ id, name });
  return { ok: true, status: 'list', truncated, options };
}

function alreadyAdded(choice, videoId, layout) {
  if (choice.data.containsSelectedVideos === 'ALL' || [choice.option, choice.button].some(node =>
    node.matches('[aria-checked="true"], [aria-pressed="true"]'))) return true;
  return containsTrack(choice.id, videoId, layout);
}

function closeChooser(dialog) {
  const close = chooseControl([...dialog.querySelectorAll('.top-bar .close-icon button, #close-button button, button#close-button')]).button;
  if (close) close.click();
  else dialog.closest('tp-yt-paper-dialog')?.close?.();
}

// Read through Music's own modal backdrop only while observing the
// captured player. Never expose its inactive controls as available.
export function playlistObservation(task = globalThis[pending]) {
  if (!task?.layout?.inert || !task.bar || !task.layout.contains?.(task.bar) || !readable(task.bar, task.layout)) return;
  const state = readPlayer('state', undefined, { bar: task.bar });
  if (state.api === task.api) return state;
}

function playlistPlayer() {
  const scope = resolveBar();
  return readPlayer('state', undefined, { bar: scope.bar || expandedPanel(scope) });
}

// The worker revalidates the source player before committing a removal
// in another tab. That tab's own player may be paused on a different song.
function matches(request, bar, task = window[pending]) {
  if (request.remote && request.toggle && request.mode === 'remove') {
    return pageNow(request.pageClock) < request.dispatchBy;
  }
  let state = playlistPlayer();
  // Never resolve a new target behind a popup. Re-read the exact player
  // captured while interactive, including its API identity and live song.
  if (!state.bar && bar && task?.nonce === request.nonce && task.bar === bar) state = playlistObservation(task) || state;
  const watch = new URLSearchParams(location.search).get('v');
  if (task?.nonce === request.nonce && state.api !== task.api) return false;
  if (bar?.id === 'main-panel') {
    if (watch !== request.videoId || state.api !== bar.querySelector('#movie_player') ||
        !state.videoTitle || expandedTitle(bar, task?.layout) !== state.videoTitle) return false;
  }
  return state.bar === bar && state.apiReady && state.playable && currentVideo(state) === request.videoId &&
    (!watch || watch === request.videoId) && pageNow(request.pageClock) < request.dispatchBy;
}

// The worker confirms pairing and the selected track again between opening
// the site chooser and committing. Never accept a chooser left open by hand.
export async function playlistAction(request) {
  const { mode, id, videoId, nonce, phase } = request;
  if (!nonce || !['list', 'choose', 'save', 'remove', 'play', 'membership', 'toggle'].includes(mode)) return failure;
  if (['play', 'remove', 'save', 'toggle'].includes(mode) && (typeof id !== 'string' || !/^PL[\w-]{1,178}$/.test(id))) return failure;
  const previous = window[pending];
  if (phase === 'prepare' && mode !== 'membership' && mode !== 'list') cancelPlaylistRefresh();
  if (mode === 'play') return previous || menus().length || choosers().length ? failure : playPlaylist(request);
  if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return failure;
  if (phase === 'result' && (mode === 'remove' || mode === 'save')) {
    const receipt = takeEditResult(request);
    const result = await receipt?.result;
    if (request.covered && (result === 'saved' || result === 'removed')) {
      refreshCoveredPlaylist(request, result === 'removed' ? receipt.entry : undefined);
    }
    return result;
  }
  if (mode === 'remove' && phase === 'waiting') {
    return previous?.nonce === nonce && previous.mode === mode && previous.id === id &&
      previous.videoId === videoId && previous.waitingForMenu && !previous.interrupted && !menus().length;
  }
  if (mode === 'toggle') {
    if (phase === 'contains') return containsTrack(id, videoId);
    if (phase === 'inspect') {
      const recover = !previous && request.recoverEdit ? () => readEditedPlaylist(request) : undefined;
      return inspectToggle(id, videoId, previous?.nonce === nonce ? previous.layout : undefined, recover);
    }
    if (phase !== 'edited' || !['present', 'absent'].includes(request.before)) return failure;
    expectPlaylistChange(request);
    return { ok: true };
  }
  if (mode === 'membership') {
    const bar = previous?.nonce === nonce ? previous.bar : playlistPlayer().bar;
    return bar && matches(request, bar) ? { ok: true } : changed;
  }
  if (phase === 'commit' || phase === 'cancel') {
    if (!previous || previous.nonce !== nonce || previous.mode !== mode) return changed;
    const { dialog, bar, button } = previous;
    const unchanged = !previous.interrupted && previous.id === id && previous.videoId === videoId &&
      previous.toggle === request.toggle && previous.remote === request.remote;
    if (mode === 'remove') {
      const commit = unchanged && phase === 'commit' && !choosers().length &&
        (!request.toggle || inspectToggle(id, videoId, previous.layout) === 'present') &&
        sameRemoval(previous, request, menus()) && matches(request, bar);
      previous.release(commit);
      if (!commit) return changed;
      const status = await editAndObserve({ button, covered: previous.covered, entry: previous.setId,
        removed: removalEvidence(previous, request) }, request);
      if (status === 'sent') return { ok: true, status, entry: previous.setId };
      return status === 'failed' ? failure : { ok: true, status };
    }
    previous.release(true);
    if (!unchanged) return changed;
    if (previous.covered) {
      const covered = previous.covered;
      if (phase !== 'commit' || mode !== 'save' || menus().length || choosers().length ||
          !matches(request, bar, previous) || !covered.valid()) return changed;
      if (covered.data.containsSelectedVideos === 'ALL' || containsTrack(id, videoId)) return { ok: true, status: 'exists' };
      const status = await editAndObserve({ covered, name: covered.name }, request);
      return status === 'failed' ? failure : { ok: true, status };
    }
    if (choosers().length !== 1 || choosers()[0] !== dialog) return changed;
    if (phase !== 'commit' || mode !== 'save' || !matches(request, bar, previous)) {
      closeChooser(dialog);
      return changed;
    }
    const choice = destinations(dialog, videoId).find(row => row.id === id && row.button === button);
    if (!choice) return changed;
    if (alreadyAdded(choice, videoId, previous.layout)) {
      closeChooser(dialog);
      return { ok: true, status: 'exists' };
    }
    if (!matches(request, bar, previous) || !usable(button)) return changed;
    // Missing membership evidence is common. Send exactly one request and
    // never accept an override prompt or retry an uncertain delivery.
    const status = await editAndObserve(choice, request);
    return status === 'failed' ? failure : { ok: true, status };
  }
  if (phase !== 'prepare' || previous || menus().length || choosers().length) return failure;
  if (request.visibleMenu && document.hidden) return changed;
  const { bar, api } = playlistPlayer();
  if ((!bar && !request.remote) || !matches(request, bar)) return changed;
  if (mode === 'list') {
    if (!playlistMenu(bar, videoId).button) return failure;
    const result = libraryPlaylists();
    return matches(request, bar) ? result : changed;
  }
  const task = { nonce, bar, api, id, videoId, mode, toggle: request.toggle, remote: request.remote };
  const controller = new AbortController();
  const release = (committing = false) => {
    controller.abort();
    clearTimeout(timer);
    if (window[pending] === task) delete window[pending];
    if (!committing) task.dismiss?.();
  };
  const timer = setTimeout(release, ['remove', 'save'].includes(mode) ? 10000 : 5500);
  task.release = release;
  window[pending] = task;
  for (const event of ['pointerdown', 'keydown', 'click']) {
    window.addEventListener(event, e => { if (e.isTrusted) task.interrupted = true; },
      { capture: true, signal: controller.signal });
  }
  const active = () => !task.interrupted && window[pending] === task && pageNow(request.pageClock) < request.dispatchBy;
  const valid = () => active() && matches(request, task.bar);
  let chooserRequested = false;
  function openChooser(link) {
    chooserRequested = true;
    link.click();
  }
  function stopped() {
    if (pageNow(request.pageClock) < request.dispatchBy) return changed;
    // Music can save immediately instead of returning a chooser. Only an
    // explicit save that reached that action needs the uncertain-edit guard.
    if (mode === 'save' && chooserRequested && !task.interrupted) return { ok: true, status: 'requested' };
    return timeout;
  }
  async function waitFor(find, { navigating = false } = {}) {
    while (navigating ? active() : valid()) {
      const result = find();
      if (result !== undefined) return result;
      await waitForRender();
    }
  }
  let ready = false;
  try {
    if (mode === 'remove') {
      if (request.toggle && inspectToggle(id, videoId) !== 'present') return changed;
      ready = await prepareRemoval(task, request, waitFor, menus, valid) && valid();
      if (ready) return { ok: true, status: 'ready' };
      if (request.covered && task.row && valid()) return needsWindow;
      return valid() ? failure : stopped();
    }
    const trigger = playlistMenu(bar, videoId).button;
    if (!trigger) return failure;
    task.layout = trigger.closest('ytmusic-app-layout');
    if (mode === 'save' && request.covered && document.hidden) {
      task.covered = await coveredSave(trigger, request, { waitFor, openChooser });
      if (!valid()) return stopped();
      if (!task.covered) return needsWindow;
      ready = true;
      return { ok: true, status: 'ready' };
    }
    trigger.click();
    let menu;
    task.dismiss = () => {
      if (menu && !task.interrupted && menus().length === 1 && menus()[0] === menu &&
          trigger.getAttribute('aria-expanded') === 'true' && usable(trigger)) trigger.click();
    };
    const item = await waitFor(() => {
      const open = menus();
      if (open.length > 1 || choosers().length || (menu && open[0] !== menu)) return null;
      if (!open.length) return;
      menu = open[0];
      const { save } = menuItems(menu);
      if (!save.length) return;
      if (save.length !== 1) return null;
      const target = model(save[0])?.navigationEndpoint?.addToPlaylistEndpoint?.videoId;
      if (target != null) return target === videoId ? save[0] : null;
    });
    if (!item || !valid()) return stopped();
    delete task.dismiss;
    openChooser(item.querySelector('#navigation-endpoint') || item);
    const dialog = await waitFor(() => choosers()[0]);
    if (!dialog || choosers().length !== 1 || !valid()) return stopped();
    if (mode === 'choose') return { ok: true, status: 'choose' };
    task.dismiss = () => {
      if (!task.interrupted && choosers().length === 1 && choosers()[0] === dialog) closeChooser(dialog);
    };
    const options = await waitFor(() => {
      if (choosers()[0] !== dialog || choosers().length !== 1) return [];
      if (!Array.isArray(model(dialog)?.playlists)) return;
      const listed = model(dialog).playlists;
      const rendered = visible(dialog, 'ytmusic-playlist-add-to-option-renderer');
      if (listed.length && !rendered.length) return;
      if (id && listed.some(entry => entry?.playlistAddToOptionRenderer?.playlistId === id) &&
          !rendered.some(row => model(row)?.playlistId === id)) return;
      return destinations(dialog, videoId);
    });
    if (!options || !valid() || choosers()[0] !== dialog || choosers().length !== 1) {
      return stopped();
    }
    const choice = options.find(row => row.id === id);
    if (!choice) return failure;
    Object.assign(task, { dialog, button: choice.button });
    ready = true;
    return { ok: true, status: 'ready' };
  } finally {
    if (!ready) release();
  }
}
