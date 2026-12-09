/* Session snapshot tests: validation pipeline, rejection matrix, autosave store. */

import test from "node:test";
import assert from "node:assert/strict";

import {
  APP_ID,
  SCHEMA_VERSION,
  STORAGE_KEY,
  Store,
  createDefaultState,
  normalizeState,
} from "../src/core.js";
import {
  createSessionSnapshot,
  parseSessionJson,
} from "../src/session.js";
import { readFixture, readFixtureText } from "./helpers/fixtures.js";
import { installMemoryStorage } from "./helpers/memory-storage.js";
import { installDocumentShim } from "./helpers/dom-shim.js";

function parseFixture(name) {
  return parseSessionJson(readFixtureText(name));
}

/* --------------------------------------------------------------------------
   Snapshot creation
   -------------------------------------------------------------------------- */

test("createSessionSnapshot wraps the state in a versioned envelope", () => {
  const state = createDefaultState();
  state.meta.name = "Round trip";
  const snapshot = createSessionSnapshot(state);

  assert.equal(snapshot.app, APP_ID);
  assert.equal(snapshot.schemaVersion, SCHEMA_VERSION);
  assert.ok(Number.isFinite(Date.parse(snapshot.savedAt)));
  assert.equal(snapshot.state.meta.name, "Round trip");
});

test("createSessionSnapshot deep copies the state", () => {
  const state = createDefaultState();
  state.meta.name = "Original";
  const snapshot = createSessionSnapshot(state);

  snapshot.state.meta.name = "Mutated";
  snapshot.state.tokens.push({ id: "token_x" });

  assert.equal(state.meta.name, "Original");
  assert.deepEqual(state.tokens, []);
});

/* --------------------------------------------------------------------------
   Loadable fixtures
   -------------------------------------------------------------------------- */

test("the full fixture loads with every section intact", () => {
  const state = parseFixture("session-v1-full.json");

  assert.equal(state.schemaVersion, 2, "a v1 file is migrated on load");
  assert.equal(state.meta.name, "Session 4 — The Boiling Lake");
  assert.equal(state.timers.items.length, 3);
  assert.equal(state.timers.items[0].label, "Aria's torch");
  assert.equal(state.timers.items[0].remainingSec, 2900);
  assert.equal(state.timers.items[1].expired, true);
  assert.equal(state.timers.items[2].running, false);

  assert.equal(state.map.source.kind, "builtin");
  assert.equal(state.map.source.key, "osr");
  assert.equal(state.map.grid.enabled, true);
  assert.equal(state.map.overlay.enabled, true);
  assert.match(state.map.overlay.dataUrl, /^data:image\/png;base64,/);

  assert.equal(state.map.notes.items.length, 2);
  assert.equal(state.map.notes.items[0].showToPlayers, false);
  assert.equal(state.map.notes.items[1].showToPlayers, true);
  assert.deepEqual(state.map.fog.ops.map((op) => op.shape.type), ["rect", "brush", "poly"]);

  assert.equal(state.tokens.length, 2);
  assert.equal(state.tokens[0].image.startsWith("data:image/png"), true);
  assert.equal(state.tokens[1].hidden, true);
  assert.equal(state.tokens[1].hp, 5);

  assert.equal(state.combat.items.length, 2);
  assert.equal(state.combat.round, 3);
  assert.equal(state.combat.activeId, "combat_hero01");
  assert.equal(state.combat.activeSide, "party");
  assert.equal(state.combat.items[0].tokenId, "token_hero01");
  assert.equal(state.combat.log.length, 2);
  assert.equal(state.audio.volume, 0.5);

  // v2 sections arrive with defaults from the migration.
  assert.deepEqual(state.players, []);
  assert.equal(state.dungeonTurn.count, 0);
  assert.equal(state.world.clock.hour, 8);
});

test("the minimal fixture loads an empty table", () => {
  const state = parseFixture("session-v1-minimal.json");
  assert.equal(state.meta.name, "Blank table");
  assert.deepEqual(state.timers.items, []);
  assert.deepEqual(state.tokens, []);
  assert.equal(state.map.source.key, "modern");
  assert.equal(state.map.source.src, "images/map_modern.jpg");
});

