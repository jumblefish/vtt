/* Zork-style parser, target resolver, pronoun memory, and message runner. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import {
  MAX_COMMANDS,
  parseMessage,
  splitCommands,
  tokenize,
} from "../src/discord/parser.js";
import { resolveCommand } from "../src/discord/resolver.js";
import { createConversationMemory } from "../src/discord/conversation.js";
import { executeMessage } from "../src/discord/message-runner.js";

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
          {
            id: "note_anvil", x: 125, y: 100, text: "A heavy anvil", showToPlayers: true,
            item: { itemId: "anvil", name: "Anvil", description: "Barely liftable.", isTakeable: true, weight: 500 },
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
      id: PLAYER, name: "Aria", playerName: "Alex", class: "Fighter", race: "Human",
      level: 3, xp: 4850, tokenId: "token_aria", hp: { current: 8, max: 8 }, ac: 16,
      statusEffects: ["Blessed"], traits: ["Infravision"],
      abilities: { str: 12, int: 13, wis: 16, dex: 16, con: 14, cha: 10 },
      movement: { baseExploration: 90 }, spellSlots: { "1": 2 },
      inventory: [
        { id: "item_pole", name: "Pole", itemId: "pole", weight: 100, qty: 1, combinesWith: ["hook"] },
        { id: "item_hook", name: "Hook", itemId: "hook", weight: 100, qty: 1, combinesWith: ["pole"] },
        { id: "item_key", name: "Iron Key", itemId: "key", weight: 0, qty: 1, onUseEffect: "unlock" },
        { id: "item_torch", name: "Spare Torch", itemId: "torch", weight: 100, qty: 2 },
      ],
    }],
  });
}

function parsed(state, text) {
  const message = parseMessage(text);
  assert.equal(message.ok, true, message.message);
  return message.commands[0];
}

function resolve(state, text, options = {}) {
  return resolveCommand(state, parsed(state, text), { actingPlayerId: PLAYER, ...options });
}

function run(state, text, options = {}) {
  return executeMessage(state, text, { actingPlayerId: PLAYER, ...options });
}

/* --------------------------------------------------------------------------
   Tokenizer and sequence splitting
   -------------------------------------------------------------------------- */

test("tokenizer groups quoted phrases and keeps punctuation separators", () => {
  assert.deepEqual(tokenize('take "the torch"; drop it'), ["take", "the torch", ";", "drop", "it"]);
  assert.deepEqual(splitCommands("take torch; drop it. look then help"), ["take torch", "drop it", "look", "help"]);
  assert.equal(MAX_COMMANDS, 4);
});

/* --------------------------------------------------------------------------
   Grammar, synonyms, articles, prepositions
   -------------------------------------------------------------------------- */

test("classic synonyms map to canonical verbs", () => {
  const cases = [
    ["take the torch", "pickup", ["torch"], null],
    ["get the torch", "pickup", ["torch"], null],
    ["grab my torch", "pickup", ["torch"], null],
    ["pick up the torch", "pickup", ["torch"], null],
    ["drop the torch", "drop", ["torch"], null],
    ["discard your torch", "drop", ["torch"], null],
    ["put the torch down", "drop", ["torch"], null],
    ["put down the torch", "drop", ["torch"], null],
    ["look at the oak door", "examine", ["oak door"], null],
    ["examine oak door", "examine", ["oak door"], null],
    ["x oak door", "examine", ["oak door"], null],
    ["inventory", "inventory", [], null],
    ["i", "inventory", [], null],
    ["inv", "inventory", [], null],
    ["combine pole with hook", "combine", ["pole"], "hook"],
    ["craft pole and hook", "combine", ["pole"], "hook"],
    ["combine pole + hook", "combine", ["pole"], "hook"],
    ["cast light", "cast", ["light"], null],
    ["invoke light", "cast", ["light"], null],
    ["use iron key on oak door", "use", ["iron key"], "oak door"],
    ["apply iron key to oak door", "use", ["iron key"], "oak door"],
    ["light the torch", "use", ["torch"], null],
    ["status", "status", [], null],
    ["stats", "status", [], null],
    ["whoami", "whoami", [], null],
    ["help", "help", [], null],
    ["?", "help", [], null],
    ["look", "look", [], null],
    ["look around", "look", [], null],
  ];
  for (const [text, verb, directs, indirect] of cases) {
    const command = parsed(gameState(), text);
    assert.equal(command.ok, true, text);
    assert.equal(command.verb, verb, text);
    assert.deepEqual(command.directs, directs, text);
    assert.equal(command.indirect, indirect, text);
  }
});

