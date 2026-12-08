/* Migration regression scaffold.

   Milestone 1 freezes the schemaVersion 1 corpus and proves it loads without
   loss. The schemaVersion 1 -> 2 migration itself lands with STORY-2.1; add
   the migration assertions to the todos at the bottom of this file when that
   work starts, and keep every fixture loading on the current schema. */

import test from "node:test";
import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

import { normalizeState } from "../src/core.js";
import { parseSessionJson } from "../src/session.js";
import { listFixtures, readFixture, readFixtureText } from "./helpers/fixtures.js";

const LOADABLE_V1 = [
  "session-v1-full.json",
  "session-v1-minimal.json",
  "session-v1-uploaded-map.json",
  "session-v1-extra-keys.json",
  "autosave-v1.json",
];

test("every frozen v1 fixture still loads on the current schema", () => {
  for (const name of LOADABLE_V1) {
    const state = parseSessionJson(readFixtureText(name));
    assert.equal(state.schemaVersion, 1, `${name} should report schemaVersion 1`);
  }
});

test("loading a frozen v1 fixture loses no sections", () => {
  const state = parseSessionJson(readFixtureText("session-v1-full.json"));

  assert.equal(state.timers.items.length, 3);
  assert.equal(state.tokens.length, 2);
  assert.equal(state.combat.items.length, 2);
  assert.equal(state.combat.log.length, 2);
  assert.equal(state.map.fog.ops.length, 3);
  assert.equal(state.map.notes.items.length, 2);
  assert.equal(state.tokens[0].description, "Elf magic-user, level 3.");
  assert.equal(state.tokens[0].maxHp, 8);
  assert.equal(state.tokens[1].description, "Paralysing claws.");
  assert.equal(state.map.overlay.name, "Room labels");
});

test("re-normalising a migrated state is stable", () => {
  for (const name of LOADABLE_V1) {
    const once = parseSessionJson(readFixtureText(name));
    const twice = normalizeState(once);
    assert.deepEqual(twice, once, `${name} should normalise idempotently`);
  }
});

test("the frozen corpus still matches the session envelope contract", () => {
  for (const name of LOADABLE_V1) {
    const fixture = readFixture(name);
    // autosave-v1.json is a bare state payload; the rest are envelopes.
    const state = fixture.state || fixture;
    assert.equal(typeof state, "object");
    assert.ok("timers" in state && "map" in state && "tokens" in state && "combat" in state);
  }
});

test("every fixture is documented in the corpus README", () => {
  const readme = readFileSync(new URL("./fixtures/README.md", import.meta.url), "utf8");
  const names = listFixtures();
  assert.equal(names.length, 16, "the frozen corpus should hold 16 fixtures");
  for (const name of names) {
    assert.ok(readme.includes(name), `${name} has no documented expectation`);
  }
});

test("exactly one fixture is deliberately invalid JSON", () => {
  let invalid = [];
  for (const name of listFixtures()) {
    try { JSON.parse(readFixtureText(name)); } catch { invalid.push(name); }
  }
  assert.deepEqual(invalid, ["corrupt-invalid-json.json"]);
});

test.todo("migrate a schemaVersion 1 session to schemaVersion 2 without data loss");
test.todo("seed defaults for new schemaVersion 2 sections during migration");
test.todo("round-trip migrated and unmigrated sessions through export and import");
