# OSR Remote VTT

A local-first virtual tabletop for remote Old School Renaissance games, built around the included **White Plume Mountain** maps. It runs entirely in a web browser with no build step, no server-side database, and no external network calls in the browser app. An optional Node companion adds a local Discord bridge and text bot.

![GM view](screenshots/gm-view.png)

## Quick start

```bash
python3 run.py
```

This serves the folder at <http://127.0.0.1:8123/> and opens it in your browser. If you prefer a different port:

```bash
python3 run.py --port 8000
```

Any static server works too:

```bash
python3 -m http.server 8123
# then open http://127.0.0.1:8123/
```

ES modules must be served over `http://` (not opened as a `file://` URL). For a remote table, run the server on the GM's machine and keep the app open in a browser window to share.

## What it does

| Feature | Implementation |
| --- | --- |
| **Core timers** (FEAT-01) | Create, edit, pause, restart, and delete spell/light/custom countdowns. Presets for torch (60 min), lantern (240 min), candle (30 min), spell turns, and 10-round spells. Every card shows remaining time, OSR turn/round conversion, and a live progress bar. |
| **Global timer controls** (FEAT-02) | Pause/resume every timer with one button. Bulk shift all timers by ±1/5/10/60 minutes or an arbitrary custom number of minutes. Expirations are processed immediately, even during a bulk shift. |
| **Expiry chime** (FEAT-03) | A synthesised three-strike bell. Chime on/off and volume are saved with the session. Autoplay policy is handled by unlocking Web Audio on the first user gesture; if a timer expires before that, the chime is queued and a hint is shown. |
| **Map & overlays** (FEAT-04) | Load the included classic or illustrated White Plume Mountain map, or upload any image. Pan by dragging, zoom with the wheel or toolbar, fit to view, or enter focus mode. Toggle a measured grid, an uploaded overlay image with opacity, GM notes, and fog. |
| **Fog of war** (FEAT-05) | The map starts fully fogged in player view. Reveal or hide with a brush, rectangle, or polygon. Every operation is stored as serializable points/rectangles and can be undone or cleared. Player view uses opaque fog; GM view uses a translucent preview. |
| **Tokens** (FEAT-06) | Spawn, drag, resize, hide, and delete player and monster tokens. Players get a blue ring and P badge; monsters get a red ring and M badge. Hidden monsters are dim/dashed for the GM and absent for players until revealed. |
| **Token hover cards** (FEAT-07) | Hovering a token opens an interactive card with its description and portrait. Copy text or copy the image with one click; pin the card to keep it open. The image copy uses the clipboard image API and falls back to copying the data URL when unsupported. |
| **Combat tracker** (FEAT-08) | OSR-style side initiative (1d6 per side) or individual initiative (1d20 + modifier). Round/turn tracking, next/previous, reset, quick ±1/±5 damage/heal plus custom damage/heal, HP bars, defeated styling, and optional HP/defeated sync to linked map tokens. |
| **Save & load** (FEAT-09) | Download the entire table as one versioned JSON snapshot: timers, map source/data, overlays, fog paths, notes, tokens with embedded portraits, combat, and audio settings. Loading validates the schema version, rejects corrupt files with a clear error, and hydrates the whole app. |
| **Upload optimization** (FEAT-10) | Uploaded maps and overlays are scaled proportionally to a 4096 px longest edge and portraits to 512 px, then re-encoded to WebP at ~0.85 quality. Opaque images fall back to JPEG, transparent ones to WebP/PNG so alpha survives, and a toast reports before/after dimensions and sizes. Normal-sized uploads are left byte-for-byte untouched. |
| **Dungeon turns** (FEAT-11) | A persistent Turn counter with **Advance 1 turn** (+10 minutes on every timer), a wandering-monster reminder every 2 turns, a mandatory-rest reminder every 6, and optional exhaustion tracking. Turn count and exhaustion save, export, and appear in the player window. |
| **Ruler & AoE templates** (FEAT-12) | A Ruler tool (`R`) measures a drag in grid squares and feet with Distance, Sphere, Cone, and Line templates. Measurement is zoom-independent, never touches map state, clears with `Esc` or a tool switch, and is GM-only. |
| **Party & encumbrance** (FEAT-13) | A Party tab tracks each character's HP bar, effective AAC, conditions, languages, traits, coin-weight (`cn`) load against a 1600 cn capacity, and active exploration/combat movement. Items have editable weights and quantities, with an Unencumbered/Light/Medium/Heavy/Overloaded badge; the sheet compares exact base and encumbered rates. Players link to P-badge tokens, and HP and conditions stay in sync across the party tab, the map token, and the combat tracker. |
| **Character sheet** (FEAT-17) | A GM-only sheet drawer records player and character names, class, race, level, XP, languages, traits, HP, token link, the six ability scores with their OSR modifiers, stored base AAC with DEX applied on top, five saving throws including WIS toggles only where OSR allows them, and exact Base vs. Encumbered movement rates. Combat linking pre-fills effective AAC and DEX initiative. |
| **Command bar** (FEAT-14) | A collapsible CLI with an **Acting As** selector resolves `examine`, `pickup`, `drop`, `combine`, `cast`, and `use` against nearby pins/tokens and the selected character's pack. It enforces takeable items, recipes, spell slots, and light-source timers, and logs every action to a persisted dock. |
| **World clock** (FEAT-15) | A persistent campaign clock with Standard and Greyhawk calendars, year/month/day rollover, day/night phases, quick advances (+10m/+4h/+8h/+1d), timer, bulk-shift, and dungeon-turn synchronisation, plus an optional outdoor lighting tint that follows the phase. |
| **Weather** (FEAT-16) | A 2d6 weather generator with Temperate, Mountain, Swamp, Arctic, and Desert tables, manual overrides, OSR mechanical reminders, and optional rain, storm, snow, ash, and fog canvas effects that sync to the player window. |

