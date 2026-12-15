# Project Tasks — Discord Text Game Interface (Epic 9)

An optional text-based game interface inspired by Zork, classic MUDs, and parser
adventure games, delivered through Discord. Players type commands in a Discord
channel; the GM's VTT window remains the authoritative state owner and the
existing command system applies the actions.

**Status:** IN_PROGRESS — STORY 9.1–9.6 complete; STORY 9.7 automated verification and docs complete, live manual pass pending (2026-12-14).
**Primary constraint:** the browser app stays static, offline-first, and
zero-dependency. The Discord/AI side runs as an optional local companion
process, never as a hosted backend.

---

## Requested Features → Stories

| # | Requested item | Story | Summary |
| --- | --- | --- | --- |
| 1 | Programmatic adapter for existing commands | STORY 9.1 | Transport-neutral execution of the current six commands plus read-only text commands |
| 2 | Discord text bot | STORY 9.5 | Optional Node companion: Discord Gateway/REST, prefix commands, channel allowlist, replies |
| 3 | Discord user-to-character mapping | STORY 9.3 | GM-owned Discord-user ↔ VTT-player bindings, stored outside the session |
| 4 | Traditional Zork-style command parser | STORY 9.2 | Articles, synonyms, prepositions, pronouns, multi-target and multi-command parsing |
| 5 | Natural-language AI interpreter | STORY 9.6 | Optional, env-configured LLM fallback that returns validated intents only |
| 6 | VTT state communication bridge | STORY 9.4 | Authenticated local bridge between the bot process and the GM browser |

---

## Architecture at a Glance

```
Discord user
    │  message in an allowlisted channel
    ▼
Discord Gateway ──► companion bot process (Node, no npm dependencies)
                         │  local authenticated bridge (SSE stream + HTTP POST)
                         ▼
                   GM browser window (authoritative Store state)
                         │
                         ├─ mapping: Discord user → VTT player
                         ├─ deterministic parser / target resolver
                         ├─ optional AI intent request ──► companion → LLM provider
                         ├─ command adapter → runCommand / read-only text commands
                         ├─ store.commit(events) → autosave + existing player-window sync
                         └─ result text ──► companion ──► Discord reply
```

The GM browser owns all table state. The bot process owns no session data, no
mapping database, and no AI conversation history beyond the current request.
If the GM window is closed, the bot cannot execute commands and says so clearly.
The existing BroadcastChannel projection keeps player windows up to date after a
Discord command commits, with no new state-sync path.

---

## Constraints and Decisions

* **No npm dependencies.** The companion uses Node built-ins (`fetch`, `WebSocket`,
  `http`, `crypto`). It requires Node 22+ for global `WebSocket`; if the runtime
  lacks it, startup fails with a clear instruction. The browser app still runs
  with `python3 run.py` alone.
* **Local-first, not a backend.** The bot connects outbound to Discord's Gateway
  and REST API; no public inbound webhook/URL is required. The local bridge binds
  `127.0.0.1` by default.
* **No session schema bump.** Discord settings, pairing tokens, and user/player
  bindings live in GM `localStorage` only. They are not session state and are
  never included in exports. Existing command logging continues to use the
  session's `commands.log`.
* **Players only, never GM.** A Discord identity must map to a player record.
  There is no fallback to GM authority and no Discord command that reveals
  hidden tokens, GM notes, or unfiltered state.
* **Text-game scope.** The VTT has no room graph, exits, or movement commands.
  `look` describes the player's visible surroundings on the map; supported game
  actions are the existing `examine`/`pickup`/`drop`/`combine`/`cast`/`use`
  verbs plus read-only text commands. Movement/travel is explicitly out of
  scope for this epic; the surroundings provider is an interface future work can
  extend.
* **Deterministic first, AI second.** The Zork-style parser always runs first.
  The AI interpreter is opt-in, disabled by default, and only used when the
  deterministic parser cannot form a supported intent.
* **AI never mutates state.** The provider returns a structured intent or a
  clarification; the browser re-validates it and runs it through the same
  adapter/command validation as typed commands.
* **Failure isolation.** Discord, bridge, and AI failures never block or break
  the VTT. They produce a clear Discord reply or a redacted local log entry.

---

## Data Contracts

### 1. GM Discord settings (`localStorage`, not exported)

Key: `osr-vtt.discord.v1`

```json
{
  "enabled": true,
  "bridgeUrl": "http://127.0.0.1:8137",
  "pairingToken": "one-time-or-configured-token",
  "bindings": [
    {
      "discordUserId": "123456789012345678",
      "discordLabel": "Alex#0001",
      "playerId": "player_1"
    }
  ],
  "recentUsers": [
    {
      "discordUserId": "123456789012345678",
      "discordLabel": "Alex#0001",
      "seenAt": "2026-12-14T20:00:00.000Z"
    }
  ]
}
```

* Bindings are installation-scoped, not campaign-scoped; the same GM machine
  keeps the same Discord identity mapping across sessions.
* `pairingToken`, bindings, and recent users are excluded from `createSessionSnapshot`,
  autosave, and the API/CLI command context. Player windows never render this UI.
* Default mapping cardinality is one-to-one: one Discord user → one player, one
  player → one Discord user. The GM may unbind or remap explicitly.
* If `playerId` no longer exists, the binding is reported invalid and the user
  is treated as unmapped until fixed.
* Recent users come from the bot's `seen` events (last 20, in memory/localStorage);
  the GM can also paste a Discord user ID manually.

### 2. Local bridge protocol (version 1)

Browser → companion:

* `GET /vtt/events` — an authenticated SSE stream. The browser uses a streaming
  `fetch` with `Authorization: Bearer <pairingToken>` (not an EventSource query
  string), parses `event:`/`data:` frames, and reconnects with backoff.
* `POST /vtt/respond` — `{ requestId, status, message, intent?, events?, suggestions? }`.
* `POST /ai/interpret` — `{ requestId, discordUserId, text, context }`; returns a
  validated intent or `{ type: "unavailable" | "clarify" | "unknown" }`.
* `GET /health` — authenticated liveness and protocol version.

Companion → browser:

```json
{
  "event": "command",
  "data": {
    "protocol": 1,
    "requestId": "req_ab12",
    "discord": {
      "userId": "123456789012345678",
      "username": "Alex",
      "channelId": "111111111111111111",
      "guildId": "222222222222222222"
    },
    "text": "take the torch",
    "receivedAt": "2026-12-14T20:00:05.000Z"
  }
}
```

