/* Token panel: list, add/delete, inspector, portraits, visibility, HP sync. */

import { clamp, uid } from "./core.js";
import {
  confirmDialog,
  copyImage,
  copyText,
  escapeHtml,
  isBitmapImageFile,
  optimizeImageFile,
  toast,
} from "./ui.js";
import { PORTRAIT_MAX_EDGE } from "./image-optimizer.js";
import { syncPlayerFromToken } from "./players.js";

export class TokensUI {
  constructor(store, mapView) {
    this.store = store;
    this.mapView = mapView;
    this.root = document.getElementById("tokens-panel");
    this.selectedId = null;
    this.root.innerHTML = `
      <div class="panel-section">
        <div class="panel-section-head">
          <span class="panel-section-title">Tokens on the map</span>
          <span class="badge" id="token-count-badge">0</span>
        </div>
        <div class="panel-section-body">
          <div class="token-toolbar gm-only">
            <button type="button" class="btn btn-small" data-token-action="add-player"><span aria-hidden="true">+</span> Player</button>
            <button type="button" class="btn btn-small" data-token-action="add-monster"><span aria-hidden="true">+</span> Monster</button>
          </div>
          <div class="token-list" id="token-list" style="margin-top:8px"></div>
        </div>
      </div>
      <div id="token-inspector-wrap"></div>
      <p class="note-hint">Hover a token to read and copy its description and portrait. Hidden monsters are visible only in GM view.</p>
    `;
    this.listEl = this.root.querySelector("#token-list");
    this.countEl = this.root.querySelector("#token-count-badge");
    this.inspectorWrap = this.root.querySelector("#token-inspector-wrap");

    this.bindEvents();

    store.on("tokens", () => this.onTokensChanged());
    store.on("token-select", (id) => {
      this.selectedId = id || null;
      this.renderInspector();
      this.renderList();
    });
    store.on("view", () => {
      if (this.store.state && this.mapView.viewMode === "player") {
        const token = this.currentToken();
        if (token?.hidden) {
          this.selectedId = null;
          this.mapView.selectToken(null, { emit: false });
        }
      }
      this.renderList();
      this.renderInspector();
    });
    store.on("replaced", () => {
      this.selectedId = null;
      this.renderList();
      this.renderInspector();
    });

    this.renderList();
    this.renderInspector();

    for (const id of ["add-token-player", "add-token-monster"]) {
      const btn = document.getElementById(id);
      btn?.addEventListener("click", () => this.addToken(id === "add-token-monster" ? "monster" : "player"));
    }
  }

  get state() { return this.store.state; }

  currentToken() {
    if (!this.selectedId) return null;
    return this.state.tokens.find((t) => t.id === this.selectedId) || null;
  }

  visibleTokens() {
    const player = this.mapView.viewMode === "player";
    return this.state.tokens.filter((token) => !player || !token.hidden);
  }

  bindEvents() {
    this.root.addEventListener("click", (event) => {
      const actionEl = event.target.closest("[data-token-action]");
      if (actionEl) {
        event.stopPropagation();
        const action = actionEl.dataset.tokenAction;
        if (action === "add-player") this.addToken("player");
        else if (action === "add-monster") this.addToken("monster");
        else if (action === "select") this.selectToken(actionEl.dataset.tokenId, false);
        else if (action === "toggle-hidden") this.toggleHidden(actionEl.dataset.tokenId);
        else if (action === "center") this.centerToken(actionEl.dataset.tokenId);
        else if (action === "delete") this.deleteToken(actionEl.dataset.tokenId);
        else if (action === "copy-desc") this.copyDescription();
        else if (action === "copy-image") this.copyPortrait();
        else if (action === "upload-portrait") document.getElementById("token-portrait-input")?.click();
        else if (action === "clear-portrait") this.clearPortrait();
        return;
      }

      const row = event.target.closest("[data-token-row]");
      if (row) {
        const id = row.dataset.tokenRow;
        this.selectToken(id, false);
        this.mapView.selectToken(id, { emit: false });
      }
    });

    this.root.addEventListener("dblclick", (event) => {
      const row = event.target.closest("[data-token-row]");
      if (row) this.centerToken(row.dataset.tokenRow);
    });

    this.root.addEventListener("keydown", (event) => {
      const row = event.target.closest("[data-token-row]");
      if (row && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        this.selectToken(row.dataset.tokenRow, false);
        this.mapView.selectToken(row.dataset.tokenRow, { emit: false });
      }
    });

    this.inspectorWrap.addEventListener("input", (event) => this.onInspectorInput(event));
    this.inspectorWrap.addEventListener("change", (event) => {
      if (event.target.id === "token-portrait-input") {
        this.handlePortraitUpload(event.target.files?.[0]);
        return;
      }
      this.onInspectorChange(event);
    });
    this.inspectorWrap.addEventListener("click", (event) => {
      const actionEl = event.target.closest("[data-inspector-action]");
      if (!actionEl) return;
      const action = actionEl.dataset.inspectorAction;
      if (action === "center") this.centerToken(this.selectedId);
      else if (action === "copy-desc") this.copyDescription();
      else if (action === "copy-image") this.copyPortrait();
      else if (action === "delete") this.deleteToken(this.selectedId);
      else if (action === "upload-portrait") document.getElementById("token-portrait-input")?.click();
      else if (action === "clear-portrait") this.clearPortrait();
    });
  }

