/* Core state model tests: defaults, sanitisation, allow-lists, formatting. */

import test from "node:test";
import assert from "node:assert/strict";

import {
  APP_ID,
  SCHEMA_VERSION,
  STORAGE_KEY,
  normalizeState,
  createDefaultState,
  deepClone,
  clamp,
  uid,
  rollDie,
  formatDuration,
  formatTurnRounds,
  formatMinutesValue,
  formatClock,
  slugify,
  nowIso,
} from "../src/core.js";

/* --------------------------------------------------------------------------
   Defaults
   -------------------------------------------------------------------------- */

test("constants identify the app and the current schema", () => {
  assert.equal(APP_ID, "osr-remote-vtt");
  assert.equal(SCHEMA_VERSION, 3);
  assert.equal(STORAGE_KEY, "osr-vtt.autosave.v1");
});

test("createDefaultState returns the documented empty table", () => {
  const state = createDefaultState();
  assert.equal(state.schemaVersion, 3);
  assert.equal(state.timers.paused, false);
  assert.deepEqual(state.timers.items, []);
  assert.equal(state.map.source.kind, "builtin");
  assert.equal(state.map.source.key, "osr");
  assert.equal(state.map.grid.enabled, false);
  assert.equal(state.map.fog.enabled, true);
  assert.deepEqual(state.map.fog.ops, []);
  assert.deepEqual(state.tokens, []);
  assert.equal(state.combat.round, 1);
  assert.equal(state.combat.active, false);
  assert.equal(state.audio.volume, 0.6);
  assert.deepEqual(state.players, []);
  assert.deepEqual(state.dungeonTurn, { count: 0, wanderEvery: 2, restEvery: 6, exhaustion: 0 });
  assert.deepEqual(state.world.clock, { year: 1, month: 1, day: 1, hour: 8, minute: 0 });
  assert.equal(state.world.calendarPreset, "standard");
  assert.equal(state.world.syncWithTimers, true);
  assert.equal(state.world.weather.biome, "temperate");
  assert.equal(state.world.weather.enabled, false);
});

test("normalizeState turns non-object input into a default state", () => {
  for (const input of [null, undefined, [], "nope", 42, true]) {
    const state = normalizeState(input);
    assert.equal(state.schemaVersion, 3);
    assert.deepEqual(state.tokens, []);
    assert.deepEqual(state.timers.items, []);
    assert.equal(state.map.source.key, "osr");
  }
});

test("schemaVersion is always forced to the current version", () => {
  // normalizeState is the internal sanitiser; the load pipeline rejects future
  // versions before this point (see tests/migration.test.js).
  assert.equal(normalizeState({ schemaVersion: 9 }).schemaVersion, 3);
  assert.equal(normalizeState({ schemaVersion: 0 }).schemaVersion, 3);
});

/* --------------------------------------------------------------------------
   Player and world sections
   -------------------------------------------------------------------------- */

