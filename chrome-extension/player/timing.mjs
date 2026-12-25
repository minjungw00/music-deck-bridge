// Render waits use elapsed time. Keep the sender's absolute cutoff too:
// a suspended page or a backward clock adjustment cannot extend a command.
export function ticks() { return globalThis.performance?.now?.() ?? Date.now(); }
export function deadlineGuard() {
  const start = ticks(), wall = Date.now();
  return limit => Date.now() < limit && ticks() - start < limit - wall;
}

export function wait() { return new Promise(resolve => setTimeout(resolve, 80)); }
