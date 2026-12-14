/* Interactive text-adventure command bar: parser, handlers, log, and panel. */

import { uid, nowIso } from "./core.js";
import { addInventoryItem } from "./players.js";
import { MAX_CAPACITY_CN, encumbranceState, movementRates } from "./osr-rules.js";
import { escapeHtml, toast } from "./ui.js";

export const VERBS = ["examine", "pickup", "drop", "combine", "cast", "use"];

export const VERB_ALIASES = {
  examine: "examine", x: "examine", look: "examine", inspect: "examine", check: "examine",
  pickup: "pickup", get: "pickup", take: "pickup", grab: "pickup",
  drop: "drop", put: "drop", discard: "drop",
  combine: "combine", craft: "combine", mix: "combine",
  cast: "cast", invoke: "cast",
  use: "use", apply: "use",
};

export const EXAMINE_SQUARES = 6;

export const SPELLS = {
  light: { name: "Light", level: 1, seconds: 3600, category: "spell" },
  "detect magic": { name: "Detect Magic", level: 1, seconds: 600, category: "spell" },
  sleep: { name: "Sleep", level: 1, seconds: 600, category: "spell" },
  shield: { name: "Shield", level: 1, seconds: 600, category: "spell" },
  "magic missile": { name: "Magic Missile", level: 1, seconds: 0, category: "spell" },
};

export const LIGHT_ITEMS = { torch: 3600, lantern: 14400, candle: 1800 };

export const RECIPES = [
  {
    inputs: ["pole", "hook"],
    output: { itemId: "grappling-hook", name: "Grappling Hook", weight: 100, notes: "A pole and hook lashed together." },
  },
  {
    inputs: ["rope", "hook"],
    output: { itemId: "grappling-hook", name: "Grappling Hook", weight: 100, notes: "A rope and hook ready to throw." },
  },
];

/* --------------------------------------------------------------------------
   Parsing
   -------------------------------------------------------------------------- */

function normalize(value) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function cleanTarget(value) {
  return String(value ?? "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^the\s+/i, "")
    .replace(/\s+/g, " ");
}

function splitTargets(rest, pattern) {
  return rest.split(pattern).map(cleanTarget).filter(Boolean);
}

export function parseCommand(input) {
  const raw = String(input ?? "").trim();
  if (!raw) return { ok: false, error: "Type a command, e.g. examine torch." };

  const match = raw.match(/^(\S+)\s*([\s\S]*)$/);
  const alias = match[1].toLowerCase();
  const verb = VERB_ALIASES[alias];
  if (!verb) {
    return { ok: false, error: `Unknown command "${alias}". Try examine, pickup, drop, combine, cast, or use.` };
  }

  const rest = match[2].trim();
  if (!rest) return { ok: false, error: `${verb[0].toUpperCase()}${verb.slice(1)} what?` };

  if (verb === "combine") {
    const parts = splitTargets(rest, /\s+(?:with|\+|and)\s+/i);
    if (parts.length < 2) return { ok: false, error: "Combine needs two items, e.g. combine pole with hook." };
    return { ok: true, verb, alias, target: parts[0], secondary: parts[1], raw };
  }
  if (verb === "use") {
    const parts = splitTargets(rest, /\s+on\s+/i);
    if (!parts.length) return { ok: false, error: "Use what?" };
    return { ok: true, verb, alias, target: parts[0], secondary: parts[1] ?? null, raw };
  }
  return { ok: true, verb, alias, target: cleanTarget(rest), secondary: null, raw };
}

/* --------------------------------------------------------------------------
   Context and lookups
   -------------------------------------------------------------------------- */

export function createCommandContext(state, actingPlayerId = null) {
  const player = state.players.find((candidate) => candidate.id === actingPlayerId) ?? null;
  const token = player ? state.tokens.find((candidate) => candidate.id === player.tokenId) ?? null : null;
  return {
    player,
    token,
    gridSize: Math.max(4, Number(state.map?.grid?.size) || 40),
  };
}

function namesMatch(name, query) {
  const haystack = normalize(name);
  const needle = normalize(query);
  if (!needle) return false;
  return haystack === needle || haystack.startsWith(needle) || haystack.includes(needle);
}

export function findInventoryItem(player, query) {
  const items = player?.inventory ?? [];
  return items.find((item) => normalize(item.name) === normalize(query))
    ?? items.find((item) => namesMatch(item.name, query))
    ?? null;
}

/** Visible map objects within reach of the acting token (or all, for the GM). */
export function listMapItems(state, context = createCommandContext(state, null)) {
  const entries = [];
  const radius = context.gridSize * EXAMINE_SQUARES;
  const nearby = (x, y) => !context.token || Math.hypot(x - context.token.x, y - context.token.y) <= radius;

  for (const token of state.tokens) {
    if (token.hidden) continue;
    if (!nearby(token.x, token.y)) continue;
    entries.push({
      kind: "token",
      id: token.id,
      entity: token,
      name: token.item?.name || token.name,
      description: token.item?.description || token.description || "",
      item: token.item,
    });
  }

  for (const note of state.map.notes.items) {
    if (context.player && !note.showToPlayers) continue;
    if (!nearby(note.x, note.y)) continue;
    entries.push({
      kind: "note",
      id: note.id,
      entity: note,
      name: note.item?.name || note.text.slice(0, 60),
      description: note.item?.description || note.text,
      item: note.item,
    });
  }
  return entries;
}

export function findMapItem(state, query, context) {
  const entries = listMapItems(state, context);
  return entries.find((entry) => normalize(entry.name) === normalize(query))
    ?? entries.find((entry) => namesMatch(entry.name, query))
    ?? null;
}

/** Target suggestions for the CLI datalist. */
export function suggestTargets(state, { actingPlayerId = null, verb = null, prefix = "" } = {}) {
  const context = createCommandContext(state, actingPlayerId);
  const names = new Set();
  if (verb === "cast") {
    for (const spell of Object.values(SPELLS)) names.add(spell.name);
  } else {
    for (const item of context.player?.inventory ?? []) names.add(item.name);
    for (const entry of listMapItems(state, context)) names.add(entry.name);
  }
  const query = normalize(prefix);
  return [...names]
    .filter((name) => name && (!query || normalize(name).includes(query)))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 12);
}

