/* IndexedDB autosave lifecycle: records, restore, legacy migration, failures. */

import test from "node:test";
import assert from "node:assert/strict";

import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  Store,
  createDefaultState,
} from "../src/core.js";
import { AUTOSAVE_KEY } from "../src/storage.js";
import { createSessionSnapshot, parseSessionJson } from "../src/session.js";
import { readFixture, readFixtureText } from "./helpers/fixtures.js";
import { createMemoryBackend, quotaError, transientError } from "./helpers/memory-backend.js";
import { installMemoryStorage } from "./helpers/memory-storage.js";
import { installDocumentShim } from "./helpers/dom-shim.js";

const RECORD_TS = "2026-12-08T20:00:00.000Z";

function v2State() {
  return readFixture("session-v2-full.json").state;
}

/* --------------------------------------------------------------------------
   Writing
   -------------------------------------------------------------------------- */

test("saveNow writes one autosave record", async () => {
  const backend = createMemoryBackend();
  const store = new Store(createDefaultState(), { backend });

  assert.equal(await store.saveNow(), true);

  const record = backend.lastRecord();
  assert.equal(record.key, AUTOSAVE_KEY);
  assert.equal(record.schemaVersion, SCHEMA_VERSION);
  assert.ok(Number.isFinite(Date.parse(record.savedAt)));
  assert.equal(record.state.meta.name, "White Plume Mountain");
  assert.equal(store.lastSavedAt, record.savedAt);
});

test("saves are serialised, not interleaved", async () => {
  const backend = createMemoryBackend();
  let active = 0;
  let peak = 0;
  const baseWrite = backend.write.bind(backend);
  backend.write = async (record) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const result = await baseWrite(record);
    active -= 1;
    return result;
  };
  const store = new Store(createDefaultState(), { backend });

  const results = await Promise.all([store.saveNow(), store.saveNow(), store.saveNow()]);

  assert.deepEqual(results, [true, true, true]);
  assert.equal(peak, 1, "only one write should be in flight at a time");
  assert.equal(backend.writeCount(), 3);
});

test("replaceState normalises, notifies, and autosaves", async () => {
  const backend = createMemoryBackend();
  const store = new Store(createDefaultState(), { backend });
  const events = [];
  for (const event of ["replaced", "timers", "map", "tokens", "combat", "notes", "audio"]) {
    store.on(event, () => events.push(event));
  }

  store.replaceState(readFixture("session-v1-full.json").state);
  assert.equal(store.state.schemaVersion, 3);
  assert.equal(store.state.meta.name, "Session 4 — The Boiling Lake");
  assert.deepEqual(events, ["replaced", "timers", "map", "tokens", "combat", "notes", "audio"]);

  await store.saveNow();
  assert.equal(backend.lastRecord().state.meta.name, "Session 4 — The Boiling Lake");
});

/* --------------------------------------------------------------------------
   Restoring
   -------------------------------------------------------------------------- */

test("restore reads and normalises the autosave record", async () => {
  const record = { key: AUTOSAVE_KEY, schemaVersion: 2, savedAt: RECORD_TS, state: v2State() };
  const backend = createMemoryBackend({ records: [record] });

  const restored = await Store.restore({ backend, legacy: null });

  assert.equal(restored.state.schemaVersion, 3, "a v2 autosave upgrades to v3");
  assert.equal(restored.source, "indexeddb");
  assert.equal(restored.state.meta.name, "Session 5 — The Ghoul Warrens");
  assert.equal(restored.state.players.length, 2);
  assert.equal(restored.state.dungeonTurn.count, 7);
});

test("restore migrates a v1 record to the current schema", async () => {
  const record = { key: AUTOSAVE_KEY, schemaVersion: 1, savedAt: RECORD_TS, state: readFixture("autosave-v1.json") };
  const backend = createMemoryBackend({ records: [record] });

  const restored = await Store.restore({ backend, legacy: null });

  assert.equal(restored.state.schemaVersion, 3);
  assert.equal(restored.state.timers.items.length, 3);
  assert.deepEqual(restored.state.players, []);
});

