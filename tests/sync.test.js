/* Dual-window sync: player projection, asset caching, ordering, isolation. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import { addInventoryItem, addPlayer } from "../src/players.js";
import {
  PROTOCOL_VERSION,
  assetSignature,
  projectPlayerState,
  collectPlayerAssets,
  changedAssets,
  applyAssets,
  pruneAssets,
  hydratePlayerState,
  createSyncManager,
} from "../src/sync.js";
import { readFixture } from "./helpers/fixtures.js";
import { createChannelPair } from "./helpers/fake-channel.js";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function loadableState() {
  return normalizeState(readFixture("session-v1-full.json").state);
}

function stateWithUploadedMap() {
  const state = loadableState();
  state.map.source = {
    kind: "data",
    key: null,
    src: null,
    dataUrl: "data:image/png;base64,AAAAUPLOADED",
    name: "Uploaded map",
  };
  return state;
}

/* --------------------------------------------------------------------------
   Projection
   -------------------------------------------------------------------------- */

test("hidden monsters, GM notes, and their combat entries never reach a player", () => {
  const source = loadableState();
  const projected = projectPlayerState(source);

  assert.deepEqual(source.tokens.map((token) => token.name), ["Aria", "Ghoul"]);
  assert.deepEqual(projected.tokens.map((token) => token.name), ["Aria"]);
  assert.equal(projected.tokens[0].image, "", "heavy images are stripped for the asset channel");

  assert.equal(projected.map.notes.items.length, 1);
  assert.equal(projected.map.notes.items[0].text, "The water is scalding. Do not swim.");
  assert.ok(!JSON.stringify(projected).includes("Secret door behind the third pillar"));

  assert.deepEqual(projected.combat.items.map((item) => item.name), ["Aria"]);
  assert.equal(projected.combat.items[0].notes, "", "combat notes are GM-only");

  assert.ok(!JSON.stringify(projected).toLowerCase().includes("ghoul"));
  assert.equal(projected.combat.log.length, 1, "the log line naming a hidden monster is dropped");
  assert.match(projected.combat.log[0].text, /party wins initiative/);
});

function stateWithPlayers() {
  const state = loadableState();
  const hero = addPlayer(state, {
    name: "Aria",
    playerName: "Alex",
    className: "Fighter",
    race: "Human",
    level: 3,
    xp: 4850,
    ac: 16,
    hp: 8,
    tokenId: "token_hero01",
    abilities: { dex: 16 },
    traits: ["Infravision"],
    notes: "GM-only player secret",
    languages: ["Common"],
    movement: { baseExploration: 120 },
  });
  hero.statusEffects = ["Blessed"];
  hero.spellSlots = { "1": 2 };
  addInventoryItem(state, hero.id, {
    name: "Plate mail",
    weight: 500,
    qty: 1,
    notes: "Stored AAC 16",
    itemId: "plate-mail",
  });
  hero.inventory[0].gmOnlyItemField = "hidden item field";
  hero.gmOnlyPlayerField = "hidden player field";
  addPlayer(state, {
    name: "Hidden hero",
    playerName: "Sam",
    tokenId: "token_hidden02",
    notes: "GM-only hidden secret",
  });
  return { state, hero };
}

test("the player projection uses an explicit public allow-list", () => {
  const { state, hero } = stateWithPlayers();
  const projected = projectPlayerState(state);
  const aria = projected.players[0];

  assert.equal(aria.playerName, "Alex");
  assert.equal(aria.xp, 4850);
  assert.equal(aria.class, "Fighter");
  assert.equal(aria.race, "Human");
  assert.equal(aria.level, 3);
  assert.deepEqual(aria.traits, ["Infravision"]);
  assert.deepEqual(aria.statusEffects, ["Blessed"]);
  assert.deepEqual(aria.spellSlots, { 1: 2 });
  assert.deepEqual(aria.languages, ["Common"]);
  assert.deepEqual(aria.abilities, { str: 10, int: 10, wis: 10, dex: 16, con: 10, cha: 10 });
  assert.equal(aria.ac, 16, "stored base AAC is public");
  assert.equal(aria.effectiveAac, 18, "armoured DEX is applied in the projection");
  assert.equal(aria.usedCn, 500);
  assert.deepEqual(aria.movementRates, {
    bracket: "light",
    label: "Light",
    multiplier: 0.75,
    exploration: 90,
    combat: 30,
    overland: 18,
  });
  assert.deepEqual(aria.saves.death, { base: 14, mod: 0, applyWis: false });
  assert.deepEqual(aria.saves.wands, { base: 14, mod: 0, applyWis: true });
  assert.equal(aria.inventory[0].weight, 500);
  assert.equal(aria.inventory[0].notes, "Stored AAC 16");

  assert.equal("notes" in aria, false, "GM-only notes are omitted, not blanked");
  assert.equal("gmOnlyPlayerField" in aria, false, "unknown player fields are private by default");
  assert.equal("gmOnlyItemField" in aria.inventory[0], false, "unknown item fields are private by default");
  assert.equal(projected.players[1].tokenId, null, "a hidden token link is nulled");
  assert.equal(hero.notes, "GM-only player secret", "the source state is not mutated");

  const serialized = JSON.stringify(projected);
  assert.equal(serialized.includes("GM-only player secret"), false);
  assert.equal(serialized.includes("GM-only hidden secret"), false);
  assert.equal(serialized.includes("hidden player field"), false);
  assert.equal(serialized.includes("hidden item field"), false);
});

