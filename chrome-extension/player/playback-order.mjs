import { samePlayer } from './state.mjs';

export async function readCompletion(control, receipt) {
  const result = control.results.get(receipt);
  if (!result) return { ok: false, reason: 'playback-unconfirmed', diagnostic: { phase: 'result', source: 'missing-result' } };
  try { return await result; }
  finally { control.results.delete(receipt); }
}

// Assign a receipt immediately. A held toggle joins dispatch order only
// after its predecessor finishes. Retrying readiness keeps the same turn.
export function registerPlayback(control, type) {
  const navigation = type === 'next' || type === 'prev';
  const receipt = control.receipt = (control.receipt ?? control.sequence) + 1;
  const preceding = type === 'toggle' ? control.playback : null;
  if (type !== 'toggle') control.playbackEpoch = (control.playbackEpoch ?? 0) + 1;
  const request = { receipt, preceding, epoch: control.playbackEpoch, result: null, target: null, done: false };
  control.playback = navigation ? null : request;
  let sequence;

  function publish(result, split) {
    request.result = result;
    if (!split) return result;
    control.results.set(receipt, result);
    while (control.results.size > 100) control.results.delete(control.results.keys().next().value);
    return { ok: true, pending: receipt };
  }

  function release() {
    request.done = true;
    if (control.playback !== request) return;
    let active = preceding;
    while (active?.done) active = active.preceding;
    control.playback = active;
  }

  async function waitForTurn(deadline, now) {
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, deadline - now())); });
    try {
      const previous = await Promise.race([preceding.result, timeout]);
      if (!previous || now() >= deadline) return 'command-timeout';
      if (request.epoch !== control.playbackEpoch) return 'command-superseded';
      if (!previous.ok) return previous.reason === 'player-changed' ? 'player-changed' : 'command-superseded';
    } finally { clearTimeout(timer); }
  }

  function enqueue(prepareAndDispatch) {
    if (sequence === undefined) {
      sequence = ++control.sequence;
      if (!navigation) control.interrupt = sequence;
    }
    const dispatch = control.dispatch.then(prepareAndDispatch);
    control.dispatch = dispatch.then(() => {}, () => {});
    return dispatch;
  }

  function scopeError(state) {
    const target = request.target ?? preceding?.target;
    if (!target) return null;
    if (request.epoch !== control.playbackEpoch) return 'command-superseded';
    return samePlayer(target, state) ? null : 'player-changed';
  }

  return {
    navigation, held: Boolean(preceding), publish, release, waitForTurn, enqueue, scopeError,
    bind(target) { if (!navigation) request.target = target; },
    dispatched() { control.latest = sequence; },
    superseded: () => control.latest > sequence || (navigation && control.interrupt > sequence),
    isLatest: () => control.sequence === sequence,
    canRecover: () => control.interrupt <= sequence && (navigation || control.sequence === sequence),
  };
}
