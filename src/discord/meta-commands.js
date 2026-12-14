/* Read-only text commands for the Discord/text adapter.

   These describe player-visible state in plain text. They never mutate state
   and never expose GM notes, hidden tokens, or another player's private data. */

import { createCommandContext, listMapItems } from "../commands.js";
import { abilityModifier, effectiveAac, encumbranceState, movementRates } from "../osr-rules.js";

export const META_VERBS = ["look", "inventory", "status", "whoami", "help"];

function formatNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  const rounded = Math.round(number * 100) / 100;
  return String(rounded);
}

function signed(value) {
  const number = Number(value) || 0;
  return number >= 0 ? `+${number}` : String(number);
}

function hasArgs(intent) {
  const direct = String(intent?.direct ?? "").trim();
  const indirect = String(intent?.indirect ?? "").trim();
  return Boolean(direct || indirect);
}

function argumentError(verb, direct) {
  return {
    ok: false,
    status: "parse",
    message: direct
      ? `"${verb}" does not take "${direct}". Try just "${verb}".`
      : `"${verb}" takes no arguments.`,
    events: [],
  };
}

function look(state, player) {
  const context = createCommandContext(state, player.id);
  const entries = listMapItems(state, context)
    .filter((entry) => !(entry.kind === "token" && entry.id === player.tokenId))
    .slice(0, 12);
  if (!entries.length) return { ok: true, status: "ok", message: "You see nothing nearby.", events: [] };
  const lines = entries.map((entry) => {
    const description = String(entry.description ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    return `- ${entry.name}${description ? ` — ${description}` : ""}`;
  });
  return { ok: true, status: "ok", message: `You see:\n${lines.join("\n")}`, events: [] };
}

function inventory(player) {
  const carried = Array.isArray(player.inventory) ? player.inventory : [];
  const load = encumbranceState(carried);
  const lines = [`Load ${formatNumber(load.usedCn)} / ${load.capacityCn} cn (${load.label}).`];
  if (!carried.length) {
    lines.push("You are carrying nothing.");
  } else {
    for (const item of carried) {
      const weight = formatNumber((Number(item.weight) || 0) * (Number(item.qty) || 1));
      lines.push(`- ${item.name} ×${item.qty} — ${weight} cn${item.equipped ? "" : " (not equipped)"}`);
    }
  }
  return { ok: true, status: "ok", message: lines.join("\n"), events: [] };
}

function status(state, player) {
  const dex = player.abilities?.dex ?? 10;
  const load = encumbranceState(Array.isArray(player.inventory) ? player.inventory : []);
  const rates = movementRates(player.movement?.baseExploration, load.usedCn);
  const raceClass = [player.race, player.class].filter(Boolean).join(" ");
  const lines = [
    `${player.name}${raceClass ? ` — ${raceClass}` : ""} · Lv ${player.level}`,
    `HP ${player.hp.current}/${player.hp.max} · AAC ${effectiveAac(player.ac, dex)} (base ${player.ac} + DEX ${signed(abilityModifier(dex))})`,
    `Conditions: ${player.statusEffects.length ? player.statusEffects.join(", ") : "none"}`,
    `Load ${formatNumber(load.usedCn)} / ${load.capacityCn} cn (${load.label}) · Move ${formatNumber(rates.exploration)}'/turn, ${formatNumber(rates.combat)}'/round, ${formatNumber(rates.overland)} mi/day`,
  ];
  if (player.traits?.length) lines.push(`Traits: ${player.traits.join(", ")}`);
  return { ok: true, status: "ok", message: lines.join("\n"), events: [] };
}

function whoami(player) {
  const raceClass = [player.race, player.class].filter(Boolean).join(" ");
  return {
    ok: true,
    status: "ok",
    message: `You are acting as ${player.name}${raceClass ? ` (${raceClass})` : ""}, Lv ${player.level}.`,
    events: [],
  };
}

const HELP = [
  "Available commands:",
  "- look — describe what you see nearby",
  "- examine <thing> — inspect a carried or nearby object",
  "- take <thing> — pick up a nearby takeable item",
  "- drop <thing> — drop a carried item at your token",
  "- use <item> [on <thing>] — light, unlock, or consume an item",
  "- combine <thing> with <thing> — craft a recipe",
  "- cast <spell> — cast a spell you have slots for",
  "- inventory — list carried items and load",
  "- status — show HP, AAC, conditions, load, and movement",
  "- whoami — show your bound character",
  "- help — this message",
].join("\n");

/** Build the text result for a meta intent; no logging or state mutation here. */
export function buildMetaResult(state, intent, player) {
  const verb = intent.verb;
  const direct = String(intent.direct ?? "").trim();
  const indirect = String(intent.indirect ?? "").trim();

  if (verb === "look") {
    if (indirect || (direct && direct.toLowerCase() !== "around")) return argumentError(verb, direct || indirect);
    return look(state, player);
  }
  if (hasArgs(intent)) return argumentError(verb, direct || indirect);
  switch (verb) {
    case "inventory": return inventory(player);
    case "status": return status(state, player);
    case "whoami": return whoami(player);
    case "help": return { ok: true, status: "ok", message: HELP, events: [] };
    default: return { ok: false, status: "unknown", message: `Unknown text command "${verb}".`, events: [] };
  }
}
