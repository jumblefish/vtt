/* Core state model, sanitisation, persistence, and small utilities. */

import { toast } from "./ui.js";
import { SCHEMA_VERSION, createV2Defaults, migrateState } from "./migrations.js";

export const APP_ID = "osr-remote-vtt";
export { SCHEMA_VERSION };
export const STORAGE_KEY = "osr-vtt.autosave.v1";
export const TURN_SECONDS = 600;
export const ROUND_SECONDS = 10;

export const SIDE_LABELS = { party: "Party", monster: "Monsters" };

export const TIMER_CATEGORIES = {
  spell: { label: "Spell", icon: "✦", accent: "#9d8cf5" },
  light: { label: "Light", icon: "◉", accent: "#e8a64b" },
  custom: { label: "Custom", icon: "⌛", accent: "#82c8dd" },
};

export const TIMER_PRESETS = [
  { id: "torch", label: "Torch — 1 hour (6 turns)", category: "light", seconds: 3600 },
  { id: "lantern", label: "Lantern — 4 hours (24 turns)", category: "light", seconds: 14400 },
  { id: "candle", label: "Candle — 30 minutes (3 turns)", category: "light", seconds: 1800 },
  { id: "spell-turn", label: "Spell — 1 turn (10 minutes)", category: "spell", seconds: 600 },
  { id: "spell-hour", label: "Spell — 1 hour (60 minutes)", category: "spell", seconds: 3600 },
  { id: "spell-10-rounds", label: "Spell — 10 rounds (100 seconds)", category: "spell", seconds: 100 },
  { id: "custom", label: "Custom duration…", category: "custom", seconds: 600 },
];

export const BUILTIN_MAPS = {
  osr: {
    key: "osr",
    name: "White Plume Mountain — Classic",
    src: "images/map_OSR.jpg",
  },
  modern: {
    key: "modern",
    name: "White Plume Mountain — Illustrated",
    src: "images/map_modern.jpg",
  },
};

/* --------------------------------------------------------------------------
   Utilities
   -------------------------------------------------------------------------- */