test("the player projection keeps what players need", () => {
  const projected = projectPlayerState(loadableState());

  assert.equal(projected.schemaVersion, 3);
  assert.equal(projected.meta.name, "Session 4 — The Boiling Lake");
  assert.equal(projected.timers.items.length, 3);
  assert.equal(projected.map.fog.ops.length, 3, "players need fog operations to render fog");
  assert.equal(projected.map.grid.enabled, true);
  assert.equal(projected.tokens[0].name, "Aria");
  assert.equal(projected.audio.enabled, false, "a player window never double-chimes");
  assert.equal(projected.audio.volume, 0);
});

test("projecting does not mutate the GM state", () => {
  const source = loadableState();
  const before = JSON.stringify({ ...source, tokens: source.tokens.map((t) => t.name) });
  const projected = projectPlayerState(source);

  projected.tokens[0].name = "Changed";
  projected.map.notes.items.length = 0;

  assert.equal(source.tokens[0].name, "Aria");
  assert.equal(source.map.notes.items.length, 2);
  assert.equal(source.audio.enabled, true);
  assert.equal(JSON.stringify({ ...source, tokens: source.tokens.map((t) => t.name) }), before);
});

/* --------------------------------------------------------------------------
   Assets
   -------------------------------------------------------------------------- */

test("asset signatures are stable and change with content", () => {
  const a = "data:image/png;base64,AAAA";
  const b = "data:image/png;base64,BBBB";
  assert.equal(assetSignature(a), assetSignature(a));
  assert.notEqual(assetSignature(a), assetSignature(b));
  assert.equal(assetSignature(""), null);
  assert.equal(assetSignature(null), null);
});

test("only visible assets are referenced", () => {
  const state = stateWithUploadedMap();
  const refs = collectPlayerAssets(state);

  assert.ok(refs.map);
  assert.equal(refs.tokens.length, 1, "the hidden Ghoul is not referenced");
  assert.equal(refs.tokens[0].id, "token_hero01");
  assert.equal(refs.overlay, assetSignature(state.map.overlay.dataUrl));
});

test("assets are sent once, then reused from the player cache", () => {
  const state = stateWithUploadedMap();
  const refs = collectPlayerAssets(state);

  const first = changedAssets(state, refs, null);
  assert.equal(first.map.dataUrl, state.map.source.dataUrl);
  assert.equal(first.tokens.length, 1);

  const second = changedAssets(state, refs, refs);
  assert.deepEqual(second, {}, "unchanged assets are not resent");

  const cache = new Map();
  applyAssets(cache, first);
  const projected = projectPlayerState(state);
  const hydrated = hydratePlayerState(projected, refs, cache);
  assert.equal(hydrated.map.source.dataUrl, state.map.source.dataUrl);
  assert.equal(hydrated.tokens[0].image, state.tokens[0].image);
});

test("stale cached assets are pruned", () => {
  const cache = new Map([["old", "data:image/png;base64,OLD"]]);
  applyAssets(cache, { overlay: { sig: "ov", dataUrl: "x" } });
  pruneAssets(cache, { map: null, overlay: "ov", tokens: [] });
  assert.equal(cache.has("old"), false);
  assert.equal(cache.has("ov"), true);
});

/* --------------------------------------------------------------------------
   Manager: GM -> player
   -------------------------------------------------------------------------- */

