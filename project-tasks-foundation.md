# OSR VTT Project Tasks - Foundation Track

This file contains Milestones 1-6 from the recommended implementation sequence:

1. Baseline and test infrastructure
2. Centralized schema migration
3. IndexedDB autosave
4. Image optimization
5. Dual-window synchronization
6. Dungeon tools and player/command foundations

Complete this track before starting the feature-expansion track. The original `project-tasks` file remains the unsequenced master reference.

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
Status: NOT_STARTED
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
Status: NOT_STARTED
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
Status: NOT_STARTED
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
Status: NOT_STARTED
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
Status: NOT_STARTED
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
Status: NOT_STARTED
Primary Files: tests/, src/core.js, src/session.js, src/timers.js, README.md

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
Status: NOT_STARTED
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
Status: NOT_STARTED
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
EPIC-01 Gameplay & Table UX	4	0/4	NOT_STARTED
EPIC-02 Storage & Performance	2	0/2	NOT_STARTED
EPIC-03 Repository & Developer Polish	3	0/3	NOT_STARTED
EPIC-04 PDF Export & Import	2	0/2	NOT_STARTED
EPIC-05 Players & Commands	2	0/2	NOT_STARTED
EPIC-06 Discord Integration	2	0/2	NOT_STARTED
EPIC-07 World Clock & Weather	2	0/2	NOT_STARTED
TOTAL	17	0/17	NOT_STARTED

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
