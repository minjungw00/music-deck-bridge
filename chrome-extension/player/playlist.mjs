import { chooseControl, usable } from './dom.mjs';
import { currentVideo, inspectShelf, inspectToggle, expectPlaylistChange,
  menuItems, model, playlistRows, visible } from './playlist-inspection.mjs';
import { readPlayer } from './state.mjs';
import { pageNow } from './timing.mjs';
import { editAndObserve } from './playlist-result.mjs';
import { playPlaylist, prepareRemoval, sameRemoval } from './playlist-commands.mjs';

const pending = Symbol.for('music-deck-bridge.playlist');
const menus = () => visible(document, 'ytmusic-menu-popup-renderer');
const choosers = () => visible(document, 'ytmusic-add-to-playlist-renderer');
const failure = { ok: false, reason: 'player-rejected' };
const changed = { ok: false, reason: 'player-changed' };

function destinations(dialog, videoId) {
  const { rows, linked } = playlistRows(dialog);
  const choices = [];
  for (const { option, id, data } of rows) {
    // Ordinary playlists only. Do not treat system lists (such as Likes)
    // or text/position alone as a destination.
    if (!id?.startsWith('PL') || id !== data?.playlistId || !linked(id) || data.isEditable === false) continue;
    // Some rows also expose the edit behind the button. Reject a stale
    // destination or a different song even if the displayed row still matches.
    const edit = data.addToPlaylistServiceEndpoint?.playlistEditEndpoint;
    if (edit?.playlistId != null && edit.playlistId !== id) continue;
    if (Array.isArray(edit?.actions) && edit.actions.some(action =>
      action?.removedVideoId != null || (action?.addedVideoId != null && action.addedVideoId !== videoId))) continue;
    const button = chooseControl([...option.querySelectorAll('button')]).button;
    const label = option.querySelector('#title')?.textContent || data.title?.simpleText ||
      data.title?.runs?.map(run => run.text).join('');
    if (!button || typeof label !== 'string' || !label.trim()) continue;
    choices.push({ id, option, button, data, name: label.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 120) });
  }
  return choices;
}

function alreadyAdded(choice, videoId) {
  if (choice.data.containsSelectedVideos === 'ALL' || [choice.option, choice.button].some(node =>
    node.matches('[aria-checked="true"], [aria-pressed="true"]'))) return true;
  const ids = new URLSearchParams(location.search).getAll('list');
  if (location.pathname !== '/playlist' || ids.length !== 1 || ids[0] !== choice.id) return false;
  const shelf = inspectShelf(choice.id, videoId);
  return shelf?.currentTrackMatches > 0 || shelf?.modelTrackMatches > 0;
}

function closeChooser(dialog) {
  const close = chooseControl([...dialog.querySelectorAll('.top-bar .close-icon button, #close-button button, button#close-button')]).button;
  if (close) close.click();
  else dialog.closest('tp-yt-paper-dialog')?.close?.();
}