Everything is also autosaved to this browser's IndexedDB. Save a JSON file before clearing site data or moving to another browser.

### Extras

- **GM / Player view.** Player view hides GM notes, hidden monsters, secret pins, and all editing controls, and shows opaque fog. The layout is meant for a shared screen or projector.
- **Launch player window.** Opens a second window that follows the GM session live over `BroadcastChannel` (no server): state and map pan/zoom propagate in well under 100 ms, GM-only notes and hidden monsters never reach it, and it cannot edit or autosave the session. Reopen it at any time; `?view=player` also works as a bookmark.
- **Focus mode.** Hide both side panels so the map can use the whole window.
- **Two included maps.** The classic scan and the illustrated re-imagining shipped in `images/` can be swapped at any time. Tokens, notes, and fog are proportionally rescaled when the map dimensions change.
- **Keyboard shortcuts.** `V` select, `P` pan, `F` fog, `N` pin note, `R` ruler, `G` grid, `Esc` clear measurement/cancel/deselect, `Enter` finish fog polygon, `Delete` delete selected token, `?` help, `Ctrl/Cmd+S` save session.

![Player view with fog of war](screenshots/player-view.png)

![Focus mode](screenshots/focus-view.png)

## Running a table

1. Start the app and open it on the GM screen.
2. Name the session in the header (for example, “Session 4 — The Boiling Lake”).
3. Set up light sources and spells in the timer panel. Use **Pause all** during rules discussion and bulk shifts when the party rests or takes a long action.
4. Switch to **Players** when it is time to show the map. Reveal explored ground with the fog tools from GM view.
5. Click **Advance 1 turn** in the Time & Light panel to move exploration forward 10 minutes: the counter, every timer, and the wandering-monster and rest reminders stay in step.
6. Hover tokens to read or copy handouts. Pin the card if you need to keep it on screen.
7. Use the Combat tab to roll initiative, track rounds, and damage monsters. Link a combatant to a token to keep the map in sync.
8. Click **Save** to download a `.json` snapshot. The next session can be restored with **Load**, or by dropping the file onto the window.

