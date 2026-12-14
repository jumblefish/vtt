/* Programmatic command adapter: parity, visibility, structured results, meta commands. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import { runCommand } from "../src/commands.js";
import {
  ALLOWED_VERBS,
  CORE_VERBS,
  executeIntent,
  executeText,
  listTextCommands,
} from "../src/discord/adapter.js";
import { META_VERBS as META_VERB_LIST } from "../src/discord/meta-commands.js";

const PLAYER = "player_aria";

function gameState() {
  return normalizeState({
    map: {
      grid: { size: 40 },
      notes: {
        items: [
          {
            id: "note_torch", x: 120, y: 100, text: "A burning torch", showToPlayers: true,
            item: {
              itemId: "torch", name: "Torch", description: "A burning brand.",
              isTakeable: true, onUseEffect: "light", weight: 100,
            },
          },
          { id: "note_statue", x: 500, y: 500, text: "A stone statue", showToPlayers: true },
          { id: "note_secret", x: 110, y: 110, text: "A secret cache", showToPlayers: false },
          {
            id: "note_door", x: 130, y: 100, text: "An oak door", showToPlayers: true,
            item: { itemId: "door", name: "Oak Door", description: "Barred from the far side." },
          },
        ],
      },
    },
    tokens: [
      { id: "token_aria", name: "Aria", type: "player", x: 100, y: 100, r: 40 },
      { id: "token_hidden", name: "Ghoul", type: "monster", x: 101, y: 101, r: 40, hidden: true },
    ],
    players: [{
      id: PLAYER,
      name: "Aria",
      playerName: "Alex",
      class: "Fighter",
      race: "Human",
      level: 3,
      xp: 4850,
      tokenId: "token_aria",
      hp: { current: 8, max: 8 },
      ac: 16,
      statusEffects: ["Blessed"],
      traits: ["Infravision"],
      abilities: { str: 12, int: 13, wis: 16, dex: 16, con: 14, cha: 10 },
      movement: { baseExploration: 90 },
      spellSlots: { "1": 2 },
      inventory: [
        { id: "item_pole", name: "Pole", itemId: "pole", weight: 100, qty: 1, combinesWith: ["hook"] },
        { id: "item_hook", name: "Hook", itemId: "hook", weight: 100, qty: 1, combinesWith: ["pole"] },
        { id: "item_key", name: "Iron Key", itemId: "key", weight: 0, qty: 1, onUseEffect: "unlock" },
        { id: "item_torch", name: "Spare Torch", itemId: "torch", weight: 100, qty: 2 },
      ],
    }],
  });
}

function snapshot(state) {
  return {
    notes: state.map.notes.items.map((note) => note.id),
    inventory: state.players[0].inventory.map((item) => [item.name, item.qty, item.weight, item.itemId]),
    log: state.commands.log.map((entry) => [entry.text, entry.actor, entry.ok]),
    timers: state.timers.items.length,
    spellSlots: { ...state.players[0].spellSlots },
  };
}

const runIntent = (state, intent, options = {}) => executeIntent(state, intent, {
  actingPlayerId: PLAYER, ...options,
});
const runText = (state, text, options = {}) => executeText(state, text, {
  actingPlayerId: PLAYER, ...options,
});

/* --------------------------------------------------------------------------
   Core command parity
   -------------------------------------------------------------------------- */

test("structured pickup matches the browser command bar state and log", () => {
  const viaAdapter = gameState();
  const viaBar = gameState();
  const result = runIntent(viaAdapter, { verb: "pickup", direct: "torch" }, {
    source: "discord", requestId: "req-1",
  });
  const barResult = runCommand(viaBar, "pickup torch", { actingPlayerId: PLAYER });

  assert.equal(result.ok, true);
  assert.equal(result.status, "ok");
  assert.equal(result.source, "discord");
  assert.equal(result.requestId, "req-1");
  assert.deepEqual(result.events, barResult.events);
  assert.equal(result.actor, "Aria");
  assert.deepEqual(snapshot(viaAdapter), snapshot(viaBar));
  assert.match(result.message, /Picked up Torch/);
});

