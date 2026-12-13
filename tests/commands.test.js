/* Command bar: parser, aliases, autocomplete, handlers, log, persistence. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import {
  EXAMINE_SQUARES,
  LIGHT_ITEMS,
  RECIPES,
  SPELLS,
  VERB_ALIASES,
  createCommandContext,
  findInventoryItem,
  listMapItems,
  parseCommand,
  runCommand,
  suggestTargets,
} from "../src/commands.js";
import { createSessionSnapshot, parseSessionJson } from "../src/session.js";
import { usedCn } from "../src/osr-rules.js";

function gameState() {
  return normalizeState({
    map: {
      grid: { size: 40 },
      notes: {
        items: [
          {
            id: "note_torch", x: 120, y: 100, text: "A burning torch", showToPlayers: true,
            item: { itemId: "torch", name: "Torch", description: "A burning brand.", isTakeable: true, onUseEffect: "light", weight: 100 },
          },
          { id: "note_statue", x: 500, y: 500, text: "A stone statue", showToPlayers: true },
          { id: "note_secret", x: 110, y: 110, text: "A secret cache", showToPlayers: false },
          {
            id: "note_door", x: 130, y: 100, text: "An oak door", showToPlayers: true,
            item: { itemId: "door", name: "Oak Door", description: "Barred from the far side." },
          },
          {
            id: "note_anvil", x: 120, y: 100, text: "A heavy anvil", showToPlayers: true,
            item: { itemId: "anvil", name: "Anvil", description: "Barely liftable.", isTakeable: true, weight: 500 },
          },
        ],
      },
    },
    tokens: [{ id: "token_aria", name: "Aria", type: "player", x: 100, y: 100, r: 40 }],
    players: [{
      id: "player_aria", name: "Aria", tokenId: "token_aria",
      hp: { current: 8, max: 8 },
      spellSlots: { "1": 2 },
      inventory: [
        { id: "item_pole", name: "Pole", itemId: "pole", weight: 100, qty: 1, combinesWith: ["hook"] },
        { id: "item_hook", name: "Hook", itemId: "hook", weight: 100, qty: 1, combinesWith: ["pole"] },
        { id: "item_key", name: "Iron Key", itemId: "key", weight: 0, qty: 1, onUseEffect: "unlock" },
        { id: "item_pole2", name: "Spare Pole", itemId: "pole", weight: 100, qty: 1 },
      ],
    }],
  });
}

const PLAYER = "player_aria";
const run = (state, text, actingPlayerId = PLAYER) => runCommand(state, text, { actingPlayerId });
const playerOf = (state) => state.players[0];
const encumbranceUsed = (state) => usedCn(playerOf(state).inventory);

/* --------------------------------------------------------------------------
   Parsing
   -------------------------------------------------------------------------- */

test("the six verbs and their aliases parse", () => {
  assert.equal(VERB_ALIASES.x, "examine");
  assert.equal(VERB_ALIASES.get, "pickup");
  assert.equal(VERB_ALIASES.invoke, "cast");
  assert.deepEqual(parseCommand("examine torch"), {
    ok: true, verb: "examine", alias: "examine", target: "torch", secondary: null, raw: "examine torch",
  });
  assert.equal(parseCommand("X TORCH").verb, "examine");
  assert.equal(parseCommand("take the torch").target, "torch");
  assert.equal(parseCommand("cast Light").verb, "cast");
});

test("combine and use split their targets", () => {
  assert.equal(parseCommand("combine pole with hook").secondary, "hook");
  assert.equal(parseCommand("combine pole + hook").secondary, "hook");
  assert.equal(parseCommand("craft pole and hook").secondary, "hook");
  assert.equal(parseCommand("use key on door").target, "key");
  assert.equal(parseCommand("use key on door").secondary, "door");
  assert.equal(parseCommand("use torch").secondary, null);
});

test("bad input is rejected with a helpful message", () => {
  assert.match(parseCommand("").error, /Type a command/);
  assert.match(parseCommand("dance").error, /Unknown command "dance"/);
  assert.match(parseCommand("look").error, /Examine what/);
  assert.match(parseCommand("combine pole").error, /two items/);
});

/* --------------------------------------------------------------------------
   Autocomplete and lookup
   -------------------------------------------------------------------------- */

test("target suggestions come from the pack and nearby visible objects", () => {
  const state = gameState();
  const names = suggestTargets(state, { actingPlayerId: PLAYER, prefix: "" });
  assert.ok(names.includes("Pole"));
  assert.ok(names.includes("Torch"));
  assert.ok(!names.includes("A secret cache"), "hidden pins are not suggested");
  assert.ok(!names.includes("A stone statue"), "out-of-range objects are not suggested");

  const filtered = suggestTargets(state, { actingPlayerId: PLAYER, prefix: "po" });
  assert.deepEqual(filtered, ["Pole", "Spare Pole"]);
});

