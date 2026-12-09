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
import { detectSchemaVersion, migrateState } from "./migrations.js";

export function createSessionSnapshot(state) {
  return {
    app: APP_ID,
    schemaVersion: SCHEMA_VERSION,
    savedAt: new Date().toISOString(),
    state: deepClone(state),
  };
}

/**
 * Validate, migrate, and normalise a session payload.
 * Returns the state plus what the migration pipeline did, so the UI can tell
 * the user when a session was upgraded.
 */
export function parseSessionPayload(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The file does not contain a session object.");
  }

  // Missing, malformed, unsupported, and future versions all throw here.
  const envelopeVersion = detectSchemaVersion(parsed);

  let stateCandidate;
  if (parsed.state && typeof parsed.state === "object" && !Array.isArray(parsed.state)) {
    if (parsed.app && parsed.app !== APP_ID) {
      throw new Error(`That file belongs to a different application (${String(parsed.app).slice(0, 60)}).`);
    }
    stateCandidate = parsed.state;
    if (stateCandidate.schemaVersion !== undefined && stateCandidate.schemaVersion !== envelopeVersion) {
      throw new Error(
        `The session envelope says schema v${envelopeVersion} but its state says v${stateCandidate.schemaVersion}.`,
      );
    }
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

  const migration = migrateState(stateCandidate, { fromVersion: envelopeVersion });
  const state = normalizeState(migration.state);
  return {
    state,
    fromVersion: migration.fromVersion,
    toVersion: migration.toVersion,
    migrated: migration.migrated,
    applied: migration.applied,
  };
}

/** Backwards-compatible wrapper: returns the migrated, normalised state. */
export function parseSessionJson(text) {
  return parseSessionPayload(text).state;
}

export async function saveSession(store, { silent = false } = {}) {
  const snapshot = createSessionSnapshot(store.state);
  const json = JSON.stringify(snapshot, null, 2);
  if (json.length > 65_000_000) {
    toast("This session is extremely large and may not reload reliably in the browser.", "warning", 7000);
  }
  const date = new Date().toISOString().slice(0, 10);
  const filename = `${slugify(store.state.meta.name, "osr-session")}-${date}.json`;
  downloadBlob(filename, new Blob([json], { type: "application/json" }));
  await store.saveNow();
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
  const payload = parseSessionPayload(text);
  const state = payload.state;
  store.replaceState(state);
  store.saveSoon(100);
  if (!silent) {
    if (payload.migrated) {
      toast(
        `Session upgraded from schema v${payload.fromVersion} to v${payload.toVersion}.`,
        "info",
        5200,
      );
    }
    const timerCount = state.timers.items.length;
    const tokenCount = state.tokens.length;
    toast(`Session loaded: ${state.meta.name} · ${timerCount} timer${timerCount === 1 ? "" : "s"}, ${tokenCount} token${tokenCount === 1 ? "" : "s"}.`, "success", 4500);
  }
  return state;
}

export function initSessionUI(store, { readOnly = false } = {}) {
  // A synced player window never saves, loads, resets, or imports anything.
  if (readOnly) return { readOnly: true, saveSession: () => null, loadSessionFile: () => null };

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
    await store.clearAutosave();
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