test("restore returns null when there is no record and no legacy payload", async () => {
  const backend = createMemoryBackend();
  assert.equal(await Store.restore({ backend, legacy: null }), null);
});

test("a record from a newer app is copied aside and skipped", async () => {
  const record = {
    key: AUTOSAVE_KEY,
    schemaVersion: SCHEMA_VERSION + 1,
    savedAt: RECORD_TS,
    state: { ...v2State(), schemaVersion: SCHEMA_VERSION + 1 },
  };
  const backend = createMemoryBackend({ records: [record] });

  assert.equal(await Store.restore({ backend, legacy: null }), null);
  assert.ok(backend.lastRecord(`autosave.future-v${SCHEMA_VERSION + 1}`), "a backup record should exist");
});

/* --------------------------------------------------------------------------
   Legacy localStorage migration
   -------------------------------------------------------------------------- */

test("a legacy localStorage session migrates into IndexedDB and is then cleared", async (t) => {
  const legacy = installMemoryStorage(t, {
    initial: { [STORAGE_KEY]: readFixtureText("autosave-v1.json") },
  });
  const backend = createMemoryBackend();

  const restored = await Store.restore({ backend, legacy });

  assert.equal(restored.source, "legacy");
  assert.equal(restored.migrated, true);
  assert.equal(restored.state.schemaVersion, 3);
  assert.equal(restored.state.timers.items.length, 3);

  const record = backend.lastRecord();
  assert.ok(record, "the session should now live in IndexedDB");
  assert.equal(record.schemaVersion, 3);
  assert.equal(record.state.meta.name, "Session 4 — The Boiling Lake");
  assert.equal(legacy.getItem(STORAGE_KEY), null, "legacy storage is cleared after verification");
  assert.deepEqual(backend.calls.map(([action]) => action), ["read", "write", "read"]);
});

test("the legacy copy is kept when the IndexedDB write fails", async (t) => {
  const payload = readFixtureText("autosave-v1.json");
  const legacy = installMemoryStorage(t, { initial: { [STORAGE_KEY]: payload } });
  const backend = createMemoryBackend();
  backend.failWrite = true;

  const restored = await Store.restore({ backend, legacy });

  assert.ok(restored, "the session should still open from the legacy copy");
  assert.equal(restored.migrated, false);
  assert.equal(restored.source, "legacy");
  assert.equal(legacy.getItem(STORAGE_KEY), payload, "the legacy copy must survive a failed migration");
});

test("the legacy copy is kept when the migrated record cannot be verified", async (t) => {
  const payload = readFixtureText("autosave-v1.json");
  const legacy = installMemoryStorage(t, { initial: { [STORAGE_KEY]: payload } });
  const backend = createMemoryBackend();
  backend.tamperRead = true;

  const restored = await Store.restore({ backend, legacy });

  assert.equal(restored.migrated, false);
  assert.equal(legacy.getItem(STORAGE_KEY), payload, "an unverified migration must not clear legacy data");
});

test("a legacy session still opens when IndexedDB cannot be read", async (t) => {
  const payload = readFixtureText("autosave-v1.json");
  const legacy = installMemoryStorage(t, { initial: { [STORAGE_KEY]: payload } });
  const backend = createMemoryBackend();
  backend.failRead = true;

  const restored = await Store.restore({ backend, legacy });

  assert.ok(restored, "the session must still open from the legacy payload");
  assert.equal(restored.state.meta.name, "Session 4 — The Boiling Lake");
  assert.equal(legacy.getItem(STORAGE_KEY), payload, "the legacy copy stays until it is safely migrated");
});

test("a legacy payload from a newer app is copied aside, not migrated", async (t) => {
  const payload = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, meta: { name: "future" } });
  const legacy = installMemoryStorage(t, { initial: { [STORAGE_KEY]: payload } });
  const backend = createMemoryBackend();

  assert.equal(await Store.restore({ backend, legacy }), null);
  assert.equal(legacy.getItem(`${STORAGE_KEY}.future-v${SCHEMA_VERSION + 1}`), payload);
  assert.equal(legacy.getItem(STORAGE_KEY), payload, "the original is left for the newer app");
  assert.equal(backend.lastRecord(), null);
});

