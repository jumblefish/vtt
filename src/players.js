/* Player records, coin-weight encumbrance, linked-token sync, and the Party panel. */

import { clamp, uid } from "./core.js";
import {
  ABILITY_KEYS,
  ABILITY_LABELS,
  DEFAULT_BASE_EXPLORATION,
  SAVE_DEFINITIONS,
  SAVE_LABELS,
  abilityModifier,
  baseMovementRates,
  charismaBonuses,
  effectiveAac,
  encumbranceState,
  languageBonus,
  literacyStatus,
  modifiedSaveTargetFor,
  movementRates,
  normalizeBaseAac,
  normalizeBaseExploration,
  openDoorsChance,
} from "./osr-rules.js";
import { confirmDialog, escapeHtml, openFormDialog, toast } from "./ui.js";

export const CONDITION_PRESETS = [
  "Poisoned", "Encumbered", "Blinded", "Deafened", "Frightened", "Prone", "Exhausted",
];

/* --------------------------------------------------------------------------
   Encumbrance
   -------------------------------------------------------------------------- */

/** Weight-based load summary for the Party card and sheet. */
export function encumbrance(player) {
  const load = encumbranceState(player?.inventory);
  return {
    used: load.usedCn,
    max: load.capacityCn,
    ratio: load.capacityCn > 0 ? load.usedCn / load.capacityCn : 0,
    bracket: load.bracket,
    label: load.label,
    multiplier: load.multiplier,
    encumbered: load.bracket !== "unencumbered",
    overloaded: load.overloaded,
  };
}

/* --------------------------------------------------------------------------
   Record management
   -------------------------------------------------------------------------- */

function defaultSaves() {
  const out = {};
  for (const { key, wis } of SAVE_DEFINITIONS) {
    out[key] = { base: 14, mod: 0, applyWis: wis };
  }
  return out;
}

function defaultAbilities() {
  const out = {};
  for (const key of ABILITY_KEYS) out[key] = 10;
  return out;
}

export function createPlayerRecord({
  id = null,
  playerName = "",
  name = "Adventurer",
  class: className = "",
  className: classNameOption = "",
  race = "",
  level = 1,
  xp = 0,
  ac = 10,
  hp = 10,
  tokenId = null,
  abilities = {},
  saves = null,
  movement = {},
  languages = null,
  traits = [],
  inventory = [],
  spellSlots = {},
  notes = "",
} = {}) {
  const max = clamp(Math.round(Number(hp) || 10), 1, 100_000);
  const scores = defaultAbilities();
  for (const key of ABILITY_KEYS) {
    if (abilities[key] !== undefined) scores[key] = clamp(Math.round(Number(abilities[key]) || 10), 3, 18);
  }
  const saveDefaults = defaultSaves();
  if (saves && typeof saves === "object") {
    for (const { key } of SAVE_DEFINITIONS) {
      const entry = saves[key];
      if (!entry || typeof entry !== "object") continue;
      saveDefaults[key] = {
        base: clamp(Math.round(Number(entry.base) || 14), 1, 20),
        mod: clamp(Math.round(Number(entry.mod) || 0), -10, 10),
        applyWis: key === "death" || key === "breath" ? false : entry.applyWis !== false,
      };
    }
  }
  const baseExploration = clamp(
    Math.round(Number(movement.baseExploration ?? DEFAULT_BASE_EXPLORATION) || 0),
    0,
    100_000,
  );
  return {
    id: id ?? uid("player"),
    playerName: String(playerName).trim().slice(0, 120),
    name: String(name).trim().slice(0, 120) || "Adventurer",
    class: String(className || classNameOption).trim().slice(0, 120),
    race: String(race).trim().slice(0, 120),
    level: clamp(Math.round(Number(level) || 1), 1, 100_000),
    xp: clamp(Math.round(Number(xp) || 0), 0, 1_000_000_000),
    tokenId: tokenId || null,
    hp: { current: max, max },
    ac: normalizeBaseAac(ac),
    statusEffects: [],
    traits: Array.isArray(traits)
      ? [...new Set(traits.map((trait) => String(trait).trim()).filter(Boolean))].slice(0, 20)
      : [],
    spellSlots: { ...spellSlots },
    abilities: scores,
    saves: saveDefaults,
    movement: { baseExploration },
    languages: Array.isArray(languages)
      ? [...new Set(languages.map((language) => String(language).trim()).filter(Boolean))].slice(0, 20)
      : ["Alignment", "Common"],
    inventory: Array.isArray(inventory) ? inventory : [],
    notes: String(notes).slice(0, 4000),
  };
}

export function addPlayer(state, options = {}) {
  const player = createPlayerRecord(options);
  state.players.push(player);
  return player;
}

export function removePlayer(state, id) {
  const index = state.players.findIndex((player) => player.id === id);
  if (index < 0) return false;
  state.players.splice(index, 1);
  return true;
}