The command bar at the bottom of the screen resolves table actions for the character chosen in **Acting as**: `examine torch`, `pickup sword`, `drop rope`, `combine pole with hook`, `cast light`, or `use key on door`. Every attempt, successful or not, is written to the log dock beneath the input.

The top bar shows the campaign clock (`Day 12 · 8:30 AM`) and the current weather. Click either pill to edit the date and calendar, toggle timer synchronisation or outdoor lighting, roll 2d6 weather for a biome, or override the condition. Both pills are visible in the player window; only the GM can open their editors.

Open the Party tab and click the pencil on a character to edit their sheet: identity, class/race/level/XP, languages and traits, abilities, stored base AAC, five saving throws, and the movement table. Inventory weights and quantities are edited from the item rows; load and movement update immediately, and combat linking pre-fills effective AAC and DEX initiative.

### A note on player view

The **GM / Players** toggle is a presentation mode in the same window; it hides GM-only UI but anyone at the GM's machine can switch back. **Launch player window** is the safer option: it opens a separate read-only window that follows the GM over `BroadcastChannel`, filters GM-only state before it leaves the GM window, mirrors pan and zoom, and never writes to the autosave. For remote play, share that window rather than screen-sharing the whole desktop.

If the GM window closes, a player window keeps showing the last snapshot it received; reopening the player window reconnects automatically when the GM is back.

## Optional Discord companion

The browser app remains fully usable offline. The optional companion is a separate Node process that connects to Discord and forwards allowlisted channel messages to the open GM browser through the authenticated local bridge. It uses only Node built-ins (Node 22+ for global `WebSocket`/`fetch`), with no npm packages.

1. Create a Discord application and bot in the Discord Developer Portal, then enable **Message Content Intent** under **Bot → Privileged Gateway Intents**.
2. Invite the bot to your server with permissions to view channels, read message history, and send messages. Keep its token in the environment; never commit or paste it into a file.
3. Start the VTT and open the GM window:

   ```bash
   python3 run.py
   ```

4. Start the companion with the bot token and a channel allowlist (channel IDs, comma-separated):

   ```bash
   DISCORD_BOT_TOKEN='...' DISCORD_ALLOWED_CHANNELS='123456789012345678' \
     npm run discord-bot
   ```

   If `OSR_BRIDGE_TOKEN` is omitted, the companion prints a generated pairing token once at startup. Copy it into the GM window.
5. In the GM window click the Discord button, set the bridge URL (default `http://127.0.0.1:8137`), paste the pairing token, enable the bridge, save, and click **Connect**. Bind each Discord user to a character in the same dialog.
6. In an allowlisted channel, send commands with the prefix, e.g. `!look`, `!take torch`, or `!help`. The bot replies to the triggering message, disabled mentions, and reports bridge offline/timeout status. Only mapped users can act; unmapped users are told to ask the GM to link their character.

#### Companion environment

| Variable | Required | Default / notes |
| --- | --- | --- |
| `DISCORD_BOT_TOKEN` | Yes | Bot token; secret, environment only, never commit it. |
| `DISCORD_ALLOWED_CHANNELS` | Yes | Comma-separated channel IDs; all other channels are ignored. |
| `DISCORD_COMMAND_PREFIX` | No | `!`; one to five characters, no whitespace. |
| `DISCORD_ALLOW_DMS` | No | `false`; set `true` to also accept direct messages. |
| `DISCORD_MAX_QUEUE` | No | `5`; per-channel FIFO command cap. |
| `OSR_BRIDGE_HOST` | No | `127.0.0.1`. |
| `OSR_BRIDGE_PORT` | No | `8137`. |
| `OSR_BRIDGE_TOKEN` | No | Generated and shown once at startup if absent; secret. |
| `OSR_APP_ORIGINS` | No | `http://127.0.0.1:8123`, `http://localhost:8123`; add your actual origin if the VTT runs elsewhere. |
| `OSR_AI_URL` | For AI | OpenAI-compatible chat-completions endpoint. |
| `OSR_AI_KEY` | For AI | Provider API key; secret. |
| `OSR_AI_MODEL` | For AI | Model name. |
| `OSR_AI_TIMEOUT_MS` | No | `10000`; AI must have URL + key + model to be enabled. |