test("all six core verbs execute through the adapter", () => {
  const pickup = gameState();
  assert.equal(runIntent(pickup, { verb: "pickup", direct: "torch" }).ok, true);

  const examine = gameState();
  assert.match(runIntent(examine, { verb: "examine", direct: "oak door" }).message, /Barred from the far side/);

  const dropped = gameState();
  assert.equal(runIntent(dropped, { verb: "drop", direct: "pole" }).ok, true);
  assert.ok(dropped.map.notes.items.some((note) => note.item?.itemId === "pole" && note.item.weight === 100));

  const combine = gameState();
  const combined = runIntent(combine, { verb: "combine", direct: "pole", indirect: "hook" });
  assert.equal(combined.ok, true);
  assert.match(combined.message, /Grappling Hook/);
  assert.ok(combine.players[0].inventory.some((item) => item.itemId === "grappling-hook"));

  const cast = gameState();
  const casted = runIntent(cast, { verb: "cast", direct: "light" });
  assert.equal(casted.ok, true);
  assert.equal(cast.players[0].spellSlots["1"], 1);
  assert.equal(cast.timers.items.at(-1).label, "Light");

  const use = gameState();
  const used = runIntent(use, { verb: "use", direct: "iron key", indirect: "oak door", preposition: "on" });
  assert.equal(used.ok, true);
  assert.equal(use.map.notes.items.find((note) => note.id === "note_door").item.unlocked, true);
});

test("legacy text execution routes through the same handlers", () => {
  const state = gameState();
  const result = runText(state, "take torch");
  assert.equal(result.ok, true);
  assert.equal(result.intent.verb, "pickup");
  assert.match(result.message, /Picked up Torch/);
  assert.equal(result.log.actor, "Aria");
});

/* --------------------------------------------------------------------------
   Visibility and privacy
   -------------------------------------------------------------------------- */

test("look lists player-visible nearby objects only", () => {
  const state = gameState();
  const result = runIntent(state, { verb: "look" });
  assert.equal(result.ok, true);
  assert.equal(result.status, "ok");
  assert.match(result.message, /Torch/);
  assert.match(result.message, /Oak Door/);
  assert.doesNotMatch(result.message, /Ghoul/);
  assert.doesNotMatch(result.message, /secret cache/i);
  assert.doesNotMatch(result.message, /Aria/);
  assert.equal(result.events.length, 0);
});

test("hidden and GM-only objects cannot be picked up or examined", () => {
  const state = gameState();
  const hiddenNote = runIntent(state, { verb: "pickup", direct: "secret cache" });
  assert.equal(hiddenNote.ok, false);
  assert.equal(hiddenNote.status, "not-here");

  const hiddenToken = runIntent(state, { verb: "examine", direct: "ghoul" });
  assert.equal(hiddenToken.ok, false);
  assert.equal(hiddenToken.status, "not-here");

  const ownToken = runIntent(state, { verb: "examine", direct: "aria" });
  assert.equal(ownToken.ok, true, "a player may examine their own visible token");
});

test("meta read-only commands use player-visible state", () => {
  const state = gameState();
  const inventory = runIntent(state, { verb: "inventory" });
  assert.equal(inventory.ok, true);
  assert.match(inventory.message, /Load 400 \/ 1600 cn \(Unencumbered\)/);
  assert.match(inventory.message, /Pole ×1 — 100 cn/);
  assert.match(inventory.message, /Spare Torch ×2 — 200 cn/);
  assert.doesNotMatch(inventory.message, /secret/i);

  const status = runIntent(state, { verb: "status" });
  assert.equal(status.ok, true);
  assert.match(status.message, /Aria — Human Fighter · Lv 3/);
  assert.match(status.message, /HP 8\/8/);
  assert.match(status.message, /AAC 18 \(base 16 \+ DEX \+2\)/);
  assert.match(status.message, /Conditions: Blessed/);
  assert.match(status.message, /Load 400 \/ 1600 cn \(Unencumbered\)/);
  assert.match(status.message, /Move 90'\/turn, 30'\/round, 18 mi\/day/);

  const whoami = runIntent(state, { verb: "whoami" });
  assert.match(whoami.message, /You are acting as Aria \(Human Fighter\)/);
  assert.doesNotMatch(whoami.message, /Alex/);

  const help = runIntent(state, { verb: "help" });
  assert.match(help.message, /Available commands/);
  assert.match(help.message, /take <thing>/);
  assert.match(help.message, /inventory/);
});

