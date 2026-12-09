/* Player records, OSR slot encumbrance, linked-token sync, and the Party panel. */

import { DEFAULT_MAX_SLOTS, clamp, uid } from "./core.js";
import { confirmDialog, escapeHtml, openFormDialog, toast } from "./ui.js";

export const CONDITION_PRESETS = [
  "Poisoned", "Encumbered", "Darkvision", "Blinded", "Deafened", "Frightened", "Prone", "Exhausted",
];

/* --------------------------------------------------------------------------
   Encumbrance
   -------------------------------------------------------------------------- */

/** Total slots carried: slot size times quantity. */
export function usedSlots(player) {
  const inventory = Array.isArray(player?.inventory) ? player.inventory : [];
  return inventory.reduce(
    (total, item) => total + (Number(item.slots) || 0) * (Number(item.qty) || 1),
    0,
  );
}

/** Slot capacity and the derived OSR encumbrance state. */
export function encumbrance(player) {
  const max = Math.max(1, Math.round(Number(player?.maxSlots) || DEFAULT_MAX_SLOTS));
  const used = Math.round(usedSlots(player) * 10) / 10;
  return {
    used,
    max,
    ratio: used / max,
    encumbered: used > max,
    overloaded: used > max * 1.5,
  };
}

/* --------------------------------------------------------------------------
   Record management
   -------------------------------------------------------------------------- */

