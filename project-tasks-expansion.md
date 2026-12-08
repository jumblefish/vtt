# OSR VTT Project Tasks - Feature Expansion Track

This file contains Milestones 7-10 from the recommended implementation sequence:

7. World clock and weather
8. PDF export/import
9. Discord integration
10. Starter pack and repository/deployment polish

Start this track only after the foundation track is stable and migration and synchronization infrastructure are verified. The original `project-tasks` file remains the unsequenced master reference.

EPIC-01: Gameplay & Table UX

Objective: Improve the GM's ability to run exploration and combat while providing a clean, synchronized Player View.

STORY-1.4: White Plume Mountain Starter Pack

Priority: P2
Status: NOT_STARTED
Primary Files: presets/wpm-starter.json, src/session.js, index.html

Tasks

T1.4.1: Inspect session snapshot schema and validation.
T1.4.2: Create presets/ directory if necessary.
T1.4.3: Create White Plume Mountain starter snapshot.
T1.4.4: Add GM room notes.
T1.4.5: Add hidden secret door pins.
T1.4.6: Add hidden monster tokens.
T1.4.7: Align starter data with both map variants.
T1.4.8: Add Load Starter Pack button.
T1.4.9: Load preset through session validation.
T1.4.10: Test preset loading and replacement behavior.

Acceptance Criteria

Preset uses schemaVersion 1 snapshot format.
Both map variants are supported.
GM notes, hidden pins, and hidden monsters are included.
Existing session validation pipeline is reused.
Loading the preset produces a valid workspace.

Dependencies: Session architecture.

EPIC-03: Repository & Developer Polish

Objective: Improve licensing clarity, regression protection, and public accessibility.

STORY-3.1: Add Open-Source LICENSE File

Priority: P3
Status: NOT_STARTED
Primary Files: LICENSE, README.md

Tasks

T3.1.1: Determine intended project license with repository owner.
T3.1.2: Add the selected standard license to root LICENSE.
T3.1.3: Add License section to README.
T3.1.4: Verify GitHub license detection.

Acceptance Criteria

LICENSE exists in repository root.
License selection is explicitly authorized.
README references LICENSE.
GitHub recognizes the license where supported.

Dependencies: Project owner approval of license.

STORY-3.3: Live Browser Demo via GitHub Pages

Priority: P3
Status: NOT_STARTED
Primary Files: README.md, asset paths, GitHub Pages configuration

Tasks

T3.3.1: Audit all static asset references.
T3.3.2: Replace root-relative paths where necessary.
T3.3.3: Verify relative paths for JS, CSS, and map assets.
T3.3.4: Test application under a repository subpath.
T3.3.5: Enable GitHub Pages from main branch and repository root.
T3.3.6: Verify hosted application loads correctly.
T3.3.7: Add prominent Try Live Demo link to README.

Acceptance Criteria

GitHub Pages serves the main branch repository root.
All assets resolve correctly under a subpath.
No local-server dependency remains for the hosted demo.
README prominently links to the live demo.

Dependencies: Repository hosting permissions.

EPIC-04: PDF Session Export & Module Import

Objective: Enable offline PDF archiving and direct PDF adventure preparation.

STORY-4.1: Client-Side PDF Session Exporter

Priority: P2
Status: NOT_STARTED
Primary Files: src/pdf-export.js, src/map.js, index.html

Tasks

T4.1.1: Inspect existing map rendering and session data structures.
T4.1.2: Select offline PDF implementation strategy.
T4.1.3: Implement offscreen map compositing.
T4.1.4: Support GM translucent fog preview.
T4.1.5: Support Player opaque fog.
T4.1.6: Render visible tokens and numbered pin markers.
T4.1.7: Generate map page and numbered pin legend.
T4.1.8: Generate timer tables.
T4.1.9: Generate notes and combat HP tables.
T4.1.10: Generate player inventory tables.
T4.1.11: Implement export options modal.
T4.1.12: Add Export PDF button next to Save.
T4.1.13: Test PDF output and offline operation.

Acceptance Criteria

PDF generation works completely offline.
First page includes map and numbered pin legend.
Subsequent pages contain session tables.
GM Notes can be included or excluded.
Player Fog and Full Map options work.
Inventories can be included or excluded.
Export does not mutate active session state.

Dependencies: Map rendering and session data.

STORY-4.2: Offline PDF Module & Map Importer

Priority: P2
Status: NOT_STARTED
Primary Files: vendor/pdfjs/, src/pdf-import.js, src/core.js

Tasks

T4.2.1: Select and vendor compatible PDF.js distribution.
T4.2.2: Include local PDF worker.
T4.2.3: Verify no external network requests are needed.
T4.2.4: Implement PDF file selection.
T4.2.5: Implement page thumbnail generation.
T4.2.6: Implement full-page rendering at 2xâ€“3x DPI.
T4.2.7: Implement crop selection.
T4.2.8: Integrate rendered image with state.map.source.
T4.2.9: Implement PDF text extraction.
T4.2.10: Add selectable extracted text.
T4.2.11: Implement Create Map Pin action.
T4.2.12: Implement Create Token Handout action.
T4.2.13: Test large PDFs and malformed PDF handling.

Acceptance Criteria