test("meta commands append a command-log entry with the character actor", () => {
  const state = gameState();
  const before = state.commands.log.length;
  const result = runIntent(state, { verb: "status" });
  assert.equal(state.commands.log.length, before + 1);
  assert.equal(result.log.actor, "Aria");
  assert.equal(result.log.ok, true);
  assert.equal(result.log.text, result.message);
});

/* --------------------------------------------------------------------------
   Structured failures and mutation isolation
   -------------------------------------------------------------------------- */

test("unmapped users make no state or log changes", () => {
  const state = gameState();
  const before = JSON.stringify(snapshot(state));
  const intentResult = executeIntent(state, { verb: "pickup", direct: "torch" }, { actingPlayerId: null });
  const textResult = executeText(state, "pickup torch", { actingPlayerId: "player_missing" });
  assert.equal(intentResult.status, "unmapped");
  assert.equal(textResult.status, "unmapped");
  assert.equal(JSON.stringify(snapshot(state)), before);
  assert.equal(state.commands.log.length, 0);
});

test("parse and unknown failures do not mutate state or the command log", () => {
  const state = gameState();
  const before = JSON.stringify(snapshot(state));
  const beforeLog = state.commands.log.length;

  const unknown = executeText(state, "dance", { actingPlayerId: PLAYER });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, "unknown");
  assert.equal(state.commands.log.length, beforeLog);

  const missing = runText(state, "pickup");
  assert.equal(missing.status, "parse");
  assert.equal(state.commands.log.length, beforeLog);

  const badVerb = runIntent(state, { verb: "dance" });
  assert.equal(badVerb.status, "unknown");

  const missingTarget = runIntent(state, { verb: "pickup", direct: "   " });
  assert.equal(missingTarget.status, "parse");

  const combineMissing = runIntent(state, { verb: "combine", direct: "pole" });
  assert.equal(combineMissing.status, "parse");
  assert.equal(JSON.stringify(snapshot(state)), before);
});

test("handler failures classify into structured statuses", () => {
  const state = gameState();
  assert.equal(runIntent(state, { verb: "pickup", direct: "ghost" }).status, "not-here");
  assert.equal(runIntent(state, { verb: "drop", direct: "missing" }).status, "no-target");
  assert.equal(runIntent(state, { verb: "examine", direct: "dance" }).status, "not-here");
  assert.equal(runIntent(state, { verb: "pickup", direct: "oak door" }).status, "forbidden");
  assert.equal(runIntent(state, { verb: "cast", direct: "fireball" }).status, "no-target");
});

test("invalid meta arguments are rejected without logging", () => {
  const state = gameState();
  const before = state.commands.log.length;
  assert.equal(runIntent(state, { verb: "status", direct: "extra" }).status, "parse");
  assert.equal(runIntent(state, { verb: "look", direct: "torch" }).status, "parse");
  assert.equal(state.commands.log.length, before);
});

test("meta aliases work through executeText and only as whole messages", () => {
  const state = gameState();
  assert.equal(runText(state, "i").status, "ok");
  assert.match(runText(state, "i").message, /Pole/);
  assert.equal(runText(state, "look around").status, "ok");
  assert.equal(runText(state, "status").status, "ok");
  assert.equal(runText(state, "whoami").status, "ok");
  assert.equal(runText(state, "help").status, "ok");
  assert.equal(runText(state, "i torch").status, "unknown");
});

test("the adapter exposes the complete verb list", () => {
  assert.deepEqual(CORE_VERBS, ["examine", "pickup", "drop", "combine", "cast", "use"]);
  assert.deepEqual(META_VERB_LIST, ["look", "inventory", "status", "whoami", "help"]);
  assert.deepEqual(listTextCommands(), [...CORE_VERBS, ...META_VERB_LIST]);
  assert.deepEqual(ALLOWED_VERBS, listTextCommands());
});
