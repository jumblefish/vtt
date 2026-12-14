/* Transport-neutral adapter for VTT commands.

   This module is the boundary used by the Discord bridge (and future text
   transports). It executes the same handlers and command-log path as the
   browser command bar, adds read-only meta commands, and never touches the
   DOM, Discord, network, or storage directly. */

import {
  appendCommandLog,
  parseCommand,
  runParsedCommand,
} from "../commands.js";
import { buildMetaResult, META_VERBS } from "./meta-commands.js";

export const CORE_VERBS = ["examine", "pickup", "drop", "combine", "cast", "use"];
export const ALLOWED_VERBS = [...CORE_VERBS, ...META_VERBS];
export const MAX_TEXT_LENGTH = 500;
export const MAX_TARGET_LENGTH = 160;

const META_TEXT = new Map([
  ["look", "look"],
  ["l", "look"],
  ["look around", "look"],
  ["inventory", "inventory"],
  ["inv", "inventory"],
  ["i", "inventory"],
  ["status", "status"],
  ["stats", "status"],
  ["whoami", "whoami"],
  ["help", "help"],
  ["?", "help"],
]);

function result({ ok, status, message, events = [], intent = null, actor = null, source = null, requestId = null, log = null, parsed = null }) {
  return { ok, status, message, events, intent, actor, source, requestId, log, parsed };
}

function canonicalIntent(verb, direct = null, indirect = null, preposition = null) {
  return {
    version: 1,
    verb,
    direct: direct || null,
    indirect: indirect || null,
    preposition,
    confidence: 1,
  };
}

function resolvePlayer(state, actingPlayerId) {
  if (!state || !Array.isArray(state.players) || !actingPlayerId) return null;
  return state.players.find((candidate) => candidate.id === actingPlayerId) ?? null;
}

/** Mimic the command parser's target cleaning without splitting the phrase. */
function cleanTarget(value) {
  return String(value ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^the\s+/i, "")
    .replace(/\s+/g, " ");
}

function readArgument(value, label) {
  if (value === undefined || value === null) return { value: "" };
  if (typeof value !== "string") return { error: `${label} must be text.` };
  if (/[\u0000-\u001f\u007f]/.test(value)) return { error: `${label} contains invalid characters.` };
  const cleaned = cleanTarget(value);
  if (cleaned.length > MAX_TARGET_LENGTH) return { error: `${label} is too long.` };
  return { value: cleaned };
}

function classifyFailure(message) {
  const text = String(message ?? "");
  if (/acting as a player is required/i.test(text)) return "unmapped";
  if (/^you see no |^there is no /i.test(text)) return "not-here";
  if (/cannot be picked up|pack is full|do not combine|does not combine|no obvious use|has no level \d+ spell slots|needs a linked token|use .* on what\?|combine two different/i.test(text)) {
    return "forbidden";
  }
  if (/is not carrying|combine needs|unknown spell/i.test(text)) return "no-target";
  return "failed";
}

function parseFailure(message, { actor = null, source = null, requestId = null } = {}) {
  return result({
    ok: false,
    status: /^unknown command/i.test(message) ? "unknown" : "parse",
    message,
    actor,
    source,
    requestId,
  });
}

function unmappedFailure(player, { source = null, requestId = null } = {}) {
  return result({
    ok: false,
    status: "unmapped",
    message: "No character is linked to this Discord user. Ask the GM to link your character.",
    actor: player?.name ?? null,
    source,
    requestId,
  });
}

function logMeta(state, intent, player, outcome) {
  if (!outcome.ok) {
    return result({
      ...outcome,
      intent: canonicalIntent(intent.verb, intent.direct, intent.indirect, intent.preposition),
      actor: player.name,
    });
  }
  const entry = appendCommandLog(state, outcome.message, { actor: player.name, ok: true });
  return result({
    ...outcome,
    intent: canonicalIntent(intent.verb, intent.direct, intent.indirect, intent.preposition),
    actor: player.name,
    log: entry,
  });
}

/**
 * Execute a canonical intent against the current state.
 * The state is mutated only for a valid, mapped command (handlers also follow
 * their existing failure/log behaviour); invalid intents and unmapped users
 * produce no state or log mutation.
 */
