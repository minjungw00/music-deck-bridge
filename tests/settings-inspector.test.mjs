import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'streamdeck', 'io.github.minjungw00.musicdeckbridge.sdPlugin');
const html = readFileSync(join(dir,'property-inspector','settings.html'),'utf8');
function makeInspector(action='io.github.minjungw00.musicdeckbridge.nowplaying', language='ko', settings={volumeStep:3, customFlag:true}) {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
  const elems=Object.fromEntries(ids.map(id=>[id,{
    id, textContent:'',value:id==='volumeStep'?'4':'',listeners:{},attrs:{},dataset:{},
    replaceChildren(...children){this.options=children;},
    setAttribute(k,v){this.attrs[k]=v},addEventListener(k,v){this.listeners[k]=v},
    classList:{removed:[],hidden:true,add(){this.hidden=true},remove(k){this.removed.push(k);this.hidden=false},toggle(k,value){this.hidden=value;return value;}},
  }]));
  const guide = html.match(/<select id="guideBrowser"[^>]*>([\s\S]+?)<\/select>/)[1];
  elems.guideBrowser.options = [...guide.matchAll(/<option value="([^"]+)">([^<]+)<\/option>/g)]
    .map(([, value, textContent]) => ({ value, textContent }));
  elems.guideBrowser.value = elems.guideBrowser.options[0].value;
  const end = { id: 'scripts' };
  const sections = ['keyArtworkSection', 'playlistSection', 'trackSection', 'dialSection', 'volumeSection', 'connectionSection'].map(id => elems[id]).concat(end);
  Object.defineProperty(elems.connectionSection, 'nextElementSibling', {
    get: () => sections[sections.indexOf(elems.connectionSection) + 1],
  });
  const body = {
    get firstElementChild() { return sections[0]; },
    insertBefore(node, reference) {
      sections.splice(sections.indexOf(node), 1);
      sections.splice(sections.indexOf(reference), 0, node);
    },
  };
  const calls=[];const subscribers={};const client={
    sendToPropertyInspector:{subscribe:fn=>subscribers.connection=fn},
    didReceiveSettings:{subscribe:fn=>subscribers.settings=fn},
    getConnectionInfo:async()=>({info:{application:{language}},actionInfo:{action, payload:{settings}}}),
    setSettings:async settings=>{calls.push({event:'setSettings',settings})},
    send:async(event,payload)=>{calls.push({event,payload})},
  };
  const staged = { ...settings };
  const useSettings = (key, fallback, delay, save = true) => [null, async value => {
    staged[key] = value;
    if (!save) return;
    await client.setSettings({ ...staged });
  }];
  const sandbox={SDPIComponents:{streamDeckClient:client, useSettings},
    document:{getElementById:id=>elems[id],createElement:()=>({}),documentElement:{lang:''},body},
    window:{addEventListener:()=>{}},Date,Number,Math,Promise,JSON,
    setTimeout:()=>1,clearTimeout:()=>{},setInterval:()=>1,clearInterval:()=>{}};
  const context = vm.createContext(sandbox);
  for (const [, file] of html.matchAll(/<script src="([^"]+)"/g)) {
    if (file === 'sdpi-components.js') continue; // The host client is supplied by the fixture.
    vm.runInContext(readFileSync(join(dir, 'property-inspector', file), 'utf8'), context, { filename: file });
  }
  return {elems,calls,subscribers,sandbox,ready:async()=>{
    for(let i=0;i<10;i++)await Promise.resolve();
  }};
}

