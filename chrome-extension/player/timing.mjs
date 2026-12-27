export function ticks() { return globalThis.performance?.now?.() ?? Date.now(); }

// The isolated reader and MAIN share a document time origin. Never use
// another document's ticks or restart the budget when a message arrives.
export function pageNow(clock) {
  if (!clock) return Date.now();
  const elapsed = ticks() - clock.ticks;
  if (!(elapsed >= 0) || Date.now() - clock.wall >= 30000) return Infinity;
  return clock.wall + elapsed;
}

export function deadlineGuard(clock) {
  if (clock) return limit => pageNow(clock) < limit;
  // Legacy messages have only the original wall deadline.
  const start = ticks(), wall = Date.now();
  return limit => Date.now() < limit && ticks() - start < limit - wall;
}

export function wait() { return new Promise(resolve => setTimeout(resolve, 80)); }
