/* Resolve parsed object phrases against the acting player's visible world.

   Scope is verb-specific: pickup sees nearby map objects, drop/examine/combine
   see carried items, use sees carried items plus nearby targets, and cast is a
   spell name that the command handler validates. Hidden tokens and GM-only pins
   are already removed by listMapItems(); this module never broadens that set. */

import { createCommandContext, listMapItems } from "../commands.js";
import { PRONOUNS } from "./lexicon.js";

function normalize(value) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function inventoryCandidates(player) {
  const items = Array.isArray(player.inventory) ? player.inventory : [];
  return items.map((item) => ({
    scope: "inventory",
    kind: "item",
    id: item.id,
    name: item.name,
    item,
  }));
}

function mapCandidates(state, player) {
  const context = createCommandContext(state, player.id);
  return listMapItems(state, context).map((entry) => ({
    scope: "map",
    kind: entry.kind,
    id: entry.id,
    name: entry.name,
    entity: entry.entity,
    item: entry.item,
  }));
}

function candidatesFor(verb, slot, state, player) {
  const inventory = inventoryCandidates(player);
  const map = mapCandidates(state, player);
  if (verb === "pickup") return slot === "direct" ? map : [];
  if (verb === "drop") return slot === "direct" ? inventory : [];
  if (verb === "examine") return slot === "direct" ? [...inventory, ...map] : [];
  if (verb === "combine") return inventory;
  if (verb === "use") return slot === "direct" ? inventory : slot === "indirect" ? map : [];
  return [];
}

function candidateLabel(candidate) {
  return `${candidate.name} (${candidate.scope === "inventory" ? "carried" : "nearby"})`;
}

function matchCandidates(phrase, candidates) {
  const query = normalize(phrase);
  const exact = candidates.filter((candidate) => normalize(candidate.name) === query);
  if (exact.length) return { tier: "exact", matches: exact };
  const prefix = candidates.filter((candidate) => normalize(candidate.name).startsWith(query));
  if (prefix.length) return { tier: "prefix", matches: prefix };
  const substring = candidates.filter((candidate) => normalize(candidate.name).includes(query));
  return { tier: "substring", matches: substring };
}

function resolvePhrase(phrase, { slot, verb, state, player, memory, key }) {
  let query = normalize(phrase);
  let rememberedName = null;
  if (!query) return { ok: false, status: "missing-target", message: "Which object do you mean?" };

  if (PRONOUNS.has(query)) {
    const remembered = memory?.get?.(key) ?? null;
    rememberedName = slot === "indirect"
      ? (remembered?.indirect ?? remembered?.direct ?? null)
      : (remembered?.direct ?? null);
    if (!rememberedName) {
      return {
        ok: false,
        status: "missing-target",
        message: `I'm not sure what "${phrase}" refers to. Try naming the object.`,
      };
    }
    query = normalize(rememberedName);
  }

  const candidates = candidatesFor(verb, slot, state, player);
  const { matches } = matchCandidates(query, candidates);
  if (!matches.length) {
    return {
      ok: false,
      status: "no-target",
      message: rememberedName
        ? `${rememberedName} is no longer here.`
        : `You don't see "${phrase}" here.`,
    };
  }
  if (matches.length > 1) {
    const listed = matches.slice(0, 8).map((candidate, index) => `${index + 1}. ${candidateLabel(candidate)}`);
    return {
      ok: false,
      status: "ambiguous-target",
      message: `Which "${phrase}" do you mean?\n${listed.join("\n")}`,
      candidates: matches.map((candidate) => ({
        name: candidate.name,
        scope: candidate.scope,
        kind: candidate.kind,
        id: candidate.id,
      })),
    };
  }
  const candidate = matches[0];
  return { ok: true, name: candidate.name, candidate, rememberedName };
}

function intent(verb, direct = null, indirect = null, preposition = null) {
  return { version: 1, verb, direct: direct || null, indirect: indirect || null, preposition, confidence: 1 };
}

