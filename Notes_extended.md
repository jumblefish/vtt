Adding a dual-window broadcast mode (BroadcastChannel) and IndexedDB storage would give this local-first VTT the biggest immediate upgrade for remote play.
Because the app is designed around screen-sharing a single browser tab for players, the GM currently has to toggle back and forth between GM view and Player view on the same screen—which risks accidentally flashing secret notes or hidden monsters to the party during live sessions. [1]
Here is how I would prioritize improvements to the repository, broken down by impact:
1. High-Impact Gameplay & Table UX
Dual-Window Sync (BroadcastChannel API): Allow the GM to open a second browser tab/window dedicated purely to Player View while keeping GM View open on their primary monitor. Using the browser's built-in BroadcastChannel API requires zero backend servers and keeps fog reveals, token drags, and combat turns synced instantaneously between windows.
OSR Exploration Procedures & Turn Tracker: While the app has individual spell/light timers, classic dungeon crawls rely heavily on the 10-minute exploration turn cycle (checking for wandering monsters every 2 turns, requiring a rest turn every 6 turns). Adding a dedicated "Advance 1 Dungeon Turn (+10m)" button that automatically increments a turn counter and prompts for wandering monster/rest checks would streamline OSR pacing. [1]
Ruler / Measurement Tool & AoE Templates: The app supports a measured grid, so adding a quick drag-to-measure ruler (converting pixels to feet/squares) and basic area-of-effect templates (cones, spheres, lines for spells like Fireball or Burning Hands) would save time during tactical encounters. [1]
Pre-Populated White Plume Mountain Encounter Pack: Since the repo ships specifically with classic and illustrated White Plume Mountain maps, including an optional "Load WPM Starter Pack" .json preset (with pre-placed secret pins, room notes, and monster tokens for key areas) would make it immediately playable out of the box. [1]
2. Storage & Performance Architecture
Migrate from localStorage to IndexedDB: The README notes that large map uploads can exceed localStorage quotas because maps, overlays, and portraits are stored as base64 data URLs. Moving autosave persistence to IndexedDB increases storage capacity from ~5 MB to hundreds of megabytes without adding any external dependencies. [1]
Image Downscaling on Upload: Automatically resizing or compressing overly massive uploaded map images (e.g., capping dimensions at 4096px or converting to WebP on canvas) before encoding to base64 would keep exported .json session snapshots lightweight and fast to load.
3. Repository & Developer Polish
Add a LICENSE File: The repository currently lacks a visible license in the file tree. Adding an open-source license (such as MIT) clarifies how other GMs and developers can fork, modify, or self-host it.
Basic Automated Tests: Because the app uses vanilla ES modules with no build step, adding a lightweight test suite using Node's built-in node:test runner (specifically for core.js state sanitization, schema migration in session.js, and timer math in timers.js) would prevent regressions when expanding features. [1]
GitHub Pages Live Demo: Since the app is 100% static HTML/CSS/JS with no server-side database, enabling GitHub Pages on the main branch would let users try the VTT immediately via a link in the README without needing to clone the repo or run python3 run.py. [1]
If you'd like to dive into implementing any of these, let me know:
Which feature or architectural upgrade you want to tackle first (e.g., BroadcastChannel dual-window sync, IndexedDB storage, or an OSR turn tracker)
Whether you want code examples tailored to your current src/ module structure


Pdf exporter, importer, discord chat integration, command list (examine, pickup, drop, combine, cast, use), player status, suggestions, audio, session recorder

Time of day in game, climate 

Here is the detailed engineering tasking for those five features, structured to fit the existing vanilla ES module, zero-build-step, local-first architecture of jumblefish/vtt.

1. PDF Exporter & Importer

Because the VTT runs offline with no build step, PDF operations should avoid heavy server-side dependencies.

PDF Exporter (Session Handout & State Archive)

• Library Integration: Vendor a zero-dependency client-side library like pdf-lib or jsPDF into a local vendor/ folder (or use a dedicated print stylesheet @media print with window.print() for clean native PDF generation without external libraries).
• Map & Token Canvas Rasterization (src/map.js): Create an offscreen <canvas> renderer that composites the current map layer, grid, fog of war (toggled between GM view or Player view), visible tokens, and numbered pin markers into a clean flattened image.
• Session Summary Layout (src/pdf-export.js):
	• Page 1: High-res rendered map snapshot with a legend matching numbered map pins to note titles.
	• Page 2+: Formatted tables for active timers (converted to OSR turns/rounds), pinned GM/player notes, combatant roster/HP, and player status inventories.
• UI Controls (index.html, src/session.js): Add an Export PDF button next to Save, including a modal prompt for options (Include GM Notes, Player Fog vs. Full Map, Include Inventories).

PDF Importer (Module & Map Extraction)

• Library Integration: Vendor pdf.js (pdf.min.mjs + worker) locally so adventure modules can be parsed entirely in the browser.
• Page-to-Map Extractor (src/pdf-import.js):
	• Build a modal previewer that renders thumbnails of pages from an uploaded PDF.
	• Allow the GM to select a specific page, crop/select an embedded image or render the page at 2x–3x DPI, and import it directly as the active map (state.map.source).