test("an unreadable legacy payload is left in place", async (t) => {
  const legacy = installMemoryStorage(t, { initial: { [STORAGE_KEY]: "{not json" } });
  const backend = createMemoryBackend();

  assert.equal(await Store.restore({ backend, legacy }), null);
  assert.equal(legacy.getItem(STORAGE_KEY), "{not json");
});

/* --------------------------------------------------------------------------
   Failures and recovery
   -------------------------------------------------------------------------- */

test("a quota error disables autosave instead of throwing", async (t) => {
  installDocumentShim(t);
  const backend = createMemoryBackend();
  backend.writeError = quotaError();
  backend.failWrite = true;
  const store = new Store(createDefaultState(), { backend });

  assert.equal(await store.saveNow(), false);
  assert.equal(store.autosaveDisabled, true);
  assert.equal(store.quotaWarned, true);
  assert.equal(await store.saveNow(), false, "further saves are skipped once disabled");
  assert.equal(backend.writeCount(), 1);
});

test("a transient failure keeps autosave enabled and recovers", async (t) => {
  installDocumentShim(t);
  const backend = createMemoryBackend();
  backend.writeError = transientError();
  backend.failWrite = true;
  const store = new Store(createDefaultState(), { backend });

  assert.equal(await store.saveNow(), false);
  assert.equal(store.autosaveDisabled, false, "a transient error must not disable autosave");
  assert.equal(store.errorWarned, true);
  assert.ok(backend.calls.some(([action]) => action === "close"), "the backend should be recycled");

  backend.failWrite = false;
  assert.equal(await store.saveNow(), true, "the next save retries");
  assert.ok(backend.lastRecord());
});

test("clearAutosave removes the IndexedDB record and any legacy key", async (t) => {
  const legacy = installMemoryStorage(t, { initial: { [STORAGE_KEY]: "{}" } });
  const backend = createMemoryBackend();
  const store = new Store(createDefaultState(), { backend });
  await store.saveNow();
  assert.ok(backend.lastRecord());

  await store.clearAutosave();

  assert.equal(backend.lastRecord(), null);
  assert.equal(legacy.getItem(STORAGE_KEY), null);
});

/* --------------------------------------------------------------------------
   Large sessions and export compatibility
   -------------------------------------------------------------------------- */

test("a session with 50MB+ of assets saves and restores through the backend", async () => {
  const backend = createMemoryBackend();
  const store = new Store(createDefaultState(), { backend });
  const image = `data:image/png;base64,${"A".repeat(20 * 1024 * 1024)}`;
  store.state.tokens = [1, 2, 3].map((index) => ({
    id: `token_big${index}`,
    name: `Big ${index}`,
    type: "player",
    x: index,
    y: index,
    image,
  }));

  const totalAssetBytes = store.state.tokens.reduce((sum, token) => sum + token.image.length, 0);
  assert.ok(totalAssetBytes > 50 * 1024 * 1024, "the test session must exceed 50MB of assets");

  assert.equal(await store.saveNow(), true);
  await store.saveNow();

  const restored = await Store.restore({ backend, legacy: null });
  assert.equal(restored.state.tokens.length, 3);
  for (const token of restored.state.tokens) {
    assert.equal(token.image.length, image.length);
  }
});

test("a restored session exports and re-imports unchanged", async () => {
  const record = { key: AUTOSAVE_KEY, schemaVersion: 2, savedAt: RECORD_TS, state: v2State() };
  const backend = createMemoryBackend({ records: [record] });
  const restored = await Store.restore({ backend, legacy: null });

  const snapshot = createSessionSnapshot(restored.state);
  const reparsed = parseSessionJson(JSON.stringify(snapshot));

  assert.equal(snapshot.schemaVersion, SCHEMA_VERSION);
  assert.deepEqual(reparsed, restored.state);
});
