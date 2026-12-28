// Run inside the browser. All actions stay within the fixture document.
export function installPlaylist() {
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
  window.presses = [];
  window.rows = [];
  picker.data = { playlists: [] };
  for (const playlistId of ['PL_first', 'PL_second', 'LM']) {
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
