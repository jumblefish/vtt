# OSR VTT Project Tasks - Feature Expansion Track

This file contains the remaining World Clock and Weather milestone from the
recommended implementation sequence.

Start this track only after the foundation track is stable and migration and synchronization infrastructure are verified. The original `project-tasks` file remains the unsequenced master reference.

MILESTONE 7 - PERSISTENT WORLD CLOCK AND BIOME WEATHER

Priority: P1
Status: COMPLETE - in-app features shipped and verified on 2026-12-09.
Primary Files: src/world-clock.js, src/weather.js, src/world-ui.js, src/timers.js, src/map.js, src/core.js, src/main.js, index.html, styles.css, tests/world-clock.test.js, tests/weather.test.js, tests/timers-ui.test.js

Objective: give the table a persistent campaign date, a day/night cycle that drives map lighting, and biome-aware weather with OSR mechanical reminders and optional canvas effects.

Design as implemented

Clock: src/world-clock.js owns Standard (12 × 30), Greyhawk (12 × 28), and Custom calendars, addMinutes() rollover across hours/days/months/years, rewind clamping at year one, phase calculation (dawn 5-6, morning 7-11, afternoon 12-16, dusk 17-19, night otherwise), 12-hour labels, and lighting colours.
Synchronisation: the timer tick accumulates elapsed seconds and advances whole clock minutes only while the global clock is unpaused; bulk shifts move the clock by the same minutes; a dungeon-turn advance moves it +10; world.syncWithTimers turns all of this off.
UI: the top bar has a compact clock pill (`Day 12 · 8:30 AM`) and a weather pill. The clock popover edits year/month/day/hour/minute, the calendar preset, timer sync, and outdoor lighting, with +10m/+4h/+8h/+1d buttons. Popovers are GM-only; the pills remain visible in the player window as readouts.
Lighting: world.lightingEnabled tints the map by phase before tokens are drawn, in both GM and player windows.
Weather: src/weather.js has five complete 2d6 tables, deterministic generation with an injected roll, manual overrides with per-condition wind/intensity defaults, mechanical reminders, and effect support. The weather popover enables weather, picks a biome, rolls 2d6, overrides the condition, and toggles canvas effects.
Effects: rain, storm, snow, ash, and fog draw over the map in both windows; an 8 fps interval runs only while an effect condition is enabled, and the tint follows the condition.
State: world.lightingEnabled joins the existing v2 world block, so no schema bump is needed; the player projection already carries world, so clock, lighting, and weather synchronise automatically.

Tasks

T7.1.1-T7.1.3: schema, calendar presets, sync configuration - done.
T7.1.4-T7.1.6: increment/rollover, timer ticks, bulk shifts - done (also dungeon-turn advances).
T7.1.7: +10m/+4h/+8h/+1d controls - done.
T7.1.8-T7.1.10: phases, lighting overlay, GM/player permissions - done.
T7.1.11-T7.1.13: pill, editing popover, calendar and rollover tests - done.
T7.2.1-T7.2.2: weather schema and biome selection - done.
T7.2.3-T7.2.8: 2d6 generation and all five biome tables - done.
T7.2.9-T7.2.11: manual overrides, reminders, optional canvas effects - done.
T7.2.12: player-window weather sync - done.
T7.2.14-T7.2.15: top-bar controls and generation/sync tests - done.

Acceptance Criteria

Clock persists in session state - yes; autosave and export round-trip.
Timer advancement updates the world clock when enabled - yes (tick minutes, bulk shifts, dungeon turns).
Paused timers do not cause unintended clock advancement - yes; the tick returns before accumulating, covered by a unit test.
Calendar rollover works - yes; Greyhawk day 28 + 1 day becomes month 2 day 1 in the browser run.
Quick-advance controls work - yes.
Outdoor map lighting reflects the current phase - yes; night/dusk/dawn tints reviewed in a screenshot.
Player View receives the appropriate lighting state - yes; the player window mirrored clock, lighting, and weather.
Weather generation uses 2d6 tables - yes.
All five biomes are supported - yes.
Manual overrides work - yes, with condition defaults for wind and intensity.
Weather displays mechanical reminders - yes, shown in the popover.
Canvas effects are optional and lightweight - yes (checkbox; 8 fps only while active).
Weather state persists - yes.
Player View synchronises weather effects - yes (world state is projected).
Progress

Done: all in-app parts of STORY-7.1 and STORY-7.2. 240 tests, 240 pass (world-clock, weather, and timer-sync tests added). Browser run 18/18: clock editing and phase tooltip; +10m/+4h; Greyhawk day-28 rollover; a dungeon turn moving the clock; outdoor lighting; manual Desert storm with the mechanical note; 2d6 roll; canvas effects; reload persistence; player-window clock/lighting/weather sync; player editor blocked; no console errors. Screenshot reviewed.
No new dependency.