export function updatePlayer(state, id, patch = {}) {
  const player = state.players.find((candidate) => candidate.id === id);
  if (!player) return null;
  if (patch.name !== undefined) {
    const name = String(patch.name).trim().slice(0, 120);
    if (name) player.name = name;
  }
  if (patch.playerName !== undefined) player.playerName = String(patch.playerName).trim().slice(0, 120);
  if (patch.className !== undefined || patch.class !== undefined) {
    player.class = String(patch.className ?? patch.class ?? "").trim().slice(0, 120);
  }
  if (patch.race !== undefined) player.race = String(patch.race).trim().slice(0, 120);
  if (patch.level !== undefined) player.level = clamp(Math.round(Number(patch.level) || 1), 1, 100_000);
  if (patch.xp !== undefined) player.xp = clamp(Math.round(Number(patch.xp) || 0), 0, 1_000_000_000);
  if (patch.ac !== undefined) player.ac = normalizeBaseAac(patch.ac);
  if (patch.notes !== undefined) player.notes = String(patch.notes).slice(0, 4000);
  if (patch.abilities && typeof patch.abilities === "object") {
    for (const key of ABILITY_KEYS) {
      if (patch.abilities[key] !== undefined) {
        player.abilities[key] = clamp(Math.round(Number(patch.abilities[key]) || 10), 3, 18);
      }
    }
  }
  if (patch.movement && typeof patch.movement === "object" && patch.movement.baseExploration !== undefined) {
    player.movement.baseExploration = clamp(
      Math.round(Number(patch.movement.baseExploration) || 0),
      0,
      100_000,
    );
  }
  if (patch.saves && typeof patch.saves === "object") {
    const currentSaves = player.saves ?? {};
    const nextSaves = {};
    for (const { key } of SAVE_DEFINITIONS) {
      const entry = patch.saves[key];
      const current = currentSaves[key] ?? {
        base: 14,
        mod: 0,
        applyWis: key !== "death" && key !== "breath",
      };
      const baseValue = entry?.base ?? current.base;
      const modValue = entry?.mod ?? current.mod;
      nextSaves[key] = {
        base: clamp(Number.isFinite(Number(baseValue)) ? Math.round(Number(baseValue)) : 14, 1, 20),
        mod: clamp(Number.isFinite(Number(modValue)) ? Math.round(Number(modValue)) : 0, -10, 10),
        applyWis: key === "death" || key === "breath"
          ? false
          : entry?.applyWis !== undefined ? Boolean(entry.applyWis) : current.applyWis !== false,
      };
    }
    player.saves = nextSaves;
  }
  if (Array.isArray(patch.languages)) {
    player.languages = [...new Set(patch.languages.map((entry) => String(entry).trim()).filter(Boolean))].slice(0, 20);
  }
  if (Array.isArray(patch.traits)) {
    player.traits = [...new Set(patch.traits.map((entry) => String(entry).trim()).filter(Boolean))].slice(0, 20);
  }
  if (patch.tokenId !== undefined) {
    const nextId = patch.tokenId || null;
    player.tokenId = nextId && state.tokens.some((token) => token.id === nextId) ? nextId : null;
  }
  if (patch.hp && typeof patch.hp === "object") {
    const max = clamp(Math.round(Number(patch.hp.max ?? player.hp.max) || 1), 1, 100_000);
    player.hp = {
      current: clamp(Math.round(Number(patch.hp.current ?? player.hp.current) || 0), 0, max),
      max,
    };
  }
  return player;
}

export function setPlayerHp(state, id, { current, max } = {}) {
  return updatePlayer(state, id, { hp: { current, max } });
}

export function linkPlayerToken(state, id, tokenId) {
  const player = updatePlayer(state, id, { tokenId });
  return player && player.tokenId === tokenId ? player : null;
}

/* --------------------------------------------------------------------------
   Conditions and inventory
   -------------------------------------------------------------------------- */

function cleanCondition(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
}

export function addCondition(state, id, value) {
  const player = state.players.find((candidate) => candidate.id === id);
  const condition = cleanCondition(value);
  if (!player || !condition) return false;
  if (player.statusEffects.includes(condition)) return false;
  if (player.statusEffects.length >= 20) return false;
  player.statusEffects.push(condition);
  return true;
}

export function removeCondition(state, id, condition) {
  const player = state.players.find((candidate) => candidate.id === id);
  if (!player) return false;
  const next = player.statusEffects.filter((entry) => entry !== condition);
  const changed = next.length !== player.statusEffects.length;
  player.statusEffects = next;
  return changed;
}

export function addInventoryItem(state, id, {
  name, weight = 0, qty = 1, notes = "", description = "",
  itemId = null, onUseEffect = null, combinesWith = [], equipped = true,
} = {}) {
  const player = state.players.find((candidate) => candidate.id === id);
  const itemName = String(name ?? "").trim().slice(0, 120);
  if (!player || !itemName) return null;
  if (player.inventory.length >= 100) return null;
  const computedWeight = Number(weight);
  const item = {
    id: uid("item"),
    itemId: typeof itemId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(itemId) ? itemId : null,
    name: itemName,
    qty: clamp(Math.round(Number(qty) || 1), 1, 999),
    weight: clamp(Number.isFinite(computedWeight) ? computedWeight : 0, 0, 100_000),
    equipped: equipped !== false,
    onUseEffect: ["light", "unlock", "consume"].includes(onUseEffect) ? onUseEffect : null,
    combinesWith: Array.isArray(combinesWith)
      ? combinesWith.filter((entry) => typeof entry === "string").slice(0, 10) : [],
    notes: String(notes ?? description ?? "").slice(0, 2000),
  };
  player.inventory.push(item);
  return item;
}

export function updateInventoryItem(state, id, itemId, patch = {}) {
  const player = state.players.find((candidate) => candidate.id === id);
  const item = player?.inventory.find((entry) => entry.id === itemId);
  if (!player || !item) return null;
  if (patch.name !== undefined) {
    const name = String(patch.name).trim().slice(0, 120);
    if (name) item.name = name;
  }
  if (patch.weight !== undefined) {
    item.weight = clamp(Number.isFinite(Number(patch.weight)) ? Number(patch.weight) : 0, 0, 100_000);
  }
  if (patch.qty !== undefined) {
    item.qty = clamp(Math.round(Number(patch.qty) || 1), 1, 999);
  }
  if (patch.notes !== undefined) item.notes = String(patch.notes).slice(0, 2000);
  if (patch.equipped !== undefined) item.equipped = Boolean(patch.equipped);
  return item;
}

