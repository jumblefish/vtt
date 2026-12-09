/* TimersUI wiring tests: the panel drives the pure transitions through Store.

   No browser is involved. A minimal fake document supplies the timer panel so
   the real TimersUI, Store, and timers-logic modules can run under Node. */

import test from "node:test";
import assert from "node:assert/strict";

import { Store, createDefaultState } from "../src/core.js";
import { TimersUI } from "../src/timers.js";
import { createMemoryBackend } from "./helpers/memory-backend.js";

function fakePanel() {
  return {
    innerHTML: "",
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    contains() { return false; },
  };
}

function installFakeDocument(t) {
  const panel = fakePanel();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  const shim = {
    getElementById: (id) => (id === "timer-panel" ? panel : null),
    querySelector: () => null,
    createElement: () => ({ addEventListener() {}, append() {}, setAttribute() {} }),
    addEventListener() {},
    removeEventListener() {},
    hidden: false,
  };
  Object.defineProperty(globalThis, "document", { value: shim, configurable: true, writable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  });
  return panel;
}

function timerState(overrides = {}) {
  const state = createDefaultState();
  state.timers.items = [{
    id: "timer_torch",
    label: "Torch",
    category: "light",
    durationSec: 600,
    remainingSec: 300,
    running: true,
    expired: false,
    notified: false,
    createdAt: "2026-11-30T20:00:00.000Z",
    ...overrides,
  }];
  return state;
}

function setup(t, state) {
  installFakeDocument(t);
  const audio = { calls: 0, playExpiry() { this.calls += 1; return "played"; } };
  const backend = createMemoryBackend();
  const store = new Store(state, { backend });
  const ui = new TimersUI(store, audio);
  t.after(() => {
    clearInterval(ui.timer);
    store.clearAutosave();
  });
  return { store, ui, audio, backend };
}

test("construction renders the panel and starts its own ticker", (t) => {
  const { ui, store } = setup(t, timerState());
  assert.equal(store.state.timers.items.length, 1);
  assert.ok(ui.timer, "a tick interval should be scheduled");
  assert.match(String(ui.root.innerHTML), /Time &amp; Light/);
});

test("tick counts a running timer down through the pure transition", (t) => {
  const { ui, store } = setup(t, timerState({ remainingSec: 300 }));
  const item = store.state.timers.items[0];

  ui.accumulator = 0;
  ui.lastTick = performance.now() - 3000;
  ui.tick();

  const elapsed = 300 - item.remainingSec;
  assert.ok(elapsed >= 2 && elapsed <= 4, `expected 2-4 seconds elapsed, got ${elapsed}`);
  assert.equal(item.expired, false);
  assert.equal(item.running, true);
});

test("tick expiry chimes, commits, and marks the timer notified", (t) => {
  const { ui, store, audio } = setup(t, timerState({ remainingSec: 1 }));

  ui.accumulator = 0;
  ui.lastTick = performance.now() - 3000;
  ui.tick();

  const item = store.state.timers.items[0];
  assert.equal(item.expired, true);
  assert.equal(item.running, false);
  assert.equal(item.remainingSec, 0);
  assert.equal(item.notified, true, "the UI marks the expired timer after the transition");
  assert.equal(audio.calls, 1, "the expiry chime should fire once");
});

test("adjustAll bulk-shifts every timer and expires on a big rewind", (t) => {
  const { ui, store, audio } = setup(t, timerState({ remainingSec: 600 }));
  const item = store.state.timers.items[0];

  ui.adjustAll(10);
  assert.equal(item.remainingSec, 1200, "+10 minutes advances the timer");

  ui.adjustAll(-60);
  assert.equal(item.remainingSec, 0, "a rewind past zero clamps to zero");
  assert.equal(item.expired, true);
  assert.equal(audio.calls, 1, "a bulk rewind that expires a timer chimes");
});

test("restartTimer refills the timer from the panel", (t) => {
  const { ui, store } = setup(t, timerState({ remainingSec: 0, expired: true, running: false, notified: true }));

  ui.restartTimer("timer_torch");

  const item = store.state.timers.items[0];
  assert.equal(item.remainingSec, 600);
  assert.equal(item.expired, false);
  assert.equal(item.running, true);
  assert.equal(item.notified, false);
});

test("pausing globally freezes the countdown", (t) => {
  const { ui, store } = setup(t, timerState({ remainingSec: 300 }));
  const item = store.state.timers.items[0];

  ui.toggleGlobal();
  assert.equal(store.state.timers.paused, true);

  ui.accumulator = 0;
  ui.lastTick = performance.now() - 5000;
  ui.tick();
  assert.equal(item.remainingSec, 300, "a paused clock must not advance timers");

  ui.toggleGlobal();
  assert.equal(store.state.timers.paused, false);
});