export function createPlayerRecord({
  id = null,
  name = "Adventurer",
  ac = "",
  maxSlots = DEFAULT_MAX_SLOTS,
  hp = 10,
  tokenId = null,
} = {}) {
  const max = clamp(Math.round(Number(hp) || 10), 1, 100_000);
  return {
    id: id ?? uid("player"),
    name: String(name).trim().slice(0, 120) || "Adventurer",
    tokenId: tokenId || null,
    hp: { current: max, max },
    ac: String(ac).trim().slice(0, 24),
    maxSlots: clamp(Math.round(Number(maxSlots) || DEFAULT_MAX_SLOTS), 1, 99),
    statusEffects: [],
    inventory: [],
    spellSlots: {},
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
  if (patch.ac !== undefined) player.ac = String(patch.ac).trim().slice(0, 24);
  if (patch.maxSlots !== undefined) {
    const raw = Number(patch.maxSlots);
    player.maxSlots = clamp(Number.isFinite(raw) ? Math.round(raw) : DEFAULT_MAX_SLOTS, 1, 99);
  }
  if (patch.tokenId !== undefined) {
    const nextId = patch.tokenId || null;
    player.tokenId = nextId && state.tokens.some((token) => token.id === nextId) ? nextId : null;
  }
  if (patch.hp && typeof patch.hp === "object") {
    const max = clamp(Math.round(Number(patch.hp.max ?? player.hp.max) || 1), 1, 100_000);
    const current = clamp(Math.round(Number(patch.hp.current ?? player.hp.current) || 0), 0, max);
    player.hp = { current, max };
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
  name, slots = 1, qty = 1, description = "",
  itemId = null, onUseEffect = null, combinesWith = [],
} = {}) {
  const player = state.players.find((candidate) => candidate.id === id);
  const itemName = String(name ?? "").trim().slice(0, 120);
  if (!player || !itemName) return null;
  if (player.inventory.length >= 100) return null;
  const item = {
    id: uid("item"),
    name: itemName,
    slots: Math.round(clamp(Number(slots) || 0, 0, 100) * 10) / 10,
    qty: clamp(Math.round(Number(qty) || 1), 1, 999),
    description: String(description ?? "").slice(0, 2000),
    itemId: typeof itemId === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(itemId) ? itemId : null,
    onUseEffect: ["light", "unlock", "consume"].includes(onUseEffect) ? onUseEffect : null,
    combinesWith: Array.isArray(combinesWith)
      ? combinesWith.filter((entry) => typeof entry === "string").slice(0, 10)
      : [],
  };
  player.inventory.push(item);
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

function formatSlots(value) {
  const rounded = Math.round(Number(value) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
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
        case "edit-player": this.openPlayerForm(player); break;
        case "delete-player": this.deletePlayer(player); break;
        case "hp": this.changeHp(player, Number(actionEl.dataset.delta)); break;
        case "remove-condition": this.changeCondition(player, actionEl.dataset.condition, false); break;
        case "add-item": this.openItemForm(player); break;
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
      subtitle: "Track HP, AC, conditions, and OSR slot capacity, and link a P-badge token.",
      submitLabel: player ? "Save player" : "Add player",
      fields: [
        { name: "name", label: "Name", type: "text", value: player?.name ?? "", required: true, autofocus: true, placeholder: "e.g. Aria" },
        { name: "ac", label: "Armour class", type: "text", value: player?.ac ?? "", placeholder: "e.g. 12", half: true },
        {
          name: "maxSlots", label: "Encumbrance slots", type: "number",
          value: player?.maxSlots ?? DEFAULT_MAX_SLOTS, min: 1, max: 99, step: 1, half: true,
          help: "Slot capacity; carrying more slots makes the PC encumbered.",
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
        maxSlots: values.maxSlots,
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
        maxSlots: values.maxSlots,
        hp: values.hpMax,
        tokenId: values.tokenId,
      });
      syncPlayerToLinks(this.state, record);
      this.commit();
      toast(`${record.name} joined the party.`, "success", 2400);
    }
  }

  async openItemForm(player) {
    if (!player) return;
    const values = await openFormDialog({
      title: `Add item for ${player.name}`,
      subtitle: "Slots count toward OSR encumbrance; quantity multiplies the slot cost.",
      submitLabel: "Add item",
      fields: [
        { name: "name", label: "Item", type: "text", value: "", required: true, autofocus: true, placeholder: "e.g. Rope (50 ft)" },
        { name: "slots", label: "Slots each", type: "number", value: 1, min: 0, max: 100, step: 0.5, half: true },
        { name: "qty", label: "Quantity", type: "number", value: 1, min: 1, max: 999, step: 1, half: true },
        { name: "description", label: "Notes", type: "textarea", value: "", rows: 2 },
      ],
    });
    if (!values) return;
    if (!addInventoryItem(this.state, player.id, values)) {
      toast("Give the item a name first.", "warning", 3000);
      return;
    }
    this.commit();
    toast(`Added ${values.name} to ${player.name}.`, "info", 2200);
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
          <p class="panel-sub">HP, AC, conditions, and OSR slot encumbrance</p>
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
        <p>Add each character to track HP, AC, conditions, inventory, and OSR encumbrance.</p>
      </div>
    `;
  }

  card(player) {
    const slots = encumbrance(player);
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
          <span class="inventory-meta">×${item.qty} · ${formatSlots((Number(item.slots) || 0) * (Number(item.qty) || 1))} slot${(Number(item.slots) || 0) * (Number(item.qty) || 1) === 1 ? "" : "s"}</span>
          <button type="button" class="icon-btn chip-x gm-only" data-action="remove-item" data-item-id="${item.id}" title="Remove ${escapeHtml(item.name)}">×</button>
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
            <span class="player-sub">AC ${escapeHtml(player.ac || "—")} · ${slots.used} / ${slots.max} slots</span>
          </div>
          <div class="player-menu gm-only">
            <button type="button" class="icon-btn" data-action="edit-player" title="Edit player" aria-label="Edit ${escapeHtml(player.name)}">✎</button>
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
            <span>Encumbrance</span>
            <span class="slot-count ${slots.encumbered ? "is-over" : ""}">${slots.used} / ${slots.max}</span>
          </div>
          <div class="slot-track" role="progressbar" aria-label="${escapeHtml(player.name)} encumbrance" aria-valuemin="0" aria-valuemax="${slots.max}" aria-valuenow="${slots.used}">
            <div class="slot-fill ${slots.encumbered ? "is-over" : ""}" style="width:${Math.min(100, slots.ratio * 100)}%"></div>
          </div>
          ${slots.encumbered ? `<span class="condition-chip is-warn">${slots.overloaded ? "Overloaded" : "Encumbered"}</span>` : ""}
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
