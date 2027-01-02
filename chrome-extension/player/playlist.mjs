import { coveredSave } from './playlist-covered.mjs';
import { menus, choosers, onlyChooser, chooserForSong, openSaveMenu, waitForChoices, selectedChoice, closeChooser } from './playlist-chooser.mjs';
import { resolveBar, transportButton, usable } from './dom.mjs';
import { containsTrack, inspectToggle } from './playlist-membership.mjs';
import { currentVideo, expandedPanel, expandedTitle, expectPlaylistChange,
  model, playlistMenu, readable } from './playlist-inspection.mjs';
import { readPlayer } from './state.mjs';
import { pageNow, ticks } from './timing.mjs';
import { editAndObserve, takeEditResult, watchDirectSave } from './playlist-result.mjs';
import { cancelPlaylistRefresh, playPlaylist, prepareRemoval, readEditedPlaylist, refreshCoveredPlaylist,
  removalEvidence, sameRemoval } from './playlist-commands.mjs';

const pending = Symbol.for('music-deck-bridge.playlist');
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
  // Accept a destination observation only for the original pending toggle.
  if (mode === 'save' && (phase === 'waiting' || phase === 'listed')) {
    if (!previous?.waitingForChooser || previous.nonce !== nonce || previous.mode !== mode ||
        !request.toggle || !previous.toggle || previous.id !== id || previous.videoId !== videoId ||
        previous.interrupted || choosers().length || !matches(request, previous.bar)) return false;
    if (phase === 'listed') previous.listed = true;
    return true;
  }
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
      return inspectToggle(id, videoId, previous?.nonce === nonce ? previous.layout : undefined, recover, request.expected);
    }
    if (phase !== 'edited' || !['present', 'absent'].includes(request.before)) return failure;
    expectPlaylistChange(request);
    return { ok: true };
  }
  if (mode === 'membership') {
    const bar = previous?.nonce === nonce ? previous.bar : playlistPlayer().bar;
    return bar && matches(request, bar) ? { ok: true } : changed;
  }
  if (phase === 'commit' || phase === 'cancel') return finishEdit(request, previous);
  if (phase !== 'prepare' || previous || menus().length || choosers().length) return failure;
  if (request.visibleMenu && document.hidden) return changed;
  const { bar, api } = playlistPlayer();
  if ((!bar && !request.remote) || !matches(request, bar)) return changed;
  if (mode === 'list') {
    if (!playlistMenu(bar, videoId).button) return failure;
    const result = libraryPlaylists();
    return matches(request, bar) ? result : changed;
  }
  return prepareEdit(request, bar, api);
}

async function finishEdit(request, previous) {
  const { mode, id, videoId, nonce, phase } = request;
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
  previous.release(!previous.interrupted);
  if (!unchanged) return changed;
  if (previous.covered) {
    const covered = previous.covered;
    if (phase !== 'commit' || mode !== 'save' || menus().length || choosers().length ||
        !matches(request, bar, previous) || !covered.valid()) return changed;
    if (covered.data.containsSelectedVideos === 'ALL' || containsTrack(id, videoId)) return { ok: true, status: 'exists' };
    const status = await editAndObserve({ covered, name: covered.name }, request);
    return status === 'failed' ? failure : { ok: true, status };
  }
  if (!onlyChooser(dialog)) return changed;
  if (phase !== 'commit' || mode !== 'save' || !matches(request, bar, previous)) {
    closeChooser(dialog);
    return changed;
  }
  const { choice, exists } = selectedChoice(previous) || {};
  if (!choice) return changed;
  if (exists) {
    closeChooser(dialog);
    return { ok: true, status: 'exists' };
  }
  if (!matches(request, bar, previous) || !usable(button)) return changed;
  // Missing membership evidence is common. Send exactly one request and
  // never accept an override prompt or retry an uncertain delivery.
  const status = await editAndObserve(choice, request);
  return status === 'failed' ? failure : { ok: true, status };
}

