/* Bounded, player-safe AI context.

   This is intentionally a hand-built projection, not a filtered state dump. It
   only includes the acting character's own summary, the same nearby objects the
   text resolver can see, and that actor's recent command text. GM notes, hidden
   tokens/notes, other players' sheets/inventories, portraits/data URLs, and
   Discord/credential data are never read into the context. */

import { createCommandContext, listMapItems } from "../commands.js";
import { effectiveAac, encumbranceState, movementRates } from "../osr-rules.js";

export const AI_CONTEXT_LIMITS = {
  inventory: 30,
  nearby: 8,
  recentCommands: 5,
  nameChars: 80,
  descriptionChars: 180,
  commandChars: 160,
  messageChars: 400,
  totalChars: 6000,
};

function cleanText(value, max, { allowNewlines = false } = {}) {
  if (typeof value !== "string") return "";
  let text = value
    .replace(/data:image\/[^\s]+/gi, "[image]")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  if (!allowNewlines) text = text.replace(/[\r\n\t]+/g, " ");
  text = text.replace(/[ \t]+/g, " ").trim();
  if (text.length > max) text = text.slice(0, max);
  return text;
}

function cleanCommand(text, max) {
  return cleanText(String(text ?? "").replace(/\b\d{15,25}\b/g, "[id]"), max);
}

function finite(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : fallback;
}

function shortString(value, max = AI_CONTEXT_LIMITS.nameChars) {
  return cleanText(value, max);
}

/**
 * Build the only state the AI provider may see. Returning null for an unknown
 * actor keeps callers from accidentally sending a full-state fallback.
 */
export function buildAiContext(state, actingPlayerId, {
  limits: overrides = {},
} = {}) {
  const limits = { ...AI_CONTEXT_LIMITS, ...overrides };
  const players = Array.isArray(state?.players) ? state.players : [];
  const player = players.find((candidate) => candidate.id === actingPlayerId);
  if (!player) return null;

  const load = encumbranceState(player.inventory);
  const movement = movementRates(player.movement?.baseExploration, load.usedCn);
  const inventory = (Array.isArray(player.inventory) ? player.inventory : [])
    .slice(0, limits.inventory)
    .map((item) => shortString(item?.name, limits.nameChars))
    .filter(Boolean);

  let nearby = [];
  try {
    const context = createCommandContext(state, player.id);
    nearby = listMapItems(state, context)
      .slice(0, limits.nearby)
      .map((entry) => ({
        kind: entry.kind === "note" ? "feature" : "creature",
        name: shortString(entry.name, limits.nameChars),
        description: cleanText(entry.description, limits.descriptionChars),
      }))
      .filter((entry) => entry.name || entry.description);
  } catch {
    nearby = [];
  }

  const log = Array.isArray(state?.commands?.log) ? state.commands.log : [];
  const recentCommands = log
    .filter((entry) => entry && entry.actor === player.name)
    .slice(-limits.recentCommands)
    .map((entry) => cleanCommand(entry.text, limits.commandChars))
    .filter(Boolean);

  const context = {
    actor: {
      name: shortString(player.name, limits.nameChars),
      class: shortString(player.class, limits.nameChars),
      race: shortString(player.race, limits.nameChars),
      level: finite(player.level),
      hp: { current: finite(player.hp?.current), max: finite(player.hp?.max) },
      aac: finite(effectiveAac(player.ac, player.abilities?.dex)),
      conditions: (Array.isArray(player.statusEffects) ? player.statusEffects : [])
        .slice(0, 12)
        .map((condition) => shortString(condition, 40))
        .filter(Boolean),
      load: {
        usedCn: finite(load.usedCn),
        capacityCn: finite(load.capacityCn),
        bracket: shortString(load.bracket, 40),
      },
      movement: {
        exploration: finite(movement.exploration),
        combat: finite(movement.combat),
        overland: finite(movement.overland),
      },
      inventory,
    },
    nearby,
    recentCommands,
  };

  // Defensive bound even if callers raise the individual limits.
  let json = JSON.stringify(context);
  if (json.length > limits.totalChars) {
    context.recentCommands = [];
    context.nearby = context.nearby.slice(0, Math.min(3, context.nearby.length));
    context.actor.inventory = context.actor.inventory.slice(0, Math.min(12, context.actor.inventory.length));
    for (const entry of context.nearby) {
      entry.description = entry.description.slice(0, 100);
    }
    json = JSON.stringify(context);
    if (json.length > limits.totalChars) {
      context.nearby = [];
      context.actor.inventory = context.actor.inventory.slice(0, 6);
    }
  }
  return context;
}