  addToken(type) {
    if (!this.mapView.img) {
      toast("Load a base map before adding tokens.", "warning", 2600);
      return;
    }
    const center = this.mapView.getViewCenterImage();
    const r = clamp(this.mapView.imgW * 0.02, 18, 120);
    const isMonster = type === "monster";
    const count = this.state.tokens.filter((t) => t.type === type).length + 1;
    // Spawn near the centre of the view but avoid stacking tokens on top of each other.
    let x = clamp(center.x, r, this.mapView.imgW - r);
    let y = clamp(center.y, r, this.mapView.imgH - r);
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const candidateX = clamp(center.x + Math.cos(attempt * Math.PI / 3) * (attempt === 0 ? 0 : Math.ceil(attempt / 6) * r * 1.8), r, this.mapView.imgW - r);
      const candidateY = clamp(center.y + Math.sin(attempt * Math.PI / 3) * (attempt === 0 ? 0 : Math.ceil(attempt / 6) * r * 1.8), r, this.mapView.imgH - r);
      const overlaps = this.state.tokens.some((existing) => {
        const required = (existing.r + r) * 1.05;
        return Math.hypot(existing.x - candidateX, existing.y - candidateY) < required;
      });
      x = candidateX;
      y = candidateY;
      if (!overlaps) break;
    }
    const token = {
      id: uid("token"),
      name: isMonster ? `Monster ${count}` : `Hero ${count}`,
      type,
      x,
      y,
      r,
      hidden: false,
      description: "",
      image: "",
      color: isMonster ? "#c8544b" : "#6fa8ff",
      maxHp: isMonster ? 8 : null,
      hp: isMonster ? 8 : null,
      defeated: false,
      createdAt: new Date().toISOString(),
    };
    this.state.tokens.push(token);
    this.selectedId = token.id;
    this.mapView.selectToken(token.id, { emit: true });
    this.store.commit("tokens");
    this.renderInspector();
    toast(`${isMonster ? "Monster" : "Player"} token added.`, "success", 2200);
  }

  selectToken(id, center = false) {
    const token = this.state.tokens.find((t) => t.id === id);
    if (!token) return;
    this.selectedId = token.id;
    this.mapView.selectToken(token.id, { emit: false });
    if (center) this.mapView.centerOn(token.x, token.y);
    this.renderList();
    this.renderInspector();
  }

  centerToken(id) {
    const token = this.state.tokens.find((t) => t.id === id);
    if (!token) return;
    this.mapView.centerOn(token.x, token.y);
    this.selectedId = token.id;
    this.mapView.selectToken(token.id, { emit: false });
    this.renderList();
    this.renderInspector();
  }

  async toggleHidden(id) {
    const token = this.state.tokens.find((t) => t.id === id);
    if (!token) return;
    token.hidden = !token.hidden;
    this.renderList();
    this.renderInspector();
    this.mapView.requestRender();
    this.store.touch();
    this.store.saveSoon();
    toast(token.hidden ? `"${token.name}" hidden from players.` : `"${token.name}" visible to players.`, "info", 2400);
  }

  onTokensChanged() {
    if (this.selectedId && !this.currentToken()) {
      this.selectedId = null;
    }
    this.renderList();
    if (!this.inspectorWrap.contains(document.activeElement)) {
      this.renderInspector();
    } else {
      this.updateInspectorStatic();
    }
  }

  renderList() {
    const tokens = this.visibleTokens();
    const hiddenCount = this.state.tokens.filter((t) => t.hidden).length;
    if (this.countEl) {
      this.countEl.textContent = this.mapView.viewMode === "player"
        ? String(tokens.length)
        : `${tokens.length}${hiddenCount ? ` · ${hiddenCount} hidden` : ""}`;
    }
    if (!tokens.length) {
      this.listEl.innerHTML = `
        <div class="sidebar-empty">
          <span class="big" aria-hidden="true">◉</span>
          ${this.mapView.viewMode === "player" ? "No visible tokens on the map." : "No tokens yet. Add a player or monster above, then drag it into place."}
        </div>`;
      return;
    }
    this.listEl.innerHTML = tokens.map((token) => {
      const selected = token.id === this.selectedId;
      const hp = token.maxHp && token.maxHp > 0 ? `${token.hp ?? 0}/${token.maxHp}` : "";
      const portrait = token.image
        ? `<img src="${escapeHtml(token.image)}" alt="" />`
        : `<span>${escapeHtml((token.name || "?").trim().charAt(0).toUpperCase() || "?")}</span>`;
      return `
        <div class="token-row ${token.type === "monster" ? "is-monster" : ""} ${selected ? "is-selected" : ""} ${token.hidden ? "is-hidden-token" : ""}" data-token-row="${token.id}" role="button" tabindex="0" aria-pressed="${selected}" title="${escapeHtml(token.name)} — click to select, double-click to centre">
          <span class="token-thumb">${portrait}</span>
          <div class="token-row-main">
            <span class="token-row-name">${escapeHtml(token.name)}</span>
            <span class="token-row-meta">
              <span>${token.type === "monster" ? "Monster" : "Player"}</span>
              ${hp ? `<span>·</span><span>${hp} HP</span>` : ""}
              ${token.hidden ? '<span>·</span><span>hidden</span>' : ""}
            </span>
          </div>
          <div class="token-row-actions">
            <button type="button" class="icon-btn gm-only" data-token-action="toggle-hidden" data-token-id="${token.id}" title="${token.hidden ? "Show to players" : "Hide from players"}" aria-label="${token.hidden ? "Show token to players" : "Hide token from players"}"><span class="eye-icon">${token.hidden ? "⊘" : "◉"}</span></button>
            <button type="button" class="icon-btn" data-token-action="center" data-token-id="${token.id}" title="Centre map on token" aria-label="Centre map on token">◎</button>
          </div>
        </div>
      `;
    }).join("");
  }

  renderInspector() {
    const token = this.currentToken();
    if (!token) {
      this.inspectorWrap.innerHTML = `
        <div class="panel-section">
          <div class="panel-section-head"><span class="panel-section-title">Token details</span></div>
          <div class="panel-section-body">
            <div class="sidebar-empty">${this.mapView.viewMode === "player" ? "Pick a token from the list to read its description." : "Select a token to edit its description, portrait, size, visibility, and hit points."}</div>
          </div>
        </div>`;
      return;
    }
    const player = this.mapView.viewMode === "player";
    const isMonster = token.type === "monster";
    const portrait = token.image
      ? `<img src="${escapeHtml(token.image)}" alt="" />`
      : `<span>${escapeHtml((token.name || "?").trim().charAt(0).toUpperCase() || "?")}</span>`;
    const readonlyDescription = token.description
      ? escapeHtml(token.description)
      : "No description recorded.";

    this.inspectorWrap.innerHTML = `
      <div class="panel-section">
        <div class="panel-section-head">
          <span class="panel-section-title">Token details</span>
          <span class="badge ${isMonster ? "badge-blood" : ""}">${isMonster ? "Monster" : "Player"}</span>
        </div>
        <div class="panel-section-body is-monster token-inspector ${isMonster ? "is-monster" : ""}">
          <div class="inspector-head">
            <div class="inspector-portrait">${portrait}</div>
            <div class="inspector-title">
              <strong>${escapeHtml(token.name)}</strong>
              <span>${isMonster ? "Monster" : "Player"}${token.hidden ? " · hidden" : ""}</span>
            </div>
          </div>

          <div class="gm-only" style="display:flex;flex-direction:column;gap:8px">
            <label class="field-label">Name
              <input class="input" type="text" maxlength="120" data-token-field="name" value="${escapeHtml(token.name)}" />
            </label>
            <div class="field-grid">
              <label class="field-label">Type
                <select class="select" data-token-field="type">
                  <option value="player" ${token.type === "player" ? "selected" : ""}>Player</option>
                  <option value="monster" ${token.type === "monster" ? "selected" : ""}>Monster</option>
                </select>
              </label>
              <label class="field-label">Size
                <span class="range-field"><input type="range" min="8" max="600" step="1" data-token-field="r" value="${Math.round(token.r)}" /><output>${Math.round(token.r)}</output></span>
              </label>
            </div>
            <label class="check-row" style="padding:2px 0">
              <input type="checkbox" data-token-field="hidden" ${token.hidden ? "checked" : ""} />
              <span>Hide from players until revealed</span>
            </label>
            <div class="field-grid">
              <label class="field-label">Current HP
                <input class="input" type="number" min="0" step="1" data-token-field="hp" value="${token.hp ?? ""}" placeholder="—" ${token.maxHp === null ? "disabled" : ""} />
              </label>
              <label class="field-label">Max HP
                <input class="input" type="number" min="0" step="1" data-token-field="maxHp" value="${token.maxHp ?? ""}" placeholder="none" />
              </label>
            </div>
            <label class="field-label">Description
              <textarea class="textarea description-input" rows="4" maxlength="12000" data-token-field="description" placeholder="Lore, tactics, treasure, or a handout…">${escapeHtml(token.description)}</textarea>
            </label>
            <div class="portrait-actions">
              <button type="button" class="btn btn-small" data-inspector-action="upload-portrait">Upload portrait…</button>
              <button type="button" class="btn btn-small" data-inspector-action="clear-portrait" ${token.image ? "" : "disabled"}>Remove</button>
            </div>
          </div>

          <div class="player-only inspector-readonly" style="flex-direction:column;gap:4px">
            <span class="field-label">Description</span>
            <span>${readonlyDescription}</span>
          </div>

          <div class="inspector-actions">
            <button type="button" class="btn btn-small" data-inspector-action="center">Centre map</button>
            <button type="button" class="btn btn-small" data-inspector-action="copy-desc" ${token.description ? "" : "disabled"}>Copy text</button>
            <button type="button" class="btn btn-small" data-inspector-action="copy-image" ${token.image ? "" : "disabled"}>Copy image</button>
            <button type="button" class="btn btn-small btn-danger gm-only" data-inspector-action="delete">Delete</button>
          </div>
        </div>
      </div>
      <input id="token-portrait-input" type="file" accept="image/*" class="visually-hidden" />
    `;
  }

  updateInspectorStatic() {
    const token = this.currentToken();
    if (!token) return;
    const nameEl = this.inspectorWrap.querySelector(".inspector-title strong");
    if (nameEl) nameEl.textContent = token.name;
    const hpInput = this.inspectorWrap.querySelector('[data-token-field="hp"]');
    if (hpInput && document.activeElement !== hpInput) hpInput.value = token.hp ?? "";
    const maxInput = this.inspectorWrap.querySelector('[data-token-field="maxHp"]');
    if (maxInput && document.activeElement !== maxInput) maxInput.value = token.maxHp ?? "";
  }

  onInspectorInput(event) {
    const field = event.target.dataset.tokenField;
    const token = this.currentToken();
    if (!field || !token) return;

    if (field === "name") {
      token.name = event.target.value.slice(0, 120);
      const nameEl = this.inspectorWrap.querySelector(".inspector-title strong");
      if (nameEl) nameEl.textContent = token.name;
      this.renderList();
      this.mapView.requestRender();
      this.store.touch();
      this.store.saveSoon(500);
      return;
    }
    if (field === "description") {
      token.description = event.target.value.slice(0, 12000);
      this.store.touch();
      this.store.saveSoon(600);
      return;
    }
    if (field === "r") {
      token.r = clamp(Number(event.target.value) || 40, 8, 600);
      const output = this.inspectorWrap.querySelector(".range-field output");
      if (output) output.textContent = String(Math.round(token.r));
      this.mapView.requestRender();
      this.store.touch();
      this.store.saveSoon(400);
    }
  }

  onInspectorChange(event) {
    const field = event.target.dataset.tokenField;
    const token = this.currentToken();
    if (!field || !token) return;

    if (field === "type") {
      token.type = event.target.value === "monster" ? "monster" : "player";
      token.color = token.type === "monster" ? "#c8544b" : "#6fa8ff";
      this.renderList();
      this.renderInspector();
      this.mapView.requestRender();
      this.store.touch();
      this.store.saveSoon();
      return;
    }
    if (field === "hidden") {
      token.hidden = event.target.checked;
      this.renderList();
      this.renderInspector();
      this.mapView.requestRender();
      this.store.touch();
      this.store.saveSoon();
      toast(token.hidden ? `"${token.name}" hidden from players.` : `"${token.name}" visible to players.`, "info", 2200);
      return;
    }
    if (field === "maxHp") {
      const raw = event.target.value.trim();
      if (!raw) {
        token.maxHp = null;
        token.hp = null;
        token.defeated = false;
      } else {
        token.maxHp = clamp(Math.round(Number(raw) || 0), 0, 100000);
        if (token.maxHp <= 0) {
          token.maxHp = null;
          token.hp = null;
        } else {
          token.hp = clamp(token.hp ?? token.maxHp, 0, token.maxHp);
        }
      }
      token.defeated = token.maxHp !== null && (token.hp ?? 0) <= 0;
      this.syncCombatantFromToken(token);
      this.renderList();
      this.renderInspector();
      this.mapView.requestRender();
      this.store.emit("combat");
      this.store.emit("tokens");
      this.store.touch();
      this.store.saveSoon();
      return;
    }
    if (field === "hp") {
      if (token.maxHp === null) return;
      token.hp = clamp(Math.round(Number(event.target.value) || 0), 0, token.maxHp);
      token.defeated = token.hp <= 0;
      this.syncCombatantFromToken(token);
      this.renderList();
      this.renderInspector();
      this.mapView.requestRender();
      this.store.emit("combat");
      this.store.emit("tokens");
      this.store.touch();
      this.store.saveSoon();
    }
  }

  syncCombatantFromToken(token) {
    for (const item of this.state.combat.items) {
      if (item.tokenId === token.id) {
        item.maxHp = token.maxHp;
        item.hp = token.hp;
        item.defeated = token.maxHp !== null && (token.hp ?? 0) <= 0;
      }
    }
    syncPlayerFromToken(this.state, token);
  }

  async handlePortraitUpload(file) {
    const token = this.currentToken();
    if (!file || !token) return;
    if (!isBitmapImageFile(file)) {
      toast("Choose a bitmap image file for the portrait.", "warning");
      return;
    }
    try {
      const optimized = await optimizeImageFile(file, { maxEdge: PORTRAIT_MAX_EDGE, label: "Portrait" });
      token.image = optimized.dataUrl;
      this.renderList();
      this.renderInspector();
      this.mapView.requestRender();
      this.store.touch();
      this.store.saveSoon();
      toast("Portrait updated.", "success", 2200);
      if (optimized.changed) toast(optimized.message, "info", 6000);
    } catch (error) {
      console.error(error);
      toast("Could not read that portrait image.", "error");
    } finally {
      const input = document.getElementById("token-portrait-input");
      if (input) input.value = "";
    }
  }

  clearPortrait() {
    const token = this.currentToken();
    if (!token) return;
    token.image = "";
    this.renderList();
    this.renderInspector();
    this.mapView.requestRender();
    this.store.touch();
    this.store.saveSoon();
  }

  async copyDescription() {
    const token = this.currentToken();
    if (!token) return;
    const ok = await copyText(token.description);
    toast(ok ? "Token description copied." : "Could not copy the description.", ok ? "success" : "error", 2400);
  }

  async copyPortrait() {
    const token = this.currentToken();
    if (!token?.image) {
      toast("This token has no portrait image.", "warning", 2200);
      return;
    }
    const result = await copyImage(token.image);
    if (result.ok) toast("Portrait copied to the clipboard as PNG.", "success", 2400);
    else if (result.copied === "url") toast("Image clipboard unavailable — the image URL was copied instead.", "warning", 4500);
    else toast("Could not copy the portrait image.", "error", 2800);
  }

  async deleteToken(id = this.selectedId) {
    const token = this.state.tokens.find((t) => t.id === id);
    if (!token) return;
    const ok = await confirmDialog({
      title: "Delete token?",
      message: `"${token.name}" will be removed from the map and any combatant linked to it will be unlinked.`,
      confirmLabel: "Delete token",
      danger: true,
    });
    if (!ok) return;
    this.state.tokens = this.state.tokens.filter((t) => t.id !== id);
    for (const item of this.state.combat.items) {
      if (item.tokenId === id) item.tokenId = null;
    }
    for (const player of this.state.players) {
      if (player.tokenId === id) player.tokenId = null;
    }
    if (this.selectedId === id) this.selectedId = null;
    this.mapView.selectToken(null, { emit: false });
    this.store.commit(["tokens", "combat", "players"]);
    this.renderInspector();
    toast("Token deleted.", "info", 2200);
  }

  deleteSelectedToken() {
    if (this.selectedId) this.deleteToken(this.selectedId);
  }
}
