/* Discord installation settings and user-to-character mapping. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import { createSessionSnapshot } from "../src/session.js";
import {
  DEFAULT_BRIDGE_URL,
  SETTINGS_KEY,
  SETTINGS_VERSION,
  cleanBridgeUrl,
  cleanDiscordUserId,
  createDefaultSettings,
  createSettingsStore,
  readSettings,
  recordRecentUser,
  sanitizeSettings,
  writeSettings,
} from "../src/discord/settings.js";
import {
  UNMAPPED_MESSAGE,
  bindUser,
  resolveActingPlayer,
  resolveBinding,
  unbindPlayer,
  unbindUser,
  validateBindings,
} from "../src/discord/mapping.js";
import { executeMessage } from "../src/discord/message-runner.js";
import { createConversationMemory } from "../src/discord/conversation.js";

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
    dump() { return Object.fromEntries(data); },
  };
}

function partyState() {
  return normalizeState({
    players: [
      { id: "player_aria", name: "Aria", playerName: "Alex" },
      { id: "player_bram", name: "Bram" },
    ],
  });
}

/* --------------------------------------------------------------------------
   Settings persistence and sanitization
   -------------------------------------------------------------------------- */

test("defaults are disabled, local, and versioned", () => {
  const settings = createDefaultSettings();
  assert.equal(settings.version, SETTINGS_VERSION);
  assert.equal(settings.enabled, false);
  assert.equal(settings.aiEnabled, false);
  assert.equal(settings.bridgeUrl, DEFAULT_BRIDGE_URL);
  assert.equal(settings.pairingToken, "");
  assert.deepEqual(settings.bindings, []);
  assert.deepEqual(settings.recentUsers, []);
  assert.equal(readSettings(null).bridgeUrl, DEFAULT_BRIDGE_URL);
});

test("settings round-trip through an injected storage and reload", () => {
  const storage = memoryStorage();
  const settings = createDefaultSettings();
  settings.enabled = true;
  settings.aiEnabled = true;
  settings.bridgeUrl = "http://127.0.0.1:9000/";
  settings.pairingToken = " token-123 ";
  settings.bindings = [{ discordUserId: "123456789012345678", discordLabel: "Alex", playerId: "player_aria" }];
  settings.recentUsers = [{ discordUserId: "123456789012345678", discordLabel: "Alex", seenAt: "2026-12-14T20:00:00.000Z" }];
  writeSettings(settings, storage);

  const raw = JSON.parse(storage.getItem(SETTINGS_KEY));
  assert.equal(raw.version, 1);
  const reloaded = readSettings(storage);
  assert.equal(reloaded.enabled, true);
  assert.equal(reloaded.aiEnabled, true);
  assert.equal(reloaded.bridgeUrl, "http://127.0.0.1:9000");
  assert.equal(reloaded.pairingToken, "token-123");
  assert.equal(reloaded.bindings[0].playerId, "player_aria");
  assert.equal(reloaded.recentUsers[0].discordLabel, "Alex");
});

