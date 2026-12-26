export const fixture = ({
  restored = false, ignoredStartupRequests = 0, delayedQueue = false, holdStartup = false,
  followPlayback = false, apiTitle = '', homeTrack = null,
} = {}) => `<!doctype html><html><body>
<ytmusic-player-bar>
 <span class="title">Fixture song</span><span class="byline">Fixture artist</span>
 <audio></audio><div id="movie_player"></div>
 <button class="play-pause-button" disabled onclick="control('toggle')">Play</button>
 <button class="previous-button" disabled onclick="control('prev')">Previous</button>
 <button class="next-button" disabled onclick="control('next')">Next</button>
 <button class="volume" onclick="document.querySelector('audio').muted=muted=!muted;record('mute')">Mute</button>
 <yt-icon-button class="repeat" onclick="repeat()" style="display:inline-block">Repeat</yt-icon-button>
 <yt-icon-button class="shuffle" onclick="shuffle()" style="display:inline-block">Shuffle</yt-icon-button>
 <div id="volume-slider" style="width:100px;height:20px" aria-valuenow="50"></div>
 <ytmusic-like-button-renderer like-status="INDIFFERENT">
  <div id="button-shape-like"><button onclick="rate('LIKE')">Like</button></div>
  <div id="button-shape-dislike"><button onclick="rate('DISLIKE')">Dislike</button></div>
 </ytmusic-like-button-renderer>
</ytmusic-player-bar>
<script>
let playing=false, muted=false, ready=false, cued=false, initialized=false, index=2, time=0, stallPrevious=false, seekSignal=true;
let buffering=false;
let destinationUnstarted=false, unstartedDestination=false, ignoredDestinationPlays=0, destinationPlays=0;
const restored=${restored};
const ignoredStartupRequests=${ignoredStartupRequests};
const delayedQueue=${delayedQueue};
const playbackInputs=[];
const playerListeners=new Map();
const playerBar=document.querySelector('ytmusic-player-bar');
const repeatModes=['NONE','ALL','ONE'];
playerBar.repeatMode='NONE';
playerBar.isRepeatButtonDisabled=delayedQueue;
playerBar.shuffleOn=false;
playerBar.isShuffleDisabled=delayedQueue;
if(delayedQueue){
 const title=playerBar.querySelector('.title');
 title.textContent='';
 setTimeout(()=>{title.textContent='Fixture song';},500);
 setTimeout(()=>{playerBar.isRepeatButtonDisabled=false;playerBar.isShuffleDisabled=false;},1000);
}
let legacyShuffle=false, shuffleOrder=['a','b','c'];
playerBar.queue={getItems:()=>shuffleOrder};
function shuffle(){
 if(playerBar.isShuffleDisabled)return;
 if(legacyShuffle)shuffleOrder.reverse();
 else playerBar.shuffleOn=!playerBar.shuffleOn;
 document.querySelector('.shuffle').setAttribute('shuffle-on',playerBar.shuffleOn);
 record('shuffle');
}
function repeat(){
 if(playerBar.isRepeatButtonDisabled)return;
 playerBar.repeatMode=repeatModes[(repeatModes.indexOf(playerBar.repeatMode)+1)%repeatModes.length];
 document.querySelector('.repeat').setAttribute('aria-label',playerBar.repeatMode);
 document.body.dataset.repeatModes=(document.body.dataset.repeatModes||'')+' '+playerBar.repeatMode;
}
const tracks=['aaaaaaaaaaa','bbbbbbbbbbb','ccccccccccc','ddddddddddd','eeeeeeeeeee'];
const params=new URL(location.href).searchParams;
const requestedTrack=tracks.indexOf(params.get('v'));
const observedTrack=params.get('fixtureObservedTrack');
if(requestedTrack>=0)index=requestedTrack;
const homeTrack=${JSON.stringify(homeTrack)};
if(homeTrack && requestedTrack<0){
 initialized=true;index=homeTrack.index;
 if(homeTrack.watch)history.replaceState(null,"","/watch?v="+tracks[index]);
}
function record(key){ document.body.dataset[key]=String(Number(document.body.dataset[key]||0)+1); }
function rate(value){
 const renderer=document.querySelector('ytmusic-like-button-renderer');
 renderer.setAttribute('like-status',renderer.getAttribute('like-status')===value?'INDIFFERENT':value);
 record(value==='LIKE'?'like':'dislike');
}
function control(type){
 if(!ready){record('early');return;}
 if(type==='toggle'&&restored&&!initialized){record('ignoredRestoredClick');return;}
 if(type==='toggle'&&${holdStartup}&&!playing){record('ignoredResumeClick');return;}
 if(!initialized&&!cued){record('uncuedInput');for(const fn of playerListeners.get('onError')||[])fn({data:2});return;}
 if(type==='toggle'){playing=!playing;initialized=true;}
 if(type==='prev'||type==='next'){
  if(type==='prev'){record('previousAttempt');if(stallPrevious)return;}
  if(!initialized){record('ignoredNavigation');return;}
  if(type==='prev' && index===0){time=0;if(seekSignal)document.querySelector('audio').dispatchEvent(new Event('seeked'));}
  else index+=type==='prev'?-1:1;
  playing=false;
  unstartedDestination=destinationUnstarted;destinationPlays=0;
 }
 record(type);
}
Object.defineProperties(document.querySelector('audio'), {
 paused:{get:()=>${followPlayback ? '!playing' : 'true'}}, ended:{get:()=>false}, readyState:{get:()=>ready&&initialized&&!unstartedDestination?4:0}, duration:{get:()=>180},
 currentSrc:{get:()=>initialized?tracks[index]:''}, currentTime:{get:()=>time}
});
const api=document.querySelector('#movie_player');
api.isReady=()=>ready;api.getPlayerState=()=>unstartedDestination?-1:!initialized?(cued&&!restored?5:-1):buffering?3:playing?1:2;
let playerTitle=${JSON.stringify(apiTitle)};
api.getVideoData=()=>({video_id:observedTrack||(initialized||restored||requestedTrack>=0?tracks[index]:''),title:playerTitle});
api.getCurrentTime=()=>time;
api.getDuration=()=>180;
api.playVideo=()=>{
 if(!ready){record('early');return;}
 document.body.dataset.apiUserActive=String(navigator.userActivation.isActive);
 document.body.dataset.apiUserEverActive=String(navigator.userActivation.hasBeenActive);
 record('playRequest');
 playbackInputs.push('play');
 if(${holdStartup}&&!initialized)return;
 if(restored&&!initialized&&Number(document.body.dataset.playRequest)<=ignoredStartupRequests){record('ignoredStartupRequest');return;}
 if(unstartedDestination&&++destinationPlays<=ignoredDestinationPlays){record('ignoredDestinationRequest');return;}
 unstartedDestination=false;
 playing=true;initialized=true;
};
api.pauseVideo=()=>{
 record('pauseRequest');
 playbackInputs.push('pause');
 if(buffering){record('ignoredBufferingPause');return;}
 playing=false;
};
api.isMuted=()=>muted;
api.addEventListener=(name,fn)=>{if(!playerListeners.has(name))playerListeners.set(name,new Set());playerListeners.get(name).add(fn);};
api.removeEventListener=(name,fn)=>playerListeners.get(name)?.delete(fn);
// Controls/API become ready before a selection. Play is invalid until cueing;
// loaded media/track identity then still require the first valid Play input.
setTimeout(()=>{ready=true;for(const button of document.querySelectorAll('button[disabled]'))button.disabled=false;},500);
setTimeout(()=>{cued=true;},900);
const slider=document.querySelector('#volume-slider');slider.value=50;
slider.addEventListener('change',()=>{slider.setAttribute('aria-valuenow',slider.value);record('volume_delta');});
</script></body></html>`;

