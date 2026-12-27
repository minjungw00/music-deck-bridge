'use strict';
const { monotonicNow } = require('../domain/clock.cjs');

function createPaintScheduler(paint, now = monotonicNow) {
  let timer, due, stopped = false;
  function schedule(delay) {
    if (stopped) return;
    const deadline = now() + delay;
    if (timer && due <= deadline) return;
    clearTimeout(timer);
    due = deadline;
    timer = setTimeout(() => {
      timer = null;
      paint();
    }, delay);
  }
  return {
    request: () => schedule(120), controls: () => schedule(30),
    stop() { stopped = true; clearTimeout(timer); },
  };
}

module.exports = { createPaintScheduler };