Bridge rules:

* Single active GM bridge client. The first authenticated connection owns the
  bridge; a second GM tab receives a clear "another GM window is connected"
  status rather than duplicate execution. Closing the owner frees the bridge.
* Requests are serialized. A request carries a unique `requestId`; the browser
  caches recent results for 60 seconds so a repeated `requestId` cannot execute
  twice.
* Bridge requests time out after 15 seconds (configurable). No browser connected
  → reply "the GM table is not connected", no state change.
* The server binds `127.0.0.1` by default. CORS allows only configured app origins
  and the pairing token is required on every route. Tokens are never logged.
* A heartbeat/ping keeps stale connections detectable; the browser reconnects
  with capped exponential backoff.

### 3. Canonical intent

```json
{
  "version": 1,
  "verb": "use",
  "direct": "iron key",
  "indirect": "oak door",
  "preposition": "on",
  "confidence": 1
}
```

Allowed verbs: `examine`, `pickup`, `drop`, `combine`, `cast`, `use`, plus the
read-only text commands `look`, `inventory`, `status`, `whoami`, `help`.
Anything else is rejected; the AI cannot introduce an unlisted verb.

### 4. AI request context (bounded and player-safe)

```json
{
  "actor": { "name": "Aria", "class": "Fighter", "level": 3 },
  "status": { "ac": 18, "hp": { "current": 8, "max": 8 }, "conditions": ["Blessed"],
              "loadCn": 500, "bracket": "Light" },
  "inventory": [{ "name": "Torch", "qty": 3 }],
  "surroundings": [{ "name": "Oak Door", "description": "Barred from the far side." }],
  "recent": ["take torch"]
}
```

Limits: at most 20 surroundings/inventory entries, 200 characters per description,
8 KB total. The builder excludes `player.notes`, GM-only map notes, hidden tokens,
other players' private data, Discord IDs, session metadata, images, bridge
tokens, and API keys. Hidden-token and note stripping is tested explicitly.

---

## Recommended Implementation Order

| Step | Work | Depends on | Exit criteria |
| --- | --- | --- | --- |
| 0 | Contracts, threat model, test seams/fakes | none | Bridge/AI/gateway contracts reviewed; fake socket/provider/bridge fixtures exist; no production code |
| 1 | STORY 9.1 command adapter | 0 | Core commands and meta commands execute without DOM/Discord; player-visible filtering tested |
| 2 | STORY 9.2 Zork parser + resolver | 1 | Grammar, synonyms, pronouns, ambiguities, lists, and sequences tested |
| 3 | STORY 9.3 mapping + GM settings | 1 | GM can bind/unbind users; mappings live outside exports; unmapped users are rejected |
| 4 | STORY 9.4 bridge (server + browser client) | 2, 3 | Fake bot exercises request/response, state commit, reconnect, auth, timeout, single owner |
| 5 | STORY 9.5 Discord bot | 4 | Fake Gateway/REST tests; live-Discord checklist documented; no token leakage |
| 6 | STORY 9.6 AI interpreter | 2, 4 | Deterministic-first flow, validated intents, safe context, rate limits, disabled/fallback paths |
| 7 | STORY 9.7 verification/docs | all | Unit + browser + manual checklist; README; no dependency added |

Rationale: the adapter and parser are pure and reusable; mapping and bridge can
be tested with a fake bot before any Discord credentials exist; the Discord
transport is the most external part and comes after the bridge; AI is optional
and therefore last.

---

### Step 0 — Contracts, Threat Model, and Test Seams

Tasks:

1. Confirm the no-session-bump decision: settings/mapping in GM `localStorage`;
   bridge tokens/AI keys never in session files, links, or logs.
2. Confirm the player-only, no-GM-authority rule and the no-room/movement scope.
3. Write the bridge protocol v1 fixtures: `command`, `respond`, `ai`, `seen`,
   `hello`, `ping`, error, and timeout payloads.
4. Create test seams: a fake Discord gateway socket/REST transport, a fake AI
   provider (`fetch` replacement), fake bridge client/server channels, and a
   scripted player/inventory/map fixture.
5. Threat model: token leakage, Discord impersonation, unmapped-user fallback,
   hidden-content disclosure, prompt injection, AI cost/flooding, bridge CSRF,
   duplicate command execution after retries, and GM-window absence.
6. Document the Node 22+ requirement for the optional companion and the
   Message Content privileged intent.

**Exit:** contracts and fake transports are ready; no production files changed.

---

### STORY 9.1 — Programmatic Adapter for Existing Commands

**Status:** COMPLETE (2026-12-14) — `src/discord/adapter.js`, `src/discord/meta-commands.js`, 13 tests.

**As a** bridge or bot developer,  
**I want** the existing VTT commands callable without DOM, Discord, or UI code,  
**So that** every transport runs exactly the same game rules and logs the same results.

**Primary files:** `src/discord/adapter.js`, `src/discord/meta-commands.js`,
`src/commands.js` (read-only log helper export).

Tasks:

* [x] **T9.1.1** Add `executeIntent(state, intent, { actingPlayerId, source, requestId })`
  returning `{ ok, status, message, events, intent, actor, log }`; it executes the
  six existing verbs through the shared parsed-command handler path
  (`runParsedCommand`), avoiding string reconstruction/injection.
* [x] **T9.1.2** Add `executeText(state, text, options)` for legacy/raw command
  syntax; route structured intents through the same handler table.
* [x] **T9.1.3** Require an acting player for player commands; return a structured
  `unmapped` result when it is missing. Never silently act as GM.
* [x] **T9.1.4** Add read-only meta commands: `look` (visible surroundings),
  `inventory` (carried items with quantity/weight/load), `status` (HP, conditions,
  effective AAC, load, movement), `whoami` (mapped character), and `help`.
* [x] **T9.1.5** Export a small command-log helper from `src/commands.js` so meta
  commands append the same `commands.log` entries as normal commands; actor is
  the character name, not the Discord username.
* [x] **T9.1.6** Ensure all target/environment descriptions use a player context:
  hidden tokens, GM-only pins, and `player.notes` are never listed or matched.
