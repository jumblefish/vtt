/* Player records: encumbrance, management, conditions, inventory, token sync. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import {
  addCondition,
  addInventoryItem,
  addPlayer,
  createPlayerRecord,
  encumbrance,
  linkPlayerToken,
  removeCondition,
  removeInventoryItem,
  removePlayer,
  setPlayerHp,
  syncPlayerFromToken,
  syncPlayerToLinks,
  updatePlayer,
  usedSlots,
} from "../src/players.js";
import { createSessionSnapshot, parseSessionJson } from "../src/session.js";
import { readFixture } from "./helpers/fixtures.js";

function baseState() {
  return normalizeState(readFixture("session-v1-full.json").state);
}

function addAria(state) {
  return addPlayer(state, { name: "Aria", ac: "12", hp: 8, maxSlots: 10, tokenId: "token_hero01" });
}

/* --------------------------------------------------------------------------
   Encumbrance
   -------------------------------------------------------------------------- */

test("used slots count slot size times quantity", () => {
  const player = {
    inventory: [
      { id: "a", name: "Rope", slots: 2, qty: 3 },
      { id: "b", name: "Chalk", slots: 0.5, qty: 2 },
      { id: "c", name: "Coin", slots: 0, qty: 900 },
    ],
  };
  assert.equal(usedSlots(player), 7);
  assert.equal(usedSlots({}), 0);
});

test("encumbrance crosses thresholds at capacity and one and a half times it", () => {
  const player = { maxSlots: 10, inventory: [{ id: "a", name: "Rope", slots: 7, qty: 1 }] };
  assert.deepEqual(encumbrance(player), { used: 7, max: 10, ratio: 0.7, encumbered: false, overloaded: false });

  player.inventory[0].slots = 11;
  assert.equal(encumbrance(player).encumbered, true);
  assert.equal(encumbrance(player).overloaded, false);

  player.inventory[0].slots = 16;
  assert.equal(encumbrance(player).overloaded, true);
  assert.equal(encumbrance({ maxSlots: 0, inventory: [] }).max, 10, "an invalid capacity falls back");
});

/* --------------------------------------------------------------------------
   Records
   -------------------------------------------------------------------------- */

test("a new player gets documented defaults", () => {
  const player = createPlayerRecord();
  assert.match(player.id, /^player_/);
  assert.equal(player.name, "Adventurer");
  assert.deepEqual(player.hp, { current: 10, max: 10 });
  assert.equal(player.ac, "");
  assert.equal(player.maxSlots, 10);
  assert.deepEqual(player.statusEffects, []);
  assert.deepEqual(player.inventory, []);
  assert.deepEqual(player.spellSlots, {});
});

test("players can be added, updated, and removed", () => {
  const state = baseState();
  const player = addAria(state);
  assert.equal(state.players.length, 1);

  updatePlayer(state, player.id, { name: "  Aria the Bold  ", ac: "13", maxSlots: 0 });
  assert.equal(player.name, "Aria the Bold");
  assert.equal(player.ac, "13");
  assert.equal(player.maxSlots, 1, "capacity floors at one");

  setPlayerHp(state, player.id, { current: 99 });
  assert.deepEqual(player.hp, { current: 8, max: 8 }, "current HP clamps to max");

  assert.equal(linkPlayerToken(state, player.id, "token_missing"), null);
  assert.equal(player.tokenId, null);
  assert.equal(linkPlayerToken(state, player.id, "token_hero01").tokenId, "token_hero01");

  assert.equal(removePlayer(state, player.id), true);
  assert.equal(state.players.length, 0);
  assert.equal(removePlayer(state, "player_missing"), false);
});

/* --------------------------------------------------------------------------
   Conditions and inventory
   -------------------------------------------------------------------------- */

test("conditions are cleaned, deduplicated, capped, and removable", () => {
  const state = baseState();
  const player = addAria(state);

  assert.equal(addCondition(state, player.id, "  Poisoned  "), true);
  assert.deepEqual(player.statusEffects, ["Poisoned"]);
  assert.equal(addCondition(state, player.id, "Poisoned"), false, "duplicates are ignored");
  assert.equal(addCondition(state, player.id, "   "), false);

  for (let index = 0; index < 25; index += 1) addCondition(state, player.id, `Condition ${index}`);
  assert.equal(player.statusEffects.length, 20);

  assert.equal(removeCondition(state, player.id, "Poisoned"), true);
  assert.equal(removeCondition(state, player.id, "Poisoned"), false);
});

test("inventory items require a name and clamp their numbers", () => {
  const state = baseState();
  const player = addAria(state);

  assert.equal(addInventoryItem(state, player.id, { name: "   " }), null);
  const rope = addInventoryItem(state, player.id, { name: "Rope (50 ft)", slots: 1, qty: 2, description: "Hemp." });
  assert.ok(rope);
  assert.equal(rope.name, "Rope (50 ft)");
  assert.equal(rope.slots, 1);
  assert.equal(rope.qty, 2);
  assert.match(rope.id, /^item_/);

  const overload = addInventoryItem(state, player.id, { name: "Anvil", slots: 500, qty: 5000 });
  assert.equal(overload.slots, 100);
  assert.equal(overload.qty, 999);

  assert.equal(removeInventoryItem(state, player.id, rope.id), true);
  assert.equal(player.inventory.length, 1);
  assert.equal(removeInventoryItem(state, player.id, "item_missing"), false);
});