// The worker revalidates the source player before committing a removal
// in another tab. That tab's own player may be paused on a different song.
function matches(request, bar) {
  if (request.remote && request.toggle && request.mode === 'remove') {
    return pageNow(request.pageClock) < request.dispatchBy;
  }
  const state = readPlayer('state');
  const watch = new URLSearchParams(location.search).get('v');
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
  if (mode === 'play') return previous || menus().length || choosers().length ? failure : playPlaylist(request);
  if (typeof videoId !== 'string' || !/^[\w-]{11}$/.test(videoId)) return failure;
  if (mode === 'toggle') {
    if (phase === 'inspect') return inspectToggle(id, videoId);
    if (phase !== 'edited' || !['present', 'absent'].includes(request.before)) return failure;
    expectPlaylistChange(id, videoId, request.before);
    return { ok: true };
  }
  if (mode === 'membership') {
    const bar = readPlayer('state').bar;
    return bar && matches(request, bar) ? { ok: true } : changed;
  }
  if (phase === 'commit' || phase === 'cancel') {
    if (!previous || previous.nonce !== nonce || previous.mode !== mode) return changed;
    const { dialog, bar, button } = previous;
    const unchanged = !previous.interrupted && previous.id === id && previous.videoId === videoId &&
      previous.toggle === request.toggle && previous.remote === request.remote;
    if (mode === 'remove') {
      const commit = unchanged && phase === 'commit' && !choosers().length &&
        (!request.toggle || inspectToggle(id, videoId) === 'present') &&
        sameRemoval(previous, request, menus()) && matches(request, bar);
      previous.release(commit);
      if (!commit) return changed;
      const status = await editAndObserve({ button }, request);
      return status === 'failed' ? failure : { ok: true, status };
    }
    previous.release();
    if (!unchanged) return changed;
    if (choosers().length !== 1 || choosers()[0] !== dialog) return changed;
    if (phase === 'cancel' || mode !== 'save' || !matches(request, bar)) {
      closeChooser(dialog);
      return changed;
    }
    const choice = destinations(dialog, videoId).find(row => row.id === id && row.button === button);
    if (!choice) return changed;
    if (alreadyAdded(choice, videoId)) {
      closeChooser(dialog);
      return { ok: true, status: 'exists' };
    }
    if (!matches(request, bar) || !usable(button)) return changed;
    // Missing membership evidence is common. Send exactly one request and
    // never accept an override prompt or retry an uncertain delivery.
    const status = await editAndObserve(choice, request);
    return status === 'failed' ? failure : { ok: true, status };
  }
  if (phase !== 'prepare' || previous || menus().length || choosers().length) return failure;
  const bar = readPlayer('state').bar;
  if ((!bar && !request.remote) || !matches(request, bar)) return changed;
  const task = { nonce, bar, id, videoId, mode, toggle: request.toggle, remote: request.remote };
  const controller = new AbortController();
  const release = (committing = false) => {
    controller.abort();
    clearTimeout(timer);
    if (window[pending] === task) delete window[pending];
    if (!committing) task.dismiss?.();
  };
  const timer = setTimeout(release, mode === 'remove' ? 10000 : 5500);
  task.release = release;
  window[pending] = task;
  for (const event of ['pointerdown', 'keydown', 'click']) {
    window.addEventListener(event, e => { if (e.isTrusted) task.interrupted = true; },
      { capture: true, signal: controller.signal });
  }
  const valid = () => !task.interrupted && window[pending] === task && matches(request, bar);
  async function waitFor(find) {
    while (valid()) {
      const result = find();
      if (result !== undefined) return result;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  let ready = false;
  try {
    if (mode === 'remove') {
      if (request.toggle && inspectToggle(id, videoId) !== 'present') return changed;
      ready = await prepareRemoval(task, request, waitFor, menus, valid) && valid();
      return ready ? { ok: true, status: 'ready' } : failure;
    }
    const trigger = chooseControl([...bar.querySelectorAll('ytmusic-menu-renderer.menu button, .menu[role="button"]')]).button;
    if (!trigger) return failure;
    trigger.click();
    const menu = await waitFor(() => menus()[0]);
    if (!menu || menus().length !== 1 || choosers().length || !valid()) return failure;
    const { save } = menuItems(menu);
    if (save.length !== 1 || model(save[0])?.navigationEndpoint?.addToPlaylistEndpoint?.videoId !== videoId) {
      if (trigger.getAttribute('aria-expanded') === 'true' && usable(trigger)) trigger.click();
      return changed;
    }
    (save[0].querySelector('#navigation-endpoint') || save[0]).click();
    const dialog = await waitFor(() => choosers()[0]);
    if (!dialog || choosers().length !== 1 || !valid()) return changed;
    if (mode === 'choose') return { ok: true, status: 'choose' };
    const options = await waitFor(() => {
      if (choosers()[0] !== dialog || choosers().length !== 1) return [];
      if (!Array.isArray(model(dialog)?.playlists)) return;
      if (model(dialog).playlists.length && !visible(dialog, 'ytmusic-playlist-add-to-option-renderer').length) return;
      return destinations(dialog, videoId);
    });
    if (!options || !valid() || choosers()[0] !== dialog || choosers().length !== 1) return changed;
    if (mode === 'list') {
      closeChooser(dialog);
      return { ok: true, status: 'list', options: options.map(({ id, name }) => ({ id, name })) };
    }
    const choice = options.find(row => row.id === id);
    if (!choice) {
      closeChooser(dialog);
      return failure;
    }
    Object.assign(task, { dialog, button: choice.button });
    ready = true;
    return { ok: true, status: 'ready' };
  } finally {
    if (!ready) release();
  }
}