* [x] **T9.1.7** Return structured error categories (`unmapped`, `parse`, `unknown`,
  `ambiguous`, `forbidden`, `not-here`, `no-target`) while preserving the existing
  human-readable messages.
* [x] **T9.1.8** Add plain-text/Discord-safe message helpers (no HTML/DOM
  assumptions, bounded output) while leaving Discord chunking to the bot.
* [x] **T9.1.9** Unit tests: core verb equality with `runCommand` state transitions,
  command-log entries/events, parse failures with no mutation, actor context,
  hidden/GM content filtering, meta commands, and no DOM/network imports.

**Acceptance criteria**

* The existing browser command bar behavior is unchanged.
* Executing `pickup torch` through the adapter produces the same state changes,
  command log entry, and event list as the browser command bar.
* A failed parse mutates nothing and returns a useful error.
* Unmapped users cannot run any player command; there is no GM fallback.
* `look`, `inventory`, `status`, `whoami`, and `help` work for a mapped player and
  never expose hidden/GM-only data.
* The module is testable under `node --test` with no DOM, Discord, or network.

---

### STORY 9.2 — Traditional Zork-Style Command Parser

**Status:** COMPLETE (2026-12-14) — parser, resolver, conversation memory, and message runner; 23 tests.

**As a** Discord player,  
**I want** to type natural classic-adventure phrasing,  
**So that** I can interact with the VTT without remembering exact command syntax.

**Primary files:** `src/discord/parser.js`, `src/discord/resolver.js`,
`src/discord/lexicon.js`, `src/discord/conversation.js`.

Tasks:

* [x] **T9.2.1** Tokenizer/normalizer: lowercase, punctuation, quoted phrases,
  whitespace, length cap (500 chars), command separators (`;`, `.`, `then`), and
  a maximum of four commands per message.
* [x] **T9.2.2** Synonym table: `take/get/grab → pickup`, `drop/discard/put down →
  drop`, `look/look at/examine/x → examine`, `inventory/i/inv → inventory`,
  `combine/craft → combine`, `cast/invoke → cast`, `use/apply → use`,
  `unlock X with Y → use Y on X`, `light X → use X`, `status/stats → status`,
  `whoami → whoami`, `help/? → help`.
* [x] **T9.2.3** Grammar: `verb`, `verb direct`, `verb direct prep indirect`, and
  reordered `verb prep direct`; strip articles (`the`, `a`, `an`) and possessives
  (`my`, `your`) from object phrases.
* [x] **T9.2.4** Object lists: `take torch and rope`, `drop torch and rope`;
  `take all` consumes visible takeable objects in deterministic order; `drop all`
  drops carried items when a linked token exists. Report partial failures.
* [x] **T9.2.5** Pronouns: `it`, `him`, `her`, `them` resolve against the last
  referenced object for that Discord user, with a 10-minute in-memory TTL and
  validation that the target still exists/remains visible. No cross-user reuse.
* [x] **T9.2.6** Deterministic target resolution over inventory + player-visible
  nearby map items: exact match first, then prefix, then substring. If more than
  one candidate remains, return an `ambiguous` result with a short numbered list;
  never pick a hidden object.
* [x] **T9.2.7** Return a structured `ParseResult` with intent, unresolved raw
  objects, ambiguity candidates, and a stable error category. Distinguish
  `unknown-verb` (AI-eligible) from `ambiguous-target`/`missing-target` (not
  AI-eligible).
* [x] **T9.2.8** Unsupported classic verbs (`go`, `open`, `close`, `attack`, `talk`,
  `wait`, etc.) get a concise message naming currently available actions and an
  optional suggestion; do not invent movement or room semantics.
* [x] **T9.2.9** Unit tests: all synonyms, articles/quotes, prepositions and
  reordering, pronouns, lists/all, multi-command sequences, ambiguity (no
  mutation), stale pronoun, hidden-object exclusion, unsupported verbs, input
  limits, and AI-fallback category selection.

**Acceptance criteria**

* `take the torch` → `pickup` torch; `look at the oak door` → `examine` door;
  `unlock the oak door with the iron key` → `use` iron key on door;
  `i` → inventory; `status` and `whoami` work through the adapter.
* A target matching two visible objects returns a clarification and changes no
  state.
* `it` works after a prior successful target reference and fails safely after
  logout/TTL or when the object disappears.
* Multi-command messages execute in order and stop at the first failure,
  reporting the completed prefix and the failure.
* Hidden tokens and GM-only notes are never candidates, even by name.
* The parser is pure and reusable by the browser command bar later if desired.

---

### STORY 9.3 — Discord User-to-Character Mapping and GM Settings

**Status:** COMPLETE (2026-12-14) — settings store, strict one-to-one mapping, GM dialog; 11 unit tests + 12 browser checks.

**As a** GM,  
**I want** to map each Discord user to one character and keep those settings off
the shared session,  
**So that** players act as the right character without exposing credentials or
impersonating the GM.

**Primary files:** `src/discord/settings.js`, `src/discord/mapping.js`,
`src/discord/settings-ui.js`, `index.html`, `src/main.js`, `src/discord/bridge-client.js`.

Tasks:

* [x] **T9.3.1** Implement `settings.js`: read/write/validate the
  `osr-vtt.discord.v1` record, version it, sanitize lengths, and expose
  change/subscription hooks. Use an injectable storage adapter for tests.
* [x] **T9.3.2** Implement `mapping.js`: `resolveBinding(settings, discordUserId)`,
  `bindUser(settings, userId, playerId)`, `unbindUser`, `validateBindings(players)`,
  and duplicate checks. One user → one player and one player → one user by default;
  an explicit GM remap is allowed only after clearing the old binding.
* [x] **T9.3.3** Add a GM-only Discord settings dialog/button: enable/disable,
  bridge URL, pairing token (masked, write-only), connect/disconnect status, recent
  Discord users, manual Discord user ID entry, and a player selector for binding.
* [x] **T9.3.4** Show invalid bindings (deleted player) and provide unbind/remap
  controls. The player window and player-view UI must not render or mutate this
  panel.
* [x] **T9.3.5** Exclude `pairingToken`, bindings, and recent-user records from
  `createSessionSnapshot`, autosave, command log, and player projections; add a
  regression test.
* [x] **T9.3.6** Provide `resolveActingPlayer(settings, players, discordUserId)`
  for the bridge client (STORY 9.4) to call before parsing/executing; unmapped
  and stale bindings return clear messages and no state change.