test("players normalise with v3 identity, AC, abilities, saves, and weights", () => {
  const state = normalizeState({
    tokens: [{ id: "token_aria", x: 1, y: 1, name: "Aria" }],
    players: [
      {
        id: "player_aria", name: "  Aria  ", playerName: "  Alex  ", class: "Fighter", race: "Human",
        level: 3, xp: 4850, tokenId: "token_aria",
        hp: { current: 99, max: 8 }, ac: " 12 ", statusEffects: ["Blessed", "Blessed", 7],
        traits: ["Infravision", "Infravision"], abilities: { dex: 16, str: 99 },
        saves: { death: { base: 8, applyWis: true }, wands: { base: 9, applyWis: true } },
        movement: { baseExploration: 90 }, languages: ["Common", "Common", "Dwarvish"],
        inventory: [
          "Torch",
          { id: "item_rope", name: "Rope", slots: 1, qty: 2, description: "Hemp." },
          { id: "item_coin", name: "Coin", weight: 0.5, qty: 10 },
        ],
        spellSlots: { 1: 2, 2: 0, 10: 9 },
        notes: "Secret.",
      },
      { id: "player_bram", name: "Bram", tokenId: "token_gone", hp: { max: 0 }, ac: "" },
      "not a player",
    ],
  });

  assert.equal(state.players.length, 2);
  const [aria, bram] = state.players;
  assert.equal(aria.playerName, "Alex");
  assert.equal(aria.name, "Aria");
  assert.equal(aria.class, "Fighter");
  assert.equal(aria.race, "Human");
  assert.equal(aria.level, 3);
  assert.equal(aria.xp, 4850);
  assert.equal(aria.tokenId, "token_aria");
  assert.deepEqual(aria.hp, { current: 8, max: 8 });
  assert.equal(aria.ac, 12, "string AAC becomes a number");
  assert.deepEqual(aria.statusEffects, ["Blessed"]);
  assert.deepEqual(aria.traits, ["Infravision"]);
  assert.equal(aria.abilities.dex, 16);
  assert.equal(aria.abilities.str, 18, "ability scores clamp to 18");
  assert.equal(aria.saves.death.applyWis, false, "death never applies WIS");
  assert.equal(aria.saves.wands.applyWis, true);
  assert.equal(aria.saves.wands.base, 9);
  assert.equal(aria.movement.baseExploration, 90);
  assert.deepEqual(aria.languages, ["Common", "Dwarvish"]);
  assert.equal(aria.inventory.length, 3);
  assert.equal(aria.inventory[0].name, "Torch");
  assert.equal(aria.inventory[0].weight, 100, "legacy slot becomes 100 cn");
  assert.equal(aria.inventory[1].weight, 100);
  assert.equal(aria.inventory[1].notes, "Hemp.");
  assert.equal(aria.inventory[2].weight, 0.5);
  assert.equal("slots" in aria.inventory[1], false);
  assert.deepEqual(aria.spellSlots, { 1: 2, 2: 0 });
  assert.equal(aria.notes, "Secret.");

  assert.equal(bram.tokenId, null, "a token link with no token is dropped");
  assert.deepEqual(bram.hp, { current: 1, max: 1 }, "max HP floors at 1");
  assert.equal(bram.ac, 10, "empty AAC defaults to unarmoured 10");
  assert.deepEqual(bram.languages, ["Alignment", "Common"]);
});

test("bad inventory entries are dropped and quantities clamp", () => {
  const state = normalizeState({
    players: [{
      id: "player_a", name: "A",
      inventory: [null, { name: "" }, { name: "Spike", qty: 5000, slots: -3 }, 42],
    }],
  });
  assert.equal(state.players[0].inventory.length, 1);
  assert.equal(state.players[0].inventory[0].name, "Spike");
  assert.equal(state.players[0].inventory[0].qty, 999);
  assert.equal(state.players[0].inventory[0].weight, 0);
  assert.equal("slots" in state.players[0].inventory[0], false);
});

test("dungeonTurn clamps its counters", () => {
  const state = normalizeState({ dungeonTurn: { count: -5, wanderEvery: 0, restEvery: 999 } });
  assert.deepEqual(state.dungeonTurn, { count: 0, wanderEvery: 1, restEvery: 100, exhaustion: 0 });
  assert.deepEqual(normalizeState({ dungeonTurn: null }).dungeonTurn, {
    count: 0, wanderEvery: 2, restEvery: 6, exhaustion: 0,
  });
});

test("world clock and weather clamp to documented ranges", () => {
  const state = normalizeState({
    world: {
      clock: { year: 0, month: 99, day: 99, hour: 99, minute: 99 },
      calendarPreset: "forgotten-realms",
      syncWithTimers: "yes",
      weather: { enabled: 1, biome: "moon", condition: "lava", intensity: 9, wind: "hurricane", mechanicalNote: "x".repeat(400) },
    },
  });
  assert.deepEqual(state.world.clock, { year: 1, month: 12, day: 30, hour: 23, minute: 59 });
  assert.equal(state.world.calendarPreset, "standard");
  assert.equal(state.world.syncWithTimers, true, "non-boolean falls back to the default");
  assert.equal(state.world.weather.enabled, false);
  assert.equal(state.world.weather.biome, "temperate");
  assert.equal(state.world.weather.condition, "clear");
  assert.equal(state.world.weather.intensity, 3);
  assert.equal(state.world.weather.wind, "calm");
  assert.equal(state.world.weather.mechanicalNote.length, 200);
});

