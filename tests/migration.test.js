/* Schema migration regression tests.

   The frozen v1 corpus must keep loading through v1 -> v2 -> v3 with no data
   loss, v2 payloads must migrate to v3, and the pipeline must reject anything
   it cannot handle instead of guessing. */

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createDefaultState, normalizeState } from "../src/core.js";
import {
  SCHEMA_VERSION,
  detectSchemaVersion,
  migrateState,
} from "../src/migrations.js";
import { createSessionSnapshot, parseSessionJson, parseSessionPayload } from "../src/session.js";
import { listFixtures, readFixture, readFixtureText } from "./helpers/fixtures.js";

const LOADABLE_V1 = [
  "session-v1-full.json",
  "session-v1-minimal.json",
  "session-v1-uploaded-map.json",
  "session-v1-extra-keys.json",
  "autosave-v1.json",
];

/* --------------------------------------------------------------------------
   Corpus regression
   -------------------------------------------------------------------------- */

test("every frozen v1 fixture still loads and reaches the current schema", () => {
  for (const name of LOADABLE_V1) {
    const payload = parseSessionPayload(readFixtureText(name));
    assert.equal(payload.fromVersion, 1, `${name} should be recognised as v1`);
    assert.equal(payload.toVersion, SCHEMA_VERSION);
    assert.equal(payload.migrated, true);
    assert.deepEqual(payload.applied, [{ from: 1, to: 2 }, { from: 2, to: 3 }]);
    assert.equal(payload.state.schemaVersion, 3, `${name} should be saved as v3`);
  }
});

test("loading a frozen v1 fixture loses no data and gains the v2/v3 defaults", () => {
  const state = parseSessionJson(readFixtureText("session-v1-full.json"));

  // v1 content is preserved field for field.
  assert.equal(state.meta.name, "Session 4 — The Boiling Lake");
  assert.deepEqual(state.timers.items.map((timer) => timer.label),
    ["Aria's torch", "Light", "Potion of heroism"]);
  assert.equal(state.timers.items[0].remainingSec, 2900);
  assert.equal(state.timers.items[1].notified, true);
  assert.equal(state.tokens.length, 2);
  assert.equal(state.tokens[0].description, "Elf magic-user, level 3.");
  assert.match(state.tokens[0].image, /^data:image\/png;base64,/);
  assert.equal(state.tokens[1].description, "Paralysing claws.");
  assert.equal(state.combat.items[0].tokenId, "token_hero01");
  assert.equal(state.combat.round, 3);
  assert.equal(state.combat.log.length, 2);
  assert.deepEqual(state.map.fog.ops.map((op) => op.shape.type), ["rect", "brush", "poly"]);
  assert.deepEqual(state.map.notes.items.map((note) => note.showToPlayers), [false, true]);
  assert.equal(state.map.overlay.name, "Room labels");
  assert.equal(state.audio.volume, 0.5);

  // v2/v3 containers are present with defaults.
  assert.deepEqual(state.players, []);
  assert.deepEqual(state.dungeonTurn, { count: 0, wanderEvery: 2, restEvery: 6, exhaustion: 0 });
  assert.deepEqual(state.world.clock, { year: 1, month: 1, day: 1, hour: 8, minute: 0 });
  assert.equal(state.world.syncWithTimers, true);
  assert.equal(state.world.weather.biome, "temperate");
});

test("the migrated state is stable when normalised again", () => {
  for (const name of LOADABLE_V1) {
    const once = parseSessionJson(readFixtureText(name));
    const twice = normalizeState(once);
    assert.deepEqual(twice, once, `${name} should be idempotent after migration`);
  }
});

test("the corpus still matches the session envelope contract", () => {
  for (const name of LOADABLE_V1) {
    const fixture = readFixture(name);
    const state = fixture.state || fixture;
    assert.equal(typeof state, "object");
    assert.ok("timers" in state && "map" in state && "tokens" in state && "combat" in state);
  }
});

test("every fixture is documented in the corpus README", () => {
  const readme = readFileSync(new URL("./fixtures/README.md", import.meta.url), "utf8");
  const names = listFixtures();
  assert.equal(names.length, 17, "the frozen corpus should hold 17 fixtures");
  for (const name of names) {
    assert.ok(readme.includes(name), `${name} has no documented expectation`);
  }
});

test("exactly one fixture is deliberately invalid JSON", () => {
  const invalid = [];
  for (const name of listFixtures()) {
    try { JSON.parse(readFixtureText(name)); } catch { invalid.push(name); }
  }
  assert.deepEqual(invalid, ["corrupt-invalid-json.json"]);
});

