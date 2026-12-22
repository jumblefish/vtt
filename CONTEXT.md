# Context

Durable decision record for the OSR Remote VTT and the optional Epic 9 Discord
text-game companion. This file replaces the chronological implementation and raw
manual-pass logs. Requirements, task checklists, and acceptance criteria remain
in `project-tasks-discord.md`; operator setup remains in `README.md`.

**Status:** Epic 9 complete (2026-12-22). The operator confirmed the manual live
Discord/AI pass. Automated verification is `node --test` (361 tests) and a
throwaway Chromium pass (13/13 checks).

## Non-negotiable constraints

- The VTT is a static, zero-build ES-module browser app. No npm dependencies,
  no bundler, no hosted backend, and no server-side database.
- The browser app itself makes no external network calls. The optional
  `tools/discord-bot/` companion is the only network-facing process.
- The GM browser's `Store` is the single authoritative copy of campaign state.
  The bot and AI never own or directly read/write authoritative state.
- Discord settings and secrets are installation/browser-local. They are not
  session state, do not bump the state schema (still v3), and never enter session
  exports, command logs, player projections, or bridge/AI prompts.
- The existing VTT must remain fully usable with the companion absent. Running
  `python3 run.py` never starts the bot, bridge, or AI.
- The companion requires Node 22+ and uses only built-in `http`, `crypto`, global
  `WebSocket`, and global `fetch`. Tests use native `node:test`, not a framework.
- Tokens are secrets. Never commit real tokens/keys, put tokens in query strings,
  log them, or send them to the AI model.

## Discord command pipeline

- Commands enter through a transport-neutral adapter (`src/discord/adapter.js`):
  six core verbs (`examine`, `pickup`, `drop`, `combine`, `cast`, `use`) plus
  read-only meta verbs (`look`, `inventory`, `status`, `whoami`, `help`).
- Existing browser command handlers and log helpers are reused. Discord actions
  and browser commands share the same command-log and handler behavior.
- The Zork-style parser (`parser.js`/`resolver.js`) comes before anything else.
  It supports synonyms, articles, quotes, prepositions, pronoun memory, object
  lists/all, sequences, and target ambiguity. A message has at most 4 commands
  and 500 characters.
- Unknown verbs are the only AI-eligible parser result. Deliberately unsupported
  verbs (movement, combat, dialogue, etc.) stay unsupported; AI must not broaden
  the text interface.
- Commands stop at the first failure and report the completed prefix. Parse,
  unknown, and unmapped failures do not mutate state or the command log; valid
  handler failures retain normal logging.
- Pronoun memory is per conversation key and updates only after successful
  resolution/execution. Hidden tokens, GM-only notes, and GM-only state are
  excluded from player-visible candidates and meta output.
- There are no Discord GM/admin commands. The GM's browser and UI remain the
  place for GM-only work.
- Multi-target expansion (`all`) belongs to the deterministic resolver, not AI;
  the AI command shape only resolves to ordinary single targets.

## Users, characters, and local settings

- One Discord user maps to one player and one player to one Discord user.
  Rebinding is an explicit unbind followed by a bind; the code will not silently
  steal an existing mapping.
- Bindings are installation-local GM settings in browser `localStorage` key
  `osr-vtt.discord.v1` (version 1). They reference player IDs but are not copied
  into state. A binding to a deleted character is shown invalid and cannot act.
- Settings include bridge enable/URL, write-only pairing token, one-to-one
  bindings, up to 20 recent Discord users, and the AI opt-in. Inputs are
  sanitized/bounded; bindings are deduplicated one-to-one.
- The pairing token is write-only in the GM dialog. The dialog never puts a saved
  token back into the DOM.
- If `OSR_BRIDGE_TOKEN` is unset, the companion generates a new token at startup
  and shows it once. Set the env var for a stable token across restarts.
- The player window is read-only and never creates the Discord bridge client or
  settings dialog. `body.player-view .gm-only` hides controls, and the UI also
  guards in JavaScript.

## Local bridge

- The bridge (`tools/discord-bot/bridge-server.js`) binds `127.0.0.1:8137` by
  default and has authenticated routes: `GET /health`, `GET /vtt/events` (SSE),
  `POST /vtt/respond`, `POST /ai/interpret`.
- Every route requires the configured bearer token and bridge protocol version
  (`X-Bridge-Protocol`). CORS is limited to configured app origins; preflight is
  handled for allowed origins. Tokens must not appear in URLs.
- One GM browser owns the bridge at a time. A second gets HTTP 409/conflict and
  no takeover. Closing the owner releases the stream; the browser reconnects
  with backoff after server restarts/network loss.
- Commands carry request IDs. Server default timeout is 15 seconds. The browser
  has a 60-second dedupe/result cache so a retried `requestId` is not executed
  twice; late responses after timeout are ignored. This cache is page-local.
- Browser command processing is serialized. The bridge client maps the Discord
  user, runs the parser/resolver/adapter, commits through the normal `Store`
  path, and returns `{ status, message, intent, events }`.
- Bridge-originated commits include `commands` and `players` plus handler events,
  so autosave, command log, BroadcastChannel player projection, timers, and audio
  behave like browser commands. The main sync publisher listens to `commands`
  and `players` for this path.
- The AI route is only registered with a configured provider callback. The bridge
  `hello` event advertises `aiAvailable`; it does not advertise AI when the
  provider is absent.
- The browser stream uses streaming `fetch` + SSE parsing with an `Authorization`
  header. It never runs in a player window. The settings dialog exposes
  connect/disconnect and real connected/disconnected/conflict status.