test('uses bundled official SDPI components in dark style and locale-aware labels', async()=>{
  assert.match(html,/<script src="sdpi-components\.js"><\/script>/);
  assert.match(html,/<input[^>]+id="volumeStep"[^>]+type="range"/);
  assert.match(html,/<sdpi-select[^>]+setting="titleMode"/);
  assert.match(html, /color: #e6e6e6/);
  const pi=makeInspector();await pi.ready();
  assert.equal(pi.sandbox.document.documentElement.lang,'ko');
  assert.equal(pi.elems.volumeRow.attrs.label,'회전당 볼륨');
  assert.equal(pi.elems.portRow.attrs.label,'로컬 서버 포트');
  assert.equal(pi.elems.optScroll.textContent,'왼쪽으로 스크롤');
  assert.equal(pi.elems.trackSection.classList.hidden,false);
  assert.equal(pi.calls[0].payload.type,'get-connection');
  const en=makeInspector('io.github.minjungw00.musicdeckbridge.volume','it');await en.ready();
  assert.equal(en.sandbox.document.documentElement.lang,'en');
  assert.equal(en.elems.volumeRow.attrs.label,'Volume per tick');
  assert.equal(en.elems.portRow.attrs.label,'Local server port');
  assert.equal(en.elems.volumeSection.classList.removed[0],'hidden');
});

test('each action can generate a PIN, with real connection-state messages', async()=>{
  for (const name of ['nowplaying','toggle','prev','next','mute','volumeup','volumedown','volume','trackdial','open','like','dislike','repeat','shuffle','playlist','playlistremove','playlistplay','playlistdial']) {
    const pi=makeInspector('io.github.minjungw00.musicdeckbridge.'+name); await pi.ready();
    pi.elems.generatePin.listeners.click();await pi.ready();
    assert.equal(pi.calls.at(-1).payload.type,'generate-pin');
    pi.subscribers.connection({payload:{type:'connection',paired:true,extensionOnline:true,playerActive:true,playerStale:false}});
    assert.equal(pi.elems.pairState.textContent,'연결됨 · YouTube Music 제어 가능');
    pi.subscribers.connection({payload:{type:'connection',paired:true,extensionOnline:true,playerActive:false}});
    assert.match(pi.elems.pairState.textContent,/YouTube Music/);
    pi.subscribers.connection({payload:{type:'connection',paired:true,extensionOnline:false,playerActive:false}});
    assert.match(pi.elems.pairState.textContent,/응답 대기/);
    assert.doesNotMatch(pi.elems.pairState.textContent,/재설치|새 PIN/);
    assert.doesNotMatch(pi.elems.pairState.textContent,/PIN 등록됨/);
    pi.subscribers.connection({payload:{type:'connection',pin:'123456',expiresAt:Date.now()+600000,paired:false,extensionOnline:false}});
    assert.equal(pi.elems.pinOutput.textContent,'123456');
  }
});

test('installation guide is local to the inspector and follows successful browser changes', async () => {
  const pi = makeInspector();
  await pi.ready();
  const { guideBrowser, installExtension, companionHint, pairHint, pairState, commandStatus } = pi.elems;
  const report = (browser, fields = {}) => pi.subscribers.connection({payload: {
    type:'connection', paired:true, extensionOnline:true, playerActive:true, browser, ...fields,
  }});
  report('firefox', {extensionOnline:false});
  assert.match(pairState.textContent, /Firefox.*응답 대기.*저장/);
  assert.match(pairHint.textContent, /PIN 발급.*10분.*Firefox/);
  assert.equal(guideBrowser.value, 'firefox');
  assert.match(companionHint.textContent, /about:addons.*XPI/i);
  assert.ok(installExtension.inert);
  const before = pi.calls.length;
  await installExtension.listeners.click();
  assert.equal(pi.calls.length, before);
  for (const name of ['edge', 'brave', 'opera', 'vivaldi']) {
    const start = pi.calls.length;
    guideBrowser.value = name;
    guideBrowser.listeners.change();
    report('firefox', {lastCommandError:'autoplay-blocked'});
    assert.equal(guideBrowser.value, name);
    assert.ok(companionHint.textContent.includes(guideBrowser.options.find(o => o.value === name).textContent));
    assert.doesNotMatch(companionHint.textContent, /ZIP|개발자 모드/);
    assert.equal(installExtension.inert, false);
    assert.match(pairState.textContent, /Firefox/);
    assert.doesNotMatch(pairState.textContent, /제어 가능/);
    assert.match(pairHint.textContent, /PIN 발급.*10분/);
    assert.ok(pairHint.textContent.includes(guideBrowser.options.find(o => o.value === name).textContent));
    assert.match(commandStatus.textContent, /Firefox.*music\.youtube\.com.*오디오.*비디오/);
    assert.match(commandStatus.textContent, /autoplay-blocked/);
    assert.equal(pi.calls.length, start, 'selecting a browser must not launch it');
    await installExtension.listeners.click();
    assert.equal(pi.calls.length, start + 1);
    assert.equal(pi.calls.at(-1).event, 'sendToPlugin');
    assert.deepEqual({...pi.calls.at(-1).payload}, {type:'open-extension-store', browser:name});
  }
  report('edge', {lastCommandError:'autoplay-blocked'});
  assert.equal(guideBrowser.value, 'edge');
  assert.doesNotMatch(commandStatus.textContent, /Firefox/);
  assert.match(commandStatus.textContent, /edge:\/\/settings\/content\/mediaAutoplay.*https:\/\/music\.youtube\.com/);
  report('edge', {extensionOnline:false, pairingRequired:true, lastCommandError:'pairing-required'});
  assert.match(pairState.textContent, /새 PIN/);
  assert.match(pairHint.textContent, /Microsoft Edge/);
  assert.equal(commandStatus.textContent, '');
  report('chrome');
  assert.equal(guideBrowser.value, 'chrome');
  assert.equal(installExtension.inert, false);
  report('chrome', {pin:'123456'});
  assert.match(pairHint.textContent, /기존 연결.*저장.*곡/);
  await installExtension.listeners.click();
  assert.equal(pi.calls.at(-1).event, 'sendToPlugin');
  assert.equal(pi.calls.at(-1).payload.browser, 'chrome');
});

test('the target selector lists paired browsers only, including offline targets, and restores a rejected switch', async () => {
  const pi = makeInspector();
  await pi.ready();
  const { targetBrowser, targetSection, targetHint, guideBrowser, pairHint } = pi.elems;
  const report = fields => pi.subscribers.connection({payload:{
    type:'connection', paired:true, browser:'chrome', extensionOnline:true,
    targets:[{browser:'chrome', online:true}, {browser:'firefox', online:false}], ...fields,
  }});
  report();
  assert.equal(targetSection.classList.hidden, false);
  assert.equal(targetBrowser.value, 'chrome');
  assert.deepEqual(targetBrowser.options.map(o => o.value), ['chrome', 'firefox']);
  assert.match(targetBrowser.options[1].textContent, /Firefox.*대기/);
  guideBrowser.value = 'firefox';
  guideBrowser.listeners.change();
  assert.match(pairHint.textContent, /PIN 발급.*10분.*Firefox/);
  assert.equal(targetBrowser.value, 'chrome');
  targetBrowser.value = 'firefox';
  await targetBrowser.listeners.change();
  assert.deepEqual({...pi.calls.at(-1).payload}, {type:'select-browser',browser:'firefox'});
  report({selectionFailed:true});
  assert.equal(targetBrowser.value, 'chrome');
  assert.match(targetHint.textContent, /저장하지 못/);
  report({selectionFailed:false,browser:'firefox',extensionOnline:false});
  assert.equal(targetBrowser.value, 'firefox');
  assert.match(targetHint.textContent, /PIN 없이/);
  report({paired:false,browser:null,targets:[]});
  assert.equal(targetSection.classList.hidden, true);
});

test('the dial inspector distinguishes key failure history from current dial warnings', async () => {
  const pi = makeInspector('io.github.minjungw00.musicdeckbridge.trackdial');
  await pi.ready();
  const { recentFailure, failureTitle, failureInfo, failureHint, commandStatus } = pi.elems;
  const at = Date.now();
  const payload = { type:'connection', paired:true, browser:'firefox', extensionOnline:true, playerActive:true,
    recentDeckFailure: { at, browser:'firefox', label:'현재 곡 · 재생 / 일시정지', error:'autoplay-blocked' } };
  pi.subscribers.connection({ payload });
  assert.equal(commandStatus.textContent, '');
  assert.equal(recentFailure.hidden, false);
  assert.match(failureTitle.textContent, /최근 Stream Deck 오류 · Firefox/);
  assert.ok(failureInfo.textContent.includes(new Date(at).toLocaleString('ko')));
  assert.match(failureInfo.textContent, /현재 곡 · 재생.*autoplay-blocked/);
  assert.match(failureHint.textContent, /오디오 및 비디오 허용/);
  recentFailure.open = true;
  pi.subscribers.connection({ payload: { ...payload, lastCommandError:'player-not-ready' } });
  assert.match(commandStatus.textContent, /player-not-ready/);
  assert.equal(recentFailure.open, true);
  assert.match(failureInfo.textContent, /autoplay-blocked/);
  pi.subscribers.connection({ payload: { ...payload, browser:'edge' } });
  assert.equal(recentFailure.open, true);
  assert.equal(commandStatus.textContent, '');
  assert.match(failureTitle.textContent, /Firefox/);
  assert.match(failureHint.textContent, /오디오 및 비디오 허용/);
  pi.subscribers.connection({ payload: { ...payload, recentDeckFailure: {
    at, browser:'edge', label:'다음 곡', error:'protocol-incompatible', updateRequired:'plugin' } } });
  assert.match(failureTitle.textContent, /Microsoft Edge/);
  assert.match(failureHint.textContent, /플러그인/);
  for (const command of ['toggle', 'next']) {
    pi.subscribers.connection({ payload: { ...payload, recentDeckFailure: {
      at, browser:'edge', command, label:command, error:'playback-unconfirmed' } } });
    assert.equal(failureHint.textContent.includes('edge://settings/content/mediaAutoplay'), command === 'toggle');
    assert.doesNotMatch(failureHint.textContent, /차단했습니다/);
  }
  pi.subscribers.connection({ payload: { ...payload, recentDeckFailure: {
    at, browser:'firefox', label:'좋아요', error:'player-not-ready', controlIssue:'hidden' } } });
  assert.match(failureHint.textContent, /창을 넓혀/);
  pi.subscribers.connection({ payload: { ...payload, browser:'edge', recentDeckFailure:null } });
  assert.equal(recentFailure.hidden, true);
  assert.equal(recentFailure.open, false);
  assert.equal(failureInfo.textContent, '');
  assert.equal(failureHint.textContent, '');
});

test('permission recovery records the grant without claiming that a command succeeded', async () => {
  const pi = makeInspector();
  await pi.ready();
  const payload = { type:'connection', paired:true, browser:'firefox', extensionOnline:true, playerActive:true };
  const failure = { at:Date.now(), browser:'firefox', label:'음소거', error:'site-access-required' };
  pi.subscribers.connection({ payload: { ...payload, siteAccessRequired:true, recentDeckFailure:failure } });
  assert.match(pi.elems.commandStatus.textContent, /site-access-required/);
  assert.equal(pi.elems.failureRecovery.textContent, '');
  pi.subscribers.connection({ payload: { ...payload, recentDeckFailure:{ ...failure, recovered:true } } });
  assert.equal(pi.elems.commandStatus.textContent, '');
  assert.match(pi.elems.failureInfo.textContent, /site-access-required/);
  assert.equal(pi.elems.failureRecovery.textContent, '이후 사이트 접근 권한 확인');
  assert.equal(pi.elems.failureHint.hidden, true);
});

test('store launch errors offer manual installation only for the selected browser', async () => {
  const pi = makeInspector();
  await pi.ready();
  const { guideBrowser, installExtension, companionHint } = pi.elems;
  guideBrowser.value = 'edge';
  guideBrowser.listeners.change();
  const original = companionHint.textContent;
  assert.match(original, /다른 스토어/);
  await installExtension.listeners.click();
  const failure = {payload:{type:'store-result', browser:'edge', ok:false}};
  pi.subscribers.connection(failure);
  assert.match(companionHint.textContent, /Microsoft Edge.*Chrome 웹 스토어.*Music Deck Bridge/);
  await installExtension.listeners.click();
  assert.equal(companionHint.textContent, original);
  guideBrowser.value = 'firefox';
  guideBrowser.listeners.change();
  pi.subscribers.connection(failure);
  assert.match(companionHint.textContent, /about:addons/);
});

test('offline shuffle shows the browser wait state without a speculative queue warning', async () => {
  const pi = makeInspector('io.github.minjungw00.musicdeckbridge.shuffle');
  await pi.ready();
  const payload = { type:'connection', paired:true, browser:'firefox', shuffleError:'shuffle-unavailable' };
  pi.subscribers.connection({payload:{...payload, extensionOnline:false}});
  assert.match(pi.elems.pairState.textContent, /응답 대기/);
  assert.equal(pi.elems.commandStatus.textContent, '');
  pi.subscribers.connection({payload:{...payload, extensionOnline:true, playerActive:true}});
  assert.match(pi.elems.commandStatus.textContent, /셔플/);
  pi.subscribers.connection({payload:{...payload, extensionOnline:true, siteAccessRequired:true}});
  assert.match(pi.elems.commandStatus.textContent, /music\.youtube\.com.*항상.*site-access-required/);
  assert.doesNotMatch(pi.elems.pairState.textContent, /제어 가능/);
});

test('artwork settings and disconnected connection controls are exposed on their corresponding screens', async () => {
  const key = makeInspector('io.github.minjungw00.musicdeckbridge.nowplaying');
  await key.ready();
  assert.equal(key.elems.keyArtworkSection.classList.hidden, false);
  assert.equal(key.elems.albumGroupOptions.classList.hidden, true);
  key.subscribers.settings({ payload: { settings: { keyDisplay: 'linked' } } });
  assert.equal(key.elems.albumGroupOptions.classList.hidden, false);
  assert.equal(key.elems.keyArtworkIconRow.classList.hidden, false);
  assert.equal(key.elems.keyArtworkIconPositionRow.classList.hidden, true);
  assert.equal(key.elems.trackSection.classList.hidden, false);
  assert.equal(key.elems.showTitle.defaultValue, false);
  assert.equal(key.elems.showArtist.defaultValue, false);
  key.subscribers.settings({ payload: { settings: { keyDisplay: 'linked', keyArtworkShowIcon: true } } });
  assert.equal(key.elems.keyArtworkIconPositionRow.classList.hidden, false);
  key.elems.linkedArtworkFit.value = 'width';
  key.elems.linkedArtworkFit.listeners.valuechange();
  assert.equal(key.calls.at(-1).payload.type, 'set-linked-fit');
  assert.equal(key.calls.at(-1).payload.fit, 'width');
  key.subscribers.connection({ payload: { type: 'connection', paired: true, extensionOnline: false, linkedArtworkFit: 'width' } });
  assert.equal(key.sandbox.document.body.firstElementChild.id, 'connectionSection');
  assert.equal(key.elems.linkedArtworkFit.value, 'width');
  key.elems.linkedGapHorizontal.value = '25';
  key.elems.linkedGapHorizontal.listeners.valuechange();
  key.subscribers.connection({ payload: { type: 'connection', linkedArtworkGap: { horizontal: 0, vertical: 0 } } });
  assert.equal(key.elems.linkedGapHorizontal.value, '25', 'status polls preserve an unsubmitted measurement');
  key.elems.linkedGapVertical.value = '50';
  key.elems.applyLinkedGap.listeners.click();
  assert.equal(key.calls.at(-1).payload.type, 'set-linked-gap');
  assert.equal(key.calls.at(-1).payload.gap.horizontal, 25);
  assert.equal(key.calls.at(-1).payload.gap.vertical, 50);
  const count = key.calls.length;
  key.elems.linkedGapHorizontal.value = '101';
  key.elems.applyLinkedGap.listeners.click();
  assert.equal(key.calls.length, count);
  assert.match(key.elems.linkedGapError.textContent, /0~100/);
  key.subscribers.connection({ payload: { type: 'connection', paired: true, extensionOnline: true, playerActive: false } });
  assert.equal(key.sandbox.document.body.firstElementChild.id, 'keyArtworkSection', 'Chrome connection is sufficient even before opening a track');
  assert.equal(key.elems.keepLastTrack, undefined);

  const dial = makeInspector('io.github.minjungw00.musicdeckbridge.trackdial');
  await dial.ready();
  assert.equal(dial.elems.keyArtworkSection.classList.hidden, true);
  assert.equal(dial.elems.infoTitleModeRow.classList.hidden, false);
  dial.subscribers.settings({ payload: { settings: { dialDisplay: 'artwork' } } });
  assert.equal(dial.elems.infoTitleModeRow.classList.hidden, true);
});

test('volume keys expose the per-press step in English and Korean', async () => {
  for (const action of ['volumeup', 'volumedown']) {
    for (const [language, label, hint] of [['ko', '누름당 볼륨', '키를 한 번 누를 때 변경량:'], ['en', 'Volume per press', 'Change per key press:']]) {
      const pi = makeInspector('io.github.minjungw00.musicdeckbridge.' + action, language); await pi.ready();
      assert.deepEqual(pi.elems.volumeSection.classList.removed, ['hidden']);
      assert.equal(pi.elems.volumeRow.attrs.label, label);
      assert.equal(pi.elems.volumeStep.attrs['aria-label'], label);
      assert.equal(pi.elems.volumeHint.textContent, hint);
    }
  }
});

test('volume feedback settings use number-only defaults and appear only on volume keys', async () => {
  for (const [language, label, percent] of [['ko', '동작 시 볼륨 숫자 표시', '퍼센트 표시'],
    ['en', 'Show volume number on press', 'Show percent sign']]) {
    for (const action of ['volumeup', 'volumedown']) {
      const pi = makeInspector('io.github.minjungw00.musicdeckbridge.' + action, language); await pi.ready();
      assert.deepEqual(pi.elems.volumeFeedbackOptions.classList.removed, ['hidden']);
      assert.equal(pi.elems.volumeShowValue.attrs.label, label);
      assert.equal(pi.elems.volumeShowPercent.attrs.label, percent);
      assert.equal(pi.elems.volumePercentRow.classList.hidden, false);
      pi.elems.volumeShowValue.value = false; pi.elems.volumeShowValue.listeners.valuechange();
      assert.equal(pi.elems.volumePercentRow.classList.hidden, true);
      pi.elems.volumeShowPercent.value = true; pi.elems.volumeShowPercent.listeners.valuechange();
      pi.elems.volumeStep.listeners.change({ target: { value: '2' } });
      assert.equal(pi.calls.at(-1).settings.volumeShowValue, false);
      assert.equal(pi.calls.at(-1).settings.volumeShowPercent, true);
      pi.subscribers.settings({ payload: { settings: { volumeShowValue: true } } });
      assert.equal(pi.elems.volumePercentRow.classList.hidden, false);
    }
    const dial = makeInspector('io.github.minjungw00.musicdeckbridge.volume', language); await dial.ready();
    assert.deepEqual(dial.elems.volumeFeedbackOptions.classList.removed, []);
  }
  assert.match(html, /setting="volumeShowValue" default="true"/);
});

test('volume duration range localizes, preserves concurrent edits and saves zero without losing other settings', async () => {
  for (const [language, unit, label] of [['ko', '초', '숫자 유지 시간'], ['en', 's', 'Display duration']]) {
    for (const action of ['volumeup', 'volumedown']) {
      const pi = makeInspector('io.github.minjungw00.musicdeckbridge.' + action, language); await pi.ready();
      assert.equal(pi.elems.feedbackDurationLabel.textContent, '2' + unit);
      assert.equal(pi.elems.feedbackDurationRow.attrs.label, label);
      pi.elems.volumeStep.listeners.input({ target: { value: '4' } });
      pi.elems.volumeFeedbackSeconds.listeners.input({ target: { value: '0' } });
      assert.equal(pi.elems.feedbackDurationLabel.textContent, '0' + unit);
      assert.equal(pi.elems.volumeFeedbackSeconds.attrs['aria-valuetext'], '0' + unit);
      assert.equal(pi.calls.at(-1).payload.type, 'volume-duration-preview');
      assert.equal(pi.calls.at(-1).payload.value, 0);
      pi.subscribers.settings({ payload: { settings: { volumeStep: 3, volumeFeedbackSeconds: 2 } } });
      assert.equal(pi.elems.volumeStep.value, '4');
      assert.equal(pi.elems.volumeFeedbackSeconds.value, '0');
      pi.elems.volumeFeedbackSeconds.listeners.change({ target: { value: '0' } });
      assert.equal(pi.calls.at(-1).settings.volumeFeedbackSeconds, 0);
      assert.equal(pi.calls.at(-1).settings.volumeStep, 4);
      assert.equal(pi.calls.at(-1).settings.customFlag, true);
      pi.elems.volumeStep.listeners.change({ target: { value: '4' } });
      assert.equal(pi.calls.at(-1).settings.volumeFeedbackSeconds, 0);
      pi.subscribers.settings({ payload: { settings: { volumeStep: 4, volumeFeedbackSeconds: 0 } } });
      pi.subscribers.settings({ payload: { settings: { volumeFeedbackSeconds: 3 } } });
      assert.equal(pi.elems.feedbackDurationLabel.textContent, '3' + unit);
      pi.elems.volumeShowValue.value = false; pi.elems.volumeShowValue.listeners.valuechange();
      assert.equal(pi.elems.volumeDurationOptions.classList.hidden, true);
    }
  }
  assert.match(html, /id="volumeFeedbackSeconds" type="range" min="0" max="3" step="0.1" value="2"/);
});

test('current-track dial exposes its localized persisted display selector only on that action', async () => {
  for (const [language, label] of [['ko', '앨범 이미지'], ['en', 'Album artwork']]) {
    const pi = makeInspector('io.github.minjungw00.musicdeckbridge.trackdial', language); await pi.ready();
    assert.deepEqual(pi.elems.dialSection.classList.removed, ['hidden']);
    assert.equal(pi.elems.optDialArtwork.textContent, label);
    assert.match(pi.elems.dialDisplayHint.textContent, /재생\/일시정지|play\/pause/);
    const other = makeInspector('io.github.minjungw00.musicdeckbridge.volume', language); await other.ready();
    assert.deepEqual(other.elems.dialSection.classList.removed, []);
  }
  assert.match(html, /<sdpi-select[^>]+setting="dialDisplay"[^>]+default="info"/);
});

test('artwork-only settings have safe defaults and follow display changes', async () => {
  const pi = makeInspector('io.github.minjungw00.musicdeckbridge.trackdial'); await pi.ready();
  assert.equal(pi.elems.artworkOptions.classList.hidden, true);
  assert.equal(pi.elems.optArtworkWidth.textContent, '좌우에 맞추기');
  assert.equal(pi.elems.optArtworkHeight.textContent, '상하에 맞추기');
  pi.elems.dialDisplay.value = 'artwork'; pi.elems.dialDisplay.listeners.valuechange();
  assert.equal(pi.elems.artworkOptions.classList.hidden, false);
  assert.equal(pi.elems.artworkTextOptions.classList.hidden, true);
  pi.elems.artworkShowTitle.value = true; pi.elems.artworkShowTitle.listeners.valuechange();
  assert.equal(pi.elems.artworkTextOptions.classList.hidden, false);
  assert.equal(pi.elems.artworkShowArtist.attrs.label, '가수명 표시');
  assert.equal(pi.elems.artworkTitleBackground.attrs.label, '배경 표시');
  assert.equal(pi.elems.optArtworkScroll.textContent, '왼쪽으로 스크롤');
  assert.equal(pi.elems.artworkArtistPositionRow.classList.hidden, true);
  pi.elems.artworkShowArtist.value = true; pi.elems.artworkShowArtist.listeners.valuechange();
  assert.equal(pi.elems.artworkArtistPositionRow.classList.hidden, false);
  assert.equal(pi.elems.optArtworkArtistBelow.textContent, '곡 이름 아래');
  assert.equal(pi.elems.optArtworkArtistInline.textContent, '곡 이름에 이어서');
  pi.subscribers.settings({ payload: { settings: { dialDisplay: 'info' } } });
  assert.equal(pi.elems.artworkOptions.classList.hidden, true);
  assert.equal(pi.elems.artworkTextOptions.classList.hidden, true);
  assert.match(html, /<sdpi-select[^>]+setting="artworkTitleMode"[^>]+default="truncate"/);
  assert.match(html, /<sdpi-select[^>]+setting="artworkFit"[^>]+default="height"/);
  assert.match(html, /<sdpi-select[^>]+setting="artworkArtistPosition"[^>]+default="inline"/);
});

test('current-track key exposes independent visibility, artist placement and background controls with compatible defaults', async () => {
  const pi = makeInspector(); await pi.ready();
  assert.equal(pi.elems.showTitle.attrs.label, '곡 이름 표시');
  assert.equal(pi.elems.showArtist.attrs.label, '가수명 표시');
  assert.equal(pi.elems.titleBackground.attrs.label, '배경 표시');
  assert.equal(pi.elems.keyArtistPositionRow.classList.hidden, false);
  assert.equal(pi.elems.showTitle.defaultValue, true);
  assert.equal(pi.elems.showArtist.defaultValue, true);
  pi.elems.showArtist.value = false; pi.elems.showArtist.listeners.valuechange();
  assert.equal(pi.elems.keyArtistPositionRow.classList.hidden, true);
  pi.subscribers.settings({ payload: { settings: { keyDisplay: 'artwork', keyShowArtist: true } } });
  assert.equal(pi.elems.keyArtistPositionRow.classList.hidden, false);
  assert.match(html, /<sdpi-select[^>]+setting="artistPosition"[^>]+default="below"/);
});

test('new PIN instructions take priority over a recently connected old extension', async()=>{
  const pi=makeInspector(); await pi.ready();
  pi.subscribers.connection({payload:{type:'connection',pin:'123456',expiresAt:Date.now()+600000,
    paired:true,extensionOnline:true,playerActive:true}});
  assert.equal(pi.elems.pinOutput.textContent,'123456');
  assert.equal(pi.elems.pairState.textContent,'PIN 발급됨 · 브라우저 확장 프로그램에 입력하세요.');
  const offline = {type:'connection', paired:true, browser:'firefox', extensionOnline:false};
  pi.subscribers.connection({payload:{...offline, pin:'123456', expiresAt:Date.now()+600000}});
  assert.equal(pi.elems.pinOutput.textContent,'123456');
  pi.subscribers.connection({payload:{...offline, pin:'', expiresAt:0,
    targets:[{browser:'firefox',online:false},{browser:'edge',online:true}]}});
  assert.equal(pi.elems.pinOutput.textContent,'', 'a different browser redeemed the shared PIN');
});

test('protocol incompatibility has precise update guidance and compatible app-version differences stay connected', async () => {
  const pi = makeInspector(); await pi.ready();
  const payload = { type: 'connection', paired: true, extensionOnline: true, playerActive: true, pluginVersion: '1.0.2-dev',
    compatibility: { compatible: true, extensionVersion: '9.0.0', negotiatedProtocolVersion: 1 } };
  pi.subscribers.connection({ payload });
  assert.equal(pi.elems.pairState.textContent, '연결됨 · YouTube Music 제어 가능');
  assert.match(pi.elems.versionInfo.textContent, /1\.0\.2-dev.*9\.0\.0.*1/);
  for (const [updateRequired, pattern] of [['plugin', /Stream Deck 플러그인을 업데이트/],
    ['extension', /브라우저 확장 프로그램을 업데이트/], [null, /호환성 정보가 올바르지/]]) {
    pi.subscribers.connection({ payload: { ...payload, compatibility: { compatible: false, updateRequired } } });
    assert.match(pi.elems.pairState.textContent, pattern);
    assert.doesNotMatch(pi.elems.pairState.textContent, /PIN|제어 가능/);
  }
});

test('the inspector distinguishes an ambiguous tab, a changed target, expiry and a missing capability', async () => {
  const pi = makeInspector(); await pi.ready();
  for (const [error, hint] of [['target-ambiguous', /제어할.*탭/], ['player-changed', /곡이 변경/],
      ['target-update-required', /확장 프로그램을 업데이트/], ['command-timeout', /시간/]]) {
    pi.subscribers.connection({ payload: { type: 'connection', paired: true, extensionOnline: true,
      playerActive: true, lastCommandError: error } });
    assert.match(pi.elems.commandStatus.textContent, hint);
    assert.ok(pi.elems.commandStatus.textContent.includes(error));
  }
});

test('a failed browser command explains recovery and clears after a successful command', async () => {
  const pi = makeInspector(); await pi.ready();
  const status = { type: 'connection', paired: true, extensionOnline: true, playerActive: true };
  pi.subscribers.connection({ payload: { ...status, lastCommandError: 'receiver-unavailable' } });
  assert.match(pi.elems.commandStatus.textContent, /페이지와 재생할 곡/);
  pi.subscribers.connection({ payload: { ...status, lastCommandError: 'pairing-required' } });
  assert.match(pi.elems.commandStatus.textContent, /새 PIN/);
  pi.subscribers.connection({ payload: { ...status, lastCommandError: '' } });
  assert.equal(pi.elems.commandStatus.textContent, '');
});

for (const action of ['volume', 'volumeup', 'volumedown']) {
test(`${action} range saves actual first input and supports manual settings persistence`, async()=>{
  const pi=makeInspector('io.github.minjungw00.musicdeckbridge.'+action,'en'); await pi.ready();
  assert.equal(pi.elems.stepLabel.textContent,'3%');
  // Read the new event value while the saved settings still contain the previous value.
  // but event.target.value already has the NEW value. A native input must win.
  pi.elems.volumeStep.value='3';pi.elems.volumeStep.listeners.input({target:{value:'2'}});
  assert.equal(pi.elems.stepLabel.textContent,'2%');
  assert.equal(pi.calls.at(-1).payload.type,'volume-preview');
  assert.equal(pi.calls.at(-1).payload.value,2);
  pi.elems.volumeStep.listeners.change({target:{value:'2'}});
  assert.equal(pi.calls.at(-1).event,'setSettings');
  assert.equal(pi.calls.at(-1).settings.volumeStep,2);
  assert.equal(pi.calls.at(-1).settings.customFlag,true);
  // Older saved value must not revert the newly chosen 2% during an in-flight save.
  pi.subscribers.settings({payload:{settings:{volumeStep:3}}});
  assert.equal(pi.elems.volumeStep.value,'2');
  pi.subscribers.settings({payload:{settings:{volumeStep:2}}});
  assert.equal(pi.elems.volumeStep.value,'2');
  assert.match(html,/<input[^>]+type="range"[^>]+min="1" max="5" step="1"/);
});
}

test('all buttons and dials share the global port and can request a live port change', async()=>{
  for (const action of ['nowplaying','toggle','prev','next','mute','volumeup','volumedown','volume','trackdial','open','like','dislike']) {
    const pi=makeInspector('io.github.minjungw00.musicdeckbridge.'+action,'ko'); await pi.ready();
    pi.subscribers.connection({payload:{type:'connection',paired:true,extensionOnline:true,playerActive:true,serverPort:17864,bridgeOnline:true}});
    assert.equal(pi.elems.serverPort.value,'17864');
    pi.elems.serverPort.value='21568';
    pi.elems.serverPort.listeners.input();
    pi.elems.applyPort.listeners.click();
    assert.equal(pi.calls.at(-1).payload.type,'set-port');
    assert.equal(pi.calls.at(-1).payload.port,21568);
    pi.subscribers.connection({payload:{type:'port-result',ok:true,serverPort:21568}});
    assert.equal(pi.elems.serverPort.value,'21568');
    assert.match(pi.elems.portStatus.textContent,/21568/);
    pi.elems.serverPort.value='65536';
    pi.elems.applyPort.listeners.click();
    assert.match(pi.elems.portStatus.textContent,/1024/);
  }
});

test('hidden controls explain how to recover before input only on the corresponding live action', async () => {
  for (const name of ['volume', 'volumeup', 'volumedown', 'mute', 'like', 'toggle']) {
    const pi = makeInspector('io.github.minjungw00.musicdeckbridge.' + name);
    await pi.ready();
    const payload = { type:'connection', paired:true, browser:'firefox', extensionOnline:true, playerActive:true,
      controlIssues: { volume:'hidden', mute:'hidden', like:'hidden' } };
    pi.subscribers.connection({payload});
    assert.equal(pi.elems.commandStatus.textContent.includes('넓혀'), name !== 'toggle', name);
    for (const fields of [{playerStale:true}, {controlIssues:{}}, {extensionOnline:false}]) {
      pi.subscribers.connection({payload:{...payload, ...fields}});
      assert.equal(pi.elems.commandStatus.textContent, '');
    }
  }
});

test('a browser override applies to one PIN without changing the guide or control target', async () => {
  const pi = makeInspector();
  await pi.ready();
  const { pinBrowser, pinOptions, generatePin, guideBrowser, pairHint, pairState, targetBrowser } = pi.elems;
  const report = fields => pi.subscribers.connection({ payload: { type: 'connection', paired: true,
    browser: 'chrome', targets: [{ browser: 'chrome' }, { browser: 'firefox' }], ...fields } });
  report({});
  assert.deepEqual(Array.from(pinBrowser.options, o => o.value), ['', ...guideBrowser.options.map(o => o.value)]);
  pinOptions.open = true;
  pinBrowser.value = 'vivaldi';
  generatePin.listeners.click();
  assert.deepEqual({ ...pi.calls.at(-1).payload }, { type: 'generate-pin', browser: 'vivaldi' });
  report({ pin: '123456', pinBrowser: 'vivaldi' });
  assert.match(pairState.textContent, /^Vivaldi/);
  assert.match(pairHint.textContent, /Vivaldi/);
  assert.equal(guideBrowser.value, 'chrome');
  assert.equal(targetBrowser.value, 'chrome');
  assert.equal(pinBrowser.value, '');
  assert.equal(pinOptions.open, false);
  generatePin.listeners.click();
  assert.deepEqual({ ...pi.calls.at(-1).payload }, { type: 'generate-pin' });
});

test('playlist destinations are configured per key with the browser and ID, even for equal names', async () => {
  const pi = makeInspector('io.github.minjungw00.musicdeckbridge.playlist');
  await pi.ready();
  const { playlistDestination: select, playlistRefresh, playlistSection } = pi.elems;
  assert.equal(playlistSection.classList.hidden, false);
  assert.equal(pi.calls.length, 1);
  playlistRefresh.listeners.click();
  assert.equal(pi.calls.at(-1).payload.type, 'playlist-options');
  pi.subscribers.connection({ payload: { type: 'playlist-options', browser: 'chrome', ok: true,
    options: [{ name: '가요', id: 'PL_first' }, { name: '가요', id: 'PL_second' }] } });
  assert.notEqual(select.options[1].textContent, select.options[2].textContent);
  select.value = select.options[2].value;
  await select.listeners.change();
  assert.equal(pi.calls.at(-1).settings.customFlag, true);
  assert.equal(pi.calls.at(-1).settings.playlistDestination.id, 'PL_second');
  assert.equal(pi.calls.at(-1).settings.playlistDestination.browser, 'chrome');
  select.value = '';
  await select.listeners.change();
  assert.equal(pi.calls.at(-1).settings.playlistDestination, null);
});

test('playlist keys require explicit reselection after switching browsers, including for the same ID', async () => {
  for (const action of ['playlist', 'playlistremove', 'playlistplay']) {
    const pi = makeInspector('io.github.minjungw00.musicdeckbridge.' + action);
    await pi.ready();
    const { playlistDestination: select, playlistBrowserHint: hint } = pi.elems;
    const send = payload => pi.subscribers.connection({ payload });
    const connect = browser => send({ type: 'connection', browser, paired: true, extensionOnline: true });
    const load = (browser, options) => send({ type: 'playlist-options', browser, ok: true, options });
    const first = { id: 'PL_one', name: '가요' };
    const other = { id: 'PL_two', name: '팝' };
    const original = JSON.stringify(['chrome', first.id]);
    pi.subscribers.settings({ payload: { settings: { playlistDestination: { ...first, browser: 'chrome' } } } });
    connect('chrome');
    load('chrome', [first, other]);
    connect('edge');
    assert.match(hint.textContent, /불러/);
    assert.equal(select.options.some(option => !option.disabled && option.value), false);
    load('chrome', [first, other]);
    assert.equal(select.options.some(option => !option.disabled && option.value), false);
    load('edge', [other, first, first]);
    assert.equal(select.value, original);
    assert.match(hint.textContent, /선택/);
    assert.deepEqual(Array.from(select.options).filter(o => o.value && !o.hidden).map(o => o.textContent), ['팝', '가요']);
    assert.equal(pi.calls.some(call => call.event === 'setSettings'), false);
    select.value = JSON.stringify(['edge', first.id]);
    await select.listeners.change();
    assert.deepEqual({ ...pi.calls.at(-1).settings.playlistDestination }, { ...first, browser: 'edge' });
    assert.equal(hint.textContent, '');
    assert.equal(select.options.some(o => o.value === original), false);
    select.value = original;
    await select.listeners.change();
    assert.equal(select.value, JSON.stringify(['edge', first.id]));
    assert.equal(pi.calls.filter(call => call.event === 'setSettings').length, 1);
  }
});

test('playlist dial restores the saved list and starting ID, keeps them on failure and clears an empty refresh', async () => {
  const action = 'io.github.minjungw00.musicdeckbridge.playlistdial';
  const pi = makeInspector(action);
  await pi.ready();
  const options = [{ id: 'PL_one', name: '가요' }, { id: 'PL_two', name: '팝' }];
  const load = async (ok, options, truncated = false, browser = 'chrome') => {
    pi.elems.playlistRefresh.listeners.click();
    pi.subscribers.connection({ payload: { type: 'playlist-options', browser, ok, options, truncated } });
    await pi.ready();
  };
  await load(true, options);
  const select = pi.elems.playlistDestination;
  assert.equal(select.value, select.options[0].value);
  select.value = select.options[1].value;
  await select.listeners.change();
  const { settings } = pi.calls.at(-1);
  const reopened = makeInspector(action);
  await reopened.ready();
  reopened.subscribers.settings({ payload: { settings } });
  assert.equal(reopened.elems.playlistDestination.value, JSON.stringify(['chrome', 'PL_two']));
  assert.equal(reopened.elems.playlistDestination.options.length, 2);
  const writes = () => pi.calls.filter(call => call.event === 'setSettings').length;
  const before = writes();
  await load(true, options.slice(0, 1), true);
  assert.equal(writes(), before);
  assert.equal(select.value, JSON.stringify(['chrome', 'PL_two']));
  assert.equal(select.options.length, 2);
  assert.match(pi.elems.playlistStatus.textContent, /기존/);
  await load(true, options);
  assert.equal(select.value, JSON.stringify(['chrome', 'PL_two']));
  await load(true, [...options].reverse());
  assert.equal(select.value, JSON.stringify(['chrome', 'PL_two']));
  await load(false, []);
  assert.equal(select.options.length, 2);
  pi.subscribers.connection({ payload: { type: 'connection', browser: 'edge', paired: true } });
  assert.equal(select.disabled, true);
  await load(true, [options[0]], true, 'edge');
  assert.equal(select.value, JSON.stringify(['chrome', 'PL_two']));
  await load(true, [options[0], { id: 'PL_two', name: 'Pop' }], false, 'edge');
  assert.equal(select.disabled, false);
  assert.equal(select.value, JSON.stringify(['edge', 'PL_two']));
  assert.equal(pi.calls.at(-1).settings.playlistDestination.name, 'Pop');
  await load(true, [], false, 'edge');
  assert.equal(pi.calls.at(-1).settings.playlistDestination, null);
  assert.equal(pi.calls.at(-1).settings.playlistLibrary.options.length, 0);
});

test('switching modes preserves effective lookup without reviving an inactive temporary-tab preference', async () => {
  for (const toggle of [true, false]) {
    const settings = { playlistDestination: { browser: 'chrome', id: 'PL_one', name: 'Pop' },
      playlistToggle: toggle, playlistBackgroundCheck: true };
    const pi = makeInspector('io.github.minjungw00.musicdeckbridge.playlist', 'ko', settings);
    await pi.ready();
    const { playlistMode, playlistLookup } = pi.elems;
    assert.equal(playlistLookup.value, toggle ? 'temporary' : 'off');
    playlistMode.value = toggle ? 'add' : 'toggle';
    await playlistMode.listeners.change();
    assert.equal(playlistLookup.value, toggle ? 'temporary' : 'open');
    const writes = pi.calls.filter(call => call.event === 'setSettings');
    assert.equal(writes.length, 1);
    assert.deepEqual(writes[0].settings, { ...settings, playlistToggle: !toggle,
      playlistAutoCheck: true, playlistBackgroundCheck: toggle });
  }
});

test('existing toggle settings select the effective lookup mode without saving or hiding the icon position', async () => {
  for (const language of ['ko', 'en', 'ja', 'zh_CN', 'zh_TW', 'es', 'fr', 'de']) {
    const pi = makeInspector('io.github.minjungw00.musicdeckbridge.playlist', language);
    await pi.ready();
    const { playlistMode, playlistLookup, playlistOff, keyArtworkIconRow, keyArtworkIconPositionRow,
      playlistMembership } = pi.elems;
    const preset = { browser: 'chrome', id: 'PL_one', name: 'Pop' };
    const settings = { playlistDestination: preset, playlistToggle: true, playlistBackgroundCheck: true,
      keyDisplay: 'artwork', keyArtworkShowIcon: false };
    pi.subscribers.settings({ payload: { settings } });
    assert.equal(playlistMode.value, 'toggle');
    assert.equal(playlistLookup.value, 'temporary');
    assert.equal(pi.elems.playlistTemporaryWindowRow.classList.hidden, false);
    assert.notEqual(pi.elems.playlistTemporaryWindow.value, true);
    assert.equal(playlistOff.disabled, true);
    assert.equal(keyArtworkIconRow.classList.hidden, true);
    assert.equal(keyArtworkIconPositionRow.classList.hidden, false);
    const issues = ['track', 'browser', 'connection', 'player', 'conflict', 'access', 'unpaired', 'busy',
      'closed', 'multiple', 'incomplete', undefined];
    const messages = new Set();
    for (const issue of issues) {
      pi.subscribers.connection({ payload: { type: 'connection', paired: true, browser: 'chrome',
        extensionOnline: true, playerActive: true, playlistMembership: { ...preset, status: 'unknown', issue } } });
      assert.ok(playlistMembership.textContent);
      messages.add(playlistMembership.textContent);
    }
    assert.equal(messages.size, issues.length);
    pi.subscribers.settings({ payload: { settings: { ...settings, playlistToggle: false } } });
    assert.equal(playlistMode.value, 'add');
    assert.equal(playlistLookup.value, 'off');
    assert.equal(pi.elems.playlistTemporaryWindowRow.classList.hidden, true);
    assert.equal(keyArtworkIconRow.classList.hidden, false);
    assert.equal(keyArtworkIconPositionRow.classList.hidden, true);
    pi.subscribers.settings({ payload: { settings: { ...settings, playlistDestination: { ...preset, browser: 'firefox' } } } });
    assert.equal(pi.elems.playlistTemporaryWindowRow.classList.hidden, true);
    assert.equal(pi.calls.some(call => call.event === 'setSettings'), false);
  }
});

test('playlist membership check is scoped to the configured edit key without persisting a result', async () => {
  const preset = { browser: 'chrome', id: 'PL_one', name: '가요' };
  for (const name of ['playlist', 'playlistremove', 'playlistplay', 'playlistdial']) {
    const pi = makeInspector('io.github.minjungw00.musicdeckbridge.' + name);
    await pi.ready();
    const { playlistAutoRow, playlistCheckRow, playlistCheck, playlistMembership } = pi.elems;
    assert.equal(playlistAutoRow.classList.hidden, true);
    assert.equal(playlistCheckRow.classList.hidden, true);
    pi.subscribers.settings({ payload: { settings: { playlistDestination: preset } } });
    const editable = ['playlist', 'playlistremove'].includes(name);
    assert.equal(playlistCheckRow.classList.hidden, !editable);
    assert.equal(playlistAutoRow.classList.hidden, name !== 'playlist');
    if (!editable) continue;
    playlistCheck.listeners.click();
    assert.equal(pi.calls.at(-1).payload.type, 'playlist-check');
    assert.equal(pi.calls.at(-1).payload.id, preset.id);
    const reply = (id, status = 'present') => pi.subscribers.connection({ payload: { type: 'connection', paired: true, browser: 'chrome',
      extensionOnline: true, playerActive: true, playlistMembership: { id, browser: 'chrome', status } } });
    reply(preset.id);
    assert.match(playlistMembership.textContent, /한 번/);
    reply(preset.id, 'found');
    assert.match(playlistMembership.textContent, /현재 곡.*토글/);
    assert.doesNotMatch(playlistMembership.textContent, /한 번/);
    reply('PL_other');
    assert.equal(playlistMembership.textContent, '');
    assert.equal(pi.calls.some(call => call.event === 'setSettings'), false);
  }
});

test('membership receipts expire and cannot follow a different track, tab or pairing', async () => {
  const { createDeckController } = await import('../streamdeck/src/application/deck-controller.cjs');
  const preset = { browser: 'chrome', id: 'PL_one', name: '가요' };
  const access = { browser: 'chrome', generation: 1 };
  const state = { title: 'Song', pageId: 'doc', trackEpoch: 'start', playerTrackId: 'aaaaaaaaaaa' };
  let tab = '1', time = 0, reply, finish;
  const controller = createDeckController({
    displayed: new Map(), onChange() {}, now: () => time, ports: {}, output: { send(event) { reply = event.payload; } },
    session: { access, paired: true, extensionOnline: () => true }, players: { selected: () => [tab, state] },
    commands: { errorFor: () => '', request: (type, amount, { onPlaylist }) => new Promise(resolve => {
      finish = async () => { onPlaylist({ status: 'present' }); resolve(true); await Promise.resolve(); };
    }) },
  });
  const event = (payload, event = 'sendToPlugin') => controller.handle({ event, payload, context: 'one',
    action: 'io.github.minjungw00.musicdeckbridge.playlist' });
  event({ settings: { playlistDestination: preset } }, 'willAppear');
  const start = () => event({ type: 'playlist-check', ...preset });
  const poll = () => { event({ type: 'get-connection' }); return reply.playlistMembership?.status; };
  start();
  assert.equal(poll(), 'checking');
  await finish();
  assert.equal(poll(), 'present');
  time += 5001;
  assert.equal(poll(), undefined);
  for (const change of [() => { state.trackEpoch = 'new'; }, () => { tab = '2'; }, () => { access.generation++; }]) {
    start();
    change();
    await finish();
    assert.equal(poll(), undefined);
  }
});