test("timers added through the store are picked up by the summary", (t) => {
  const { ui, store } = setup(t, timerState());
  store.state.timers.items.push({
    id: "timer_added",
    label: "Lantern",
    category: "light",
    durationSec: 14400,
    remainingSec: 14400,
    running: true,
    expired: false,
    notified: false,
    createdAt: "2026-11-30T20:00:00.000Z",
  });
  store.commit("timers");
  assert.match(String(ui.root.innerHTML), /2<\/strong>/);
});

/* --------------------------------------------------------------------------
   Dungeon turn tracker
   -------------------------------------------------------------------------- */

test("the panel renders the dungeon turn counter", (t) => {
  const { ui } = setup(t, timerState());
  assert.match(String(ui.root.innerHTML), /data-turn-count[^>]*>0</);
  assert.match(String(ui.root.innerHTML), /Advance 1 turn/);
});

test("advanceTurn adds a turn and deducts ten minutes", (t) => {
  const { ui, store } = setup(t, timerState({ remainingSec: 3600 }));
  const result = ui.advanceTurn();

  assert.equal(store.state.dungeonTurn.count, 1);
  assert.equal(store.state.timers.items[0].remainingSec, 3000);
  assert.equal(result.reminder, "");
});

test("advanceTurn expires a short timer and chimes", (t) => {
  const { ui, store, audio } = setup(t, timerState({ remainingSec: 300 }));
  const result = ui.advanceTurn();

  const item = store.state.timers.items[0];
  assert.equal(result.expired.length, 1);
  assert.equal(item.expired, true);
  assert.equal(item.notified, true);
  assert.equal(audio.calls, 1);
});

test("the second turn reports a wandering monster check", (t) => {
  const { ui, store } = setup(t, timerState());
  ui.advanceTurn();
  const second = ui.advanceTurn();

  assert.equal(store.state.dungeonTurn.count, 2);
  assert.equal(second.reminders.wander, true);
  assert.match(second.reminder, /Turn 2: wandering monster check due/);
});

test("exhaustion steps and clamps", (t) => {
  const { ui, store } = setup(t, timerState());

  assert.equal(ui.adjustExhaustion(1), 1);
  assert.equal(ui.adjustExhaustion(1), 2);
  assert.equal(ui.adjustExhaustion(100), 9);
  assert.equal(ui.adjustExhaustion(-100), 0);
  assert.equal(store.state.dungeonTurn.exhaustion, 0);
});

test("turn count and exhaustion are persisted", async (t) => {
  const { ui, store, backend } = setup(t, timerState());

  ui.advanceTurn();
  ui.adjustExhaustion(2);
  await store.saveNow();

  const record = backend.lastRecord();
  assert.equal(record.state.dungeonTurn.count, 1);
  assert.equal(record.state.dungeonTurn.exhaustion, 2);
});

/* --------------------------------------------------------------------------
   World clock synchronisation
   -------------------------------------------------------------------------- */

test("advanceTurn moves the world clock ten minutes when sync is on", (t) => {
  const { ui, store } = setup(t, timerState());
  assert.deepEqual(store.state.world.clock, { year: 1, month: 1, day: 1, hour: 8, minute: 0 });
  ui.advanceTurn();
  assert.deepEqual(store.state.world.clock, { year: 1, month: 1, day: 1, hour: 8, minute: 10 });
});

test("advanceTurn leaves the clock alone when sync is off", (t) => {
  const state = timerState();
  state.world.syncWithTimers = false;
  const { ui, store } = setup(t, state);
  ui.advanceTurn();
  assert.equal(store.state.world.clock.minute, 0);
});

test("bulk shifts move the world clock by the same minutes", (t) => {
  const { ui, store } = setup(t, timerState());
  ui.adjustAll(240);
  assert.deepEqual(store.state.world.clock, { year: 1, month: 1, day: 1, hour: 12, minute: 0 });
  ui.adjustAll(-10);
  assert.deepEqual(store.state.world.clock, { year: 1, month: 1, day: 1, hour: 11, minute: 50 });
});

test("a running timer tick advances the clock once a minute passes", (t) => {
  const { ui, store } = setup(t, timerState());
  ui.accumulator = 0;
  ui.clockAccumulator = 0;
  ui.lastTick = performance.now() - 61_000;
  ui.tick();
  assert.equal(store.state.world.clock.minute, 1);
});

test("a paused clock never advances the world clock", (t) => {
  const { ui, store } = setup(t, timerState());
  ui.toggleGlobal();
  ui.accumulator = 0;
  ui.clockAccumulator = 0;
  ui.lastTick = performance.now() - 61_000;
  ui.tick();
  assert.equal(store.state.world.clock.minute, 0);
  assert.equal(store.state.timers.paused, true);
});

test("the world clock persists with the session", async (t) => {
  const { ui, store, backend } = setup(t, timerState());
  ui.advanceTurn();
  await store.saveNow();
  const record = backend.lastRecord();
  assert.equal(record.state.world.clock.minute, 10);
});