export function uid(prefix = "id") {
  const rand = typeof crypto !== "undefined" && crypto.getRandomValues
    ? Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("")
    : Math.random().toString(16).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function deepClone(value) {
  if (typeof structuredClone === "function") {
    try { return structuredClone(value); } catch { /* fall back */ }
  }
  return JSON.parse(JSON.stringify(value));
}

export function rollDie(sides) {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const max = Math.floor(0xffffffff / sides) * sides;
    const buf = new Uint32Array(1);
    let n = 0;
    do { crypto.getRandomValues(buf); n = buf[0]; } while (n >= max);
    return (n % sides) + 1;
  }
  return Math.floor(Math.random() * sides) + 1;
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatTurnRounds(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  if (total === 0) return "expired";
  if (total < ROUND_SECONDS) return "< 1 round";
  const turns = Math.floor(total / TURN_SECONDS);
  const rounds = Math.floor((total % TURN_SECONDS) / ROUND_SECONDS);
  const parts = [];
  if (turns > 0) parts.push(`${turns} turn${turns === 1 ? "" : "s"}`);
  if (rounds > 0) parts.push(`${rounds} round${rounds === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" ") : "1 round";
}

export function formatMinutesValue(seconds) {
  const mins = Math.round((Number(seconds) || 0) / 60 * 100) / 100;
  return Number.isInteger(mins) ? String(mins) : mins.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

export function slugify(value, fallback = "session") {
  const slug = String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || fallback;
}

export function formatClock(iso) {
  try {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
  } catch {
    return "";
  }
}

export function nowIso() {
  return new Date().toISOString();
}

/* --------------------------------------------------------------------------
   Defaults
   -------------------------------------------------------------------------- */

export function createDefaultState() {
  const now = nowIso();
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: {
      name: "White Plume Mountain",
      createdAt: now,
      updatedAt: now,
    },
    timers: {
      paused: false,
      items: [],
    },
    map: {
      source: {
        kind: "builtin",
        key: "osr",
        src: BUILTIN_MAPS.osr.src,
        dataUrl: null,
        name: BUILTIN_MAPS.osr.name,
      },
      grid: { enabled: false, size: 40, opacity: 0.22, color: "#e0b15c" },
      overlay: { enabled: false, name: "", dataUrl: null, opacity: 0.55 },
      notes: { enabled: true, items: [] },
      fog: { enabled: true, ops: [] },
    },
    tokens: [],
    combat: {
      mode: "side",
      active: false,
      round: 1,
      activeId: null,
      activeSide: null,
      initiative: { party: 0, monster: 0 },
      sync: true,
      skipDefeated: true,
      items: [],
      log: [],
    },
    audio: {
      enabled: true,
      volume: 0.6,
    },
    ...createV2Defaults(),
  };
}

/* --------------------------------------------------------------------------
   Sanitisation — loaded files are untrusted, so every field is rebuilt.
   -------------------------------------------------------------------------- */

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function str(value, fallback = "", max = 500) {
  if (typeof value !== "string") return fallback;
  return value.slice(0, max);
}

function num(value, fallback, min = -Infinity, max = Infinity) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

function int(value, fallback, min = -Infinity, max = Infinity) {
  return Math.round(num(value, fallback, min, max));
}

function bool(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function safeId(value, prefix) {
  if (typeof value === "string" && /^[A-Za-z0-9_-]{1,96}$/.test(value)) return value;
  return uid(prefix);
}

function dataUrl(value, maxLength = 24_000_000) {
  if (typeof value !== "string") return "";
  // Only bitmap data URLs from FileReader/canvas are accepted. This keeps
  // untrusted session files from smuggling markup through an <img> source.
  if (!/^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i.test(value)) return "";
  if (value.length > maxLength) return "";
  return value;
}

function isoDate(value, fallback = nowIso()) {
  if (typeof value !== "string") return fallback;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return fallback;
  return new Date(t).toISOString();
}

function point(value) {
  if (!isObject(value)) return null;
  const x = Number(value.x);
  const y = Number(value.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: clamp(x, -1_000_000, 1_000_000), y: clamp(y, -1_000_000, 1_000_000) };
}

function points(value, max = 30_000) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value.slice(0, max)) {
    const p = point(item);
    if (p) out.push(p);
  }
  return out;
}

function normalizeTimer(raw) {
  if (!isObject(raw)) return null;
  const category = ["spell", "light", "custom"].includes(raw.category) ? raw.category : "custom";
  const durationSec = int(raw.durationSec, 600, 1, 31_536_000);
  let remainingSec = int(raw.remainingSec, durationSec, 0, 315_360_000);
  const expired = remainingSec <= 0;
  const running = expired ? false : bool(raw.running, false);
  return {
    id: safeId(raw.id, "timer"),
    label: str(raw.label, "Timer", 120).trim() || "Timer",
    category,
    durationSec,
    remainingSec,
    running,
    expired,
    notified: expired ? bool(raw.notified, false) : false,
    createdAt: isoDate(raw.createdAt),
  };
}

function normalizeFogOp(raw) {
  if (!isObject(raw) || !isObject(raw.shape)) return null;
  const mode = raw.mode === "hide" ? "hide" : "reveal";
  const shape = raw.shape;
  if (shape.type === "rect") {
    const x = num(shape.x, null, -1_000_000, 1_000_000);
    const y = num(shape.y, null, -1_000_000, 1_000_000);
    const w = num(shape.w, null, -1_000_000, 1_000_000);
    const h = num(shape.h, null, -1_000_000, 1_000_000);
    if ([x, y, w, h].some((v) => v === null) || Math.abs(w) < 1 || Math.abs(h) < 1) return null;
    return { id: safeId(raw.id, "fog"), mode, shape: { type: "rect", x, y, w, h } };
  }
  if (shape.type === "brush") {
    const pts = points(shape.points, 40_000);
    if (!pts.length) return null;
    return {
      id: safeId(raw.id, "fog"),
      mode,
      shape: { type: "brush", points: pts, radius: num(shape.radius, 60, 1, 2000) },
    };
  }
  if (shape.type === "poly") {
    const pts = points(shape.points, 10_000);
    if (pts.length < 3) return null;
    return { id: safeId(raw.id, "fog"), mode, shape: { type: "poly", points: pts } };
  }
  return null;
}

function normalizeNote(raw) {
  if (!isObject(raw)) return null;
  const p = point(raw);
  if (!p) return null;
  const text = str(raw.text, "", 8000);
  if (!text.trim()) return null;
  return {
    id: safeId(raw.id, "note"),
    x: p.x,
    y: p.y,
    text,
    showToPlayers: bool(raw.showToPlayers, false),
    createdAt: isoDate(raw.createdAt),
  };
}

function normalizeToken(raw) {
  if (!isObject(raw)) return null;
  const type = raw.type === "monster" ? "monster" : "player";
  const maxHpRaw = raw.maxHp;
  let maxHp = null;
  let hp = null;
  if (typeof maxHpRaw === "number" && Number.isFinite(maxHpRaw) && maxHpRaw >= 0) {
    maxHp = Math.round(clamp(maxHpRaw, 0, 100_000));
    hp = int(raw.hp, maxHp, 0, maxHp);
  }
  const p = point(raw);
  if (!p) return null;
  return {
    id: safeId(raw.id, "token"),
    name: str(raw.name, type === "monster" ? "Monster" : "Hero", 120).trim() || (type === "monster" ? "Monster" : "Hero"),
    type,
    x: p.x,
    y: p.y,
    r: num(raw.r, 40, 4, 2000),
    hidden: bool(raw.hidden, false),
    description: str(raw.description, "", 12_000),
    image: dataUrl(raw.image),
    color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : type === "monster" ? "#c8544b" : "#6fa8ff",
    maxHp,
    hp,
    defeated: maxHp !== null && hp !== null && hp <= 0,
    createdAt: isoDate(raw.createdAt),
  };
}

function normalizeCombatant(raw) {
  if (!isObject(raw)) return null;
  const side = raw.side === "monster" ? "monster" : "party";
  const maxHpRaw = raw.maxHp;
  let maxHp = null;
  let hp = null;
  if (typeof maxHpRaw === "number" && Number.isFinite(maxHpRaw) && maxHpRaw > 0) {
    maxHp = Math.round(clamp(maxHpRaw, 1, 100_000));
    hp = int(raw.hp, maxHp, 0, maxHp);
  }
  return {
    id: safeId(raw.id, "combat"),
    name: str(raw.name, "Combatant", 120).trim() || "Combatant",
    side,
    initiative: int(raw.initiative, 0, -100, 1000),
    initMod: int(raw.initMod, 0, -99, 99),
    hp,
    maxHp,
    ac: str(raw.ac, "", 24).trim(),
    notes: str(raw.notes, "", 4000),
    tokenId: typeof raw.tokenId === "string" && /^[A-Za-z0-9_-]{1,96}$/.test(raw.tokenId) ? raw.tokenId : null,
    defeated: maxHp !== null && hp !== null && hp <= 0,
    createdAt: isoDate(raw.createdAt),
  };
}

function normalizeLog(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isObject)
    .slice(-80)
    .map((entry) => ({
      id: safeId(entry.id, "log"),
      text: str(entry.text, "", 500),
      at: isoDate(entry.at),
    }))
    .filter((entry) => entry.text);
}


/* --------------------------------------------------------------------------
   Schema version 2 sections: players, dungeon turn, and world.
   -------------------------------------------------------------------------- */

const CALENDAR_PRESETS = ["standard", "greyhawk", "custom"];
const WEATHER_BIOMES = ["temperate", "mountain", "swamp", "arctic", "desert"];
const WEATHER_CONDITIONS = ["clear", "overcast", "rain", "storm", "fog", "snow", "ash"];
const WIND_LEVELS = ["calm", "light", "strong", "gale"];

function stringList(value, maxItems = 20, maxLength = 40) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value.slice(0, maxItems)) {
    if (typeof item !== "string") continue;
    const text = item.trim().slice(0, maxLength);
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function normalizeInventory(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const raw of value.slice(0, 100)) {
    if (typeof raw === "string") {
      const name = str(raw, "", 120).trim();
      if (name) out.push({ id: safeId(null, "item"), name, slots: 1, description: "", qty: 1 });
      continue;
    }
    if (!isObject(raw)) continue;
    const name = str(raw.name, "", 120).trim();
    if (!name) continue;
    out.push({
      id: safeId(raw.id, "item"),
      name,
      slots: num(raw.slots, 1, 0, 100),
      description: str(raw.description, "", 2000),
      qty: int(raw.qty, 1, 1, 999),
    });
  }
  return out;
}

function normalizeSpellSlots(value) {
  const out = {};
  if (!isObject(value)) return out;
  for (let level = 1; level <= 9; level += 1) {
    const key = String(level);
    if (value[key] === undefined) continue;
    out[key] = int(value[key], 0, 0, 99);
  }
  return out;
}

function normalizePlayer(raw) {
  if (!isObject(raw)) return null;
  const hp = isObject(raw.hp) ? raw.hp : {};
  const max = int(hp.max, 10, 1, 100_000);
  return {
    id: safeId(raw.id, "player"),
    name: str(raw.name, "Adventurer", 120).trim() || "Adventurer",
    tokenId: typeof raw.tokenId === "string" && /^[A-Za-z0-9_-]{1,96}$/.test(raw.tokenId) ? raw.tokenId : null,
    hp: { current: int(hp.current, max, 0, max), max },
    ac: str(raw.ac, "", 24).trim(),
    statusEffects: stringList(raw.statusEffects),
    inventory: normalizeInventory(raw.inventory),
    spellSlots: normalizeSpellSlots(raw.spellSlots),
  };
}

function normalizeDungeonTurn(raw) {
  if (!isObject(raw)) return { count: 0, wanderEvery: 2, restEvery: 6 };
  return {
    count: int(raw.count, 0, 0, 1_000_000),
    wanderEvery: int(raw.wanderEvery, 2, 1, 100),
    restEvery: int(raw.restEvery, 6, 1, 100),
  };
}

function normalizeWeather(raw) {
  const base = createV2Defaults().world.weather;
  if (!isObject(raw)) return base;
  return {
    enabled: bool(raw.enabled, false),
    biome: WEATHER_BIOMES.includes(raw.biome) ? raw.biome : "temperate",
    condition: WEATHER_CONDITIONS.includes(raw.condition) ? raw.condition : "clear",
    intensity: num(raw.intensity, base.intensity, 0, 3),
    wind: WIND_LEVELS.includes(raw.wind) ? raw.wind : "calm",
    mechanicalNote: str(raw.mechanicalNote, "", 200),
    showCanvasEffect: bool(raw.showCanvasEffect, false),
  };
}

function normalizeWorld(raw) {
  const base = createV2Defaults().world;
  if (!isObject(raw)) return base;
  const clock = isObject(raw.clock) ? raw.clock : {};
  return {
    clock: {
      year: int(clock.year, base.clock.year, 1, 100_000),
      month: int(clock.month, base.clock.month, 1, 12),
      day: int(clock.day, base.clock.day, 1, 31),
      hour: int(clock.hour, base.clock.hour, 0, 23),
      minute: int(clock.minute, base.clock.minute, 0, 59),
    },
    calendarPreset: CALENDAR_PRESETS.includes(raw.calendarPreset) ? raw.calendarPreset : "standard",
    syncWithTimers: bool(raw.syncWithTimers, true),
    weather: normalizeWeather(raw.weather),
  };
}

export function normalizeState(raw) {
  const base = createDefaultState();
  if (!isObject(raw)) return base;

  const meta = isObject(raw.meta) ? raw.meta : {};
  base.meta.name = str(meta.name, base.meta.name, 72).trim() || base.meta.name;
  base.meta.createdAt = isoDate(meta.createdAt);
  base.meta.updatedAt = isoDate(meta.updatedAt);

  if (isObject(raw.timers)) {
    base.timers.paused = bool(raw.timers.paused, false);
    if (Array.isArray(raw.timers.items)) {
      base.timers.items = raw.timers.items.map(normalizeTimer).filter(Boolean).slice(0, 500);
    }
  }

  if (isObject(raw.map)) {
    const map = raw.map;

    if (isObject(map.source)) {
      const source = map.source;
      const builtinKey = source.key === "modern" ? "modern" : source.key === "osr" ? "osr" : null;
      const uploaded = dataUrl(source.dataUrl, 40_000_000);
      if (source.kind === "data" && uploaded) {
        base.map.source = {
          kind: "data",
          key: null,
          src: null,
          dataUrl: uploaded,
          name: str(source.name, "Uploaded map", 160) || "Uploaded map",
        };
      } else if (builtinKey) {
        base.map.source = {
          kind: "builtin",
          key: builtinKey,
          src: BUILTIN_MAPS[builtinKey].src,
          dataUrl: null,
          name: str(source.name, BUILTIN_MAPS[builtinKey].name, 160) || BUILTIN_MAPS[builtinKey].name,
        };
      }
    }

    if (isObject(map.grid)) {
      base.map.grid = {
        enabled: bool(map.grid.enabled, false),
        size: num(map.grid.size, 40, 4, 500),
        opacity: num(map.grid.opacity, 0.22, 0, 0.9),
        color: /^#[0-9a-f]{6}$/i.test(map.grid.color) ? map.grid.color : "#e0b15c",
      };
    }

    if (isObject(map.overlay)) {
      base.map.overlay = {
        enabled: bool(map.overlay.enabled, false),
        name: str(map.overlay.name, "", 160),
        dataUrl: dataUrl(map.overlay.dataUrl, 40_000_000),
        opacity: num(map.overlay.opacity, 0.55, 0, 1),
      };
      if (!base.map.overlay.dataUrl) base.map.overlay.enabled = false;
    }

    if (isObject(map.notes)) {
      base.map.notes.enabled = bool(map.notes.enabled, true);
      if (Array.isArray(map.notes.items)) {
        base.map.notes.items = map.notes.items.map(normalizeNote).filter(Boolean).slice(0, 2000);
      }
    }

    if (isObject(map.fog)) {
      base.map.fog.enabled = bool(map.fog.enabled, true);
      if (Array.isArray(map.fog.ops)) {
        base.map.fog.ops = map.fog.ops.map(normalizeFogOp).filter(Boolean).slice(0, 5000);
      }
    }
  }

  if (Array.isArray(raw.tokens)) {
    base.tokens = raw.tokens.map(normalizeToken).filter(Boolean).slice(0, 2000);
  }

  if (isObject(raw.combat)) {
    const combat = raw.combat;
    base.combat.mode = combat.mode === "individual" ? "individual" : "side";
    base.combat.active = bool(combat.active, false);
    base.combat.round = int(combat.round, 1, 1, 100_000);
    base.combat.sync = bool(combat.sync, true);
    base.combat.skipDefeated = bool(combat.skipDefeated, true);
    if (isObject(combat.initiative)) {
      base.combat.initiative.party = int(combat.initiative.party, 0, -100, 1000);
      base.combat.initiative.monster = int(combat.initiative.monster, 0, -100, 1000);
    }
    if (Array.isArray(combat.items)) {
      base.combat.items = combat.items.map(normalizeCombatant).filter(Boolean).slice(0, 500);
    }
    base.combat.log = normalizeLog(combat.log);
    base.combat.activeId = typeof combat.activeId === "string" ? combat.activeId : null;
    if (base.combat.activeId && !base.combat.items.some((item) => item.id === base.combat.activeId)) {
      base.combat.activeId = null;
    }
    base.combat.activeSide = combat.activeSide === "party" || combat.activeSide === "monster" ? combat.activeSide : null;
    if (!base.combat.active) {
      base.combat.activeId = null;
      base.combat.activeSide = null;
    }
    const tokenIds = new Set(base.tokens.map((token) => token.id));
    for (const item of base.combat.items) {
      if (item.tokenId && !tokenIds.has(item.tokenId)) item.tokenId = null;
    }
  }

  if (isObject(raw.audio)) {
    base.audio.enabled = bool(raw.audio.enabled, true);
    base.audio.volume = num(raw.audio.volume, 0.6, 0, 1);
  }

  if (Array.isArray(raw.players)) {
    const linkedTokens = new Set(base.tokens.map((token) => token.id));
    base.players = raw.players.map(normalizePlayer).filter(Boolean).slice(0, 50);
    for (const player of base.players) {
      if (player.tokenId && !linkedTokens.has(player.tokenId)) player.tokenId = null;
    }
  }
  base.dungeonTurn = normalizeDungeonTurn(raw.dungeonTurn);
  base.world = normalizeWorld(raw.world);

  base.schemaVersion = SCHEMA_VERSION;
  return base;
}

/* --------------------------------------------------------------------------
   Store
   -------------------------------------------------------------------------- */

export class Store {
  constructor(state) {
    this.state = normalizeState(state);
    this.listeners = new Map();
    this.saveTimer = null;
    this.autosaveDisabled = false;
    this.quotaWarned = false;
  }

  on(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(handler);
    return () => this.listeners.get(event)?.delete(handler);
  }

  emit(event, payload) {
    const handlers = this.listeners.get(event);
    if (!handlers) return;
    for (const handler of [...handlers]) {
      try { handler(payload); } catch (error) { console.error(`[OSR VTT] listener for "${event}" failed`, error); }
    }
  }

  touch() {
    this.state.meta.updatedAt = nowIso();
  }

  commit(events = [], { save = true } = {}) {
    this.touch();
    const list = Array.isArray(events) ? events : [events];
    for (const event of list) this.emit(event);
    if (save) this.saveSoon();
  }

  saveSoon(delay = 800) {
    if (this.autosaveDisabled) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), delay);
  }

  saveNow() {
    if (this.autosaveDisabled) return false;
    clearTimeout(this.saveTimer);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      return true;
    } catch (error) {
      const quota = error && (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED");
      if (quota) {
        this.autosaveDisabled = true;
        if (!this.quotaWarned) {
          this.quotaWarned = true;
          toast("Session too large for browser autosave. Use Save to download a session file before closing.", "warning", 8000);
        }
      } else {
        console.warn("[OSR VTT] autosave failed", error);
      }
      return false;
    }
  }

  clearAutosave() {
    clearTimeout(this.saveTimer);
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }

  replaceState(nextState) {
    this.state = normalizeState(nextState);
    this.touch();
    for (const event of ["replaced", "timers", "map", "tokens", "combat", "notes", "audio"]) {
      this.emit(event);
    }
    this.saveSoon(100);
  }

  static loadAutosave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!isObject(parsed)) return null;
      if (Number.isInteger(parsed.schemaVersion) && parsed.schemaVersion > SCHEMA_VERSION) {
        // A newer app wrote this payload. Keep a copy before the current app
        // ever autosaves over the original key.
        try {
          localStorage.setItem(`${STORAGE_KEY}.future-v${parsed.schemaVersion}`, raw);
        } catch { /* best effort */ }
        console.warn(`[OSR VTT] autosave uses schema v${parsed.schemaVersion}; backed it up and skipped restore`);
        return null;
      }
      const { state } = migrateState(parsed);
      return normalizeState(state);
    } catch (error) {
      console.warn("[OSR VTT] could not restore autosave", error);
      return null;
    }
  }
}