test("valid world and weather values survive normalisation", () => {
  const state = normalizeState({
    world: {
      clock: { year: 2, month: 3, day: 12, hour: 21, minute: 30 },
      calendarPreset: "greyhawk",
      syncWithTimers: false,
      weather: { enabled: true, biome: "arctic", condition: "snow", intensity: 1.5, wind: "gale", mechanicalNote: "Cold", showCanvasEffect: true },
    },
  });
  assert.deepEqual(state.world.clock, { year: 2, month: 3, day: 12, hour: 21, minute: 30 });
  assert.equal(state.world.calendarPreset, "greyhawk");
  assert.equal(state.world.syncWithTimers, false);
  assert.equal(state.world.weather.condition, "snow");
  assert.equal(state.world.weather.intensity, 1.5);
  assert.equal(state.world.weather.showCanvasEffect, true);
});

/* --------------------------------------------------------------------------
   Clamping
   -------------------------------------------------------------------------- */

test("numeric fields clamp to their documented ranges", () => {
  const small = normalizeState({ map: { grid: { size: 1, opacity: 5 } } });
  assert.equal(small.map.grid.size, 4);
  assert.equal(small.map.grid.opacity, 0.9);

  const large = normalizeState({ map: { grid: { size: 9000, opacity: -1 } } });
  assert.equal(large.map.grid.size, 500);
  assert.equal(large.map.grid.opacity, 0);

  const tokens = normalizeState({
    tokens: [
      { id: "token_small", x: 1, y: 1, r: 1 },
      { id: "token_large", x: 1, y: 1, r: 5000 },
    ],
  });
  assert.equal(tokens.tokens[0].r, 4);
  assert.equal(tokens.tokens[1].r, 2000);

  assert.equal(normalizeState({ combat: { round: 0 } }).combat.round, 1);
  assert.equal(normalizeState({ combat: { round: -7 } }).combat.round, 1);
});

test("timer durations clamp and remaining defaults to the duration", () => {
  const state = normalizeState({ timers: { items: [{ id: "timer_a", durationSec: 0 }] } });
  const timer = state.timers.items[0];
  assert.equal(timer.durationSec, 1);
  assert.equal(timer.remainingSec, 1);
  assert.equal(timer.expired, false);
  assert.equal(timer.running, false);
});

test("an expired timer reports expired, not running, and keeps its notified flag", () => {
  const state = normalizeState({
    timers: { items: [{ id: "timer_a", durationSec: 600, remainingSec: 0, notified: true, running: true }] },
  });
  const timer = state.timers.items[0];
  assert.equal(timer.expired, true);
  assert.equal(timer.running, false);
  assert.equal(timer.notified, true);
});

/* --------------------------------------------------------------------------
   Id and URL allow-lists
   -------------------------------------------------------------------------- */

test("invalid ids are regenerated with the correct prefix", () => {
  const state = normalizeState({
    tokens: [{ id: "../../etc/passwd", x: 1, y: 1, name: "A" }],
    timers: { items: [{ id: "bad id", durationSec: 600 }] },
  });
  assert.match(state.tokens[0].id, /^token_[A-Za-z0-9_]+$/);
  assert.match(state.timers.items[0].id, /^timer_[A-Za-z0-9_]+$/);
});

test("safe ids are preserved", () => {
  const state = normalizeState({ tokens: [{ id: "token_hero01", x: 1, y: 1, name: "A" }] });
  assert.equal(state.tokens[0].id, "token_hero01");
});

test("only bitmap data URLs are accepted", () => {
  const accepted = ["png", "jpeg", "jpg", "webp", "gif", "avif"];
  for (const kind of accepted) {
    const url = `data:image/${kind};base64,AAAA`;
    const state = normalizeState({ tokens: [{ id: "token_a", x: 1, y: 1, image: url }] });
    assert.equal(state.tokens[0].image, url, `${kind} should be accepted`);
  }

  const rejected = [
    "data:text/html;base64,PHNjcmlwdD4=",
    "javascript:alert(1)",
    "data:image/png,notbase64",
    "https://example.test/token.png",
    "",
  ];
  for (const url of rejected) {
    const state = normalizeState({ tokens: [{ id: "token_a", x: 1, y: 1, image: url }] });
    assert.equal(state.tokens[0].image, "", `${url.slice(0, 32)} should be rejected`);
  }
});

test("data URLs over the per-field size cap are discarded", () => {
  // The 24 MB cap is exercised in memory rather than as a fixture, so the
  // committed corpus stays small (see tests/fixtures/README.md).
  const oversized = `data:image/png;base64,${"A".repeat(24_000_000)}`;
  const rejected = normalizeState({ tokens: [{ id: "token_big", x: 1, y: 1, image: oversized }] });
  assert.equal(rejected.tokens[0].image, "");

  const withinCap = `data:image/png;base64,${"A".repeat(1000)}`;
  const kept = normalizeState({ tokens: [{ id: "token_ok", x: 1, y: 1, image: withinCap }] });
  assert.equal(kept.tokens[0].image, withinCap);
});

