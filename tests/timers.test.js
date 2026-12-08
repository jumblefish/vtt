/* Timer transition tests: tick, bulk shift, restart, and panel summary. */

import test from "node:test";
import assert from "node:assert/strict";

import {
  summarizeTimers,
  applyTick,
  applyShift,
  restartTimerState,
} from "../src/timers-logic.js";

function timer(overrides = {}) {
  return {
    id: "timer_test",
    label: "Torch",
    category: "light",
    durationSec: 3600,
    remainingSec: 3000,
    running: true,
    expired: false,
    notified: false,
    createdAt: "2026-11-30T20:00:00.000Z",
    ...overrides,
  };
}

/* --------------------------------------------------------------------------
   summarizeTimers
   -------------------------------------------------------------------------- */

test("summarizeTimers counts active, expired, and running timers", () => {
  const items = [
    timer({ id: "a", running: true, expired: false }),
    timer({ id: "b", running: false, expired: false }),
    timer({ id: "c", running: false, expired: true }),
  ];
  assert.deepEqual(summarizeTimers(items), {
    total: 3,
    activeCount: 1,
    expiredCount: 1,
    anyRunning: true,
  });
});

test("summarizeTimers treats empty and invalid input as an empty table", () => {
  const empty = { total: 0, activeCount: 0, expiredCount: 0, anyRunning: false };
  assert.deepEqual(summarizeTimers([]), empty);
  assert.deepEqual(summarizeTimers(undefined), empty);
  assert.deepEqual(summarizeTimers(null), empty);
});

test("summarizeTimers never counts an expired timer as active", () => {
  // normalizeTimer forces running=false on expiry, but the summary must not
  // depend on that invariant.
  const summary = summarizeTimers([timer({ running: true, expired: true })]);
  assert.equal(summary.activeCount, 0);
  assert.equal(summary.expiredCount, 1);
  assert.equal(summary.anyRunning, false);
});

/* --------------------------------------------------------------------------
   applyTick
   -------------------------------------------------------------------------- */

test("applyTick decrements only running, unexpired timers", () => {
  const running = timer({ id: "run", remainingSec: 100 });
  const paused = timer({ id: "pause", remainingSec: 100, running: false });
  const expired = timer({ id: "done", remainingSec: 0, expired: true, running: false });

  const result = applyTick([running, paused, expired], 10);

  assert.equal(running.remainingSec, 90);
  assert.equal(paused.remainingSec, 100);
  assert.equal(expired.remainingSec, 0);
  assert.equal(result.changed, true);
  assert.deepEqual(result.expired, []);
});

test("applyTick reports changed=false when nothing is counting", () => {
  const paused = timer({ remainingSec: 100, running: false });
  const result = applyTick([paused], 10);
  assert.equal(result.changed, false);
  assert.equal(paused.remainingSec, 100);
});

test("applyTick ignores zero, negative, and fractional deltas", () => {
  const item = timer({ remainingSec: 100 });
  assert.deepEqual(applyTick([item], 0), { changed: false, expired: [] });
  assert.deepEqual(applyTick([item], -5), { changed: false, expired: [] });
  assert.equal(item.remainingSec, 100);

  applyTick([item], 1.9);
  assert.equal(item.remainingSec, 99, "fractional seconds floor to whole seconds");
});

test("applyTick expires a timer that crosses zero and reports it once", () => {
  const item = timer({ remainingSec: 5, notified: true });
  const { changed, expired } = applyTick([item], 10);

  assert.equal(changed, true);
  assert.deepEqual(expired, [item]);
  assert.equal(expired[0], item, "the same object instance is reported");
  assert.equal(item.remainingSec, 0);
  assert.equal(item.expired, true);
  assert.equal(item.running, false);
  assert.equal(item.notified, false, "notified resets so the UI can mark it");
});

test("applyTick expires several timers in one tick", () => {
  const first = timer({ id: "a", remainingSec: 1 });
  const second = timer({ id: "b", remainingSec: 30 });
  const third = timer({ id: "c", remainingSec: 300 });

  const { expired } = applyTick([first, second, third], 60);

  assert.deepEqual(expired.map((item) => item.id), ["a", "b"]);
  assert.equal(third.remainingSec, 240);
  assert.equal(third.expired, false);
});