/* --------------------------------------------------------------------------
   State helpers
   -------------------------------------------------------------------------- */

export function appendCommandLog(state, text, { actor = "GM", ok = true } = {}) {
  if (!state.commands) state.commands = { log: [] };
  state.commands.log.push({
    id: uid("cmd"),
    text: String(text).slice(0, 1000),
    actor: String(actor).slice(0, 120),
    ok,
    at: nowIso(),
  });
  if (state.commands.log.length > 100) {
    state.commands.log.splice(0, state.commands.log.length - 100);
  }
  return state.commands.log[state.commands.log.length - 1];
}

function startTimer(state, { label, category = "custom", seconds }) {
  const duration = Math.max(1, Math.round(Number(seconds) || 0));
  const timer = {
    id: uid("timer"),
    label,
    category,
    durationSec: duration,
    remainingSec: duration,
    running: true,
    expired: false,
    notified: false,
    createdAt: nowIso(),
  };
  state.timers.items.push(timer);
  return timer;
}

function consumeItem(player, item, quantity = 1) {
  if (item.qty > quantity) {
    item.qty -= quantity;
    return;
  }
  player.inventory = player.inventory.filter((entry) => entry.id !== item.id);
}

function removeMapEntity(state, entry) {
  if (entry.kind === "token") {
    const tokenId = entry.id;
    state.tokens = state.tokens.filter((token) => token.id !== tokenId);
    for (const item of state.combat.items) if (item.tokenId === tokenId) item.tokenId = null;
    for (const player of state.players) if (player.tokenId === tokenId) player.tokenId = null;
  } else {
    state.map.notes.items = state.map.notes.items.filter((note) => note.id !== entry.id);
  }
}

function formatLoad(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  return Number.isInteger(number) ? String(number) : String(Number(number.toFixed(1)));
}

