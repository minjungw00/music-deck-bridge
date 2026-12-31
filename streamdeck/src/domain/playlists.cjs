'use strict';
const { playlistPolicy } = require('../../../chrome-extension/command-policy.js');
const { playlistKeySettings } = require('../../io.github.minjungw00.musicdeckbridge.sdPlugin/property-inspector/playlist-settings.js');
const { actionName } = require('./actions.cjs');

const playlistModes = new Map([
  ['playlist', 'save'], ['playlistremove', 'remove'], ['playlistplay', 'play'], ['playlistdial', 'play'],
]);

function playlistLookup(item) {
  return playlistKeySettings(actionName(item.action), item.settings).lookup;
}

// Rotation is local to the displayed dial. A press captures a fresh snapshot
// of its selection, even when more ticks arrive during browser delivery.
function dialSelection(item, ticks = 0) {
  const { playlistLibrary: library, playlistDestination: start } = item.settings;
  const options = library?.options;
  if (!Array.isArray(options) || !options.length || !library.browser) return null;
  const id = item.playlistCursor ?? start?.id;
  const from = Math.max(0, options.findIndex(row => row?.id === id));
  const index = (from + (ticks % options.length) + options.length) % options.length;
  const row = options[index];
  if (typeof row?.name !== 'string' || !/^PL[\w-]{1,178}$/.test(row.id)) return null;
  return { id: row.id, name: row.name, browser: library.browser, index, count: options.length };
}

function destination(item) {
  return item.action.endsWith('.playlistdial') ? dialSelection(item) : item.settings.playlistDestination;
}

function sameDestination(a, b) {
  return a?.id === b?.id && a?.browser === b?.browser;
}

// Only include options that can affect this operation. Older peers can
// still receive an ordinary preset or open the manual chooser.
function playlistRequest(mode, selected, settings, expected) {
  if (!selected) return mode === 'save' ? { mode: 'choose' } : null;
  const request = { mode, id: selected.id, browser: selected.browser };
  if (mode === 'toggle') {
    request.expected = expected;
    if (settings.playlistManageTab === true) request.manageTab = true;
    else if (settings.playlistBackgroundCheck === true) request.temporaryTab = true;
    if (settings.playlistBackgroundCheck === true && settings.playlistTemporaryWindow === true) request.temporaryWindow = true;
  }
  const removing = mode === 'remove' || (mode === 'toggle' && expected === 'present');
  if (removing && settings.playlistSwitchTab === true) request.switchTab = true;
  if (playlistPolicy.edits(mode) && settings.playlistRestoreWindow === true) request.restoreWindow = true;
  return request;
}

module.exports = { playlistModes, playlistKeySettings, playlistLookup, dialSelection, destination, sameDestination, playlistRequest };