/**
 * Resolve a parsed command into one or more canonical intents (lists and
 * "all" expand to multiple intents). Resolution never mutates state and
 * resolves all phrases before returning, so ambiguity cannot partially apply.
 */
export function resolveCommand(state, command, {
  actingPlayerId = null,
  memory = null,
  conversationKey = actingPlayerId,
} = {}) {
  if (!command || !command.ok) {
    return {
      ok: false,
      status: command?.status ?? "parse",
      message: command?.message ?? "The command could not be parsed.",
      aiEligible: Boolean(command?.aiEligible),
    };
  }
  const player = (state?.players ?? []).find((candidate) => candidate.id === actingPlayerId);
  if (!player) {
    return {
      ok: false,
      status: "unmapped",
      message: "No character is linked to this Discord user. Ask the GM to link your character.",
      aiEligible: false,
    };
  }
  const key = conversationKey ?? actingPlayerId;

  if (command.meta || ["look", "inventory", "status", "whoami", "help"].includes(command.verb)) {
    return { ok: true, intents: [intent(command.verb)] };
  }

  if (command.verb === "cast") {
    const spell = command.directs?.[0] ?? "";
    if (!spell) return { ok: false, status: "missing-target", message: "Cast what?" };
    return { ok: true, intents: [intent("cast", spell)] };
  }

  if (command.directAll) {
    if (command.verb === "pickup") {
      const objects = mapCandidates(state, player)
        .filter((entry) => entry.item?.isTakeable === true)
        .filter((entry) => !(entry.kind === "token" && entry.id === player.tokenId))
        .sort((a, b) => normalize(a.name).localeCompare(normalize(b.name)) || String(a.id).localeCompare(String(b.id)));
      if (!objects.length) {
        return { ok: false, status: "no-target", message: "There is nothing here to pick up." };
      }
      return { ok: true, intents: objects.map((entry) => intent("pickup", entry.name)) };
    }
    if (command.verb === "drop") {
      const items = inventoryCandidates(player)
        .sort((a, b) => normalize(a.name).localeCompare(normalize(b.name)) || String(a.id).localeCompare(String(b.id)));
      if (!items.length) {
        return { ok: false, status: "no-target", message: "You are not carrying anything." };
      }
      return { ok: true, intents: items.map((entry) => intent("drop", entry.name)) };
    }
    return { ok: false, status: "parse", message: '"all" is only supported for take/drop.' };
  }

  if (!command.directs?.length) {
    return {
      ok: false,
      status: "missing-target",
      message: command.verb === "combine" ? "Combine what with what?" : `What do you want to ${command.verb}?`,
    };
  }

  if (command.verb === "combine" || command.verb === "use") {
    if (command.directs.length !== 1) {
      return { ok: false, status: "parse", message: `${command.verb} takes one direct object.` };
    }
    const direct = resolvePhrase(command.directs[0], {
      slot: "direct", verb: command.verb, state, player, memory, key,
    });
    if (!direct.ok) return direct;
    let indirect = null;
    if (command.indirect) {
      const resolved = resolvePhrase(command.indirect, {
        slot: "indirect", verb: command.verb, state, player, memory, key,
      });
      if (!resolved.ok) return resolved;
      indirect = resolved.name;
    } else if (command.verb === "combine") {
      return { ok: false, status: "missing-target", message: "Combine what with what?" };
    }
    return {
      ok: true,
      intents: [intent(
        command.verb,
        direct.name,
        indirect,
        command.verb === "combine" ? "with" : indirect ? "on" : null,
      )],
    };
  }

  if (!["pickup", "drop", "examine"].includes(command.verb)) {
    return { ok: false, status: "parse", message: `Unknown command "${command.verb}".` };
  }

  const intents = [];
  for (const phrase of command.directs) {
    const resolved = resolvePhrase(phrase, {
      slot: "direct", verb: command.verb, state, player, memory, key,
    });
    if (!resolved.ok) return resolved;
    intents.push(intent(command.verb, resolved.name));
  }
  return { ok: true, intents };
}