function loadChangeNote(player, before, after) {
  if (after.bracket === before.bracket && !(after.overloaded && after.usedCn > before.usedCn)) return "";
  if (after.overloaded) {
    return ` Load ${formatLoad(after.usedCn)} / ${MAX_CAPACITY_CN} cn — Overloaded; movement 0.`;
  }
  const rates = movementRates(player.movement?.baseExploration, after.usedCn);
  return ` Load ${formatLoad(after.usedCn)} / ${MAX_CAPACITY_CN} cn — ${after.label}; movement ${formatLoad(rates.exploration)}'/turn, ${formatLoad(rates.combat)}'/round, ${formatLoad(rates.overland)} mi/day.`;
}

function success(message, events = []) {
  return { ok: true, message, events };
}

function failure(message) {
  return { ok: false, message, events: [] };
}

/* --------------------------------------------------------------------------
   Handlers
   -------------------------------------------------------------------------- */

function handleExamine(state, parsed, context) {
  const carried = findInventoryItem(context.player, parsed.target);
  if (carried) {
    return success(`Examined ${carried.name}: ${carried.notes || "Nothing unusual."}`);
  }
  const object = findMapItem(state, parsed.target, context);
  if (object) {
    return success(`Examined ${object.name}: ${object.description || "Nothing unusual."}`);
  }
  return failure(`You see no "${parsed.target}" nearby.`);
}

function handlePickup(state, parsed, context) {
  if (!context.player) return failure("Acting as a player is required to pick things up.");
  const object = findMapItem(state, parsed.target, context);
  if (!object) return failure(`There is no "${parsed.target}" nearby.`);
  if (!object.item?.isTakeable) return failure(`${object.name} cannot be picked up.`);

  const metadata = object.item;
  const name = metadata.name || object.name;
  const before = encumbranceState(context.player.inventory);
  const added = addInventoryItem(state, context.player.id, {
    name,
    weight: metadata.weight ?? 0,
    qty: 1,
    notes: metadata.description || "",
    itemId: metadata.itemId,
    onUseEffect: metadata.onUseEffect,
    combinesWith: metadata.combinesWith,
  });
  if (!added) return failure(`${context.player.name}'s pack is full.`);
  const after = encumbranceState(context.player.inventory);
  removeMapEntity(state, object);
  return success(`Picked up ${name}.${loadChangeNote(context.player, before, after)}`,
    ["players", "tokens", "notes", "map", "combat"]);
}

function handleDrop(state, parsed, context) {
  if (!context.player) return failure("Acting as a player is required to drop things.");
  const item = findInventoryItem(context.player, parsed.target);
  if (!item) return failure(`${context.player.name} is not carrying "${parsed.target}".`);
  if (!context.token) return failure(`${context.player.name} needs a linked token to drop items on the map.`);

  const name = item.name;
  const before = encumbranceState(context.player.inventory);
  state.map.notes.items.push({
    id: uid("note"),
    x: context.token.x,
    y: context.token.y,
    text: name,
    showToPlayers: true,
    item: {
      itemId: item.itemId ?? null,
      name,
      description: item.notes ?? "",
      isTakeable: true,
      combinesWith: [...(item.combinesWith ?? [])],
      onUseEffect: item.onUseEffect ?? null,
      weight: item.weight ?? 0,
      unlocked: false,
    },
    createdAt: nowIso(),
  });
  consumeItem(context.player, item, 1);
  const after = encumbranceState(context.player.inventory);
  return success(`Dropped ${name}.${loadChangeNote(context.player, before, after)}`, ["players", "notes"]);
}

function itemKeys(item) {
  return [normalize(item.itemId || ""), normalize(item.name)].filter(Boolean);
}

function handleCombine(state, parsed, context) {
  if (!context.player) return failure("Acting as a player is required to combine items.");
  const first = findInventoryItem(context.player, parsed.target);
  const second = findInventoryItem(context.player, parsed.secondary);
  if (!first || !second) {
    const missing = !first ? parsed.target : parsed.secondary;
    return failure(`Combine needs two carried items; "${missing}" is not in the pack.`);
  }
  if (first.id === second.id) return failure("Combine two different items.");

  const recipe = RECIPES.find(({ inputs }) => inputs.every((id) => [first, second].some((item) => itemKeys(item).includes(id))));
  if (!recipe) return failure(`${first.name} and ${second.name} do not combine.`);
  for (const [item, other] of [[first, second], [second, first]]) {
    if (!item.combinesWith?.length) continue;
    const allowed = item.combinesWith.map(normalize);
    if (!allowed.some((id) => itemKeys(other).includes(id))) {
      return failure(`${item.name} does not combine with ${other.name}.`);
    }
  }

  consumeItem(context.player, first, 1);
  consumeItem(context.player, second, 1);
  const output = addInventoryItem(state, context.player.id, recipe.output);
  return success(`Combined ${first.name} and ${second.name} into ${output.name}.`, ["players"]);
}

