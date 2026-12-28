'use strict';
const { monotonicNow } = require('../domain/clock.cjs');
const { normalizeState, selectPlayer, LIVE_MS } = require('../domain/player-state.cjs');
const { controlSignature } = require('../../../chrome-extension/player-fields.js');
const { acceptForeground } = require('../../../chrome-extension/player-priority.js');
const { restorableTrackId } = require('../../../chrome-extension/track-identity.js');

function createPlayerRegistry({ onChange, onControlChange = onChange, onObserved = () => {}, now = monotonicNow }) {
  const candidates = new Map();
  let controls = '', selectedSignature = '', foreground, selectedId;
  function selected(timestamp = now()) {
    const foregroundId = foreground?.tabId == null ? undefined : String(foreground.tabId);
    const chosen = selectPlayer(candidates, timestamp, foregroundId, selectedId);
    selectedId = chosen?.[0];
    return chosen;
  }
  return {
    selected,
    // A paused installed app can outrank a playing browser tab. Preserve
    // the selected player for transport, but don't edit the wrong song.
    playlistConflict(id, state) {
      if (!state?.standalone || state.playing) return false;
      const song = restorableTrackId(state);
      const at = now();
      for (const [otherId, other] of candidates) {
        if (otherId !== id && other.playing && at - other.lastMediaSyncAt < LIVE_MS &&
            (!song || restorableTrackId(other) !== song)) return true;
      }
      return false;
    },
    sync(clientId, data, focus) {
      const timestamp = now();
      foreground = acceptForeground(foreground, focus);
      candidates.set(clientId, normalizeState(data, timestamp));
      for (const [id, state] of candidates) if (timestamp - state.lastSeen > LIVE_MS * 2) candidates.delete(id);
      const chosen = selected(timestamp);
      const state = chosen?.[1];
      const nextControls = state ? controlSignature(state) : '';
      const signature = JSON.stringify(state ? [chosen[0], state.title, state.artist, state.trackId,
        state.playerTrackId, state.displayOnly, state.trackEpoch, state.playlistId, state.playlistEpoch,
        state.cover, state.coverFallback, state.controlIssues, state.positionSeconds, state.durationSeconds] : []);
      const controlChange = nextControls !== controls;
      if (controlChange || signature !== selectedSignature) {
        selectedSignature = signature;
        controls = nextControls;
        if (controlChange) onControlChange();
        else onChange();
      }
      onObserved(chosen);
      return chosen && chosen[0] === clientId;
    },
    touch(clientId) {
      const present = candidates.get(clientId);
      if (!present) return false;
      present.lastSeen = now();
      return true;
    },
    remove(clientId) { candidates.delete(clientId); onChange(); },
    reconcile(clientIds) {
      const present = new Set(clientIds.map(String));
      for (const id of candidates.keys()) if (!present.has(id)) candidates.delete(id);
      onChange();
    },
    reset() { candidates.clear(); controls = selectedSignature = ''; foreground = selectedId = undefined; onChange(); },
  };
}
module.exports = { createPlayerRegistry };