/* --------------------------------------------------------------------------
   Token and combat synchronisation
   -------------------------------------------------------------------------- */

test("player HP and conditions propagate to the linked token and combatant", () => {
  const state = baseState();
  const player = addAria(state);
  setPlayerHp(state, player.id, { current: 3, max: 8 });
  addCondition(state, player.id, "Poisoned");

  const result = syncPlayerToLinks(state, player);
  assert.deepEqual(result, { token: true, combat: true });

  const token = state.tokens.find((candidate) => candidate.id === "token_hero01");
  assert.deepEqual([token.hp, token.maxHp, token.defeated], [3, 8, false]);
  assert.deepEqual(token.statusEffects, ["Poisoned"]);

  const combatant = state.combat.items.find((item) => item.tokenId === "token_hero01");
  assert.deepEqual([combatant.hp, combatant.maxHp, combatant.defeated], [3, 8, false]);
  assert.deepEqual(combatant.statusEffects, ["Poisoned"]);
  assert.equal(combatant.notes, "Torch in hand.", "combat notes are not touched");
});

test("dropping to zero HP marks the token and combatant defeated", () => {
  const state = baseState();
  const player = addAria(state);
  syncPlayerToLinks(state, player);
  setPlayerHp(state, player.id, { current: 0 });
  syncPlayerToLinks(state, player);

  const token = state.tokens.find((candidate) => candidate.id === "token_hero01");
  const combatant = state.combat.items.find((item) => item.tokenId === "token_hero01");
  assert.equal(token.defeated, true);
  assert.equal(combatant.defeated, true);
});

test("combatants without HP tracking still receive conditions", () => {
  const state = baseState();
  const player = addAria(state);
  state.combat.items.push({
    id: "combat_untracked", name: "Aria", side: "party", hp: null, maxHp: null,
    ac: "12", initiative: 0, initMod: 0, notes: "", tokenId: "token_hero01", defeated: false,
  });
  addCondition(state, player.id, "Blessed");
  syncPlayerToLinks(state, player);

  const untracked = state.combat.items.find((item) => item.id === "combat_untracked");
  assert.equal(untracked.maxHp, null);
  assert.equal(untracked.hp, null);
  assert.deepEqual(untracked.statusEffects, ["Blessed"]);
});

test("token HP pulled from the map updates the linked player only", () => {
  const state = baseState();
  const player = addAria(state);
  const token = state.tokens.find((candidate) => candidate.id === "token_hero01");
  token.hp = 5;

  assert.equal(syncPlayerFromToken(state, token), 1);
  assert.deepEqual(player.hp, { current: 5, max: 8 });

  const ghoul = state.tokens.find((candidate) => candidate.id === "token_hidden02");
  assert.equal(syncPlayerFromToken(state, ghoul), 0);
  assert.deepEqual(player.hp, { current: 5, max: 8 });
});

test("clearing token HP tracking leaves the player's HP alone", () => {
  const state = baseState();
  const player = addAria(state);
  const token = state.tokens.find((candidate) => candidate.id === "token_hero01");
  token.maxHp = null;
  token.hp = null;
  syncPlayerFromToken(state, token);
  assert.deepEqual(player.hp, { current: 8, max: 8 });
});

/* --------------------------------------------------------------------------
   Persistence and schema
   -------------------------------------------------------------------------- */

test("player records persist through export and re-import", () => {
  const state = baseState();
  const player = addAria(state);
  setPlayerHp(state, player.id, { current: 6, max: 8 });
  addCondition(state, player.id, "Darkvision");
  addInventoryItem(state, player.id, { name: "Torch", slots: 1, qty: 3 });
  syncPlayerToLinks(state, player);

  const snapshot = createSessionSnapshot(state);
  const reparsed = parseSessionJson(JSON.stringify(snapshot));

  assert.equal(reparsed.players.length, 1);
  const restored = reparsed.players[0];
  assert.equal(restored.name, "Aria");
  assert.deepEqual(restored.hp, { current: 6, max: 8 });
  assert.equal(restored.ac, "12");
  assert.equal(restored.maxSlots, 10);
  assert.deepEqual(restored.statusEffects, ["Darkvision"]);
  assert.equal(restored.inventory[0].name, "Torch");
  assert.equal(restored.inventory[0].qty, 3);
  assert.equal(restored.tokenId, "token_hero01");
  assert.deepEqual(reparsed.tokens.find((token) => token.id === "token_hero01").statusEffects, ["Darkvision"]);
});

test("normalisation clamps slot capacity and keeps token conditions", () => {
  const state = normalizeState({
    players: [{ name: "Aria", maxSlots: 500 }],
    tokens: [{ id: "token_a", x: 1, y: 1, statusEffects: ["Prone", "Prone", "Frightened"] }],
  });
  assert.equal(state.players[0].maxSlots, 99);
  assert.deepEqual(state.tokens[0].statusEffects, ["Prone", "Frightened"]);
});

test("a migrated v1 session accepts new player records", () => {
  const state = baseState();
  assert.deepEqual(state.players, []);
  const player = addAria(state);
  assert.equal(state.players[0], player);
  assert.equal(encumbrance(player).max, 10);
});
