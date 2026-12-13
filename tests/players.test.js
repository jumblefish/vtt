/* Player records: weight encumbrance, management, conditions, inventory, sync. */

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
  updateInventoryItem,
  updatePlayer,
} from "../src/players.js";
import { createSessionSnapshot, parseSessionJson } from "../src/session.js";
import { playerCombatDefaults } from "../src/combat.js";
import { readFixture } from "./helpers/fixtures.js";

function baseState() {
  return normalizeState(readFixture("session-v1-full.json").state);
}

function addAria(state) {
  return addPlayer(state, {
    name: "Aria",
    playerName: "Alex",
    className: "Fighter",
    race: "Human",
    level: 3,
    xp: 4850,
    ac: 12,
    hp: 8,
    tokenId: "token_hero01",
    abilities: { dex: 16 },
  });
}

/* --------------------------------------------------------------------------
   Encumbrance
   -------------------------------------------------------------------------- */

test("load is weight times quantity against 1600 cn", () => {
  const player = {
    inventory: [
      { id: "a", name: "Rope", weight: 100, qty: 3 },
      { id: "b", name: "Chalk", weight: 50, qty: 2 },
    ],
  };
  assert.deepEqual(encumbrance(player), {
    used: 400,
    max: 1600,
    ratio: 0.25,
    bracket: "unencumbered",
    label: "Unencumbered",
    multiplier: 1,
    encumbered: false,
    overloaded: false,
  });
  assert.equal(encumbrance({}).used, 0);
});

test("encumbrance crosses the light, heavy, and overload thresholds", () => {
  const light = encumbrance({ inventory: [{ weight: 500, qty: 1 }] });
  assert.equal(light.bracket, "light");
  assert.equal(light.encumbered, true);
  assert.equal(light.overloaded, false);

  const heavy = encumbrance({ inventory: [{ weight: 1600, qty: 1 }] });
  assert.equal(heavy.bracket, "heavy");
  assert.equal(heavy.multiplier, 0.25);

  const overloaded = encumbrance({ inventory: [{ weight: 1601, qty: 1 }] });
  assert.equal(overloaded.bracket, "overloaded");
  assert.equal(overloaded.overloaded, true);
  assert.equal(overloaded.multiplier, 0);
});

/* --------------------------------------------------------------------------
   Records
   -------------------------------------------------------------------------- */

test("a new player gets the v3 defaults", () => {
  const player = createPlayerRecord();
  assert.match(player.id, /^player_/);
  assert.equal(player.playerName, "");
  assert.equal(player.name, "Adventurer");
  assert.equal(player.class, "");
  assert.equal(player.race, "");
  assert.equal(player.level, 1);
  assert.equal(player.xp, 0);
  assert.equal(player.ac, 10);
  assert.deepEqual(player.hp, { current: 10, max: 10 });
  assert.deepEqual(player.statusEffects, []);
  assert.deepEqual(player.traits, []);
  assert.deepEqual(player.inventory, []);
  assert.deepEqual(player.spellSlots, {});
  assert.deepEqual(player.abilities, { str: 10, int: 10, wis: 10, dex: 10, con: 10, cha: 10 });
  assert.deepEqual(player.saves.death, { base: 14, mod: 0, applyWis: false });
  assert.deepEqual(player.saves.wands, { base: 14, mod: 0, applyWis: true });
  assert.deepEqual(player.movement, { baseExploration: 120 });
  assert.deepEqual(player.languages, ["Alignment", "Common"]);
  assert.equal(player.notes, "");
  assert.equal("maxSlots" in player, false);
});

