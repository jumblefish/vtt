/* GM-local Discord installation settings.

   This is deliberately not session state: the pairing token, bindings, and
   recent Discord users belong to this browser/installation and must never travel
   in an exported campaign. Storage is injectable so the module works under
   node:test without a browser. */

export const SETTINGS_KEY = "osr-vtt.discord.v1";
export const SETTINGS_VERSION = 1;
export const DEFAULT_BRIDGE_URL = "http://127.0.0.1:8137";

function defaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function cleanText(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

export function cleanDiscordUserId(value) {
  const text = typeof value === "number" ? String(value) : cleanText(value, 64);
  return /^\d{1,32}$/.test(text) ? text : "";
}

export function cleanPlayerId(value) {
  const text = cleanText(value, 96);
  return /^[A-Za-z0-9_-]{1,96}$/.test(text) ? text : "";
}

export function cleanDiscordLabel(value) {
  return cleanText(value, 80);
}

export function cleanBridgeUrl(value) {
  const text = cleanText(value, 200);
  if (!text) return DEFAULT_BRIDGE_URL;
  try {
    const url = new URL(text);
    if (!/^https?:$/.test(url.protocol)) return DEFAULT_BRIDGE_URL;
    if (url.username || url.password) return DEFAULT_BRIDGE_URL;
    return url.toString().replace(/\/$/, "");
  } catch {
    return DEFAULT_BRIDGE_URL;
  }
}

export function cleanToken(value) {
  return cleanText(value, 200);
}

function cleanBindings(raw) {
  if (!Array.isArray(raw)) return [];
  const seenUsers = new Set();
  const seenPlayers = new Set();
  const out = [];
  for (const entry of raw.slice(0, 100)) {
    if (!entry || typeof entry !== "object") continue;
    const discordUserId = cleanDiscordUserId(entry.discordUserId);
    const playerId = cleanPlayerId(entry.playerId);
    if (!discordUserId || !playerId) continue;
    // One Discord user → one player and one player → one Discord user.
    if (seenUsers.has(discordUserId) || seenPlayers.has(playerId)) continue;
    seenUsers.add(discordUserId);
    seenPlayers.add(playerId);
    out.push({
      discordUserId,
      discordLabel: cleanDiscordLabel(entry.discordLabel),
      playerId,
    });
  }
  return out;
}

function cleanRecentUsers(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of raw.slice(0, 80)) {
    if (!entry || typeof entry !== "object") continue;
    const discordUserId = cleanDiscordUserId(entry.discordUserId);
    if (!discordUserId || seen.has(discordUserId)) continue;
    const seenDate = typeof entry.seenAt === "string" && !Number.isNaN(Date.parse(entry.seenAt))
      ? new Date(entry.seenAt).toISOString()
      : "";
    seen.add(discordUserId);
    out.push({
      discordUserId,
      discordLabel: cleanDiscordLabel(entry.discordLabel),
      seenAt: seenDate,
    });
    if (out.length >= 20) break;
  }
  return out;
}

export function createDefaultSettings() {
  return {
    version: SETTINGS_VERSION,
    enabled: false,
    aiEnabled: false,
    bridgeUrl: DEFAULT_BRIDGE_URL,
    pairingToken: "",
    bindings: [],
    recentUsers: [],
  };
}

/** Sanitise any persisted/hostile value into the installation contract. */
export function sanitizeSettings(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return createDefaultSettings();
  return {
    version: SETTINGS_VERSION,
    enabled: raw.enabled === true,
    aiEnabled: raw.aiEnabled === true,
    bridgeUrl: cleanBridgeUrl(raw.bridgeUrl),
    pairingToken: cleanToken(raw.pairingToken),
    bindings: cleanBindings(raw.bindings),
    recentUsers: cleanRecentUsers(raw.recentUsers),
  };
}

export function readSettings(storage = defaultStorage(), key = SETTINGS_KEY) {
  if (!storage || typeof storage.getItem !== "function") return createDefaultSettings();
  try {
    const text = storage.getItem(key);
    if (!text) return createDefaultSettings();
    return sanitizeSettings(JSON.parse(text));
  } catch {
    return createDefaultSettings();
  }
}

export function writeSettings(settings, storage = defaultStorage(), key = SETTINGS_KEY) {
  const clean = sanitizeSettings(settings);
  if (storage && typeof storage.setItem === "function") {
    try {
      storage.setItem(key, JSON.stringify(clean));
    } catch {
      /* storage may be unavailable/quota full; keep in-memory value */
    }
  }
  return clean;
}

/** Remember a Discord user seen by the bot; returns true if the list changed. */
export function recordRecentUser(settings, user) {
  if (!settings || typeof settings !== "object") return false;
  const list = Array.isArray(settings.recentUsers) ? settings.recentUsers : [];
  const next = sanitizeSettings({ ...settings, recentUsers: [user, ...list] }).recentUsers;
  const changed = JSON.stringify(next) !== JSON.stringify(sanitizeSettings(settings).recentUsers);
  settings.recentUsers = next;
  return changed;
}

/**
 * Create an observable settings store. `subscribe` listeners receive the new
 * sanitized value; `update` mutates a clone and persists only the clean result.
 */
export function createSettingsStore({ storage = defaultStorage(), key = SETTINGS_KEY } = {}) {
  let current = readSettings(storage, key);
  const listeners = new Set();

  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener(current);
      } catch (error) {
        console.error("[OSR VTT] Discord settings listener failed", error);
      }
    }
  };

  const save = (next) => {
    current = writeSettings(next, storage, key);
    notify();
    return current;
  };

  return {
    get current() { return current; },
    read() {
      current = readSettings(storage, key);
      return current;
    },
    save,
    update(mutator) {
      if (typeof mutator !== "function") return current;
      const draft = JSON.parse(JSON.stringify(current));
      const result = mutator(draft);
      return save(result ?? draft);
    },
    subscribe(listener) {
      if (typeof listener !== "function") return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reset() {
      return save(createDefaultSettings());
    },
  };
}
