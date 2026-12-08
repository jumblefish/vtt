/* Pure timer state transitions, kept apart from TimersUI so they can be tested.

   Every function mutates the timer objects it is given, exactly as TimersUI
   always has, and reports what happened so the UI layer can decide whether to
   re-render, chime, commit, or schedule a save. No clocks, DOM, audio, or
   storage are touched here. */

/** Counters used by the panel header and the global pause button. */
export function summarizeTimers(items) {
  const list = Array.isArray(items) ? items : [];
  let activeCount = 0;
  let expiredCount = 0;
  for (const timer of list) {
    if (timer.expired) expiredCount += 1;
    if (timer.running && !timer.expired) activeCount += 1;
  }
  return {
    total: list.length,
    activeCount,
    expiredCount,
    anyRunning: activeCount > 0,
  };
}

/**
 * Advance every running, unexpired timer by whole seconds.
 * Returns { changed, expired }: changed is false when no timer was counting,
 * and expired holds the timers that crossed zero during this tick.
 */
export function applyTick(items, deltaSeconds) {
  const seconds = Math.floor(Number(deltaSeconds) || 0);
  const expired = [];
  if (!Array.isArray(items) || seconds <= 0) return { changed: false, expired };

  let changed = false;
  for (const timer of items) {
    if (!timer.running || timer.expired) continue;
    timer.remainingSec = Math.max(0, timer.remainingSec - seconds);
    changed = true;
    if (timer.remainingSec <= 0) {
      timer.remainingSec = 0;
      timer.expired = true;
      timer.running = false;
      timer.notified = false;
      expired.push(timer);
    }
  }
  return { changed, expired };
}

/**
 * Shift every timer by +/- seconds (the bulk "Shift all timers" controls).
 * Rewinding past zero expires a timer once; advancing a negative remainder
 * resurrects an expired timer but leaves it paused, matching existing behaviour.
 */
export function applyShift(items, deltaSeconds) {
  const seconds = Math.round(Number(deltaSeconds) || 0);
  const expired = [];
  if (!Array.isArray(items) || seconds === 0) return { changed: false, expired };

  for (const timer of items) {
    const next = timer.remainingSec + seconds;
    if (next <= 0) {
      timer.remainingSec = 0;
      if (!timer.expired) expired.push(timer);
      timer.expired = true;
      timer.running = false;
      timer.notified = false;
    } else {
      timer.remainingSec = next;
      if (timer.expired) {
        timer.expired = false;
        timer.notified = false;
      }
    }
  }
  return { changed: true, expired };
}

/** Reset a timer to its full duration and start it counting again. */
export function restartTimerState(timer) {
  if (!timer) return null;
  timer.remainingSec = timer.durationSec;
  timer.expired = false;
  timer.running = true;
  timer.notified = false;
  return timer;
}