test("an uploaded map keeps its data URL", () => {
  const state = parseFixture("session-v1-uploaded-map.json");
  assert.equal(state.map.source.kind, "data");
  assert.equal(state.map.source.key, null);
  assert.match(state.map.source.dataUrl, /^data:image\/png;base64,/);
  assert.equal(state.map.source.name, "Tomb of the Iron God p12");
});

test("unknown keys are dropped without losing known data", () => {
  const state = parseFixture("session-v1-extra-keys.json");
  assert.equal("futureSection" in state, false);
  assert.equal("mood" in state.meta, false);
  assert.equal(state.timers.items.length, 1);
  assert.equal("unknownTimerKey" in state.timers.items[0], false);
});

test("a bare state payload loads without an envelope", () => {
  const bare = parseFixture("autosave-v1.json");
  const wrapped = parseFixture("session-v1-full.json");
  assert.deepEqual(bare, wrapped);
});

test("the full fixture normalises idempotently", () => {
  const once = parseFixture("session-v1-full.json");
  const twice = normalizeState(once);
  assert.deepEqual(twice, once);
});

test("parse then snapshot then parse reproduces the same state", () => {
  const state = parseFixture("session-v1-full.json");
  const snapshot = createSessionSnapshot(state);
  const reparsed = parseSessionJson(JSON.stringify(snapshot));
  assert.deepEqual(reparsed, state);
});

test("hostile data URLs are neutralised", () => {
  const state = parseFixture("hostile-data-url.json");
  assert.equal(state.map.source.kind, "builtin");
  assert.equal(state.map.source.key, "osr");
  assert.equal(state.tokens[0].image, "");
});

test("prototype pollution attempts do not leak into Object.prototype", () => {
  const state = parseFixture("hostile-proto-pollution.json");
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(state, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(state.meta, "__proto__"), false);
  assert.equal(state.tokens.length, 1);
  assert.equal(state.tokens[0].name, "P");
});

test("parsing does not mutate the input text", () => {
  const text = readFixtureText("session-v1-full.json");
  const before = text.slice();
  parseSessionJson(text);
  assert.equal(text, before);
});

/* --------------------------------------------------------------------------
   Rejection matrix
   -------------------------------------------------------------------------- */

const REJECTIONS = [
  ["corrupt-invalid-json.json", /^The file is not valid JSON\.$/],
  ["corrupt-array-root.json", /^The file does not contain a session object\.$/],
  ["corrupt-null.json", /^The file does not contain a session object\.$/],
  ["corrupt-missing-version.json", /^No schemaVersion found/],
  ["corrupt-noninteger-version.json", /^The session schemaVersion is malformed\.$/],
  ["corrupt-newer-version.json", /^This session was created with a newer schema \(v3\); this app supports v2\.$/],
  ["corrupt-version-zero.json", /^Unsupported session schema version v0\.$/],
  ["corrupt-foreign-app.json", /^That file belongs to a different application \(some-other-vtt\)\.$/],
  ["corrupt-empty-state.json", /^The session file is missing its timers, map, tokens, and combat data\.$/],
];

for (const [name, pattern] of REJECTIONS) {
  test(`rejects ${name}`, () => {
    const text = readFixtureText(name);
    assert.throws(() => parseSessionJson(text), (error) => {
      assert.ok(error instanceof Error, "should throw an Error");
      assert.match(error.message, pattern);
      return true;
    });
  });
}

test("a version-3 file is rejected before the app check runs", () => {
  const text = JSON.stringify({
    app: "some-other-vtt",
    schemaVersion: 3,
    state: { timers: { items: [] } },
  });
  assert.throws(() => parseSessionJson(text), /newer schema \(v3\)/);
});

test("valid files never throw", () => {
  for (const name of [
    "session-v1-full.json",
    "session-v1-minimal.json",
    "session-v1-uploaded-map.json",
    "session-v1-extra-keys.json",
    "session-v2-full.json",
    "autosave-v1.json",
    "hostile-data-url.json",
    "hostile-proto-pollution.json",
  ]) {
    assert.doesNotThrow(() => parseFixture(name), `${name} should load`);
  }
});