// Simulate Music's accessibility state while the collapsed menu still has a box.
export function installCompactMenu() {
  const hidden = [...playerBar.querySelectorAll('.repeat, .shuffle, ytmusic-like-button-renderer')];
  for (const item of hidden) item.style.visibility = 'hidden';
  const opener = document.createElement('button');
  opener.className = 'expand-button';
  opener.textContent = 'Menu';
  const menu = document.createElement('ytmusic-player-expanding-menu');
  menu.id = 'expanding-menu';
  menu.setAttribute('aria-hidden', 'true');
  menu.innerHTML = '<yt-icon-button class="repeat" id="expand-repeat">Repeat</yt-icon-button>' +
    '<yt-icon-button class="expand-shuffle" id="expand-shuffle">Shuffle</yt-icon-button>';
  opener.onclick = () => {
    if (menu.hasAttribute('aria-hidden')) menu.removeAttribute('aria-hidden');
    else menu.setAttribute('aria-hidden', 'true');
  };
  menu.firstElementChild.onclick = repeat;
  menu.lastElementChild.onclick = shuffle;
  playerBar.append(opener, menu);
  window.restoreLayout = () => {
    opener.remove();
    menu.remove();
    for (const item of hidden) item.style.visibility = '';
  };
}

// Local model of the two miniplayer layouts. The movie and media are
// separate from the UI and survive responsive replacement of the bar.
export function installMiniPlayer() {
  const media = playerBar.querySelector('audio');
  api.append(media);
  playerBar.before(api);
  initialized = true;
  // This fixture's range is explicitly linear. Unknown volume curves
  // must never fall through to raw gain writes.
  api.getVolume = () => Math.round(media.volume * 100);
  media.volume = 0.26;
  window.ytcfg = { get: () => ({ music_web_enable_exponential_volume_control: false }), msgs: { REPEAT_OFF: '반복 사용 안함', REPEAT_ALL: '모두 반복', REPEAT_ONE: '1개 반복' } };
  const mini = document.createElement('ytmusic-miniplayer');
  mini.slot = 'player-bar';
  mini.style.display = 'flex';
  playerBar.replaceWith(mini);
  const button = (name, label, handler, parent = mini) => {
    const wrapper = document.createElement('div');
    wrapper.className = name;
    const el = document.createElement('button');
    el.textContent = label;
    el.onclick = handler;
    wrapper.append(el);
    parent.append(wrapper);
    return el;
  };
  const title = '<ytmusic-track-info><span class="ytmusicTrackInfoTitle">Fixture song</span>' +
    '<span class="ytmusicTrackInfoBylineItem">Fixture artist</span></ytmusic-track-info>';
  window.renderMini = compact => {
    mini.innerHTML = title;
    const prefix = compact ? 'ytMusicSmallViewportMiniplayer' : 'ytmusicPlayerControls';
    button(prefix + 'PlayPauseButton', '재생', () => control('toggle'));
    button(prefix + 'NextButton', '다음', () => control('next'));
    if (compact) return;
    button(prefix + 'PreviousButton', '이전', () => control('prev'));
    const random = button(prefix + 'ShuffleButton', '셔플', () => {
      random.ariaPressed = String(random.ariaPressed !== 'true');
      record('shuffle');
    });
    random.ariaPressed = 'false';
    const modes = Object.values(ytcfg.msgs);
    const loop = button(prefix + 'RepeatButton', '반복', () => {
      loop.ariaLabel = modes[(modes.indexOf(loop.ariaLabel) + 1) % modes.length];
      loop.ariaPressed = String(loop.ariaLabel !== modes[0]);
      record('repeat');
    });
    loop.ariaPressed = 'false';
    loop.ariaLabel = modes[0];
    const actions = document.createElement('yt-video-action-bar-view-model');
    actions.className = 'ytMusicMiniPlayerActionBar';
    mini.append(actions);
    for (const kind of ['like', 'dislike']) {
      const owner = document.createElement(kind + '-button-view-model');
      actions.append(owner);
      const rating = button('vote', kind, () => {
        const wasPressed = rating.ariaPressed === 'true';
        for (const other of actions.querySelectorAll('button')) other.ariaPressed = 'false';
        rating.ariaPressed = String(!wasPressed);
        record(kind);
      }, owner);
      rating.ariaPressed = 'false';
    }
    button('ytMusicMiniPlayerMuteButton', '음소거', () => {
      media.muted = muted = !muted;
      range.value = muted ? 0 : level;
      range.setAttribute('aria-valuenow', range.value);
      record('mute');
    });
    mini.insertAdjacentHTML('beforeend', '<div class="ytMusicMiniPlayerVolumePopup" style="display:none">' +
      '<input type="range" aria-valuenow="26" value="26"></div>');
    const range = mini.querySelector('input');
    let level = 26;
    media.volume = level / 100;
    // The miniplayer's change handler can set gain without refreshing the UI.
    range.onchange = () => { record('rawChange'); };
    range.oninput = () => {
      level = Number(range.value);
      media.volume = level / 100;
      range.setAttribute('aria-valuenow', range.value);
      record('volume_delta');
    };
  };
  renderMini(false);
}