// A prepared task outlives a single injection. Release it on cancellation,
// timeout or commit, and dismiss only the UI this task still owns.
function beginTask(task, request) {
  const { mode } = task;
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
  function interrupt(event) {
    if (!event.isTrusted) return;
    task.interrupted = true;
    // Navigation cancels the edit too, but doesn't take over the chooser.
    if (mode !== 'save' || task.takenOver) return;
    const path = event.composedPath();
    const activation = event.type !== 'keydown' || ['Enter', ' '].includes(event.key);
    task.takenOver = !activation || !['next', 'prev'].some(type =>
      path.includes(transportButton(type, task).button));
  }
  for (const event of ['pointerdown', 'keydown', 'click']) {
    window.addEventListener(event, interrupt, { capture: true, signal: controller.signal });
  }
  const active = () => !task.interrupted && window[pending] === task && pageNow(request.pageClock) < request.dispatchBy;
  const valid = () => active() && matches(request, task.bar);
  let chooserRequested = false;
  // Both the visible link and Music's temporary renderer can save
  // directly instead of returning a chooser.
  async function openChooser(link, find) {
    const hint = mode === 'save' ? watchDirectSave(libraryPlaylists(), request.id,
      request.covered ? controller.signal : undefined) : undefined;
    chooserRequested = true;
    link.click();
    task.waitingForChooser = true;
    try {
      return await waitFor(() => {
        const choice = find();
        if (choice !== undefined) return choice;
        if (task.listed || hint?.()) {
          task.directSave = true;
          return null;
        }
      });
    } finally { task.waitingForChooser = false; }
  }
  function stopped() {
    // Music may save as soon as the chooser is requested. Even a trusted
    // Next click can interrupt the wait after that side effect. Guard the
    // original song without committing a choice or claiming success.
    if (mode === 'save' && chooserRequested) return { ok: true, status: 'requested' };
    return pageNow(request.pageClock) < request.dispatchBy ? changed : timeout;
  }
  async function waitFor(find, { navigating = false } = {}) {
    while (navigating ? active() : valid()) {
      const result = find();
      if (result !== undefined) return result;
      await waitForRender();
    }
  }
  return { valid, waitFor, stopped, openChooser };
}

async function dismissLateChooser(task, request) {
  if (task.takenOver) return;
  if (!task.interrupted) {
    const video = currentVideo(playlistObservation(task) || playlistPlayer());
    if (!video || video === task.videoId) return;
  }
  // Keep the original input listeners and deadline. Never resume selection.
  const end = ticks() + 1500;
  let dialog;
  while (window[pending] === task && !task.takenOver && ticks() < end &&
         pageNow(request.pageClock) < request.dispatchBy) {
    const open = choosers();
    if (open.length > 1 || menus().length || (dialog && dialog !== open[0])) return;
    dialog = open[0];
    if (dialog && model(dialog)?.playlists?.length) {
      if (chooserForSong(dialog, task.videoId)) closeChooser(dialog);
      return;
    }
    await waitForRender();
  }
}

async function prepareEdit(request, bar, api) {
  const { mode, id, videoId, nonce } = request;
  const task = { nonce, bar, api, id, videoId, mode, toggle: request.toggle, remote: request.remote };
  const { valid, waitFor, stopped, openChooser } = beginTask(task, request);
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
      task.covered = await coveredSave(trigger, request, openChooser);
      if (task.listed && valid()) return { ok: true, status: 'present' };
      if (task.directSave || !valid()) return stopped();
      if (!task.covered) return needsWindow;
      ready = true;
      return { ok: true, status: 'ready' };
    }
    const item = await openSaveMenu(task, trigger, waitFor);
    if (!item || !valid()) return stopped();
    delete task.dismiss;
    const dialog = await openChooser(item.querySelector('#navigation-endpoint') || item, () => choosers()[0]);
    if (task.listed && valid()) {
      if (dialog && onlyChooser(dialog) && chooserForSong(dialog, videoId)) closeChooser(dialog);
      return { ok: true, status: 'present' };
    }
    if (!dialog || choosers().length !== 1 || !valid()) {
      if (mode === 'save' && (!dialog || onlyChooser(dialog))) await dismissLateChooser(task, request);
      return stopped();
    }
    if (mode === 'choose') return { ok: true, status: 'choose' };
    const options = await waitForChoices(task, dialog, waitFor);
    if (!options || !valid() || !onlyChooser(dialog)) {
      if (task.interrupted && onlyChooser(dialog)) {
        delete task.dismiss;
        await dismissLateChooser(task, request);
      }
      return stopped();
    }
    const choice = options.find(row => row.id === id);
    if (!choice) return failure;
    Object.assign(task, { dialog, button: choice.button });
    ready = true;
    return { ok: true, status: 'ready' };
  } finally {
    if (!ready) task.release();
  }
}
