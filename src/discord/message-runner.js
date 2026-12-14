/* Execute a full text-game message: parse → resolve → adapter, in order.

   A message may contain up to four commands and object lists. Commands run
   sequentially against live state and stop at the first failure, reporting the
   completed prefix. Pronoun targets are remembered per conversation key only
   after a successful command. */

import { executeIntent } from "./adapter.js";
import { createConversationMemory } from "./conversation.js";
import { parseMessage } from "./parser.js";
import { resolveCommand } from "./resolver.js";

const defaultMemory = createConversationMemory();

export function executeMessage(state, text, {
  actingPlayerId = null,
  source = null,
  requestId = null,
  memory = defaultMemory,
  conversationKey = null,
} = {}) {
  const player = (state?.players ?? []).find((candidate) => candidate.id === actingPlayerId);
  if (!player) {
    return {
      ok: false,
      status: "unmapped",
      message: "No character is linked to this Discord user. Ask the GM to link your character.",
      results: [],
      commands: [],
      events: [],
      aiEligible: false,
    };
  }

  const key = conversationKey ?? actingPlayerId;
  const parsed = parseMessage(text);
  if (!parsed.ok) {
    return {
      ok: false,
      status: parsed.status,
      message: parsed.message,
      results: [],
      commands: [],
      events: [],
      aiEligible: Boolean(parsed.aiEligible),
    };
  }

  const results = [];
  let failed = null;

  for (const command of parsed.commands) {
    if (!command.ok) {
      const failure = {
        ok: false,
        status: command.status,
        message: command.message,
        aiEligible: Boolean(command.aiEligible),
        command,
      };
      results.push(failure);
      failed = failure;
      break;
    }

    const resolved = resolveCommand(state, command, {
      actingPlayerId,
      memory,
      conversationKey: key,
    });
    if (!resolved.ok) {
      const failure = {
        ...resolved,
        aiEligible: false,
        command,
      };
      results.push(failure);
      failed = failure;
      break;
    }

    let commandFailed = false;
    for (const intent of resolved.intents) {
      const outcome = executeIntent(state, intent, {
        actingPlayerId,
        source,
        requestId,
      });
      const record = { ...outcome, intent, command };
      results.push(record);
      if (!outcome.ok) {
        failed = record;
        commandFailed = true;
        break;
      }
      if (memory && (intent.direct || intent.indirect)) {
        memory.remember(key, {
          direct: intent.direct,
          indirect: intent.indirect,
        });
      }
    }
    if (commandFailed) break;
  }

  const ok = !failed;
  const status = ok ? "ok" : (failed.status ?? "failed");
  const events = [...new Set(results.flatMap((entry) => entry.events ?? []))];
  const message = results.map((entry) => entry.message).filter(Boolean).join("\n\n");
  return {
    ok,
    status,
    message,
    results,
    commands: parsed.commands,
    events,
    intent: results.at(-1)?.intent ?? null,
    aiEligible: results.length === 1 && results[0].status === "unknown-verb",
    source,
    requestId,
  };
}
