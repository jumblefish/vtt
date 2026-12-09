/* Central schema-version authority and the ordered migration pipeline.

   Everything that reads or writes a persisted session goes through this module:
   the session importer, the autosave restore, and (later) starter presets.
   Migration functions transform saved data; normalizeState() in core.js
   sanitises it afterwards. Keeping the two apart means a migration is auditable
   on its own, and a sanitisation fix never changes version semantics. */

export const SCHEMA_VERSION = 2;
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

const MIGRATIONS = new Map([[1, migrateV1ToV2]]);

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