function createPair({ getSnapshot = null } = {}) {
  const pair = createChannelPair();
  const gm = createSyncManager({
    role: "gm",
    channelFactory: () => pair.a,
    sessionId: "gm-session",
    debounceMs: 5,
    getSnapshot,
  });
  const player = createSyncManager({
    role: "player",
    channelFactory: () => pair.b,
    sessionId: "player-session",
    debounceMs: 5,
  });
  return { pair, gm, player };
}

test("a GM snapshot reaches the player with assets hydrated", async () => {
  const state = stateWithUploadedMap();
  const viewport = { scale: 1.5, x: -20, y: -10 };
  const { gm, player } = createPair({ getSnapshot: () => ({ state, viewport }) });

  const received = [];
  player.onState((next, nextViewport) => received.push({ state: next, viewport: nextViewport }));

  gm.start();
  player.start();
  await delay(40);

  assert.ok(received.length >= 1);
  const last = received.at(-1);
  assert.equal(last.state.tokens.length, 1);
  assert.equal(last.state.tokens[0].image, state.tokens[0].image);
  assert.equal(last.state.map.source.dataUrl, state.map.source.dataUrl);
  assert.deepEqual(last.viewport, viewport);
  assert.equal(player.status, "connected");
});

test("later updates reuse cached assets", async () => {
  const state = stateWithUploadedMap();
  const viewport = { scale: 1, x: 0, y: 0 };
  const { gm, player } = createPair({ getSnapshot: () => ({ state, viewport }) });

  const received = [];
  player.onState((next) => received.push(next));
  gm.start();
  player.start();
  await delay(40);

  const next = structuredClone(state);
  next.meta.name = "Renamed table";
  gm.publish(next, { scale: 2, x: 5, y: 6 });
  await delay(40);

  const latest = received.at(-1);
  assert.equal(latest.meta.name, "Renamed table");
  assert.equal(latest.map.source.dataUrl, state.map.source.dataUrl, "the cached map is reused");
  assert.equal(latest.tokens[0].image, state.tokens[0].image, "the cached portrait is reused");
});

test("out-of-order and duplicate messages are ignored", async () => {
  const state = stateWithUploadedMap();
  const { pair, gm, player } = createPair({
    getSnapshot: () => ({ state, viewport: { scale: 1, x: 0, y: 0 } }),
  });

  const received = [];
  player.onState((next) => received.push(next.meta.name));
  gm.start();
  player.start();
  await delay(40);
  const countAfterFirst = received.length;
  assert.ok(countAfterFirst >= 1);

  const stale = {
    type: "state",
    protocol: PROTOCOL_VERSION,
    role: "gm",
    session: "gm-session",
    seq: 1,
    sentAt: 0,
    state: projectPlayerState(state),
    refs: collectPlayerAssets(state),
    assets: {},
    viewport: null,
  };
  pair.b.deliver(stale);
  await delay(10);
  assert.equal(received.length, countAfterFirst, "an older sequence must not repaint the player");
});

test("a player never publishes and the GM ignores player messages", async () => {
  const state = stateWithUploadedMap();
  const { pair, gm, player } = createPair({ getSnapshot: () => ({ state, viewport: null }) });
  let gmStateCalls = 0;
  gm.onState(() => { gmStateCalls += 1; });

  player.start();
  await delay(10);
  player.publish(state, null);
  const forged = {
    type: "state", protocol: PROTOCOL_VERSION, role: "player", session: "player-session",
    seq: 99, sentAt: 0, state: projectPlayerState(state), refs: collectPlayerAssets(state), assets: {}, viewport: null,
  };
  pair.a.deliver(forged);
  await delay(20);

  assert.equal(gmStateCalls, 0);
  assert.equal(player.supported, true);
});

test("an unsupported browser degrades without throwing", () => {
  const manager = createSyncManager({ role: "player", channelFactory: () => null });
  const statuses = [];
  manager.onStatus((status) => statuses.push(status));
  manager.start();
  assert.equal(manager.supported, false);
  assert.equal(manager.status, "unsupported");
  assert.deepEqual(statuses, ["unsupported"]);
  manager.stop();
});

test("stopping both ends is safe", async () => {
  const { gm, player } = createPair({
    getSnapshot: () => ({ state: stateWithUploadedMap(), viewport: null }),
  });
  gm.start();
  player.start();
  await delay(20);
  player.stop();
  gm.publish(stateWithUploadedMap(), null);
  await delay(20);
  gm.stop();
  assert.equal(gm.status, "idle");
});