• Text-to-Pin Note Scraper:
	• Extract text blocks from selected PDF pages using page.getTextContent().
	• Allow the GM to highlight text snippets in the import modal and click "Create Map Pin" or "Create Token Handout" to populate state.map.notes.items without manual copy-pasting.

2. Player Status & Inventory Tracking

To support the command list (pickup, drop, cast, use), players need structured state rather than just passive map tokens.
• Schema Extension (src/core.js):
	• Add a players array to the root state object (bumping schemaVersion from 1 to 2 with a migration helper in src/session.js).
	• Define player data model: { id, name, tokenId, hp: { current, max }, ac, statusEffects: [], inventory: [], spellSlots: {} }.
• Player Status Panel (src/players.js, index.html):
	• Add a Party / Status tab to the sidebar alongside Timers and Combat.
	• Display compact cards per character showing HP bar, AC, active conditions (e.g., Poisoned, Encumbered, Darkvision), and slot-based OSR encumbrance (e.g., coins/slots used vs. max).
• Token & Combat Sync (src/combat.js, src/tokens.js):
	• Link each player record to their corresponding P badge map token and combat tracker entry so HP changes or status conditions update across all views simultaneously.

3. Command List (examine, pickup, drop, combine, cast, use)

Implement a text-parser command bar (similar to classic text adventures / MUDs) that mutates the VTT state and logs actions.
• Command Parser & Dispatcher (src/commands.js):
	• Build a tokenizer that splits input into [verb] [target] [preposition/secondaryTarget] (e.g., use silver key on chest, combine oil with flask, cast light).
	• Support command aliases (x for examine, get/take for pickup) and autocomplete suggestions.
• World / Room Item Registry (src/core.js):
	• Extend map pins/tokens with interactive metadata: { itemId, name, description, isTakeable, isHidden, combinesWith: [], onUseEffect }.
• Verb Handlers:
	• examine <target>: Searches nearby tokens, visible map pins, and the active player's inventory; outputs the description to the command log and optionally opens the hover card.
	• pickup <item>: Validates that the item exists on the map/room and isTakeable === true, removes/hides the map item token, and appends it to the active player's inventory.
	• drop <item>: Removes the item from the player's inventory and spawns a collectible item token/pin at the player token's current (x, y) map coordinates.
	• combine <itemA> <itemB>: Checks a recipe/rule map on the items (e.g., Pole + Hook = Grappling Hook), consumes the source items, and adds the resulting item to inventory.
	• cast <spell>: Checks/decrements the player's available spell slots or memorized spells, triggers an associated timer preset if applicable (e.g., cast light auto-starts a 60-minute Light timer via src/timers.js), and logs the effect.
	• use <item> [on <target>]: Consumes single-use items (rations, potions, torches—auto-starting a 60-min Torch timer) or triggers state changes on target map pins (e.g., unlocking a door pin).
• Command Bar UI (index.html, styles.css):
	• Dock a collapsible CLI input bar and scrollable action log at the bottom of the viewport, with a selector for "Acting As: [Player Name / GM]".

4. Discord Chat Integration

Because the VTT is strictly client-side with no backend server, Discord integration should be split into two tiers: zero-backend Outgoing Webhooks (easiest, keeps the zero-server architecture) and an optional Local Relay Bridge for two-way chat/commands.
• Tier 1: Outgoing Discord Webhook Integration (src/discord.js)
	• Settings UI: Add a Discord configuration dialog where the GM pastes a Discord Channel Webhook URL (stored in localStorage only, stripped from exported .json snapshots for security).
	• Automated Event Broadcasting: Hook into state events to post formatted Discord embeds via fetch(webhookUrl, { method: 'POST', ... }):
		• Combat round advances & initiative rolls.
		• Timer expirations (e.g., "⚠️ The party's Torch has burned out!").
		• Pinned handouts & token images (sending descriptions or uploading base64 portraits as multipart/form-data attachments).
		• Command execution results (e.g., "[Player] examined the Jade Idol").
• Tier 2: Two-Way Command & Chat Sync via run.py Bridge (Optional)
	• Local Python Bot/Relay (run.py): Extend run.py with an optional --discord-token flag that runs a lightweight Discord bot alongside the static HTTP server and exposes a local Server-Sent Events (SSE) / WebSocket endpoint (/events) to the browser.
	• Remote Player Commands: Allow remote players in Discord to type !examine statue, !pickup sword, or !cast light in the Discord channel; run.py forwards the message to the browser VTT, executes src/commands.js as that mapped player, and posts the result back to Discord.

Suggested Implementation Order

1. Player Status & Schema v2 (src/core.js, src/players.js): Establishes the data foundation needed by commands and exports.
2. Command Engine (src/commands.js): Connects player inventories, timers, and map tokens into an interactive loop.
3. Discord Outgoing Webhooks (src/discord.js): Pure client-side fetch() integration that immediately broadcasts command results, timers, and handouts to remote players.
4. PDF Exporter & Importer (src/pdf-export.js, src/pdf-import.js): Adds module ingestion and end-of-session archiving.
If you'd like to start building one of these modules, let me know:
• Which feature you want to implement first (e.g., the Command Engine, Player Status schema, or Discord Webhooks)
• Whether you want to keep zero external libraries (e.g., native print-to-PDF) or vendor standalone JS libraries (pdf.js, pdf-lib) into the repo
• 
Here is the engineering tasking for In-Game Time of Day and In-Game Weather, designed to integrate directly with your existing timer engine (src/timers.js), state schema (src/core.js), and the Discord/command features outlined above.

