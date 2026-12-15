/* GM-only Discord settings and user-to-character mapping dialog.

   Settings belong to the installation/browser, not the campaign. The token is
   write-only in this UI: a saved token is never put back into the DOM. */

import { escapeHtml, toast } from "../ui.js";
import {
  cleanBridgeUrl,
  cleanToken,
  createSettingsStore,
} from "./settings.js";
import {
  bindUser,
  unbindUser,
  validateBindings,
} from "./mapping.js";

const STATUS_LABELS = {
  disconnected: "Disconnected",
  connecting: "Connecting…",
  connected: "Connected",
  conflict: "Another GM window is connected",
  error: "Connection error",
};

export class DiscordSettingsUI {
  constructor(store, { settingsStore = createSettingsStore(), bridge = null } = {}) {
    this.store = store;
    this.settingsStore = settingsStore;
    this.bridge = bridge;
    this.button = document.getElementById("btn-discord");
    this.dialog = null;
    this.bridgeStatus = "disconnected";
    this.bridgeMessage = "";

    this.button?.addEventListener("click", () => this.open());
    this.settingsStore.subscribe(() => this.renderIfOpen());
    for (const event of ["players", "replaced"]) {
      this.store.on(event, () => this.renderIfOpen());
    }
  }

  get settings() { return this.settingsStore.current; }

  setBridge(bridge) {
    this.bridge = bridge;
  }

  setBridgeStatus(status, message = "") {
    this.bridgeStatus = STATUS_LABELS[status] ? status : "disconnected";
    this.bridgeMessage = String(message ?? "");
    if (this.dialog?.open) this.renderStatus();
  }

  open() {
    if (!this.button) return;
    if (document.body.classList.contains("player-view")) return;
    if (this.dialog?.open) return;

    const dialog = document.createElement("dialog");
    dialog.className = "modal discord-modal";
    this.dialog = dialog;
    document.body.appendChild(dialog);
    this.bindDialog(dialog);
    this.render();
    dialog.showModal();
    requestAnimationFrame(() => dialog.querySelector(".discord-close")?.focus());
  }

  close() {
    if (!this.dialog) return;
    const dialog = this.dialog;
    this.dialog = null;
    if (dialog.open) dialog.close();
    dialog.remove();
  }

