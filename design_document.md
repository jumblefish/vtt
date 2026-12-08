
Epic 1: Gameplay & Table UX


Story 1.1: Dual-Window Sync via BroadcastChannel

• As a Game Master running a local projector or remote screen-share,
• I want to open a dedicated Player View in a second browser window/tab that updates automatically when I make changes in GM View,
• So that I can reveal fog, move tokens, and run combat privately without exposing GM-only overlays to my players.
• Acceptance Criteria:
	• Clicking a "Launch Player Window" button opens a new tab/window locked to Player View (e.g., via URL query param ?view=player).
	• State mutations in GM View (src/core.js) broadcast diffs or snapshots over a browser BroadcastChannel with zero backend server requirements.
	• Fog reveals, token movements/visibility toggles, map pans/zooms, and active combat turn indicators render in the Player View window within <100ms.
	• Player View windows ignore GM-only state (secret pins, GM notes, hidden monster tokens) and disable editing controls.

Story 1.2: OSR Exploration Turn Tracker & Procedure Prompts

• As a Game Master running an old-school dungeon crawl,
• I want a one-click "Advance 1 Dungeon Turn (+10m)" control that tracks cumulative exploration turns and flags procedure checks,
• So that I don't lose track of wandering monster rolls, mandatory rest turns, and torch/spell durations during exploration.
• Acceptance Criteria:
	• Header or timer panel displays a persistent Dungeon Turn counter (defaulting to Turn 0) alongside the existing bulk timer controls.
	• Clicking +1 Turn (10m) increments the turn counter by 1 and automatically deducts 600 seconds from all active timers in src/timers.js.
	• Every 2nd turn triggers a non-intrusive toast/badge reminder for a Wandering Monster Check.
	• Every 6th turn triggers a reminder for a Mandatory Rest Turn (or flags exhaustion penalties if skipped).
	• Turn count and check intervals persist in project-state.json snapshots and localStorage/IndexedDB.

Story 1.3: Tactical Ruler & Area-of-Effect (AoE) Templates

• As a Game Master adjudicating movement and spellcasting on the grid,
• I want a drag-to-measure ruler and toggleable AoE shapes (cones, spheres, lines),
• So that I can quickly verify distances and spell coverage in feet or grid squares during encounters.
• Acceptance Criteria:
	• Toolbar includes a Ruler tool (plus a keyboard shortcut, e.g., R) that draws a line from click-drag start to cursor on the src/map.js canvas.
	• The ruler displays real-time distance calibrated to the current grid scale (e.g., 30 ft / 6 sq).
	• Sub-options allow switching the measurement shape to Sphere/Circle (radius), Cone (length/angle), or Line (length/width) for common OSR spells (Fireball, Burning Hands, Lightning Bolt).
	• Pressing Esc or switching tools clears temporary measurement overlays without altering map fog or tokens.

Story 1.4: Pre-Populated White Plume Mountain Starter Pack

• As a new user or GM preparing to run White Plume Mountain,
• I want a one-click "Load WPM Starter Pack" preset,
• So that I can immediately test or run the module with pre-placed room notes, secret pins, and monster tokens instead of setting up from a blank map.
• Acceptance Criteria:
	• A preset JSON file (e.g., presets/wpm-starter.json) ships in the repository using the standard schemaVersion: 1 snapshot format.
	• The starter pack includes pinned GM room notes, hidden secret door pins, and hidden monster tokens aligned to both map_OSR.jpg and map_modern.jpg.
	• A "Load Starter Pack" button in the Load/Session menu hydrates the workspace through the existing src/session.js validation pipeline.

Epic 2: Storage & Performance Architecture


Story 2.1: Migrate Autosave Persistence to IndexedDB

• As a Game Master uploading high-resolution custom maps, overlays, and portraits,
• I want automatic browser persistence backed by IndexedDB instead of localStorage,
• So that my session saves reliably without hitting the ~5 MB localStorage quota error.
• Acceptance Criteria:
	• src/core.js reads and writes the active session state to an IndexedDB object store using native browser APIs (zero external libraries).
	• On first load after the update, any existing session in localStorage is automatically migrated to IndexedDB and cleared from localStorage.
	• Sessions containing 50+ MB of base64 map and token assets autosave silently without quota warnings.

Story 2.2: Automatic Image Downscaling & Compression on Upload

• As a Game Master importing large map files or token art,
• I want oversized images to be automatically resized and compressed upon upload,
• So that canvas rendering stays smooth and exported .json session files remain small and fast to share.
• Acceptance Criteria:
	• Uploaded map images exceeding 4096px on their longest edge are proportionally scaled down via an offscreen <canvas> in src/ui.js before base64 encoding.
	• Uploaded token portraits exceeding 512px on their longest edge are proportionally scaled down before encoding.
	• Images without transparency are encoded as WebP (with JPEG fallback) at ~0.85 quality; images with alpha transparency retain WebP/PNG transparency.
	• A toast notification informs the GM when an uploaded image was automatically optimized (showing original vs. optimized dimensions/size).

