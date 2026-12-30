'use strict';
(function (root) {
  const { playlistPolicy } = root.MusicDeckCommandPolicy;
  const { restorableTrackId } = root.MusicDeckTrackIdentity;

  // Only the selected player can subscribe to visible Deck destinations.
  // Keep the selection and the list IDs inside the worker.
  function create(client, notifyPanel) {
    let selected;
    function release(tab) {
      if (selected?.tab === tab) selected = undefined;
    }
    function select(tab, token, state, reply) {
      if (!reply.selected) return release(tab);
      selected = Array.isArray(reply.playlistKeys) && state.trackEpoch ? {
        tab, token, playerId: tab.id, pageId: state.pageId, trackEpoch: state.trackEpoch,
        videoId: restorableTrackId(state), ids: new Set(reply.playlistKeys),
      } : undefined;
    }

    function matches({ playerId, trackEpoch, videoId, id }) {
      return selected && !selected.tab.closed && selected.playerId === Number(playerId) &&
        selected.trackEpoch === trackEpoch && selected.videoId === videoId && selected.ids.has(id);
    }

    function publish(update) {
      if (!matches(update) || !playlistPolicy.validMembershipUpdate(update.status)) return;
      const { tab, token, pageId } = selected;
      const { playerId, trackEpoch, videoId, id, status } = update;
      const issued = performance.now();
      // Keep observations in order for each player. The selection may have
      // changed while waiting for the preceding post or the pairing check.
      tab.playlistUpdates = (tab.playlistUpdates || Promise.resolve()).then(async () => {
        if (await client.pairedToken() !== token || client.blocked() || !matches(update) ||
            selected.tab !== tab || selected.pageId !== pageId || performance.now() - issued > 2000) return;
        await client.post('/playlist-membership', {
          token, clientId: String(playerId), pageId, trackEpoch, videoId, id, status,
          ...(status === 'edit-uncertain' && playlistPolicy.definiteMembership(update.before) && { before: update.before }),
          ...(status === 'present' && update.alreadyListed && { alreadyListed: true }),
        }, 1200);
      }).catch(() => {});
    }

    function watchedList(url, token) {
      if (!url || !token || selected?.token !== token) return;
      const location = new URL(url);
      const ids = location.searchParams.getAll('list');
      if (location.pathname === '/playlist' && ids.length === 1 && selected.ids.has(ids[0])) {
        return { id: ids[0], watch: selected };
      }
    }

    // A count change on a heartbeat is only a hint. Read the actual list
    // in its original tab before reporting membership for the selected song.
    async function inspect(tab, list, shape, readOpenList) {
      if (!list || !shape) { tab.playlistShape = undefined; return; }
      const { id, watch } = list;
      const { page } = tab.latest;
      // Reloading a list can replace a song without changing its length.
      const signature = JSON.stringify([page, id, watch.playerId, watch.trackEpoch, shape]);
      if (tab.playlistShape === signature || tab.inspectingList) return;
      tab.inspectingList = true;
      try {
        const status = await readOpenList(tab.id, id, watch.videoId);
        if (!status || tab.closed || tab.latest.page !== page || selected?.token !== watch.token ||
            selected.trackEpoch !== watch.trackEpoch) return;
        tab.playlistShape = signature;
        const update = { playerId: watch.playerId, trackEpoch: watch.trackEpoch, videoId: watch.videoId, id, status };
        if (matches(update) && selected.tab === watch.tab && selected.pageId === watch.pageId) {
          notifyPanel?.(update);
          publish(update);
        }
      } finally { tab.inspectingList = false; }
    }
    return { select, release, publish, watchedList, inspect };
  }
  root.MusicDeckPlaylistSync = Object.freeze({ create });
})(globalThis);
