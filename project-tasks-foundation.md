# OSR VTT Project Tasks - Foundation Track

This file contains Milestones 1-6 from the recommended implementation sequence:

1. Baseline and test infrastructure  (specified in full below; entry gate for every other milestone)
2. Centralized schema migration
3. IndexedDB autosave
4. Image optimization
5. Dual-window synchronization
6. Dungeon tools and player/command foundations

Complete this track before starting the feature-expansion track. The original `project-tasks` file remains the unsequenced master reference.

MILESTONE 1 - BASELINE AND TEST INFRASTRUCTURE

Priority: P0
Status: COMPLETE - harness green, extraction verified, and 33/33 browser checks passed on 2026-12-08 (section 14)
Primary Files: tests/, tests/fixtures/, tests/helpers/, package.json, src/core.js, src/session.js, src/timers.js, src/timers-logic.js, README.md, project-tasks-foundation.md

Objective: put a dependency-free, reproducible regression harness around the state, session, and timer logic that already exists, and record a verified known-good baseline of current behaviour, so Milestones 2-6 can change persistence, schema, and rendering without silently discarding saved sessions.

Scope boundaries

M1 ships no user-facing feature and changes no runtime behaviour.
The only permitted src/ changes are the behaviour-preserving extraction of timer state transitions; test-only globals are installed by test helpers, not by production modules.
No third-party dependency is introduced - not jest, vitest, jsdom, or fake-indexeddb.
IndexedDB (STORY-2.1) belongs to Milestone 2. M1 only builds the harness that judges it.
Defects found during the audit are recorded as known issues at the end of this section; they are not fixed inside M1.

Verified starting conditions (recorded 2026-12-08, Node v24.22.1)

At the start of Milestone 1 there was no package.json, tests directory, CI configuration, or LICENSE, and the repository had never run an automated test. Milestone 1 changes the first two.
src/main.js is the only entry point (index.html line 222, `<script type="module">`). The application is 10 modules and 5,574 lines of ES modules.
Node already imports src/core.js, src/session.js, and src/timers.js unchanged, because every DOM, storage, and clock access happens inside functions rather than at module scope. Verified by importing all three and calling normalizeState(), createSessionSnapshot(), and parseSessionJson() in a bare Node process.
Node 24 parses the .js files as ESM through syntax detection, so tests run without configuration; a package.json would make the module mode explicit instead of inferred.
Run from the repository root, bare `node --test` discovers and passes tests/**/*.test.js. Passing a directory (`node --test tests/`) fails on Node 24 with MODULE_NOT_FOUND, because the directory is resolved as a module. The canonical command is therefore bare `node --test`, optionally with a glob.
Autosave is localStorage-only under the key osr-vtt.autosave.v1 (src/core.js) and stores the bare state object. Session files use the `{app, schemaVersion, savedAt, state}` envelope (src/session.js). These are two different shapes and both need fixtures.
Timer state transitions are entangled with the DOM inside TimersUI: tick(), adjustAll(), toggleTimer(), restartTimer(), and editTimer() mutate state and also call toast(), audio, and store.commit() in the same method. Only formatDuration() and formatTurnRounds() are pure today, and both already live in core.js.
Two Node testability traps were confirmed: Store.saveNow() with no localStorage logs a warning and returns false, but the quota branch calls toast(), which touches document, so in Node a QuotaExceededError escapes as a ReferenceError instead of returning false.

Baseline browser-API inventory (T3.0.10)

Call-time browser APIs by module. Every module except src/main.js imports cleanly under Node, which fixes the test seam: keep pure logic out of the platform column.

| Module | Browser APIs reaching the platform | Import under Node |
| --- | --- | --- |
| src/core.js | localStorage (Store save/load/clear), crypto.getRandomValues, structuredClone, Intl | yes |
| src/session.js | none directly; Blob, File, and download helpers via src/ui.js | yes |
| src/timers.js | document, setInterval, performance.now, FormData | yes |
| src/timers-logic.js | none - pure transitions | yes |
| src/ui.js | document, Blob, FileReader, Image, canvas, navigator.clipboard, URL.createObjectURL | yes (functions touch the DOM) |
| src/map.js | document, canvas 2D, Image, ResizeObserver, requestAnimationFrame, window | yes (constructor needs a canvas) |
| src/audio.js | AudioContext, document, window | yes (constructor needs AudioContext) |
| src/combat.js, src/tokens.js, src/notes.js | document and window | yes (constructors need the DOM) |
| src/main.js | document at module scope | no - the only import that fails |

Baseline autosave sizes (T3.0.9)

Measured with JSON.stringify over the frozen fixtures before any storage change:

| Fixture | Autosave payload | Export envelope |
| --- | --- | --- |
| session-v1-full.json | 3,264 B | 3,352 B |
| session-v1-minimal.json | 731 B | 819 B |
| session-v1-uploaded-map.json | 815 B | 903 B |

The autosave payload is the bare state, about 88 bytes smaller than the export envelope. These are baseline table sizes; the 50 MB asset case in T2.1.9 needs a browser profile holding an image-heavy session.

STORY-3.0: Repository Baseline Audit and Fixture Capture

Priority: P0
Status: COMPLETE - fixtures frozen and every one verified through the real Load input in Chromium (2026-12-08)
Primary Files: tests/fixtures/, tests/fixtures/README.md, README.md, project-tasks-foundation.md

Tasks

T3.0.1: Run the application via `python3 run.py` and confirm the browser console is free of unexpected errors.
T3.0.2: Execute the manual smoke checklist: create a timer, pause/resume, bulk shift, let a timer expire, reveal/hide fog, spawn and hide a token, run one combat round, save, load, drop a file to load, and reset.
T3.0.3: Capture a hand-built minimal schemaVersion 1 session file and freeze it as a golden fixture.
T3.0.4: Capture a full schemaVersion 1 session from the running app before any refactor: builtin map, grid, every fog shape, notes, tokens with an embedded portrait, combat entries linked to tokens, and audio settings.
T3.0.5: Capture an uploaded-map session (`kind: "data"` with a small base64 PNG) to cover the data-URL path.
T3.0.6: Capture a raw autosave payload (bare state, no envelope) as a separate fixture, since it is the shape STORY-2.1 must migrate.
T3.0.7: Build a corrupt-input fixture set: invalid JSON, array root, null, missing schemaVersion, non-integer version, version 2, version 0, foreign app id, a state object with none of timers/map/tokens/combat, an oversized data URL, a `data:text/html` URL, and a `__proto__` pollution attempt.
T3.0.8: Load every captured fixture in the running app before it is frozen; record the expected outcome (loads, or rejected with a specific reason) next to it.
T3.0.9: Record the baseline autosave byte size and observed behaviour when a session exceeds the localStorage quota.
T3.0.10: Record the browser-API inventory (localStorage, document, performance, crypto, structuredClone, Intl, Blob/File, canvas/Image) to fix the test seam boundary.
T3.0.11: Log the baseline in section 14 as COMPLETE, including the baseline commit hash, and list every pre-existing defect as a known issue.

Progress

Done: T3.0.1-T3.0.11 (baseline commit 930414b). The corpus is 16 fixtures: 7 loadable (2 of them hostile-input files) and 9 rejected. All 16 were loaded through the real Load input in Chromium and produced the documented outcome, the console stayed clean apart from the intentional diagnostics for rejected files, and the manual checklist above recorded the same results. Corpus-integrity tests fail if a fixture is undocumented or if a second file is deliberately invalid JSON. The oversized-URL rule is proved by an in-memory test rather than a 24 MB fixture; the baseline autosave sizes and browser-API inventory are recorded above. Quota behaviour is covered by the Store quota unit test rather than by filling a real browser profile.

Acceptance Criteria

Fixtures exist and are byte-stable; tests never regenerate expected data from the code under test.
Each fixture documents its expected load result.
Baseline console output, autosave size, and smoke results are recorded with a commit hash.
No production file has changed at this point.

Dependencies: None.

Note: STORY-3.0 is new to the master document, so the EPIC-03 row in the dashboard becomes 4 stories (3.0, 3.1, 3.2, 3.3).

STORY-3.2: Automated Unit Tests via Node Test Runner

Priority: P0
Status: COMPLETE - 94 tests green and the in-browser smoke passed (33/33 checks, 2026-12-08)
Primary Files: tests/, package.json, src/timers-logic.js, src/core.js, src/session.js, src/timers.js, README.md

Expanded from the master entry of the same ID further below. T3.2.1-T3.2.10 are shared with that entry; T3.2.11-T3.2.20 are the milestone additions this repository actually needs.

Progress

Done: T3.2.1-T3.2.20. The suite runs with bare `node --test`, takes about 2.5 s, and reports 94 tests: 91 pass, 0 fail, 3 todo (the version 2 migration placeholders). The extraction is verified three ways: unit tests for the pure transitions, an 8,800-case differential harness against the pre-refactor logic, and a fake-DOM wiring test that drives the real TimersUI and Store. T3.2.18 passed in a real browser: 33/33 checks covering boot, timer actions, all 16 fixtures, autosave reload, and the GM/player boundary.

Tasks