/* --------------------------------------------------------------------------
   v2 payloads
   -------------------------------------------------------------------------- */

test("a v2 session migrates to v3", () => {
  const payload = parseSessionPayload(readFixtureText("session-v2-full.json"));
  assert.equal(payload.fromVersion, 2);
  assert.equal(payload.toVersion, 3);
  assert.equal(payload.migrated, true);
  assert.deepEqual(payload.applied, [{ from: 2, to: 3 }]);
  assert.equal(payload.state.schemaVersion, 3);
});

test("v2 player, dungeon turn, and world data survive the v3 upgrade", () => {
  const state = parseSessionJson(readFixtureText("session-v2-full.json"));

  assert.equal(state.players.length, 2);
  const [aria, bram] = state.players;
  assert.equal(aria.name, "Aria");
  assert.equal(aria.tokenId, "token_aria");
  assert.deepEqual(aria.hp, { current: 8, max: 8 });
  assert.equal(aria.ac, 12, "AAC is numeric");
  assert.deepEqual(aria.statusEffects, ["Blessed"]);
  assert.deepEqual(aria.traits, []);
  assert.equal(aria.inventory.length, 2);
  assert.equal(aria.inventory[0].qty, 3);
  assert.equal(aria.inventory[0].weight, 100, "one legacy slot becomes 100 cn");
  assert.equal(aria.inventory[0].notes, "Burns 6 turns.");
  assert.equal("slots" in aria.inventory[0], false);
  assert.equal("maxSlots" in aria, false);
  assert.deepEqual(aria.spellSlots, { 1: 2, 2: 0 });
  assert.deepEqual(aria.abilities, { str: 10, int: 10, wis: 10, dex: 10, con: 10, cha: 10 });
  assert.equal(aria.saves.death.applyWis, false);
  assert.equal(aria.saves.breath.applyWis, false);
  assert.equal(aria.saves.wands.applyWis, true);
  assert.equal(aria.movement.baseExploration, 120);
  assert.deepEqual(aria.languages, ["Alignment", "Common"]);

  assert.equal(bram.tokenId, null, "a dangling token link is cleared");
  assert.deepEqual(bram.hp, { current: 3, max: 10 });
  assert.deepEqual(bram.statusEffects, ["Poisoned", "Darkvision"]);

  assert.deepEqual(state.dungeonTurn, { count: 7, wanderEvery: 2, restEvery: 6, exhaustion: 0 });
  assert.deepEqual(state.world.clock, { year: 2, month: 3, day: 12, hour: 21, minute: 30 });
  assert.equal(state.world.calendarPreset, "greyhawk");
  assert.equal(state.world.syncWithTimers, false);
  assert.equal(state.world.weather.condition, "storm");
  assert.equal(state.world.weather.wind, "strong");
  assert.equal(state.world.weather.intensity, 2);
  assert.equal(state.world.weather.showCanvasEffect, true);
});

test("the v2 fixture is idempotent after migration", () => {
  const once = parseSessionJson(readFixtureText("session-v2-full.json"));
  assert.deepEqual(normalizeState(once), once);
});

test("legacy AC is back-solved so the displayed effective AAC is unchanged", () => {
  const raw = {
    schemaVersion: 2,
    timers: {}, map: {}, tokens: [], combat: {},
    players: [{
      id: "player_dex", name: "Dex", ac: "16",
      abilities: { str: 10, int: 10, wis: 10, dex: 16, con: 10, cha: 10 },
    }],
  };
  const state = migrateState(raw).state;
  assert.equal(state.players[0].ac, 14, "base 14 + DEX 2 keeps effective AAC 16");
});

test("migration moves Infravision to traits and keeps other effects", () => {
  const raw = {
    schemaVersion: 2,
    timers: {}, map: {}, tokens: [], combat: {},
    players: [{
      id: "player_trait", name: "Trait",
      statusEffects: ["Infravision", "Poisoned"],
    }],
  };
  const state = migrateState(raw).state;
  assert.deepEqual(state.players[0].traits, ["Infravision"]);
  assert.deepEqual(state.players[0].statusEffects, ["Poisoned"]);
});