test("players can be added, updated, and removed", () => {
  const state = baseState();
  const player = addAria(state);
  assert.equal(state.players.length, 1);
  assert.equal(player.class, "Fighter");
  assert.equal(player.abilities.dex, 16);

  updatePlayer(state, player.id, {
    name: "  Aria the Bold  ",
    playerName: " Alex ",
    ac: "13",
    level: 0,
    xp: -10,
    abilities: { dex: 99 },
    notes: "Secret.",
  });
  assert.equal(player.name, "Aria the Bold");
  assert.equal(player.playerName, "Alex");
  assert.equal(player.ac, 13);
  assert.equal(player.level, 1);
  assert.equal(player.xp, 0);
  assert.equal(player.abilities.dex, 18);
  assert.equal(player.notes, "Secret.");

  updatePlayer(state, player.id, {
    saves: {
      death: { base: 8, applyWis: true },
      wands: { base: 9, mod: 2, applyWis: false },
      breath: { base: 99 },
    },
    traits: ["Infravision", "Infravision"],
    languages: ["Common", "Dwarvish", "Common"],
  });
  assert.deepEqual(player.saves.death, { base: 8, mod: 0, applyWis: false });
  assert.deepEqual(player.saves.wands, { base: 9, mod: 2, applyWis: false });
  assert.deepEqual(player.saves.breath, { base: 20, mod: 0, applyWis: false });
  assert.deepEqual(player.traits, ["Infravision"]);
  assert.deepEqual(player.languages, ["Common", "Dwarvish"]);

  updatePlayer(state, player.id, { movement: { baseExploration: 90 } });
  assert.deepEqual(player.movement, { baseExploration: 90 });
  updatePlayer(state, player.id, { movement: { baseExploration: -5 } });
  assert.equal(player.movement.baseExploration, 0, "base movement never goes negative");

  updatePlayer(state, player.id, { ac: 99 });
  assert.equal(player.ac, 30, "base AAC caps at 30");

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

test("inventory items store weight and interactive metadata", () => {
  const state = baseState();
  const player = addAria(state);

  assert.equal(addInventoryItem(state, player.id, { name: "   " }), null);
  const rope = addInventoryItem(state, player.id, {
    name: "Rope (50 ft)",
    weight: 100,
    qty: 2,
    notes: "Hemp.",
    itemId: "rope",
    combinesWith: ["hook"],
    equipped: false,
  });
  assert.ok(rope);
  assert.equal(rope.name, "Rope (50 ft)");
  assert.equal(rope.weight, 100);
  assert.equal(rope.qty, 2);
  assert.equal(rope.notes, "Hemp.");
  assert.equal(rope.itemId, "rope");
  assert.deepEqual(rope.combinesWith, ["hook"]);
  assert.equal(rope.equipped, false);
  assert.equal("slots" in rope, false);
  assert.match(rope.id, /^item_/);

  const overload = addInventoryItem(state, player.id, { name: "Anvil", weight: 500_000, qty: 5000 });
  assert.equal(overload.weight, 100_000);
  assert.equal(overload.qty, 999);
  assert.equal(removeInventoryItem(state, player.id, overload.id), true);

  const edited = updateInventoryItem(state, player.id, rope.id, {
    name: "Rope (100 ft)",
    weight: 150,
    qty: 3,
    notes: "Longer hemp.",
    equipped: true,
  });
  assert.equal(edited.name, "Rope (100 ft)");
  assert.equal(edited.weight, 150);
  assert.equal(edited.qty, 3);
  assert.equal(edited.notes, "Longer hemp.");
  assert.equal(edited.equipped, true);
  assert.equal(edited.itemId, "rope", "interactive metadata is preserved");
  assert.deepEqual(edited.combinesWith, ["hook"]);
  assert.equal(encumbrance(player).used, 450);
  assert.equal(updateInventoryItem(state, player.id, "item_missing", { qty: 2 }), null);

  assert.equal(removeInventoryItem(state, player.id, rope.id), true);
  assert.equal(player.inventory.length, 0);
  assert.equal(removeInventoryItem(state, player.id, "item_missing"), false);
});

test("combat prefill uses effective AAC and DEX initiative", () => {
  const state = baseState();
  const player = addAria(state);
  player.ac = 16;
  player.abilities.dex = 16;
  assert.deepEqual(playerCombatDefaults(state, "token_hero01"), { ac: "18", initMod: "2" });
  assert.equal(player.ac, 16, "the stored base AAC is not rewritten");
  assert.equal(playerCombatDefaults(state, "token_missing"), null);
  assert.equal(playerCombatDefaults(state, null), null);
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
  updatePlayer(state, player.id, { traits: ["Infravision"], notes: "GM only." });
  addInventoryItem(state, player.id, { name: "Torch", weight: 100, qty: 3, notes: "Burns." });
  syncPlayerToLinks(state, player);

  const snapshot = createSessionSnapshot(state);
  const reparsed = parseSessionJson(JSON.stringify(snapshot));

  assert.equal(reparsed.players.length, 1);
  const restored = reparsed.players[0];
  assert.equal(restored.name, "Aria");
  assert.equal(restored.playerName, "Alex");
  assert.deepEqual(restored.hp, { current: 6, max: 8 });
  assert.equal(restored.ac, 12);
  assert.deepEqual(restored.traits, ["Infravision"]);
  assert.deepEqual(restored.statusEffects, ["Darkvision"]);
  assert.equal(restored.inventory[0].name, "Torch");
  assert.equal(restored.inventory[0].weight, 100);
  assert.equal(restored.inventory[0].notes, "Burns.");
  assert.equal(restored.tokenId, "token_hero01");
  assert.equal(restored.notes, "GM only.");
  assert.equal("maxSlots" in restored, false);
  assert.equal("slots" in restored.inventory[0], false);
  assert.deepEqual(reparsed.tokens.find((token) => token.id === "token_hero01").statusEffects, ["Darkvision"]);
});

test("normalisation clamps v3 fields and drops legacy slots", () => {
  const state = normalizeState({
    players: [{
      name: "Aria",
      maxSlots: 500,
      ac: 99,
      abilities: { dex: 1, str: 40 },
      statusEffects: ["Prone", "Prone"],
      traits: ["Infravision", "Infravision"],
      inventory: [{ name: "Rope", slots: 2, qty: 1 }],
    }],
    tokens: [{ id: "token_a", x: 1, y: 1, statusEffects: ["Prone", "Prone", "Frightened"] }],
  });
  const player = state.players[0];
  assert.equal("maxSlots" in player, false);
  assert.equal(player.ac, 30);
  assert.equal(player.abilities.dex, 3);
  assert.equal(player.abilities.str, 18);
  assert.deepEqual(player.statusEffects, ["Prone"]);
  assert.deepEqual(player.traits, ["Infravision"]);
  assert.equal(player.inventory[0].weight, 200);
  assert.equal("slots" in player.inventory[0], false);
  assert.deepEqual(state.tokens[0].statusEffects, ["Prone", "Frightened"]);
});

test("a migrated v1 session accepts new player records", () => {
  const state = baseState();
  assert.deepEqual(state.players, []);
  const player = addAria(state);
  assert.equal(state.players[0], player);
  assert.equal(encumbrance(player).max, 1600);
});