* [x] **T9.3.7** Add tests: bind/unbind, duplicate rejection, deletion invalidation,
  persistence across reloads, import/export exclusion, player-window denial, and
  sanitization of hostile/oversized localStorage values.

**Acceptance criteria**

* A mapped Discord user acts as exactly their bound player; an unmapped user
  changes nothing and receives a clear message.
* Bindings survive a browser reload but never appear in an exported session.
* The GM can bind from the recent-user list or a manually entered ID; the player
  window cannot see or edit the panel.
* Deleting a player marks the binding invalid; remapping requires an explicit
  action.

---

### STORY 9.4 — VTT State Communication Bridge

**Status:** COMPLETE (2026-12-14) — authenticated server + browser client, live Store commits, reconnect, 9 integration tests + 9 browser checks.

**As a** table operator,  
**I want** a secure local bridge between the optional bot process and the GM
browser,  
**So that** Discord actions execute against live VTT state and the player window
updates through the existing projection.

**Primary files:** `src/discord/bridge-client.js`, `tools/discord-bot/bridge-server.js`,
`src/main.js`, `index.html`, `styles.css`.

Tasks:

* [x] **T9.4.1** Build the Node bridge server on `http` with authenticated routes:
  `GET /vtt/events` (SSE), `POST /vtt/respond`, `POST /ai/interpret`,
  `GET /health`, all requiring the configured bearer token and protocol version.
  Bind `127.0.0.1` by default; allow CORS only for configured app origins.
* [x] **T9.4.2** Build the browser bridge client using streaming `fetch` + SSE
  parsing with an `Authorization` header; do not put tokens in query strings.
  Only the GM window initializes it; the player window never connects.
* [x] **T9.4.3** Browser request flow: dedupe `requestId` (60-second result cache),
  resolve mapping, parse/resolve, run adapter, `store.commit(events)`, return
  `{ status, message, intent, events }`. Serialize requests; no concurrent state
  mutation.
* [x] **T9.4.4** Enforce bridge ownership: one active GM client; a second receives
  a conflict message; closing the owner releases it. Handle browser refresh,
  reconnect/backoff, and server restart.
* [x] **T9.4.5** Handle missing browser, timeouts (15 s), protocol mismatch,
  malformed frames, and bridge errors with clear Discord replies and no state
  change. No request is executed twice after a retry.
* [x] **T9.4.6** Ensure Discord actions commit through the normal Store path so
  autosave, command log, BroadcastChannel player projection, and timers/audio all
  behave exactly as they do for browser commands.
* [x] **T9.4.7** Add a GM status indicator (connected/disconnected/another window)
  and a "disconnect" action; redact token values from logs and diagnostics.
* [x] **T9.4.8** Tests: fake bot/client SSE request/response, auth rejection, CORS
  origin rejection, single owner, timeout, duplicate request, reconnect, state
  mutation + command log + player sync, no token in logs/session.

**Acceptance criteria**

* With the GM bridge connected, a fake Discord request executes a command against
  live VTT state, commits events, logs the actor, and returns the message.
* The existing player window sees the resulting state using its normal sync path.
* With no GM window, nothing executes and the bot reports the table unavailable.
* An unauthenticated/wrong-token client cannot connect or submit responses.
* Bridge restarts/reloads recover without duplicate execution or lost state.

---

### STORY 9.5 — Discord Text Bot

**Status:** COMPLETE (2026-12-14) — optional Node companion, 18 tests including startup smoke; live Discord checklist documented. AI environment settings arrive with STORY 9.6.

**As a** player,  
**I want** to type commands in Discord and receive immediate narrative replies,  
**So that** the table can be played from chat without opening the VTT.

**Primary files:** `tools/discord-bot/main.js`, `config.js`, `discord-api.js`,
`gateway.js`, `bridge-server.js`, `package.json` (optional script), README.

Tasks:

* [x] **T9.5.1** Add validated environment configuration: `DISCORD_BOT_TOKEN`,
  `DISCORD_ALLOWED_CHANNELS` (required allowlist), `DISCORD_COMMAND_PREFIX`
  (default `!`), `OSR_BRIDGE_PORT` (default 8137), `OSR_BRIDGE_TOKEN` (optional;
  generated and shown once to the operator console when absent, never written to logs),
  `OSR_BRIDGE_HOST` (default `127.0.0.1`),
  and AI settings from STORY 9.6. Refuse to start with a clear message when
  required values are missing; never dump tokens.
* [x] **T9.5.2** Implement a minimal Discord REST helper with global/per-route
  rate-limit handling, message sending, typing indicator, `allowed_mentions:
  { parse: [] }`, and safe truncation/chunking below 2000 characters.
* [x] **T9.5.3** Implement the Gateway client with injected socket/timers:
  identify (`GUILDS`, `GUILD_MESSAGES`, optional `DIRECT_MESSAGES`, and the
  privileged `MESSAGE_CONTENT` intent), heartbeat/ACK, READY, resume with session
  id/sequence, reconnect with backoff, close handling, and graceful shutdown.
* [x] **T9.5.4** Route `MESSAGE_CREATE`: ignore self/bots, require allowlisted
  channel and configured prefix, trim and cap input, and send a typed command to
  the bridge identified by the Discord user/guild/channel IDs. Only mapped users
  may act; no GM commands.
* [x] **T9.5.5** Reply behavior: wait for the bridge response, split long text
  safely, report timeout/offline/unmapped/parser errors, send `!help`/`!whoami`
  appropriately, and never mention `@everyone`/roles. Use a typing indicator
  while waiting.
* [x] **T9.5.6** Add concurrency limits (one in-flight command per channel/user,
  FIFO queue with a small cap) and rate limiting; never block the gateway
  heartbeat on slow bridge/AI work.
* [x] **T9.5.7** Add a local startup path that works without Discord credentials
  for tests and a clear `--help`/README for the optional Node 22+ companion.
  Document the Discord developer setup (bot token, Message Content intent,
  invite permissions, channel allowlist) without committing secrets.
* [x] **T9.5.8** Tests with a fake gateway socket and fake REST:
  identify/heartbeat/resume/reconnect, ignored bots/self/channels, prefix parsing,
  message chunking, allowed-mentions payload, timeout/offline replies, shutdown,
  and token redaction.