export function removeInventoryItem(state, id, itemId) {
  const player = state.players.find((candidate) => candidate.id === id);
  if (!player) return false;
  const next = player.inventory.filter((item) => item.id !== itemId);
  const changed = next.length !== player.inventory.length;
  player.inventory = next;
  return changed;
}

/* --------------------------------------------------------------------------
   Linked token and combatant synchronisation
   -------------------------------------------------------------------------- */

function sameEffects(a, b) {
  return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
}

/** Push a player's HP, defeated state, and conditions to its token and combatant. */
export function syncPlayerToLinks(state, player) {
  if (!player) return { token: false, combat: false };
  let tokenChanged = false;
  let combatChanged = false;

  const token = state.tokens.find((candidate) => candidate.id === player.tokenId);
  if (token) {
    if (token.maxHp !== player.hp.max || token.hp !== player.hp.current) {
      token.maxHp = player.hp.max;
      token.hp = player.hp.current;
      tokenChanged = true;
    }
    const defeated = token.maxHp !== null && (token.hp ?? 0) <= 0;
    if (token.defeated !== defeated) {
      token.defeated = defeated;
      tokenChanged = true;
    }
    if (!sameEffects(token.statusEffects, player.statusEffects)) {
      token.statusEffects = [...player.statusEffects];
      tokenChanged = true;
    }
  }

  for (const item of state.combat.items) {
    if (!item.tokenId || item.tokenId !== player.tokenId) continue;
    let changed = false;
    if (item.maxHp !== null && (item.hp !== player.hp.current || item.maxHp !== player.hp.max)) {
      item.hp = player.hp.current;
      item.maxHp = player.hp.max;
      changed = true;
    }
    const defeated = item.maxHp !== null && (item.hp ?? 0) <= 0;
    if (item.defeated !== defeated) {
      item.defeated = defeated;
      changed = true;
    }
    if (!sameEffects(item.statusEffects, player.statusEffects)) {
      item.statusEffects = [...player.statusEffects];
      changed = true;
    }
    combatChanged = combatChanged || changed;
  }

  return { token: tokenChanged, combat: combatChanged };
}

/** Pull token HP into linked players (token inspector or combat edits). */
export function syncPlayerFromToken(state, token) {
  if (!token) return 0;
  let changed = 0;
  for (const player of state.players) {
    if (player.tokenId !== token.id) continue;
    const max = token.maxHp === null ? player.hp.max : token.maxHp;
    const current = token.maxHp === null ? clamp(player.hp.current, 0, max) : clamp(token.hp ?? 0, 0, max);
    if (player.hp.max !== max || player.hp.current !== current) {
      player.hp = { current, max };
      changed += 1;
    }
  }
  return changed;
}

/* --------------------------------------------------------------------------
   Party panel
   -------------------------------------------------------------------------- */

function signed(value) {
  const number = Number(value) || 0;
  return number >= 0 ? `+${number}` : String(number);
}

function identityLine(player) {
  const raceClass = [player.race, player.class].filter(Boolean).join(" ");
  return [player.playerName, raceClass, `Lv ${player.level || 1}`].filter(Boolean).join(" · ");
}

function abilityEffect(key, score) {
  const modifier = abilityModifier(score);
  switch (key) {
    case "str":
      return `Melee ${signed(modifier)} · Open doors ${openDoorsChance(score)}-in-6`;
    case "int":
      return `Bonus languages ${signed(languageBonus(score))} · ${literacyStatus(score)}`;
    case "wis":
      return `Magic saves ${signed(modifier)}`;
    case "dex":
      return `AAC ${signed(modifier)} · Missile ${signed(modifier)} · Initiative ${signed(modifier)}`;
    case "con":
      return `HP/HD ${signed(modifier)}`;
    case "cha": {
      const cha = charismaBonuses(score);
      return `Reaction ${signed(cha.reaction)} · Retainers ${cha.maxRetainers} · Loyalty ${cha.loyalty}`;
    }
    default:
      return "";
  }
}

function formatWeight(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  return Number.isInteger(number) ? String(number) : String(Number(number.toFixed(1)));
}

/** Display exact movement values without integer coercion; .5 values survive. */
function formatRate(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return "0";
  const rounded = Math.round(number * 100) / 100;
  return String(rounded);
}

export class PlayersUI {
  constructor(store) {
    this.store = store;
    this.root = document.getElementById("party-panel");
    this.bindEvents();
    this.render();
    for (const event of ["players", "replaced", "tokens", "combat", "view"]) {
      this.store.on(event, () => this.render());
    }
  }

  get state() { return this.store.state; }
  get players() { return this.state.players; }

  commit() {
    this.store.commit(["players", "tokens", "combat"]);
  }

