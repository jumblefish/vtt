/* Zork-style text parser.

   parseMessage() turns one Discord message into up to four command records.
   Each record keeps unresolved object phrases; resolver.js matches them against
   the acting player's inventory and visible surroundings. Nothing here reads or
   mutates state, so the grammar can be reused by the browser command bar later.

   Error categories:
     unknown-verb      natural language the parser cannot map (AI-eligible)
     unsupported-verb  classic verbs intentionally outside the text-map scope
     missing-target    a known verb is missing a required object
     parse / too-long / too-many-commands
*/

import {
  AVAILABLE_HINT,
  OBJECT_LIST_SEPARATOR,
  PREPOSITIONS,
  UNSUPPORTED_HINTS,
  UNSUPPORTED_VERBS,
  VERB_PHRASES,
} from "./lexicon.js";

export const MAX_TEXT_LENGTH = 500;
export const MAX_COMMANDS = 4;
export const MAX_TARGET_LENGTH = 160;

function topError(status, message, raw = "") {
  return { ok: false, status, message, commands: [], aiEligible: false, raw };
}

function cleanControl(text) {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\r\n?/g, "\n");
}

function normalizeSpaces(text) {
  return text.replace(/\s+/g, " ").trim();
}

/** Split a normalized command line on ; . or the word "then" outside quotes. */
export function splitCommands(text) {
  const parts = [];
  let buf = "";
  let quoted = false;
  const push = () => {
    const value = buf.trim();
    if (value) parts.push(value);
    buf = "";
  };
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '"') {
      quoted = !quoted;
      buf += ch;
      continue;
    }
    if (!quoted) {
      if (ch === ";") {
        push();
        continue;
      }
      if (ch === ".") {
        const before = text[index - 1] ?? "";
        const after = text[index + 1] ?? "";
        if (/[0-9]/.test(before) && /[0-9]/.test(after)) {
          buf += ch;
          continue;
        }
        push();
        continue;
      }
      if (/\s/.test(ch)) {
        const rest = text.slice(index + 1);
        if (/^then(?=\s|$)/i.test(rest)) {
          push();
          index += 4; // skip the four letters of "then"; the loop skips the next char
          continue;
        }
      }
    }
    buf += ch;
  }
  push();
  return parts;
}

/** Simple tokenizer kept for tooling/tests: quoted phrases stay one token. */
export function tokenize(text) {
  const source = normalizeSpaces(cleanControl(String(text ?? "")));
  const tokens = [];
  let buf = "";
  let quoted = false;
  const push = () => {
    if (buf.trim()) tokens.push(buf.trim());
    buf = "";
  };
  for (const ch of source) {
    if (ch === '"') {
      if (quoted) {
        if (buf.trim()) tokens.push(buf.trim());
        buf = "";
        quoted = false;
      } else {
        push();
        quoted = true;
      }
      continue;
    }
    if (!quoted && /\s/.test(ch)) {
      push();
      continue;
    }
    if (!quoted && [";", ".", "?"].includes(ch)) {
      push();
      tokens.push(ch);
      continue;
    }
    buf += ch;
  }
  push();
  return tokens;
}

function stripArticles(value) {
  let text = value;
  let previous;
  do {
    previous = text;
    text = text.replace(/^(?:the|a|an|my|your)\s+/i, "");
  } while (text !== previous);
  return text;
}

function cleanObject(value) {
  let text = String(value ?? "").trim();
  if (!text) return "";
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1).trim();
  }
  return stripArticles(text).replace(/\s+/g, " ").trim();
}

/** Split on the first word/symbol separator outside double quotes. */
function splitAtFirst(text, separators) {
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    for (const separator of separators) {
      if (separator === "+") {
        if (ch === "+") {
          return [text.slice(0, index).trim(), text.slice(index + 1).trim()];
        }
        continue;
      }
      if (index > 0 && !/\s/.test(text[index - 1])) continue;
      if (text.slice(index, index + separator.length).toLowerCase() !== separator) continue;
      const after = text[index + separator.length] ?? "";
      if (after && !/\s/.test(after)) continue;
      return [
        text.slice(0, index).trim(),
        text.slice(index + separator.length).trim(),
      ];
    }
  }
  return null;
}