Known limitations

Outdoor lighting is a single global toggle rather than per-map terrain metadata.
Canvas effects are deliberately simple particles/tints, not per-biome art.

EPIC-07: World Clock & Weather

Objective: Introduce persistent campaign time and biome-aware environmental conditions.

STORY-7.1: Persistent In-Game Time of Day & Campaign Calendar

Priority: P1
Status: COMPLETE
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
Status: COMPLETE
Primary Files: src/weather.js, src/core.js, src/map.js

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

Dependencies: Core state, map rendering, and dual-window synchronization.

9. Cross-Epic Integration Requirements

These tasks must be tracked independently because they affect multiple stories.

INTEGRATION-01: State Schema and Migration
Define a central schema version strategy.
Implement sequential migrations.
Ensure schemaVersion 1 sessions remain loadable.
Implement migration to schemaVersion 2 for player data.
Ensure future clock, weather, and dungeon turn properties have defaults.
Ensure session imports use the same validation pipeline.
Add regression tests for older snapshots.

Important: Do not overwrite the schema version with 1 when introducing new state. Existing version 1 sessions must be migrated through the appropriate versioned migration pipeline.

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
INTEGRATION-04: Performance and Regression Testing
Verify map rendering remains responsive.
Verify large session loading.
Verify multi-window synchronization latency.
Verify timer accuracy.
Verify weather animation does not unnecessarily consume CPU.
Verify canvas overlays are correctly cleared.
Verify all existing controls continue to function.

10. Global Definition of Done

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

11. AI Agent Progress Dashboard

Update this dashboard as work progresses.

Epic	Stories	Completed	Status
EPIC-02 Storage & Performance	2	2/2	COMPLETE
EPIC-05 Players & Commands	2	2/2	COMPLETE
EPIC-07 World Clock & Weather	2	2/2	COMPLETE
TOTAL	6	6/6	COMPLETE

12. Agent Execution Log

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

--------------------------------------------------------------------------
Implementation Log Entry 13
--------------------------------------------------------------------------

Date: 2026-12-09
Epic: EPIC-07
Story: STORY-7.1 and STORY-7.2
Task IDs: T7.1.1-T7.1.13, T7.2.1-T7.2.12, T7.2.14, T7.2.15
Status: COMPLETE

Files Modified:

src/world-clock.js (new)
src/weather.js (new)
src/world-ui.js (new)
src/core.js
src/migrations.js
src/timers.js
src/map.js
src/main.js
index.html
styles.css
tests/world-clock.test.js (new)
tests/weather.test.js (new)
tests/timers-ui.test.js
tests/core.test.js
README.md
project-tasks-expansion.md

Implementation Summary:

Added the persistent campaign clock and biome weather. src/world-clock.js owns
calendar presets (Standard 12x30, Greyhawk 12x28, Custom), minute arithmetic
with hour/day/month/year rollover and year-one clamping, phase calculation, and
lighting colours. Timer ticks advance whole clock minutes only while unpaused;
bulk shifts and dungeon-turn advances move the clock by the same amount; the
syncWithTimers toggle disables all of it. The top bar gained a clock pill and an
editing popover (date/time fields, calendar, sync, outdoor lighting,
+10m/+4h/+8h/+1d). world.lightingEnabled tints the map by phase before tokens in
both windows.

src/weather.js provides five complete 2d6 tables, deterministic generation,
manual overrides with per-condition defaults, mechanical reminders, and effect
flags. The weather pill opens a popover to enable weather, choose a biome, roll
2d6, override the condition, and toggle canvas effects. Rain, storm, snow, ash,
and fog render in both windows at 8 fps only while active. The player projection
already carries world, so clock, lighting, and weather sync without extra code.

Also fixed a layout regression from the command bar: it moved from a fixed
overlay into the app's flex column so it no longer covers the timer panel's
add-timer controls.

Tests Executed:

node --test - 240 tests, 240 pass, 0 fail.
Playwright + Chromium smoke - 18/18: clock edit and phase tooltip; +10m and +4h
rollover; Greyhawk day 28 + 1 day -> month 2 day 1; dungeon turn moving the
clock; outdoor lighting; manual Desert storm with the mechanical note; 2d6 roll
producing a table result; canvas effects; reload persistence; player-window
clock/lighting/weather parity; GM clock advances reaching the player; player
editor blocked; no console errors. Screenshot reviewed.

Issues / Blockers:

Known limitations: lighting is one global toggle, and canvas effects are simple
particles/tints rather than per-biome art. No dependency was added.