function handleCast(state, parsed, context) {
  if (!context.player) return failure("Acting as a player is required to cast spells.");
  const spell = SPELLS[normalize(parsed.target)];
  if (!spell) return failure(`Unknown spell "${parsed.target}".`);

  const levelKey = String(spell.level);
  const available = Number(context.player.spellSlots?.[levelKey] ?? 0);
  if (available <= 0) return failure(`${context.player.name} has no level ${spell.level} spell slots left.`);

  context.player.spellSlots[levelKey] = available - 1;
  const remaining = available - 1;
  let timerText = "";
  if (spell.seconds > 0) {
    startTimer(state, { label: spell.name, category: spell.category, seconds: spell.seconds });
    timerText = ` A ${Math.round(spell.seconds / 60)}-minute timer started.`;
  }
  return success(
    `${context.player.name} casts ${spell.name}. ${remaining} level ${spell.level} slot${remaining === 1 ? "" : "s"} left.${timerText}`,
    ["players", "timers"],
  );
}

function handleUse(state, parsed, context) {
  if (!context.player) return failure("Acting as a player is required to use items.");
  const item = findInventoryItem(context.player, parsed.target);
  if (!item) return failure(`${context.player.name} is not carrying "${parsed.target}".`);

  const targetEntry = parsed.secondary ? findMapItem(state, parsed.secondary, context) : null;
  if (parsed.secondary && !targetEntry) return failure(`There is no "${parsed.secondary}" nearby.`);

  if (item.onUseEffect === "unlock") {
    if (!targetEntry) return failure(`Use ${item.name} on what?`);
    if (!targetEntry.entity.item) {
      targetEntry.entity.item = {
        itemId: null, name: targetEntry.name, description: "", isTakeable: false,
        combinesWith: [], onUseEffect: null, weight: 0, unlocked: false,
      };
    }
    targetEntry.entity.item.unlocked = true;
    return success(`${context.player.name} unlocks ${targetEntry.name} with ${item.name}.`,
      ["notes", "tokens", "map"]);
  }

  const lightSeconds = LIGHT_ITEMS[normalize(item.itemId || item.name)]
    ?? (item.onUseEffect === "light" ? 3600 : 0);
  if (lightSeconds > 0) {
    startTimer(state, { label: item.name, category: "light", seconds: lightSeconds });
    consumeItem(context.player, item, 1);
    return success(`Lit ${item.name}. A ${Math.round(lightSeconds / 60)}-minute timer started.`, ["players", "timers"]);
  }

  if (item.onUseEffect === "consume") {
    consumeItem(context.player, item, 1);
    return success(`Used ${item.name}. It is consumed.`, ["players"]);
  }

  return failure(`${item.name} has no obvious use here.`);
}

const HANDLERS = {
  examine: handleExamine,
  pickup: handlePickup,
  drop: handleDrop,
  combine: handleCombine,
  cast: handleCast,
  use: handleUse,
};

/* --------------------------------------------------------------------------
   Execution
   -------------------------------------------------------------------------- */

export function runParsedCommand(state, parsed, { actingPlayerId = null } = {}) {
  const context = createCommandContext(state, actingPlayerId);
  const actor = context.player?.name ?? "GM";
  const result = HANDLERS[parsed.verb](state, parsed, context);
  const entry = appendCommandLog(state, result.message, { actor, ok: result.ok });
  return { ...result, parsed, actor, log: entry };
}