  bindDialog(dialog) {
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      this.close();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        const rect = dialog.getBoundingClientRect();
        const inside = event.clientX >= rect.left && event.clientX <= rect.right
          && event.clientY >= rect.top && event.clientY <= rect.bottom;
        if (!inside) this.close();
      }
    });
    dialog.addEventListener("click", (event) => {
      if (event.target.closest(".discord-close")) {
        this.close();
        return;
      }
      const action = event.target.closest("[data-discord-action]")?.dataset.discordAction;
      if (!action) return;
      if (action === "unbind") {
        const userId = event.target.closest("[data-discord-action]")?.dataset.discordUser;
        this.unbind(userId);
      } else if (action === "bind-manual") {
        this.bindManual();
      } else if (action === "bind-recent") {
        const userId = event.target.closest("[data-discord-action]")?.dataset.discordUser;
        this.bindRecent(userId);
      } else if (action === "connect") {
        if (typeof this.bridge?.connect === "function") this.bridge.connect();
        else toast("The bridge connection is added in STORY 9.4.", "info", 3000);
      } else if (action === "disconnect") {
        if (typeof this.bridge?.disconnect === "function") this.bridge.disconnect();
        else toast("No bridge connection is active yet.", "info", 2600);
      }
    });
    dialog.addEventListener("submit", (event) => {
      if (!event.target.closest(".discord-connection-form")) return;
      event.preventDefault();
      this.saveConnection();
    });
  }

  playerOptions(selected = "") {
    const players = this.store.state.players ?? [];
    if (!players.length) return '<option value="">No characters yet</option>';
    return players.map((player) => (
      `<option value="${escapeHtml(player.id)}" ${player.id === selected ? "selected" : ""}>${escapeHtml(player.name)}${player.playerName ? ` — ${escapeHtml(player.playerName)}` : ""}</option>`
    )).join("");
  }

  renderIfOpen() {
    if (this.dialog?.open) this.render();
  }

  render() {
    if (!this.dialog) return;
    const dialog = this.dialog;
    const settings = this.settings;
    const players = this.store.state.players ?? [];

    // Preserve any unsaved connection-field typing across list/player re-renders.
    const previous = {
      enabled: dialog.querySelector("#discord-enabled")?.checked,
      aiEnabled: dialog.querySelector("#discord-ai-enabled")?.checked,
      url: dialog.querySelector("#discord-bridge-url")?.value,
      token: dialog.querySelector("#discord-token")?.value,
      clear: dialog.querySelector("#discord-clear-token")?.checked,
    };

    const bindings = validateBindings(settings, players);
    const bindingRows = bindings.length
      ? bindings.map((binding) => `
          <div class="discord-row" data-discord-user="${escapeHtml(binding.discordUserId)}">
            <div class="discord-who">
              <strong>${escapeHtml(binding.discordLabel || binding.discordUserId)}</strong>
              <span class="discord-id">${escapeHtml(binding.discordUserId)}</span>
            </div>
            <div class="discord-target">
              ${binding.valid
                ? `<span class="discord-character">${escapeHtml(binding.player.name)}</span>`
                : '<span class="discord-invalid">Missing character</span>'}
            </div>
            <button type="button" class="btn btn-small" data-discord-action="unbind" data-discord-user="${escapeHtml(binding.discordUserId)}">Unbind</button>
          </div>
        `).join("")
      : '<p class="discord-empty">No Discord users are linked yet.</p>';

    const recentRows = settings.recentUsers.length
      ? settings.recentUsers.map((user) => {
          const bound = bindings.find((binding) => binding.discordUserId === user.discordUserId);
          return `
            <div class="discord-row" data-discord-recent="${escapeHtml(user.discordUserId)}">
              <div class="discord-who">
                <strong>${escapeHtml(user.discordLabel || user.discordUserId)}</strong>
                <span class="discord-id">${escapeHtml(user.discordUserId)}</span>
              </div>
              <div class="discord-target">
                ${bound
                  ? `<span class="discord-character">${escapeHtml(bound.player?.name ?? "Unknown")}</span>`
                  : `<select class="select" data-recent-player="${escapeHtml(user.discordUserId)}">${this.playerOptions()}</select>`}
              </div>
              ${bound
                ? '<span class="discord-bound">Linked</span>'
                : `<button type="button" class="btn btn-small" data-discord-action="bind-recent" data-discord-user="${escapeHtml(user.discordUserId)}">Bind</button>`}
            </div>
          `;
        }).join("")
      : '<p class="discord-empty">No Discord users have been seen yet. The companion bot reports them after messages.</p>';

    dialog.innerHTML = `
      <div class="modal-head">
        <div class="modal-head-text">
          <h2 class="modal-title">Discord bridge &amp; mapping</h2>
          <p class="modal-sub">GM-only, installation-local settings. Never saved into campaign files.</p>
        </div>
        <button type="button" class="icon-btn discord-close" aria-label="Close">×</button>
      </div>
      <div class="modal-body discord-body">
        <p class="form-error discord-error" hidden></p>

        <section class="discord-section">
          <h3 class="discord-section-title">Bridge connection</h3>
          <form class="discord-connection-form">
            <label class="check-field"><input id="discord-enabled" type="checkbox" ${settings.enabled ? "checked" : ""} /> <span>Enable Discord bridge</span></label>
            <label class="check-field"><input id="discord-ai-enabled" type="checkbox" ${settings.aiEnabled ? "checked" : ""} /> <span>Allow AI interpretation for unrecognized commands</span></label>
            <p class="discord-muted">Sends only the acting character's bounded context to the bot's configured provider. Requires OSR_AI_URL, OSR_AI_KEY, and OSR_AI_MODEL.</p>
            <div class="form-field">
              <label for="discord-bridge-url">Bridge URL</label>
              <input id="discord-bridge-url" class="input" type="url" value="${escapeHtml(settings.bridgeUrl)}" placeholder="http://127.0.0.1:8137" autocomplete="off" />
            </div>
            <div class="form-field">
              <label for="discord-token">Pairing token <span class="discord-muted">(write-only)</span></label>
              <input id="discord-token" class="input" type="password" value="" placeholder="${settings.pairingToken ? "Saved — leave blank to keep it" : "Paste the pairing token from the bot console"}" autocomplete="off" />
              <label class="discord-clear"><input id="discord-clear-token" type="checkbox" /> Clear saved token</label>
            </div>
            <div class="discord-actions-row">
              <button type="submit" class="btn btn-small btn-primary">Save connection</button>
              <span class="discord-status ${this.bridgeStatus}" data-discord-status>${escapeHtml(STATUS_LABELS[this.bridgeStatus])}${this.bridgeMessage ? ` — ${escapeHtml(this.bridgeMessage)}` : ""}</span>
              <span class="spacer"></span>
              <button type="button" class="btn btn-small" data-discord-action="connect">Connect</button>
              <button type="button" class="btn btn-small" data-discord-action="disconnect">Disconnect</button>
            </div>
          </form>
        </section>

        <section class="discord-section">
          <h3 class="discord-section-title">Bound characters</h3>
          <div class="discord-list">${bindingRows}</div>
        </section>

        <section class="discord-section">
          <h3 class="discord-section-title">Recent Discord users</h3>
          <div class="discord-list">${recentRows}</div>
          <div class="discord-row discord-manual">
            <div class="discord-who">
              <label for="discord-user-id">Manual Discord user ID</label>
              <input id="discord-user-id" class="input" type="text" inputmode="numeric" placeholder="e.g. 123456789012345678" autocomplete="off" />
              <label for="discord-user-label">Label (optional)</label>
              <input id="discord-user-label" class="input" type="text" maxlength="80" placeholder="e.g. Alex" autocomplete="off" />
            </div>
            <div class="discord-target">
              <label for="discord-manual-player">Character</label>
              <select id="discord-manual-player" class="select">${this.playerOptions()}</select>
            </div>
            <button type="button" class="btn btn-small" data-discord-action="bind-manual">Bind</button>
          </div>
        </section>
      </div>
      <div class="modal-foot">
        <span class="discord-muted">One Discord user ↔ one character. Unbind before remapping.</span>
        <span class="spacer"></span>
        <button type="button" class="btn btn-small discord-close">Close</button>
      </div>
    `;

    if (previous.enabled !== undefined) {
      const enabledEl = dialog.querySelector("#discord-enabled");
      const aiEnabledEl = dialog.querySelector("#discord-ai-enabled");
      const urlEl = dialog.querySelector("#discord-bridge-url");
      const tokenEl = dialog.querySelector("#discord-token");
      const clearEl = dialog.querySelector("#discord-clear-token");
      if (enabledEl) enabledEl.checked = previous.enabled;
      if (aiEnabledEl && previous.aiEnabled !== undefined) aiEnabledEl.checked = previous.aiEnabled;
      if (urlEl && previous.url !== undefined) urlEl.value = previous.url;
      if (tokenEl && previous.token) tokenEl.value = previous.token;
      if (clearEl && previous.clear !== undefined) clearEl.checked = previous.clear;
    }
  }

  showError(message) {
    const errorEl = this.dialog?.querySelector(".discord-error");
    if (!errorEl) return;
    errorEl.textContent = String(message ?? "");
    errorEl.hidden = !message;
  }

  saveConnection() {
    if (!this.dialog) return;
    const enabled = Boolean(this.dialog.querySelector("#discord-enabled")?.checked);
    const aiEnabled = Boolean(this.dialog.querySelector("#discord-ai-enabled")?.checked);
    const url = this.dialog.querySelector("#discord-bridge-url")?.value ?? "";
    const token = this.dialog.querySelector("#discord-token")?.value ?? "";
    const clear = Boolean(this.dialog.querySelector("#discord-clear-token")?.checked);
    this.settingsStore.update((draft) => {
      draft.enabled = enabled;
      draft.aiEnabled = aiEnabled;
      draft.bridgeUrl = cleanBridgeUrl(url);
      if (clear) draft.pairingToken = "";
      else if (token.trim()) draft.pairingToken = cleanToken(token);
      return draft;
    });
    // The token field is write-only; clear it after saving.
    const tokenEl = this.dialog.querySelector("#discord-token");
    if (tokenEl) tokenEl.value = "";
    const clearEl = this.dialog.querySelector("#discord-clear-token");
    if (clearEl) clearEl.checked = false;
    this.showError("");
    toast("Discord connection settings saved on this browser.", "info", 2400);
  }

  bindManual() {
    if (!this.dialog) return;
    const userId = this.dialog.querySelector("#discord-user-id")?.value ?? "";
    const label = this.dialog.querySelector("#discord-user-label")?.value ?? "";
    const playerId = this.dialog.querySelector("#discord-manual-player")?.value ?? "";
    this.tryBind(userId, playerId, label);
  }

  bindRecent(userId) {
    if (!this.dialog) return;
    const select = this.dialog.querySelector(`[data-recent-player="${userId}"]`);
    const playerId = select?.value ?? "";
    const recent = this.settings.recentUsers.find((user) => user.discordUserId === userId);
    this.tryBind(userId, playerId, recent?.discordLabel ?? "");
  }

  tryBind(userId, playerId, label) {
    const probe = JSON.parse(JSON.stringify(this.settings));
    const preview = bindUser(probe, userId, playerId, { discordLabel: label });
    if (!preview.ok) {
      this.showError(preview.message);
      toast(preview.message, "warning", 3200);
      return;
    }
    this.settingsStore.update((draft) => {
      bindUser(draft, userId, playerId, { discordLabel: label });
      return draft;
    });
    this.showError("");
    toast("Discord user linked. The bridge will use the new mapping.", "success", 2400);
  }

  unbind(userId) {
    this.settingsStore.update((draft) => {
      unbindUser(draft, userId);
      return draft;
    });
    this.showError("");
    toast("Discord user unlinked.", "info", 2200);
  }

  renderStatus() {
    const statusEl = this.dialog?.querySelector("[data-discord-status]");
    if (!statusEl) return;
    statusEl.className = `discord-status ${this.bridgeStatus}`;
    statusEl.textContent = `${STATUS_LABELS[this.bridgeStatus]}${this.bridgeMessage ? ` — ${this.bridgeMessage}` : ""}`;
  }
}