Notes:

- `DISCORD_ALLOWED_CHANNELS` is required. Other channels are ignored. `DISCORD_ALLOW_DMS=true` also accepts direct messages (requires the Message Content intent).
- If you serve the VTT on another port, pass its origin in `OSR_APP_ORIGINS`, for example `OSR_APP_ORIGINS=http://127.0.0.1:8000`. The default is `http://127.0.0.1:8123` and `http://localhost:8123`.
- `DISCORD_COMMAND_PREFIX` changes the default `!`; `DISCORD_MAX_QUEUE` caps queued commands per channel.
- One GM browser owns the bridge at a time. A second GM window shows an “Another GM window is connected” status instead of taking over.
- The bot token and pairing token are not saved into session exports. Pairing/bindings are browser-local GM settings.
- Run `node tools/discord-bot/main.js --help` for the environment reference.

### Optional AI interpretation

The deterministic text parser always runs first. AI is an optional fallback for messages whose verb it does not recognize; AI never executes state directly.

1. Configure the companion with an OpenAI-compatible chat-completions endpoint, key, and model (all three required; otherwise AI stays disabled and makes no external request):

   ```bash
   DISCORD_BOT_TOKEN='...' DISCORD_ALLOWED_CHANNELS='123456789012345678' \
     OSR_AI_URL='https://api.openai.com/v1/chat/completions' \
     OSR_AI_KEY='...' OSR_AI_MODEL='gpt-4o-mini' \
     npm run discord-bot
   ```

   `OSR_AI_TIMEOUT_MS` sets the provider timeout (default 10000 ms).
2. In the GM Discord dialog, check **Allow AI interpretation** and save the connection. This is an explicit GM opt-in; it is off by default. The bridge advertises AI availability to the browser, and the GM dialog only receives AI results when both the bot and this opt-in are enabled.
3. A natural-language phrase such as `!yank the torch` can then become a supported intent. The browser validates it again, resolves targets against the current world, and executes it through the same adapter and Store path as any other command. Clarify/unknown results and ambiguous or missing targets do not execute.

Privacy and safety:

- The browser sends only a bounded context: the acting character's own summary (HP, AAC, conditions, load, movement, inventory names), nearby visible objects, and that actor's recent commands. Hidden notes/tokens, other players' inventories/notes, GM notes, map images, Discord IDs, and credentials are never included.
- The bot provider does not read VTT state, has no tools or function-calling, sends the player message as untrusted data, and asks for one small JSON intent. The same strict validator is applied at the provider and again in the browser; unknown verbs, extra fields, out-of-range confidence, malformed JSON, and oversized responses are rejected.
- AI results below the confidence threshold, timeouts, provider/API errors, rate limits, invalid intents, and disabled/unavailable AI fall back to the deterministic help reply. AI failures never interrupt the bridge or VTT.
- Default provider limits are 5 requests per Discord user, 10 per channel, and 30 globally per minute. Model output is capped and the provider timeout defaults to 10 seconds. The AI API key is header-only and is never put into prompts, logs, or session exports.
- Low-confidence action intents are not executed; use explicit wording or ask for clarification.

### Manual live verification (not automated)

The automated suite uses fake Discord/AI transports and never needs real credentials. A full live pass requires a developer bot token and, for the AI portion, a provider key:

1. Enable **Message Content Intent**, invite the bot with read/send permissions but no administrator role, and restrict it to test channels via `DISCORD_ALLOWED_CHANNELS`.
2. Start the VTT and companion, connect/pair the GM browser, and bind a test Discord user to a party character.
3. Run `!help`, `!look`, `!take torch`, `!inventory`, `!status`, `!use torch`, `!drop torch`, and a natural-language phrase; verify replies, command log, autosave, and the separate player window.
4. Send a command from an unmapped Discord user and confirm no state changes; disconnect/reconnect and restart the companion to check ownership/reconnection.
5. With AI enabled and a test key, repeat a natural-language phrase and verify fallback when AI is disabled; inspect provider requests/logs for absent GM notes and credentials.
6. Export the session and confirm no bot token, pairing token, bindings, recent users, Discord IDs, or AI key are present.