/** Split an object list on "and" outside double quotes. */
function splitObjectList(text) {
  const parts = [];
  let buf = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '"') {
      quoted = !quoted;
      buf += ch;
      continue;
    }
    if (!quoted) {
      const rest = text.slice(index);
      const before = text[index - 1] ?? "";
      if (
        (index === 0 || /\s/.test(before))
        && rest.toLowerCase().startsWith(OBJECT_LIST_SEPARATOR)
        && (!rest[OBJECT_LIST_SEPARATOR.length] || /\s/.test(rest[OBJECT_LIST_SEPARATOR.length]))
      ) {
        parts.push(buf.trim());
        buf = "";
        index += OBJECT_LIST_SEPARATOR.length - 1;
        continue;
      }
    }
    buf += ch;
  }
  parts.push(buf.trim());
  return parts.filter(Boolean);
}

function findVerbPhrase(lower) {
  return VERB_PHRASES.find(({ phrase, exactOnly }) => {
    if (exactOnly) return lower === phrase;
    return lower === phrase || lower.startsWith(`${phrase} `);
  }) ?? null;
}

function commandFailure(segment, status, message, { verb = null, aiEligible = false } = {}) {
  return {
    ok: false,
    status,
    message,
    verb,
    raw: segment,
    directs: [],
    indirect: null,
    directAll: false,
    preposition: null,
    meta: false,
    aiEligible,
  };
}

function cleanTargetsOrError(segment, verb, values) {
  const cleaned = values.map(cleanObject);
  if (!cleaned.length || cleaned.some((value) => !value)) {
    return {
      error: commandFailure(segment, "missing-target", `What do you want to ${verb}?`, { verb }),
    };
  }
  if (cleaned.some((value) => value.length > MAX_TARGET_LENGTH)) {
    return {
      error: commandFailure(segment, "parse", `An object name is longer than ${MAX_TARGET_LENGTH} characters.`, { verb }),
    };
  }
  return { cleaned };
}