test("hostile or oversized persisted settings are sanitized", () => {
  const raw = {
    version: 99,
    enabled: "yes",
    aiEnabled: "yes",
    bridgeUrl: "javascript:alert(1)",
    pairingToken: "x".repeat(1000),
    bindings: [
      { discordUserId: "1".repeat(1000), playerId: "player_aria", discordLabel: "x".repeat(500) },
      { discordUserId: "123", playerId: "player_aria", discordLabel: "dup-user" },
      { discordUserId: "456", playerId: "player_aria", discordLabel: "dup-player" },
      { discordUserId: "not-a-number", playerId: "player_aria" },
      { discordUserId: "789", playerId: "bad player id" },
      { discordUserId: "789", playerId: "player_bram", discordLabel: "ok" },
      null,
    ],
    recentUsers: Array.from({ length: 40 }, (_, index) => ({
      discordUserId: String(100 + index),
      discordLabel: `User ${index}`,
      seenAt: "2026-12-14T20:00:00.000Z",
    })).concat([
      { discordUserId: "123", discordLabel: "Dup", seenAt: "bad" },
      { discordUserId: "999", discordLabel: "Bad", seenAt: "nonsense" },
    ]),
  };
  const clean = sanitizeSettings(raw);
  assert.equal(clean.version, 1);
  assert.equal(clean.enabled, false);
  assert.equal(clean.aiEnabled, false);
  assert.equal(clean.bridgeUrl, DEFAULT_BRIDGE_URL);
  assert.equal(clean.pairingToken.length, 200);
  assert.deepEqual(clean.bindings, [
    { discordUserId: "123", discordLabel: "dup-user", playerId: "player_aria" },
    { discordUserId: "789", discordLabel: "ok", playerId: "player_bram" },
  ]);
  assert.equal(clean.recentUsers.length, 20);
  assert.equal(clean.recentUsers[0].discordUserId, "100");
  assert.equal(clean.recentUsers[19].discordUserId, "119");
  assert.equal(clean.email, undefined);

  assert.equal(cleanDiscordUserId("123456789012345678"), "123456789012345678");
  assert.equal(cleanDiscordUserId("not-a-number"), "");
  assert.equal(cleanBridgeUrl("https://user:pass@example.com"), DEFAULT_BRIDGE_URL);
  assert.equal(cleanBridgeUrl("http://127.0.0.1:8137/"), "http://127.0.0.1:8137");
});

test("invalid JSON and wrong shapes fall back to defaults", () => {
  const storage = memoryStorage({ [SETTINGS_KEY]: "{not json" });
  assert.deepEqual(readSettings(storage), createDefaultSettings());
  assert.deepEqual(readSettings({ getItem: () => "[]" }), createDefaultSettings());
});

test("the settings store persists updates, notifies subscribers, and resets", () => {
  const storage = memoryStorage();
  const store = createSettingsStore({ storage });
  const seen = [];
  const unsubscribe = store.subscribe((settings) => seen.push(settings.enabled));
  store.update((draft) => {
    draft.enabled = true;
    draft.pairingToken = "abc";
    return draft;
  });
  assert.equal(store.current.enabled, true);
  assert.equal(store.current.pairingToken, "abc");
  assert.deepEqual(seen, [true]);
  assert.equal(readSettings(storage).pairingToken, "abc");

  unsubscribe();
  store.reset();
  assert.equal(store.current.enabled, false);
  assert.equal(store.current.pairingToken, "");
  assert.deepEqual(seen, [true]);
});

test("recent Discord users are deduplicated, newest first, capped at twenty", () => {
  const settings = createDefaultSettings();
  for (let index = 0; index < 25; index += 1) {
    recordRecentUser(settings, { discordUserId: String(100 + index), discordLabel: `U${index}`, seenAt: "2026-12-14T20:00:00.000Z" });
  }
  assert.equal(settings.recentUsers.length, 20);
  assert.equal(settings.recentUsers[0].discordUserId, "124");
  assert.equal(recordRecentUser(settings, { discordUserId: "123", discordLabel: "Updated" }), true);
  assert.equal(settings.recentUsers[0].discordUserId, "123");
  assert.equal(settings.recentUsers.length, 20);
});

/* --------------------------------------------------------------------------
   Mapping rules
   -------------------------------------------------------------------------- */

test("bind, resolve, and unbind enforce one-to-one mapping", () => {
  const settings = createDefaultSettings();
  const bound = bindUser(settings, "123", "player_aria", { discordLabel: "Alex" });
  assert.equal(bound.ok, true);
  assert.deepEqual(resolveBinding(settings, "123"), {
    discordUserId: "123", discordLabel: "Alex", playerId: "player_aria",
  });

  const duplicateUser = bindUser(settings, "123", "player_bram");
  assert.equal(duplicateUser.ok, false);
  assert.equal(duplicateUser.reason, "user-bound");
  assert.equal(settings.bindings.length, 1);

  const duplicatePlayer = bindUser(settings, "456", "player_aria");
  assert.equal(duplicatePlayer.ok, false);
  assert.equal(duplicatePlayer.reason, "player-bound");
  assert.equal(settings.bindings.length, 1);

  assert.equal(bindUser(settings, "not-an-id", "player_aria").ok, false);
  assert.equal(bindUser(settings, "456", "bad player").ok, false);
  assert.equal(unbindUser(settings, "123"), true);
  assert.equal(unbindUser(settings, "123"), false);
  assert.equal(resolveBinding(settings, "123"), null);
  assert.equal(bindUser(settings, "456", "player_aria", { discordLabel: "Sam" }).ok, true);
});

