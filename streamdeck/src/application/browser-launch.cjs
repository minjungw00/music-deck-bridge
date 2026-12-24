'use strict';
const { isQueueControl } = require('../../../chrome-extension/command-policy.js');

// One native launch per batch. Only the first delivery tells the extension
// to treat Toggle as Play, even when the batch contains several inputs.
function createBrowserLaunch({ getSession, launch, log, setTimeout, clearTimeout, requests }) {
  let started = false;
  let tabPending = false;
  let interrupted = false;
  let timer = null;

  function canLaunch(session) {
    if (session.blocked || session.pairingRequired) return false;
    let needed = false;
    for (const request of requests.values()) {
      if (request.state === 'delivered') {
        if (!interrupted) return false;
        continue;
      }
      if (!request.popup && (request.queueStartup || !isQueueControl(request.type))) needed = true;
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
    interrupted = false;
  }
  function disconnected() {
    // Closing the browser can lose an ACK while its next poll is open.
    // Only a new input after that break may start a new launch batch.
    if ([...requests.values()].some(request => request.state === 'queued')) return;
    reset();
    interrupted = true;
  }
  function schedule() {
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
    }, initial.paired ? 2000 : 0);
  }

  function consumeLaunch() {
    stopTimer();
    const launched = tabPending;
    tabPending = false;
    return launched;
  }
  return { schedule, reset, consumeLaunch, disconnected, connected() { interrupted = false; },
    get tabPending() { return tabPending; } };
}
module.exports = { createBrowserLaunch };