function parseSegment(segment) {
  let working = segment.trim();
  if (working !== "?" && working !== "!") working = working.replace(/[?!]+$/, "").trim();
  if (!working || working === "!") {
    return commandFailure(segment, "parse", "Type a command, e.g. take torch.");
  }
  const lower = working.toLowerCase();
  const phrase = findVerbPhrase(lower);
  if (!phrase) {
    const first = lower.split(/\s+/)[0];
    if (UNSUPPORTED_VERBS.has(first)) {
      const hint = UNSUPPORTED_HINTS[first] ? `${UNSUPPORTED_HINTS[first]} ` : "";
      return commandFailure(
        segment,
        "unsupported-verb",
        `"${first}" is not available in the text interface. ${hint}${AVAILABLE_HINT}`,
        { verb: first },
      );
    }
    return commandFailure(
      segment,
      "unknown-verb",
      `I don't know how to "${first}". Try "help" to see available commands.`,
      { verb: first, aiEligible: true },
    );
  }

  const verb = phrase.verb;
  const remainder = working.slice(phrase.phrase.length).trim();
  const lowerRemainder = remainder.toLowerCase();

  /* Meta commands have no object phrases. */
  if (verb === "look") {
    if (!remainder || lowerRemainder === "around") {
      return {
        ok: true, verb, raw: segment, verbPhrase: phrase.phrase, directs: [], indirect: null,
        directAll: false, preposition: null, meta: true, aiEligible: false,
      };
    }
    return commandFailure(segment, "parse", '"look" can be used alone or as "look at <thing>".', { verb });
  }
  if (["inventory", "status", "whoami", "help"].includes(verb)) {
    if (remainder) return commandFailure(segment, "parse", `"${verb}" takes no arguments.`, { verb });
    return {
      ok: true, verb, raw: segment, verbPhrase: phrase.phrase, directs: [], indirect: null,
      directAll: false, preposition: null, meta: true, aiEligible: false,
    };
  }

  if (!remainder) {
    const question = verb === "combine" ? "Combine what with what?" : `What do you want to ${verb}?`;
    return commandFailure(segment, "missing-target", question, { verb });
  }

  /* Reordered classic forms. */
  if (phrase.phrase === "unlock") {
    const parts = splitAtFirst(remainder, ["with"]);
    if (!parts || !parts[0] || !parts[1]) {
      return commandFailure(segment, "missing-target", "Unlock what with what?", { verb });
    }
    const targets = cleanTargetsOrError(segment, "use", [parts[1], parts[0]]);
    if (targets.error) return targets.error;
    return {
      ok: true,
      verb: "use",
      raw: segment,
      verbPhrase: phrase.phrase,
      directs: [targets.cleaned[0]],
      indirect: targets.cleaned[1],
      directAll: false,
      preposition: "on",
      meta: false,
      aiEligible: false,
    };
  }
  if (phrase.phrase === "light") {
    const targets = cleanTargetsOrError(segment, "use", [remainder]);
    if (targets.error) return targets.error;
    return {
      ok: true, verb: "use", raw: segment, verbPhrase: phrase.phrase,
      directs: [targets.cleaned[0]], indirect: null, directAll: false,
      preposition: null, meta: false, aiEligible: false,
    };
  }

  if (verb === "combine") {
    const parts = splitAtFirst(remainder, ["with", "and", "+"]);
    if (!parts || !parts[0] || !parts[1]) {
      return commandFailure(segment, "missing-target", "Combine what with what?", { verb });
    }
    const targets = cleanTargetsOrError(segment, verb, [parts[0], parts[1]]);
    if (targets.error) return targets.error;
    return {
      ok: true, verb, raw: segment, verbPhrase: phrase.phrase,
      directs: [targets.cleaned[0]], indirect: targets.cleaned[1],
      directAll: false, preposition: "with", meta: false, aiEligible: false,
    };
  }

  if (verb === "use") {
    const parts = splitAtFirst(remainder, ["on", "with", "to", "in", "at"]);
    if (parts) {
      if (!parts[0] || !parts[1]) {
        return commandFailure(segment, "missing-target", "Use what on what?", { verb });
      }
      const targets = cleanTargetsOrError(segment, verb, [parts[0], parts[1]]);
      if (targets.error) return targets.error;
      return {
        ok: true, verb, raw: segment, verbPhrase: phrase.phrase,
        directs: [targets.cleaned[0]], indirect: targets.cleaned[1],
        directAll: false, preposition: "on", meta: false, aiEligible: false,
      };
    }
    const targets = cleanTargetsOrError(segment, verb, [remainder]);
    if (targets.error) return targets.error;
    return {
      ok: true, verb, raw: segment, verbPhrase: phrase.phrase,
      directs: [targets.cleaned[0]], indirect: null,
      directAll: false, preposition: null, meta: false, aiEligible: false,
    };
  }

  if (verb === "cast") {
    const targets = cleanTargetsOrError(segment, verb, [remainder]);
    if (targets.error) return targets.error;
    return {
      ok: true, verb, raw: segment, verbPhrase: phrase.phrase,
      directs: [targets.cleaned[0]], indirect: null,
      directAll: false, preposition: null, meta: false, aiEligible: false,
    };
  }

  /* examine / pickup / drop take object phrases, lists, and "all" for take/drop. */
  let objectText = remainder;
  if (phrase.phrase === "put" && verb === "drop") {
    objectText = objectText.replace(/\s+down$/i, "").trim();
    if (!objectText) return commandFailure(segment, "missing-target", "Drop what?", { verb });
  }
  if (objectText.toLowerCase() === "all") {
    if (verb !== "pickup" && verb !== "drop") {
      return commandFailure(segment, "parse", `"all" is only supported for take/drop.`, { verb });
    }
    return {
      ok: true, verb, raw: segment, verbPhrase: phrase.phrase, directs: [],
      indirect: null, directAll: true, preposition: null, meta: false, aiEligible: false,
    };
  }
  const list = splitObjectList(objectText);
  const targets = cleanTargetsOrError(segment, verb, list);
  if (targets.error) return targets.error;
  return {
    ok: true, verb, raw: segment, verbPhrase: phrase.phrase, directs: targets.cleaned,
    indirect: null, directAll: false, preposition: null, meta: false, aiEligible: false,
  };
}

/**
 * Parse a message into command records. Message-level failures (too long, too
 * many commands, empty) return ok:false; per-command failures are records with
 * ok:false so a runner can execute the prefix and stop at the first failure.
 */
export function parseMessage(raw) {
  if (typeof raw !== "string") return topError("parse", "The command must be text.");
  const text = cleanControl(raw);
  if (text.length > MAX_TEXT_LENGTH) {
    return topError("too-long", `That message is too long (${MAX_TEXT_LENGTH} characters maximum).`, raw);
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return topError("parse", "The message contains invalid control characters.", raw);
  }
  const normalized = normalizeSpaces(text);
  if (!normalized) return topError("parse", "Type a command, e.g. take torch.", raw);
  const segments = splitCommands(normalized);
  if (!segments.length) return topError("parse", "Type a command, e.g. take torch.", raw);
  if (segments.length > MAX_COMMANDS) {
    return topError("too-many-commands", `At most ${MAX_COMMANDS} commands can be sent at once.`, raw);
  }
  return {
    ok: true,
    status: "ok",
    raw: normalized,
    commands: segments.map(parseSegment),
  };
}

export { PREPOSITIONS };