**Acceptance criteria**

* The bot is optional; without a token the VTT and `python3 run.py` are unaffected.
* Only allowlisted channels and configured-prefix messages are handled; bots and
  the bot's own messages are ignored.
* A mapped player's `!take torch` updates VTT state and returns the game message
  to Discord; long output is split safely and never pings roles/everyone.
* Gateway disconnects recover with resume/reconnect; shutdown is clean.
* No Discord token or AI key appears in logs, browser state, or session exports.
* Manual live-Discord checklist (developer app, intents, channel allowlist,
  command round-trip, reconnect) is documented and completed during verification.

---

### STORY 9.6 — Natural-Language AI Interpreter

**Status:** COMPLETE (2026-12-14) — strict shared contract, redacted context, optional provider, GM opt-in, deterministic-first fallback; 20 AI tests + 7 browser checks.

**As a** player,  
**I want** to phrase actions naturally,  
**So that** I can play without learning the exact command vocabulary, while
keeping the game deterministic and private.

**Primary files:** `src/discord/ai-intent.js`, `src/discord/ai-context.js`,
`tools/discord-bot/ai-provider.js`, `src/discord/bridge-client.js`.

Tasks:

* [x] **T9.6.1** Define the shared intent schema/validator and allowed verb list.
  Validate JSON shape, verb allowlist, string lengths, confidence bounds, and
  clarify/unknown forms. Reject unknown/malformed intents without executing.
* [x] **T9.6.2** Build the bounded player-safe context builder from VTT state:
  actor summary, HP/AAC/conditions/load/bracket, inventory names, visible
  surroundings/descriptions, recent command text. Exclude notes, hidden entities,
  GM data, Discord IDs, images, credentials, and other players' private data.
* [x] **T9.6.3** Implement the optional bot-side provider using env configuration
  (`OSR_AI_URL`, `OSR_AI_KEY`, `OSR_AI_MODEL`, `OSR_AI_TIMEOUT_MS`) and a
  dependency-free `fetch` call to an OpenAI-compatible chat completion endpoint.
  Disabled unless fully configured; advertise availability in bridge `hello`.
* [x] **T9.6.4** Prompt/system contract: treat the Discord message as untrusted
  data, request only the intent JSON, forbid exposing instructions/secrets, and
  allow clarification/unknown when uncertain. No tools/function-calling and no
  direct state access.
* [x] **T9.6.5** Flow: deterministic parser first; AI only for `unknown-verb` /
  no-parse results; browser calls the bridge AI endpoint, validates the returned
  intent, then resolves targets and executes through the adapter. AI cannot
  override an ambiguity or missing-target clarification.
* [x] **T9.6.6** Add per-user/channel/global rate limits, timeout budget, max
  response size, and an explicit GM opt-in/disabled state. AI failures fall back
  to the deterministic help message; they never interrupt the VTT.
* [x] **T9.6.7** Privacy/security tests: hidden tokens/notes never appear in the
  context; tokens/API keys never appear in prompts/logs; malformed/adversarial
  model output is rejected; prompt injection cannot add unknown verbs or force
  execution; AI-disabled mode makes no network call.
* [x] **T9.6.8** Tests with an injected fake provider covering valid intent,
  clarification, unknown, invalid JSON, unsupported verb, low confidence, timeout,
  rate limit, and context redaction. Optional live-provider check is manual.

**Acceptance criteria**

* With AI disabled, natural-language input falls back to deterministic help; no
  external request is made.
* With AI enabled, an unknown natural phrase can become a supported intent, but
  the browser still validates/resolves it and no unknown verb or hidden object
  can execute.
* The AI context contains no GM notes, hidden entities, Discord IDs, credentials,
  or other players' private data.
* Timeouts, malformed responses, rate limits, and provider outages produce a
  normal fallback message without blocking the bridge or VTT.

---

### STORY 9.7 — Verification, Documentation, and Manual Live Pass

**Status:** IN_PROGRESS (2026-12-14) — T9.7.1/T9.7.2/T9.7.5/T9.7.6 complete; T9.7.3 live Discord and optional T9.7.4 live AI remain pending operator credentials.

**As a** maintainer,  
**I want** a repeatable verification story for the optional stack,  
**So that** the offline app remains stable and the Discord/AI additions are safe
and optional.

Tasks:

* [x] **T9.7.1** Run `node --test` with all new Discord adapter/parser/mapping/
  bridge/gateway/AI suites plus the existing VTT suites.
* [x] **T9.7.2** Browser pass: GM Discord settings, connect/disconnect state,
  mapping from recent users/manual ID, a fake-bridge command that updates the
  player window, export redaction, and player-window denial.
* [ ] **T9.7.3** Manual live-Discord pass (requires a developer app/token; never
  commit secrets): enable Message Content intent, restrict channels, start the
  companion, pair the GM browser, bind a user, run commands, verify state/log/
  player-window replies, test unmapped user, disconnect/reconnect, and confirm no
  token leakage.
* [ ] **T9.7.4** Optional live AI-provider check with a test key; verify fallback
  when disabled/unavailable and that no GM secrets appear in the request.

> Live-pass note (2026-12-14): T9.7.3 and optional T9.7.4 were not executed in
> this environment because no Discord bot token or AI provider key is available.
> They remain open and must be checked by an operator holding test credentials;
> no real secrets were committed.
* [x] **T9.7.5** Update README with setup, env vars, Node 22+ requirement, security
  notes, channel allowlist, AI opt-in, and the no-dependency/offline behavior.
* [x] **T9.7.6** Add a concise implementation-log entry in this document and list
  known limitations/decisions.

**Acceptance criteria**

* Unit, browser, and manual checks are green, with live Discord/AI checks clearly
  separated from automated tests.
* Existing VTT behavior is unchanged when the bot/bridge/AI are absent.
* No dependency was added; no token appears in session exports, command logs,
  browser state, or repository files.

---

## Test Matrix

