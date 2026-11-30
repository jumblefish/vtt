/* Save / load the complete session as a versioned JSON snapshot. */

import {
  APP_ID,
  SCHEMA_VERSION,
  createDefaultState,
  deepClone,
  normalizeState,
  slugify,
} from "./core.js";
import {
  confirmDialog,
  downloadBlob,
  formatBytes,
  readFileAsText,
  toast,
} from "./ui.js";

export function createSessionSnapshot(state) {
  return {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    state: deepClone(state),
  };
}

export function parseSessionJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The file does not contain a session object.");
  }

  const version = parsed.schemaVersion;
  if (version === undefined || version === null) {
    throw new Error("No schemaVersion found — this does not look like an OSR Remote VTT session file.");
  }
  if (!Number.isInteger(version)) {
    throw new Error("The session schemaVersion is malformed.");
  }
  if (version > SCHEMA_VERSION) {
    throw new Error(`This session was created with a newer schema (v${version}); this app supports v${SCHEMA_VERSION}.`);
  }
  if (version < 1) {
    throw new Error(`Unsupported session schema version v${version}.`);
  }
  if (version !== SCHEMA_VERSION) {
    throw new Error(`Unsupported session schema version v${version}; expected v${SCHEMA_VERSION}.`);
  }

  let stateCandidate;
  if (parsed.state && typeof parsed.state === "object" && !Array.isArray(parsed.state)) {
    if (parsed.app && parsed.app !== APP_ID) {
      throw new Error(`That file belongs to a different application (${String(parsed.app).slice(0, 60)}).`);
    }
    stateCandidate = parsed.state;
  } else {
    // Tolerate a bare state snapshot saved by hand or by an older tool.
    stateCandidate = parsed;
  }

  const meaningful = ["timers", "map", "tokens", "combat"].filter((key) => {
    const value = stateCandidate[key];
    return value !== undefined && value !== null && typeof value === "object";
  });
  if (!meaningful.length) {
    throw new Error("The session file is missing its timers, map, tokens, and combat data.");
  }

  const state = normalizeState(stateCandidate);
  return state;
}

export function saveSession(store, { silent = false } = {}) {
  const snapshot = createSessionSnapshot(store.state);
  const json = JSON.stringify(snapshot, null, 2);
  if (json.length > 65_000_000) {
    toast("This session is extremely large and may not reload reliably in the browser.", "warning", 7000);
  }
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${slugify(store.state.meta.name, "osr-session")}-${date}.json`;
  downloadBlob(filename, new Blob([json], { type: "application/json" }));
  store.saveNow();
  if (!silent) {
    toast(`Session saved — ${formatBytes(new Blob([json]).size)} · ${filename}`, "success", 4000);
  }
  return { filename, json, snapshot };
}

export async function loadSessionFile(store, file, { silent = false } = {}) {
  if (!file) return null;
  if (file.size > 80 * 1024 * 1024) {
    throw new Error("That session file is too large (80 MB maximum).");
  }
  const text = await readFileAsText(file);
  const state = parseSessionJson(text);
  store.replaceState(state);
  store.saveSoon(100);
  if (!silent) {
    const timerCount = state.timers.items.length;
    const tokenCount = state.tokens.length;
    toast(`Session loaded: ${state.meta.name} · ${timerCount} timer${timerCount === 1 ? "" : "s"}, ${tokenCount} token${tokenCount === 1 ? "" : "s"}.`, "success", 4500);
  }
  return state;
}

export function initSessionUI(store) {
  const saveBtn = document.getElementById("btn-save");
  const loadBtn = document.getElementById("btn-load");
  const fileInput = document.getElementById("file-load-session");
  const resetBtn = document.getElementById("btn-reset");

  saveBtn?.addEventListener("click", () => saveSession(store));
  loadBtn?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    try {
      await loadSessionFile(store, file);
    } catch (error) {
      console.error("[OSR VTT] load failed", error);
      toast(`Could not load session: ${error.message}`, "error", 8000);
    }
  });

  resetBtn?.addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "Reset this session?",
      message: "Timers, map changes, fog, tokens, notes, and combat will be cleared. Download a session file first if you need it later.",
      confirmLabel: "Reset everything",
      danger: true,
    });
    if (!ok) return;
    store.clearAutosave();
    store.replaceState(createDefaultState());
    toast("Session reset to a blank White Plume Mountain table.", "info", 3600);
  });

  document.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveSession(store);
    }
  });

  // Drag a .json session file onto the window to load it.
  window.addEventListener("dragover", (event) => {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("drop", async (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    event.preventDefault();
    if (!/\.json$/i.test(file.name) && file.type !== "application/json") {
      toast("Drop a .json session file to load it.", "warning", 3000);
      return;
    }
    try {
      await loadSessionFile(store, file);
    } catch (error) {
      console.error("[OSR VTT] drop load failed", error);
      toast(`Could not load session: ${error.message}`, "error", 8000);
    }
  });

  return { saveSession: () => saveSession(store), loadSessionFile: (file) => loadSessionFile(store, file) };
}