test("map pin and token item metadata migrate slots to weight", () => {
  const raw = {
    schemaVersion: 2,
    timers: {},
    combat: {},
    tokens: [{ id: "token_a", x: 1, y: 1, item: { itemId: "lantern", name: "Lantern", slots: 0.5 } }],
    map: { notes: { items: [{ id: "note_a", x: 1, y: 1, text: "Torch", item: { itemId: "torch", name: "Torch", slots: 1 } }] } },
  };
  const state = migrateState(raw).state;
  assert.equal(state.tokens[0].item.weight, 50);
  assert.equal(state.map.notes.items[0].item.weight, 100);
  assert.equal("slots" in state.tokens[0].item, false);
  assert.equal("slots" in state.map.notes.items[0].item, false);
});

test("the v2 fixture is idempotent", () => {
  const once = parseSessionJson(readFixtureText("session-v2-full.json"));
  assert.deepEqual(normalizeState(once), once);
});

/* --------------------------------------------------------------------------
   Version detection and rejection
   -------------------------------------------------------------------------- */

test("a newer schema version is rejected with the documented message", () => {
  const text = JSON.stringify({
    app: "osr-remote-vtt",
    schemaVersion: SCHEMA_VERSION + 1,
    state: { timers: {}, map: {}, tokens: [], combat: {} },
  });
  assert.throws(() => parseSessionPayload(text),
    new RegExp(`newer schema \\(v${SCHEMA_VERSION + 1}\\); this app supports v${SCHEMA_VERSION}`));
});

test("missing, malformed, and unsupported versions are rejected", () => {
  assert.throws(() => detectSchemaVersion({}), /No schemaVersion found/);
  assert.throws(() => detectSchemaVersion({ schemaVersion: 1.5 }), /schemaVersion is malformed/);
  assert.throws(() => detectSchemaVersion({ schemaVersion: "2" }), /schemaVersion is malformed/);
  assert.throws(() => detectSchemaVersion({ schemaVersion: 0 }), /Unsupported session schema version v0/);
  assert.throws(() => detectSchemaVersion({ schemaVersion: -3 }), /Unsupported session schema version v-3/);
});

test("an envelope and its state must agree on the version", () => {
  const text = JSON.stringify({
    app: "osr-remote-vtt",
    schemaVersion: 1,
    state: { schemaVersion: 2, timers: {}, map: {}, tokens: [], combat: {} },
  });
  assert.throws(() => parseSessionPayload(text), /envelope says schema v1 but its state says v2/);
});

test("a payload with no migration path is rejected, not guessed", () => {
  assert.throws(
    () => migrateState({ schemaVersion: 1 }, { migrations: new Map(), toVersion: 2 }),
    /no migration path to v2/,
  );
});

test("a migration that does not advance the version is rejected", () => {
  const stuck = new Map([[1, (state) => ({ ...state, schemaVersion: 1 })]]);
  assert.throws(
    () => migrateState({ schemaVersion: 1 }, { migrations: stuck, toVersion: 2 }),
    /did not advance the schema version/,
  );
});

/* --------------------------------------------------------------------------
   Sequential application and downgrade safety
   -------------------------------------------------------------------------- */

test("migrations run in order, exactly once each", () => {
  const chain = new Map([
    [1, (state) => ({ ...state, schemaVersion: 2, trace: [...(state.trace ?? []), "1->2"] })],
    [2, (state) => ({ ...state, schemaVersion: 3, trace: [...state.trace, "2->3"] })],
    [3, (state) => ({ ...state, schemaVersion: 4, trace: [...state.trace, "3->4"] })],
  ]);
  const raw = { schemaVersion: 1, timers: {}, map: {}, tokens: [], combat: [] };

  const result = migrateState(raw, { migrations: chain, toVersion: 4 });

  assert.deepEqual(result.applied, [
    { from: 1, to: 2 },
    { from: 2, to: 3 },
    { from: 3, to: 4 },
  ]);
  assert.deepEqual(result.state.trace, ["1->2", "2->3", "3->4"]);
  assert.equal(result.state.schemaVersion, 4);
  assert.equal(raw.schemaVersion, 1, "the input payload is not mutated");
});

test("migrating at the current version is a no-op", () => {
  const v3 = parseSessionJson(readFixtureText("session-v2-full.json"));
  const result = migrateState(v3);
  assert.equal(result.migrated, false);
  assert.deepEqual(result.applied, []);
  assert.equal(result.state, v3, "no copy is made when nothing migrates");
});

test("the schema version is never written back as 1 or 2", () => {
  const migrated = parseSessionJson(readFixtureText("session-v1-full.json"));
  assert.equal(migrated.schemaVersion, 3);
  assert.equal(createSessionSnapshot(migrated).schemaVersion, 3);
  assert.equal(createSessionSnapshot(createDefaultState()).schemaVersion, 3);
});
