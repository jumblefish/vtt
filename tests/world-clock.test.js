/* World clock and calendar: arithmetic, rollover, phases, lighting. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import {
  CALENDARS,
  addMinutes,
  advanceWorldClock,
  calendarFor,
  clockToMinutes,
  formatClockPill,
  formatClockTime,
  lightingForPhase,
  minutesToClock,
  normalizeClock,
  phaseForClock,
  phaseLabel,
  setCalendarPreset,
  setWorldClock,
} from "../src/world-clock.js";

test("calendar presets define their month length", () => {
  assert.equal(CALENDARS.standard.days, 30);
  assert.equal(CALENDARS.standard.months, 12);
  assert.equal(CALENDARS.greyhawk.days, 28);
  assert.equal(CALENDARS.custom.months, 12);
  assert.equal(calendarFor("greyhawk").days, 28);
  assert.equal(calendarFor("unknown").id, "standard");
});

test("clock values clamp to the active calendar", () => {
  assert.deepEqual(normalizeClock({ year: 1, month: 1, day: 30, hour: 8, minute: 0 }, { calendarPreset: "greyhawk" }), {
    year: 1, month: 1, day: 28, hour: 8, minute: 0,
  });
  assert.deepEqual(normalizeClock({ year: 0, month: 99, day: 99, hour: 99, minute: 99 }), {
    year: 1, month: 12, day: 30, hour: 23, minute: 59,
  });
  assert.deepEqual(normalizeClock({}), { year: 1, month: 1, day: 1, hour: 8, minute: 0 });
});

test("minutes and clocks round-trip", () => {
  const clock = { year: 3, month: 4, day: 12, hour: 21, minute: 37 };
  const total = clockToMinutes(clock, "standard");
  assert.deepEqual(minutesToClock(total, "standard"), clock);
});

test("adding minutes rolls hours, days, months, and years", () => {
  const start = { year: 1, month: 1, day: 1, hour: 8, minute: 0 };
  assert.deepEqual(addMinutes(start, 30).minute, 30);
  assert.deepEqual(addMinutes(start, 60), { year: 1, month: 1, day: 1, hour: 9, minute: 0 });

  assert.deepEqual(addMinutes({ year: 1, month: 1, day: 1, hour: 8, minute: 0 }, 16 * 60), {
    year: 1, month: 1, day: 2, hour: 0, minute: 0,
  });
  assert.deepEqual(addMinutes({ year: 1, month: 1, day: 1, hour: 23, minute: 30 }, 31), {
    year: 1, month: 1, day: 2, hour: 0, minute: 1,
  });
  assert.deepEqual(addMinutes({ year: 1, month: 1, day: 30, hour: 23, minute: 59 }, 1), {
    year: 1, month: 2, day: 1, hour: 0, minute: 0,
  });
  assert.deepEqual(addMinutes({ year: 1, month: 12, day: 30, hour: 23, minute: 59 }, 1), {
    year: 2, month: 1, day: 1, hour: 0, minute: 0,
  });
});

test("the greyhawk calendar rolls over on day 28", () => {
  assert.deepEqual(addMinutes({ year: 1, month: 1, day: 28, hour: 23, minute: 59 }, 1, { calendarPreset: "greyhawk" }), {
    year: 1, month: 2, day: 1, hour: 0, minute: 0,
  });
});

test("rewinding rolls backwards and clamps at year one", () => {
  assert.deepEqual(addMinutes({ year: 2, month: 1, day: 1, hour: 0, minute: 0 }, -1), {
    year: 1, month: 12, day: 30, hour: 23, minute: 59,
  });
  assert.deepEqual(addMinutes({ year: 1, month: 1, day: 1, hour: 0, minute: 0 }, -60), {
    year: 1, month: 1, day: 1, hour: 0, minute: 0,
  });
});

test("day and night phases follow the clock", () => {
  const phases = (hour) => phaseForClock({ hour, minute: 0 });
  assert.equal(phases(0), "night");
  assert.equal(phases(4), "night");
  assert.equal(phases(5), "dawn");
  assert.equal(phases(6), "dawn");
  assert.equal(phases(7), "morning");
  assert.equal(phases(11), "morning");
  assert.equal(phases(12), "afternoon");
  assert.equal(phases(16), "afternoon");
  assert.equal(phases(17), "dusk");
  assert.equal(phases(19), "dusk");
  assert.equal(phases(20), "night");
  assert.equal(phaseLabel("dusk"), "Dusk");
});

test("clock labels are compact 12-hour readouts", () => {
  assert.equal(formatClockTime({ hour: 0, minute: 5 }), "12:05 AM");
  assert.equal(formatClockTime({ hour: 8, minute: 30 }), "8:30 AM");
  assert.equal(formatClockTime({ hour: 12, minute: 0 }), "12:00 PM");
  assert.equal(formatClockTime({ hour: 13, minute: 5 }), "1:05 PM");
  assert.equal(formatClockPill({ day: 12, hour: 8, minute: 30 }), "Day 12 · 8:30 AM (Morning)");
});

test("phase lighting is available for the map overlay", () => {
  assert.equal(lightingForPhase("night").alpha, 0.48);
  assert.ok(lightingForPhase("night").css.startsWith("rgba"));
  assert.equal(lightingForPhase("afternoon").alpha, 0);
  assert.equal(lightingForPhase("dawn").label, "Dawn");
});

test("advanceWorldClock respects the sync setting", () => {
  const state = normalizeState({});
  state.world.clock = { year: 1, month: 1, day: 1, hour: 8, minute: 0 };
  const next = advanceWorldClock(state, 10);
  assert.deepEqual(next, { year: 1, month: 1, day: 1, hour: 8, minute: 10 });
  assert.deepEqual(state.world.clock, next);

  state.world.syncWithTimers = false;
  const before = { ...state.world.clock };
  assert.equal(advanceWorldClock(state, 10), null);
  assert.deepEqual(state.world.clock, before);
  state.world.syncWithTimers = true;
  assert.equal(advanceWorldClock(state, 0), null);
});

test("the calendar preset change and manual edits clamp the clock", () => {
  const state = normalizeState({ world: { clock: { year: 2, month: 3, day: 30, hour: 10, minute: 0 } } });
  setCalendarPreset(state, "greyhawk");
  assert.equal(state.world.calendarPreset, "greyhawk");
  assert.equal(state.world.clock.day, 28);

  setWorldClock(state, { year: 0, month: 0, day: 0, hour: 99, minute: 99 });
  assert.deepEqual(state.world.clock, { year: 1, month: 1, day: 1, hour: 23, minute: 59 });
});