/* --------------------------------------------------------------------------
   Autosave store (localStorage seam)
   -------------------------------------------------------------------------- */

test("saveNow writes the bare state under the autosave key", (t) => {
  const storage = installMemoryStorage(t);
  const store = new Store(readFixture("autosave-v1.json"));

  assert.equal(store.saveNow(), true);
  const raw = storage.getItem(STORAGE_KEY);
  assert.ok(raw, "autosave key should be written");

  const payload = JSON.parse(raw);
  assert.equal(payload.schemaVersion, 2);
  assert.equal("app" in payload, false, "autosave stores bare state, not an envelope");
  assert.equal(payload.meta.name, "Session 4 — The Boiling Lake");
});

test("loadAutosave restores the saved state", (t) => {
  const storage = installMemoryStorage(t);
  const original = new Store(readFixture("autosave-v1.json"));
  assert.equal(original.saveNow(), true);

  const restored = Store.loadAutosave();
  assert.ok(restored);
  assert.equal(restored.meta.name, "Session 4 — The Boiling Lake");
  assert.equal(restored.timers.items.length, 3);
  assert.deepEqual(restored, normalizeState(JSON.parse(storage.getItem(STORAGE_KEY))));
});

test("loadAutosave migrates a v1 payload to v2", (t) => {
  const storage = installMemoryStorage(t);
  storage.setItem(STORAGE_KEY, readFixtureText("autosave-v1.json"));

  const restored = Store.loadAutosave();
  assert.ok(restored);
  assert.equal(restored.schemaVersion, 2);
  assert.equal(restored.timers.items.length, 3);
  assert.deepEqual(restored.players, []);
  assert.equal(restored.world.clock.hour, 8);
});

test("loadAutosave returns null when nothing is stored", (t) => {
  installMemoryStorage(t);
  assert.equal(Store.loadAutosave(), null);
});

test("loadAutosave ignores corrupt or future payloads", (t) => {
  const storage = installMemoryStorage(t);
  storage.setItem(STORAGE_KEY, "{not json");
  assert.equal(Store.loadAutosave(), null);

  storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 3, meta: { name: "future" } }));
  assert.equal(Store.loadAutosave(), null, "a newer payload is not restored");
  assert.ok(
    storage.getItem(`${STORAGE_KEY}.future-v3`),
    "the newer payload is copied aside before it can be overwritten",
  );

  storage.setItem(STORAGE_KEY, JSON.stringify(["array"]));
  assert.equal(Store.loadAutosave(), null);
});

test("a quota error disables autosave instead of throwing", (t) => {
  installDocumentShim(t);
  installMemoryStorage(t, { failOnSetItem: true });
  const store = new Store(createDefaultState());

  assert.equal(store.saveNow(), false);
  assert.equal(store.autosaveDisabled, true);
  assert.equal(store.quotaWarned, true);
  assert.equal(store.saveNow(), false, "further saves are skipped once disabled");
});

test("clearAutosave removes the stored snapshot", (t) => {
  const storage = installMemoryStorage(t);
  const store = new Store(createDefaultState());
  store.saveNow();
  assert.ok(storage.getItem(STORAGE_KEY));

  store.clearAutosave();
  assert.equal(storage.getItem(STORAGE_KEY), null);
});

test("replaceState normalises and notifies listeners", (t) => {
  installMemoryStorage(t);
  installDocumentShim(t);
  const store = new Store(createDefaultState());
  const events = [];
  for (const event of ["replaced", "timers", "map", "tokens", "combat", "notes", "audio"]) {
    store.on(event, () => events.push(event));
  }

  store.replaceState(readFixture("session-v1-full.json").state);
  assert.equal(store.state.meta.name, "Session 4 — The Boiling Lake");
  store.clearAutosave();
  assert.deepEqual(events, ["replaced", "timers", "map", "tokens", "combat", "notes", "audio"]);
});
