'use strict';
const { isQueueControl } = require('../../../chrome-extension/command-policy.js');

// One native launch per batch. Only the first delivery tells the extension
// to treat Toggle as Play, even when the batch contains several inputs.
function createBrowserLaunch({ getSession, launch, log, setTimeout, clearTimeout, expired, requests }) {
  let launchState = { phase: 'idle' };
  function canLaunch(session) {
    if (session.blocked || session.pairingRequired) return false;
    let needed = false;
    for (const request of requests.values()) {
      // A final ACK may have removed the delivery while the next poll is
      // still outstanding. The grace timer owns launch until that gap ends.
      if (request.state !== 'queued') return false;
      if (expired(request)) continue;
      if (request.type !== 'playlist' && !request.target.popup && (request.target.queueStartup || !isQueueControl(request.type))) needed = true;
    }
    return needed;
  }
  function reset() {
    clearTimeout(launchState.timer);
    launchState = { phase: 'idle' };
  }
  function schedule(waited = 0) {
    const initial = getSession();
    if (launchState.phase !== 'idle' || !canLaunch(initial)) return;
    const attempt = launchState = { phase: 'scheduled' };
    attempt.timer = setTimeout(async () => {
      if (attempt !== launchState) return;
      const session = getSession();
      if (!canLaunch(session)) return reset();
      attempt.phase = 'launched';
      function settle(opened) {
        // Once a poll has consumed this launch, only the extension can
        // settle its delivery. A native process exit can arrive much later.
        if (launchState !== attempt || attempt.phase !== 'launched') return;
        for (const request of [...requests.values()]) {
          if (request.state === 'queued') request.finish(opened && request.type === 'open');
        }
      }
      try {
        await launch({ openMusic: !session.paired, ...(session.browser && { browser: session.browser }) });
        if (!session.paired && getSession().generation === session.generation) settle(true);
      } catch (error) {
        log(`Browser launch failed: ${error.message}`);
        settle(false);
      }
    }, initial.paired ? Math.max(0, 2000 - waited) : 0);
  }
  function consumeLaunch() {
    if (launchState.phase === 'scheduled') reset();
    if (launchState.phase !== 'launched') return false;
    launchState.phase = 'consumed';
    return true;
  }
  return { schedule, reset, consumeLaunch, get tabPending() { return launchState.phase === 'launched'; } };
}
module.exports = { createBrowserLaunch };