test("an uploaded map with a hostile URL falls back to the built-in map", () => {
  const state = normalizeState({
    map: { source: { kind: "data", dataUrl: "javascript:alert(1)", name: "evil" } },
  });
  assert.equal(state.map.source.kind, "builtin");
  assert.equal(state.map.source.key, "osr");
});

/* --------------------------------------------------------------------------
   Tokens
   -------------------------------------------------------------------------- */

test("token HP pairs up and defeated follows hp <= 0", () => {
  const state = normalizeState({
    tokens: [
      { id: "token_a", x: 1, y: 1, name: "A", maxHp: 12, hp: 5 },
      { id: "token_b", x: 1, y: 1, name: "B", maxHp: 12, hp: 0 },
      { id: "token_c", x: 1, y: 1, name: "C", maxHp: 12, hp: 99 },
      { id: "token_d", x: 1, y: 1, name: "D" },
      { id: "token_e", x: 1, y: 1, name: "E", maxHp: "12" },
    ],
  });
  const [a, b, c, d, e] = state.tokens;
  assert.deepEqual([a.maxHp, a.hp, a.defeated], [12, 5, false]);
  assert.deepEqual([b.maxHp, b.hp, b.defeated], [12, 0, true]);
  assert.deepEqual([c.maxHp, c.hp, c.defeated], [12, 12, false]);
  assert.deepEqual([d.maxHp, d.hp, d.defeated], [null, null, false]);
  assert.deepEqual([e.maxHp, e.hp, e.defeated], [null, null, false]);
});

test("token type and colour are coerced to known values", () => {
  const state = normalizeState({
    tokens: [
      { id: "token_a", x: 1, y: 1, type: "boss", color: "red" },
      { id: "token_b", x: 1, y: 1, type: "monster", color: "#00ff00" },
    ],
  });
  assert.equal(state.tokens[0].type, "player");
  assert.equal(state.tokens[0].color, "#6fa8ff");
  assert.equal(state.tokens[0].hidden, false);
  assert.equal(state.tokens[1].type, "monster");
  assert.equal(state.tokens[1].color, "#00ff00");
});

test("tokens without a usable position are dropped", () => {
  const state = normalizeState({ tokens: [{ id: "token_a", name: "no coords" }, { id: "token_b", x: 1, y: 2 }] });
  assert.equal(state.tokens.length, 1);
});

/* --------------------------------------------------------------------------
   Combat cross-references
   -------------------------------------------------------------------------- */

test("combat token links are cleared when the token is missing", () => {
  const state = normalizeState({
    tokens: [{ id: "token_a", x: 1, y: 1, name: "A" }],
    combat: { items: [{ id: "combat_a", name: "A", tokenId: "token_gone" }] },
  });
  assert.equal(state.combat.items[0].tokenId, null);
});

test("activeId is cleared when it points at nothing or combat is inactive", () => {
  const missing = normalizeState({
    combat: { active: true, activeId: "combat_ghost", items: [] },
  });
  assert.equal(missing.combat.activeId, null);

  const inactive = normalizeState({
    combat: { active: false, activeId: "combat_a", activeSide: "party", items: [{ id: "combat_a", name: "A" }] },
  });
  assert.equal(inactive.combat.activeId, null);
  assert.equal(inactive.combat.activeSide, null);
});

test("combat log keeps the last 80 non-empty entries", () => {
  const log = Array.from({ length: 85 }, (_, index) => ({ id: `log_${index}`, text: `entry ${index}` }));
  const state = normalizeState({ combat: { log } });
  assert.equal(state.combat.log.length, 80);
  assert.equal(state.combat.log[0].text, "entry 5");
  assert.equal(state.combat.log.at(-1).text, "entry 84");

  const withEmpty = normalizeState({ combat: { log: [{ id: "log_a", text: "" }, { id: "log_b", text: "kept" }] } });
  assert.equal(withEmpty.combat.log.length, 1);
  assert.equal(withEmpty.combat.log[0].text, "kept");
});

/* --------------------------------------------------------------------------
   Fog and notes
   -------------------------------------------------------------------------- */