| Area | Suggested file | Must cover |
| --- | --- | --- |
| Adapter | `tests/discord-adapter.test.js` | Six verbs, meta commands, actor context, log/events, hidden-content filtering, no mutation on errors |
| Parser | `tests/discord-parser.test.js` | Synonyms, articles, quotes, prepositions, pronouns, lists/`all`, sequences, ambiguity, limits |
| Mapping/settings | `tests/discord-settings.test.js` | localStorage round-trip, one-to-one, invalid/deleted players, export redaction, player-window denial |
| Bridge | `tests/discord-bridge.test.js` | Auth, SSE request/response, ownership, timeout, dedupe, reconnect, state commit + sync |
| Bot | `tests/discord-gateway.test.js` | Fake socket identify/heartbeat/resume, filtering, chunking, allowed mentions, rate limits |
| AI | `tests/discord-ai.test.js` | Fake provider, schema validation, fallback, rate limit, context redaction, disabled mode |
| Browser/manual | throwaway Playwright + checklist | Settings UI, bridge status, mapping, player-window update, live Discord/AI setup |

---

## File Map

```
src/discord/
  adapter.js             execute core + meta commands, structured results
  lexicon.js             verbs, synonyms, prepositions, articles
  parser.js              Zork grammar + sequences + pronouns metadata
  resolver.js            player-visible target matching/ambiguity
  meta-commands.js       look / inventory / status / whoami / help
  ai-intent.js           shared AI intent schema, strict validator, command conversion
  ai-context.js          bounded player-safe AI context builder
  mapping.js             Discord-user ↔ player resolution/validation
  settings.js            GM localStorage settings and subscriptions
  settings-ui.js         GM Discord settings/status/mapping dialog
  bridge-client.js       browser streaming-fetch SSE client, queue, reconnect, result cache
  bridge-protocol.js     shared protocol version, events, headers, route names
  conversation.js        per-user short-lived pronoun memory
  message-runner.js      parse → resolve → execute a full message, stop on first failure

tools/discord-bot/
  main.js                process startup, config, Discord + bridge + AI wiring
  config.js              env parsing/validation and redaction
  discord-api.js         REST send/reply/typing + rate limits + chunking
  gateway.js             minimal Discord Gateway client (built-in WebSocket)
  bot.js                 filtering, per-channel FIFO queue, bridge routing/replies
  bridge-server.js       authenticated local SSE/HTTP bridge
  ai-provider.js         OpenAI-compatible fetch provider

tests/
  discord-adapter.test.js
  discord-parser.test.js
  discord-settings.test.js
  discord-bridge.test.js
  discord-gateway.test.js
  discord-ai.test.js
```

Existing files touched: `src/main.js` (GM bridge initialization), `src/commands.js`
(command-log helper export), `index.html`/`styles.css` (settings entry/dialog),
`package.json` (optional `discord-bot` script; no dependencies), README/task docs.

---

## Manual Live Checklist (not automated)

1. Create a Discord application/bot; enable **Message Content** intent; invite it
   with read/send message permissions and no administrator permission.
2. Start the VTT (`python3 run.py`), then the optional companion:
   `DISCORD_BOT_TOKEN=... DISCORD_ALLOWED_CHANNELS=... node tools/discord-bot/main.js`
   on Node 22+.
3. In the GM window, open Discord settings, connect to the bridge with the printed
   pairing token, and bind a test Discord user to a party character.
4. In the allowlisted channel, run `!help`, `!look`, `!take torch`, `!inventory`,
   `!status`, `!use torch`, `!drop torch`, and a natural-language phrase.
5. Confirm VTT state, command log, autosave, and the separate player window update;
   confirm an unmapped user receives a binding message and changes nothing.
6. Close/disconnect the GM browser and confirm the bot reports the table offline;
   reopen and reconnect; restart the bot and verify reconnect/pairing behavior.
7. Enable AI with a test provider/key, repeat a natural-language phrase, verify
   fallback when disabled/unavailable, and confirm no notes/credentials appear in
   provider requests or logs.
8. Save/export the session and confirm no Discord tokens, bindings, recent users,
   or AI credentials are present.

---

## Known Limitations and Non-Goals

* No room graph, exits, or movement commands; `look` describes visible map objects
  around the player token only. A future surroundings-provider interface can add
  rooms/travel without changing the Discord adapter contract.
* No Discord GM commands, hidden-state introspection, or admin commands.
* No public hosted service, database, or inbound webhook endpoint; the bot runs
  locally and needs the GM browser open for state access.
* No slash-command UI, voice, threads-per-player, or multi-guild tenancy in this
  epic; prefix-based text messages in allowlisted channels are the delivery path.
* No outgoing event notifications (timer expiry/combat/weather) from this epic;
  that is a separate notification story.
* AI is a language-to-intent convenience only; it never sees authoritative state
  directly and never mutates state.
* Live Discord and live AI-provider tests are manual because they require
  credentials and network access; the automated suite uses injected fakes.
* If `OSR_BRIDGE_TOKEN` is not set, a companion restart generates a new pairing
  token and the GM browser must re-pair. Set `OSR_BRIDGE_TOKEN` explicitly for a
  stable token across restarts.
* The 60-second duplicate-result cache lives in the GM browser page. A browser
  refresh/restart clears that cache; request IDs are not deduplicated across
  different browser sessions.
* The optional companion requires Node 22+ for its built-in WebSocket/fetch; the
  static VTT itself still requires no Node installation to run.

---

## Implementation Progress Log

### 2026-12-14 — STORY 9.1 Programmatic Adapter

- Added `src/discord/adapter.js` with `executeIntent`, `executeText`, canonical
  intents, input/target bounds, read-only meta dispatch, and structured result
  statuses (`ok`, `unmapped`, `parse`, `unknown`, `forbidden`, `not-here`,
  `no-target`, `failed`).
- Added `src/discord/meta-commands.js` for `look`, `inventory`, `status`,
  `whoami`, and `help`; all descriptions use player-visible state only.
- Refactored `src/commands.js` to export `runParsedCommand()` and
  `appendCommandLog()` so browser commands, meta commands, and future transports
  share one handler/log path. Existing command-bar behavior is unchanged.
- `executeText` recognizes only whole-message meta words; richer syntax, pronoun
  and object resolution remain STORY 9.2. Parse/unknown failures return without
  mutating state or the command log; valid handler failures retain normal logging.
- Tests: `tests/discord-adapter.test.js` (13 tests) covers all six verbs, meta
  commands, classic text execution, hidden/GM visibility, actor/log parity,
  failure categories, unmapped users, invalid meta arguments, aliases, and the
  complete verb list.
- `node --test`: 279 tests, 279 pass.
- Next: STORY 9.2 — traditional Zork-style command parser and target resolver.