1. In-Game Time of Day & Calendar (src/world-clock.js)

Unlike your countdown timers (which track consumables like torches and spells), the world clock tracks persistent campaign chronology and automatically advances when the GM bulk-shifts timers or advances dungeon turns.
• Schema Extension (src/core.js):
	• Add a world object to root state:json
"world": {
  "clock": { "year": 1042, "month": 4, "day": 12, "hour": 8, "minute": 0 },
  "calendarPreset": "standard", // or "greyhawk", "custom"
  "syncWithTimers": true
}
Use code with caution.
• Timer Engine Coupling (src/timers.js):
	• Hook into the existing timer tick loop and bulk shift actions (±1/5/10/60 min or custom shift). When syncWithTimers is enabled and timers are not globally paused, advancing time by N minutes automatically increments world.clock by N minutes (rolling over hours, days, and months).
	• Add dedicated quick-advance buttons in the clock header for overland/downtime pacing: +10m (1 Dungeon Turn), +4h (1 Watch), +8h (Rest), and +1d (Dawn).
• Time-of-Day Phase & Lighting Calculation:
	• Derive human-readable phases from hour (e.g., Dawn 05:00–06:59, Morning 07:00–11:59, Afternoon 12:00–16:59, Dusk 17:00–18:59, Night 19:00–04:59).
	• Canvas Lighting Tint (src/map.js): Add an optional ambient lighting overlay on the map canvas for outdoor maps (e.g., warm amber tint at Dawn/Dusk, cool blue-dark tint at Night) that respects Player View vs. GM View.
• Header Widget (index.html, styles.css):
	• Display a compact pill in the top bar (e.g., Day 12 • 08:30 AM (Morning)) with a click-to-edit popover for setting exact dates/times or toggling automatic timer sync.

2. In-Game Weather System (src/weather.js)

Weather gives the GM mechanical OSR travel modifiers and atmospheric feedback across the map, player view, and Discord webhooks.
• Schema Extension (src/core.js):
	• Extend state.world with weather state:json
"weather": {
  "condition": "clear", // clear, overcast, rain, storm, fog, snow, extreme-heat
  "temperature": "mild", // freezing, cold, mild, warm, scorching
  "wind": "calm", // calm, breezy, strong, gale
  "visibility": "normal", // normal, lightly-obscured, heavily-obscured
  "autoRollDaily": false,
  "biome": "temperate" // temperate, mountain, desert, arctic, swamp
}
Use code with caution.
• OSR Weather Generator & Mechanical Tagging (src/weather.js):
	• Build a 2d6 / d20 random weather table generator weighted by biome and current month/season, triggered manually via a "Roll Weather" button or automatically whenever world.clock crosses 06:00 (if autoRollDaily is toggled on).
	• Attach concise OSR mechanical reminders to each state (e.g., Heavy Rain: -2 missile attacks, extinguishes unprotected torches, 1/2 overland movement).
• Visual Canvas Weather Effects (src/map.js):
	• Add a lightweight, toggleable particle/shader pass on the map canvas (subtle falling rain streaks, drifting snow, or rolling mist overlay) with a "Show Weather on Map" toggle so indoor dungeon maps like White Plume Mountain can keep weather tracking active without drawing rain inside underground corridors.
• Cross-Feature Hooks (src/discord.js, src/commands.js, src/pdf-export.js):
	• Discord Webhook: Broadcast a formatted embed when the GM changes or rolls new weather/time transitions (e.g., " Dusk falls over the mountains as a heavy storm rolls in.").
	• Command Integration: Support examine sky / examine weather in src/commands.js to print the current time, temperature, and visibility conditions to the action log.
	• PDF Export: Print the current in-game date, time of day, and active weather conditions in the header of Page 1 of the exported session PDF.

Updated Implementation Order

1. State Schema v2 (src/core.js, src/session.js): Add players and world (clock + weather) together in a single schema migration so you only bump schemaVersion once.
2. World Clock & Weather (src/world-clock.js, src/weather.js): Wire into src/timers.js and the top header bar.
3. Player Status & Command Engine (src/players.js, src/commands.js): Connect inventories, spells, and examine weather/time queries.
4. Discord Webhooks & PDF Export/Import (src/discord.js, src/pdf-export.js, src/pdf-import.js): Broadcast world/player events and export complete session snapshots.
If you're ready to start writing code for any of these, let me know:
• Which module you want to generate first (e.g., the Schema v2 migration in core.js/session.js, the World Clock & Weather UI, or the Command Parser)
• Whether you want specific OSR system rules baked into the weather/calendar tables (e.g., AD&D 1e, B/X, or system-neutral)
• 