export function executeIntent(state, intent, { actingPlayerId = null, source = null, requestId = null } = {}) {
  if (!intent || typeof intent !== "object" || Array.isArray(intent)) {
    return result({
      ok: false,
      status: "parse",
      message: "No command intent was provided.",
      source,
      requestId,
    });
  }

  const verb = String(intent.verb ?? "").trim().toLowerCase();
  if (!ALLOWED_VERBS.includes(verb)) {
    return result({
      ok: false,
      status: "unknown",
      message: verb
        ? `Unknown command "${verb}". Try look, take <thing>, inventory, or help.`
        : "No command verb was provided.",
      source,
      requestId,
    });
  }

  const player = resolvePlayer(state, actingPlayerId);
  if (!player) return unmappedFailure(null, { source, requestId });

  if (META_VERBS.includes(verb)) {
    const metaIntent = {
      version: 1,
      verb,
      direct: cleanTarget(intent.direct),
      indirect: cleanTarget(intent.indirect),
      preposition: intent.preposition ?? null,
      confidence: 1,
    };
    const outcome = buildMetaResult(state, metaIntent, player);
    const logged = logMeta(state, metaIntent, player, outcome);
    return { ...logged, source, requestId };
  }

  const directArg = readArgument(intent.direct, "The direct object");
  if (directArg.error) return parseFailure(directArg.error, { actor: player.name, source, requestId });
  const indirectArg = readArgument(intent.indirect, "The indirect object");
  if (indirectArg.error) return parseFailure(indirectArg.error, { actor: player.name, source, requestId });
  const direct = directArg.value;
  const indirect = indirectArg.value;

  if (!direct) return parseFailure(`${verb} what?`, { actor: player.name, source, requestId });
  if (verb === "combine" && !indirect) {
    return parseFailure("Combine needs two items, e.g. combine pole with hook.", {
      actor: player.name, source, requestId,
    });
  }
  if (["examine", "pickup", "drop", "cast"].includes(verb) && indirect) {
    return parseFailure(`${verb} does not take a second object.`, { actor: player.name, source, requestId });
  }

  const preposition = verb === "combine" ? "with" : verb === "use" && indirect ? "on" : null;
  const parsed = {
    ok: true,
    verb,
    alias: verb,
    target: direct,
    secondary: indirect || null,
    raw: `${verb} ${direct}${indirect ? ` ${preposition} ${indirect}` : ""}`,
  };
  const outcome = runParsedCommand(state, parsed, { actingPlayerId: player.id });
  return result({
    ok: outcome.ok,
    status: outcome.ok ? "ok" : classifyFailure(outcome.message),
    message: outcome.message,
    events: outcome.events ?? [],
    intent: canonicalIntent(verb, direct, indirect || null, preposition),
    actor: outcome.actor,
    source,
    requestId,
    log: outcome.log,
    parsed: outcome.parsed,
  });
}

/**
 * Execute legacy command-bar text. Meta words are recognized only when they are
 * the entire message; richer syntax (articles, pronouns, sequences) belongs to
 * the Zork parser in STORY 9.2. Parse failures are returned without mutating
 * the command log.
 */
export function executeText(state, text, { actingPlayerId = null, source = null, requestId = null } = {}) {
  const player = resolvePlayer(state, actingPlayerId);
  if (!player) return unmappedFailure(null, { source, requestId });
  if (typeof text !== "string") {
    return parseFailure("The command must be text.", { actor: player.name, source, requestId });
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return parseFailure("Type a command, e.g. examine torch.", { actor: player.name, source, requestId });
  }
  if (trimmed.length > MAX_TEXT_LENGTH) {
    return parseFailure(`That command is too long (${MAX_TEXT_LENGTH} characters maximum).`, {
      actor: player.name, source, requestId,
    });
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return parseFailure("The command contains invalid characters.", { actor: player.name, source, requestId });
  }

  const normalized = trimmed.toLowerCase().replace(/\s+/g, " ");
  const metaVerb = META_TEXT.get(normalized);
  if (metaVerb) {
    return executeIntent(state, { verb: metaVerb }, { actingPlayerId: player.id, source, requestId });
  }

  const parsed = parseCommand(trimmed);
  if (!parsed.ok) return parseFailure(parsed.error, { actor: player.name, source, requestId });
  const outcome = runParsedCommand(state, parsed, { actingPlayerId: player.id });
  const preposition = parsed.verb === "combine"
    ? "with"
    : parsed.verb === "use" && parsed.secondary ? "on" : null;
  return result({
    ok: outcome.ok,
    status: outcome.ok ? "ok" : classifyFailure(outcome.message),
    message: outcome.message,
    events: outcome.events ?? [],
    intent: canonicalIntent(parsed.verb, parsed.target, parsed.secondary || null, preposition),
    actor: outcome.actor,
    source,
    requestId,
    log: outcome.log,
    parsed: outcome.parsed,
  });
}

/** Text commands and synonyms for help/autocomplete consumers. */
export function listTextCommands() {
  return [...ALLOWED_VERBS];
}
