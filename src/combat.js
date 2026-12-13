/* Combat tracker: side or individual initiative, HP, turn order, token sync. */

import { SIDE_LABELS, clamp, formatClock, rollDie, uid } from "./core.js";
import { confirmDialog, escapeHtml, openFormDialog, toast } from "./ui.js";
import { syncPlayerFromToken } from "./players.js";
import { abilityModifier, effectiveAac } from "./osr-rules.js";

const MAX_LOG = 40;

/** Public AAC/initiative defaults for the player linked to a token, if any. */
export function playerCombatDefaults(state, tokenId) {
  if (!tokenId) return null;
  const player = (state.players ?? []).find((candidate) => candidate.tokenId === tokenId);
  if (!player) return null;
  const dex = player.abilities?.dex ?? 10;
  return {
    ac: String(effectiveAac(player.ac, dex)),
    initMod: String(abilityModifier(dex)),
  };
}

export class CombatUI {
  constructor(store, mapView) {
    this.store = store;
    this.mapView = mapView;
    this.root = document.getElementById("combat-panel");

    this.store.on("combat", () => this.render());
    this.store.on("tokens", () => this.render());
    this.store.on("replaced", () => this.render());
    this.bindEvents();
    this.render();
  }

  get state() { return this.store.state; }
  get combat() { return this.store.state.combat; }
  get items() { return this.combat.items; }

  isAlive(item) {
    return !(item.maxHp !== null && item.hp !== null && item.hp <= 0);
  }

  sortedItems() {
    return [...this.items].sort((a, b) => {
      if (b.initiative !== a.initiative) return b.initiative - a.initiative;
      if (a.side !== b.side) return a.side === "party" ? -1 : 1;
      return (a.createdAt || "").localeCompare(b.createdAt || "");
    });
  }

  sideGroups() {
    return ["party", "monster"]
      .map((side) => ({
        side,
        initiative: this.combat.initiative[side] || 0,
        items: this.sortedItems().filter((item) => item.side === side),
      }))
      .filter((group) => group.items.length > 0)
      .sort((a, b) => {
        if (b.initiative !== a.initiative) return b.initiative - a.initiative;
        return a.side === "party" ? -1 : 1;
      });
  }

  activeTurnLabel() {
    if (!this.combat.active) return "Not started";
    if (this.combat.mode === "side") {
      if (!this.combat.activeSide) return "Choose a side";
      return SIDE_LABELS[this.combat.activeSide] || "—";
    }
    const item = this.items.find((i) => i.id === this.combat.activeId);
    return item ? item.name : "Choose a combatant";
  }

  livingTurnList() {
    const skip = this.combat.skipDefeated;
    if (this.combat.mode === "side") {
      const groups = this.sideGroups();
      return skip ? groups.filter((group) => group.items.some((item) => this.isAlive(item))) : groups;
    }
    const sorted = this.sortedItems();
    return skip ? sorted.filter((item) => this.isAlive(item)) : sorted;
  }

  bindEvents() {
    this.root.addEventListener("click", (event) => {
      const modeEl = event.target.closest("[data-combat-mode]");
      if (modeEl) {
        this.setMode(modeEl.dataset.combatMode);
        return;
      }
      const actionEl = event.target.closest("[data-combat-action]");
      if (!actionEl) return;
      const action = actionEl.dataset.combatAction;
      const itemId = actionEl.dataset.itemId;
      switch (action) {
        case "add": this.openCombatantForm(); break;
        case "edit": this.openCombatantForm(itemId); break;
        case "delete": this.deleteCombatant(itemId); break;
        case "start": this.startCombat(); break;
        case "end": this.endCombat(); break;
        case "next": this.moveTurn(1); break;
        case "prev": this.moveTurn(-1); break;
        case "reset": this.resetCombat(); break;
        case "roll-all": this.rollAll(); break;
        case "roll-side": this.rollSide(actionEl.dataset.side); break;
        case "roll-one": this.rollCombatant(itemId); break;
        case "hp": this.applyHp(itemId, Number(actionEl.dataset.delta)); break;
        case "hp-custom": this.applyCustomHp(itemId, Number(actionEl.dataset.sign)); break;
        default: break;
      }
    });

    this.root.addEventListener("change", (event) => {
      const target = event.target;
      if (target.matches("[data-side-initiative]")) {
        const side = target.dataset.sideInitiative;
        this.combat.initiative[side] = clamp(Math.round(Number(target.value) || 0), -100, 1000);
        this.retargetActiveSide();
        this.store.commit("combat");
      } else if (target.matches("[data-item-initiative]")) {
        const item = this.items.find((i) => i.id === target.dataset.itemInitiative);
        if (!item) return;
        item.initiative = clamp(Math.round(Number(target.value) || 0), -100, 1000);
        this.store.commit("combat");
      } else if (target.matches("#combat-sync")) {
        this.combat.sync = target.checked;
        if (this.combat.sync) this.syncAllToTokens();
        this.store.commit(["combat", "tokens"]);
        toast(this.combat.sync ? "HP and defeated status now sync to map tokens." : "Map token sync disabled.", "info", 2600);
      } else if (target.matches("#combat-skip")) {
        this.combat.skipDefeated = target.checked;
        this.store.commit("combat");
      }
    });
  }