test("articles and possessives are stripped, quoted objects stay intact", () => {
  assert.deepEqual(parsed(gameState(), 'take "the iron key"').directs, ["iron key"]);
  assert.deepEqual(parsed(gameState(), "drop a rope").directs, ["rope"]);
  assert.deepEqual(parsed(gameState(), "examine my torch").directs, ["torch"]);
  assert.deepEqual(parsed(gameState(), 'look at "oak door"').directs, ["oak door"]);
});

test("unlock and use prepositions are reordered into the canonical intent", () => {
  const unlock = parsed(gameState(), "unlock the oak door with the iron key");
  assert.equal(unlock.verb, "use");
  assert.deepEqual(unlock.directs, ["iron key"]);
  assert.equal(unlock.indirect, "oak door");
  assert.equal(unlock.preposition, "on");

  const swapped = resolve(gameState(), "unlock the oak door with the iron key");
  assert.equal(swapped.ok, true);
  assert.deepEqual(swapped.intents[0], {
    version: 1, verb: "use", direct: "Iron Key", indirect: "Oak Door", preposition: "on", confidence: 1,
  });
});

test("object lists and all are represented structurally", () => {
  assert.deepEqual(parsed(gameState(), "take torch and rope").directs, ["torch", "rope"]);
  assert.deepEqual(parsed(gameState(), "drop torch and rope").directs, ["torch", "rope"]);
  assert.deepEqual(parsed(gameState(), "examine torch and rope").directs, ["torch", "rope"]);
  assert.equal(parsed(gameState(), "take all").directAll, true);
  assert.equal(parsed(gameState(), "drop all").directAll, true);
});

test("sequences split on then, semicolon, and period", () => {
  for (const text of ["take torch then drop it", "take torch; drop it", "take torch. drop it"]) {
    const message = parseMessage(text);
    assert.equal(message.ok, true, text);
    assert.equal(message.commands.length, 2, text);
    assert.equal(message.commands[0].verb, "pickup");
    assert.equal(message.commands[1].verb, "drop");
  }
  assert.equal(parseMessage("take torch then drop it then look then status then help").ok, false);
});

/* --------------------------------------------------------------------------
   Error categories and limits
   -------------------------------------------------------------------------- */

test("unknown and unsupported verbs are separated for AI fallback decisions", () => {
  const unknown = parsed(gameState(), "frobnicate the torch");
  assert.equal(unknown.ok, false);
  assert.equal(unknown.status, "unknown-verb");
  assert.equal(unknown.aiEligible, true);

  const natural = parsed(gameState(), "I want to take the torch");
  assert.equal(natural.status, "unknown-verb");
  assert.equal(natural.aiEligible, true, "the i alias must not swallow natural language");

  for (const text of ["go north", "open the door", "attack the ghoul", "wait"]) {
    const command = parsed(gameState(), text);
    assert.equal(command.ok, false, text);
    assert.equal(command.status, "unsupported-verb", text);
    assert.equal(command.aiEligible, false, text);
    assert.match(command.message, /Available:/, text);
  }
});

test("missing targets and malformed arguments are structural failures", () => {
  for (const text of ["take", "drop", "examine", "use", "cast", "combine pole", "unlock door", "look at"]) {
    const command = parsed(gameState(), text);
    assert.equal(command.ok, false, text);
    assert.equal(command.status, "missing-target", text);
    assert.equal(command.aiEligible, false, text);
  }
  assert.equal(parsed(gameState(), "look torch").status, "parse");
  assert.equal(parsed(gameState(), "inventory torch").status, "parse");
  assert.equal(parsed(gameState(), "i torch").status, "unknown-verb");
});

test("input length, empty input, controls, and command count are guarded", () => {
  assert.equal(parseMessage("").status, "parse");
  assert.equal(parseMessage("   ").status, "parse");
  assert.equal(parseMessage("x".repeat(501)).status, "too-long");
  assert.equal(parseMessage("take \u0001 torch").status, "parse");
  assert.equal(parseMessage("take torch then drop it then look then status then help").status, "too-many-commands");
  assert.equal(parseMessage(";;;").status, "parse");
});

/* --------------------------------------------------------------------------
   Resolution
   -------------------------------------------------------------------------- */

test("resolution follows exact, prefix, then substring matching", () => {
  const state = gameState();
  const exact = resolve(state, "examine torch");
  assert.equal(exact.ok, true);
  assert.equal(exact.intents[0].direct, "Torch", "exact map Torch beats carried Spare Torch");

  const drop = resolve(state, "drop torch");
  assert.equal(drop.ok, true);
  assert.equal(drop.intents[0].direct, "Spare Torch", "drop scope is inventory only");

  const use = resolve(state, "use iron key on oak door");
  assert.equal(use.ok, true);
  assert.deepEqual(use.intents[0], {
    version: 1, verb: "use", direct: "Iron Key", indirect: "Oak Door", preposition: "on", confidence: 1,
  });
});

