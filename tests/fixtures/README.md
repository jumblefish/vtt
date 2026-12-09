# Frozen session fixtures

These files are the baseline corpus for Milestone 1 and the migration regression
tests in Milestone 2. They are **frozen**: do not edit one to make a test pass,
and never regenerate expected values from the code under test.

The `session-v1-*` fixtures stay at schemaVersion 1 on purpose: they are the
migration corpus. They are expected to load, migrate to v2, and lose no data.
`session-v2-full.json` is the current-version reference.

Every fixture is byte-stable. Timestamps are fixed strings, ids are fixed, and
the embedded PNG is a 1x1 pixel so the corpus stays small (about 29 KB total).

## Loadable fixtures

| Fixture | Shape | Expected outcome |
| --- | --- | --- |
| `session-v1-full.json` | v1 envelope | Loads and migrates to v2. 3 timers (running torch, expired spell, paused custom), 2 tokens (visible player with portrait, hidden monster with HP), 2 combatants linked to tokens, 3 fog ops (rect/brush/poly), 2 notes (GM-only and player-visible), overlay data URL preserved, audio volume 0.5, plus default `players`, `dungeonTurn`, and `world`. |
| `session-v1-minimal.json` | v1 envelope | Loads and migrates to v2. Empty table on the illustrated map, no timers, tokens, or combatants. |
| `session-v1-uploaded-map.json` | v1 envelope | Loads and migrates to v2. `map.source.kind` is `"data"` and the data URL survives. |
| `session-v1-extra-keys.json` | v1 envelope with unknown keys | Loads and migrates to v2. Unknown keys are dropped; known data is kept. |
| `autosave-v1.json` | Bare v1 state, no envelope (the localStorage payload) | Loads through `parseSessionJson` and through `Store.restore()` as the legacy localStorage payload, and migrates to v2. Normalises identically to `session-v1-full.json`. |
| `session-v2-full.json` | v2 envelope with populated v2 sections | Loads unchanged. 2 players (HP, AC, conditions, inventory, spell slots), one with a token link and one dangling link that must be cleared; dungeon turn 7; world clock Year 2, Month 3, Day 12, 21:30; greyhawk calendar; storm weather. |
| `hostile-data-url.json` | Envelope | Loads defensively. `javascript:` and `data:text/html` URLs are blanked, the map falls back to the built-in OSR map, and the token survives with an empty `image`. |
| `hostile-proto-pollution.json` | Envelope with `__proto__` keys | Loads defensively. `Object.prototype` is untouched and the normalised state has no own `__proto__` property. |

## Rejected fixtures

Each of these must throw an `Error` with the message quoted below.

| Fixture | Expected outcome |
| --- | --- |
| `corrupt-invalid-json.json` | `The file is not valid JSON.` |
| `corrupt-array-root.json` | `The file does not contain a session object.` |
| `corrupt-null.json` | `The file does not contain a session object.` |
| `corrupt-missing-version.json` | `No schemaVersion found — this does not look like an OSR Remote VTT session file.` |
| `corrupt-noninteger-version.json` | `The session schemaVersion is malformed.` |
| `corrupt-newer-version.json` | `This session was created with a newer schema (v3); this app supports v2.` |
| `corrupt-version-zero.json` | `Unsupported session schema version v0.` |
| `corrupt-foreign-app.json` | `That file belongs to a different application (some-other-vtt).` |
| `corrupt-empty-state.json` | `The session file is missing its timers, map, tokens, and combat data.` |

## Size caps

The 24 MB per-image data-URL cap is exercised in memory by `tests/core.test.js`
rather than as a fixture, so the committed corpus stays small. Do not add a
multi-megabyte fixture for a size test.

## Adding a fixture

1. Add the JSON file here, with fixed timestamps and safe ids.
2. Add its expected outcome to this table.
3. Reference it from `tests/session.test.js` or `tests/migration.test.js`.
4. Never rewrite an existing fixture to accommodate a code change; a deliberate
   schema change belongs in a new versioned fixture plus a migration test.
5. One documented exception: `corrupt-newer-version.json` means "one version
   newer than the app", so it must be retargeted whenever `SCHEMA_VERSION` is
   bumped. Update it together with the version constant and the rejection test.