  render() {
    const mode = this.combat.mode;
    const active = this.combat.active;
    const living = this.livingTurnList();
    const turnLabel = this.activeTurnLabel();
    const turnSide = mode === "side"
      ? (this.combat.activeSide || (this.items[0]?.side ?? "party"))
      : (this.items.find((i) => i.id === this.combat.activeId)?.side || "party");
    const canNavigate = active && living.length > 0;
    const winnersText = active && living.length === 0 ? "All defeated" : "";
    const syncDisabled = !this.combat.sync;

    this.root.innerHTML = `
      <div class="combat-topbar gm-only">
        <div class="combat-mode" role="group" aria-label="Initiative mode">
          <button type="button" data-combat-mode="side" class="${mode === "side" ? "is-active" : ""}" title="One initiative roll for each side">Side initiative</button>
          <button type="button" data-combat-mode="individual" class="${mode === "individual" ? "is-active" : ""}" title="One initiative roll for each combatant">Individual</button>
        </div>
        <button type="button" class="btn btn-small" data-combat-action="add" title="Add a combatant">+ Add</button>
      </div>

      <div class="combat-status">
        <div class="combat-round">
          <strong>${this.combat.round}</strong>
          <span>Round</span>
        </div>
        <div class="combat-turn">
          <div class="combat-turn-label">${active ? (mode === "side" ? "Side turn" : "Current turn") : "Combat"}</div>
          <div class="combat-turn-name ${active ? `is-${turnSide}` : ""}" title="${escapeHtml(turnLabel)}">
            ${active ? '<span class="side-dot"></span>' : ""}<span>${escapeHtml(winnersText || turnLabel)}</span>
          </div>
        </div>
        <div class="combat-nav gm-only">
          <button type="button" class="icon-btn" data-combat-action="prev" title="Previous turn" aria-label="Previous turn" ${canNavigate ? "" : "disabled"}>‹</button>
          <button type="button" class="icon-btn" data-combat-action="next" title="Next turn" aria-label="Next turn" ${canNavigate ? "" : "disabled"}>›</button>
        </div>
      </div>

      <div class="combat-controls gm-only">
        <button type="button" class="btn btn-small ${active ? "" : "btn-primary"}" data-combat-action="${active ? "end" : "start"}">${active ? "End combat" : "Start combat"}</button>
        <button type="button" class="btn btn-small" data-combat-action="reset" title="Reset to round 1 without changing HP">Reset turns</button>
        <button type="button" class="btn btn-small" data-combat-action="roll-all" title="${mode === "side" ? "Roll 1d6 for each side" : "Roll 1d20 for each combatant"}">Roll ${mode === "side" ? "d6s" : "d20s"}</button>
      </div>

      ${mode === "side" ? this.renderSideInitiative() : ""}

      <div class="combat-list">
        ${this.renderCombatList(mode, active)}
      </div>

      <div class="combat-footer">
        <label class="sync-toggle gm-only" title="When a linked monster loses HP or is defeated, update its token on the map">
          <input type="checkbox" id="combat-sync" ${this.combat.sync ? "checked" : ""} />
          Sync to map tokens
        </label>
        <label class="sync-toggle gm-only" title="Turn navigation skips defeated combatants">
          <input type="checkbox" id="combat-skip" ${this.combat.skipDefeated ? "checked" : ""} />
          Skip defeated
        </label>
      </div>

      ${syncDisabled ? '<p class="note-hint" style="margin:0">Token sync is off: HP changes stay in the tracker only.</p>' : ""}

      ${this.renderLog()}
    `;
  }

