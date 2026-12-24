'use strict';
const { isQueueControl } = require('../../../chrome-extension/command-policy.js');

// One native launch per batch. Only the first delivery tells the extension
// to treat Toggle as Play, even when the batch contains several inputs.
function createBrowserLaunch({ getSession, launch, log, setTimeout, clearTimeout, expired, requests }) {
  let started = false;
  let tabPending = false;
  let timer = null;

  function canLaunch(session) {
    if (session.blocked || session.pairingRequired) return false;
    let needed = false;
    for (const request of requests.values()) {
      // A final ACK may have removed the delivery while the next poll is
      // still outstanding. The grace timer owns launch until that gap ends.
      if (request.state === 'delivered' || request.gapUntil) return false;
      if (expired(request)) continue;
      if (!request.target.popup && (request.target.queueStartup || !isQueueControl(request.type))) needed = true;
    }
    return needed;
  }
  function stopTimer() {
    clearTimeout(timer);
    timer = null;
  }
  function reset() {
    stopTimer();
    started = false;
    tabPending = false;
  }
  function schedule(waited = 0) {
    const initial = getSession();
    if (started || timer || !canLaunch(initial)) return;
    timer = setTimeout(async () => {
      timer = null;
      // A poll or a pairing change may have arrived during the launch delay.
      const session = getSession();
      if (!canLaunch(session)) return;
      started = true;
      tabPending = true;
      const batch = [...requests.values()].filter(request => request.state === 'queued');
      try {
        await launch({ openMusic: !session.paired, ...(session.browser && { browser: session.browser }) });
        // Without credentials only opening is possible; never bypass PIN pairing.
        if (!session.paired && getSession().generation === session.generation) {
          for (const request of batch) request.finish(request.type === 'open');
        }
      } catch (error) {
        log(`Browser launch failed: ${error.message}`);
        for (const request of batch) request.finish(false);
      }
    }, initial.paired ? Math.max(0, 2000 - waited) : 0);
  }

  function consumeLaunch() {
    stopTimer();
    const launched = tabPending;
    tabPending = false;
    return launched;
  }
  return { schedule, reset, consumeLaunch, get tabPending() { return tabPending; } };
}
module.exports = { createBrowserLaunch };