test("casting suggests spells", () => {
  const state = gameState();
  const names = suggestTargets(state, { actingPlayerId: PLAYER, verb: "cast", prefix: "li" });
  assert.deepEqual(names, ["Light"]);
  assert.equal(SPELLS.light.level, 1);
});

test("map lookups respect hidden pins, range, and the GM view", () => {
  const state = gameState();
  const context = createCommandContext(state, PLAYER);
  assert.equal(context.token.id, "token_aria");
  const nearby = listMapItems(state, context).map((entry) => entry.name);
  assert.ok(nearby.includes("Torch"));
  assert.ok(!nearby.some((name) => /statue/i.test(name)), "too far away");
  assert.ok(!nearby.some((name) => /secret/i.test(name)), "GM-only pin");

  const gm = listMapItems(state, createCommandContext(state, null)).map((entry) => entry.name);
  assert.ok(gm.some((name) => /statue/i.test(name)));
  assert.ok(gm.some((name) => /secret/i.test(name)));
  assert.equal(EXAMINE_SQUARES, 6);
});

/* --------------------------------------------------------------------------
   examine
   -------------------------------------------------------------------------- */

test("examine reads carried items and nearby objects", () => {
  const state = gameState();
  assert.match(run(state, "examine pole").message, /Examined Pole/);
  assert.match(run(state, "examine torch").message, /A burning brand/);
  assert.match(run(state, "x door").message, /Barred from the far side/);
});

test("examine fails for unseen or out-of-range targets", () => {
  const state = gameState();
  assert.match(run(state, "examine statue").message, /no "statue" nearby/);
  assert.match(run(state, "examine secret cache").message, /no "secret cache" nearby/);
  assert.match(runCommand(state, "examine secret cache", { actingPlayerId: null }).message, /secret cache/);
});

/* --------------------------------------------------------------------------
   pickup and drop
   -------------------------------------------------------------------------- */

test("pickup respects isTakeable and moves the item into the pack", () => {
  const state = gameState();
  const before = state.map.notes.items.length;

  assert.equal(run(state, "pickup statue").ok, false);
  assert.equal(state.map.notes.items.length, before, "a rejected pickup changes nothing");

  const result = run(state, "pickup torch");
  assert.equal(result.ok, true);
  assert.match(result.message, /Picked up Torch/);
  assert.equal(state.map.notes.items.length, before - 1);
  const torch = findInventoryItem(playerOf(state), "torch");
  assert.ok(torch);
  assert.equal(torch.itemId, "torch");
  assert.equal(torch.weight, 100);
  assert.equal("slots" in torch, false);
});

test("pickup requires a player and a takeable item", () => {
  const state = gameState();
  assert.match(runCommand(state, "pickup torch", { actingPlayerId: null }).message, /Acting as a player/);
  const door = run(state, "pickup oak door");
  assert.equal(door.ok, false);
  assert.match(door.message, /cannot be picked up/);
});