The same checklist lives in `project-tasks-discord.md`.

## Project layout

```
.
├── index.html              app shell and static toolbar markup
├── styles.css              design system, layout, and responsive rules
├── run.py                  local static server + browser launcher
├── package.json            test script and explicit ESM mode (no dependencies)
├── tests/                  node:test suite, frozen fixtures, and helpers
│   ├── core.test.js        state defaults, sanitisation, formatting
│   ├── session.test.js     snapshot validation and the autosave store
│   ├── timers.test.js      pure timer transitions
│   ├── timers-ui.test.js   timer panel wiring against a fake DOM
│   ├── migration.test.js   frozen v1 fixtures and migration scaffold
│   ├── fixtures/           frozen session corpus (see its README)
│   └── helpers/            storage, DOM, and fixture helpers
├── images/
│   ├── map_OSR.jpg         classic White Plume Mountain map
│   └── map_modern.jpg      illustrated White Plume Mountain map
├── src/
│   ├── main.js             boot, header, tabs, player view, shortcuts
│   ├── core.js             state schema, sanitisation, storage, utilities
│   ├── migrations.js       schema-version authority and ordered migrations
│   ├── storage.js          native IndexedDB autosave backend
│   ├── image-optimizer.js  pure upload scaling, format, and alpha decisions
│   ├── sync.js             BroadcastChannel player projection and asset cache
│   ├── map.js              canvas map, pan/zoom, grid, fog, notes, tokens
│   ├── timers.js           timers, presets, global pause, bulk adjust, chime
│   ├── timers-logic.js     pure tick, shift, and restart transitions
│   ├── turn-tracker.js     pure dungeon-turn procedure and reminders
│   ├── ruler.js            pure ruler and AoE template geometry
│   ├── players.js          character sheet, player records, and the Party panel
│   ├── osr-rules.js        pure ability, AAC, save, weight, and movement rules
│   ├── commands.js         command parser, item verbs, and the CLI panel
│   ├── world-clock.js      calendar maths, phases, and lighting
│   ├── weather.js          biome 2d6 tables and mechanical reminders
│   ├── world-ui.js         clock and weather pills and popovers
│   ├── tokens.js           token list and inspector
│   ├── combat.js           initiative, HP, turn order, token sync
│   ├── notes.js            pinned-note panel
│   ├── session.js          save/load and schema validation
│   ├── audio.js            synthesised expiry chime
│   └── ui.js               dialogs, toasts, clipboard, file helpers
├── tools/
│   └── discord-bot/        optional Node companion: bridge, gateway, bot, REST
└── project-state.json      original feature specification
```

### State snapshot

The saved file is a single object:

