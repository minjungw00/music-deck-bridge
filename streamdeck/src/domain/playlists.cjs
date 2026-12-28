'use strict';

const playlistModes = new Map([
  ['playlist', 'save'], ['playlistremove', 'remove'], ['playlistplay', 'play'], ['playlistdial', 'play'],
]);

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

module.exports = { playlistModes, dialSelection, destination };