test("unbindPlayer and validateBindings flag deleted characters", () => {
  const state = partyState();
  const settings = createDefaultSettings();
  bindUser(settings, "123", "player_aria", { discordLabel: "Alex" });
  bindUser(settings, "456", "player_bram", { discordLabel: "Sam" });
  assert.equal(unbindPlayer(settings, "player_bram"), true);
  assert.equal(settings.bindings.length, 1);

  settings.bindings.push({ discordUserId: "999", discordLabel: "Ghost", playerId: "player_missing" });
  const checked = validateBindings(settings, state.players);
  assert.deepEqual(checked.map((entry) => [entry.discordUserId, entry.valid]), [
    ["123", true],
    ["999", false],
  ]);
});

test("resolveActingPlayer handles mapped, unmapped, and stale bindings", () => {
  const state = partyState();
  const settings = createDefaultSettings();
  bindUser(settings, "123", "player_aria", { discordLabel: "Alex" });

  const mapped = resolveActingPlayer(settings, state.players, "123");
  assert.equal(mapped.ok, true);
  assert.equal(mapped.player.id, "player_aria");

  const unmapped = resolveActingPlayer(settings, state.players, "555");
  assert.equal(unmapped.ok, false);
  assert.equal(unmapped.status, "unmapped");
  assert.equal(unmapped.message, UNMAPPED_MESSAGE);

  state.players = state.players.filter((player) => player.id !== "player_aria");
  const stale = resolveActingPlayer(settings, state.players, "123");
  assert.equal(stale.ok, false);
  assert.equal(stale.status, "invalid-binding");
});

test("a mapped user can act through the runner, while unmapped users cannot", () => {
  const state = normalizeState({ players: [{ id: "player_aria", name: "Aria" }] });
  const settings = createDefaultSettings();
  bindUser(settings, "123", "player_aria");
  const mapped = resolveActingPlayer(settings, state.players, "123");
  const result = executeMessage(state, "i", {
    actingPlayerId: mapped.player.id,
    memory: createConversationMemory(),
    conversationKey: "123",
  });
  assert.equal(result.ok, true);
  assert.match(result.message, /Load 0 \/ 1600 cn/);
  assert.equal(result.results[0].actor, "Aria");

  const before = JSON.stringify(state.players);
  const unmapped = resolveActingPlayer(settings, state.players, "999");
  assert.equal(unmapped.ok, false);
  assert.equal(JSON.stringify(state.players), before);
});

/* --------------------------------------------------------------------------
   Persistence and export isolation
   -------------------------------------------------------------------------- */

test("bindings survive a store reload without entering the session snapshot", () => {
  const storage = memoryStorage();
  const first = createSettingsStore({ storage });
  first.update((draft) => {
    draft.enabled = true;
    draft.pairingToken = "TOPSECRET-TOKEN";
    bindUser(draft, "123456789012345678", "player_aria", { discordLabel: "Alex" });
    recordRecentUser(draft, { discordUserId: "123456789012345678", discordLabel: "Alex" });
    return draft;
  });

  const second = createSettingsStore({ storage });
  assert.equal(second.current.pairingToken, "TOPSECRET-TOKEN");
  assert.equal(resolveBinding(second.current, "123456789012345678").playerId, "player_aria");

  const state = partyState();
  const snapshot = JSON.stringify(createSessionSnapshot(state));
  assert.equal(snapshot.includes("TOPSECRET-TOKEN"), false);
  assert.equal(snapshot.includes("123456789012345678"), false);
  assert.equal(snapshot.includes("pairingToken"), false);
  assert.equal(snapshot.includes("discordUserId"), false);
  assert.equal(snapshot.includes("recentUsers"), false);
  assert.equal(snapshot.includes("\"bindings\""), false);
});
