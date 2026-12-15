/* App boot: store, modules, header, tabs, player view, audio UI, shortcuts. */

import {
  SCHEMA_VERSION,
  Store,
  TIMER_CATEGORIES,
  createDefaultState,
} from "./core.js";
import { AudioEngine } from "./audio.js";
import { CombatUI } from "./combat.js";
import { MapView } from "./map.js";
import { NotesUI } from "./notes.js";
import { CommandsUI } from "./commands.js";
import { WorldUI } from "./world-ui.js";
import { DiscordSettingsUI } from "./discord/settings-ui.js";
import { DiscordBridgeClient } from "./discord/bridge-client.js";
import { createSettingsStore } from "./discord/settings.js";
import { PlayersUI } from "./players.js";
import { initSessionUI, parseSessionJson, saveSession } from "./session.js";
import { TimersUI } from "./timers.js";
import { TokensUI } from "./tokens.js";
import { openHelpDialog, toast } from "./ui.js";
import { createSyncManager } from "./sync.js";

const VERSION = "0.1.0";

async function boot() {
  const playerWindow = new URLSearchParams(window.location.search).get("view") === "player";
  // A player window must never read or write the autosave: the GM owns it.
  const restored = playerWindow ? null : await Store.restore();
  const store = new Store(restored?.state ?? createDefaultState());
  if (playerWindow) store.autosaveDisabled = true;
  const audio = new AudioEngine(store.state.audio);

  const mapView = new MapView(store);
  const timersUI = new TimersUI(store, audio);
  const tokensUI = new TokensUI(store, mapView);
  const notesUI = new NotesUI(store, mapView);
  const combatUI = new CombatUI(store, mapView);
  const playersUI = new PlayersUI(store);
  const commandsUI = new CommandsUI(store);
  const worldUI = new WorldUI(store, { readOnly: playerWindow });
  let discordUI = null;
  let discordBridge = null;
  if (!playerWindow) {
    const discordSettings = createSettingsStore();
    discordUI = new DiscordSettingsUI(store, { settingsStore: discordSettings });
    discordBridge = new DiscordBridgeClient(store, discordSettings);
    discordUI.setBridge(discordBridge);
    discordBridge.setOnStatus((status, message) => discordUI.setBridgeStatus(status, message));
  }
  const sessionUI = initSessionUI(store, { readOnly: playerWindow });

  const sessionName = document.getElementById("session-name");
  const viewGmBtn = document.getElementById("view-gm");
  const viewPlayerBtn = document.getElementById("view-player");
  const audioBtn = document.getElementById("btn-mute");
  const audioPopover = document.getElementById("volume-popover");
  const audioEnabled = document.getElementById("audio-enabled");
  const audioVolume = document.getElementById("audio-volume");
  const audioVolumeLabel = document.getElementById("audio-volume-label");
  const helpBtn = document.getElementById("btn-help");
  const statusVersion = document.getElementById("status-version");
  const mapBadge = document.getElementById("map-view-badge");

  let viewMode = "gm";
  let activeTab = "combat";

  if (statusVersion) {
    statusVersion.textContent = `v${VERSION}`;
    statusVersion.title = `OSR Remote VTT v${VERSION} · session schema v${SCHEMA_VERSION}`;
  }

  /* ------------------------------------------------------------------------
     Session name / title
     ------------------------------------------------------------------------ */
  function setSessionName(name, { save = true } = {}) {
    const value = String(name || "").slice(0, 72);
    store.state.meta.name = value || "White Plume Mountain";
    if (sessionName && document.activeElement !== sessionName) sessionName.value = store.state.meta.name;
    document.title = `${store.state.meta.name} — OSR Remote VTT`;
    if (save) {
      store.touch();
      store.saveSoon(500);
    }
  }

  setSessionName(store.state.meta.name, { save: false });

  sessionName?.addEventListener("input", () => {
    setSessionName(sessionName.value, { save: true });
  });
  sessionName?.addEventListener("blur", () => {
    if (!sessionName.value.trim()) setSessionName("White Plume Mountain");
    sessionName.value = store.state.meta.name;
  });

  /* ------------------------------------------------------------------------
     View mode
     ------------------------------------------------------------------------ */
  function setViewMode(mode, { announce = false } = {}) {
    viewMode = mode === "player" ? "player" : "gm";
    const player = viewMode === "player";
    document.body.classList.toggle("player-view", player);
    viewGmBtn?.classList.toggle("is-active", !player);
    viewPlayerBtn?.classList.toggle("is-active", player);
    viewGmBtn?.setAttribute("aria-pressed", String(!player));
    viewPlayerBtn?.setAttribute("aria-pressed", String(player));
    mapView.setViewMode(viewMode);
    if (player && activeTab === "notes") activateTab("combat");
    if (mapBadge) {
      mapBadge.textContent = store.state.map.fog.enabled ? "Player view · fog active" : "Player view · fog off";
    }
    store.emit("view", viewMode);
    if (announce) {
      toast(player ? "Player view — GM secrets and editing tools are hidden." : "GM view restored.", "info", 2800);
    }
  }

  viewGmBtn?.addEventListener("click", () => {
    if (playerWindow) return;
    setViewMode("gm", { announce: viewMode === "player" });
  });
  viewPlayerBtn?.addEventListener("click", () => setViewMode("player", { announce: viewMode === "gm" }));

  const focusBtn = document.getElementById("btn-focus");
  let focusMode = false;
  function setFocusMode(enabled, { announce = false } = {}) {
    focusMode = Boolean(enabled);
    document.body.classList.toggle("focus-mode", focusMode);
    focusBtn?.classList.toggle("is-on", focusMode);
    focusBtn?.setAttribute("aria-pressed", String(focusMode));
    requestAnimationFrame(() => {
      mapView.handleResize();
      mapView.fitToView();
    });
    if (announce) toast(focusMode ? "Focus mode — side panels hidden." : "Side panels restored.", "info", 2200);
  }
  focusBtn?.addEventListener("click", () => setFocusMode(!focusMode, { announce: true }));

  /* ------------------------------------------------------------------------
     Right-hand tabs
     ------------------------------------------------------------------------ */
  const tabButtons = [...document.querySelectorAll("[data-tab]")];
  const tabPanels = [...document.querySelectorAll("[data-panel]")];

  function activateTab(name) {
    if (!["combat", "party", "tokens", "notes"].includes(name)) return;
    if (viewMode === "player" && name === "notes") return;
    activeTab = name;
    for (const btn of tabButtons) {
      const selected = btn.dataset.tab === name;
      btn.classList.toggle("is-active", selected);
      btn.setAttribute("aria-selected", String(selected));
      btn.tabIndex = selected ? 0 : -1;
    }
    for (const panel of tabPanels) {
      const selected = panel.dataset.panel === name;
      panel.classList.toggle("is-active", selected);
      panel.hidden = !selected;
    }
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
    btn.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      event.preventDefault();
      const available = tabButtons.filter((b) => !(viewMode === "player" && b.dataset.tab === "notes"));
      const index = available.indexOf(btn);
      const next = available[(index + (event.key === "ArrowRight" ? 1 : -1) + available.length) % available.length];
      next?.focus();
      next?.click();
    });
  });

  activateTab("combat");

  store.on("token-select", (id) => {
    if (id) activateTab("tokens");
  });

  /* ------------------------------------------------------------------------
     Audio controls
     ------------------------------------------------------------------------ */
  function syncAudioUI() {
    audio.settings = store.state.audio;
    const enabled = store.state.audio.enabled;
    const volume = clamp01(store.state.audio.volume);
    if (audioEnabled) audioEnabled.checked = enabled;
    if (audioVolume) audioVolume.value = String(Math.round(volume * 100));
    if (audioVolumeLabel) audioVolumeLabel.value = `${Math.round(volume * 100)}%`;
    if (audioVolumeLabel) audioVolumeLabel.textContent = `${Math.round(volume * 100)}%`;
    if (audioBtn) {
      audioBtn.title = enabled ? `Timer chime on · ${Math.round(volume * 100)}%` : "Timer chime muted";
      audioBtn.setAttribute("aria-label", audioBtn.title);
      audioBtn.classList.toggle("is-on", enabled && volume > 0);
      audioBtn.classList.toggle("is-muted", !(enabled && volume > 0));
    }
    if (mapBadge) mapBadge.textContent = store.state.map.fog.enabled ? "Player view · fog active" : "Player view · fog off";
  }

  function clamp01(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.6;
  }

  syncAudioUI();
  store.on("audio", syncAudioUI);
  store.on("replaced", () => {
    syncAudioUI();
    setSessionName(store.state.meta.name, { save: false });
    if (!playerWindow) setViewMode("gm");
    activateTab("combat");
  });

  /* ------------------------------------------------------------------------
     Dual-window synchronization
     ------------------------------------------------------------------------ */
  const sync = createSyncManager({
    role: playerWindow ? "player" : "gm",
    getSnapshot: () => ({ state: store.state, viewport: mapView.getViewport() }),
  });

  const setMapBadgeText = (text) => {
    if (mapBadge) mapBadge.textContent = text;
  };

  if (playerWindow) {
    document.body.classList.add("synced-player");
    setViewMode("player");
    sync.onState((state, viewport) => {
      store.replaceState(state);
      if (viewport) mapView.applyViewport(viewport);
      setMapBadgeText("Player view · synced with GM");
    });
    sync.onStatus((status) => {
      if (status === "waiting") setMapBadgeText("Player view · waiting for Game Master");
      else if (status === "unsupported") setMapBadgeText("Player view · live sync unavailable in this browser");
    });
    setMapBadgeText("Player view · waiting for Game Master");
  } else {
    const publish = () => sync.publish(store.state, mapView.getViewport());
    for (const event of ["replaced", "players", "commands", "timers", "map", "tokens", "combat", "notes", "audio", "world"]) {
      store.on(event, publish);
    }
    store.on("viewport", (viewport) => sync.publish(store.state, viewport));
    sync.onStatus((status) => {
      if (status === "connected") toast("Player window connected.", "info", 2200);
    });
  }
  sync.start();
  window.addEventListener("pagehide", () => sync.stop());

  const launchPlayerBtn = document.getElementById("btn-launch-player");
  launchPlayerBtn?.addEventListener("click", () => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "player");
    const win = window.open(url.toString(), "osr-vtt-player", "popup=yes,width=1280,height=900");
    if (!win) toast("Allow pop-ups to open the player window.", "warning", 4000);
  });

  audioEnabled?.addEventListener("change", () => {
    store.state.audio.enabled = audioEnabled.checked;
    audio.setEnabled(audioEnabled.checked);
    store.emit("audio");
    store.touch();
    store.saveSoon();
    toast(audioEnabled.checked ? "Timer chime enabled." : "Timer chime muted.", "info", 2000);
  });
  audioVolume?.addEventListener("input", () => {
    const volume = clamp01(Number(audioVolume.value) / 100);
    store.state.audio.volume = volume;
    store.state.audio.enabled = volume > 0 ? store.state.audio.enabled : false;
    audio.setVolume(volume);
    audio.setEnabled(store.state.audio.enabled);
    if (audioVolumeLabel) audioVolumeLabel.textContent = `${Math.round(volume * 100)}%`;
    if (audioBtn) {
      audioBtn.classList.toggle("is-on", store.state.audio.enabled && volume > 0);
      audioBtn.classList.toggle("is-muted", !(store.state.audio.enabled && volume > 0));
    }
    store.touch();
    store.saveSoon();
  });
  audioVolume?.addEventListener("change", () => store.emit("audio"));

  function setAudioPopover(open) {
    if (!audioPopover || !audioBtn) return;
    audioPopover.hidden = !open;
    audioBtn.setAttribute("aria-expanded", String(open));
  }
  audioBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    setAudioPopover(audioPopover.hidden);
    syncAudioUI();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!audioPopover || audioPopover.hidden) return;
    if (audioPopover.contains(event.target) || audioBtn?.contains(event.target)) return;
    setAudioPopover(false);
  });

  /* ------------------------------------------------------------------------
     Help
     ------------------------------------------------------------------------ */
  helpBtn?.addEventListener("click", () => openHelpDialog());

  /* ------------------------------------------------------------------------
     Keyboard shortcuts
     ------------------------------------------------------------------------ */
  document.addEventListener("keydown", (event) => {
    const tag = event.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable) return;
    if (document.querySelector("dialog[open]")) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (event.key === "?") {
      event.preventDefault();
      openHelpDialog();
      return;
    }
    if (event.key === "Escape") {
      mapView.clearRuler();
      setAudioPopover(false);
      return;
    }
    if (viewMode !== "gm") return;

    if (event.key.toLowerCase() === "v") {
      mapView.setTool("select");
    } else if (event.key.toLowerCase() === "p") {
      mapView.setTool("pan");
    } else if (event.key.toLowerCase() === "f") {
      mapView.setTool("fog");
    } else if (event.key.toLowerCase() === "n") {
      mapView.setTool("note");
    } else if (event.key.toLowerCase() === "r") {
      mapView.setTool(mapView.tool === "ruler" ? "select" : "ruler");
    } else if (event.key.toLowerCase() === "g") {
      store.state.map.grid.enabled = !store.state.map.grid.enabled;
      store.commit("map");
      toast(store.state.map.grid.enabled ? "Grid overlay on." : "Grid overlay off.", "info", 1600);
    } else if ((event.key === "Delete" || event.key === "Backspace") && mapView.selectedTokenId) {
      event.preventDefault();
      tokensUI.deleteSelectedToken();
    }
  });

  /* ------------------------------------------------------------------------
     Persistence lifecycle & error reporting
     ------------------------------------------------------------------------ */
  const persist = () => store.saveNow();
  window.addEventListener("pagehide", persist);
  window.addEventListener("beforeunload", persist);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) store.saveNow();
  });

  let errorNotified = false;
  window.addEventListener("error", (event) => {
    console.error("[OSR VTT] runtime error", event.error || event.message);
    if (!errorNotified) {
      errorNotified = true;
      toast("Something went wrong in the app. Your last autosave is still in this browser.", "error", 7000);
      setTimeout(() => { errorNotified = false; }, 8000);
    }
  });
  window.addEventListener("unhandledrejection", (event) => {
    console.error("[OSR VTT] unhandled rejection", event.reason);
  });

  /* ------------------------------------------------------------------------
     Debug / automation surface + boot notices
     ------------------------------------------------------------------------ */
  window.OSR_VTT = {
    version: VERSION,
    schemaVersion: SCHEMA_VERSION,
    store,
    map: mapView,
    timers: timersUI,
    tokens: tokensUI,
    combat: combatUI,
    players: playersUI,
    commands: commandsUI,
    world: worldUI,
    discord: discordUI,
    discordBridge,
    notes: notesUI,
    audio,
    session: sessionUI,
    sync,
    playerWindow,
    persistence: {
      source: restored?.source ?? "none",
      migratedFromLegacy: restored?.migrated ?? false,
      lastSavedAt: () => store.lastSavedAt,
    },
    saveNow: () => store.saveNow(),
    getState: () => store.state,
    setViewMode,
    save: () => saveSession(store),
    loadObject: (obj) => {
      const state = parseSessionJson(JSON.stringify(obj));
      store.replaceState(state);
      return store.state;
    },
    parseSessionJson,
    categories: TIMER_CATEGORIES,
  };

  if (restored?.state) {
    setTimeout(() => {
      toast(`Restored autosaved session · ${store.state.meta.name}`, "info", 3600);
    }, 420);
  }
  setTimeout(() => {
    if (mapView.img) mapView.fitToView();
  }, 120);
}

function start() {
  boot().catch((error) => {
    console.error("[OSR VTT] boot failed", error);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", start, { once: true });
} else {
  start();
}