T3.2.1: Confirm the module system and Node compatibility, and document that tests import src/ modules directly with no bundling.
T3.2.2: Establish tests/ structure: tests/*.test.js, tests/fixtures/, and tests/helpers/. No nested runner configuration.
T3.2.3: Add core state sanitization tests.
T3.2.4: Add session schema validation tests.
T3.2.5: Add corrupt-file rejection tests.
T3.2.6: Add timer bulk-shift tests.
T3.2.7: Add timer expiration tests.
T3.2.8: Add edge-case and migration tests.
T3.2.9: Ensure tests run using `node --test`.
T3.2.10: Document the test command in README.md.
T3.2.11: Add tests/helpers/memory-storage.js: a Map-backed localStorage shim with setItem/getItem/removeItem and a selectable QuotaExceededError mode, installed before each Store test.
T3.2.12: Add tests/helpers/dom-shim.js: `document.getElementById` returning null, which is enough to make toast() a no-op and to exercise the quota branch of saveNow().
T3.2.13: Add tests/helpers/fixtures.js: read tests/fixtures via node:fs using a path derived from import.meta.url, and return deep clones so tests cannot cross-contaminate.
T3.2.14: Add a root package.json that is private, declares `"type": "module"`, exposes `"test": "node --test"`, and has zero dependencies.
T3.2.15: Extract timer state transitions from TimersUI into a pure module: applyTick(items, deltaSeconds), applyShift(items, deltaSeconds), restartTimerState(timer), and summarizeTimers(items). They mutate their input in place and return `{ changed, expired }`, with `expired` listing the timers that crossed zero, matching current semantics exactly. TimersUI keeps rendering, audio, toasts, and store.commit().
T3.2.16: Keep elapsed seconds an explicit parameter so tests need no clock injection; TimersUI keeps the performance.now() accumulator and the 30 s persist interval.
T3.2.17: Reserve tests/migration.test.js as a scaffold that loads the frozen v1 fixtures; its assertions land with STORY-2.1, but the file and fixtures exist now.
T3.2.18: Re-run the manual smoke checklist after the extraction and diff the result against the STORY-3.0 baseline.
T3.2.19: Update README.md with the tests/ and timers-logic.js entries in the project layout, a Testing section (command, Node floor, how to add a fixture), and the offline/no-dependency guarantee.
T3.2.20: Update the dashboard counts and append the execution log entry.

Test coverage matrix

| Test file | Logic under test | Representative assertions |
| --- | --- | --- |
| tests/core.test.js | Defaults, sanitisation, allow-lists, cross-reference pruning, formatting | schemaVersion is always forced to SCHEMA_VERSION; clamps hold (grid size 4-500, token radius 4-2000, combat round >= 1); invalid ids regenerate with the right prefix; data:text/html and javascript: URLs are rejected while png/jpeg/webp/gif/avif base64 are accepted; token hp/maxHp pair up and defeated follows hp <= 0; combat tokenId is cleared when the token is gone and activeId when combat is inactive; fog rects under 1 px and polygons under 3 points are dropped; logs trim to 80 non-empty entries |
| tests/session.test.js | Snapshot shape, envelope and bare-state tolerance, rejection matrix, idempotence | snapshot carries app id, schemaVersion, ISO savedAt, and a deep copy; each corrupt fixture throws with its specific message; unknown keys are dropped; parse does not mutate input; parse-then-normalize is idempotent |
| tests/timers.test.js | Tick, shift, restart, summary | only running unexpired timers decrement; sub-second remainder changes nothing; expiry sets remainingSec 0, expired true, running false, notified false and is reported once; shift clamps at zero and reports only newly expired timers; a positive shift resurrects an expired timer and clears notified; summarizeTimers drives the global pause button |
| tests/timers-ui.test.js | TimersUI wiring through Store | construction renders; tick advances and expires the real state; bulk shift runs through the store; restart refills; global pause freezes the countdown |
| tests/migration.test.js | Frozen v1 fixture normalisation | no section is lost or altered for any frozen fixture (scaffold now, assertions in M2) |
| tests/helpers/ | Test seams, not a suite | storage shim, document shim, fixture loader |

Behaviour the tests must pin rather than "fix"

The global paused flag is checked by the caller, so the pure functions must not read it.
applyShift deliberately does not cap remainingSec at durationSec; a test must lock in that current behaviour instead of silently changing it.
Shift reports an expiry only for timers that were not already expired, and exhaustion rewinds at the zero boundary rather than going negative.

Implementation sequence

Step 1: Baseline audit and fixture freeze (STORY-3.0). Deliverable: tests/fixtures/* plus a section 14 entry. Verify: every fixture loads or is rejected exactly as documented in the running app.
Step 2: Harness bootstrap. Deliverable: package.json, tests/helpers/, one placeholder suite. Verify: bare `node --test` passes from the repository root; the placeholder is then deleted.
Step 3: Tests against unchanged code: core.test.js and session.test.js. No src/ edits. Surprising behaviour is recorded as a known issue, not patched.
Step 4: Timer extraction into timers-logic.js with TimersUI delegating to it. Verify in the browser: existing timers keep counting, expiry toast and chime still fire, bulk shift and pause all still work, and a session saved in step 1 still loads.
Step 5: tests/timers.test.js against the extracted module, then a red/green demonstration: temporarily revert one clamp and confirm the suite fails.
Step 6: Storage-seam tests for saveNow(), clearAutosave(), and loadAutosave() using the memory-storage and dom shims, including the quota path returning false.
Step 7: Documentation and logging: README Testing section, dashboard counts, section 14 entry summarising files, commands, and results.

Milestone exit criteria

`node --test` run from the repository root passes with no network access, no dependency install, and no browser profile required.
Every behaviour in the coverage matrix has at least one assertion.
The suite is demonstrated red by reverting one sanctioned clamp, then restored to green.
The only production refactor is the timer extraction, and the smoke checklist matches the STORY-3.0 baseline.
A session exported before Milestone 1 still loads after it, with no data loss.
README documents the command and Node floor, and the project layout matches the tree.
STORY-3.0 and STORY-3.2 are marked COMPLETE only after all of the above, with section 14 entries recording commits and test output.

Browser verification checklist (executed 2026-12-08; kept as the regression procedure)

Run at http://127.0.0.1:8123 after `python3 run.py`, in Chromium or Firefox, with DevTools open.

1. Load the app and confirm the console is free of errors and the Network tab shows no failed requests.
2. Load `tests/fixtures/session-v1-full.json` with Load, then again by dragging it onto the window. Each time confirm: the session name, 3 timer cards (running torch, expired spell, paused potion), 2 tokens, 3 fog shapes, 2 notes, and 2 combatants.
3. Confirm the torch counts down, then press +10 minutes and confirm every remaining timer moves forward.
4. Shorten a timer to a few seconds with the edit dialog and confirm the expiry toast and chime; press play to restart it.
5. Press Pause all, confirm countdowns freeze, resume, and confirm they continue.
6. Load `tests/fixtures/corrupt-newer-version.json` and `tests/fixtures/corrupt-empty-state.json`; confirm the exact rejection messages from tests/fixtures/README.md appear as toasts.
7. Save to a JSON file, reload the page, and confirm autosave restored the session unchanged.

Executed on 2026-12-08 with a throwaway Playwright 1.65.2 + Chromium headless-shell harness (installed under `tmp-browser/`, never added to package.json, deleted after the run). All 33 checks passed, including steps 1-7 above and every fixture through the Load input. Re-run this checklist after any change to persistence, the session pipeline, or the timer panel; the oversized-URL, quota-failure, and rejection-message cases are already covered automatically by `node --test`.

Recorded decisions

package.json is accepted: zero dependencies, explicit ESM mode, and `npm test` as a convenience alias while `node --test` stays canonical.
Pure extraction is preferred over DOM simulation: jsdom is rejected as a dependency, and the DOM-touching layer stays in manual smoke scope and, later, in INTEGRATION-04.
Test-only global shims are preferred over changing Store: production keeps reading globalThis.localStorage, and helpers install the shim before each test. If Milestone 2 needs a storage seam for IndexedDB, it is added there, not here.

Known issues carried forward (recorded during STORY-3.0)

Recorded for visibility only; none may be fixed inside M1.

The quota branch of Store.saveNow() threw when `document` was unavailable, because toast() ran inside the catch block (resolved in Milestone 3: save failures use a DOM-safe notifier).
normalizeTimer() allows remainingSec up to 315,360,000 seconds (roughly ten years) while durationSec is capped at 31,536,000, so an imported timer can start over-long.
parseSessionJson() rejected any schemaVersion below 1 and any version above the current one, with no migration pipeline (resolved in Milestone 2).
applyShift() does not cap remainingSec at durationSec, so a large forward shift leaves a timer with more time than its nominal duration (pinned by a test, not fixed).
TimersUI.render() re-applies the first preset (torch, 60 minutes) to the add-timer form on every render, so the minutes field resets after any commit while a GM may be typing into it.

MILESTONE 2 - CENTRALIZED SCHEMA MIGRATION

Priority: P0
Status: COMPLETE - v2 pipeline shipped and verified in a browser on 2026-12-08 (section 14)
Primary Files: src/migrations.js, src/core.js, src/session.js, tests/migration.test.js, tests/fixtures/, README.md, project-tasks-foundation.md

Objective: give the application one schema-version authority and one migration pipeline, then use it to ship schemaVersion 2 (players, dungeon turn, world) so that every existing v1 session and autosave payload loads through the same path without data loss.

Scope boundaries

M2 changes serialization, validation, and defaults only. Player, turn-tracker, clock, and weather interfaces arrive in later milestones and read the v2 containers added here.
v1 remains the only supported input version. v0 and malformed files stay rejected, and versions above the current one are rejected rather than guessed.
The frozen v1 fixture corpus is not rewritten. The one fixture whose meaning is "newer than the app" is retargeted to v3 because v2 is now current, and that is recorded in tests/fixtures/README.md.
No IndexedDB work here; M3 consumes this pipeline when autosave moves.

Verified starting conditions

At the start of M2, SCHEMA_VERSION = 1 lived in src/core.js, Store.loadAutosave rejected any payload whose version differed, and parseSessionJson rejected any version that was not exactly 1. All three now flow through one pipeline.
Session envelopes carry {app, schemaVersion, savedAt, state}; autosave payloads are bare state objects. Both can carry schemaVersion.
normalizeState() rebuilds every field from an allow-list and then pins schemaVersion to the current constant, so additive sections get defaults but nothing is migrated explicitly.
Player, dungeon-turn, clock, and weather shapes come from design_document.md (Story 5.1, 1.2, 7.1, 7.2), so v2 can be defined now without inventing fields.

INTEGRATION-01: Single Version Authority and Migration Pipeline

Tasks

T2.1.1: Inventory every read and write of schemaVersion across src/, tests/, and fixtures.
T2.1.2: Add src/migrations.js with SCHEMA_VERSION, FIRST_SUPPORTED_VERSION, the ordered MIGRATIONS registry, createV2Defaults(), detectSchemaVersion(), and migrateState().
T2.1.3: Re-export SCHEMA_VERSION from src/core.js so every existing import keeps working unchanged.
T2.1.4: Route parseSessionJson through detect -> migrate -> normalize, and add parseSessionPayload() returning { state, fromVersion, toVersion, migrated }.
T2.1.5: Route Store.loadAutosave through the same migration path instead of rejecting mismatched versions.
T2.1.6: Reject versions above current, non-integer versions, versions below 1, and an envelope/state version disagreement, each with a specific message.
T2.1.7: Prove sequential application with an injected synthetic chain in tests.
T2.1.8: Keep migration and normalization separate: migrateState() transforms, normalizeState() sanitises.

SCHEMA VERSION 2

Tasks

T2.2.1: Add players: [] with {id, name, tokenId, hp: {current, max}, ac, statusEffects, inventory, spellSlots}, normalised defensively.
T2.2.2: Add dungeonTurn {count, wanderEvery, restEvery} with defaults 0 / 2 / 6.
T2.2.3: Add world {clock: {year, month, day, hour, minute}, calendarPreset, syncWithTimers, weather} with documented defaults.
T2.2.4: Implement the 1 -> 2 migration: add missing sections, preserve every v1 section verbatim, and set the version to 2.
T2.2.5: Guarantee normalisation never writes schemaVersion 1, and that a v1 payload cannot be re-saved as v1.
T2.2.6: Normalise player records (HP clamps, AC, status list, inventory entries, spell slots) and drop token links that point at no token.
T2.2.7: Normalise dungeonTurn counters and world clock/weather with range clamps and allow-lists.
T2.2.8: Surface migration in the UI: loading a v1 file shows a "migrated from v1 to v2" toast; autosave restore stays silent.
T2.2.9: Add a v2 fixture with populated players, dungeon turn, clock, and weather; keep the v1 fixtures frozen.
T2.2.10: Replace the migration.test.js todos with lossless v1 -> v2 tests, idempotence tests, and rejection tests.

Progress

Done: T2.1.1-T2.1.8 and T2.2.1-T2.2.10. src/migrations.js owns SCHEMA_VERSION = 2, FIRST_SUPPORTED_VERSION, the ordered MIGRATIONS registry, createV2Defaults(), detectSchemaVersion(), and migrateState(); src/core.js re-exports SCHEMA_VERSION and builds its defaults from the same v2 definitions. loadAutosave migrates v1 payloads and backs up any future-version payload to osr-vtt.autosave.v1.future-vN before it could be overwritten. parseSessionPayload() reports what migrated, and loadSessionFile() toasts the upgrade. The corpus is 17 fixtures: the 7 v1 loadables (now migrating), the 9 rejections, and session-v2-full.json; corrupt-newer-version.json was deliberately retargeted to v3 and that exception is documented in tests/fixtures/README.md.
Verified: 108 tests, 108 pass, 0 todo; browser run 16/16 checks covering boot from a v1 autosave, v1 file upgrade toast, v3 rejection, v2 load with populated players/turn/weather, and a v2 autosave reload.
No network, no new dependency: the migration pipeline is native JavaScript and the browser harness was throwaway.

Acceptance Criteria

One module defines the current schema version; no other file hard-codes it.
A v1 session file and a v1 autosave payload both load and become v2 with zero loss: meta, timers, map, fog, notes, tokens, combat, and audio.
The v1 fixtures are covered by tests; the v2 fixture loads unchanged and stays v2.
schemaVersion 3 is rejected, as are v0, missing, non-integer, and mismatched envelope/state versions, each with a specific message.
The synthetic chain proves migrations run in order and exactly once each.
Loading a migrated file tells the user it was migrated.
README documents the version policy and the v2 state shape.

Dependencies: Milestone 1 harness, fixtures, and the existing load pipeline.

Implementation sequence

Step 1: Add src/migrations.js and move the version authority there; re-export from core.js.
Step 2: Extend createDefaultState() and normalizeState() with the v2 sections.
Step 3: Implement the 1 -> 2 migration and wire parseSessionPayload() and Store.loadAutosave() through it.
Step 4: Update the affected core/session tests and add tests/migrations.test.js.
Step 5: Retarget the newer-version fixture to v3 and add the v2 fixture.
Step 6: Document the policy in README and verify in a browser.

MILESTONE 3 - INDEXEDDB AUTOSAVE

Priority: P0
Status: COMPLETE - IndexedDB persistence shipped and verified in a browser on 2026-12-09 (section 14)
Primary Files: src/storage.js, src/core.js, src/session.js, src/main.js, tests/storage.test.js, README.md, project-tasks-foundation.md

Objective: move active-session persistence from localStorage to native IndexedDB so large sessions autosave without the ~5 MB quota, while existing sessions migrate exactly once, after verification.

Scope boundaries

Storage only: the session file format, export/import, and schema migrations are unchanged.
No third-party IndexedDB wrapper (no idb, Dexie, or fake-indexeddb). Tests inject an in-memory backend with the same contract; the real backend is verified in a browser.
localStorage is no longer a persistence mode; it is read once for the migration and then cleared.
Player, clock, weather, and image-optimization work stay in their own milestones.

Verified starting conditions

Autosave was localStorage-only under osr-vtt.autosave.v1 through synchronous Store.saveNow() and Store.loadAutosave().
Boot was synchronous, so the restore had to complete before any UI was constructed.
Node has no IndexedDB, so the test seam had to be a backend contract rather than a browser shim.

Design as implemented

Database osr-vtt, version 1, object store sessions keyed by "key". The autosave record is {key: "autosave", schemaVersion, savedAt, state}.
Backend contract is {read, write, remove, close}. createIndexedDbBackend() opens lazily, reopens after a failure, closes on versionchange, and rejects a blocked upgrade with a clear error.
Store.saveNow() is async and serialised through a promise chain; saveSoon() keeps the debounce, and pagehide, beforeunload, and visibilitychange still flush.
Store.restore() reads IndexedDB first; on a miss it migrates the legacy localStorage payload, reads the record back, compares it with the migrated state, and only then removes the legacy key.
Future-version payloads, whether an IndexedDB record or a legacy payload, are copied to autosave.future-vN or <key>.future-vN before being skipped.
A quota error disables autosave with a warning; a transient error logs, recycles the backend, keeps autosave enabled, and retries on the next save. Toast calls are DOM-safe so failures stay testable.

Tasks

T2.1.1: Audit the existing persistence implementation - done.
T2.1.2: Design the database and object-store schema - done (see Design above).
T2.1.3: Implement native IndexedDB reads - done (src/storage.js).
T2.1.4: Implement native IndexedDB writes - done.
T2.1.5: Integrate IndexedDB with the autosave lifecycle - done (async serialised saves plus lifecycle flushes).
T2.1.6: Implement the first-load localStorage migration - done.
T2.1.7: Verify migrated data before clearing legacy storage - done (read-back plus equality check).
T2.1.8: Handle IndexedDB errors and interrupted transactions - done (quota disables, transient recycles and retries).
T2.1.9: Test large sessions with 50 MB+ assets - done (52 MB unit test, 60 MB browser test).
T2.1.10: Verify export/import compatibility - done (round-trip test after restore).

Acceptance Criteria

Active session persistence uses IndexedDB - yes, database osr-vtt.
No external libraries - yes; the backend is native and tests inject a memory backend.
Existing localStorage sessions migrate automatically - yes, on first boot.
Legacy storage is cleared only after successful migration - yes; a failed write or failed verification keeps the legacy copy.
Large sessions autosave without localStorage quota errors - yes; 60 MB verified in Chromium, 2.1 s save.
Reloading restores the most recently saved session - yes, including after the legacy key is gone.

Progress

Done: all of STORY-2.1. src/storage.js adds the backend; Store.saveNow() is async and serialised; Store.restore() migrates and verifies; main.js awaits the restore before building the UI and exposes persistence source in window.OSR_VTT for diagnostics; session save and reset await the new async API.
Verified: 118 tests, 118 pass, 0 fail. Browser run 15/15: legacy v1 localStorage migrated and cleared, record present in IndexedDB, reload restores from IndexedDB with localStorage empty, an edited name persists, a 60 MB session saves in about 2.1 s and restores after reload, no console errors.
No new dependency: the harness was throwaway and the project still has none.

Dependencies: Milestone 2 migration pipeline (Store.restore reuses migrateState).

MILESTONE 4 - AUTOMATIC IMAGE DOWNSCALING AND COMPRESSION

Priority: P1
Status: COMPLETE - upload optimization shipped and verified in a browser on 2026-12-09 (section 14)
Primary Files: src/image-optimizer.js, src/ui.js, src/map.js, src/tokens.js, tests/image-optimizer.test.js, README.md, project-tasks-foundation.md

Objective: keep uploaded maps, overlays, and portraits small and render-friendly by scaling them proportionally, choosing an encoding that respects transparency, and telling the GM exactly what changed.

Scope boundaries

Upload pipeline only. Fog, tokens, combat, storage, and schema behaviour are untouched; optimized data URLs feed the existing state model.
No image library: the browser decodes, draws, and encodes through canvas, and the decisions live in a pure module.
Optimization happens once, before persistence, so IndexedDB and exported sessions carry the smaller asset.

Verified starting conditions

src/ui.js had one resizeImageFile(file, 512, 0.88) helper used only for portraits. It filled the canvas with #151a24 before drawing, which destroyed transparency, and it always used 512 px regardless of asset type.
Map and overlay uploads used readFileAsDataURL directly, so a 6000 px scan was stored and rendered at full size.
There was no optimizer notification and no alpha detection; PNG uploads were re-encoded as PNG, everything else as JPEG.

Design as implemented

src/image-optimizer.js is pure and DOM-free: fitWithin(), planImage(), chooseImageFormat(), typeHasAlphaChannel(), hasTransparentPixels(), and encodingIsWorthKeeping().
Limits are 4096 px for maps and overlays and 512 px for portraits; fitWithin() scales by the longest edge and rounds, keeping the aspect ratio.
planImage() leaves within-limit uploads alone unless their data URL exceeds 1.6 M characters, in which case they are recompressed at their existing dimensions.
chooseImageFormat() picks WebP at 0.85 for both opaque and transparent images, JPEG at 0.85 when WebP is unavailable and the image is opaque, and PNG when WebP is unavailable and the image has alpha.
ui.js draws to a canvas with no background fill, scans alpha in 256-row bands so a 4096 px image does not allocate a huge pixel buffer, probes canvas WebP support once, and keeps the original when a re-encode would not be smaller (unless a resize happened).
map.js and tokens.js call optimizeImageFile() with the right limit and label, then toast the resulting message such as "Map optimized: 5000x200 -> 4096x164 - 170 KB -> 19 KB".

Tasks

T2.2.1: Audit the existing image upload pipeline - done.
T2.2.2: Implement image dimension inspection - done (naturalWidth/naturalHeight before planning).
T2.2.3: Add map image resizing above 4096 px - done, including overlays.
T2.2.4: Add token portrait resizing above 512 px - done.
T2.2.5: Implement proportional scaling with an offscreen canvas - done.
T2.2.6: Detect transparency requirements - done (JPEG skipped; PNG/WebP/GIF/AVIF scanned).
T2.2.7: Implement WebP encoding at approximately 0.85 quality - done.
T2.2.8: Add JPEG fallback for opaque images - done, and PNG fallback for transparent images.
T2.2.9: Preserve transparency when encoding transparent images - done (no background fill; alpha-aware format).
T2.2.10: Add an optimization notification with before/after dimensions and sizes - done.
T2.2.11: Test image upload, rendering, and export - done (unit plus browser).

Acceptance Criteria

Oversized maps are scaled to a maximum 4096 px longest edge - yes; 5000x200 became 4096x164.
Oversized portraits are scaled to a maximum 512 px longest edge - yes; 900x900 became 512x512.
Image proportions are maintained - yes; the fitted ratio stayed within 1% of the original in tests.
Transparency is preserved - yes; a transparent portrait kept alpha 0 in the transparent region and 255 elsewhere after WebP encoding.
Optimization notifications show measurable results - yes; "Map optimized: 5000x200 -> 4096x164 - 170 KB -> 19 KB".
Normal-sized uploads are not unnecessarily resized - yes; a 300x200 PNG was stored byte-for-byte and produced no optimization toast.

Progress

Done: all of STORY-2.2. The pure planner has 20 unit tests; the canvas pipeline, upload wiring, and notifications are covered by the browser run.
Verified: 134 tests, 134 pass, 0 fail. Browser run 20/20: oversized map scaled and encoded WebP with a smaller payload; aspect ratio preserved; small map untouched; heavy within-limit map recompressed 4.7 MB to 1.0 MB at 1200x900; transparent portrait scaled to 512 with alpha intact; optimized assets survive autosave, reload, and export/re-import; no console errors.
No new dependency: the browser harness, including its small PNG generator, was throwaway.

Dependencies: Milestone 1 harness (tests), Milestone 3 storage (persistence checks).

MILESTONE 5 - DUAL-WINDOW SYNCHRONIZATION VIA BROADCASTCHANNEL

Priority: P1
Status: COMPLETE - synced player window shipped and verified with two real windows on 2026-12-09 (section 14)
Primary Files: src/sync.js, src/main.js, src/map.js, src/session.js, index.html, styles.css, tests/sync.test.js, README.md, project-tasks-foundation.md

Objective: let the GM open a separate player window that follows the table live over BroadcastChannel, while GM-only state never leaves the GM window and the player window cannot mutate or autosave the session.

Scope boundaries

Transport, projection, and permissions only; gameplay behaviour is unchanged.
The existing GM / Players toggle remains a same-window presentation mode. The new window is the synced follower and is opened from the header.
No backend, no server relay, no polling fallback. A browser without BroadcastChannel degrades to a clear message and the same-window toggle still works.
Player timers continue locally from the last snapshot; the sync channel is event-driven rather than a per-frame stream.

Verified starting conditions

Player view was a body-class presentation mode in the same window: no second window, no channel, no viewport API.
MapView kept scale and offsets internally with no get/apply methods and no change notifications.
State events already existed through Store, so synchronization could subscribe instead of polling.

Design as implemented

Channel osr-vtt.sync, protocol 1. The GM publishes projections; a player sends hello on start and retries until connected, and the GM answers with a forced full snapshot.
projectPlayerState() filters: notes require showToPlayers; hidden tokens are removed; combat entries linked to hidden tokens are removed; combat notes are blanked; roll-log lines naming hidden monsters are dropped; audio is muted; player token links to hidden tokens are cleared; heavy data URLs are blanked. The input state is never mutated.
Heavy assets (map, overlay, token portraits) travel once by signature (length plus head and tail); the player caches them, rehydrates each snapshot, and prunes stale entries. Unchanged assets are never resent.
Each snapshot carries the GM viewport; the player applies it immediately when the map is ready and defers through pendingViewport until a newly loaded image exists. MapView emits viewport changes from pan, wheel zoom, zoom buttons, fit, 100%, and centering.
Message sequence numbers drop stale or duplicate messages; role checks mean a player never publishes and the GM ignores player messages.
A launched window is ?view=player: it never calls Store.restore, sets autosaveDisabled, uses read-only session UI, hides the view toggle, launch button, and session-name field, and forces player view.

Tasks

T1.1.1: Inspect the existing state mutation and rendering architecture - done.
T1.1.2: Implement a BroadcastChannel synchronization manager - done (src/sync.js).
T1.1.3: Broadcast state changes from GM view - done (debounced store event subscriptions).
T1.1.4: Implement ?view=player detection - done.
T1.1.5: Add a Launch Player Window button - done.
T1.1.6: Apply incoming updates in the player window - done (hydrated snapshots replace the local state).
T1.1.7: Filter GM-only data before rendering the player view - done.
T1.1.8: Disable editing controls in the player window - done (read-only session UI, hidden controls, player-mode input guards, autosave off).
T1.1.9: Synchronize fog, tokens, map position, zoom, and combat - done (state snapshot plus viewport).
T1.1.10: Add synchronization and permission-boundary tests - done (unit and browser).

Acceptance Criteria

Launching opens a separate player view - yes, a named popup at ?view=player.
BroadcastChannel works without a backend - yes; no network request is made.
State changes propagate in under 100 ms locally - yes; 84 ms end-to-end including the 20 ms debounce, 3 ms on the channel.
GM-only pins, notes, and hidden monsters remain private - yes; absent from both the player state and the player DOM.
The player window cannot mutate GM state - yes; player edits never reach the GM, and the next GM update resets them.
Closing either window does not corrupt the session - yes; the GM keeps saving, a player window survives GM close, and a reopened window receives the current session.

Progress

Done: all of STORY-1.1. New src/sync.js (~330 lines) with projection, asset cache, and manager; MapView viewport API plus change events; async boot split for GM and player roles; launch button and player-window chrome.
Verified: 147 tests, 147 pass, 0 fail (13 new sync tests). Browser run 20/20 with two real windows: privacy in state and DOM, 84 ms propagation, initial/zoom/pan viewport parity, player edit rejected and reset, GM survives player close, player survives GM close, reopened player reconnects, no console errors.
No new dependency: the browser harness was throwaway.

Known limitations

The player window has no heartbeat, so after the GM closes it keeps the last snapshot and still reads "synced"; the state stays valid, and reopening reconnects.
Player timers tick locally from the last snapshot rather than streaming every tick.

Dependencies: Milestone 1 harness, Milestone 3 autosave (a player window disables it).

MILESTONE 6 - DUNGEON TOOLS AND PLAYER/COMMAND FOUNDATIONS

Priority: P1
Status: COMPLETE - all four steps shipped on 2026-12-09 (turn tracker, ruler and AoE, player status and encumbrance, command bar)

Scope: STORY-1.2 (exploration turn tracker), STORY-1.3 (ruler and AoE templates), STORY-5.1 (player records and OSR encumbrance), STORY-5.2 (interactive command bar).

STEP 1 - DUNGEON TURN TRACKER (STORY-1.2)

Status: COMPLETE
Primary Files: src/turn-tracker.js, src/timers.js, src/core.js, src/migrations.js, styles.css, tests/turn-tracker.test.js, tests/timers-ui.test.js, README.md

Objective: give the GM a one-click exploration turn that advances the counter, burns ten minutes off every timer, and flags the OSR procedure checks.

Design as implemented

src/turn-tracker.js is pure: turnReminders(), reminderText(), clampExhaustion(), and advanceDungeonTurn().
advanceDungeonTurn() increments dungeonTurn.count and applies the same -600 second shift as the bulk control, so paused timers also lose time (time passes) while already-expired timers are never reported twice. It returns the newly expired timers, which reminder checks are due, and the reminder sentence.
The v2 dungeonTurn block gains exhaustion (0..9) with a default, so older sessions pick it up through normalisation and no schema bump is needed. It survives autosave, session export, and the player-window projection.
The timer panel shows the counter to everyone; Advance 1 turn, the procedure intervals, and the exhaustion stepper are GM-only through the existing .gm-only rule, so a launched player window sees the count but cannot advance or leak reminders.
Reminders are warning toasts: wandering monster check on every second turn, mandatory rest on every sixth, combined into one message when both land (turn 6, 12, ...).

Tasks

T1.2.1: Inspect the timer architecture - done.
T1.2.2: Introduce persistent dungeonTurn state - done (v2, extended with exhaustion).
T1.2.3: Add the dungeon turn counter to the UI - done.
T1.2.4: Implement Advance 1 Dungeon Turn (+10m) - done.
T1.2.5: Deduct 600 seconds from active timers - done via applyShift(-600).
T1.2.6: Trigger wandering monster reminders every two turns - done.
T1.2.7: Trigger mandatory rest reminders every six turns - done.
T1.2.8: Add optional exhaustion penalty tracking - done (0..9 stepper).
T1.2.9: Persist turn count and procedure intervals - done (autosave, export, player projection).
T1.2.10: Test timer expiration and turn-boundary behaviour - done (unit and browser).

Acceptance Criteria

Counter starts at Turn 0 - yes.
Each turn advances exploration by 10 minutes - yes, and deducts 600 s from every timer.
Active timers lose 600 seconds - yes; paused timers shift too because time passes, matching the bulk control.
Every second turn triggers a wandering monster reminder - yes (turns 2, 4, 6...).
Every sixth turn triggers a rest reminder - yes (turns 6, 12...), combined with the wandering check on shared turns.
State survives reloads and session exports - yes, including exhaustion.

Progress

Done: STORY-1.2 in full. 167 tests, 167 pass (20 new: turn-tracker and timer-panel behaviour). Browser run 16/16: counter starts at 0; a 1-hour torch becomes 0:00 and expires on turn 6; reminders at turns 2 and 6; exhaustion 2 persists across a reload and a session re-import; the player window mirrors the count (turn 8) while hiding the controls and never showing GM reminders.
No new dependency.

STEP 2 - TACTICAL RULER AND AOE TEMPLATES (STORY-1.3)

Status: COMPLETE - shipped and verified in a browser on 2026-12-09 (section 14)
Primary Files: src/ruler.js, src/map.js, src/main.js, index.html, src/ui.js, tests/ruler.test.js, README.md

Objective: give the GM a drag ruler that reports distances in grid squares and feet, plus sphere, cone, and line templates, without ever touching map state.

Design as implemented

src/ruler.js is pure: measure() converts image-space pixels to squares and feet, rulerGeometry() returns polyline/circle/cone/rectangle geometry, and rulerSummary() labels it. It uses 5 feet per square, matching the "30 ft / 6 squares" example in the design document.
The Ruler tool converts every pointer position through screenToImage() before measuring, so distances are identical at any zoom; the browser run checks 100% and 200%.
Modes are Distance, Sphere, Cone (53.13 degrees, as wide as it is long), and Line (one square wide). The mode selector lives in a GM-only toolbar group next to Fog.
The overlay is drawn in screen space after tokens and notes and shows the shape, an origin dot, end ticks for distance, and a label such as "radius 2 sq · 10 ft" or "length 2 sq · 10 ft · 5 ft wide".
R selects or toggles the tool, Escape clears the measurement, setTool() clears it when switching away, and a frozen measurement survives until cleared. Nothing is committed to the store, so fog, tokens, notes, combat, and autosave are untouched.
The tool and mode selector are GM-only; a launched player window hides them and the R shortcut is inert there.

Tasks

T1.3.1: Inspect canvas coordinate transformations and grid scaling - done.
T1.3.2: Add the Ruler toolbar tool - done.
T1.3.3: Implement the R shortcut - done.
T1.3.4: Implement pointer-based drag measurement - done.
T1.3.5: Convert canvas distance into grid squares and feet - done (5 ft per grid square).
T1.3.6: Add Sphere/Circle measurement mode - done.
T1.3.7: Add Cone measurement mode - done.
T1.3.8: Add Line measurement mode - done.
T1.3.9: Add Escape-to-clear behaviour - done (also clears on tool switch).
T1.3.10: Ensure measurement overlays do not mutate map state - done and browser-verified.

Acceptance Criteria

Ruler measures distances accurately at different zoom levels - yes; identical results at 100% and 200%.
Measurement displays feet and grid squares - yes; e.g. "3 sq · 15 ft".
Circle, cone, and line templates are supported - yes (Distance, Sphere, Cone, Line).
Escape clears temporary overlays - yes.
Switching tools clears temporary measurements - yes.
Fog and tokens remain unaffected - yes; the session state is byte-identical before and after measuring.

Progress

Done: STORY-1.3 in full. 179 tests, 179 pass (12 new ruler tests). Browser run 18/18: 120 px drag = 3 sq / 15 ft at 100%; identical feet at 200%; sphere, cone, and line labels correct; overlay screenshot reviewed; Escape and tool switching clear; R toggles; state unchanged by measuring; player window hides the tool and ignores R; no console errors.
No new dependency.

Known limitations

Feet per square is fixed at 5 (design-document default); a per-map scale setting can come with a later story.
Measurements are local GM overlays and are intentionally not synced to the player window.

STEP 3 - PLAYER STATUS AND OSR ENCUMBRANCE (STORY-5.1)

Status: COMPLETE - shipped and verified in a browser on 2026-12-09 (section 14)
Primary Files: src/players.js, src/core.js, index.html, src/main.js, src/tokens.js, src/combat.js, styles.css, tests/players.test.js, README.md

Objective: give each character a first-class record with HP, AC, conditions, spell slots, and OSR slot encumbrance, linked to its P-badge token and combat entry so the Party tab, map, and combat tracker never disagree.

Design as implemented

The v2 players container from Milestone 2 already had id, name, tokenId, hp, ac, statusEffects, inventory, and spellSlots. It gains maxSlots (1..99, default 10) and tokens and combatants gain statusEffects, so conditions can mirror without a schema bump; normalisation fills the defaults for older sessions.
src/players.js is both the state API and the panel: usedSlots() and encumbrance() derive used/capacity, encumbered at >100%, overloaded at >150%; addPlayer/removePlayer/updatePlayer, addCondition/removeCondition, addInventoryItem/removeInventoryItem, setPlayerHp, and linkPlayerToken keep records valid.
syncPlayerToLinks() pushes HP, defeated state, and conditions to the linked token and any combatant linked to that token, leaving combat notes alone and not forcing HP onto combatants that do not track it. syncPlayerFromToken() pulls token HP back into linked players, and the token inspector and combat tracker both call it after their own edits.
The Party tab sits beside Combat and Tokens and is visible to players. A card shows the linked token, HP bar with -5/-1/+1/+5 controls, AC, condition chips with add/remove, spell-slot summary, and an inventory list with used/max slot bar, Encumbered/Overloaded states, add-item, and remove. Editing controls carry gm-only, so a launched player window sees the party read-only.
Every Party mutation commits players, tokens, and combat together, which also feeds the autosave, the export snapshot, and the player-window projection.

Tasks

T5.1.1: Design the player data schema - done (v2 plus maxSlots and mirrored conditions).
T5.1.2: Add the players array to core state - already present from Milestone 2.
T5.1.3: Implement the schemaVersion 1 to 2 migration - already present from Milestone 2; extended with defaults.
T5.1.4: Preserve existing session data during migration - covered by the migration tests.
T5.1.5: Implement player management functions - done.
T5.1.6: Create the Party / Status sidebar tab - done.
T5.1.7: Implement HP bars and AC display - done.
T5.1.8: Implement status condition management - done (add/remove chips, synced).
T5.1.9: Implement OSR slot-based encumbrance - done (used/max, Encumbered, Overloaded).
T5.1.10: Link player records to P-badge tokens - done (token select, card link, deletion unlinks).
T5.1.11: Synchronise HP and conditions with combat entries - done (both directions for HP, conditions mirrored).
T5.1.12: Add migration and synchronisation tests - done (14 player tests).

Acceptance Criteria

Player records support all specified fields - yes: id, name, tokenId, hp current/max, ac, statusEffects, inventory, spellSlots, plus maxSlots.
SchemaVersion advances from 1 to 2 - done in Milestone 2; player fields are additive defaults.
Old sessions migrate without data loss - yes; covered by the migration corpus.
Sidebar displays player status and inventory capacity - yes; Party tab with HP/AC/conditions and used/max slots.
HP and conditions remain synchronised with tokens and combat - yes; verified in a browser.
Player records persist across reloads - yes; autosave and session export round-trip.

Progress

Done: STORY-5.1 in full. 193 tests, 193 pass (14 new player tests). Browser run 13/13: add a player linked to a token; HP 8/8 -> 7/8 on the card and token; damage also updates a linked combatant; Poisoned chip mirrors to token and combatant; 2 slots from a rope, 14/10 after an anvil, Encumbered state; reload keeps 6/8, 14/10, Poisoned, and both items; export/re-import keeps everything; the player window shows the party read-only; no console errors. Party screenshot reviewed.
No new dependency.

Known limitations

Condition sync is player -> token/combatant; the token and combat UIs do not edit conditions yet.
Spell slots are stored and summarised but not yet editable from the Party tab.
Linking is manual (token select); no automatic name matching.

STEP 4 - INTERACTIVE COMMAND BAR (STORY-5.2)

Status: COMPLETE - shipped and verified in a browser on 2026-12-09 (section 14)
Primary Files: src/commands.js, src/core.js, src/players.js, src/sync.js, index.html, src/main.js, styles.css, tests/commands.test.js, README.md

Objective: let the table resolve exploration interactions from a text command line, with structured items on the map, OSR inventory effects, and a persisted log.

Design as implemented

Interactive metadata: tokens, notes, and inventory entries can carry an item object { itemId, name, description, isTakeable, combinesWith, onUseEffect, slots, unlocked }. It is normalised defensively, defaults to null/empty, and needs no schema bump; the v2 state also gains commands: { log: [] } with a 100-entry cap.
Parser: the six verbs with aliases (x/look/inspect/check, get/take/grab, put/discard, craft/mix, invoke, apply), case-insensitive, leading "the" stripped, and "combine A with/+/and B" and "use A on B" split into targets.
Handlers:
- examine searches the pack first, then visible nearby pins and tokens (6 squares), and respects GM-only pins.
- pickup requires isTakeable, moves the item into the pack with its metadata and slot cost, and removes the pin/token (unlinking combatants and players from a removed token).
- drop consumes one from the pack and spawns a takeable, player-visible pin at the acting token's position.
- combine matches the recipe table (pole/hook or rope/hook -> grappling hook), validates combinesWith metadata, and consumes both inputs.
- cast uses the spell table (Light 60m, Detect Magic 10m, Sleep, Shield, Magic Missile), decrements the level slot, and starts the matching timer.
- use handles light sources (torch 60m, lantern 240m, candle 30m, consuming them), unlock tools against a target pin, and generic consumables.
Acting As selects the character context; with GM selected, inventory verbs refuse and examine sees everything. Every attempt is logged with actor, time, and ok/error state.
The CLI is a collapsible fixed dock with an input, target datalist suggestions (pack, nearby objects, or spells for cast), an Acting As selector, and a scrollable log. It is GM-only, so a player window never shows it; the command log is included in the player projection so the table can see actions once the UI decides to surface it.

Tasks

T5.2.1: Define interactive metadata for map pins and tokens - done (also on inventory entries).
T5.2.2: Implement the command parser - done.
T5.2.3: Implement command aliases - done.
T5.2.4: Implement target autocomplete - done.
T5.2.5-T5.2.10: examine, pickup, drop, combine, cast, use - done.
T5.2.11: Add inventory mutation helpers - done (players.js used by handlers).
T5.2.12: Integrate spell and item timers - done.
T5.2.13: Implement action logging - done (persisted, capped, actor and outcome).
T5.2.14: Add a collapsible CLI bar and log dock - done.
T5.2.15: Implement the Acting As selector - done.
T5.2.16: Add parser, handler, and inventory tests - done (22 command tests).

Acceptance Criteria

Commands support all six specified verbs - yes.
Examine searches nearby visible objects and inventory - yes; GM-only pins and out-of-range objects are excluded.
Pickup respects isTakeable - yes; rejected items change nothing.
Drop spawns items at the acting player's position - yes, as a takeable pin at the linked token.
Combine validates crafting rules - yes (recipe table plus combinesWith metadata).
Cast consumes spell slots and starts applicable timers - yes.
Use handles consumables and target effects - yes (light sources, unlock, consume).
Actions are logged - yes, persisted with actor/outcome and capped.
Acting As determines the character context - yes; GM context refuses inventory verbs.

Progress

Done: STORY-5.2 in full. 215 tests, 215 pass (22 new command tests). Browser run 20/20: autocomplete suggests Torch; examine reads it; pickup moves it into the pack; use starts a 60-minute light timer and consumes it; cast consumes a slot and starts Light; combine crafts a grappling hook from pole and hook; drop spawns a takeable pin at the token; use unlocks a door pin; GM context refuses pickup; the dock collapses and restores; 8 log entries survive reload and render; door unlock persists; the player window hides the CLI and still receives the log state; no console errors. Screenshot reviewed.
No new dependency.

Known limitations

Recipe and spell tables are fixed defaults in src/commands.js; there is no in-app editor yet.
Interactive metadata is authored through session data; there is no pin/token inspector field for marking an object takeable yet.
Nearby means six grid squares from the linked token; a player without a token sees everything within the GM's full view.

AI Agent Implementation & Task Tracking Plan
OSR Virtual Tabletop (VTT)

Project: OSR Virtual Tabletop
Document Type: AI Agent Development Roadmap
Version: 1.0
Status: Ready for Implementation
Primary Goal: Implement all 18 feature stories across seven epics while maintaining application stability, backward compatibility, offline-first functionality, and a zero-backend architecture wherever specified.

1. Instructions for the AI Development Agent

You are the lead software development agent responsible for implementing the features described in this document.

Work incrementally. Do not attempt to implement every feature in a single pass.

For every task:

Inspect the existing repository and relevant source files before making changes.
Understand existing application architecture, state management, rendering, and event handling.
Identify dependencies and potential conflicts with existing functionality.
Implement the smallest coherent unit of functionality.
Add or update automated tests where applicable.
Verify existing functionality has not regressed.
Update this document's task status immediately after completing the work.
Summarize modified files, implementation details, and test results.
Development Rules
Preserve the existing application architecture unless a change is necessary.
Prefer native browser APIs over third-party dependencies.
Maintain offline-first functionality.
Do not introduce a backend dependency for features explicitly designed to run locally.
Preserve existing session data and implement migrations when changing schemas.
Maintain GM/Player permission boundaries.
Avoid duplicating existing functionality.
Keep UI interactions consistent with existing styling and controls.
Do not mark a task complete until its acceptance criteria have been verified.
Never silently discard existing user data during migrations.
Update README.md whenever installation, configuration, testing, or deployment instructions change.
Task Status Definitions

Use the following status values:

Status	Meaning
NOT_STARTED	Work has not begun
IN_PROGRESS	Currently being implemented
BLOCKED	Waiting on a dependency or unresolved issue
IMPLEMENTED	Code is written but verification is incomplete
TESTING	Automated or manual verification is underway
COMPLETE	All acceptance criteria have been verified
DEFERRED	Intentionally postponed
Priority Definitions
P0 â€“ Critical: Foundational infrastructure, data integrity, security boundaries.
P1 â€“ High: Core gameplay functionality and major user-facing features.
P2 â€“ Medium: Important enhancements and integrations.
P3 â€“ Low: Repository polish and optional enhancements.
2. Global Implementation Phases

Follow this recommended implementation sequence.

Phase	Scope	Priority
0	Repository audit and baseline tests	P0
1	Storage migration and schema evolution	P0
2	Gameplay and dual-window architecture	P1
3	Player status and interactive commands	P1
4	World clock and weather	P1
5	PDF export and module import	P2
6	Discord integrations	P2
7	Developer polish and deployment	P3

Note: Individual tasks may be implemented earlier when their dependencies are satisfied. The agent must not sacrifice data compatibility or application stability to follow the phase ordering rigidly.

EPIC-01: Gameplay & Table UX

Objective: Improve the GM's ability to run exploration and combat while providing a clean, synchronized Player View.

STORY-1.1: Dual-Window Sync via BroadcastChannel

Priority: P1
Status: COMPLETE
Primary Files: src/core.js, src/map.js, index.html

Tasks

T1.1.1: Inspect existing state mutation and rendering architecture.
T1.1.2: Implement a BroadcastChannel synchronization manager.
T1.1.3: Broadcast state changes from GM View.
T1.1.4: Implement Player View URL parameter detection (?view=player).
T1.1.5: Add Launch Player Window button.
T1.1.6: Implement incoming state updates in Player View.
T1.1.7: Filter GM-only data before rendering Player View.
T1.1.8: Disable editing controls in Player View.
T1.1.9: Synchronize fog, tokens, map position, zoom, and combat indicators.
T1.1.10: Add synchronization and permission-boundary tests.

Acceptance Criteria

Launch Player Window opens a separate Player View.
BroadcastChannel operates without a backend.
State changes propagate in under 100ms under normal local browser conditions.
GM-only pins, notes, and hidden monsters remain private.
Player View cannot mutate GM state.
Closing either window does not corrupt the remaining session.

Dependencies: None.

STORY-1.2: OSR Exploration Turn Tracker & Procedure Prompts

Priority: P1
Status: COMPLETE
Primary Files: src/timers.js, src/core.js, index.html

Tasks

T1.2.1: Inspect existing timer architecture.
T1.2.2: Introduce persistent dungeonTurn state.
T1.2.3: Add Dungeon Turn counter to the UI.
T1.2.4: Implement Advance 1 Dungeon Turn (+10m).
T1.2.5: Deduct 600 seconds from active timers.
T1.2.6: Trigger wandering monster reminders every two turns.
T1.2.7: Trigger mandatory rest reminders every six turns.
T1.2.8: Add optional exhaustion penalty tracking.
T1.2.9: Persist turn count and procedure intervals.
T1.2.10: Test timer expiration and turn-boundary behavior.

Acceptance Criteria

Counter starts at Turn 0.
Each turn advances exploration by 10 minutes.
Active timers lose 600 seconds.
Every second turn triggers a wandering monster reminder.
Every sixth turn triggers a rest reminder.
State survives reloads and session exports.

Dependencies: Existing timer system.

STORY-1.3: Tactical Ruler & AoE Templates

Priority: P1
Status: COMPLETE
Primary Files: src/map.js, index.html

Tasks

T1.3.1: Inspect canvas coordinate transformations and grid scaling.
T1.3.2: Add Ruler toolbar tool.
T1.3.3: Implement R keyboard shortcut.
T1.3.4: Implement pointer-based drag measurement.
T1.3.5: Convert canvas distance into grid squares and feet.
T1.3.6: Add Sphere/Circle measurement mode.
T1.3.7: Add Cone measurement mode.
T1.3.8: Add Line measurement mode.
T1.3.9: Add Escape-to-clear behavior.
T1.3.10: Ensure measurement overlays do not mutate map state.

Acceptance Criteria

Ruler measures distances accurately at different zoom levels.
Measurement displays feet and grid squares.
Circle, cone, and line templates are supported.
Escape clears temporary overlays.
Switching tools clears temporary measurements.
Fog and tokens remain unaffected.

Dependencies: Existing map canvas and grid system.

EPIC-02: Storage & Performance Architecture

Objective: Improve persistence reliability and reduce asset sizes.

STORY-2.1: Migrate Autosave Persistence to IndexedDB

Priority: P0
Status: COMPLETE
Primary Files: src/core.js

Tasks

T2.1.1: Audit current localStorage persistence implementation.
T2.1.2: Design IndexedDB database and object-store schema.
T2.1.3: Implement native IndexedDB read operations.
T2.1.4: Implement native IndexedDB write operations.
T2.1.5: Integrate IndexedDB with autosave lifecycle.
T2.1.6: Implement first-load localStorage migration.
T2.1.7: Verify migrated data before clearing legacy storage.
T2.1.8: Add handling for IndexedDB errors and interrupted transactions.
T2.1.9: Test large sessions containing 50MB+ assets.
T2.1.10: Verify export/import compatibility.

Acceptance Criteria

Active session persistence uses IndexedDB.
No external libraries are required.
Existing localStorage sessions migrate automatically.
Legacy storage is cleared only after successful migration.
Large sessions autosave without localStorage quota errors.
Reloading restores the most recently saved session.

Dependencies: Existing state architecture.

STORY-2.2: Automatic Image Downscaling & Compression

Priority: P1
Status: COMPLETE
Primary Files: src/ui.js

Tasks

T2.2.1: Audit existing image upload pipeline.
T2.2.2: Implement image dimension inspection.
T2.2.3: Add map image resizing above 4096px.
T2.2.4: Add token portrait resizing above 512px.
T2.2.5: Implement proportional scaling with offscreen canvas.
T2.2.6: Detect transparency requirements.
T2.2.7: Implement WebP encoding at approximately 0.85 quality.
T2.2.8: Add JPEG fallback for opaque images.
T2.2.9: Preserve transparency when encoding transparent images.
T2.2.10: Add optimization notification with before/after dimensions and sizes.
T2.2.11: Test image upload, rendering, and export.

Acceptance Criteria

Oversized maps are scaled to a maximum 4096px longest edge.
Oversized portraits are scaled to a maximum 512px longest edge.
Image proportions are maintained.
Transparency is preserved.
Optimization notifications show measurable results.
Normal-sized uploads are not unnecessarily resized.

Dependencies: Existing image upload pipeline.

EPIC-03: Repository & Developer Polish

Objective: Improve licensing clarity, regression protection, and public accessibility.

STORY-3.2: Automated Unit Tests via Node Test Runner

Priority: P0
Status: COMPLETE
Primary Files: tests/, src/core.js, src/session.js, src/timers.js, README.md

Expanded breakdown for this milestone: see MILESTONE 1 above (T3.2.11-T3.2.20, coverage matrix, exit criteria).

Tasks

T3.2.1: Inspect module system and Node compatibility.
T3.2.2: Establish tests directory structure.
T3.2.3: Add core state sanitization tests.
T3.2.4: Add session schema validation tests.
T3.2.5: Add corrupt-file rejection tests.
T3.2.6: Add timer bulk-shift tests.
T3.2.7: Add timer expiration tests.
T3.2.8: Add edge-case and migration tests.
T3.2.9: Ensure tests run using node --test.
T3.2.10: Document test command in README.

Acceptance Criteria

Tests use Node's built-in node:test.
Assertions use node:assert.
No third-party test framework is required.
Core, session, and timer logic have test coverage.
node --test runs successfully.

Dependencies: Existing source modules.

EPIC-05: Player Status & Interactive Commands

Objective: Introduce structured player records, OSR inventory management, and text-based game interactions.

STORY-5.1: Player Status & OSR Encumbrance Tracker

Priority: P1
Status: COMPLETE
Primary Files: src/core.js, src/session.js, src/players.js, src/tokens.js, src/combat.js

Tasks

T5.1.1: Design player data schema.
T5.1.2: Add players array to core state.
T5.1.3: Implement schemaVersion 1 to 2 migration.
T5.1.4: Preserve existing session data during migration.
T5.1.5: Implement player management functions.
T5.1.6: Create Party / Status sidebar tab.
T5.1.7: Implement HP bars and AC display.
T5.1.8: Implement status condition management.
T5.1.9: Implement OSR slot-based encumbrance.
T5.1.10: Link player records to P badge tokens.
T5.1.11: Synchronize HP and conditions with combat entries.
T5.1.12: Add migration and synchronization tests.

Acceptance Criteria

Player records support all specified fields.
SchemaVersion advances from 1 to 2.
Old sessions migrate without data loss.
Sidebar displays player status and inventory capacity.
HP and conditions remain synchronized with tokens and combat.
Player records persist across reloads.

Dependencies: Storage architecture and session validation.

STORY-5.2: Interactive Text-Adventure Command Bar

Priority: P1
Status: COMPLETE
Primary Files: src/commands.js, src/core.js, src/timers.js, index.html

Tasks

T5.2.1: Define interactive metadata schema for map pins and tokens.
T5.2.2: Implement command parser.
T5.2.3: Implement command aliases.
T5.2.4: Implement target autocomplete.
T5.2.5: Implement examine handler.
T5.2.6: Implement pickup handler.
T5.2.7: Implement drop handler.
T5.2.8: Implement combine handler.
T5.2.9: Implement cast handler.
T5.2.10: Implement use handler.
T5.2.11: Add inventory mutation helpers.
T5.2.12: Integrate spell and item timers.
T5.2.13: Implement action logging.
T5.2.14: Add collapsible CLI bar and log dock.
T5.2.15: Implement Acting As selector.
T5.2.16: Add parser, handler, and inventory tests.

Acceptance Criteria

Commands support all six specified verbs.
Examine searches nearby visible objects and inventory.
Pickup respects isTakeable.
Drop spawns items at the acting player's position.
Combine validates crafting rules.
Cast consumes spell slots and starts applicable timers.
Use handles consumables and target effects.
Actions are logged.
Acting As determines the character context.

Dependencies: STORY-5.1, timer system, token metadata.

10. Cross-Epic Integration Requirements

These tasks must be tracked independently because they affect multiple stories.

INTEGRATION-01: State Schema and Migration
Define a central schema version strategy.
Implement sequential migrations.
Ensure schemaVersion 1 sessions remain loadable.
Implement migration to schemaVersion 2 for player data.
Ensure future clock, weather, and dungeon turn properties have defaults.
Ensure preset loading and session imports use the same validation pipeline.
Add regression tests for older snapshots.

Important: Do not overwrite the schema version with 1 when introducing new state. Existing version 1 presets must be migrated through the appropriate versioned migration pipeline.

INTEGRATION-02: Shared State Synchronization
Define authoritative GM state.
Define Player View projection.
Establish a consistent state update notification mechanism.
Prevent synchronization loops between windows.
Handle out-of-order updates.
Synchronize clock, weather, combat, fog, tokens, and map position.
Ensure GM-only information never leaks through Player View messages.
INTEGRATION-03: Persistence and Asset Management
IndexedDB is the primary autosave store.
Export/import uses portable JSON snapshots.
Large image assets survive reloads.
Image optimization occurs before persistence.
Webhook credentials remain outside exported snapshots.
PDF export does not alter persisted state.
INTEGRATION-04: Performance and Regression Testing
Verify map rendering remains responsive.
Verify large session loading.
Verify multi-window synchronization latency.
Verify timer accuracy.
Verify weather animation does not unnecessarily consume CPU.
Verify canvas overlays are correctly cleared.
Verify all existing controls continue to function.

11. Recommended Repository Structure

The agent should adapt this structure to the existing repository rather than blindly moving existing files.

text
/
â”œâ”€â”€ index.html
â”œâ”€â”€ README.md
â”œâ”€â”€ LICENSE
â”œâ”€â”€ run.py
â”œâ”€â”€ styles.css
â”‚
â”œâ”€â”€ presets/
â”‚   â””â”€â”€ wpm-starter.json
â”‚
â”œâ”€â”€ tests/
â”‚   â”œâ”€â”€ core.test.js
â”‚   â”œâ”€â”€ session.test.js
â”‚   â”œâ”€â”€ timers.test.js
â”‚   â”œâ”€â”€ players.test.js
â”‚   â”œâ”€â”€ commands.test.js
â”‚   â”œâ”€â”€ weather.test.js
â”‚   â””â”€â”€ migration.test.js
â”‚
â”œâ”€â”€ vendor/
â”‚   â””â”€â”€ pdfjs/
â”‚       â”œâ”€â”€ pdf.min.mjs
â”‚       â””â”€â”€ pdf.worker.min.mjs
â”‚
â””â”€â”€ src/
    â”œâ”€â”€ core.js
    â”œâ”€â”€ map.js
    â”œâ”€â”€ ui.js
    â”œâ”€â”€ timers.js
    â”œâ”€â”€ session.js
    â”œâ”€â”€ tokens.js
    â”œâ”€â”€ combat.js
    â”œâ”€â”€ players.js
    â”œâ”€â”€ commands.js
    â”œâ”€â”€ discord.js
    â”œâ”€â”€ weather.js
    â”œâ”€â”€ pdf-export.js
    â””â”€â”€ pdf-import.js

12. Global Definition of Done

A story may only be marked COMPLETE when all applicable conditions are met.

All story tasks are completed.
All acceptance criteria pass.
Existing functionality has been regression-tested.
Relevant automated tests pass.
No unexpected browser console errors.
No unexpected data loss.
Session persistence works.
GM/Player permissions are verified.
Documentation is updated.
Changes have been reviewed for unnecessary dependencies.
Final implementation summary has been recorded.

13. AI Agent Progress Dashboard

Update this dashboard as work progresses.

Epic	Stories	Completed	Status
EPIC-01 Gameplay & Table UX	4	3/4	IN_PROGRESS
EPIC-02 Storage & Performance	2	2/2	COMPLETE
EPIC-03 Repository & Developer Polish	4	2/4	IN_PROGRESS
EPIC-04 PDF Export & Import	2	0/2	NOT_STARTED
EPIC-05 Players & Commands	2	2/2	COMPLETE
EPIC-06 Discord Integration	2	0/2	NOT_STARTED
EPIC-07 World Clock & Weather	2	0/2	NOT_STARTED
TOTAL	18	9/18	IN_PROGRESS

14. Agent Execution Log

The agent must append a new entry after every meaningful implementation milestone.

Use this format:

Implementation Log Entry

Date: YYYY-MM-DD
Epic: EPIC-XX
Story: STORY-X.X
Task IDs: T-X.X.X
Status: IN_PROGRESS / IMPLEMENTED / TESTING / COMPLETE

Files Modified:

path/to/file

Implementation Summary:

Describe what was implemented.

Tests Executed:

List commands and test results.

Issues / Blockers:

Document outstanding problems.

Next Tasks:

Identify the next actionable task IDs.

15. Initial Agent Instructions

Before implementing any feature, perform the following baseline audit:

Inspect repository structure.
Read README.md and existing project documentation.
Inspect src/core.js.
Inspect src/session.js.
Inspect src/timers.js.
Inspect src/map.js.
Inspect src/ui.js.
Inspect index.html.
Inspect run.py.
Identify existing state schema and migration mechanisms.
Identify existing browser storage implementation.
Identify current map coordinate and grid systems.
Identify current event and rendering architecture.
Run the existing application.
Establish baseline tests and document existing failures.

Do not begin feature implementation until the baseline audit is complete.

After the audit, start with EPIC-02 / STORY-2.1 (IndexedDB migration) and EPIC-03 / STORY-3.2 (test infrastructure), while preserving the ability to validate existing schemaVersion 1 sessions.

Then proceed through the dependency graph, updating this task document continuously.

Final objective: Deliver a stable, offline-first OSR Virtual Tabletop with synchronized GM/Player views, complete exploration and combat management, structured player inventories, PDF tools, optional Discord integration, and persistent campaign time and weather.

--------------------------------------------------------------------------
Implementation Log Entry 1
--------------------------------------------------------------------------

Date: 2026-12-08
Epic: EPIC-03
Story: STORY-3.0
Task IDs: T3.0.2, T3.0.3, T3.0.4, T3.0.5, T3.0.6, T3.0.7, T3.0.9, T3.0.10, T3.0.11
Status: TESTING

Baseline commit: 930414b

Files Modified:

tests/fixtures/ (16 fixtures)
tests/fixtures/README.md
project-tasks-foundation.md

Implementation Summary:

Captured the frozen schemaVersion 1 corpus before any production change: envelope
fixtures for a full table, a minimal table, an uploaded map, and unknown-key
tolerance; the bare autosave payload; nine rejection fixtures; and two
hostile-input fixtures (unsafe data URLs and __proto__ keys). Every fixture has a
documented expected outcome in tests/fixtures/README.md, and none is generated
from the code under test.

Verified the serving path for the app shell, all modules, and map assets, and
that every relative import in src/ resolves.

Tests Executed:

node --test fixture validation through parseSessionJson - green.
curl: 200 for /, src/main.js, src/timers.js, src/timers-logic.js, src/core.js,
styles.css, images/map_OSR.jpg.
Relative-import walk over src/ - no missing targets.

Issues / Blockers:

T3.0.1 (console clean) and the in-app load check in T3.0.8 could not run: this
environment has no working browser. The snap Firefox launcher fails with
"cannot create transient scope: DBus error", the bundled binary cannot run
against the host glibc, and no Chromium is installed. Fixtures were therefore
validated through the same parse/normalize pipeline the Load button uses, not
through the UI. Baseline console output and the quota-bound autosave size remain
unrecorded.

Next Tasks:

T3.0.1 and T3.0.8 in a real browser; then T3.2.18.

--------------------------------------------------------------------------
Implementation Log Entry 2
--------------------------------------------------------------------------

Date: 2026-12-08
Epic: EPIC-03
Story: STORY-3.2
Task IDs: T3.2.1-T3.2.17, T3.2.19, T3.2.20
Status: TESTING

Files Modified:

package.json
src/timers-logic.js
src/timers.js
tests/core.test.js
tests/session.test.js
tests/timers.test.js
tests/timers-ui.test.js
tests/migration.test.js
tests/helpers/memory-storage.js
tests/helpers/dom-shim.js
tests/helpers/fixtures.js
README.md
project-tasks-foundation.md

Implementation Summary:

Added a zero-dependency node:test harness and extracted the timer state
transitions from TimersUI into src/timers-logic.js (applyTick, applyShift,
restartTimerState, summarizeTimers); TimersUI now delegates while keeping
rendering, audio, toasts, and store commits. Added memory-storage, document, and
fixture helpers; core, session, timer, timer-panel wiring, and migration
scaffold suites; a private ESM package.json exposing npm test; and a README
Testing section.

Tests Executed:

node --test - 91 tests, 88 pass, 0 fail, 3 todo (migration placeholders), about
2.6 s.
Differential harness against the pre-refactor tick/shift logic - 8,800
randomized cases, identical states and expiry lists.
Red/green demonstration - lowering the grid-size clamp minimum from 4 to 5
produced exactly one failing test; restoring it returned the suite to green.

Issues / Blockers:

T3.2.18 (in-browser smoke diff) is blocked by the same browser limitation as
STORY-3.0. The refactor is instead covered by the differential harness and by a
fake-DOM wiring test that drives the real TimersUI and Store. STORY-3.0 and
STORY-3.2 stay at TESTING until a human can run the app in a browser.

Next Tasks:

T3.2.18 in a browser, then STORY-2.1 (IndexedDB autosave) with the
tests/migration.test.js todos filled in.

--------------------------------------------------------------------------
Implementation Log Entry 3
--------------------------------------------------------------------------

Date: 2026-12-08
Epic: EPIC-03
Story: STORY-3.0, with STORY-3.2
Task IDs: T3.0.7, T3.0.9, T3.0.10 plus corpus guards
Status: TESTING

Files Modified:

tests/core.test.js
tests/migration.test.js
tests/fixtures/README.md
project-tasks-foundation.md

Implementation Summary:

Closed the baseline gaps that do not need a browser. Recorded the call-time
browser-API inventory and the baseline autosave sizes for the frozen fixtures.
Proved the 24 MB data-URL cap with an in-memory test instead of committing a
24 MB fixture. Added corpus-integrity guards: every fixture must appear in
tests/fixtures/README.md, and exactly one fixture may be deliberately invalid
JSON.

Also exhausted the browser options for T3.0.1, T3.0.8, and T3.2.18. The snap
launcher still fails on the DBus transient scope. Running the bundled binary
against the core24 loader fails with "Couldn't load XPCOM" because
/proc/self/exe resolves to the loader rather than the Firefox directory; a
retargeted ELF interpreter with a workspace symlink farm worked piecemeal but
the sandbox strips foreign-target links when the command ends. No browser is
available in this environment.

Tests Executed:

node --test - 94 tests, 91 pass, 0 fail, 3 todo, about 2.5 s.
Module import probe over src/ - every module imports under Node except main.js,
which touches document at module scope.

Issues / Blockers:

The three browser-only tasks stay blocked. They are accurate to leave at
TESTING rather than COMPLETE.

Next Tasks:

T3.0.1, T3.0.8, T3.2.18 in a browser; then STORY-2.1.

--------------------------------------------------------------------------
Implementation Log Entry 4
--------------------------------------------------------------------------

Date: 2026-12-08
Epic: EPIC-03
Story: STORY-3.0 and STORY-3.2
Task IDs: T3.0.1, T3.0.8, T3.2.18
Status: COMPLETE

Files Modified:

project-tasks-foundation.md

Implementation Summary:

Cleared the browser blocker and ran the real application. A throwaway
Playwright 1.65.2 + Chromium headless-shell harness was installed under
tmp-browser/ (workspace-local cache because the npm cache is read-only), kept
out of package.json, and deleted after the run. It starts `python3 run.py`,
drives the real UI, and asserts 33 checks:

- boot with a clean console, version badge, timer panel rendered
- a timer created through the add form counts down (1:00 -> 0:57)
- bulk +10 minutes advances it (0:57 -> 10:57)
- the full fixture loads with 3 cards, correct labels, and the expired styling
- all 7 loadable fixtures load through the Load input with a success toast
- all 9 rejected fixtures produce their documented message
- autosave restores the session after a hard reload
- player view hides GM-only controls and GM view restores them
- no unexpected console errors, page errors, or failed asset requests
- each rejected file logs exactly one expected diagnostic (9 for 9)

Screenshots were reviewed: GM view showed the three timer cards, both tokens,
fog, grid, and combat HP (8/8, 5/12); player view hid the GM toolbar, the
timer bulk controls, and the hidden ghoul token.

Tests Executed:

Playwright browser smoke - 33/33 checks passed.
node --test - 94 tests, 91 pass, 0 fail, 3 todo, about 2.5 s.

Issues / Blockers:

None. The only console diagnostics were the nine intentional "load failed"
logs for rejected fixtures, asserted as expected. No third-party dependency was
added to the project.

Next Tasks:

Milestone 1 is complete. Start Milestone 2 with STORY-2.1 (IndexedDB autosave)
and fill in the tests/migration.test.js todos.

--------------------------------------------------------------------------
Implementation Log Entry 5
--------------------------------------------------------------------------

Date: 2026-12-08
Epic: Cross-epic (INTEGRATION-01)
Story: Milestone 2 - Centralized schema migration
Task IDs: T2.1.1-T2.1.8, T2.2.1-T2.2.10
Status: COMPLETE

Files Modified:

src/migrations.js (new)
src/core.js
src/session.js
tests/core.test.js
tests/session.test.js
tests/migration.test.js
tests/fixtures/session-v2-full.json (new)
tests/fixtures/corrupt-newer-version.json
tests/fixtures/README.md
README.md
project-tasks-foundation.md

Implementation Summary:

Added src/migrations.js as the single schema-version authority: SCHEMA_VERSION
= 2, FIRST_SUPPORTED_VERSION = 1, an ordered MIGRATIONS registry,
createV2Defaults(), detectSchemaVersion(), and migrateState(). The v1 -> v2
migration adds players, dungeonTurn, and world containers and preserves every
existing field. core.js re-exports SCHEMA_VERSION and builds its defaults from
the same definitions; normalizeState now sanitises player records (HP clamps,
AC, status list, inventory entries, spell slots, dangling token links), the
dungeon turn counters, and the world clock and weather with clamps and
allow-lists.

Session import now runs detect -> migrate -> normalize through
parseSessionPayload(), which reports fromVersion/toVersion/migrated; loading a
v1 file shows "Session upgraded from schema v1 to v2." Autosave restore uses
the same pipeline, and a payload from a newer app is copied to
osr-vtt.autosave.v1.future-vN before the current app could overwrite it.

Tests Executed:

node --test - 108 tests, 108 pass, 0 fail, 0 todo.
Playwright 1.65.2 + Chromium headless-shell smoke - 16/16 checks: v1 autosave
boots as v2 with data intact; v2 defaults present; status badge shows schema v2;
v1 file load shows the upgrade toast and keeps timers/tokens/combat/fog; v3 file
rejected with the documented message; v2 file loads with populated players
(dangling tokenId cleared), turn 7, storm weather; reload restores the v2
autosave and writes schemaVersion 2; one expected console diagnostic for the
rejected file and no unexpected errors.

Issues / Blockers:

None. The browser harness lived in tmp-browser/ and was deleted after the run;
no dependency was added to the project.

Next Tasks:

Milestone 3: IndexedDB autosave (STORY-2.1), consuming migrateState for the
first-load localStorage migration.

--------------------------------------------------------------------------
Implementation Log Entry 6
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-02
Story: STORY-2.1
Task IDs: T2.1.1-T2.1.10
Status: COMPLETE

Files Modified:

src/storage.js (new)
src/core.js
src/session.js
src/main.js
tests/storage.test.js (new)
tests/helpers/memory-backend.js (new)
tests/session.test.js
tests/timers-ui.test.js
README.md
project-tasks-foundation.md

Implementation Summary:

Moved active-session persistence to native IndexedDB. src/storage.js provides
the osr-vtt database (version 1, sessions store keyed by "key") with a lazy,
recoverable backend. Store.saveNow() is now async and serialised; saveSoon()
keeps the debounce; pagehide, beforeunload, and visibilitychange flush. Boot is
async and awaits Store.restore() before building the UI.

Store.restore() prefers the IndexedDB record, migrates a v1 record, and on a
miss migrates the legacy localStorage payload. The migration writes the record,
reads it back, compares it with the migrated state, and only then removes the
legacy key; a failed write or failed verification keeps the legacy copy. A
payload from a newer app is copied to a future-vN record or localStorage key
instead of being overwritten, and an unreadable IndexedDB still falls back to a
legacy payload so a session is never hidden. Quota errors disable autosave with
a warning; transient errors recycle the backend and retry on the next save.
Session save and reset now await the async persistence API.

Tests Executed:

node --test - 118 tests, 118 pass, 0 fail.
Playwright 1.65.2 + Chromium headless-shell smoke - 15/15 checks: legacy v1
localStorage migrated on boot and cleared; autosave record present in
IndexedDB as schema v2; reload restores from IndexedDB with localStorage
empty; an edited session name persists across reload; a 60 MB session saves in
about 2.1 s and restores after reload with all three 20 MB token images; no
unexpected console or page errors.

Issues / Blockers:

None. The browser harness lived in tmp-browser/ and was deleted after the run;
no dependency was added to the project.

Next Tasks:

Milestone 4: automatic image downscaling and compression (STORY-2.2).

--------------------------------------------------------------------------
Implementation Log Entry 7
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-02
Story: STORY-2.2
Task IDs: T2.2.1-T2.2.11
Status: COMPLETE

Files Modified:

src/image-optimizer.js (new)
src/ui.js
src/map.js
src/tokens.js
tests/image-optimizer.test.js (new)
README.md
project-tasks-foundation.md

Implementation Summary:

Added a pure optimisation planner and rewired the upload pipeline through it.
src/image-optimizer.js decides whether an upload needs work, fits it
proportionally inside the limit (4096 px maps and overlays, 512 px portraits),
chooses WebP at 0.85 with JPEG fallback for opaque images and PNG fallback for
transparent ones, and scans RGBA bytes for alpha. ui.js draws without a
background fill, scans alpha in 256-row bands, probes WebP support once, and
keeps the original when a re-encode would not shrink it. Map, overlay, and
portrait handlers now pass the correct limit and toast the before/after
dimensions and sizes.

Tests Executed:

node --test - 134 tests, 134 pass (20 new image-optimizer tests).
Playwright + Chromium smoke - 20/20: 5000x200 map scaled to 4096x164 in WebP
(170 KB -> 19 KB) with the aspect ratio preserved; a 300x200 PNG stored
byte-for-byte with no optimisation toast; a 1200x900 heavy map recompressed
4.7 MB -> 1.0 MB at the same dimensions; a 900x900 transparent portrait scaled
to 512x512 with alpha 0 preserved in the transparent region; optimised assets
survived autosave, reload, and session export/re-import; no console errors.

Issues / Blockers:

None. The browser harness and its PNG generator lived in tmp-browser/ and were
deleted after the run; no dependency was added to the project.

Next Tasks:

Milestone 5: dual-window synchronization via BroadcastChannel (STORY-1.1).

--------------------------------------------------------------------------
Implementation Log Entry 8
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-01
Story: STORY-1.1
Task IDs: T1.1.1-T1.1.10
Status: COMPLETE

Files Modified:

src/sync.js (new)
src/main.js
src/map.js
src/session.js
index.html
styles.css
tests/sync.test.js (new)
tests/helpers/fake-channel.js (new)
README.md
project-tasks-foundation.md

Implementation Summary:

Added a BroadcastChannel sync layer with a player-safe projection. The GM
publishes debounced snapshots carrying filtered state, asset references, only
changed images, and the current viewport; the player sends a hello, caches
assets by signature, hydrates each snapshot, and applies viewport changes.
Projection drops hidden tokens, GM notes, combat entries for hidden tokens,
combat notes, roll-log lines naming hidden monsters, and mutes audio. Sequence
numbers discard stale messages and role checks stop a player publishing.

MapView gained getViewport(), applyViewport() with deferred application until
the map image loads, and viewport notifications from pan, zoom, fit, and
centering. The header gained a Launch player window button. A ?view=player
window never restores or writes autosave, uses read-only session UI, hides the
toggle, launch button, and session field, and forces player view.

Tests Executed:

node --test - 147 tests, 147 pass, 0 fail (13 new sync tests).
Playwright + Chromium with two real windows - 20/20: hidden monster and GM
notes absent from player state and DOM; player audio muted; editing controls
hidden; 84 ms end-to-end propagation (3 ms on the channel); initial, zoom, and
pan viewport parity; player edits never reach the GM and are reset by the next
update; GM survives player close; player survives GM close; a reopened player
receives the current session; no console errors in either window.

Issues / Blockers:

No blocker. Documented limitations: the player window has no heartbeat, so it
keeps showing its last snapshot after the GM closes (state stays valid, and
reopening reconnects); player timers tick locally from the last snapshot. The
throwaway browser harness was deleted; no dependency was added.

Next Tasks:

Milestone 6: dungeon tools and player/command foundations (STORY-1.2, STORY-1.3, STORY-5.1, STORY-5.2).

--------------------------------------------------------------------------
Implementation Log Entry 9
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-01
Story: STORY-1.2
Task IDs: T1.2.1-T1.2.10
Status: COMPLETE

Files Modified:

src/turn-tracker.js (new)
src/core.js
src/migrations.js
src/timers.js
styles.css
tests/turn-tracker.test.js (new)
tests/timers-ui.test.js
tests/core.test.js
tests/migration.test.js
README.md
project-tasks-foundation.md

Implementation Summary:

Added the OSR dungeon turn tracker. src/turn-tracker.js provides pure reminder
scheduling (wandering every 2 turns, rest every 6, configurable), exhaustion
clamping, and advanceDungeonTurn(), which increments the persistent turn count
and applies the same -600 second shift as the bulk control. The v2 dungeonTurn
block gains a clamped 0..9 exhaustion value with a default, so older sessions
pick it up through normalisation without a schema bump.

The Time & Light panel now shows the turn counter to everyone, with GM-only
Advance 1 turn, procedure intervals, and an exhaustion stepper. Advancing
reports expiries through the existing chime and marks the timers notified, then
toasts the turn and any due procedure reminder (combined on turn 6, 12, ...).
Turn count and exhaustion survive autosave, session export, and the player
window projection; a launched player window shows the count but hides every
control and never shows GM reminders.

Tests Executed:

node --test - 167 tests, 167 pass, 0 fail (20 new).
Playwright + Chromium smoke - 16/16: counter starts at 0; a one-hour torch loses
exactly 600 seconds per turn and burns out on turn 6; wandering reminder on turn
2; rest reminder on turn 6; exhaustion 2 survives reload and session re-import;
player window mirrors turn 8 while hiding the advance and exhaustion controls
and never rendering GM reminder text; no console errors.

Issues / Blockers:

None. Paused timers shift on a turn advance by design (time passes, matching the
bulk control); this is covered by a unit test. The browser harness was deleted
and no dependency was added.

Next Tasks:

Milestone 6 step 2: tactical ruler and AoE templates (STORY-1.3).

--------------------------------------------------------------------------
Implementation Log Entry 10
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-01
Story: STORY-1.3
Task IDs: T1.3.1-T1.3.10
Status: COMPLETE

Files Modified:

src/ruler.js (new)
src/map.js
src/main.js
src/ui.js
index.html
tests/ruler.test.js (new)
README.md
project-tasks-foundation.md

Implementation Summary:

Added the tactical ruler and AoE templates. src/ruler.js holds the pure
geometry: measure() converts image-space pixels to grid squares and feet at
5 ft per square, rulerGeometry() returns polyline, circle, cone (53.13 degrees),
and one-square-wide rectangle geometry, and rulerSummary() formats labels.
MapView converts every pointer position with screenToImage() so measurements
are zoom independent, draws the overlay and label in screen space after tokens
and notes, and keeps a frozen measurement until cleared.

The Ruler toolbar group (tool button plus Distance/Sphere/Cone/Line selector) is
GM-only. R selects or toggles the tool, Escape clears the measurement, and
switching tools clears it through setTool(). Measuring never calls
store.commit(), so fog, tokens, notes, combat, and autosave are untouched. The
player window hides the tool and ignores R.

Tests Executed:

node --test - 179 tests, 179 pass, 0 fail (12 new ruler tests).
Playwright + Chromium smoke - 18/18: 120 px drag = "3 sq · 15 ft" at 100%;
identical feet at 200% with a 240 px drag; sphere, cone, and line labels
correct; overlay screenshot reviewed (circle, origin dot, radius label, hint
bar); Escape and tool switching clear; R toggles; session JSON byte-identical
before and after measuring; fog and tokens untouched; player window hides the
controls and R is inert; no console errors.

Issues / Blockers:

None. Known limitations: feet per square is fixed at 5 (design-document
default), and measurements are local GM overlays that are intentionally not
synced to the player window. The browser harness was deleted; no dependency was
added.

Next Tasks:

Milestone 6 step 3: player status and OSR encumbrance (STORY-5.1).

--------------------------------------------------------------------------
Implementation Log Entry 11
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-05
Story: STORY-5.1
Task IDs: T5.1.1-T5.1.12
Status: COMPLETE

Files Modified:

src/players.js (new)
src/core.js
index.html
src/main.js
src/tokens.js
src/combat.js
styles.css
tests/players.test.js (new)
README.md
project-tasks-foundation.md

Implementation Summary:

Added structured player status and OSR slot encumbrance. Player records gain
maxSlots with a default of 10, and tokens and combatants gain statusEffects so
conditions can mirror; both are additive normalisation defaults, so no schema
bump was needed. src/players.js provides usedSlots()/encumbrance() (Encumbered
above 100%, Overloaded above 150%), record management, conditions, inventory,
HP helpers, and two-way HP sync between players and linked tokens. Combat edits
and token inspector edits both pull HP into the linked player.

A Party tab now sits beside Combat and Tokens. Each card shows the linked token,
an HP bar with -5/-1/+1/+5 controls, AC, add/remove condition chips, spell-slot
summary, inventory with used/max slot bar and Encumbered/Overloaded states, add
and remove item, and player add/edit/delete. All editing controls are gm-only,
so a launched player window reads the party without being able to change it.
Party mutations commit players, tokens, and combat together, so autosave,
export, and the player projection all stay consistent.

Tests Executed:

node --test - 193 tests, 193 pass, 0 fail (14 new player tests).
Playwright + Chromium smoke - 13/13: add a player linked to a player token;
card shows AC 12 and 0/10 slots; damage 8/8 -> 7/8 on card and token; a linked
combatant follows to 6; Poisoned mirrors to token and combatant; 2/10 slots from
a rope and 14/10 Encumbered after an anvil; reload keeps 6/8, 14/10, Poisoned,
and both items; export/re-import keeps player, token, and combatant conditions;
the player window shows the party read-only; no console errors. Party
screenshot reviewed.

Issues / Blockers:

None. Known limitations: conditions sync player -> token/combatant (those UIs do
not edit conditions yet); spell slots are stored and summarised but not editable
from the tab; token linking is manual. The browser harness was deleted and no
dependency was added.

Next Tasks:

Milestone 6 step 4: interactive text-adventure command bar (STORY-5.2).

--------------------------------------------------------------------------
Implementation Log Entry 12
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-05
Story: STORY-5.2
Task IDs: T5.2.1-T5.2.16
Status: COMPLETE

Files Modified:

src/commands.js (new)
src/core.js
src/players.js
src/sync.js
index.html
src/main.js
styles.css
tests/commands.test.js (new)
README.md
project-tasks-foundation.md

Implementation Summary:

Added the interactive text-adventure command bar. Tokens, notes, and inventory
items can now carry interactive metadata (itemId, name, description,
isTakeable, combinesWith, onUseEffect, slots, unlocked), normalised defensively
without a schema bump. The v2 state gains commands.log, capped at 100 entries
and included in the player projection.

src/commands.js implements a six-verb parser with aliases and target splitting
("combine A with/+/and B", "use A on B"), target autocomplete from the pack,
nearby pins/tokens, or the spell table, and handlers for examine, pickup, drop,
combine, cast, and use. Pickup enforces isTakeable and removes the map object
(unlinking combatants and players from a removed token). Drop spawns a takeable,
player-visible pin at the acting token. Combine uses the recipe table plus
combinesWith metadata. Cast consumes a spell slot and starts the matching
timer. Use handles light sources, unlock keys against a target pin, and
consumables. Every attempt is logged with actor, outcome, and time.

The collapsible CLI dock sits at the bottom of the screen with an Acting As
selector, an input with a datalist, and a scrollable log. It is GM-only, so a
launched player window hides it while still receiving the log state.

Tests Executed:

node --test - 215 tests, 215 pass, 0 fail (22 new command tests).
Playwright + Chromium smoke - 20/20: autocomplete suggests Torch; examine reads
"A burning brand"; pickup moves it into the pack; use starts a 60-minute timer
and consumes it; cast consumes a slot and starts Light; combine crafts a
grappling hook; drop spawns a takeable pin at the token; use unlocks a door pin;
GM context refuses pickup; the dock collapses and restores; eight log entries
survive reload and render; door state persists; the player window hides the CLI
and still receives the log; no console errors. Screenshot reviewed.

Issues / Blockers:

None. Known limitations: recipe and spell tables are fixed defaults; there is no
in-app editor for interactive item metadata yet; "nearby" is six grid squares
from the linked token. The browser harness was deleted and no dependency was
added.

Next Tasks:

The foundation track (Milestones 1-6) is complete. Next is the feature-expansion
track, starting with Milestone 7: persistent world clock and biome weather.