test("degenerate fog operations are dropped", () => {
  const state = normalizeState({
    map: {
      fog: {
        ops: [
          { id: "fog_a", shape: { type: "rect", x: 0, y: 0, w: 0.5, h: 10 } },
          { id: "fog_b", shape: { type: "poly", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] } },
          { id: "fog_c", shape: { type: "brush", points: [] } },
          { id: "fog_d", shape: { type: "blob" } },
          { id: "fog_e", shape: { type: "rect", x: 0, y: 0, w: 10, h: 10 } },
        ],
      },
    },
  });
  assert.deepEqual(state.map.fog.ops.map((op) => op.id), ["fog_e"]);
  assert.equal(state.map.fog.ops[0].mode, "reveal");
});

test("notes require a position and non-empty text, and text is capped", () => {
  const state = normalizeState({
    map: {
      notes: {
        items: [
          { id: "note_a", x: 1, y: 1, text: "" },
          { id: "note_b", x: 1, text: "no y" },
          { id: "note_c", x: 1, y: 1, text: "x".repeat(9000) },
        ],
      },
    },
  });
  assert.equal(state.map.notes.items.length, 1);
  assert.equal(state.map.notes.items[0].text.length, 8000);
});

/* --------------------------------------------------------------------------
   Utilities
   -------------------------------------------------------------------------- */

test("deepClone isolates objects even without structuredClone", () => {
  const source = { meta: { name: "A" }, tokens: [{ id: "t" }] };
  const copy = deepClone(source);
  copy.meta.name = "B";
  assert.equal(source.meta.name, "A");

  const previous = globalThis.structuredClone;
  globalThis.structuredClone = () => { throw new Error("unavailable"); };
  try {
    const fallback = deepClone(source);
    assert.deepEqual(fallback, source);
    fallback.tokens[0].id = "changed";
    assert.equal(source.tokens[0].id, "t");
  } finally {
    globalThis.structuredClone = previous;
  }
});

test("formatDuration renders mm:ss and h:mm:ss", () => {
  assert.equal(formatDuration(0), "0:00");
  assert.equal(formatDuration(59), "0:59");
  assert.equal(formatDuration(61), "1:01");
  assert.equal(formatDuration(3599), "59:59");
  assert.equal(formatDuration(3661), "1:01:01");
  assert.equal(formatDuration(-10), "0:00");
});

test("formatTurnRounds converts seconds into OSR turns and rounds", () => {
  assert.equal(formatTurnRounds(0), "expired");
  assert.equal(formatTurnRounds(5), "< 1 round");
  assert.equal(formatTurnRounds(10), "1 round");
  assert.equal(formatTurnRounds(20), "2 rounds");
  assert.equal(formatTurnRounds(600), "1 turn");
  assert.equal(formatTurnRounds(610), "1 turn 1 round");
  assert.equal(formatTurnRounds(660), "1 turn 6 rounds");
  assert.equal(formatTurnRounds(1200), "2 turns");
});

test("formatMinutesValue trims trailing noise", () => {
  assert.equal(formatMinutesValue(3600), "60");
  assert.equal(formatMinutesValue(90), "1.5");
  assert.equal(formatMinutesValue(100), "1.67");
  assert.equal(formatMinutesValue(0), "0");
});

test("slugify produces safe filenames", () => {
  assert.equal(slugify("Session 4 — The Boiling Lake!"), "session-4-the-boiling-lake");
  assert.equal(slugify(""), "session");
  assert.equal(slugify("!!!"), "session");
  assert.equal(slugify("A".repeat(200)).length, 60);
});

test("uid is prefixed, unique, and URL-safe", () => {
  const ids = new Set();
  for (let i = 0; i < 200; i += 1) {
    const id = uid("token");
    assert.match(id, /^token_[a-z0-9]+_/);
    ids.add(id);
  }
  assert.equal(ids.size, 200);
});

test("rollDie stays within bounds", () => {
  for (const sides of [1, 2, 6, 20, 100]) {
    for (let i = 0; i < 100; i += 1) {
      const result = rollDie(sides);
      assert.ok(result >= 1 && result <= sides, `d${sides} produced ${result}`);
    }
  }
  assert.equal(rollDie(1), 1);
});

test("clamp and formatClock handle edge inputs", () => {
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-5, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
  assert.equal(formatClock("2026-11-30T20:00:00.000Z").length > 0, true);
  assert.equal(formatClock("not a date"), "");
  assert.ok(Number.isFinite(Date.parse(nowIso())));
});
