'use strict';
(function (root) {
  // Chrome serializes this function into MAIN. All helpers must stay inside it;
  // the worker module only publishes its entry point, never page data.
  async function playerPlayback(type, argument, dispatchOnly = false, queueStartup = false, trace = false,
    dispatchBy, originTime, moreVolume = false, playlistId, selection) {
    // The watch URL can keep a restore waiting. Only a live selection
    // with the original confirmation can authorize its input.
    function matchesSelection(state) {
      if (!selection) return true;
      if (!selection.trackId) return (type === 'repeat' || type === 'shuffle') &&
        (!selection.queueTrackId || state.videoId === selection.queueTrackId) && selectionActive(selection.checkId);
      const urlId = new URL(location.href).searchParams.get('v');
      return state.videoId === selection.trackId && (!urlId || urlId === state.videoId) &&
        matchesTitle(selection, state) && selectionActive(selection.checkId);
    }
    if (selection && !matchesSelection(readPlayer())) return { ok: false, reason: 'player-changed' };
    if (type === 'volume_delta' || type === 'volume_set' || type === 'mute') {
      return controlPlayerVolume(type, argument, dispatchBy, originTime);
    }
    // Also guard frame-based injection on browsers without a document target.
    if (originTime && originTime !== globalThis.performance?.timeOrigin) {
      return { ok: false, reason: 'player-changed', diagnostic: { documentChanged: true } };
    }
    if (dispatchBy && Date.now() >= dispatchBy) return { ok: false, reason: 'command-timeout' };
    if (type === 'rating-result') return checkRatingTarget(argument, activeBar(), false);
    if (type === 'like' || type === 'dislike') return rateCurrentTrack(type, argument);
    const expiresAt = argument;
    const key = Symbol.for('music-deck-bridge.playback');
    const control = globalThis[key] ||= { sequence: 0, latest: 0, interrupt: 0,
      dispatch: Promise.resolve(), results: new Map() };
    if (type === 'result') return await readCompletion(expiresAt);
    if (type === 'state') return playerSnapshot();
    if (type === 'repeat' || type === 'shuffle') return scheduleQueueChange();
    if (!['play', 'toggle', 'next', 'prev'].includes(type)) return { ok: false };

    const navigation = type === 'next' || type === 'prev';
    const selector = type === 'next' ? '.next-button' : type === 'prev' ? '.previous-button' : '.play-pause-button';
    const actionButton = () => findButton(selector).button;
    let readinessRetries = 0, waitingPlayer = null;
    const pausedBeforeNavigation = navigationPauseGuard();
    const request = registerRequest();
    const { preceding, epoch } = request;
    let sequence;
    const expires = Number(expiresAt) || Infinity;
    const tickStart = ticks(), wallStart = Date.now();
    const currentTime = () => Date.now() - wallStart >= 30000 ? Infinity : wallStart + (ticks() - tickStart);
    let deadline = Math.min(expires, dispatchBy || Infinity, currentTime() + (dispatchOnly ? 30000 : 10000));
    const diagnostic = createDiagnostics();
    const events = createPlayerEvents();
    const recovery = createStartupRecovery();

    const operation = complete();
    const completion = request.result = trace ? operation.then(result => ({ ...result, trace: diagnostic.trace() })) : operation;
    // Keep the saved command's isolated listener alive through readiness
    // waits and any preparatory Play. Live inputs retain split receipts.
    if (!dispatchOnly || selection) return await completion;
    return retainCompletion();

    function read() { return diagnostic.observe(readPlayer()); }
    function failure(reason) { return diagnostic.failure(reason, recovery.attempts); }
    function sameOwner(target, state) {
      return target.bar === state.bar && target.api === state.api &&
        (target.api != null || target.media === state.media);
    }
    function samePlayer(target, state) {
      if (!sameOwner(target, state) || (Number.isInteger(target.index) && target.index !== state.index)) return false;
      if (!target.key || target.key === state.key) return true;
      // A cued player can expose its video ID only after playback starts.
      return !target.videoId && Boolean(state.videoId) && target.media === state.media &&
        target.key === target.mediaSource && target.mediaSource === state.mediaSource;
    }
    function playbackScopeError(state) {
      const target = request.target ?? preceding?.target;
      if (!target) return null;
      if (epoch !== control.playbackEpoch) return 'command-superseded';
      return samePlayer(target, state) ? null : 'player-changed';
    }
    function started(state) {
      return Number.isFinite(state.state) ? state.state === 1 : state.playing && state.media?.readyState >= 2;
    }
    // The site can report UNSTARTED for a paused, loaded track. Require
    // continuity with observed playback/buffering in this phase so that
    // a fresh cue or a changed destination can still start.
    function navigationPauseGuard(origin) {
      let active;
      return state => {
        if (state.playing) active = state;
        if (!active) return false;
        // Only buffering on the original selection after a navigation click
        // can precede a new, initially paused destination.
        if (state.state === 2) {
          const changed = (active.videoId && state.videoId && active.videoId !== state.videoId) ||
            (Number.isInteger(active.index) && Number.isInteger(state.index) && active.index !== state.index);
          return !(origin && active.state === 3 && samePlayer(origin, active) && changed);
        }
        return state.state === -1 && state.mediaPaused && state.media?.readyState >= 2 && !state.media.ended &&
          state.media === active.media && state.mediaSource && state.mediaSource === active.mediaSource &&
          samePlayer(active, state);
      };
    }
    function resolveBar() {
      const bars = [...document.querySelectorAll('ytmusic-player-bar')].filter(bar =>
        bar.isConnected !== false && !bar.hidden && !bar.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
        bar.checkVisibility?.({ visibilityProperty: true }) !== false && bar.getClientRects?.().length !== 0);
      if (bars.length < 2) return { bar: bars[0] };
      const owners = bars.filter(bar => bar.querySelector('#movie_player') ||
        [...bar.querySelectorAll('video, audio')].some(media => media.readyState > 0));
      return owners.length === 1 ? { bar: owners[0] } : { ambiguous: true };
    }
    function activeBar() { return resolveBar().bar; }
    function mediaFor(bar) {
      const all = [...document.querySelectorAll('video, audio')].filter(item => {
        const owner = item.closest?.('ytmusic-player-bar');
        return !owner || owner === bar;
      });
      return all.find(item => item.readyState > 0 && !item.paused) ||
        all.find(item => item.readyState > 0 && Number.isFinite(item.duration)) || all[0];
    }
    function apiFor(bar) {
      const api = bar?.querySelector?.('#movie_player') || document.querySelector('#movie_player');
      const owner = api?.closest?.('ytmusic-player-bar');
      return !owner || owner === bar ? api : null;
    }
    function hidden(element) {
      return element.hidden || element.closest?.('[hidden], [inert], [aria-hidden="true"]') ||
        (element.checkVisibility ? !element.checkVisibility({ visibilityProperty: true }) :
          element.getClientRects?.().length === 0);
    }
    function disabledBy(element) {
      const aria = element.getAttribute('aria-disabled');
      if (element.disabled || element.hasAttribute?.('disabled') || aria === 'true') return 'button';
      if (element.closest?.('[disabled]')) return 'ancestor';
      const owner = element.closest?.('[aria-disabled="true"]');
      if (!owner) return null;
      if (owner.localName !== 'ytmusic-player-bar' || owner.parentElement?.closest('[aria-disabled="true"]')) return 'ancestor';
      return aria === 'false' ? null : 'bar';
    }
    function disabled(element) { return Boolean(disabledBy(element)); }
    function usable(button) { return button && !hidden(button) && !disabled(button); }
    function findButton(selector, { bar } = resolveBar()) {
      const matches = [...(bar?.querySelectorAll(selector) || [])];
      const visible = matches.filter(item => !hidden(item));
      const button = visible.find(item => !disabled(item));
      const lock = !button && visible.length ? disabledBy(visible[0]) : null;
      return { button, count: matches.length, disabledBy: lock === 'bar' ? 'ancestor' : lock,
        barOnly: lock === 'bar' && visible.length === 1,
        status: button ? 'enabled' : visible.length ? 'disabled' : matches.length ? 'hidden' : 'missing' };
    }
    function supportsMute(api) {
      return typeof api?.mute === 'function' && typeof api?.unMute === 'function';
    }
    function selectionActive(checkId) {
      return Boolean(checkId) && !window.dispatchEvent(new Event(checkId, { cancelable: true }));
    }
    function matchesTitle({ title, checkId }, player) {
      if (!title || !player.bar || player.videoTitle === null) return false;
      const label = player.bar.querySelector('.title.ytmusic-player-bar') || player.bar.querySelector('.title');
      const visible = label?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 180);
      const apiTitle = player.videoTitle.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 180);
      return title === visible && (apiTitle ? title === apiTitle : Boolean(checkId));
    }
    function checkRatingTarget(target, bar, beforeClick) {
      const { trackId, apiOnly } = target;
      const urlId = new URL(location.href).searchParams.get('v');
      const changed = { ok: false, reason: 'player-changed' };
      if (urlId !== trackId && (!apiOnly || urlId)) return changed;
      const player = bar && readPlayer({ bar });
      // Only an input that has not yet clicked may request a retry.
      if (!player?.videoId) return beforeClick ? { ok: false, retry: true } : { ok: false, reason: 'playback-unconfirmed' };
      if (player.videoId !== trackId || (beforeClick && !matchesTitle(target, player))) return changed;
      return { ok: true };
    }
    function rateCurrentTrack(kind, target) {
      const { rating } = target;
      const bar = activeBar();
      const changed = { ok: false, reason: 'player-changed' };
      const unavailable = { ok: false, retry: true };
      if (!bar) return unavailable;
      // Match the isolated reader's controls. Recheck both identities and
      // click in one task, without yielding to navigation or a new selection.
      const selector = `#button-shape-${kind} button, #${kind}-button button, .${kind} button`;
      for (const renderer of bar.querySelectorAll('ytmusic-like-button-renderer')) {
        if (renderer.disabled || renderer.getAttribute('aria-disabled') === 'true') continue;
        const controls = renderer.querySelectorAll(selector);
        const buttons = controls.length ? controls : renderer.querySelectorAll(`#${kind}-button, .${kind}`);
        const button = [...buttons].find(usable);
        if (!button) continue;
        const previous = renderer.getAttribute('like-status');
        if (rating && ['LIKE', 'DISLIKE', 'INDIFFERENT'].includes(previous) && previous !== rating) return changed;
        const match = checkRatingTarget(target, bar, true);
        if (!match.ok) return match;
        // Only an active isolated listener with the original confirmation
        // cancels this event. A missing listener also cancels the rating.
        if (target.checkId && !selectionActive(target.checkId)) return changed;
        if (dispatchBy && Date.now() >= dispatchBy) return { ok: false, reason: 'command-timeout' };
        button.click();
        return { ok: true };
      }
      return unavailable;
    }
    // The site mounts independent controls at different times. A property
    // can exist before its owner is ready. Only read-only probes may fall
    // back here. Never retry a write or click after a thrown exception.
    function observe(read, fallback) {
      try { return read(); } catch { return fallback; }
    }
    function playerSnapshot() {
      const scope = resolveBar();
      const state = readPlayer(scope);
      const issues = {};
      function inspect(action, probe) {
        const status = scope.ambiguous ? 'ambiguous' : observe(probe, 'missing');
        if (status !== 'enabled') issues[action] = status;
      }
      function mode(action) {
        const details = {};
        const route = readQueueControl(action, details, scope);
        inspect(action, () => details.button);
        return route?.mode ?? null;
      }
      const repeatMode = mode('repeat');
      const shuffleEnabled = mode('shuffle');
      inspect('prev', () => findButton('.previous-button', scope).status);
      inspect('next', () => findButton('.next-button', scope).status);
      inspect('toggle', () => {
        const toggle = findButton('.play-pause-button', scope);
        return toggle.barOnly && canUsePlaybackApi(state) ? 'enabled' : toggle.status;
      });
      inspect('volume', () => volumeControlTarget(scope.bar).status);
      inspect('mute', () => {
        const mute = findButton('.volume, #expand-volume', scope);
        const compact = mute.status === 'hidden' && usable(scope.bar?.querySelector('.expand-button')) &&
          supportsMute(apiFor(scope.bar));
        return compact ? 'enabled' : mute.status;
      });
      return { observedTrackId: state.videoId, ...(state.videoTitle !== '' && { observedTitle: state.videoTitle }),
        playing: state.playing, playbackConfirmed: state.playable && started(state), muted: state.muted,
        repeatMode, shuffleEnabled, ...(Object.keys(issues).length && { controlIssues: issues }),
        ...playbackTime(state) };
    }
    // Mirror siteVolume in the isolated world. Only the closed compact
    // layout can use a CSS-hidden desktop slider as a volume proxy.
    function volumeControlTarget(bar) {
      const sliders = [...(bar?.querySelectorAll('#volume-slider, #expand-volume-slider') || [])]
        .filter(item => item.isConnected !== false);
      const visible = sliders.filter(item => !hidden(item) && item.getClientRects().length);
      let slider = visible.find(item => !disabled(item));
      if (!visible.length && sliders.length && usable(bar.querySelector('.expand-button')) &&
          collapsed(bar.querySelector('#expanding-menu, ytmusic-player-expanding-menu'))) {
        slider = sliders.find(item => item.id === 'volume-slider' && !item.hidden &&
          !item.closest?.('[hidden], [inert], [aria-hidden="true"]') && !disabled(item));
      }
      return { slider, status: slider ? 'enabled' : visible.length ? 'disabled' : sliders.length ? 'hidden' : 'missing' };
    }
    function collapsed(menu) {
      return menu?.hidden || menu?.getAttribute('aria-hidden') === 'true';
    }
    function readQueueControl(command, details = {}, scope = resolveBar()) {
      const route = observe(() => queueRoute(command, details, scope));
      if (route === undefined) details.button = 'missing';
      return route;
    }
    function queueRoute(command, details, { bar, ambiguous }) {
      const buttons = [...(bar?.querySelectorAll(`yt-icon-button.${command}, #expand-${command}`) || [])];
      const visible = buttons.filter(item => !hidden(item));
      details.buttonCount = buttons.length;
      details.button = ambiguous ? 'ambiguous' : buttons.length ? 'hidden' : 'missing';
      for (const button of visible.length ? visible : buttons) {
        const nested = button.closest('ytmusic-player-controls');
        const owner = nested && (command === 'repeat' ? nested.repeatMode != null : nested.shuffleOn != null)
          ? nested : bar;
        const locked = [bar, nested].some(item => command === 'repeat' ? item?.isRepeatButtonDisabled === true :
          item?.isShuffleDisabled === true || item?.isShuffleButtonDisabled === true);
        const menu = button.closest('#expanding-menu, ytmusic-player-expanding-menu');
        let opener;
        if (!visible.length) {
          if (!collapsed(menu) || button.id !== 'expand-' + command || button.hidden ||
              button.closest('[inert]') || button.closest('[hidden], [aria-hidden="true"]') !== menu) continue;
          opener = bar.querySelector('.expand-button');
          if (!opener || hidden(opener)) continue;
        }
        const lock = disabledBy(button) || (opener && disabledBy(opener));
        if (locked || lock) {
          details.button = 'disabled';
          details.disabledBy = locked || lock === 'button' ? 'button' : 'ancestor';
          continue;
        }
        const mode = command === 'repeat' ? owner.repeatMode : shuffleMode(owner, button);
        details.button = 'enabled';
        details.disabledBy = null;
        if (command === 'repeat' ? ['NONE', 'ALL', 'ONE'].includes(mode) : typeof mode === 'boolean') {
          return { bar, owner, button, mode, menu, opener };
        }
      }
      return null;
    }
    function shuffleMode(owner, button) {
      const pressed = button.getAttribute('aria-pressed') ?? button.querySelector?.('button')?.getAttribute('aria-pressed');
      if (pressed === 'true' || pressed === 'false') return pressed === 'true';
      return owner.shuffleOn;
    }
    function queueItems(owner) {
      try {
        const items = owner.queue?.getItems?.();
        if (!Array.isArray(items) || items.length < 2 || items.length > 2048) return null;
        // getItems may allocate new wrappers on every read. Unidentified
        // items must retain their object identity to count as a reordering.
        return items.map(item => item?.playlistPanelVideoRenderer?.videoId ??
          item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer?.videoId ??
          item?.videoId ?? item);
      } catch { return null; }
    }
    function reordered(before, after) {
      if (!after || before.length !== after.length || before.every((item, i) => item === after[i])) return false;
      const counts = new Map();
      for (const item of before) counts.set(item, (counts.get(item) || 0) + 1);
      for (const item of after) {
        if (!counts.get(item)) return false;
        counts.set(item, counts.get(item) - 1);
      }
      return true;
    }
    // Without a playlist ID or an API song ID, keep a conservative
    // fallback while the compact menu opens.
    function pendingTrack(bar) {
      const text = selector => bar?.querySelector(selector)?.textContent?.trim() || '';
      const id = new URLSearchParams(globalThis.location?.search).get('v');
      return { id: /^[\w-]{11}$/.test(id || '') ? id : '',
        title: text('.title.ytmusic-player-bar') || text('.title'), byline: text('.byline').replace(/\s+/g, ' ').split(/ •(?: |$)/, 1)[0] };
    }
    function samePendingTrack(target, current) {
      const before = target.pendingTrack;
      const after = pendingTrack(current.bar);
      if (before.id !== after.id || before.title !== after.title || before.byline !== after.byline ||
          target.media !== current.media) return false;
      if (current.videoId && before.id) return current.videoId === before.id;
      return target.key === current.key;
    }
    function watchMenuClose(menu, interrupt) {
      const observer = new MutationObserver(records => {
        // Reconstruct each transition backwards. Open, close and reopen
        // can all occur in one render before the next readiness check.
        let hidden = menu.hidden, aria = menu.getAttribute('aria-hidden') === 'true';
        for (const change of records.reverse()) {
          const closed = hidden || aria;
          if (change.attributeName === 'hidden') hidden = change.oldValue !== null;
          else aria = change.oldValue === 'true';
          if (closed && !hidden && !aria) return interrupt();
        }
      });
      observer.observe(menu, { attributes: true, attributeOldValue: true, attributeFilter: ['hidden', 'aria-hidden'] });
      return observer;
    }
    // Render waits use elapsed time. Keep the sender's absolute cutoff too:
    // a suspended page or a backward clock adjustment cannot extend a command.
    function ticks() { return globalThis.performance?.now?.() ?? Date.now(); }
    function deadlineGuard() {
      const start = ticks(), wall = Date.now();
      return limit => Date.now() < limit && ticks() - start < limit - wall;
    }
    function currentPlaylist() {
      return globalThis.location ? new URLSearchParams(location.search).get('list') || '' : '';
    }
    function scheduleQueueChange() {
      // Both commands share one menu. Bind the target now but read the mode
      // only once any earlier transaction has finished cleaning up.
      const beforeDeadline = deadlineGuard();
      const target = readPlayer();
      target.playlistId = playlistId ?? currentPlaylist();
      if (!target.playlistId && !target.videoId) target.pendingTrack = pendingTrack(target.bar);
      // Latch departures even while waiting behind another menu operation.
      // MAIN may also run without an isolated selection on older receivers.
      const observe = () => {
        if (currentPlaylist() !== target.playlistId) target.changed = true;
      };
      const events = selection ? [] : [
        [globalThis.navigation, 'currententrychange'], [globalThis, 'popstate'], [document, 'yt-navigate-finish'],
      ];
      for (const [source, name] of events) source?.addEventListener?.(name, observe);
      const next = (control.menuDispatch || Promise.resolve())
        .then(() => changeQueueControl(target, beforeDeadline))
        .finally(() => {
          for (const [source, name] of events) source?.removeEventListener?.(name, observe);
        });
      control.menuDispatch = next.catch(() => {});
      return next;
    }
    async function changeQueueControl(target, beforeDeadline) {
      const expires = Number(expiresAt) || Infinity;
      const dispatchLimit = Math.min(expires, dispatchBy || Infinity);
      const diagnostic = {};
      const changed = { ok: false, reason: 'player-changed' };
      const samePlaylist = () => !target.changed && target.playlistId === currentPlaylist();
      if (!samePlaylist()) return changed;
      const before = readQueueControl(type, diagnostic);
      const unavailable = { ok: false, reason: `${type}-unavailable`, diagnostic };
      const timeout = { ok: false, reason: 'command-timeout' };
      if (!beforeDeadline(dispatchLimit)) return timeout;
      if (!before) {
        if (queueStartup && (diagnostic.button === 'missing' || !target.ready)) unavailable.retry = true;
        return unavailable;
      }
      const { bar, button, opener, menu, owner, mode } = before;
      const matches = (confirmedInput = false) => {
        const current = readPlayer();
        if (!matchesSelection(current) || !samePlaylist() || current.bar !== bar || !current.playable) return false;
        // The playlist owns its modes across automatic song changes. A saved
        // input still has the independent song check in matchesSelection.
        if (target.playlistId) return sameOwner(target, current);
        if (target.pendingTrack && !samePendingTrack(target, current)) return false;
        const moved = confirmedInput && type === 'shuffle' && target.key && target.key === current.key;
        return samePlayer(moved ? { ...target, index: undefined } : target, current);
      };
      if (!target.playable || !matches()) return changed;
      let interrupted = false, dispatched = false;
      const interrupt = () => { interrupted = true; };
      const onInput = event => { if (event.isTrusted) interrupt(); };
      const listeners = opener ? new AbortController() : null;
      let menuObserver;
      try {
        if (opener) {
          const options = { capture: true, signal: listeners.signal };
          for (const name of ['pointerdown', 'keydown', 'wheel', 'click', 'pagehide']) {
            window.addEventListener(name, onInput, options);
          }
          window.addEventListener('resize', interrupt, options);
          const until = ticks() + 480;
          menuObserver = watchMenuClose(menu, interrupt);
          if (!beforeDeadline(dispatchLimit)) return timeout;
          opener.click();
          // Give the site a render turn. Never toggle the opener to retry.
          for (;;) {
            await wait();
            if (!beforeDeadline(dispatchLimit)) return timeout;
            if (interrupted || !matches() || !button.isConnected || !menu.contains(button) ||
                !bar.contains(menu) || bar.querySelector('.expand-button') !== opener || !usable(opener)) return changed;
            if (collapsed(menu) || hidden(button)) {
              if (ticks() < until && !disabled(button)) continue;
              return unavailable;
            }
            const route = readQueueControl(type, diagnostic);
            if (route?.owner !== owner || route.button !== button || route.mode !== mode ||
                route.menu !== menu) return unavailable;
            break;
          }
        }
        // Some player variants shuffle locally without retaining an on/off mode.
        const order = type === 'shuffle' && !mode ? queueItems(owner) : null;
        if (!matches()) return changed;
        if (!beforeDeadline(dispatchLimit)) return timeout;
        dispatched = true;
        button.click();
        const deadline = ticks() + 1200;
        while (ticks() < deadline && beforeDeadline(expires)) {
          if (!matches(true)) return changed;
          const after = readQueueControl(type);
          if (after?.owner === owner) {
            if (after.mode !== mode) return { ok: true };
            if (order && reordered(order, queueItems(owner))) return { ok: true, queueReordered: true };
          }
          await wait();
        }
        return beforeDeadline(expires) ? { ok: false, reason: 'playback-unconfirmed' } : timeout;
      } finally {
        menuObserver?.disconnect();
        listeners?.abort();
        if (opener && !interrupted && matches(dispatched) && bar.contains(menu) && !hidden(menu) &&
            bar.querySelector('.expand-button') === opener && usable(opener) &&
            beforeDeadline(dispatched ? expires : dispatchLimit)) {
          try { opener.click(); } catch { /* Cleanup cannot change the command result. */ }
        }
      }
    }
    function playButton() { return findButton('.play-pause-button').button; }
    function canStart(state) {
      // CUED can precede loaded media/metadata; an initialized API alone cannot.
      return state.playable && state.queueReady && state.apiReady && state.state === 5 && usable(playButton());
    }
    function canRecoverStartup(state) {
      return state.ready && state.state === -1 && !(state.media?.readyState > 0) &&
        /^[\w-]{11}$/.test(state.key) && typeof state.api?.playVideo === 'function';
    }
    function canPauseDuringBuffering(state) {
      return type === 'toggle' && state.state === 3 &&
        /^[\w-]{11}$/.test(state.key) && typeof state.api?.pauseVideo === 'function';
    }
    function wait() { return new Promise(resolve => setTimeout(resolve, 80)); }
    function error(state) {
      if (superseded()) return 'command-superseded';
      if (resolveBar().ambiguous || !matchesSelection(state)) return 'player-changed';
      return events.failure(state);
    }

    async function requestPlay(state, initializing = false) {
      if (!state.ready && canStart(state)) {
        diagnostic.phase = 'play-button'; diagnostic.capture(state); playButton().click(); return true;
      }
      if (typeof state.api?.playVideo === 'function') {
        if (initializing && canRecoverStartup(state)) recovery.arm(state);
        diagnostic.phase = 'play-api';
        diagnostic.capture(state);
        // Observe playback itself; a site's promise need not settle at startup.
        state.api.playVideo()?.catch?.(error => events.reject(error));
        return true;
      }
      const button = playButton();
      if (!usable(button)) return false;
      diagnostic.phase = 'play-button';
      diagnostic.capture(state);
      button.click(); return true;
    }

    function requestPause(state) {
      diagnostic.phase = 'pause-api';
      diagnostic.capture(state);
      state.api.pauseVideo()?.catch?.(error => events.reject(error, 'pause-api'));
    }

    // Never bootstrap navigation or guess a toggle from stale media.
    function canUsePlaybackApi(state) {
      if (type === 'next' || type === 'prev' || !state.ready || !state.apiReady ||
          !/^[\w-]{11}$/.test(state.videoId) || !(state.media?.readyState >= 2) ||
          state.media.ended || state.media.error || state.media.paused !== !state.playing ||
          ![-1, 1, 2].includes(state.state)) return false;
      try {
        if (document.querySelector('#movie_player.ad-showing, #movie_player.ad-interrupting') ||
            state.api.getAdState?.() > 0) return false;
        return typeof state.api[state.playing ? 'pauseVideo' : 'playVideo'] === 'function';
      } catch { return false; }
    }

    function waitForButton(state, primed = false) {
      // Stay in this document with the original sequence. Never return a
      // re-dispatchable request after a preparatory Play.
      if (state.ready && findButton(selector).status === 'hidden') return { result: failure('player-not-ready') };
      if (navigation && started(state)) waitingPlayer = state;
      if (primed && !dispatchOnly) return { result: failure('player-not-ready') };
      return { result: { ok: false, retry: true } };
    }

    // Check the same target and deadline both before and after waiting for
    // readiness. Keep the final check and the input on the same event turn.
    function dispatchError(state) {
      return playbackScopeError(state) || error(state) || (currentTime() >= deadline ? 'command-timeout' : null);
    }
    function readyForInput(state) {
      return state.ready && (!navigation || started(state));
    }
    function beginConfirmation() {
      deadline = Math.min(expires, currentTime() + 10000);
      diagnostic.phase = 'confirm';
    }
    function playbackInput(state, explicitApi, bufferingPause) {
      // The toggle button may still show the previous state for held inputs.
      const heldReady = preceding && state.ready;
      if (bufferingPause || ((heldReady || explicitApi) && state.playing && typeof state.api?.pauseVideo === 'function')) {
        return 'pause-api';
      }
      const startupPlay = !navigation && state.ready && state.state === -1 && !(state.media?.readyState > 0);
      if ((heldReady || startupPlay || explicitApi) && !state.playing && typeof state.api?.playVideo === 'function') {
        return 'play-api';
      }
      return navigation ? 'navigate-button' : state.playing ? 'pause-button' : 'play-button';
    }

    async function prepareAndDispatch() {
      let before = read();
      const initialError = dispatchError(before);
      if (initialError) return { result: failure(initialError) };
      if (!before.ready && !dispatchOnly && !canStart(before)) return { result: { ok: false, retry: true } };
      if (waitingPlayer) {
        if (!samePlayer(waitingPlayer, before)) return { result: failure('player-changed') };
        if (!before.playing) return { result: failure('command-superseded') };
      }
      // Only initialization occupies the queue. Later Play/Pause interrupts
      // undispatched navigation at the next bounded observation tick.
      let primed = false;
      while (!readyForInput(before)) {
        const readinessError = error(before);
        if (readinessError) return { result: failure(readinessError) };
        if (currentTime() >= deadline) return { result: failure('player-not-ready') };
        if (!navigation && canStart(before)) break;
        // A site Pause has no Deck sequence number. Never prime a player
        // that was already playing or buffering while this input waited.
        if (navigation && pausedBeforeNavigation(before)) {
          return { result: failure('command-superseded') };
        }
        if ((before.ready || canStart(before)) && navigation && !before.playing && !primed) {
          if (!usable(actionButton())) return waitForButton(before);
          events.subscribe(before);
          if (!await requestPlay(before, true) && !dispatchOnly) return { result: { ok: false, retry: true } };
          diagnostic.phase = 'prepare';
          primed = true;
        }
        before = read();
        const startupError = error(before);
        if (startupError) return { result: failure(startupError) };
        if (readyForInput(before)) break;
        if (navigation && pausedBeforeNavigation(before)) return { result: failure('command-superseded') };
        await recovery.step(before);
        diagnostic.phase = 'prepare';
        readinessRetries++;
        await wait(); before = read();
      }
      return dispatchPrepared(before, primed);
    }

    async function dispatchPrepared(before, primed) {
      const finalError = dispatchError(before);
      if (finalError) return { result: failure(finalError) };
      if (!navigation) request.target = before;
      recovery.clear();
      if (type === 'play' && before.playing) {
        if (started(before)) return { result: { ok: true } };
        // A new tab may already have requested playback and still be buffering.
        events.subscribe(before);
        control.latest = sequence;
        beginConfirmation();
        return { before };
      }
      const match = findButton(selector);
      const button = match.button;
      // The button can lag behind playback. When the API and media agree,
      // send one explicit Pause without risking a second toggle.
      const pausePlaying = button && before.state === 1 && before.playing;
      const explicitApi = (pausePlaying || (!button && match.barOnly)) && canUsePlaybackApi(before);
      if (!button && !explicitApi) return waitForButton(before, primed);
      if (!events.subscribed) events.subscribe(before);
      events.watchSeek(before.media);
      control.latest = sequence;
      const bufferingPause = canPauseDuringBuffering(before);
      const input = playbackInput(before, explicitApi, bufferingPause);
      if (input === 'pause-api') requestPause(before);
      else if (input === 'play-api') await requestPlay(before, true);
      else {
        diagnostic.phase = input;
        diagnostic.capture(before);
        // Navigation deliberately leaves the original track at this point.
        if (navigation) selection = null;
        button.click();
      }
      beginConfirmation();
      return { before, bufferingPause };
    }

    async function confirm(before, recoverBufferedPause) {
      const observe = navigation ? observeNavigation(before) : observePlayback(before, recoverBufferedPause);
      while (currentTime() < deadline) {
        const after = read();
        const reason = error(after);
        if (reason) return failure(reason);
        const result = await observe(after);
        if (result) return result;
        await wait();
      }
      return failure('playback-unconfirmed');
    }

    function autoplayDenied(media) {
      try {
        const policy = globalThis.navigator?.getAutoplayPolicy?.(media);
        return policy === 'disallowed' || (policy === 'allowed-muted' && !media.muted && media.volume > 0);
      } catch { return false; }
    }

    function observePlayback(before, recoverBufferedPause) {
      const policyCheckAt = currentTime() + 650;
      const desiredPlaying = type === 'play' || !before.playing;
      let pausedSince;
      function confirmedPause(after) {
        if (!after.api) return after.mediaPaused === true && !after.media.ended;
        if (after.state === 2) return true;
        // Some loaded players expose -1 for both initial and paused media.
        // Require an actual playing-to-paused transition on the same source.
        // A temporary loss of state during buffering cannot qualify.
        if (before.state !== 1 || before.mediaPaused !== false || !before.mediaSource ||
            after.state !== -1 || !after.apiReady || after.media !== before.media ||
            after.mediaSource !== before.mediaSource || !after.mediaPaused ||
            after.media.readyState < 2 || after.media.ended || !samePlayer(before, after)) {
          pausedSince = undefined;
          return false;
        }
        pausedSince ??= ticks();
        return ticks() - pausedSince >= 240;
      }
      return async after => {
        if (desiredPlaying ? started(after) : confirmedPause(after)) {
          if (!samePlayer(request.target, after)) return failure('player-changed');
          request.target = after;
          return { ok: true };
        }
        // Give the site its normal click first. Some Firefox players silently
        // stay unstarted instead of reporting onAutoplayBlocked.
        if (desiredPlaying && currentTime() >= policyCheckAt && after.media === before.media &&
            after.media?.paused && after.media.readyState >= 2 && [-1, 2, 5].includes(after.state) &&
            samePlayer(before, after) && autoplayDenied(after.media)) return failure('autoplay-blocked');
        if (recoverBufferedPause) {
          if (control.sequence !== sequence || !sameOwner(before, after) || after.key !== before.key || after.index !== before.index) {
            recoverBufferedPause = false;
          } else if (after.ready && started(after)) {
            // Retry an ignored buffering Pause once after the same track starts.
            recoverBufferedPause = false;
            requestPause(after);
          }
        }
        await recovery.step(after);
        diagnostic.phase = 'confirm';
      };
    }

    function observeNavigation(before) {
      let navigated = false, destinationRecoveryStarted = false, observedPlaying = false;
      const pausedAfterNavigation = navigationPauseGuard(before);
      const played = new Set();
      return async after => {
        navigated ||= Boolean((before.key && after.key && before.key !== after.key) ||
          (Number.isInteger(before.index) && Number.isInteger(after.index) && before.index !== after.index) ||
          (before.key === after.key && type === 'prev' && after.time < 2 && (after.time < before.time || events.seeked)));
        if (navigated && started(after)) return { ok: true };
        // An unconfirmed same-track restart can leave us observing a playing
        // track for seconds. A later site Pause is not a failed startup.
        observedPlaying ||= started(after);
        if (pausedAfterNavigation(after) || (observedPlaying && !after.playing && samePlayer(before, after))) {
          return failure('command-superseded');
        }
        // A same-item restart can omit a seek event. Recovery and navigation
        // confirmation use separate evidence.
        const target = JSON.stringify([after.key, after.index]);
        if (!after.playing && after.ready && !played.has(target) && played.size < 2) {
          const recoverDestination = navigated && !destinationRecoveryStarted && canRecoverStartup(after);
          if (await requestPlay(after, recoverDestination)) {
            played.add(target);
            if (recoverDestination) destinationRecoveryStarted = true;
          }
          diagnostic.phase = 'confirm';
        }
        await recovery.step(after);
        diagnostic.phase = 'confirm';
      };
    }

    // Receipts identify caller-visible results. Dispatch order only advances
    // when an input is admitted to the shared queue.
    function registerRequest() {
      const receipt = control.receipt = (control.receipt ?? control.sequence) + 1;
      const preceding = type === 'toggle' ? control.playback : null;
      if (type !== 'toggle') control.playbackEpoch = (control.playbackEpoch ?? 0) + 1;
      const next = { receipt, preceding, epoch: control.playbackEpoch, result: null, target: null, done: false };
      control.playback = navigation ? null : next;
      return next;
    }

    function retainCompletion() {
      control.results.set(request.receipt, request.result);
      while (control.results.size > 100) control.results.delete(control.results.keys().next().value);
      return { ok: true, pending: request.receipt };
    }

    async function readCompletion(receipt) {
      const result = control.results.get(receipt);
      if (!result) return { ok: false, reason: 'playback-unconfirmed', diagnostic: { phase: 'result', source: 'missing-result' } };
      try { return await result; }
      finally { control.results.delete(receipt); }
    }

    function releaseRequest() {
      request.done = true;
      if (control.playback !== request) return;
      let active = preceding;
      while (active?.done) active = active.preceding;
      control.playback = active;
    }

    async function waitForPreceding() {
      let timer;
      const timeout = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - currentTime())); });
      try { return await Promise.race([preceding.result, timeout]); }
      finally { clearTimeout(timer); }
    }

    function superseded() { return control.latest > sequence || (navigation && control.interrupt > sequence); }

    async function complete() {
      try {
        // Held toggles acknowledge receipt without entering the ordered input
        // queue or interrupting the preceding input's bounded recovery.
        if (preceding) {
          const previous = await waitForPreceding();
          if (!previous || currentTime() >= deadline) return failure('command-timeout');
          if (epoch !== control.playbackEpoch) return failure('command-superseded');
          if (!previous.ok) return failure(previous.reason === 'player-changed' ? 'player-changed' : 'command-superseded');
        }
        let dispatched = await enqueueDispatch();
        // A disabled button is a safe pre-dispatch retry. Keep the same receipt
        // and let other operations use the dispatch queue while it becomes ready.
        while (dispatchOnly && dispatched.result?.retry === true) {
          readinessRetries++;
          await wait();
          if (currentTime() >= deadline) return failure('player-not-ready');
          dispatched = await enqueueDispatch();
        }
        return dispatched.result || await confirm(dispatched.before, dispatched.bufferingPause);
      } catch (error) {
        diagnostic.recordFault('exception', null, error?.name);
        return failure(error?.name === 'NotAllowedError' && diagnostic.phase !== 'pause-api' ? 'autoplay-blocked' : 'player-error');
      } finally {
        releaseRequest();
        events.cleanup();
      }
    }

    function enqueueDispatch() {
      if (sequence === undefined) {
        sequence = ++control.sequence;
        if (!navigation) control.interrupt = sequence;
      }
      const dispatch = control.dispatch.then(prepareAndDispatch);
      control.dispatch = dispatch.then(() => {}, () => {});
      return dispatch;
    }

    function createStartupRecovery() {
      let target = null, attempts = 0;
      return {
        get attempts() { return attempts; },
        arm(state) {
          target = { bar: state.bar, api: state.api, key: state.key, index: state.index, nextAt: currentTime() + 1000 };
          attempts = 1;
        },
        clear() { target = null; },
        async step(state) {
          if (!target) return;
          // Progress/selection changes permanently cancel this input's recovery.
          if (!canRecoverStartup(state) || !sameOwner(target, state) || state.key !== target.key ||
              state.index !== target.index || !usable(playButton()) || error(state) ||
              control.interrupt > sequence || (!navigation && control.sequence > sequence) ||
              currentTime() >= deadline || attempts >= 4) {
            target = null; return;
          }
          if (currentTime() < target.nextAt) return;
          attempts++;
          target.nextAt = currentTime() + attempts * 1000;
          // Explicit Play is idempotent; never repeat Toggle or navigation.
          await requestPlay(state);
        },
      };
    }

    function createPlayerEvents() {
      let blocked = false, failed = false, seeked = false, source, media;
      const onBlocked = () => { blocked = true; };
      const onError = event => {
        failed = true;
        diagnostic.recordFault('site-event', typeof event === 'number' ? event : event?.data);
      };
      const onSeeked = () => { seeked = true; };
      return {
        get subscribed() { return Boolean(source); },
        get seeked() { return seeked; },
        subscribe(state) {
          source = state;
          diagnostic.phase = 'subscribe';
          source.api?.addEventListener?.('onAutoplayBlocked', onBlocked);
          source.api?.addEventListener?.('onError', onError);
        },
        watchSeek(value) {
          media = value;
          media?.addEventListener?.('seeked', onSeeked);
        },
        reject(error, phase = 'play-api') {
          diagnostic.recordFault(phase === 'pause-api' ? 'pause-rejection' : 'play-rejection', null, error?.name, phase);
          if (phase === 'play-api' && error?.name === 'NotAllowedError') blocked = true;
          else failed = true;
        },
        failure(state) {
          // Navigation may change the song and index, never the player that
          // received the preparatory Play or the navigation click.
          if (navigation && source && !sameOwner(source, state)) return 'player-changed';
          if (blocked) return 'autoplay-blocked';
          if (failed) return 'player-error';
          if (state.media?.error) {
            diagnostic.recordFault('media', state.media.error.code);
            return 'player-error';
          }
          return null;
        },
        cleanup() {
          source?.api?.removeEventListener?.('onAutoplayBlocked', onBlocked);
          source?.api?.removeEventListener?.('onError', onError);
          media?.removeEventListener?.('seeked', onSeeked);
        },
      };
    }

    function createDiagnostics() {
      let snapshot, fault = null, input = null;
      const exceptionName = value => ['Error', 'TypeError', 'ReferenceError', 'NotAllowedError',
        'InvalidStateError', 'SecurityError', 'AbortError', 'NotSupportedError'].includes(value) ? value : 'Other';
      const info = {
        phase: 'prepare',
        observe(state) { snapshot = state; return state; },
        capture(state) {
          // Capture primitives before a site error can clear media/selection.
          input = { state: state.state, apiReady: state.apiReady, mediaReady: state.media?.readyState,
            mediaPaused: state.media?.paused,
            hasTrack: Boolean(state.key), action: info.phase, api: state.apiSource,
            userActive: globalThis.navigator?.userActivation?.isActive ?? null,
            userEverActive: globalThis.navigator?.userActivation?.hasBeenActive ?? null };
        },
        recordFault(source, code, exception, phase = info.phase) {
          fault = { source, phase, code: Number.isInteger(code) && code >= 0 && code <= 999 ? code : null,
            exception: exception ? exceptionName(exception) : null };
        },
        trace() { return { held: Boolean(preceding), state: snapshot?.state ?? null,
          inputState: input?.state ?? null, inputAction: input?.action ?? null }; },
        failure(reason, startupAttempts) {
          let buttonState = null, buttonCount = null, disabledBy = null;
          try {
            const match = findButton(selector);
            buttonState = match.status;
            buttonCount = match.count;
            disabledBy = match.disabledBy;
          } catch { /* A site exception must not prevent reporting the original fault. */ }
          return { ok: false, reason, diagnostic: {
            phase: info.phase, source: fault?.source || 'observation', errorPhase: fault?.phase || info.phase,
            code: fault?.code ?? null, exception: fault?.exception ?? null,
            state: [-1, 0, 1, 2, 3, 5].includes(snapshot?.state) ? snapshot.state : null,
            apiReady: snapshot?.apiReady === true,
            mediaReady: [0, 1, 2, 3, 4].includes(snapshot?.media?.readyState) ? snapshot.media.readyState : null,
            mediaPaused: snapshot?.media?.paused ?? null,
            hasTrack: Boolean(snapshot?.key), playable: snapshot?.playable !== false,
            inputState: [-1, 0, 1, 2, 3, 5].includes(input?.state) ? input.state : null,
            inputApiReady: input?.apiReady ?? null,
            inputMediaReady: [0, 1, 2, 3, 4].includes(input?.mediaReady) ? input.mediaReady : null,
            inputMediaPaused: input?.mediaPaused ?? null,
            inputHasTrack: input?.hasTrack ?? null,
            inputAction: input?.action ?? null, inputApi: input?.api ?? null,
            inputUserActive: input?.userActive ?? null, inputUserEverActive: input?.userEverActive ?? null,
            startupAttempts, readinessRetries,
            button: buttonState, buttonCount, disabledBy, queue: snapshot?.queue ?? null,
            queueReady: snapshot?.queueReady ?? null,
          } };
        },
      };
      return info;
    }

    function playbackTime({ ready, playable, api, media, position }) {
      if (!ready || !playable || !Number.isFinite(position) || position < 0) return null;
      let duration;
      try { duration = api?.getDuration?.(); } catch { /* Use the media element instead. */ }
      if (!Number.isFinite(duration) || duration <= 0) duration = media?.duration;
      return Number.isFinite(duration) && duration > 0 ? { positionSeconds: position, durationSeconds: duration } : null;
    }

    function readQueue(bar) {
      try {
        if (typeof bar?.queue?.getItems !== 'function') return { status: 'unknown' };
        const items = bar.queue.getItems();
        return { status: items?.length ? 'ready' : 'empty', items };
      } catch { return { status: 'error' }; }
    }

    // The queue index can lag, and even the selected ID may occur twice.
    // Missing evidence ('') allows a cached title. Conflicts (null) revoke it.
    function currentTitle(video, response, items, id) {
      if (!id) return '';
      let match = '';
      function agrees(value) {
        if (typeof value !== 'string') return true;
        const title = value.replace(/\s+/g, ' ').trim();
        if (!title) return true;
        if (!match) match = title;
        return match === title;
      }
      const details = response?.videoDetails;
      if (!agrees(video?.title) || (details?.videoId === id && !agrees(details.title))) return null;
      const rows = Array.isArray(items) ? items : Object.values(items ?? {});
      for (const item of rows) {
        const row = item?.playlistPanelVideoRenderer ??
          item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer ?? item;
        if (row?.videoId !== id) continue;
        const title = row.title;
        const value = Array.isArray(title?.runs) ? title.runs.map(run => run?.text).join('') : title?.simpleText ?? title;
        if (!agrees(value)) return null;
      }
      return match.slice(0, 256);
    }

    function readPlayer({ bar } = resolveBar()) {
      const barApi = observe(() => bar?.playerApi);
      const api = [barApi, apiFor(bar)]
        .find(item => observe(() => typeof item?.getPlayerState === 'function', false));
      const apiSource = !api ? 'none' : api === barApi ? 'player-bar' : 'movie-player';
      const media = mediaFor(bar);
      // A failed readiness or playability check still blocks input.
      const state = observe(() => api?.getPlayerState());
      const video = observe(() => api?.getVideoData?.());
      const videoId = observe(() => video?.video_id) || '';
      const muted = observe(() => api?.isMuted?.());
      const time = observe(() => api?.getCurrentTime?.());
      const apiReady = Boolean(api && Number.isFinite(state) &&
        observe(() => typeof api.isReady !== 'function' || api.isReady(), false));
      const response = observe(() => api?.getPlayerResponse?.(), { playabilityStatus: { status: 'ERROR' } });
      const status = observe(() => response?.playabilityStatus?.status, 'ERROR');
      const playable = !status || status === 'OK';
      const playing = Number.isFinite(state) ? state === 1 || state === 3 :
        Boolean(media && !media.paused && !media.ended);
      const { status: queue, items } = readQueue(bar);
      const index = observe(() => bar?.queue?.getCurrentItemIndex?.());
      const videoTitle = selection?.trackId || type === 'state' || type === 'like' || type === 'dislike'
        ? observe(() => currentTitle(video, response, items, videoId), null) : '';
      const queueReady = queue === 'ready' || queue === 'unknown';
      const loaded = api ? apiReady && Boolean(videoId || media?.readyState > 0) : media?.readyState > 0;
      // The popup's state probe checks the same loaded-track toggle route.
      // Navigation and initial cueing still require a usable queue.
      const currentTrack = (type === 'toggle' || type === 'play' || type === 'state') &&
        (playing || (media?.readyState >= 2 && (!api || state === 2)));
      const ready = Boolean(playable && loaded && (queueReady || currentTrack));
      const position = Number.isFinite(time) ? time : media?.currentTime;
      const mediaSource = media?.currentSrc || media?.src || '';
      return { bar, api, apiSource, media, mediaSource, ready, apiReady, queueReady, queue, playable, playing, state, index,
        videoTitle,
        videoId: typeof videoId === 'string' && /^[\w-]{11}$/.test(videoId) ? videoId : '',
        muted: typeof muted === 'boolean' ? muted : Boolean(media?.muted), mediaPaused: media?.paused,
        key: videoId || mediaSource,
        time: position || 0, position };
    }

    // Runs in the page's MAIN world: Polymer slider properties belong to the site,
    // and are not visible through the content script's isolated DOM wrappers.
    async function controlPlayerVolume(type, amount, dispatchBy, originTime) {
      const beforeDeadline = deadlineGuard();
      const inTime = (until = Infinity) => ticks() < until && beforeDeadline(dispatchBy || Infinity) &&
        (!selection || matchesSelection(readPlayer()));
      if ((originTime && originTime !== globalThis.performance?.timeOrigin) || !inTime()) return false;
      const bar = activeBar();
      if (!bar) return false;
      const slot = Symbol.for('music-deck-bridge.volume');
      const control = volumeControl();
      const saved = bar[slot];
      const wait = (ms = 16) => new Promise(resolve => setTimeout(resolve, ms));
      if (type !== 'mute') return adjustVolume();

      const target = muteTarget();
      if (!target || !inTime()) return false;
      const { before, button } = target;
      const muting = !before.muted;
      const restore = saved && !saved.restoring && matches(saved, before) && !muting;
      if (restore) saved.restoring = true;
      else saved?.cancel();
      const canRemember = muting && before.complete && control?.displayed > 0 && control.displayed <= 100;
      const entry = canRemember ? remember(before) : restore && saved;

      // Keep the content script's volume queue ordered through a delayed
      // transition. Never repeat a click or write after a newer user input.
      const until = ticks() + (restore ? 800 : 350);
      const waitForSlider = restore && sliderConfirmation(entry.value, button, until);
      function samePlayer(state) {
        return state?.media === before.media && state.api === before.api &&
          activeBar() === bar;
      }
      let keep = false;
      try {
        if (!inTime(until)) return false;
        if (button) button.click();
        else if (muting) before.api.mute();
        else before.api.unMute();
        while ((!entry || bar[slot] === entry) && inTime(until)) {
          const after = before.media.muted === muting && observation();
          if (after) {
            if (!samePlayer(after)) return false;
            if (!entry || !matches(entry, after)) break;
            if (muting) {
              keep = true;
              break;
            }
            entry.sawUnmute = true;
            if (!waitForSlider()) break;
          }
          await wait();
        }
        const final = observation();
        if (restore && bar[slot] === entry && matches(entry, final) &&
            !confirmed(volumeControl(), entry.value)) return false;
        return samePlayer(final) && final.muted === muting;
      } finally {
        // An ignored click leaves the original mute in effect. Only an explicit
        // subsequent command may retry it, while the same mute is still intact.
        if (restore && bar[slot] === entry && !entry.sawUnmute && before.media.muted) {
          const current = observation();
          if (samePlayer(current) && matches(entry, current)) {
            entry.restoring = false;
            keep = true;
          }
        }
        if (entry && !keep) entry.cancel();
      }

      function volumeControl() {
        const { slider } = volumeControlTarget(bar);
        const current = Number(slider?.value);
        if (!slider || !Number.isFinite(current)) return null;
        const aria = slider.getAttribute('aria-valuenow');
        const displayed = aria == null || aria === '' ? null : Number(aria);
        return { slider, current, displayed };
      }
      function confirmed(active, value) {
        return active?.current === value && active.displayed === value;
      }

      function writeVolume({ slider }, next) {
        // A slider's 5-point step would round away the dial's 1–4 point steps.
        slider.step = 1;
        slider.value = next;
        // Use the same handler as a mouse/keyboard change. The site owns its volume
        // curve, saved volume, mute state and both desktop/compact slider displays.
        slider.dispatchEvent(new Event('change', { bubbles: true }));
      }

      function muteState() {
        const media = mediaFor(bar);
        const api = apiFor(bar);
        let apiMuted;
        try { apiMuted = api?.isMuted?.(); } catch { /* optional */ }
        return { media, api, muted: media?.muted, apiMuted };
      }

      async function adjustVolume() {
        if (!['volume_delta', 'volume_set'].includes(type) || !Number.isFinite(amount) || !control) return false;
        if (saved?.restoring) saved.cancel();
        // An ignored change can leave our property assignment in place. Use the
        // percentage published to the Deck as the base for the next dial step.
        const base = control.displayed;
        if (!Number.isFinite(base) || base < 0 || base > 100) return false;
        const next = Math.max(0, Math.min(100, type === 'volume_set' ? amount : base + amount));
        const initial = muteState();
        const expectUnmuted = next > 0 && !initial.muted && !initial.apiMuted;
        if (!inTime()) return false;
        // A muted zero can hide a nonzero gain. Rewriting that zero would
        // discard the remembered percentage without changing the display.
        if (next === 0 && confirmed(control, 0) && initial.muted && initial.apiMuted !== false) return true;
        let accepted = false;
        try {
          writeVolume(control, next);
          accepted = await confirmAdjustment(initial, next, expectUnmuted);
          return accepted;
        } finally {
          // Keep the original percentage only for an ignored write during
          // the same mute. Never re-arm a snapshot cancelled by user input.
          if (saved && bar[slot] === saved) {
            const current = observation();
            if (accepted || activeBar() !== bar || !current?.muted || !matches(saved, current) ||
                volumeControl()?.displayed !== base) saved.cancel();
          }
        }
      }
      async function confirmAdjustment(initial, next, expectUnmuted) {
        // Check each step before advancing a queued dial burst. Wait for
        // delayed rollback on the last step only. Never retry a write.
        const until = ticks() + 120;
        await wait(moreVolume ? 16 : 100);
        do {
          if (activeBar() !== bar) return false;
          const after = muteState();
          if (after.media !== initial.media || after.api !== initial.api) return false;
          if (confirmed(volumeControl(), next) && !(expectUnmuted && (after.muted || after.apiMuted))) return true;
          if (!inTime(until)) break;
          await wait();
        } while (inTime(until));
        return false;
      }

      function muteTarget() {
        const visible = item => !item.hidden && !item.closest?.('[hidden], [inert], [aria-hidden="true"]') &&
          item.checkVisibility?.({ visibilityProperty: true }) !== false;
        const enabled = item => !item.disabled && item.getAttribute('aria-disabled') !== 'true' &&
          !item.closest?.('[disabled], [hidden], [inert], [aria-hidden="true"]') &&
          (!item.closest?.('[aria-disabled="true"]') ||
            (item.getAttribute('aria-disabled') === 'false' && item.closest('[aria-disabled="true"]') === bar &&
             !bar.parentElement?.closest('[aria-disabled="true"]')));
        const buttons = [...bar.querySelectorAll('.volume, #expand-volume')];
        const button = buttons.find(item => visible(item) && enabled(item));

        const before = observation();
        if (!before) return null;
        if (!button) {
          // Never click a hidden control or bypass a disabled one. Only a live
          // compact player with its menu closed can use this fallback.
          const opener = bar.querySelector('.expand-button');
          if (!opener || !visible(opener) || !enabled(opener) || buttons.some(visible) ||
              !buttons.some(enabled) || !before.complete || !before.media.readyState ||
              !supportsMute(before.api)) return null;
        }
        return { before, button };
      }

      // The slider and player use different scales. Capture the exact UI value,
      // never infer a percentage from the media gain or the player's integer.
      function observation() {
        const state = muteState();
        if (typeof state.muted !== 'boolean') return null;
        const { media, api } = state;
        state.source = media.currentSrc;
        state.volume = media.volume;
        // A visible button can still be verified from the media element alone.
        // Only a complete player observation permits writing a saved percentage.
        if (typeof state.apiMuted === 'boolean' && state.apiMuted !== state.muted) return null;
        try {
          state.track = api?.getVideoData?.()?.video_id;
          state.gain = api?.getVolume?.();
        } catch { /* optional */ }
        state.complete = state.apiMuted === state.muted && Boolean(state.track) &&
          Number.isFinite(state.gain) && Number.isFinite(state.volume);
        return state;
      }
      function matches(a, b) {
        return b?.complete && a.media === b.media && a.api === b.api && a.track === b.track &&
          a.source === b.source && a.gain === b.gain && a.volume === b.volume;
      }

      function remember(before) {
        const controller = new AbortController();
        const entry = bar[slot] = { ...before, value: control.displayed, cancel() {
          controller.abort();
          if (bar[slot] === entry) delete bar[slot];
        } };
        const options = { signal: controller.signal };
        // The compact menu can replace the slider while muted.
        const cancelOnInput = event => {
          if (event.composedPath().some(item => item.id === 'volume-slider' || item.id === 'expand-volume-slider')) {
            entry.cancel();
          }
        };
        for (const name of ['input', 'pointerdown', 'keydown']) {
          bar.addEventListener(name, cancelOnInput, { ...options, capture: true });
        }
        before.media.addEventListener('emptied', entry.cancel, options);
        before.media.addEventListener('volumechange', () => {
          if (before.media.volume !== before.volume || (!before.media.muted && !entry.restoring)) entry.cancel();
          else if (!before.media.muted) entry.sawUnmute = true;
          else if (entry.sawUnmute) entry.cancel();
        }, options);
        return entry;
      }

      function sliderConfirmation(value, button, until) {
        let stableSince = null;
        let rounded;
        let writes = 0;
        return function waitForSlider() {
          const active = volumeControl();
          if (active?.current === value) {
            if (!confirmed(active, value)) {
              stableSince = null;
              return true;
            }
            stableSince ??= ticks();
            // A second render can follow several hundred ms after the first
            // apparent success. Hold the volume queue while another correction
            // is possible. Never schedule a write after returning to the caller.
            const settleMs = writes < 2 ? 500 : 140;
            return ticks() - stableSince < settleMs;
          }
          stableSince = null;
          // A visible button normally renders a positive value after unmute.
          // The closed compact menu's API can leave the desktop mute's zero
          // indefinitely, even after the original gain is confirmed above.
          if (!active || active.current < 0 || (button && active.current === 0)) return true;
          // Music can render the rounded value again after handling change.
          // Allow one repeat of that value, never chase unrelated changes.
          rounded ??= active.current;
          if (active.current !== rounded || writes >= 2 || !inTime(until)) return false;
          writeVolume(active, value);
          writes++;
          return true;
        };
      }
    }
  }

  root.MusicDeckPageControls = Object.freeze({ playerPlayback });
})(globalThis);
