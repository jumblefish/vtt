/* Central schema-version authority and the ordered migration pipeline.

   Everything that reads or writes a persisted session goes through this module:
   the session importer, the autosave restore, and (later) starter presets.
   Migration functions transform saved data; normalizeState() in core.js
   sanitises it afterwards. Keeping the two apart means a migration is auditable
   on its own, and a sanitisation fix never changes version semantics. */

import { ABILITY_KEYS, SAVE_DEFINITIONS, abilityModifier, normalizeAbilityScore } from "./osr-rules.js";

export const SCHEMA_VERSION = 3;
export const FIRST_SUPPORTED_VERSION = 1;

/** New sections introduced by schemaVersion 2. Shared by defaults and migration. */
export function createV2Defaults() {
  return {
    players: [],
    dungeonTurn: {
      count: 0,
      wanderEvery: 2,
      restEvery: 6,
      exhaustion: 0,
    },
    world: {
      clock: { year: 1, month: 1, day: 1, hour: 8, minute: 0 },
      calendarPreset: "standard",
      syncWithTimers: true,
      lightingEnabled: false,
      weather: {
        enabled: false,
        biome: "temperate",
        condition: "clear",
        intensity: 1,
        wind: "calm",
        mechanicalNote: "",
        showCanvasEffect: false,
      },
    },
  };
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const finiteNumber = (value, fallback) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string" && value.trim() === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

function uniqueStrings(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const text = entry.trim().slice(0, 64);
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function itemWeightV3(item) {
  const hasWeight = item.weight !== undefined
    && item.weight !== null
    && !(typeof item.weight === "string" && item.weight.trim() === "");
  if (hasWeight) return Math.max(0, finiteNumber(item.weight, 0));
  return Math.max(0, finiteNumber(item.slots, 1)) * 100;
}

/** Map pin / token item metadata: weight replaces slots; description is kept. */
function migrateItemMetadataV3(item) {
  if (!isObject(item)) return item;
  const next = { ...item, weight: itemWeightV3(item) };
  delete next.slots;
  return next;
}

/** Player inventory: weight replaces slots; description becomes notes. */
function migrateInventoryItemV3(item) {
  if (typeof item === "string") {
    return {
      id: null,
      itemId: null,
      name: item.trim().slice(0, 120),
      qty: 1,
      weight: 100,
      equipped: true,
      onUseEffect: null,
      combinesWith: [],
      notes: "",
    };
  }
  if (!isObject(item)) return item;
  const next = { ...item, weight: itemWeightV3(item) };
  next.qty = Math.max(1, Math.round(finiteNumber(item.qty, 1)));
  next.equipped = typeof item.equipped === "boolean" ? item.equipped : true;
  next.itemId = typeof item.itemId === "string" ? item.itemId : null;
  next.onUseEffect = ["light", "unlock", "consume"].includes(item.onUseEffect) ? item.onUseEffect : null;
  next.combinesWith = uniqueStrings(item.combinesWith);
  next.notes = typeof item.notes === "string"
    ? item.notes
    : typeof item.description === "string" ? item.description : "";
  delete next.slots;
  delete next.description;
  return next;
}

function migratePlayerV2ToV3(player) {
  if (!isObject(player)) return player;
  const next = { ...player };
  const abilitiesRaw = isObject(player.abilities) ? player.abilities : {};
  const abilities = {};
  for (const key of ABILITY_KEYS) abilities[key] = normalizeAbilityScore(abilitiesRaw[key]);
  const dexMod = abilityModifier(abilities.dex);

  const legacyAc = typeof player.ac === "number"
    ? player.ac
    : typeof player.ac === "string" && player.ac.trim() !== "" ? Number(player.ac) : NaN;
  const baseAc = Number.isFinite(legacyAc)
    ? Math.round(clamp(legacyAc - dexMod, 0, 30))
    : 10;

  const savesRaw = isObject(player.saves) ? player.saves : {};
  const saves = {};
  for (const { key, wis } of SAVE_DEFINITIONS) {
    const entry = isObject(savesRaw[key]) ? savesRaw[key] : {};
    saves[key] = {
      base: Math.round(clamp(finiteNumber(entry.base, 14), 1, 20)),
      mod: Math.round(clamp(finiteNumber(entry.mod, 0), -10, 10)),
      applyWis: wis ? entry.applyWis !== false : false,
    };
  }

  const statusEffects = [];
  const traits = uniqueStrings(player.traits);
  for (const effect of uniqueStrings(player.statusEffects)) {
    if (effect.toLowerCase() === "infravision") {
      if (!traits.includes("Infravision")) traits.push("Infravision");
    } else {
      statusEffects.push(effect);
    }
  }

  const movement = isObject(player.movement) ? player.movement : {};
  next.playerName = typeof player.playerName === "string" ? player.playerName.trim().slice(0, 120) : "";
  next.class = typeof player.class === "string" ? player.class.trim().slice(0, 120) : "";
  next.race = typeof player.race === "string" ? player.race.trim().slice(0, 120) : "";
  next.level = Math.max(1, Math.round(finiteNumber(player.level, 1)));
  next.xp = Math.max(0, Math.round(finiteNumber(player.xp, 0)));
  next.ac = baseAc;
  next.abilities = abilities;
  next.saves = saves;
  next.statusEffects = statusEffects;
  next.traits = traits;
  next.movement = {
    ...movement,
    baseExploration: Math.max(0, Math.round(finiteNumber(movement.baseExploration, 120))),
  };
  next.languages = Array.isArray(player.languages) ? uniqueStrings(player.languages) : ["Alignment", "Common"];
  next.inventory = Array.isArray(player.inventory) ? player.inventory.map(migrateInventoryItemV3) : [];
  next.spellSlots = isObject(player.spellSlots) ? { ...player.spellSlots } : {};
  next.notes = typeof player.notes === "string" ? player.notes : "";
  delete next.maxSlots;
  return next;
}

/** v2 -> v3: character-sheet fields, weight encumbrance, traits, numeric base AC. */
function migrateV2ToV3(state) {
  const next = { ...state };
  if (Array.isArray(state.players)) next.players = state.players.map(migratePlayerV2ToV3);
  if (isObject(state.map)) {
    next.map = { ...state.map };
    if (isObject(state.map.notes) && Array.isArray(state.map.notes.items)) {
      next.map.notes = {
        ...state.map.notes,
        items: state.map.notes.items.map((note) => (
          isObject(note) && note.item
            ? { ...note, item: migrateItemMetadataV3(note.item) }
            : note
        )),
      };
    }
  }
  if (Array.isArray(state.tokens)) {
    next.tokens = state.tokens.map((token) => (
      isObject(token) && token.item
        ? { ...token, item: migrateItemMetadataV3(token.item) }
        : token
    ));
  }
  next.schemaVersion = 3;
  return next;
}

export class SchemaVersionError extends Error {
  constructor(message, { version = null, code = "invalid" } = {}) {
    super(message);
    this.name = "SchemaVersionError";
    this.version = version;
    this.code = code;
  }
}

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Version of a raw payload, with the same messages the load pipeline has always used. */
export function detectSchemaVersion(raw) {
  if (!isObject(raw)) {
    throw new SchemaVersionError("The file does not contain a session object.", { code: "shape" });
  }
  const version = raw.schemaVersion;
  if (version === undefined || version === null) {
    throw new SchemaVersionError(
      "No schemaVersion found — this does not look like an OSR Remote VTT session file.",
      { code: "missing" },
    );
  }
  if (!Number.isInteger(version)) {
    throw new SchemaVersionError("The session schemaVersion is malformed.", { code: "malformed" });
  }
  if (version > SCHEMA_VERSION) {
    throw new SchemaVersionError(
      `This session was created with a newer schema (v${version}); this app supports v${SCHEMA_VERSION}.`,
      { version, code: "future" },
    );
  }
  if (version < FIRST_SUPPORTED_VERSION) {
    throw new SchemaVersionError(`Unsupported session schema version v${version}.`, { version, code: "unsupported" });
  }
  return version;
}

/** v1 -> v2: add the new sections (when absent) and keep every existing field. */
function migrateV1ToV2(state) {
  const next = { ...state };
  const defaults = createV2Defaults();
  for (const [key, value] of Object.entries(defaults)) {
    if (next[key] === undefined || next[key] === null) next[key] = value;
  }
  next.schemaVersion = 2;
  return next;
}

const MIGRATIONS = new Map([[1, migrateV1ToV2], [2, migrateV2ToV3]]);

/**
 * Apply migrations in order until the payload reaches `toVersion`.
 * Tests inject a synthetic registry to prove sequential application.
 */
export function migrateState(raw, {
  fromVersion = null,
  toVersion = SCHEMA_VERSION,
  migrations = MIGRATIONS,
} = {}) {
  if (!isObject(raw)) {
    throw new SchemaVersionError("The file does not contain a session object.", { code: "shape" });
  }
  const originalVersion = fromVersion === null ? detectSchemaVersion(raw) : fromVersion;
  if (!Number.isInteger(originalVersion)) {
    throw new SchemaVersionError("The session schemaVersion is malformed.", { code: "malformed" });
  }
  if (originalVersion < FIRST_SUPPORTED_VERSION) {
    throw new SchemaVersionError(`Unsupported session schema version v${originalVersion}.`, {
      version: originalVersion,
      code: "unsupported",
    });
  }
  if (originalVersion > toVersion) {
    throw new SchemaVersionError(
      `This session was created with a newer schema (v${originalVersion}); this app supports v${toVersion}.`,
      { version: originalVersion, code: "future" },
    );
  }

  let state = raw;
  let version = originalVersion;
  const applied = [];
  while (version < toVersion) {
    const step = migrations.get(version);
    if (!step) {
      throw new SchemaVersionError(
        `Unsupported session schema version v${version}; there is no migration path to v${toVersion}.`,
        { version, code: "no-path" },
      );
    }
    const next = step(state);
    if (!isObject(next)) {
      throw new SchemaVersionError(`The migration from v${version} produced an invalid state.`, {
        version,
        code: "bad-migration",
      });
    }
    const nextVersion = next.schemaVersion;
    if (!Number.isInteger(nextVersion) || nextVersion <= version) {
      throw new SchemaVersionError(`The migration from v${version} did not advance the schema version.`, {
        version,
        code: "bad-migration",
      });
    }
    state = next;
    applied.push({ from: version, to: nextVersion });
    version = nextVersion;
    if (applied.length > 64) {
      throw new SchemaVersionError("The migration chain is too long; it may contain a loop.", { code: "loop" });
    }
  }

  return {
    state,
    fromVersion: originalVersion,
    toVersion: version,
    migrated: applied.length > 0,
    applied,
  };
}