  bindEvents() {
    if (!this.root) return;

    this.root.addEventListener("click", (event) => {
      const actionEl = event.target.closest("[data-action]");
      if (!actionEl || !this.root.contains(actionEl)) return;
      const action = actionEl.dataset.action;
      const playerId = actionEl.closest("[data-player-id]")?.dataset.playerId;
      const player = this.players.find((candidate) => candidate.id === playerId);
      switch (action) {
        case "add-player": this.openPlayerForm(); break;
        case "edit-player": this.openCharacterSheet(player); break;
        case "delete-player": this.deletePlayer(player); break;
        case "hp": this.changeHp(player, Number(actionEl.dataset.delta)); break;
        case "remove-condition": this.changeCondition(player, actionEl.dataset.condition, false); break;
        case "add-item": this.openItemForm(player); break;
        case "edit-item": this.openItemForm(player, player.inventory.find((item) => item.id === actionEl.dataset.itemId)); break;
        case "remove-item": this.removeItem(player, actionEl.dataset.itemId); break;
        default: break;
      }
    });

    this.root.addEventListener("submit", (event) => {
      const form = event.target.closest("[data-form='condition']");
      if (!form) return;
      event.preventDefault();
      const playerId = form.closest("[data-player-id]")?.dataset.playerId;
      const player = this.players.find((candidate) => candidate.id === playerId);
      const input = form.querySelector("input[name='condition']");
      if (!player || !input) return;
      if (this.changeCondition(player, input.value, true)) input.value = "";
      else input.select();
    });
  }

  async openPlayerForm(player = null) {
    const tokenOptions = [
      { value: "", label: "No token" },
      ...this.state.tokens
        .filter((token) => token.type === "player")
        .map((token) => ({ value: token.id, label: `${token.name}${token.hidden ? " (hidden)" : ""}` })),
    ];
    const values = await openFormDialog({
      title: player ? "Edit player" : "Add player",
      subtitle: "Track HP, AAC, conditions, and coin-weight encumbrance, and link a P-badge token.",
      submitLabel: player ? "Save player" : "Add player",
      fields: [
        { name: "name", label: "Name", type: "text", value: player?.name ?? "", required: true, autofocus: true, placeholder: "e.g. Aria" },
        {
          name: "ac", label: "Base AAC", type: "number",
          value: player?.ac ?? 10, min: 0, max: 30, step: 1, half: true,
          help: "Stored base armour/unarmoured AAC; DEX is applied on top.",
        },
        { name: "hpMax", label: "Max HP", type: "number", value: player?.hp.max ?? 10, min: 1, max: 100_000, step: 1, half: true },
        {
          name: "tokenId", label: "Linked token", type: "select",
          value: player?.tokenId ?? "", options: tokenOptions, half: true,
        },
      ],
    });
    if (!values) return;

    if (player) {
      updatePlayer(this.state, player.id, {
        name: values.name,
        ac: values.ac,
        tokenId: values.tokenId,
        hp: { max: values.hpMax, current: Math.min(player.hp.current, Number(values.hpMax) || 1) },
      });
      syncPlayerToLinks(this.state, player);
      this.commit();
      toast("Player updated.", "success", 2200);
    } else {
      const record = addPlayer(this.state, {
        name: values.name,
        ac: values.ac,
        hp: values.hpMax,
        tokenId: values.tokenId,
      });
      syncPlayerToLinks(this.state, record);
      this.commit();
      toast(`${record.name} joined the party.`, "success", 2400);
    }
  }