  renderSideInitiative() {
    const active = this.combat.activeSide;
    return `
      <div class="panel-section">
        <div class="panel-section-head">
          <span class="panel-section-title">Side initiative</span>
          <span class="badge">${this.combat.mode === "side" ? "1d6" : ""}</span>
        </div>
        <div class="panel-section-body side-initiative">
          ${["party", "monster"].map((side) => {
            const group = this.sideGroups().find((g) => g.side === side);
            const count = group?.items.length || 0;
            return `
              <div class="side-row ${this.combat.active && active === side ? "is-active" : ""}">
                <span class="side-dot ${side}"></span>
                <span class="side-name">${SIDE_LABELS[side]} <span class="badge" style="padding:0 4px;min-height:14px">${count}</span></span>
                <label class="visually-hidden" for="side-init-${side}">${SIDE_LABELS[side]} initiative</label>
                <input id="side-init-${side}" class="side-init-input gm-only" type="number" min="-100" max="1000" value="${this.combat.initiative[side]}" data-side-initiative="${side}" />
                <span class="badge side-init-readonly">${this.combat.initiative[side]}</span>
                <button type="button" class="btn btn-small side-roll gm-only" data-combat-action="roll-side" data-side="${side}" title="Roll 1d6 for ${SIDE_LABELS[side]}">Roll</button>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  renderCombatList(mode, active) {
    if (!this.items.length) {
      return `
        <div class="sidebar-empty">
          <span class="big" aria-hidden="true">⚔</span>
          Add the party and monsters, roll initiative, and the tracker will keep the round and HP straight.
        </div>`;
    }

    if (mode === "side") {
      const groups = this.sideGroups();
      return groups.map((group) => `
        <div class="panel-section">
          <div class="panel-section-head" style="${active && this.combat.activeSide === group.side ? "border-color:rgba(224,177,92,0.35)" : ""}">
            <span class="panel-section-title"><span class="side-dot ${group.side}"></span> ${SIDE_LABELS[group.side]}</span>
            <span class="badge ${active && this.combat.activeSide === group.side ? "badge-gold" : ""}">Init ${group.initiative}${active && this.combat.activeSide === group.side ? " · Turn" : ""}</span>
          </div>
          <div class="panel-section-body" style="display:flex;flex-direction:column;gap:6px">
            ${group.items.map((item) => this.renderCombatant(item, active && this.combat.activeSide === group.side)).join("")}
          </div>
        </div>
      `).join("");
    }

    return this.sortedItems().map((item) => this.renderCombatant(item, active && this.combat.activeId === item.id)).join("");
  }

  renderCombatant(item, isCurrent) {
    const hpKnown = item.maxHp !== null && item.maxHp > 0;
    const hp = item.hp ?? 0;
    const hpPct = hpKnown ? clamp((hp / item.maxHp) * 100, 0, 100) : 0;
    const hpClass = !hpKnown ? "" : hpPct <= 0 ? "is-dead" : hpPct <= 25 ? "is-critical" : hpPct <= 50 ? "is-wounded" : "";
    const linked = item.tokenId ? this.state.tokens.find((t) => t.id === item.tokenId) : null;
    const defeated = item.defeated || (hpKnown && hp <= 0);
    const initControl = this.combat.mode === "individual"
      ? `<input class="combat-init" type="number" min="-100" max="1000" value="${item.initiative}" data-item-initiative="${item.id}" title="Initiative (${item.initiative})" aria-label="Initiative for ${escapeHtml(item.name)}" />`
      : `<span class="combat-init" title="Initiative ${item.initiative}">${item.side === "party" ? "P" : "M"}</span>`;

    return `
      <article class="combat-card side-${item.side} ${isCurrent ? "is-active" : ""} ${defeated ? "is-defeated" : ""}" data-combat-id="${item.id}">
        ${defeated ? '<span class="combat-defeated-badge">Defeated</span>' : ""}
        <div class="combat-card-main">
          <div class="combat-top">
            ${initControl}
            <div class="combat-ident">
              <span class="combat-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
              <span class="combat-sub">
                ${item.ac ? `<span>AC ${escapeHtml(item.ac)}</span><span>·</span>` : ""}
                <span>${SIDE_LABELS[item.side]}</span>
                ${linked ? `<span>·</span><span title="Linked to map token">◉ mapped</span>` : ""}
                ${item.initMod ? `<span>·</span><span>${item.initMod >= 0 ? "+" : ""}${item.initMod} init</span>` : ""}
              </span>
            </div>
            <div class="combat-menu gm-only">
              ${this.combat.mode === "individual" ? `<button type="button" class="icon-btn" data-combat-action="roll-one" data-item-id="${item.id}" title="Roll d20 initiative" aria-label="Roll initiative for ${escapeHtml(item.name)}">↻</button>` : ""}
              <button type="button" class="icon-btn" data-combat-action="edit" data-item-id="${item.id}" title="Edit combatant" aria-label="Edit ${escapeHtml(item.name)}">✎</button>
              <button type="button" class="icon-btn" data-combat-action="delete" data-item-id="${item.id}" title="Remove combatant" aria-label="Remove ${escapeHtml(item.name)}" style="color:#a56b64">×</button>
            </div>
          </div>
          ${hpKnown ? `
            <div class="combat-hpbar">
              <div class="hp-track" role="progressbar" aria-label="${escapeHtml(item.name)} hit points" aria-valuemin="0" aria-valuemax="${item.maxHp}" aria-valuenow="${hp}">
                <div class="hp-fill ${hpClass}" style="width:${hpPct}%"></div>
              </div>
              <span class="combat-hp-num ${hpPct <= 25 ? "is-low" : ""}"><strong>${hp}</strong>/${item.maxHp}</span>
            </div>
            <div class="combat-hp-controls gm-only">
              <button type="button" class="hp-btn dmg" data-combat-action="hp" data-delta="-5" data-item-id="${item.id}" title="Damage 5">−5</button>
              <button type="button" class="hp-btn dmg" data-combat-action="hp" data-delta="-1" data-item-id="${item.id}" title="Damage 1">−1</button>
              <button type="button" class="hp-btn heal" data-combat-action="hp" data-delta="1" data-item-id="${item.id}" title="Heal 1">+1</button>
              <button type="button" class="hp-btn heal" data-combat-action="hp" data-delta="5" data-item-id="${item.id}" title="Heal 5">+5</button>
              <input class="hp-custom" type="number" min="1" max="9999" value="1" aria-label="Custom amount for ${escapeHtml(item.name)}" />
              <button type="button" class="link-btn dmg-custom" data-combat-action="hp-custom" data-sign="-1" data-item-id="${item.id}" title="Apply the amount as damage">Dmg</button>
              <button type="button" class="link-btn heal-custom" data-combat-action="hp-custom" data-sign="1" data-item-id="${item.id}" title="Apply the amount as healing">Heal</button>
            </div>
          ` : `<div class="combat-sub" style="margin-top:4px">No HP tracking${this.combat.mode === "individual" ? "" : ""}</div>`}
        </div>
      </article>
    `;
  }

  renderLog() {
    if (!this.combat.log.length) return "";
    return `
      <details class="roll-log">
        <summary>Roll log · ${this.combat.log.length}</summary>
        <div class="roll-log-list">
          ${[...this.combat.log].reverse().slice(0, 12).map((entry) => `
            <div class="roll-entry"><time>${formatClock(entry.at)}</time><span>${escapeHtml(entry.text)}</span></div>
          `).join("")}
        </div>
      </details>
    `;
  }

  setMode(mode) {
    if (this.combat.mode === mode) return;
    this.combat.mode = mode === "individual" ? "individual" : "side";
    this.combat.active = false;
    this.combat.activeId = null;
    this.combat.activeSide = null;
    this.combat.round = 1;
    this.store.commit("combat");
    toast(mode === "individual" ? "Individual initiative enabled." : "Side initiative enabled.", "info", 2400);
  }

  startCombat() {
    if (!this.items.length) {
      toast("Add at least one combatant before starting combat.", "warning", 2600);
      return;
    }
    this.combat.active = true;
    this.combat.round = 1;
    if (this.combat.mode === "side") {
      const groups = this.sideGroups();
      const living = groups.filter((group) => group.items.some((item) => this.isAlive(item)));
      this.combat.activeSide = (living[0] || groups[0])?.side || "party";
      this.combat.activeId = null;
      this.addLog(`Combat started — Round 1 · ${SIDE_LABELS[this.combat.activeSide]} acts first`);
    } else {
      const living = this.sortedItems().filter((item) => this.isAlive(item));
      const first = living[0] || this.sortedItems()[0];
      this.combat.activeId = first?.id || null;
      this.combat.activeSide = first?.side || null;
      this.addLog(`Combat started — Round 1 · ${first?.name || "no combatant"}`);
    }
    this.store.commit("combat");
    toast("Combat started. Roll initiative if you have not already.", "success", 2800);
  }

  endCombat() {
    const round = this.combat.round;
    this.combat.active = false;
    this.combat.activeId = null;
    this.combat.activeSide = null;
    this.addLog(`Combat ended after round ${round}`);
    this.store.commit("combat");
    toast("Combat ended. HP and initiative are preserved.", "info", 2600);
  }

  resetCombat() {
    this.combat.active = false;
    this.combat.activeId = null;
    this.combat.activeSide = null;
    this.combat.round = 1;
    this.addLog("Turn order reset to round 1");
    this.store.commit("combat");
    toast("Turn order reset to round 1.", "info", 2400);
  }

  moveTurn(direction) {
    if (!this.combat.active) {
      toast("Start combat before advancing turns.", "warning", 2200);
      return;
    }
    const list = this.livingTurnList();
    if (!list.length) {
      toast("No combatants are available — everyone is defeated.", "warning", 3000);
      return;
    }

    if (this.combat.mode === "side") {
      let index = list.findIndex((group) => group.side === this.combat.activeSide);
      if (index < 0) index = direction > 0 ? -1 : 0;
      let nextIndex = index + direction;
      let wrapped = false;
      if (nextIndex >= list.length) { nextIndex = 0; wrapped = true; }
      if (nextIndex < 0) { nextIndex = list.length - 1; wrapped = true; }
      this.combat.activeSide = list[nextIndex].side;
      this.combat.activeId = null;
      if (wrapped && direction > 0) this.combat.round += 1;
      if (wrapped && direction < 0) this.combat.round = Math.max(1, this.combat.round - 1);
      this.addLog(`Round ${this.combat.round} · ${SIDE_LABELS[this.combat.activeSide]} turn`);
    } else {
      let index = list.findIndex((item) => item.id === this.combat.activeId);
      if (index < 0) index = direction > 0 ? -1 : 0;
      let nextIndex = index + direction;
      let wrapped = false;
      if (nextIndex >= list.length) { nextIndex = 0; wrapped = true; }
      if (nextIndex < 0) { nextIndex = list.length - 1; wrapped = true; }
      const next = list[nextIndex];
      this.combat.activeId = next.id;
      this.combat.activeSide = next.side;
      if (wrapped && direction > 0) this.combat.round += 1;
      if (wrapped && direction < 0) this.combat.round = Math.max(1, this.combat.round - 1);
      this.addLog(`Round ${this.combat.round} · ${next.name}'s turn`);
    }
    this.store.commit("combat");
  }

  retargetActiveSide() {
    if (!this.combat.active || this.combat.mode !== "side") return;
    const groups = this.livingTurnList();
    if (groups.length && !groups.some((group) => group.side === this.combat.activeSide)) {
      this.combat.activeSide = groups[0].side;
    }
  }

  rollSide(side) {
    const roll = rollDie(6);
    this.combat.initiative[side] = roll;
    this.addLog(`Rolled ${SIDE_LABELS[side]} side initiative: d6 = ${roll}`);
    if (this.combat.active && this.combat.mode === "side") {
      const groups = this.sideGroups();
      const living = groups.filter((group) => group.items.some((item) => this.isAlive(item)));
      if (living.length) this.combat.activeSide = (living[0].side);
    }
    this.store.commit("combat");
    toast(`${SIDE_LABELS[side]} initiative: ${roll}`, "info", 2000);
  }

  rollCombatant(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    const raw = rollDie(20);
    const total = raw + (item.initMod || 0);
    item.initiative = total;
    this.addLog(`Rolled ${item.name} initiative: d20 (${raw}) ${item.initMod >= 0 ? "+" : ""}${item.initMod} = ${total}`);
    this.store.commit("combat");
    toast(`${item.name} initiative: ${total}`, "info", 2000);
  }

  rollAll() {
    if (!this.items.length) {
      toast("Add combatants before rolling initiative.", "warning", 2200);
      return;
    }
    if (this.combat.mode === "side") {
      const party = rollDie(6);
      const monster = rollDie(6);
      this.combat.initiative.party = party;
      this.combat.initiative.monster = monster;
      this.addLog(`Side initiative: Party d6 = ${party}, Monsters d6 = ${monster}`);
      if (this.combat.active) {
        const living = this.sideGroups().filter((group) => group.items.some((item) => this.isAlive(item)));
        if (living.length) this.combat.activeSide = living[0].side;
      }
      toast(`Initiative — Party ${party}, Monsters ${monster}`, "success", 2800);
    } else {
      for (const item of this.items) {
        const raw = rollDie(20);
        item.initiative = raw + (item.initMod || 0);
      }
      const first = this.sortedItems().find((item) => this.isAlive(item));
      this.addLog(`Individual initiative rolled for ${this.items.length} combatant${this.items.length === 1 ? "" : "s"}`);
      if (this.combat.active && first) {
        this.combat.activeId = first.id;
        this.combat.activeSide = first.side;
      }
      toast(`Individual initiative rolled for ${this.items.length} combatant${this.items.length === 1 ? "" : "s"}.`, "success", 2600);
    }
    this.store.commit("combat");
  }

  applyHp(id, delta) {
    const item = this.items.find((i) => i.id === id);
    if (!item || item.maxHp === null) return;
    const before = item.hp ?? 0;
    const next = clamp(before + delta, 0, item.maxHp);
    if (next === before) {
      toast(`${item.name} is already at ${next} HP.`, "info", 1800);
      return;
    }
    item.hp = next;
    item.defeated = next <= 0;
    if (this.combat.sync) this.syncItemToToken(item);
    if (next <= 0 && before > 0) {
      this.addLog(`${item.name} was defeated at ${next} HP`);
      toast(`${item.name} is defeated!`, "warning", 3200);
    }
    this.store.commit(["combat", "tokens"]);
  }

  applyCustomHp(id, sign) {
    const item = this.items.find((i) => i.id === id);
    if (!item || item.maxHp === null) return;
    const row = this.root.querySelector(`[data-combat-id="${id}"]`);
    const input = row?.querySelector(".hp-custom");
    const amount = Math.max(1, Math.round(Number(input?.value) || 1));
    this.applyHp(id, sign * amount);
  }

  syncItemToToken(item) {
    if (!item.tokenId) return;
    const token = this.state.tokens.find((t) => t.id === item.tokenId);
    if (!token) return;
    token.maxHp = item.maxHp;
    token.hp = item.hp;
    token.defeated = item.maxHp !== null && (item.hp ?? 0) <= 0;
    syncPlayerFromToken(this.state, token);
  }

  syncAllToTokens() {
    for (const item of this.items) this.syncItemToToken(item);
    this.mapView.requestRender();
  }

  async openCombatantForm(id = null) {
    const existing = id ? this.items.find((i) => i.id === id) : null;
    const isEdit = Boolean(existing);
    const tokenOptions = [
      { value: "", label: "No map token" },
      ...this.state.tokens.map((token) => ({
        value: token.id,
        label: `${token.name} · ${token.type === "monster" ? "monster" : "player"}${token.hidden ? " (hidden)" : ""}`,
      })),
    ];
    const values = await openFormDialog({
      title: isEdit ? "Edit combatant" : "Add combatant",
      subtitle: isEdit ? "Changing max HP clamps current HP." : "Add the party or a monster group. You can link it to a token for map sync.",
      submitLabel: isEdit ? "Save combatant" : "Add to combat",
      fields: [
        { name: "name", label: "Name", type: "text", value: existing?.name || "", required: true, autofocus: true, placeholder: "e.g. Ghoul pack, Sir Roderick" },
        {
          name: "side",
          label: "Side",
          type: "select",
          value: existing?.side || (this.combat.mode === "side" ? "monster" : "party"),
          options: [{ value: "party", label: "Party" }, { value: "monster", label: "Monsters" }],
          half: true,
        },
        { name: "ac", label: "AC", type: "text", value: existing?.ac || "", placeholder: "e.g. 14", half: true },
        { name: "initiative", label: "Initiative", type: "number", value: existing?.initiative ?? 0, min: -100, max: 1000, step: 1, half: true },
        { name: "initMod", label: "Init modifier", type: "number", value: existing?.initMod ?? 0, min: -99, max: 99, step: 1, half: true, help: "Added to d20 rolls." },
        { name: "maxHp", label: "Max HP", type: "number", value: existing ? (existing.maxHp ?? "") : 8, min: 0, max: 100000, step: 1, half: true, help: "0 or blank for no HP tracking." },
        {
          name: "tokenId",
          label: "Link map token",
          type: "select",
          value: existing?.tokenId || "",
          options: tokenOptions,
          half: true,
          help: "Optional: sync defeated status and HP to the token.",
        },
        { name: "notes", label: "Notes", type: "textarea", value: existing?.notes || "", rows: 3, placeholder: "Tactics, special attacks, treasure…" },
      ],
      onFieldChange: (name, value, inputs) => {
        if (name !== "tokenId") return;
        const defaults = playerCombatDefaults(this.state, value);
        if (!defaults) return;
        const acInput = inputs.get("ac");
        const initInput = inputs.get("initMod");
        if (acInput) acInput.value = defaults.ac;
        if (initInput) initInput.value = defaults.initMod;
      },
      validate: (v) => {
        const duplicate = v.tokenId && this.items.find((item) => item.tokenId === v.tokenId && item.id !== existing?.id);
        if (duplicate) return `That token is already linked to ${duplicate.name}.`;
        if (v.maxHp !== null && v.maxHp < 0) return "Max HP cannot be negative.";
        return null;
      },
    });
    if (!values) return;

    const maxHp = values.maxHp && values.maxHp > 0 ? Math.round(clamp(values.maxHp, 1, 100000)) : null;
    const initiative = Math.round(clamp(values.initiative || 0, -100, 1000));
    const initMod = Math.round(clamp(values.initMod || 0, -99, 99));
    const token = values.tokenId ? this.state.tokens.find((t) => t.id === values.tokenId) : null;
    if (isEdit) {
      existing.name = values.name;
      existing.side = values.side;
      existing.ac = values.ac;
      existing.initiative = initiative;
      existing.initMod = initMod;
      existing.maxHp = maxHp;
      existing.hp = maxHp === null ? null : clamp(existing.hp ?? maxHp, 0, maxHp);
      existing.tokenId = values.tokenId || null;
      existing.notes = values.notes;
      existing.defeated = existing.maxHp !== null && (existing.hp ?? 0) <= 0;
      if (this.combat.sync && existing.tokenId) this.syncItemToToken(existing);
      if (this.combat.activeId === existing.id && !this.isAlive(existing)) this.retargetActiveId();
      this.store.commit(["combat", "tokens"]);
      toast("Combatant updated.", "success", 2200);
    } else {
      let hp = maxHp;
      if (token && maxHp !== null) {
        if (token.maxHp !== null) {
          hp = token.hp ?? token.maxHp;
        } else if (this.combat.sync) {
          token.maxHp = maxHp;
          token.hp = maxHp;
          token.defeated = false;
        }
      }
      const item = {
        id: uid("combat"),
        name: values.name,
        side: values.side,
        initiative,
        initMod,
        hp: hp === null ? null : clamp(hp, 0, maxHp),
        maxHp,
        ac: values.ac,
        notes: values.notes,
        tokenId: values.tokenId || null,
        defeated: maxHp !== null && hp !== null && hp <= 0,
        createdAt: new Date().toISOString(),
      };
      this.items.push(item);
      if (this.combat.sync && item.tokenId) this.syncItemToToken(item);
      this.store.commit(["combat", "tokens"]);
      toast(`"${item.name}" added to combat.`, "success", 2400);
    }
    this.store.emit("tokens");
  }

  retargetActiveId() {
    const list = this.livingTurnList();
    if (!list.length) {
      this.combat.activeId = null;
      return;
    }
    const currentIndex = list.findIndex((item) => item.id === this.combat.activeId);
    this.combat.activeId = (list[Math.max(0, currentIndex)] || list[0]).id;
    this.combat.activeSide = this.items.find((i) => i.id === this.combat.activeId)?.side || null;
  }

  async deleteCombatant(id) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    const ok = await confirmDialog({
      title: "Remove combatant?",
      message: `"${item.name}" will be removed from the tracker. Its map token (if any) will stay on the map.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    this.combat.items = this.items.filter((i) => i.id !== id);
    if (this.combat.activeId === id) {
      const list = this.livingTurnList();
      this.combat.activeId = list[0]?.id || null;
      this.combat.activeSide = list[0]?.side || null;
    }
    this.store.commit("combat");
    toast("Combatant removed.", "info", 2200);
  }

  addLog(text) {
    this.combat.log.push({ id: uid("log"), text, at: new Date().toISOString() });
    if (this.combat.log.length > MAX_LOG) this.combat.log = this.combat.log.slice(-MAX_LOG);
    this.store.saveSoon();
  }
}