Epic 3: Repository & Developer Polish


Story 3.1: Add an Open-Source LICENSE File

• As a developer or Game Master discovering the repository,
• I want an explicit LICENSE file in the root directory,
• So that I know my legal rights to fork, modify, self-host, or contribute to the project.
• Acceptance Criteria:
	• A standard LICENSE file (e.g., MIT License) is committed to the repository root.
	• GitHub displays the detected license badge in the repository "About" sidebar.
	• README.md includes a brief License section referencing the file.

Story 3.2: Automated Unit Tests via Node Test Runner

• As a maintainer adding new features to the VTT,
• I want an automated unit test suite for core state, session validation, and timer math,
• So that I can catch regressions without introducing a heavy build step or third-party test framework.
• Acceptance Criteria:
	• A tests/ directory contains test files executable directly via node --test (using Node's built-in node:test and node:assert modules).
	• Unit tests cover state sanitization in src/core.js, schema validation and corrupt-file rejection in src/session.js, and bulk shift/expiration math in src/timers.js.
	• README.md documents the single command (node --test) to run the test suite locally.

Story 3.3: Live Browser Demo via GitHub Pages

• As a prospective user evaluating the VTT,
• I want a live hosted demo link in the README,
• So that I can test the interface immediately in my browser without cloning the repository or running python3 run.py locally.
• Acceptance Criteria:
	• GitHub Pages is enabled on the main branch serving from the repository root (/).
	• All asset paths (images/map_OSR.jpg, src/*.js, styles.css) resolve cleanly under a subpath (e.g., https://github.io) using relative URLs.
	• A prominent Try Live Demo link is added near the top of README.md.


Epic 4: PDF Session Export & Module Import


Story 4.1: Client-Side PDF Session Exporter

• As a Game Master wrapping up a session or preparing physical handouts,
• I want to export the current map, active timers, pinned notes, combat state, and player inventories to a formatted PDF directly in the browser,
• So that I can archive session snapshots or share printable summaries without external servers.
• Acceptance Criteria:
	• A zero-dependency client-side PDF generator (pdf-lib or jsPDF vendored in vendor/, or a dedicated @media print stylesheet) runs completely offline.
	• An offscreen <canvas> renderer in src/map.js composites the map, grid, fog (toggled between GM translucent preview or Player opaque fog), visible tokens, and numbered pin markers.
	• src/pdf-export.js generates Page 1 with the rendered map and a numbered pin legend, followed by Page 2+ with formatted tables for timers (in OSR turns/rounds), notes, combat HP, and player inventories.
	• Clicking Export PDF next to Save in index.html opens an options modal (Include GM Notes, Player Fog vs. Full Map, Include Inventories).

Story 4.2: Offline PDF Module & Map Importer

• As a Game Master prepping a published PDF adventure module,
• I want to extract maps and room descriptions directly from a PDF inside the VTT,
• So that I can turn module pages into active battlemaps and pinned notes without manual screenshotting or copy-pasting.
• Acceptance Criteria:
	• pdf.js (pdf.min.mjs + worker) is vendored locally in vendor/ with zero external network calls.
	• src/pdf-import.js opens a modal showing page thumbnails of an uploaded PDF.
	• Selecting a page lets the GM crop an area or render the full page at 2x–3x DPI directly into state.map.source.
	• Text extracted via page.getTextContent() is selectable in the modal with one-click Create Map Pin and Create Token Handout actions that populate state.map.notes.items.

Epic 5: Player Status, Inventories & Interactive Command Bar


Story 5.1: Player Status & OSR Encumbrance Tracker

• As a Game Master tracking party survival and resources,
• I want structured character records with HP, AC, conditions, spell slots, and slot-based encumbrance synced to map tokens,
• So that player state stays consistent across the sidebar, combat tracker, and map.
• Acceptance Criteria:
	• src/core.js adds a players array ({ id, name, tokenId, hp: { current, max }, ac, statusEffects: [], inventory: [], spellSlots: {} }) and bumps schemaVersion from 1 to 2 with a migration helper in src/session.js.
	• A Party / Status sidebar tab (src/players.js, index.html) displays compact cards with HP bars, AC, active conditions (e.g., Poisoned, Encumbered, Darkvision), and OSR slot encumbrance (used / max).
	• Updating a player's HP or status conditions automatically syncs with their linked P badge token (src/tokens.js) and combatant entry (src/combat.js).

Story 5.2: Interactive Text-Adventure Command Bar

• As a Game Master or player interacting with dungeon rooms and items,
• I want a text-based command bar (examine, pickup, drop, combine, cast, use) that mutates VTT state and logs actions,
• So that we can resolve exploration interactions, item crafting, and spell/torch timers quickly from a single input.
• Acceptance Criteria:
	• Map pins and tokens support interactive metadata ({ itemId, name, description, isTakeable, isHidden, combinesWith: [], onUseEffect }).
	• src/commands.js parses [verb] [target] [preposition/secondaryTarget] with aliases (x for examine, get/take for pickup) and autocomplete suggestions.
	• Verb handlers execute cleanly:
		• examine <target>: Searches nearby tokens, visible pins, and active player inventory; logs description and optionally opens the hover card.
		• pickup <item>: Verifies isTakeable === true, removes/hides the map item, and adds it to the active player's inventory.
		• drop <item>: Removes the item from inventory and spawns a collectible token/pin at the player token's (x, y) coordinates.
		• combine <itemA> <itemB>: Matches crafting rules (e.g., Pole + Hook = Grappling Hook), consumes inputs, and adds the result to inventory.
		• cast <spell>: Decrements available spell slots, auto-starts matching timer presets via src/timers.js (e.g., Light starts a 60m timer), and logs the cast.
		• use <item> [on <target>]: Consumes single-use items (auto-starting timers for torches/lanterns) or toggles target pin state (e.g., unlocking a door).
	• A collapsible CLI bar and scrollable log dock at the bottom of index.html with an Acting As: [Player Name / GM] selector.

Epic 6: Discord Chat & Two-Way Relay Integration


Story 6.1: Zero-Backend Outgoing Discord Webhooks

• As a Game Master running a remote game over Discord,
• I want major table events, timer expirations, and handouts to post automatically to a Discord channel via webhook,
• So that players receive visual handouts and alerts in chat without any server setup.
• Acceptance Criteria:
	• A Discord settings dialog stores the Channel Webhook URL in localStorage only and strips it from exported .json session snapshots.
	• src/discord.js posts formatted Discord embeds via fetch when combat rounds advance, timers expire (e.g., "The party's Torch has burned out!"), command results execute, or the GM clicks Send to Discord on a pinned note or token portrait (uploading base64 images via multipart/form-data).

Story 6.2: Optional Local Two-Way Discord Bot Relay (run.py)

• As a Game Master whose players prefer typing actions directly in Discord chat,
• I want an optional CLI flag on run.py that bridges Discord channel commands into the VTT command parser,
• So that players can interact with rooms and inventories from Discord while keeping the VTT local-first.
• Acceptance Criteria:
	• Running python3 run.py --discord-token <TOKEN> starts a lightweight Discord bot alongside the local static server and exposes an SSE/WebSocket endpoint (/events) to the browser.
	• Incoming Discord commands prefixed with ! (e.g., !examine statue, !pickup sword, !cast light) are forwarded to src/commands.js mapped to that Discord user's character.
	• Command output is logged in the VTT and posted back as a reply in the Discord channel.

Epic 7: World Clock & Dynamic Weather System


Story 7.1: Persistent In-Game Time of Day & Campaign Calendar

• As a Game Master tracking multi-day dungeon expeditions and overland travel,
• I want a persistent world clock and calendar coupled to timer shifts and canvas lighting,
• So that time of day advances naturally alongside torch/spell timers and visually reflects dawn, day, dusk, and night.
• Acceptance Criteria:
	• src/core.js adds world.clock ({ year, month, day, hour, minute }), calendarPreset (standard, greyhawk, custom), and syncWithTimers: true.
	• src/timers.js increments world.clock (rolling over hours, days, and months) whenever timers tick or bulk-shift while syncWithTimers is active and timers are unpaused.
	• Quick-advance buttons in the clock popover advance time by +10m (1 Dungeon Turn), +4h (1 Watch), +8h (Rest), and +1d (Dawn).
	• src/map.js applies an optional ambient lighting tint overlay on outdoor maps based on the current phase (Dawn, Morning, Afternoon, Dusk, Night), respecting GM vs. Player view.
	• Top bar displays a compact status pill (Day 12 • 08:30 AM (Morning)) with a click-to-edit popover.

Story 7.2: Biome-Aware In-Game Weather System (src/weather.js)

• As a Game Master running outdoor hex-crawls or overland travel,
• I want a toggleable weather generator and visual canvas overlay with OSR mechanical notes,
• So that weather conditions impact visibility, travel speed, and immersion without manual bookkeeping.
• Acceptance Criteria:
	• src/core.js extends world with weather: { enabled, biome, condition, intensity, wind, mechanicalNote, showCanvasEffect }.
	• src/weather.js provides a 2d6 OSR reaction-style weather generator per biome (Temperate, Mountain/Volcanic, Swamp, Arctic, Desert) plus manual overrides (Clear, Overcast, Rain, Storm, Fog, Snow, Ash).
	• Each weather state displays concise OSR mechanical reminders (e.g., missile range penalties, halved movement rate, visibility cap in feet, or fire/torch extinguishment risk).
	• src/map.js renders an optional, toggleable lightweight particle/tint layer (e.g., drifting rain streaks, snow, ash, or ground mist) that syncs to Player View.
	• Current weather posts automatically to Discord webhooks on change (if enabled) and renders in the top bar next to the world clock pill.