  openCharacterSheet(player) {
    if (!player) return;
    if (document.body.classList.contains("player-view")) return;

    const scoreOf = (key) => player.abilities?.[key] ?? 10;
    const saveOf = (key, wis) => player.saves?.[key] ?? { base: 14, mod: 0, applyWis: wis };
    const selectedToken = player.tokenId ?? "";
    const tokenOptions = [
      { value: "", label: "No token" },
      ...this.state.tokens
        .filter((token) => token.type === "player" || token.id === selectedToken)
        .map((token) => ({ value: token.id, label: `${token.name}${token.hidden ? " (hidden)" : ""}` })),
    ];

    const field = (name, label, value, {
      type = "text", min, max, step, half = false,
    } = {}) => {
      const attrs = [
        type ? `type="${type}"` : "",
        min !== undefined ? `min="${min}"` : "",
        max !== undefined ? `max="${max}"` : "",
        step !== undefined ? `step="${step}"` : "",
      ].filter(Boolean).join(" ");
      return `
        <div class="form-field${half ? " half" : ""}">
          <label for="sheet-${name}">${label}</label>
          <input id="sheet-${name}" class="input" name="${name}" ${attrs} value="${escapeHtml(String(value ?? ""))}" />
        </div>`;
    };

    const chipMarkup = (kind, values) => (
      values.length
        ? values.map((value, index) => `
            <span class="sheet-chip">${escapeHtml(value)}<button type="button" class="chip-x" data-chip-remove="${kind}" data-chip-index="${index}" title="Remove ${escapeHtml(value)}">×</button></span>
          `).join("")
        : '<span class="inventory-empty">None</span>'
    );

    const abilityCells = ABILITY_KEYS.map((key) => `
      <div class="ability-cell">
        <label for="sheet-ability-${key}">${ABILITY_LABELS[key]}</label>
        <input id="sheet-ability-${key}" class="input ability-score" type="number" name="ability-${key}" data-ability-input="${key}" min="3" max="18" step="1" value="${scoreOf(key)}" />
        <div class="ability-mod" data-ability-mod="${key}">${signed(abilityModifier(scoreOf(key)))}</div>
        <div class="ability-effect" data-ability-effect="${key}">${escapeHtml(abilityEffect(key, scoreOf(key)))}</div>
      </div>
    `).join("");

    const saveRows = SAVE_DEFINITIONS.map(({ key, wis }) => {
      const save = saveOf(key, wis);
      const target = modifiedSaveTargetFor(save, { category: key, wis: scoreOf("wis") });
      return `
        <tr data-save-row="${key}">
          <th scope="row">${escapeHtml(SAVE_LABELS[key] || key)}</th>
          <td><input class="input save-input" type="number" name="save-${key}-base" data-save-base="${key}" min="1" max="20" step="1" value="${save.base}" /></td>
          <td><input class="input save-input" type="number" name="save-${key}-mod" data-save-mod="${key}" min="-10" max="10" step="1" value="${save.mod}" /></td>
          <td>${wis
            ? `<label class="check-inline"><input type="checkbox" data-save-wis="${key}" ${save.applyWis !== false ? "checked" : ""} /> WIS</label>`
            : '<span class="sheet-muted">—</span>'}</td>
          <td class="save-target" data-save-target="${key}">${target}</td>
        </tr>`;
    }).join("");

    const tokenSelect = `
      <div class="form-field">
        <label for="sheet-tokenId">Linked token</label>
        <select id="sheet-tokenId" class="select" name="tokenId">
          ${tokenOptions.map((option) => `<option value="${escapeHtml(option.value)}" ${option.value === selectedToken ? "selected" : ""}>${escapeHtml(option.label)}</option>`).join("")}
        </select>
      </div>`;

    const dialog = document.createElement("dialog");
    dialog.className = "modal sheet-modal";
    dialog.innerHTML = `
      <form class="sheet-form" novalidate>
        <div class="modal-head">
          <div class="modal-head-text">
            <h2 class="modal-title">${escapeHtml(player.name)} — Character sheet</h2>
            <p class="modal-sub">${escapeHtml(identityLine(player))}</p>
          </div>
          <button type="button" class="icon-btn modal-close" aria-label="Close">×</button>
        </div>
        <div class="modal-body sheet-body">
          <p class="form-error" hidden></p>

          <section class="sheet-section">
            <h3 class="sheet-section-title">Identity &amp; progression</h3>
            <div class="sheet-grid">
              ${field("playerName", "Player name", player.playerName)}
              ${field("name", "Character name", player.name)}
              ${field("class", "Class", player.class)}
              ${field("race", "Race", player.race)}
              ${field("level", "Level", player.level, { type: "number", min: 1, max: 100000, step: 1 })}
              ${field("xp", "Experience", player.xp, { type: "number", min: 0, max: 1000000000, step: 1 })}
            </div>
            <div class="sheet-grid two">
              ${field("hpMax", "Max HP", player.hp.max, { type: "number", min: 1, max: 100000, step: 1 })}
              ${field("hpCurrent", "Current HP", player.hp.current, { type: "number", min: 0, max: 100000, step: 1 })}
              ${tokenSelect}
            </div>
            <div class="form-field">
              <label for="sheet-notes">GM-only notes</label>
              <textarea id="sheet-notes" class="textarea" name="notes" rows="2">${escapeHtml(player.notes ?? "")}</textarea>
            </div>
          </section>

          <section class="sheet-section">
            <h3 class="sheet-section-title">Languages <span class="sheet-hint" data-language-hint></span></h3>
            <div class="chip-editor">
              <div class="sheet-chips" data-chips="languages">${chipMarkup("languages", player.languages ?? [])}</div>
              <div class="chip-add">
                <input class="input" data-chip-input="languages" maxlength="40" placeholder="Add a language" aria-label="Add a language" />
                <button type="button" class="btn btn-small" data-chip-add="languages">Add</button>
              </div>
            </div>
          </section>

          <section class="sheet-section">
            <h3 class="sheet-section-title">Traits <span class="sheet-hint">Innate or racial abilities such as Infravision</span></h3>
            <div class="chip-editor">
              <div class="sheet-chips" data-chips="traits">${chipMarkup("traits", player.traits ?? [])}</div>
              <div class="chip-add">
                <input class="input" data-chip-input="traits" maxlength="40" placeholder="Add a trait" aria-label="Add a trait" />
                <button type="button" class="btn btn-small" data-chip-add="traits">Add</button>
              </div>
            </div>
          </section>

          <section class="sheet-section">
            <h3 class="sheet-section-title">Abilities</h3>
            <div class="ability-grid">${abilityCells}</div>
          </section>

          <section class="sheet-section">
            <h3 class="sheet-section-title">AAC (Ascending AC)</h3>
            <div class="aac-row">
              <div class="form-field">
                <label for="sheet-ac">Base AAC</label>
                <input id="sheet-ac" class="input" type="number" name="ac" min="0" max="30" step="1" value="${player.ac ?? 10}" />
              </div>
              <div class="aac-readout">
                <span class="sheet-muted">Effective AAC</span>
                <strong data-aac>${effectiveAac(player.ac, scoreOf("dex"))}</strong>
                <span class="sheet-hint" data-aac-breakdown></span>
              </div>
              <button type="button" class="btn btn-small" data-action="unarmored">Base 10</button>
            </div>
            <p class="sheet-hint">AAC = stored base + DEX modifier. DEX applies even while armoured; the stored base is never rewritten automatically.</p>
          </section>

          <section class="sheet-section">
            <h3 class="sheet-section-title">Movement <span class="sheet-hint">Exact rates; no rounding</span></h3>
            <div class="movement-config">
              <div class="form-field">
                <label for="sheet-baseExploration">Base exploration (ft/turn)</label>
                <input id="sheet-baseExploration" class="input" type="number" name="baseExploration" min="0" max="100000" step="1" value="${player.movement?.baseExploration ?? 120}" />
              </div>
              <div class="movement-load">
                <span class="sheet-muted">Current load</span>
                <strong data-movement-load></strong>
                <span class="load-badge" data-movement-bracket></span>
              </div>
            </div>
            <table class="movement-table">
              <thead>
                <tr><th scope="col">Rate</th><th scope="col">Base</th><th scope="col">Encumbered</th></tr>
              </thead>
              <tbody>
                <tr><th scope="row">Exploration (ft/turn)</th><td data-base-exploration></td><td data-current-exploration></td></tr>
                <tr><th scope="row">Combat (ft/round)</th><td data-base-combat></td><td data-current-combat></td></tr>
                <tr><th scope="row">Overland (mi/day)</th><td data-base-overland></td><td data-current-overland></td></tr>
              </tbody>
            </table>
          </section>

          <section class="sheet-section">
            <h3 class="sheet-section-title">Saving throws</h3>
            <table class="saves-table">
              <thead>
                <tr><th scope="col">Category</th><th scope="col">Base</th><th scope="col">Mod</th><th scope="col">WIS</th><th scope="col">Modified</th></tr>
              </thead>
              <tbody>${saveRows}</tbody>
            </table>
            <p class="sheet-hint">Roll d20 ≥ the modified target. WIS never modifies Death/Poison or Breath Weapon.</p>
          </section>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-quiet sheet-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">Save sheet</button>
        </div>
      </form>
    `;
    document.body.appendChild(dialog);
    dialog.showModal();

    const form = dialog.querySelector("form");
    const errorEl = dialog.querySelector(".form-error");
    const chips = {
      languages: [...(player.languages ?? [])],
      traits: [...(player.traits ?? [])],
    };
    const input = (name) => form.elements.namedItem(name);
    const readAbilities = () => {
      const abilities = {};
      for (const key of ABILITY_KEYS) abilities[key] = Number(input(`ability-${key}`)?.value) || 10;
      return abilities;
    };
    const readSaves = () => {
      const saves = {};
      for (const { key, wis } of SAVE_DEFINITIONS) {
        saves[key] = {
          base: Number(input(`save-${key}-base`)?.value) || 14,
          mod: Number(input(`save-${key}-mod`)?.value) || 0,
          applyWis: wis ? Boolean(dialog.querySelector(`[data-save-wis="${key}"]`)?.checked) : false,
        };
      }
      return saves;
    };
    const renderChips = (kind) => {
      const target = dialog.querySelector(`[data-chips="${kind}"]`);
      if (!target) return;
      target.innerHTML = chipMarkup(kind, chips[kind]);
    };
    const addChip = (kind) => {
      const inputEl = dialog.querySelector(`[data-chip-input="${kind}"]`);
      const value = String(inputEl?.value ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      if (!value) return;
      if (!chips[kind].includes(value) && chips[kind].length < 20) chips[kind].push(value);
      if (inputEl) inputEl.value = "";
      renderChips(kind);
    };
    const refresh = () => {
      const abilities = readAbilities();
      for (const key of ABILITY_KEYS) {
        const modEl = dialog.querySelector(`[data-ability-mod="${key}"]`);
        const effectEl = dialog.querySelector(`[data-ability-effect="${key}"]`);
        if (modEl) modEl.textContent = signed(abilityModifier(abilities[key]));
        if (effectEl) effectEl.textContent = abilityEffect(key, abilities[key]);
      }
      const acBase = normalizeBaseAac(input("ac")?.value);
      const dexMod = abilityModifier(abilities.dex);
      const effective = dialog.querySelector("[data-aac]");
      const breakdown = dialog.querySelector("[data-aac-breakdown]");
      if (effective) effective.textContent = String(effectiveAac(acBase, abilities.dex));
      if (breakdown) breakdown.textContent = `base ${acBase} + DEX ${signed(dexMod)}`;
      const languageHint = dialog.querySelector("[data-language-hint]");
      if (languageHint) {
        languageHint.textContent = `Bonus languages ${signed(languageBonus(abilities.int))} · ${literacyStatus(abilities.int)}`;
      }
      const saves = readSaves();
      for (const { key } of SAVE_DEFINITIONS) {
        const cell = dialog.querySelector(`[data-save-target="${key}"]`);
        if (cell) cell.textContent = String(modifiedSaveTargetFor(saves[key], { category: key, wis: abilities.wis }));
      }
      const baseExploration = normalizeBaseExploration(input("baseExploration")?.value);
      const base = baseMovementRates(baseExploration);
      const load = encumbranceState(player.inventory);
      const current = movementRates(baseExploration, load.usedCn);
      const setRate = (selector, value) => {
        const cell = dialog.querySelector(selector);
        if (cell) cell.textContent = formatRate(value);
      };
      setRate("[data-base-exploration]", base.exploration);
      setRate("[data-base-combat]", base.combat);
      setRate("[data-base-overland]", base.overland);
      setRate("[data-current-exploration]", current.exploration);
      setRate("[data-current-combat]", current.combat);
      setRate("[data-current-overland]", current.overland);
      const loadEl = dialog.querySelector("[data-movement-load]");
      if (loadEl) loadEl.textContent = `${formatWeight(load.usedCn)} / ${formatWeight(load.capacityCn)} cn`;
      const bracketEl = dialog.querySelector("[data-movement-bracket]");
      if (bracketEl) {
        bracketEl.textContent = current.label;
        bracketEl.className = `load-badge ${current.bracket}`;
      }
    };
    const close = () => {
      if (dialog.open) dialog.close();
      dialog.remove();
    };
    const showError = (message) => {
      errorEl.textContent = message;
      errorEl.hidden = false;
    };

    form.addEventListener("input", refresh);
    form.addEventListener("change", refresh);
    form.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      const chipInput = event.target.closest("[data-chip-input]");
      if (!chipInput) return;
      event.preventDefault();
      addChip(chipInput.dataset.chipInput);
    });
    dialog.addEventListener("click", (event) => {
      if (event.target.closest(".modal-close") || event.target.closest(".sheet-cancel")) {
        close();
        return;
      }
      const add = event.target.closest("[data-chip-add]");
      if (add) {
        addChip(add.dataset.chipAdd);
        return;
      }
      const remove = event.target.closest("[data-chip-remove]");
      if (remove) {
        const kind = remove.dataset.chipRemove;
        chips[kind].splice(Number(remove.dataset.chipIndex), 1);
        renderChips(kind);
        return;
      }
      const unarmored = event.target.closest("[data-action='unarmored']");
      if (unarmored) {
        input("ac").value = "10";
        refresh();
        return;
      }
      if (event.target === dialog) {
        const rect = dialog.getBoundingClientRect();
        const inside = event.clientX >= rect.left && event.clientX <= rect.right
          && event.clientY >= rect.top && event.clientY <= rect.bottom;
        if (!inside) close();
      }
    });
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = String(input("name")?.value ?? "").trim();
      if (!name) {
        showError("Character name is required.");
        input("name")?.focus();
        return;
      }
      const hpMax = Math.max(1, Math.round(Number(input("hpMax")?.value) || 1));
      const hpCurrent = clamp(Math.round(Number(input("hpCurrent")?.value) || 0), 0, hpMax);
      updatePlayer(this.state, player.id, {
        playerName: String(input("playerName")?.value ?? "").trim(),
        name,
        class: String(input("class")?.value ?? "").trim(),
        race: String(input("race")?.value ?? "").trim(),
        level: Number(input("level")?.value) || 1,
        xp: Number(input("xp")?.value) || 0,
        ac: normalizeBaseAac(input("ac")?.value),
        abilities: readAbilities(),
        saves: readSaves(),
        languages: chips.languages,
        traits: chips.traits,
        movement: { baseExploration: normalizeBaseExploration(input("baseExploration")?.value) },
        hp: { current: hpCurrent, max: hpMax },
        tokenId: String(input("tokenId")?.value ?? ""),
        notes: String(input("notes")?.value ?? ""),
      });
      syncPlayerToLinks(this.state, player);
      this.commit();
      close();
      toast(`${name}'s character sheet saved.`, "success", 2200);
    });

    refresh();
    requestAnimationFrame(() => input("playerName")?.focus());
  }

  async openItemForm(player, item = null) {
    if (!player) return;
    const editing = Boolean(item);
    const values = await openFormDialog({
      title: editing ? `Edit ${item.name}` : `Add item for ${player.name}`,
      subtitle: "Weight is in OSR coins (cn); quantity multiplies the carried weight.",
      submitLabel: editing ? "Save item" : "Add item",
      fields: [
        { name: "name", label: "Item", type: "text", value: item?.name ?? "", required: true, autofocus: true, placeholder: "e.g. Rope (50 ft)" },
        { name: "weight", label: "Weight each (cn)", type: "number", value: item?.weight ?? 100, min: 0, max: 100_000, step: 1, half: true },
        { name: "qty", label: "Quantity", type: "number", value: item?.qty ?? 1, min: 1, max: 999, step: 1, half: true },
        { name: "equipped", label: "Equipped", type: "checkbox", value: item?.equipped !== false, half: true, help: "Carried and ready to use." },
        { name: "notes", label: "Notes", type: "textarea", value: item?.notes ?? "", rows: 2 },
      ],
    });
    if (!values) return;
    if (editing) {
      updateInventoryItem(this.state, player.id, item.id, values);
      this.commit();
      toast(`${values.name} updated.`, "info", 2200);
    } else if (addInventoryItem(this.state, player.id, values)) {
      this.commit();
      toast(`Added ${values.name} to ${player.name}.`, "info", 2200);
    } else {
      toast("Give the item a name first.", "warning", 3000);
    }
  }

  changeHp(player, delta) {
    if (!player || !Number.isFinite(delta)) return;
    setPlayerHp(this.state, player.id, { current: player.hp.current + delta });
    syncPlayerToLinks(this.state, player);
    this.commit();
  }

  changeCondition(player, value, adding) {
    if (!player) return false;
    const changed = adding
      ? addCondition(this.state, player.id, value)
      : removeCondition(this.state, player.id, value);
    if (!changed) return false;
    syncPlayerToLinks(this.state, player);
    this.commit();
    return true;
  }

  removeItem(player, itemId) {
    if (!player) return;
    if (!removeInventoryItem(this.state, player.id, itemId)) return;
    this.commit();
    toast("Item removed.", "info", 1800);
  }

  async deletePlayer(player) {
    if (!player) return;
    const ok = await confirmDialog({
      title: "Remove player?",
      message: `${player.name} will be removed from the Party tab. The linked token and any combatant stay on the map.`,
      confirmLabel: "Remove player",
      danger: true,
    });
    if (!ok) return;
    removePlayer(this.state, player.id);
    this.store.commit("players");
    toast(`${player.name} removed from the party.`, "info", 2200);
  }

  render() {
    if (!this.root) return;
    this.root.innerHTML = `
      <div class="party-head">
        <div class="panel-head-text">
          <h2 class="panel-title"><span class="panel-title-icon" aria-hidden="true">⚑</span> Party &amp; Status</h2>
          <p class="panel-sub">HP, AAC, conditions, and coin-weight encumbrance</p>
        </div>
        <span class="badge">${this.players.length}</span>
      </div>
      <div class="panel-body party-scroll">
        ${this.players.length ? this.players.map((player) => this.card(player)).join("") : this.emptyState()}
        <button type="button" class="btn btn-block gm-only" data-action="add-player" style="margin-top:4px">+ Add player</button>
      </div>
    `;
  }

  emptyState() {
    return `
      <div class="empty-state">
        <div class="empty-state-icon" aria-hidden="true">⚑</div>
        <strong>No players yet</strong>
        <p>Add each character to track HP, AAC, conditions, inventory, and coin-weight encumbrance.</p>
      </div>
    `;
  }

  card(player) {
    const load = encumbrance(player);
    const rates = movementRates(player.movement?.baseExploration, load.used);
    const aac = effectiveAac(player.ac, player.abilities?.dex ?? 10);
    const hpPct = player.hp.max > 0 ? clamp((player.hp.current / player.hp.max) * 100, 0, 100) : 0;
    const hpClass = player.hp.current <= 0 ? "is-dead" : hpPct <= 25 ? "is-critical" : hpPct <= 60 ? "is-wounded" : "";
    const link = this.state.tokens.find((token) => token.id === player.tokenId);
    const conditions = player.statusEffects
      .map((condition) => `
        <span class="condition-chip">${escapeHtml(condition)}<button type="button" class="chip-x gm-only" data-action="remove-condition" data-condition="${escapeHtml(condition)}" title="Remove ${escapeHtml(condition)}">×</button></span>
      `)
      .join("");
    const inventory = player.inventory
      .map((item) => `
        <li data-item-id="${item.id}">
          <span class="inventory-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
          <span class="inventory-meta">×${item.qty} · ${formatWeight((Number(item.weight) || 0) * (Number(item.qty) || 1))} cn</span>
          <button type="button" class="icon-btn chip-x gm-only" data-action="edit-item" data-item-id="${item.id}" title="Edit ${escapeHtml(item.name)}" aria-label="Edit ${escapeHtml(item.name)}">✎</button>
          <button type="button" class="icon-btn chip-x gm-only" data-action="remove-item" data-item-id="${item.id}" title="Remove ${escapeHtml(item.name)}" aria-label="Remove ${escapeHtml(item.name)}">×</button>
        </li>
      `)
      .join("");
    const spells = Object.entries(player.spellSlots || {})
      .filter(([, count]) => Number(count) > 0)
      .map(([level, count]) => `L${level}: ${count}`)
      .join(" · ");

    return `
      <article class="player-card" data-player-id="${player.id}">
        <div class="player-card-head">
          <span class="player-badge" aria-hidden="true">P</span>
          <div class="player-ident">
            <strong class="player-name">${escapeHtml(player.name)}</strong>
            <span class="player-sub player-ident-line">${escapeHtml(identityLine(player))}</span>
            <span class="player-sub">AAC ${aac} · ${formatWeight(load.used)} / ${formatWeight(load.max)} cn</span>
            <span class="player-sub player-move">Move ${formatRate(rates.exploration)}' / ${formatRate(rates.combat)}' · ${rates.label}</span>
          </div>
          <div class="player-menu gm-only">
            <button type="button" class="icon-btn" data-action="edit-player" title="Open character sheet" aria-label="Open character sheet for ${escapeHtml(player.name)}">✎</button>
            <button type="button" class="icon-btn" data-action="delete-player" title="Remove player" aria-label="Remove ${escapeHtml(player.name)}">×</button>
          </div>
        </div>

        <div class="player-hpbar">
          <div class="hp-track" role="progressbar" aria-label="${escapeHtml(player.name)} hit points" aria-valuemin="0" aria-valuemax="${player.hp.max}" aria-valuenow="${player.hp.current}">
            <div class="hp-fill ${hpClass}" style="width:${hpPct}%"></div>
          </div>
          <span class="player-hp-num ${hpPct <= 25 ? "is-low" : ""}"><strong>${player.hp.current}</strong>/${player.hp.max}</span>
        </div>
        <div class="player-hp-controls gm-only">
          <button type="button" class="hp-btn dmg" data-action="hp" data-delta="-5" title="Take 5 damage">−5</button>
          <button type="button" class="hp-btn dmg" data-action="hp" data-delta="-1" title="Take 1 damage">−1</button>
          <button type="button" class="hp-btn heal" data-action="hp" data-delta="1" title="Heal 1">+1</button>
          <button type="button" class="hp-btn heal" data-action="hp" data-delta="5" title="Heal 5">+5</button>
        </div>

        <div class="player-block">
          <div class="player-block-title"><span>Conditions</span></div>
          <div class="condition-list">
            ${conditions || '<span class="inventory-empty">None</span>'}
          </div>
          <form class="condition-form gm-only" data-form="condition" autocomplete="off">
            <input class="input" name="condition" maxlength="40" placeholder="Add condition" aria-label="Add condition for ${escapeHtml(player.name)}" />
            <button class="btn btn-small" type="submit">Add</button>
          </form>
        </div>

        <div class="player-block">
          <div class="player-block-title">
            <span>Encumbrance <span class="load-badge ${load.bracket}">${load.label}</span></span>
            <span class="slot-count ${load.encumbered ? "is-over" : ""}">${formatWeight(load.used)} / ${formatWeight(load.max)} cn</span>
          </div>
          <div class="slot-track" role="progressbar" aria-label="${escapeHtml(player.name)} encumbrance" aria-valuemin="0" aria-valuemax="${load.max}" aria-valuenow="${load.used}">
            <div class="slot-fill ${load.encumbered ? "is-over" : ""}" style="width:${Math.min(100, load.ratio * 100)}%"></div>
          </div>
          <ul class="inventory-list">
            ${inventory || '<li class="inventory-empty">No items carried.</li>'}
          </ul>
          <button type="button" class="link-btn gm-only" data-action="add-item">+ Add item</button>
        </div>

        ${spells ? `<div class="player-spells">Spell slots ${spells}</div>` : ""}
        <div class="player-link"><span>Token</span><span>${link ? escapeHtml(link.name) : "Not linked"}</span></div>
      </article>
    `;
  }
}
