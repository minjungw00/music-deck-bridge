import { loadExtension } from './extension.mjs';
import vm from 'node:vm';

export const musicSender = { tab: { id: 55 }, frameId: 0, url: 'https://music.youtube.com/' };

// Model the two site sliders and a deliberately nonlinear audio volume curve.
// The isolated content script only sees shared DOM attributes, not page properties.
export function playerHarness({ compact = false, available = true, delay = 0, date = Date } = {}) {
  const audio = Object.assign(new EventTarget(), {
    readyState: 4, paused: false, ended: false, muted: false, volume: 0.25, duration: 120,
    currentSrc: 'fixture://initial', currentTime: 0 });
  const state = { savedVolume: 50, changes: [], muteClicks: 0 };
  const sliders = ['volume-slider', 'expand-volume-slider'].map((id, index) => ({
    id, step: 5, disabled: false, _value: 50,
    get value() { return this._value; },
    getAttribute(name) { return name === 'aria-valuenow' ? String(this.value) : null; },
    set value(value) { this._value = Math.max(0, Math.min(100, Math.round(Number(value) / this.step) * this.step)); },
    getClientRects() { return (index === (compact ? 1 : 0)) ? [{}] : []; },
    dispatchEvent(event) {
      if (event.type !== 'change') throw new Error('The site expects a slider change');
      state.changes.push(this.value);
      setSiteVolume(this.value);
      return true;
    },
  }));
  function setSiteVolume(value) {
    state.savedVolume = value;
    audio.volume = (value / 100) ** 2;
    audio.muted = value === 0;
    for (const slider of sliders) slider._value = value;
  }
  const button = {
    getAttribute() { return null; },
    click() {
      state.muteClicks++;
      audio.muted = !audio.muted;
      for (const slider of sliders) slider._value = audio.muted ? 0 : state.savedVolume;
    },
  };
  const bar = Object.assign(new EventTarget(), {
    querySelector: () => null,
    querySelectorAll: selector => selector === '.volume, #expand-volume' ? [button] :
      available && selector === '#volume-slider, #expand-volume-slider' ? sliders : [],
  });
  for (const slider of sliders) {
    slider.dispatchInput = function () {
      const event = new Event('input');
      event.composedPath = () => [this, bar];
      bar.dispatchEvent(event);
    };
  }
  const controls = bar.querySelectorAll;
  const page = { document: { querySelector: selector => available && selector === 'ytmusic-player-bar' ? bar : null,
    querySelectorAll: selector => selector === 'video, audio' ? [audio] : selector.startsWith('ytmusic-player-bar, ') && available ? [bar] : [] }, Event,
    setTimeout, clearTimeout, AbortController, performance, Date: date };
  const scriptCalls = [];
  // MAIN-world globals persist across injections in a real document.
  const pageContext = vm.createContext(page);
  let listener;
  const chrome = {
    storage: { local: { setAccessLevel: async () => {} } },
    runtime: {
      onMessage: { addListener(fn) { listener = fn; } },
      onInstalled: { addListener() {} }, onStartup: { addListener() {} },
    },
    alarms: { onAlarm: { addListener() {} } },
    scripting: { async executeScript(options) {
      scriptCalls.push(options);
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      pageContext.args = options.args;
      const result = await vm.runInContext(`(${options.func.toString()})(...args)`, pageContext);
      return [{ result }];
    } },
  };
  loadExtension({ chrome, Date: date });
  return {
    audio, sliders, button, state, scriptCalls, setSiteVolume,
    setRatingTarget(videoId, location, title) {
      page.location = location;
      page.URL = URL;
      bar.playerApi = { getPlayerState: () => 2, getVideoData: () => ({ video_id: videoId, title }) };
    },
    setQueue(queue) { bar.queue = queue; },
    setNavigator(properties) { page.navigator = properties; },
    setUserActivation(activation) { page.navigator = { userActivation: activation }; },
    setDocument(document) {
      bar.querySelector = selector => document.querySelector('ytmusic-player-bar ' + selector);
      bar.querySelectorAll = selector => selector === '.volume, #expand-volume' ||
        selector === '#volume-slider, #expand-volume-slider' ? controls(selector) :
        document.querySelectorAll('ytmusic-player-bar ' + selector);
      page.document = { ...document,
        querySelectorAll: selector => selector.startsWith('ytmusic-player-bar, ') ? [bar] : document.querySelectorAll(selector),
        querySelector: selector => selector === 'ytmusic-player-bar' ? bar : document.querySelector(selector) };
    },
    contentSliders: available ? sliders.map(slider => ({
      getAttribute: name => name === 'aria-valuenow' ? String(slider.value) : null,
      getClientRects: () => slider.getClientRects(),
      matches: () => true,
    })) : [],
    send: (message, sender = musicSender) => new Promise(resolve => listener(message, sender, resolve)),
  };
}