PDF.js is locally vendored.
Uploaded PDF displays page thumbnails.
Full pages and selected crops can become maps.
Text extraction works.
Extracted text can become notes and handouts.
Imported content is stored in normal application state.

Dependencies: Session state and map rendering.

EPIC-06: Discord Integration

Objective: Provide optional Discord notifications and a local two-way command relay.

STORY-6.1: Zero-Backend Outgoing Discord Webhooks

Priority: P2
Status: NOT_STARTED
Primary Files: src/discord.js, src/core.js, src/timers.js, src/combat.js

Tasks

T6.1.1: Design Discord configuration management.
T6.1.2: Implement webhook URL settings dialog.
T6.1.3: Store webhook configuration separately from session state.
T6.1.4: Strip webhook URLs from session exports.
T6.1.5: Implement Discord embed formatting.
T6.1.6: Implement timer expiration notifications.
T6.1.7: Implement combat round notifications.
T6.1.8: Implement command result notifications.
T6.1.9: Implement Send to Discord for notes.
T6.1.10: Implement image attachment upload.
T6.1.11: Add webhook error handling and opt-in controls.
T6.1.12: Test webhook payloads and export sanitization.

Acceptance Criteria

Webhook URL is stored in localStorage separately.
Exported sessions never contain webhook credentials.
Major game events can trigger notifications.
Notes and portraits can be sent as attachments.
Discord failures do not interrupt VTT gameplay.

Dependencies: Timer, combat, command, and notes systems.

STORY-6.2: Optional Local Two-Way Discord Bot Relay

Priority: P2
Status: NOT_STARTED
Primary Files: run.py, src/commands.js, local event transport

Tasks

T6.2.1: Inspect existing Python server architecture.
T6.2.2: Design optional Discord bot dependency.
T6.2.3: Add --discord-token CLI argument.
T6.2.4: Implement optional bot startup.
T6.2.5: Implement local browser event transport.
T6.2.6: Add incoming Discord command parsing.
T6.2.7: Map Discord identities to player records.
T6.2.8: Forward commands to the VTT command system.
T6.2.9: Return command results to Discord.
T6.2.10: Add reconnect and shutdown handling.
T6.2.11: Document optional setup and dependencies.
T6.2.12: Test with the bot disabled and enabled.

Acceptance Criteria

Existing python3 run.py behavior remains unchanged.
Discord relay is optional.
--discord-token starts the bot when configured.
Incoming commands map to player characters.
Results appear in the VTT and Discord.
Local relay connections are restricted to authorized local clients.
Discord credentials are not exposed to browser clients or logs.

Dependencies: STORY-5.2 and local server architecture.

EPIC-07: World Clock & Weather

Objective: Introduce persistent campaign time and biome-aware environmental conditions.

STORY-7.1: Persistent In-Game Time of Day & Campaign Calendar

Priority: P1
Status: NOT_STARTED
Primary Files: src/core.js, src/timers.js, src/map.js, index.html

Tasks

T7.1.1: Define world clock data schema.
T7.1.2: Add calendar preset support.
T7.1.3: Add syncWithTimers configuration.
T7.1.4: Implement clock increment and rollover functions.
T7.1.5: Integrate world clock with timer ticks.
T7.1.6: Integrate world clock with bulk timer shifts.
T7.1.7: Add +10m, +4h, +8h, and +1d controls.
T7.1.8: Implement day/night phase calculations.
T7.1.9: Implement outdoor map ambient lighting overlay.
T7.1.10: Respect GM and Player View permissions.
T7.1.11: Add compact clock status pill.
T7.1.12: Implement clock editing popover.
T7.1.13: Add calendar and rollover tests.

Acceptance Criteria

Clock persists in session state.
Timer advancement updates the world clock when enabled.
Paused timers do not cause unintended clock advancement.
Calendar rollover works.
Quick-advance controls work.
Outdoor map lighting reflects the current phase.
Player View receives the appropriate lighting state.

Dependencies: Timer architecture and dual-window synchronization.

STORY-7.2: Biome-Aware In-Game Weather System

Priority: P1
Status: NOT_STARTED
Primary Files: src/weather.js, src/core.js, src/map.js, src/discord.js

Tasks

T7.2.1: Define weather state schema.
T7.2.2: Implement biome selection.
T7.2.3: Implement 2d6 weather generation.
T7.2.4: Add Temperate weather table.
T7.2.5: Add Mountain/Volcanic weather table.
T7.2.6: Add Swamp weather table.
T7.2.7: Add Arctic weather table.
T7.2.8: Add Desert weather table.
T7.2.9: Implement manual weather overrides.
T7.2.10: Add OSR mechanical reminders.
T7.2.11: Implement optional canvas weather effects.
T7.2.12: Synchronize weather with Player View.
T7.2.13: Add Discord weather change notifications.
T7.2.14: Add weather controls to the top bar.
T7.2.15: Add generation and state synchronization tests.

Acceptance Criteria

Weather generation uses 2d6 tables.
All five biomes are supported.
Manual overrides work.
Weather displays mechanical reminders.
Canvas effects are optional and lightweight.
Weather state persists.
Player View synchronizes weather effects.
Discord notification works when configured.

Dependencies: Core state, map rendering, dual-window sync, Discord webhook integration.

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