test("pickup warns when the load bracket changes", () => {
  const state = gameState();
  const result = run(state, "pickup anvil");
  assert.equal(result.ok, true);
  assert.match(result.message, /Picked up Anvil/);
  assert.match(result.message, /Medium/);
  assert.match(result.message, /60'\/turn/);
  assert.equal(encumbranceUsed(state), 800);
});

test("drop also reports a load bracket change", () => {
  const state = gameState();
  playerOf(state).inventory.push({
    id: "item_chest", itemId: "chest", name: "Chest", qty: 1, weight: 1400,
    equipped: true, onUseEffect: null, combinesWith: [], notes: "",
  });
  const result = run(state, "drop chest");
  assert.equal(result.ok, true);
  assert.match(result.message, /Dropped Chest/);
  assert.match(result.message, /Unencumbered/);
  assert.equal(encumbranceUsed(state), 300);
});

test("a dropped item keeps its weight and returns to the pack with it", () => {
  const state = gameState();
  assert.equal(run(state, "drop pole").ok, true);
  const dropped = state.map.notes.items.find((note) => note.item?.itemId === "pole");
  assert.equal(dropped.item.weight, 100);
  assert.equal(run(state, "pickup pole").ok, true);
  const pole = findInventoryItem(playerOf(state), "pole");
  assert.equal(pole.weight, 100);
});

test("drop spawns a visible item pin at the acting token", () => {
  const state = gameState();
  const result = run(state, "drop pole");
  assert.equal(result.ok, true);
  assert.match(result.message, /Dropped Pole/);

  const dropped = state.map.notes.items.find((note) => note.item?.itemId === "pole");
  assert.ok(dropped);
  assert.equal(dropped.x, 100);
  assert.equal(dropped.y, 100);
  assert.equal(dropped.showToPlayers, true);
  assert.equal(dropped.item.isTakeable, true);
  assert.equal(dropped.item.weight, 100);
  assert.equal(playerOf(state).inventory.some((item) => item.id === "item_pole"), false);
  assert.equal(playerOf(state).inventory.some((item) => item.id === "item_pole2"), true,
    "the second pole stays in the pack");
});

test("drop needs a linked token", () => {
  const state = gameState();
  playerOf(state).tokenId = null;
  const result = run(state, "drop pole");
  assert.equal(result.ok, false);
  assert.match(result.message, /linked token/);
});

/* --------------------------------------------------------------------------
   combine
   -------------------------------------------------------------------------- */

test("combine follows the recipe table and consumes both inputs", () => {
  const state = gameState();
  const result = run(state, "combine pole with hook");
  assert.equal(result.ok, true);
  assert.match(result.message, /Grappling Hook/);

  const inventory = playerOf(state).inventory;
  assert.equal(inventory.some((item) => item.id === "item_pole"), false);
  assert.equal(inventory.some((item) => item.id === "item_hook"), false);
  const hook = inventory.find((item) => item.itemId === "grappling-hook");
  assert.ok(hook);
  assert.equal(RECIPES[0].output.name, "Grappling Hook");
});

test("combine rejects missing items and unknown recipes", () => {
  const state = gameState();
  assert.equal(run(state, "combine pole with torch").ok, false);
  assert.equal(run(state, "combine pole with key").ok, false);
  assert.equal(run(state, "combine spare pole with pole").ok, false);
});

/* --------------------------------------------------------------------------
   cast
   -------------------------------------------------------------------------- */

test("cast consumes a spell slot and starts the matching timer", () => {
  const state = gameState();
  const result = run(state, "cast light");
  assert.equal(result.ok, true);
  assert.equal(playerOf(state).spellSlots["1"], 1);
  const timer = state.timers.items.at(-1);
  assert.equal(timer.label, "Light");
  assert.equal(timer.durationSec, 3600);
  assert.equal(timer.running, true);
});

test("cast fails without slots, for unknown spells, and without a player", () => {
  const state = gameState();
  run(state, "cast light");
  run(state, "cast detect magic");
  const third = run(state, "cast light");
  assert.equal(third.ok, false);
  assert.match(third.message, /no level 1 spell slots left/);

  assert.match(run(state, "cast fireball").message, /Unknown spell/);
  assert.match(runCommand(state, "cast light", { actingPlayerId: null }).message, /Acting as a player/);
});

/* --------------------------------------------------------------------------
   use
   -------------------------------------------------------------------------- */

test("using a light source starts a timer and consumes it", () => {
  const state = gameState();
  run(state, "pickup torch");
  const result = run(state, "use torch");
  assert.equal(result.ok, true);
  assert.match(result.message, /60-minute timer/);
  assert.equal(LIGHT_ITEMS.torch, 3600);
  assert.equal(findInventoryItem(playerOf(state), "torch"), null);
  const timer = state.timers.items.at(-1);
  assert.equal(timer.label, "Torch");
  assert.equal(timer.category, "light");
});

test("using a key on a pin unlocks it", () => {
  const state = gameState();
  const result = run(state, "use iron key on oak door");
  assert.equal(result.ok, true);
  assert.match(result.message, /unlocks Oak Door/);
  const door = state.map.notes.items.find((note) => note.item?.itemId === "door");
  assert.equal(door.item.unlocked, true);
  assert.ok(findInventoryItem(playerOf(state), "iron key"), "keys are not consumed");
});

test("use rejects targetless effects and useless items", () => {
  const state = gameState();
  assert.match(run(state, "use iron key").message, /on what/);
  assert.match(run(state, "use pole").message, /no obvious use/);
  run(state, "pickup torch");
  assert.match(run(state, "use torch on statue").message, /no "statue" nearby/);
});

/* --------------------------------------------------------------------------
   Logging and persistence
   -------------------------------------------------------------------------- */

test("every command is logged with an actor and outcome", () => {
  const state = gameState();
  run(state, "examine torch");
  run(state, "pickup oak door");

  const [first, second] = state.commands.log;
  assert.equal(first.actor, "Aria");
  assert.equal(first.ok, true);
  assert.match(first.text, /A burning brand/);
  assert.equal(second.ok, false);
  assert.match(second.text, /cannot be picked up/);

  runCommand(state, "dance", { actingPlayerId: null });
  assert.equal(state.commands.log.at(-1).actor, "GM");
  assert.equal(state.commands.log.at(-1).ok, false);
});

test("the action log is capped at 100 entries", () => {
  const state = gameState();
  for (let index = 0; index < 105; index += 1) run(state, "examine nowhere");
  assert.equal(state.commands.log.length, 100);
});

test("command log and interactive metadata survive export", () => {
  const state = gameState();
  run(state, "pickup torch");
  run(state, "examine pole");

  const reparsed = parseSessionJson(JSON.stringify(createSessionSnapshot(state)));
  assert.equal(reparsed.commands.log.length, 2);
  assert.equal(reparsed.commands.log[0].actor, "Aria");
  const torch = findInventoryItem(reparsed.players[0], "torch");
  assert.ok(torch);
  assert.equal(torch.itemId, "torch");
  assert.equal(torch.onUseEffect, "light");
  assert.equal(reparsed.map.notes.items.find((note) => note.item?.itemId === "door").item.isTakeable, false);
});
