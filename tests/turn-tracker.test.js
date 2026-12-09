/* Dungeon turn procedure: reminders, exhaustion, advance, persistence. */

import test from "node:test";
import assert from "node:assert/strict";

import { MAX_EXHAUSTION, TURN_SECONDS, normalizeState } from "../src/core.js";
import {
  DEFAULT_REST_EVERY,
  DEFAULT_WANDER_EVERY,
  advanceDungeonTurn,
  clampExhaustion,
  reminderText,
  turnReminders,
} from "../src/turn-tracker.js";
import { createSessionSnapshot, parseSessionJson } from "../src/session.js";

function makeState({ count = 0, exhaustion = 0, items = [] } = {}) {
  return {
    dungeonTurn: { count, wanderEvery: 2, restEvery: 6, exhaustion },
    timers: { items },
  };
}

function timer(overrides = {}) {
  return {
    id: "timer_test",
    label: "Torch",
    category: "light",
    durationSec: 3600,
    remainingSec: 3600,
    running: true,
    expired: false,
    notified: false,
    ...overrides,
  };
}

test("the documented defaults are 2 and 6 turns, 600 seconds, 9 exhaustion", () => {
  assert.equal(DEFAULT_WANDER_EVERY, 2);
  assert.equal(DEFAULT_REST_EVERY, 6);
  assert.equal(TURN_SECONDS, 600);
  assert.equal(MAX_EXHAUSTION, 9);
});

/* --------------------------------------------------------------------------
   Reminder scheduling
   -------------------------------------------------------------------------- */

test("turn 0 and the first turns do not trigger reminders", () => {
  assert.deepEqual(turnReminders(0), { wander: false, rest: false });
  assert.deepEqual(turnReminders(1), { wander: false, rest: false });
  assert.deepEqual(turnReminders(3), { wander: false, rest: false });
  assert.equal(reminderText(1), "");
});

test("every second turn is a wandering check and every sixth is a rest", () => {
  assert.deepEqual(turnReminders(2), { wander: true, rest: false });
  assert.deepEqual(turnReminders(4), { wander: true, rest: false });
  assert.deepEqual(turnReminders(6), { wander: true, rest: true });
  assert.deepEqual(turnReminders(12), { wander: true, rest: true });
  assert.deepEqual(turnReminders(13), { wander: false, rest: false });
});

test("custom procedure intervals are honoured", () => {
  const options = { wanderEvery: 3, restEvery: 5 };
  assert.deepEqual(turnReminders(3, options), { wander: true, rest: false });
  assert.deepEqual(turnReminders(5, options), { wander: false, rest: true });
  assert.deepEqual(turnReminders(15, options), { wander: true, rest: true });
});

test("disabled intervals never fire", () => {
  assert.deepEqual(turnReminders(6, { wanderEvery: 0, restEvery: -2 }), { wander: false, rest: false });
  assert.deepEqual(turnReminders(6, { wanderEvery: 1, restEvery: 0 }), { wander: true, rest: false });
});

test("reminder text names the turn and the checks", () => {
  assert.match(reminderText(2), /Turn 2: wandering monster check due/);
  assert.match(reminderText(6), /Turn 6: wandering monster check and mandatory rest are due/);
  assert.match(reminderText(5, { wanderEvery: 2, restEvery: 5 }), /Turn 5: mandatory rest turn due/);
});

/* --------------------------------------------------------------------------
   Exhaustion
   -------------------------------------------------------------------------- */

test("exhaustion clamps into range", () => {
  assert.equal(clampExhaustion(-3), 0);
  assert.equal(clampExhaustion(2), 2);
  assert.equal(clampExhaustion(99), MAX_EXHAUSTION);
  assert.equal(clampExhaustion("3"), 3);
  assert.equal(clampExhaustion(Number.NaN), 0);
  assert.equal(clampExhaustion(5, 3), 3);
});

/* --------------------------------------------------------------------------
   Advancing a turn
   -------------------------------------------------------------------------- */

test("advancing a turn adds one turn and deducts ten minutes from every timer", () => {
  const state = makeState({ items: [timer({ id: "run" }), timer({ id: "pause", remainingSec: 1200, running: false })] });

  const result = advanceDungeonTurn(state);

  assert.equal(result.count, 1);
  assert.equal(state.dungeonTurn.count, 1);
  assert.equal(state.timers.items[0].remainingSec, 3000);
  assert.equal(state.timers.items[1].remainingSec, 600, "time passes even while the clock is paused");
  assert.deepEqual(result.expired, []);
});

test("a turn can expire timers and reports them once", () => {
  const state = makeState({ items: [timer({ id: "short", remainingSec: 300 })] });

  const result = advanceDungeonTurn(state);

  assert.equal(result.expired.length, 1);
  assert.equal(result.expired[0].id, "short");
  assert.equal(state.timers.items[0].remainingSec, 0);
  assert.equal(state.timers.items[0].expired, true);
  assert.equal(state.timers.items[0].running, false);

  const again = advanceDungeonTurn(state);
  assert.deepEqual(again.expired, [], "an expired timer is not reported twice");
});

test("procedure reminders arrive on turns 2, 4, and 6", () => {
  const state = makeState();
  const reminders = [];
  for (let turn = 1; turn <= 6; turn += 1) {
    const result = advanceDungeonTurn(state);
    assert.equal(result.count, turn);
    if (result.reminder) reminders.push(result.reminder);
  }
  assert.equal(reminders.length, 3);
  assert.match(reminders[0], /Turn 2: wandering/);
  assert.match(reminders[1], /Turn 4: wandering/);
  assert.match(reminders[2], /Turn 6: wandering monster check and mandatory rest/);
});

test("a custom turn length shifts timers by that many seconds", () => {
  const state = makeState({ items: [timer({ remainingSec: 600 })] });
  advanceDungeonTurn(state, { turnSeconds: 120 });
  assert.equal(state.timers.items[0].remainingSec, 480);
});

test("a state without a dungeonTurn block gets the defaults", () => {
  const state = { timers: { items: [] } };
  const result = advanceDungeonTurn(state);
  assert.equal(result.count, 1);
  assert.deepEqual(state.dungeonTurn, { count: 1, wanderEvery: 2, restEvery: 6, exhaustion: 0 });
});

/* --------------------------------------------------------------------------
   Persistence
   -------------------------------------------------------------------------- */

test("turn count and exhaustion survive normalisation and export", () => {
  const state = normalizeState({
    dungeonTurn: { count: 7, wanderEvery: 2, restEvery: 6, exhaustion: 2 },
    timers: { items: [timer()] },
  });
  assert.equal(state.dungeonTurn.count, 7);
  assert.equal(state.dungeonTurn.exhaustion, 2);

  const snapshot = createSessionSnapshot(state);
  const reparsed = parseSessionJson(JSON.stringify(snapshot));

  assert.deepEqual(reparsed.dungeonTurn, { count: 7, wanderEvery: 2, restEvery: 6, exhaustion: 2 });
});

test("exhaustion is clamped on import", () => {
  const state = normalizeState({ dungeonTurn: { count: 3, exhaustion: 500 } });
  assert.equal(state.dungeonTurn.exhaustion, MAX_EXHAUSTION);
});
