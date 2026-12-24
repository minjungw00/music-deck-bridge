'use strict';
// Same unit as published timestamps, but independent of wall-clock adjustments.
// Never persist or transmit this value as an absolute deadline.
function monotonicNow() {
  return Math.floor(performance.timeOrigin + performance.now());
}

module.exports = { monotonicNow };
