import { chooseControl, usable } from './dom.mjs';
import { containsTrack } from './playlist-membership.mjs';
import { menuItems, model, playlistRows, visible } from './playlist-inspection.mjs';

export const menus = () => visible(document, 'ytmusic-menu-popup-renderer');
export const choosers = () => visible(document, 'ytmusic-add-to-playlist-renderer');

export function onlyChooser(dialog) {
  const open = choosers();
  return open.length === 1 && open[0] === dialog;
}

// A dialog first seen after a track change needs independent evidence
// that Music opened it for the departing song.
export function chooserForSong(dialog, videoId) {
  const playlists = model(dialog)?.playlists;
  if (!Array.isArray(playlists)) return false;
  let matched = false;
  for (const item of playlists) {
    const endpoint = item?.playlistAddToOptionRenderer?.addToPlaylistServiceEndpoint;
    const actions = endpoint?.playlistEditEndpoint?.actions;
    if (!Array.isArray(actions)) continue;
    for (const action of actions) {
      if (action?.addedVideoId == null) continue;
      if (action.addedVideoId !== videoId) return false;
      matched = true;
    }
  }
  return matched;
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

function alreadyAdded(choice, videoId, layout) {
  if (choice.data.containsSelectedVideos === 'ALL' || [choice.option, choice.button].some(node =>
    node.matches('[aria-checked="true"], [aria-pressed="true"]'))) return true;
  return containsTrack(choice.id, videoId, layout);
}

export function closeChooser(dialog) {
  const close = chooseControl([...dialog.querySelectorAll('.top-bar .close-icon button, #close-button button, button#close-button')]).button;
  if (close) close.click();
  else dialog.closest('tp-yt-paper-dialog')?.close?.();
}

// Keep the menu and dialog bound to the controls we opened. Returning
// undefined keeps waiting for a render. A conflicting selection stops it.
export function openSaveMenu(task, trigger, waitFor) {
  const { videoId } = task;
  trigger.click();
  let menu;
  task.dismiss = () => {
    if (!menu || task.interrupted) return;
    const open = menus();
    if (open.length === 1 && open[0] === menu &&
        trigger.getAttribute('aria-expanded') === 'true' && usable(trigger)) trigger.click();
  };
  return waitFor(() => {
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
}

export function waitForChoices(task, dialog, waitFor) {
  const { id, videoId } = task;
  task.dismiss = () => {
    if (!task.takenOver && onlyChooser(dialog) &&
        (!task.interrupted || chooserForSong(dialog, videoId))) closeChooser(dialog);
  };
  return waitFor(() => {
    if (!onlyChooser(dialog)) return [];
    const listed = model(dialog)?.playlists;
    if (!Array.isArray(listed)) return;
    const rendered = visible(dialog, 'ytmusic-playlist-add-to-option-renderer');
    if (listed.length && !rendered.length) return;
    if (id && listed.some(entry => entry?.playlistAddToOptionRenderer?.playlistId === id) &&
        !rendered.some(row => model(row)?.playlistId === id)) return;
    return destinations(dialog, videoId);
  });
}

// Resolve the captured button again in the live dialog just before Save.
export function selectedChoice({ dialog, videoId, id, button, layout }) {
  const choice = destinations(dialog, videoId).find(row => row.id === id && row.button === button);
  if (choice) return { choice, exists: alreadyAdded(choice, videoId, layout) };
}