```json
{
  "app": "osr-remote-vtt",
  "schemaVersion": 3,
  "savedAt": "2026-12-01T19:00:00.000Z",
  "state": {
    "meta": { "name": "White Plume Mountain" },
    "timers": { "paused": false, "items": [] },
    "map": {
      "source": { "kind": "builtin", "key": "osr", "src": "images/map_OSR.jpg" },
      "grid": {}, "overlay": {}, "notes": { "items": [] },
      "fog": { "enabled": true, "ops": [] }
    },
    "tokens": [],
    "combat": { "items": [], "log": [] },
    "audio": { "enabled": true, "volume": 0.6 },
    "players": [
      {
        "id": "player_1", "playerName": "Alex", "name": "Aria", "class": "Fighter", "race": "Human",
        "level": 3, "xp": 4850, "ac": 16,
        "statusEffects": ["Blessed"], "traits": ["Infravision"], "spellSlots": { "1": 2 },
        "abilities": { "str": 10, "int": 13, "wis": 16, "dex": 16, "con": 10, "cha": 10 },
        "saves": {
          "death": { "base": 8, "mod": 0, "applyWis": false },
          "wands": { "base": 9, "mod": 0, "applyWis": true },
          "paralysis": { "base": 10, "mod": 0, "applyWis": true },
          "breath": { "base": 13, "mod": 0, "applyWis": false },
          "spells": { "base": 12, "mod": 0, "applyWis": true }
        },
        "movement": { "baseExploration": 90 },
        "languages": ["Alignment", "Common"],
        "inventory": [
          { "id": "item_1", "itemId": "torch", "name": "Torch", "qty": 3, "weight": 100,
            "equipped": true, "onUseEffect": "light", "combinesWith": [], "notes": "60 min each" }
        ],
        "notes": ""
      }
    ],
    "dungeonTurn": { "count": 0, "wanderEvery": 2, "restEvery": 6 },
    "world": {
      "clock": { "year": 1, "month": 1, "day": 1, "hour": 8, "minute": 0 },
      "calendarPreset": "standard",
      "syncWithTimers": true,
      "weather": { "enabled": false, "biome": "temperate", "condition": "clear" }
    }
  }
}
```

Timer durations and remaining values are stored as integer seconds. UI conversions use OSR turns (10 minutes) and rounds (10 seconds). Uploaded maps, overlays, and token portraits are embedded as base64 data URLs so a session remains self-contained.

### Schema versions

`schemaVersion` is owned by `src/migrations.js`. Version 2 added the `players`,
`dungeonTurn`, and `world` containers. Version 3 expanded player records with
identity, abilities, saves, traits, spell slots, weighted inventory, and a
stored base AC; the matching migration converts legacy slots to `cn`, moves
`Infravision` to traits, and preserves each character's effective AC.

- A v1 or v2 session file or autosave payload is migrated to v3 on load, with a
  toast telling the GM when a file was upgraded. Version 3 player records carry
  identity, abilities, five saves, traits, spell slots, weighted inventory, and
  stored base AAC; the migration converts legacy slots to `cn`, moves
  Infravision to traits, and preserves effective AC.
- The current version is always written back; the app never saves as v1 again.
- Files from a newer app are rejected with a clear message instead of guessed at.
  A newer autosave payload is first copied to `osr-vtt.autosave.v1.future-vN` so
  a downgrade cannot silently destroy it.
- Migrations run in order through a registry, and `tests/migration.test.js`
  proves each step runs once and preserves data.

### Autosave persistence

The active session autosaves to IndexedDB (database `osr-vtt`, object store
`sessions`) using native browser APIs: no library, no server, and no 5 MB
ceiling. Saves are debounced and serialised, and the newest save is restored on
load.

- **First load after upgrading:** a session still in the old
  `localStorage` key is migrated into IndexedDB, read back and verified, and
  only then removed from `localStorage`. If the write or the read-back fails,
  the legacy copy is kept.
- **Downgrade safety:** an autosave written by a newer app version is copied to
  a `future-vN` record (or `localStorage` key) and skipped, never overwritten.
- **Failures:** a quota error turns autosave off with a warning; a transient
  transaction error is logged, the connection is recycled, and the next save
  retries. The in-memory session is untouched either way, and **Save** always
  downloads a copy.
- **Unreadable IndexedDB:** if the database cannot be read, the app still opens
  a legacy `localStorage` session rather than starting blank.

## Testing

The state, session, and timer logic has an automated suite built on Node's
built-in test runner. There is no test framework, no install step, and no
browser required.

```bash
node --test
```

Run it from the repository root with Node 22 or newer (developed and verified
on v24.22.1). `npm test` runs the same command. The suite never touches the
network or a real browser profile, and storage tests install a Map-backed
`localStorage` shim.