test("hidden tokens and GM-only pins are never resolution candidates", () => {
  const state = gameState();
  const hiddenToken = resolve(state, "examine ghoul");
  assert.equal(hiddenToken.ok, false);
  assert.equal(hiddenToken.status, "no-target");
  const hiddenNote = resolve(state, "look at secret cache");
  assert.equal(hiddenNote.ok, false);
  assert.equal(hiddenNote.status, "no-target");
});

test("two visible matches produce ambiguity without mutation", () => {
  const state = gameState();
  state.map.notes.items.push({
    id: "note_torch2", x: 126, y: 100, text: "Another torch", showToPlayers: true,
    item: { itemId: "torch", name: "Torch", description: "Another brand.", isTakeable: true, weight: 100 },
  });
  const before = JSON.stringify({ notes: state.map.notes.items.length, inventory: state.players[0].inventory.length });
  const message = run(state, "take torch", { memory: createConversationMemory() });
  assert.equal(message.ok, false);
  assert.equal(message.status, "ambiguous-target");
  assert.match(message.message, /Which "torch" do you mean/);
  assert.equal(message.results[0].candidates.length, 2);
  assert.equal(message.results[0].aiEligible, false);
  assert.equal(JSON.stringify({ notes: state.map.notes.items.length, inventory: state.players[0].inventory.length }), before);
  assert.equal(state.commands.log.length, 0);
});

test("take all and drop all expand deterministically", () => {
  const state = gameState();
  const takeAll = resolve(state, "take all");
  assert.equal(takeAll.ok, true);
  assert.deepEqual(takeAll.intents.map((entry) => entry.direct), ["Anvil", "Torch"]);

  const dropAll = resolve(state, "drop all");
  assert.equal(dropAll.ok, true);
  assert.deepEqual(dropAll.intents.map((entry) => entry.direct), ["Hook", "Iron Key", "Pole", "Spare Torch"]);

  const empty = gameState();
  empty.players[0].inventory = [];
  const none = resolve(empty, "drop all");
  assert.equal(none.ok, false);
  assert.equal(none.status, "no-target");
});

/* --------------------------------------------------------------------------
   Pronouns and conversation memory
   -------------------------------------------------------------------------- */

test("pronouns resolve from the last successful target for the same user", () => {
  const state = gameState();
  const memory = createConversationMemory();
  const first = run(state, "take torch", { memory, conversationKey: "discord-a" });
  assert.equal(first.ok, true);
  assert.deepEqual(memory.get("discord-a").direct, "Torch");

  const second = run(state, "drop it", { memory, conversationKey: "discord-a" });
  assert.equal(second.ok, true);
  assert.match(second.message, /Dropped Torch/);
  assert.equal(state.players[0].inventory.some((item) => item.name === "Torch"), false);

  const crossUser = executeMessage(state, "look at it", {
    actingPlayerId: PLAYER, memory, conversationKey: "discord-b",
  });
  assert.equal(crossUser.ok, false);
  assert.equal(crossUser.status, "missing-target");
});

test("pronoun targets expire after the TTL and fail when the object disappears", () => {
  let clock = 1_000_000;
  const memory = createConversationMemory({ ttlMs: 1000, now: () => clock });
  const state = gameState();
  assert.equal(run(state, "take torch", { memory, conversationKey: "ttl" }).ok, true);

  clock += 1001;
  const expired = run(state, "drop it", { memory, conversationKey: "ttl" });
  assert.equal(expired.ok, false);
  assert.equal(expired.status, "missing-target");

  const stale = gameState();
  const freshMemory = createConversationMemory();
  assert.equal(run(stale, "take torch", { memory: freshMemory, conversationKey: "stale" }).ok, true);
  stale.players[0].inventory = [];
  const gone = run(stale, "drop it", { memory: freshMemory, conversationKey: "stale" });
  assert.equal(gone.ok, false);
  assert.equal(gone.status, "no-target");
  assert.match(gone.message, /Torch is no longer here/);
});

test("failed commands do not replace the remembered target", () => {
  const state = gameState();
  const memory = createConversationMemory();
  assert.equal(run(state, "take torch", { memory, conversationKey: "fail" }).ok, true);
  assert.equal(run(state, "take ghost", { memory, conversationKey: "fail" }).ok, false);
  assert.equal(memory.get("fail").direct, "Torch");
  const drop = run(state, "drop it", { memory, conversationKey: "fail" });
  assert.equal(drop.ok, true);
  assert.match(drop.message, /Dropped Torch/);
});