export function runCommand(state, input, { actingPlayerId = null } = {}) {
  const parsed = parseCommand(input);
  if (!parsed.ok) {
    const context = createCommandContext(state, actingPlayerId);
    const actor = context.player?.name ?? "GM";
    const entry = appendCommandLog(state, parsed.error, { actor, ok: false });
    return { ok: false, message: parsed.error, events: [], parsed, actor, log: entry };
  }
  return runParsedCommand(state, parsed, { actingPlayerId });
}

/* --------------------------------------------------------------------------
   CLI panel
   -------------------------------------------------------------------------- */

export class CommandsUI {
  constructor(store) {
    this.store = store;
    this.root = document.getElementById("command-bar");
    this.form = document.getElementById("command-form");
    this.input = document.getElementById("command-input");
    this.actorSelect = document.getElementById("command-acting");
    this.logEl = document.getElementById("command-log");
    this.suggestions = document.getElementById("command-suggestions");
    this.toggle = document.getElementById("command-toggle");

    this.actingPlayerId = store.state.players[0]?.id ?? null;
    this.bind();
    this.syncActorOptions();
    this.render();
    for (const event of ["commands", "players", "replaced", "tokens", "notes"]) {
      this.store.on(event, () => {
        this.syncActorOptions();
        this.render();
      });
    }
  }

  bind() {
    this.form?.addEventListener("submit", (event) => {
      event.preventDefault();
      this.execute(this.input?.value ?? "");
    });
    this.input?.addEventListener("input", () => this.updateSuggestions());
    this.actorSelect?.addEventListener("change", () => {
      this.actingPlayerId = this.actorSelect.value || null;
      this.updateSuggestions();
    });
    this.toggle?.addEventListener("click", () => {
      const collapsed = this.root?.classList.toggle("is-collapsed");
      this.toggle.setAttribute("aria-expanded", String(!collapsed));
      this.toggle.textContent = collapsed ? "▸ Commands" : "▾ Commands";
    });
  }

  execute(text) {
    const value = String(text ?? "").trim();
    if (!value) return;
    const result = runCommand(this.store.state, value, { actingPlayerId: this.actingPlayerId });
    this.store.commit([...new Set(["commands", ...(result.events ?? [])])]);
    if (this.input) this.input.value = "";
    this.updateSuggestions();
    this.render();
    if (!result.ok) toast(result.message, "warning", 2800);
  }

  syncActorOptions() {
    if (!this.actorSelect) return;
    const players = this.store.state.players;
    if (this.actingPlayerId && !players.some((player) => player.id === this.actingPlayerId)) {
      this.actingPlayerId = players[0]?.id ?? null;
    }
    const options = [
      { value: "", label: "GM" },
      ...players.map((player) => ({ value: player.id, label: player.name })),
    ];
    this.actorSelect.innerHTML = options
      .map((option) => `<option value="${option.value}">${escapeHtml(option.label)}</option>`)
      .join("");
    this.actorSelect.value = this.actingPlayerId ?? "";
  }

  updateSuggestions() {
    if (!this.suggestions || !this.input) return;
    const parsed = parseCommand(this.input.value);
    const verb = parsed.ok ? parsed.verb : null;
    const prefix = this.input.value.replace(/^\S+\s*/, "").split(/\s+(?:with|on|\+|and)\s+/i).pop() ?? "";
    const names = suggestTargets(this.store.state, {
      actingPlayerId: this.actingPlayerId,
      verb,
      prefix,
    });
    this.suggestions.innerHTML = names
      .map((name) => `<option value="${escapeHtml(name)}"></option>`)
      .join("");
  }

  render() {
    if (!this.logEl) return;
    const entries = this.store.state.commands?.log ?? [];
    if (!entries.length) {
      this.logEl.innerHTML = '<li class="command-hint">Commands appear here. Try examine torch, pickup sword, combine pole with hook, or cast light.</li>';
      return;
    }
    this.logEl.innerHTML = entries.slice(-60)
      .map((entry) => `
        <li class="command-entry ${entry.ok ? "is-ok" : "is-error"}">
          <span class="command-actor">${escapeHtml(entry.actor)}</span>
          <span class="command-text">${escapeHtml(entry.text)}</span>
          <time class="command-time">${escapeHtml(new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</time>
        </li>
      `)
      .join("");
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }
}