test("applyTick keeps the remaining time at exactly zero, never negative", () => {
  const item = timer({ remainingSec: 10 });
  applyTick([item], 9999);
  assert.equal(item.remainingSec, 0);
});

test("applyTick on an empty list is a no-op", () => {
  assert.deepEqual(applyTick([], 30), { changed: false, expired: [] });
  assert.deepEqual(applyTick(undefined, 30), { changed: false, expired: [] });
});

test("a tick that expires everything drops the active count to zero", () => {
  const items = [timer({ id: "a", remainingSec: 5 }), timer({ id: "b", remainingSec: 9 })];
  applyTick(items, 10);
  assert.deepEqual(summarizeTimers(items), {
    total: 2,
    activeCount: 0,
    expiredCount: 2,
    anyRunning: false,
  });
});

/* --------------------------------------------------------------------------
   applyShift (bulk "Shift all timers")
   -------------------------------------------------------------------------- */

test("applyShift advances and rewinds remaining time", () => {
  const item = timer({ remainingSec: 600 });

  applyShift([item], 600);
  assert.equal(item.remainingSec, 1200);

  applyShift([item], -300);
  assert.equal(item.remainingSec, 900);
});

test("a rewind past zero clamps to zero and expires the timer once", () => {
  const item = timer({ remainingSec: 300 });
  const { changed, expired } = applyShift([item], -600);

  assert.equal(changed, true);
  assert.deepEqual(expired, [item]);
  assert.equal(item.remainingSec, 0);
  assert.equal(item.expired, true);
  assert.equal(item.running, false);
  assert.equal(item.notified, false);

  const again = applyShift([item], -600);
  assert.deepEqual(again.expired, [], "an already-expired timer is not reported twice");
  assert.equal(item.remainingSec, 0);
});

test("a forward shift resurrects an expired timer but leaves it paused", () => {
  const item = timer({ remainingSec: 0, expired: true, running: false, notified: true });

  applyShift([item], 600);

  assert.equal(item.remainingSec, 600);
  assert.equal(item.expired, false);
  assert.equal(item.notified, false);
  assert.equal(item.running, false, "current behaviour: resurrection does not auto-start");
  assert.deepEqual(summarizeTimers([item]).activeCount, 0);
});

test("applyShift deliberately does not cap remaining time at the duration", () => {
  // Pinned existing behaviour: a large forward shift can leave a timer with
  // more time than its nominal duration. Do not "fix" this without a
  // deliberate product decision.
  const item = timer({ durationSec: 600, remainingSec: 600 });
  applyShift([item], 3600);
  assert.equal(item.remainingSec, 4200);
  assert.equal(item.expired, false);
});

test("applyShift is a no-op for zero or invalid seconds", () => {
  const item = timer({ remainingSec: 100 });
  assert.deepEqual(applyShift([item], 0), { changed: false, expired: [] });
  assert.deepEqual(applyShift([item], Number.NaN), { changed: false, expired: [] });
  assert.equal(item.remainingSec, 100);
});

test("applyShift expires several timers and reports them in list order", () => {
  const items = [
    timer({ id: "a", remainingSec: 60 }),
    timer({ id: "b", remainingSec: 600 }),
    timer({ id: "c", remainingSec: 601 }),
  ];
  const { expired } = applyShift(items, -600);
  assert.deepEqual(expired.map((item) => item.id), ["a", "b"]);
  assert.equal(items[2].remainingSec, 1);
  assert.equal(items[2].expired, false);
});

/* --------------------------------------------------------------------------
   restartTimerState
   -------------------------------------------------------------------------- */

test("restartTimerState refills an expired timer and starts it", () => {
  const item = timer({ durationSec: 1800, remainingSec: 0, expired: true, running: false, notified: true });
  const returned = restartTimerState(item);

  assert.equal(returned, item);
  assert.equal(item.remainingSec, 1800);
  assert.equal(item.expired, false);
  assert.equal(item.running, true);
  assert.equal(item.notified, false);
});

test("restartTimerState keeps a live timer at full duration", () => {
  const item = timer({ durationSec: 600, remainingSec: 12, running: false });
  restartTimerState(item);
  assert.equal(item.remainingSec, 600);
  assert.equal(item.running, true);
});

test("restartTimerState tolerates a missing timer", () => {
  assert.equal(restartTimerState(null), null);
  assert.equal(restartTimerState(undefined), null);
});