/* --------------------------------------------------------------------------
   Message runner
   -------------------------------------------------------------------------- */

test("multi-command messages execute in order and stop at the first failure", () => {
  const state = gameState();
  const message = run(state, "take torch then drop it", { memory: createConversationMemory() });
  assert.equal(message.ok, true);
  assert.equal(message.results.length, 2);
  assert.match(message.message, /Picked up Torch/);
  assert.match(message.message, /Dropped Torch/);
  assert.equal(state.players[0].inventory.some((item) => item.name === "Torch"), false);

  const stopped = gameState();
  const result = run(stopped, "take torch then take ghost then look", { memory: createConversationMemory() });
  assert.equal(result.ok, false);
  assert.equal(result.status, "no-target");
  assert.equal(result.results.length, 2, "the third command must not run");
  assert.match(result.message, /Picked up Torch/);
  assert.match(result.message, /You don't see "ghost" here/);
  assert.equal(stopped.players[0].inventory.some((item) => item.name === "Torch"), true);
});

test("object lists report partial failures and stop", () => {
  const state = gameState();
  const result = run(state, "take torch and oak door", { memory: createConversationMemory() });
  assert.equal(result.ok, false);
  assert.equal(result.status, "forbidden");
  assert.match(result.message, /Picked up Torch/);
  assert.match(result.message, /cannot be picked up/);
  assert.equal(result.results.length, 2);
  assert.equal(state.players[0].inventory.some((item) => item.name === "Torch"), true);
});

test("take all runs through the adapter and stops on a full pack", () => {
  const state = gameState();
  const result = run(state, "take all", { memory: createConversationMemory() });
  assert.equal(result.ok, true);
  assert.equal(result.results.length, 2);
  assert.match(result.message, /Picked up Anvil/);
  assert.match(result.message, /Picked up Torch/);
  assert.ok(state.players[0].inventory.some((item) => item.name === "Anvil"));
  assert.ok(state.players[0].inventory.some((item) => item.name === "Torch"));
});

test("drop all drops one unit from each carried stack at the token", () => {
  const state = gameState();
  const notesBefore = state.map.notes.items.length;
  const result = run(state, "drop all", { memory: createConversationMemory() });
  assert.equal(result.ok, true);
  assert.equal(result.results.length, 4);
  assert.match(result.message, /Dropped Hook/);
  assert.match(result.message, /Dropped Spare Torch/);
  assert.ok(state.map.notes.items.some((note) => note.item?.name === "Pole"));
  // Each stack lost one unit: Spare Torch had qty 2, so one remains.
  assert.equal(state.players[0].inventory.length, 1);
  assert.equal(state.players[0].inventory[0].name, "Spare Torch");
  assert.equal(state.players[0].inventory[0].qty, 1);
  assert.equal(state.map.notes.items.length, notesBefore + 4);
});

test("meta commands and cast flow through the runner", () => {
  const state = gameState();
  const memory = createConversationMemory();
  assert.match(run(state, "i", { memory }).message, /Load 400 \/ 1600 cn/);
  assert.match(run(state, "look", { memory }).message, /You see:/);
  assert.match(run(state, "status", { memory }).message, /AAC 18/);
  assert.match(run(state, "whoami", { memory }).message, /You are acting as Aria/);
  assert.match(run(state, "help", { memory }).message, /Available commands/);
  const cast = run(state, "cast light", { memory });
  assert.equal(cast.ok, true);
  assert.equal(state.players[0].spellSlots["1"], 1);
});

test("unknown commands expose the AI-eligible category only when nothing ran", () => {
  const state = gameState();
  const unknown = run(state, "frobnicate the torch", { memory: createConversationMemory() });
  assert.equal(unknown.status, "unknown-verb");
  assert.equal(unknown.aiEligible, true);

  const prefixed = run(state, "take torch then frobnicate", { memory: createConversationMemory() });
  assert.equal(prefixed.status, "unknown-verb");
  assert.equal(prefixed.aiEligible, false);
  assert.match(prefixed.message, /Picked up Torch/);
});

test("unmapped users and message-level errors never mutate state", () => {
  const state = gameState();
  const before = JSON.stringify(state.players);
  const unmapped = executeMessage(state, "take torch", { actingPlayerId: null });
  assert.equal(unmapped.status, "unmapped");
  const tooMany = run(state, "look then look then look then look then look", {
    memory: createConversationMemory(),
  });
  assert.equal(tooMany.status, "too-many-commands");
  assert.equal(JSON.stringify(state.players), before);
  assert.equal(state.commands.log.length, 0);
});