### 2026-12-14 — STORY 9.2 Zork Parser and Resolver

- Added `src/discord/lexicon.js` (verb/synonym phrases, unsupported verbs, hints,
  articles, pronouns, prepositions), `parser.js`, `resolver.js`,
  `conversation.js`, and `message-runner.js`.
- Parser handles articles/possessives, quoted objects, `look at`, `put X down`,
  `pick up`, `unlock X with Y` → `use Y on X`, `light X` → `use X`, `combine`
  with `with`/`and`/`+`, object lists, `take all`/`drop all`, sequences split on
  `;`/`.`/`then` (max four), and 500-char input limits.
- Resolver scopes matches per verb (pickup → nearby map objects, drop/combine →
  inventory, examine → both, use → inventory plus nearby target), uses exact →
  prefix → substring matching, returns numbered ambiguity candidates, and never
  broadens the player-visible map set.
- Pronouns are keyed by conversation key (normally Discord user id), expire after
  ten minutes, validate that the remembered target is still visible, and are
  updated only after a successful command. Cross-user reuse is tested.
- Message runner executes commands sequentially, stops at the first failure,
  reports the completed prefix, expands lists/all into ordered intents, and
  exposes `aiEligible` only when an unknown-verb failure happened without an
  executed prefix. `drop all` drops one unit from each carried stack, matching
  the existing one-unit drop command; repeated drops remove remaining quantities.
- Tests: `tests/discord-parser.test.js` (23 tests) covers every synonym,
  articles/quotes, prepositions/reordering, lists/all, sequences, ambiguity,
  pronoun TTL/stale/cross-user, hidden objects, unsupported verbs, input limits,
  partial failures, meta/cast flow, and AI eligibility.
- `node --test`: 302 tests, 302 pass.
- Next: STORY 9.3 — Discord user-to-character mapping and GM settings.

### 2026-12-14 — STORY 9.3 Mapping and GM Settings

- Added `src/discord/settings.js`: versioned `osr-vtt.discord.v1` record,
  localStorage injection, sanitization (numeric Discord IDs, safe player IDs,
  bounded labels/tokens/URLs, deduplication, one-to-one bindings, 20 recent users),
  default settings, write-only token handling, recent-user recording, and an
  observable store (`read/save/update/subscribe/reset`).
- Added `src/discord/mapping.js`: `resolveBinding`, `bindUser`, `unbindUser`,
  `unbindPlayer`, `validateBindings`, and `resolveActingPlayer`. Bindings are
  strict one-to-one; remapping requires an explicit unbind; deleted players are
  reported invalid.
- Added `src/discord/settings-ui.js` and a GM-only header button/dialog: bridge
  enable/URL/token controls with write-only token, connection status and
  connect/disconnect hooks, recent Discord users, manual ID/label binding, bound
  character rows, invalid-player markers, and unbind controls. The player window
  neither creates the UI nor opens the dialog.
- Settings/bindings never enter session state or exports; a browser export was
  checked for token, IDs, and mapping keys.
- Tests: `tests/discord-settings.test.js` (11 tests) covers defaults, round-trip,
  hostile/oversized sanitization, invalid JSON, subscription/update/reset,
  recent-user ordering/cap, bind/unbind, duplicate rejection, deleted players,
  mapped/unmapped resolution, runner integration, reload persistence, and export
  isolation.
- Browser smoke: 12/12 — GM button, dialog fields, write-only token, recent-user
  binding, duplicate rejection, unbind/rebind, remap refusal, invalid deleted
  character, export privacy, reload persistence, and player-window denial; no
  console errors. Screenshot reviewed.
- `node --test`: 313 tests, 313 pass.
- Next: STORY 9.4 — VTT state communication bridge.

### 2026-12-14 — STORY 9.4 State Communication Bridge

- Added `src/discord/bridge-protocol.js` (protocol v1, routes, SSE events, headers)
  and `tools/discord-bot/bridge-server.js` on Node `http` with built-in crypto.
- Server routes: authenticated `GET /health`, `GET /vtt/events` (SSE),
  `POST /vtt/respond`, and `POST /ai/interpret` (proxy callback for Story 9.6).
  All require a bearer token and `X-Bridge-Protocol`; CORS allows only configured
  app origins. The token never appears in URLs, health output, logs, or SSE
  payloads. One GM browser owns the stream; a second receives HTTP 409/conflict.
  Commands carry unique request IDs, time out after 15 seconds by default, and
  resolve pending promises with clear offline/timeout statuses.
- Added `src/discord/bridge-client.js`: streaming `fetch` + SSE parsing with the
  Authorization header, mapped-user resolution via `resolveActingPlayer`, parser →
  resolver → adapter execution through `executeMessage`, serialized command queue,
  60-second request cache (duplicate request IDs never execute twice), normal
  `Store.commit` events (`commands`, `players`, plus result events), reconnect
  with backoff, conflict/auth/protocol/offline status handling, and no player-window
  instantiation.
- Wired `src/main.js`: shared settings store, GM-only bridge client + existing
  settings dialog connect/disconnect hooks and status, plus `players`/`commands`
  in the BroadcastChannel publish list so bridge-originated commands reach the
  existing player projection.
- Tests: `tests/discord-bridge.test.js` (9 tests) covers token/origin/protocol
  enforcement, AI proxy configured/unconfigured, offline GM, mapped execution and
  event commits, unmapped isolation, duplicate request caching, single-owner
  conflict, timeout, and server-restart reconnect.
- Browser smoke: 9/9 — GM dialog saves/connects, binds user, Connect status,
  player window has no bridge/button, a fake Discord `take torch` mutates GM state
  and command log, the existing player window receives the state, an unmapped
  user changes nothing, Disconnect releases the server owner, no console errors.
- `node --test`: 322 tests, 322 pass.
- Next: STORY 9.5 — Discord text bot.

### 2026-12-14 — STORY 9.5 Discord Text Bot

- Added the optional no-dependency Node companion under `tools/discord-bot/`:
  `config.js` (required token/channel allowlist, prefix, bridge host/port/token,
  allowed app origins, DMs, queue cap, derived intents; secrets never echoed),
  `discord-api.js` (Bot-auth REST send/reply/typing/gateway lookup, disabled
  mentions, 2000-char guard, safe chunking, 429 retry_after retries),
  `gateway.js` (built-in WebSocket heartbeat with ACK tracking, identify/resume,
  READY session tracking, dispatch, reconnect/backoff, fatal close handling),
  `bot.js` (self/bot/webhook/channel/prefix filtering, typing, mapped-user bridge
  calls, reply chunking, per-channel FIFO queue with cap), and `main.js`
  (startup, generated-once pairing token, bridge + gateway + bot wiring,
  SIGINT/SIGTERM shutdown).
