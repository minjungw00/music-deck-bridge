// Run inside the browser. All actions stay within the fixture document.
export function installPlaylist(playlistIds = ['PL_first', 'PL_second', 'LM']) {
  const bar = document.querySelector('ytmusic-player-bar:not([hidden])');
  const player = [...document.querySelectorAll('ytmusic-player-bar')].find(el => el.getClientRects().length && getComputedStyle(el).visibility === 'visible') || bar;
  player.insertAdjacentHTML('beforeend', '<ytmusic-menu-renderer class="menu"><button id="actionsMenu">Menu</button></ytmusic-menu-renderer>');
  document.body.insertAdjacentHTML('beforeend', `
    <ytmusic-menu-popup-renderer hidden id="saveMenu">
      <ytmusic-menu-service-item-renderer id="queueRow">현재 재생목록에 추가</ytmusic-menu-service-item-renderer>
      <ytmusic-menu-navigation-item-renderer id="saveItem"><a id="navigation-endpoint">재생목록에 저장</a></ytmusic-menu-navigation-item-renderer>
    </ytmusic-menu-popup-renderer>
    <ytmusic-add-to-playlist-renderer hidden id="picker">
      <div class="top-bar"><yt-button-shape class="close-icon"><button>Close</button></yt-button-shape></div>
    </ytmusic-add-to-playlist-renderer>`);
  const section = document.createElement('ytmusic-guide-section-renderer');
  section.data = { items: playlistIds.map(id => ({ guideEntryRenderer: {
    navigationEndpoint: { browseEndpoint: { browseId: 'VL' + id } },
    formattedTitle: { runs: [{ text: 'Same title' }] },
  } })) };
  document.body.append(section);
  window.presses = [];
  window.rows = [];
  picker.data = { playlists: [] };
  for (const playlistId of playlistIds) {
    const row = document.createElement('ytmusic-playlist-add-to-option-renderer');
    row.innerHTML = '<button><span id="title">Same title</span></button>';
    row.data = { playlistId };
    row.querySelector('button').onclick = () => { presses.push(playlistId); picker.hidden = true; };
    picker.data.playlists.unshift({ playlistAddToOptionRenderer: row.data });
    picker.append(row);
    rows.push(row);
  }
  picker.querySelector('.close-icon button').onclick = () => { picker.hidden = true; };
  queueRow.onclick = () => presses.push('wrong queue');
  saveItem.data = { navigationEndpoint: { addToPlaylistEndpoint: { videoId: 'aaaaaaaaaaa' } } };
  actionsMenu.onclick = () => { saveMenu.hidden = false; };
  saveItem.onclick = () => { saveMenu.hidden = true; picker.hidden = false; };
}

// Simulate the site's own playlist navigation and the menu for one occurrence.
export function installPlaylistControls() {
  document.body.insertAdjacentHTML('beforeend', `
    <ytmusic-app id="musicApp"></ytmusic-app>
    <ytmusic-playlist-shelf-renderer hidden id="shelf">
      <ytmusic-responsive-list-item-renderer id="trackRow">
        <a href="/watch?v=aaaaaaaaaaa">Song</a>
        <ytmusic-menu-renderer class="menu">
          <div id="top-level-buttons">
            <yt-button-shape><button>Like</button></yt-button-shape>
            <yt-button-shape><button>Dislike</button></yt-button-shape>
          </div>
          <yt-button-shape><button id="openRow">Options</button></yt-button-shape>
        </ytmusic-menu-renderer>
      </ytmusic-responsive-list-item-renderer>
    </ytmusic-playlist-shelf-renderer>
    <ytmusic-menu-popup-renderer hidden id="removeMenu">
      <ytmusic-menu-service-item-renderer id="otherItem">Remove from library</ytmusic-menu-service-item-renderer>
      <ytmusic-menu-service-item-renderer id="removeItem">재생목록에서 삭제</ytmusic-menu-service-item-renderer>
    </ytmusic-menu-popup-renderer>`);
  window.operations = [];
  trackRow.querySelector('#top-level-buttons').onclick = () => operations.push('rating');
  const entry = { playlistItemData: { videoId: 'aaaaaaaaaaa', playlistSetVideoId: 'set-1' } };
  trackRow.data = structuredClone(entry);
  shelf.data = { playlistId: 'PL_first', contents: [{ musicResponsiveListItemRenderer: entry }] };
  window.edit = { playlistId: 'PL_first', actions: [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: 'set-1' }] };
  removeItem.data = { serviceEndpoint: { playlistEditEndpoint: edit } };
  openRow.onclick = () => { removeMenu.hidden = false; };
  otherItem.onclick = () => operations.push('unrelated');
  removeItem.onclick = () => {
    operations.push('remove:' + edit.actions[0].setVideoId);
    removeMenu.hidden = true;
    document.body.insertAdjacentHTML('beforeend', `
      <ytmusic-notification-text-renderer><tp-yt-paper-toast class="paper-toast-open">
        <span id="label">재생목록에서 삭제되었습니다.</span></tp-yt-paper-toast></ytmusic-notification-text-renderer>`);
  };
  musicApp.addEventListener('yt-navigate', event => {
    const { browseEndpoint, watchPlaylistEndpoint } = event.detail.endpoint;
    if (browseEndpoint) {
      operations.push('browse:' + browseEndpoint.browseId);
      history.replaceState(null, '', '/playlist?list=' + browseEndpoint.browseId.slice(2));
      shelf.hidden = false;
    } else {
      const id = watchPlaylistEndpoint.playlistId;
      operations.push('play:' + id);
      history.replaceState(null, '', '/watch?v=aaaaaaaaaaa&list=' + id);
      const bar = document.querySelector('ytmusic-player-bar:not([hidden])');
      const player = document.getElementById('movie_player') || document.getElementById('bar')?.playerApi || bar.playerApi;
      player.getPlaylistId = () => id;
      player.getPlayerState = () => 1;
    }
  });
}