| Test file | Covers |
| --- | --- |
| `tests/core.test.js` | State defaults, sanitisation, id and data-URL allow-lists, cross-reference pruning, formatting helpers. |
| `tests/session.test.js` | Snapshot envelope, the corrupt-file rejection matrix, bare-state payloads, and the autosave store including the quota path. |
| `tests/timers.test.js` | Pure tick, bulk-shift, restart, and panel-summary transitions. |
| `tests/timers-ui.test.js` | The timer panel driving those transitions through a real `Store` against a fake DOM. |
| `tests/migration.test.js` | Frozen v1/v2 fixtures through the v1 -> v2 -> v3 migration, AC/trait/spell-slot/weight conversions, sequential-chain and rejection tests, and no-downgrade guarantees. |
| `tests/storage.test.js` | Autosave records and serialised writes, restore and v1 -> v3 record migration, verified legacy migration, quota/transient failures, and a 50 MB+ session round-trip. |
| `tests/image-optimizer.test.js` | Map/portrait scaling limits, aspect preservation, WebP/JPEG/PNG format choice, transparency scanning, and the keep-or-replace decision. |
| `tests/sync.test.js` | Player projection and GM-only filtering, asset dedupe/hydration, message ordering, role isolation, and unsupported-browser degradation. |
| `tests/turn-tracker.test.js` | Turn reminder intervals, exhaustion clamping, the one-turn advance, expiries, and persistence through export. |
| `tests/ruler.test.js` | Distance and square/foot conversion, zoom independence, sphere/cone/line geometry, and label formatting. |
| `tests/players.test.js` | Weight/AAC/saves, effective AC and movement, identity/traits/languages, inventory edits, combat prefill, token/combat sync, and export round-trips. |
| `tests/commands.test.js` | Verb parsing and aliases, target suggestions, all six handlers, recipes, spell slots and timers, logging, and export round-trips. |
| `tests/osr-rules.test.js` | Ability/CHA modifiers, effective AAC with DEX, WIS-gated saves, weight brackets, exact movement bands, and literacy. |
| `tests/world-clock.test.js` | Calendar presets and rollover, rewind clamping, phases, labels, lighting, and the sync toggle. |
| `tests/weather.test.js` | 2d6 generation, all five biome tables, overrides, reminders, effect flags, and state clamping. |
| `tests/discord-adapter.test.js` | Transport-neutral core/meta execution, actor/log parity, visibility, failure categories, and unmapped users. |
| `tests/discord-parser.test.js` | Zork parser/resolver syntax, pronouns, object lists/`all`, sequences, ambiguity, and limits. |
| `tests/discord-settings.test.js` | LocalStorage sanitisation, one-to-one bindings, deleted-player invalidation, reload persistence, export isolation. |
| `tests/discord-bridge.test.js` | Auth/CORS/protocol, SSE request/response, ownership, timeout, dedupe, reconnect, and Store commits. |
| `tests/discord-gateway.test.js` | Companion config/redaction, REST replies/chunking/rate limits, fake Gateway heartbeat/resume, filtering, queueing, startup. |
| `tests/discord-ai.test.js` | Intent validation, redacted context, provider timeout/rate limits, deterministic-first browser AI flow, fallback. |

`tests/fixtures/` holds the frozen session corpus with a documented expected
result for every file. Read `tests/fixtures/README.md` before changing one;
fixtures are never edited to make a test pass.

## Browser notes

- Built and tested in Chromium. The app uses standard Canvas 2D, Web Audio, `<dialog>`, ResizeObserver, and the Clipboard API, all supported by current Chrome/Edge, Firefox, and Safari.
- **Copy Image** requires a secure context (`http://localhost` counts) and browser support for image clipboard writes. If it is unavailable, the app copies the image data URL instead and tells you.
- Autosave uses IndexedDB, so large map uploads no longer hit the old ~5 MB `localStorage` limit. Browser storage is still finite; if it does fill up, the app warns you and keeps working, and **Save** downloads the session file.
- Everything is offline-capable once loaded. There are no trackers or external fonts. The browser app itself makes no third-party requests; the optional local companion contacts Discord and, only when AI is configured and enabled, your AI provider.

## Origin

Built from the feature specification in [`project-state.json`](project-state.json) for running White Plume Mountain remotely.