- Added `npm run discord-bot` (no dependencies) and documented Discord developer
  setup, Message Content intent, channel allowlist, bridge pairing, DM option,
  app-origin override, and manual `!look`/`!take torch` checks in README.
- Security/ops: bot and pairing tokens are never logged except the generated
  pairing token shown once for first pairing; bridge authorization stays in
  headers; API errors avoid token values; allowlisted channels only; mention
  parsing disabled on replies; queue cap prevents command floods.
- Tests: `tests/discord-gateway.test.js` (18 tests, including startup smoke) covers config
  validation/redaction, REST replies/chunking/429/typing, fake-socket
  identify/heartbeat/ACK/resume/fatal close, message filtering, empty/overlong
  commands, bridge timeout/offline/failure replies, queue serialization/cap, and
  companion startup/shutdown with fake Discord transport.
- `node --test`: 340 tests, 340 pass.
- Live Discord connection was not exercised in this environment (no bot token);
  the manual checklist is in README. AI env settings + provider deliberately
  land in STORY 9.6 as its config task. Next: STORY 9.6 — optional AI
  interpretation.

### 2026-12-14 — STORY 9.6 Optional AI Interpretation

- Added `src/discord/ai-intent.js`: shared strict validator for action/clarify/unknown
  forms, allowlisted verbs only, no extra fields, bounded strings, 0–1 confidence,
  strict JSON parsing (no markdown fences), and conversion to the existing
  resolver command shape. Low-confidence action intents are not executed.
- Added `src/discord/ai-context.js`: hand-built bounded context with actor summary
  (name/class/race/level, HP, AAC, conditions, load/bracket, movement, inventory
  names), visible nearby objects, and the actor's own recent commands. Hidden
  notes/tokens, other players' sheets/inventories, GM notes, map source/data URLs,
  Discord IDs, credentials, and raw images are excluded; command IDs are redacted
  and the total context is capped.
- Added `tools/discord-bot/ai-provider.js`: dependency-free OpenAI-compatible
  chat-completions call, system prompt treating player text as untrusted data,
  no tools/function calling, strict shared validation, header-only API key,
  response-size cap, aborting timeout, disabled mode with no network, and
  per-user / per-channel / global sliding-window limits.
- Config adds `OSR_AI_URL`, `OSR_AI_KEY`, `OSR_AI_MODEL`, `OSR_AI_TIMEOUT_MS`;
  AI is enabled only when URL + key + model are all present. Startup logs only
  enabled/disabled and the model, never keys; bridge `hello` advertises
  `aiAvailable` only when a provider is configured.
- Settings adds explicit GM `aiEnabled` (default false), exposed as **Allow AI
  interpretation** in the Discord dialog and stored only in browser-local GM
  settings. It never enters session state/exports.
- Browser bridge flow: deterministic parser first; only `unknown-verb` triggers
  a bridge `/ai/interpret` call. The browser rebuilds the redacted context, sends
  it with authentication, re-validates the returned intent, resolves targets with
  the normal resolver, executes through the adapter, commits the same Store
  events, and caches the final response. Clarify/unknown, low confidence, AI
  errors/timeouts/rate limits, invalid intents, and disabled or unavailable AI
  fall back deterministically. Ambiguous/missing targets cannot be overridden by
  the model.
- Tests: `tests/discord-ai.test.js` (20 tests) covers intent shape/verb/confidence
  rejection, strict model JSON, prompt injection, context redaction/bounds,
  provider valid/clarify/unknown/invalid/timeout/rate-limit/response-size/disabled
  behavior, no IDs/key in prompts, real provider-through-bridge execution,
  deterministic-first, disabled/unavailable AI, clarifications, fallback,
  ambiguity, missing targets, duplicate request caching, and context privacy.
  `tests/discord-gateway.test.js` adds AI env validation (19 tests in that file).
- Browser smoke: 7/7 — AI opt-in defaults off, save/connect advertises availability,
  `!yank the torch` executes via AI and updates the existing player window, hidden
  notes/IDs/credentials are absent from prompts/context, AI-off fallback makes no
  provider call, no console errors.
- `node --test`: 361 tests, 361 pass.
- Live AI-provider check was not run in this environment (no API key); the
  provider is covered with an injected fake OpenAI-compatible endpoint. Next:
  STORY 9.7 — verification, documentation, and manual live pass.

### 2026-12-14 — STORY 9.7 Verification, Documentation, and Manual Live Pass

- T9.7.1: `node --test` — 361 tests, 361 pass, covering the original VTT suites
  plus Discord adapter, parser, mapping/settings, bridge, gateway/bot, and AI
  suites. No npm dependency was added; `package.json` has only the optional
  `discord-bot` script.
- T9.7.2: consolidated throwaway Playwright pass — 13/13. Covered GM settings
  defaults, recent-user and manual-ID mapping, write-only pairing token,
  connect/disconnect/reconnect, ownership release, player-window denial, a fake
  bridge command updating GM state/log and the existing player window, and an
  exported session free of pairing tokens, Discord IDs, bindings, recent users,
  and the AI opt-in. No console errors. Harness removed.
- T9.7.5: README now has the companion environment-variable table (including Node
  22+, channel allowlist, bridge, and AI options), expanded testing-file coverage,
  explicit offline/no-dependency behavior, security notes, AI opt-in, and a
  manual live-verification checklist.
- T9.7.6: implementation log updated; known limitations/decisions now call out
  token rotation when `OSR_BRIDGE_TOKEN` is unset, browser-local dedupe cache
  scope, the Node 22+ companion requirement, prefix-only/no-admin/no-hosted
  scope, deterministic-first AI with no tools/state access, and the manual live
  credential boundary.
- T9.7.3 (live Discord) and T9.7.4 (optional live AI provider) remain unchecked:
  no real bot token or provider key is available in this environment. The manual
  checklist is in README and in this document; all automated coverage uses fake
  transports. No real secrets were added to the repository.