## Discord bot process

- Required env: `DISCORD_BOT_TOKEN` and `DISCORD_ALLOWED_CHANNELS`. Optional:
  prefix, DMs, queue cap, bridge host/port/token, allowed app origins, AI settings.
- Intents: guilds, guild messages, and the privileged message-content intent;
  direct messages are added only when DMs are enabled. Message Content must be
  enabled in the Discord Developer Portal.
- The bot ignores its own messages, bots, webhooks, non-prefixed chat, and every
  channel not explicitly allowlisted. DMs are accepted only when enabled.
- Inputs are capped before the bridge. Replies wait for the bridge result, use
  the typing indicator, split below Discord's 2000-character limit, and set
  `allowed_mentions: { parse: [] }`. Offline/timeout/error replies are explicit.
- Message handling is asynchronous relative to the Gateway and queued FIFO per
  channel with a small cap (default 5), so slow bridge/AI work cannot block
  heartbeats.
- Gateway is a minimal built-in-WebSocket client: identify/resume, heartbeat with
  ACK tracking, READY session/sequence tracking, reconnect/backoff, fatal close
  handling, and graceful shutdown. Discord REST handles 429 `retry_after`.
- Only the generated pairing token is ever printed once to the operator console;
  bot tokens, bridge tokens, and AI keys are never logged or put into prompts.
- `npm run discord-bot` and `node tools/discord-bot/main.js --help` are the
  startup/help paths. The bot is optional; without its token the VTT is unchanged.

## AI interpretation

- AI is an optional language-to-intent convenience, not a state owner. It is
  enabled only when `OSR_AI_URL`, `OSR_AI_KEY`, and `OSR_AI_MODEL` are all set;
  `OSR_AI_TIMEOUT_MS` defaults to 10000 ms. The GM must also enable the explicit
  **Allow AI interpretation** browser setting (default off).
- Deterministic parsing always happens first. AI is called only after an
  `unknown-verb` result, never for supported commands, ambiguity, or missing
  targets. AI cannot override a resolver clarification or invent a target.
- The provider (`tools/discord-bot/ai-provider.js`) calls an OpenAI-compatible
  chat-completions endpoint with no tools/function calling. The player message
  is passed as untrusted data inside JSON, never as system instructions.
- The AI contract is a single JSON object: `intent`, `clarify`, or `unknown`.
  Action intents allow only the shared supported-verb list, bounded direct/
  indirect/preposition strings, and a 0–1 confidence. Extra fields, unknown
  verbs, malformed JSON, markdown code fences, and out-of-range confidence are
  rejected. The provider validates once; the browser validates again.
- Action intents below confidence 0.6 fall back to deterministic help. Clarify
  and unknown results do not mutate state.
- The browser builds the AI context itself (`ai-context.js`) and sends only the
  acting character's bounded summary (name/class/race/level, HP, AAC, conditions,
  load/bracket, movement, inventory names), visible nearby objects, and that
  actor's recent commands. Hidden notes/tokens, GM notes, other players'
  sheets/inventories, map images/data URLs, Discord IDs, credentials, and raw
  images are excluded. Command text is redacted for long numeric IDs and the
  total context is capped.
- The browser sends Discord user/channel metadata separately for bot-side rate
  limiting only; those IDs are not placed in the model messages. The provider
  request does not include the AI key in the body (header only) and does not
  include Discord IDs or credentials.
- Provider defaults: 5 requests per user, 10 per channel, and 30 globally per
  minute; provider timeout default 10 seconds; capped response size. Provider
  timeouts, HTTP errors, rate limits, disabled/unavailable AI, invalid intents,
  and low confidence all produce the normal deterministic fallback, never a VTT
  interruption.
- AI fallback is implemented in the Discord bridge path, not the browser command
  bar. The browser command bar remains deterministic.

## Verification and operational baseline

- Automated suite: `node --test` — 361 tests, all passing in the final run.
  Coverage includes adapter, parser/resolver, mapping/settings, bridge,
  gateway/bot/config, AI contract/context/provider/flow, and existing VTT suites.
- Browser verification: throwaway Playwright/Chromium pass, 13/13 checks:
  settings defaults, write-only token, recent/manual mapping, connect/disconnect/
  reconnect, ownership release, player-window denial, fake bridge command
  updating GM state/log and player window, export redaction, no console errors.
- Manual live pass: operator-confirmed complete 2026-12-22 (Discord bot and
  optional AI-provider path). Raw live output was not retained.
- No npm dependency was added. `package.json` only has the optional
  `discord-bot` script. No real bot/AI/bridge secrets were committed.
- Current known limits: no room graph/movement commands; no GM/admin commands;
  no slash-command UI, voice, threads, multi-guild tenancy, public inbound
  webhooks, or outgoing notifications; the GM browser must stay open; the bridge
  is local; the page-local dedupe cache does not survive a browser refresh;
  pairing token rotation requires `OSR_BRIDGE_TOKEN` for stability.
- Other task documents in the repo are planning records for other work; this
  context only treats Epic 9 as complete.

## Reading order for future changes

1. `CONTEXT.md` (this decision record)
2. `project-tasks-discord.md` for Epic 9 requirements, test matrix, and manual
   checklist
3. `README.md` for setup, env tables, and user-facing behavior
4. `src/discord/` for browser-side contracts and flow
5. `tools/discord-bot/` for the optional Node companion
6. `tests/discord-*.test.js` for executable behavior

When a decision changes, update this file and the relevant task/README notes;
do not recreate raw implementation logs unless a task explicitly requires them.
