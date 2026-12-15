/* Shared AI intent contract and validator.

   The model is untrusted input: it may only return one of three small JSON
   forms. Unknown verbs, extra keys, malformed values, oversized strings, and
   out-of-range confidence are rejected before anything can be resolved or
   executed. The browser validates again after the bridge/provider hop. */

import { ALLOWED_VERBS } from "./adapter.js";
import { META_VERBS } from "./meta-commands.js";

export const AI_INTENT_VERSION = 1;
export const AI_INTENT_TYPES = ["intent", "clarify", "unknown"];
export const AI_ALLOWED_VERBS = [...ALLOWED_VERBS];
export const AI_MIN_CONFIDENCE = 0.6;
export const AI_MAX_MESSAGE_CHARS = 300;
export const AI_MAX_TARGET_CHARS = 160;
export const AI_MAX_RESPONSE_CHARS = 16_000;

const ACTION_KEYS = new Set(["type", "version", "verb", "direct", "indirect", "preposition", "confidence"]);
const MESSAGE_KEYS = new Set(["type", "version", "message", "confidence"]);
const PREPOSITIONS = new Set(["with", "on"]);

function failure(error) {
  return { ok: false, error };
}

function validateConfidence(value, required) {
  if (value === undefined || value === null) {
    return required ? failure("An intent confidence between 0 and 1 is required.") : { ok: true, value: undefined };
  }
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    return failure("Intent confidence must be a number between 0 and 1.");
  }
  return { ok: true, value };
}

function validateText(value, { max, required = false, allowNewlines = false }) {
  if (value === undefined || value === null) {
    if (required) return failure("A message is required.");
    return { ok: true, value: "" };
  }
  if (typeof value !== "string") return failure("Text values must be strings.");
  if (value.length > max) return failure(`Text values may not exceed ${max} characters.`);
  const trimmed = value.trim();
  if (required && !trimmed) return failure("A message is required.");
  if (!allowNewlines && /[\r\n\t]/.test(trimmed)) return failure("Text values may not contain line breaks or tabs.");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(trimmed)) {
    return failure("Text values contain invalid control characters.");
  }
  return { ok: true, value: trimmed };
}

function hasOnlyKeys(raw, allowed) {
  return Object.keys(raw).every((key) => allowed.has(key));
}

function validateIntentShape(raw) {
  if (!hasOnlyKeys(raw, ACTION_KEYS)) return failure("The AI intent contains an unsupported field.");
  const verbRaw = typeof raw.verb === "string" ? raw.verb.trim().toLowerCase() : "";
  if (!verbRaw) return failure("The AI intent is missing a verb.");
  if (!AI_ALLOWED_VERBS.includes(verbRaw)) return failure("The AI intent uses a verb outside the text interface.");
  if (raw.version !== undefined && raw.version !== AI_INTENT_VERSION) {
    return failure("The AI intent version is not supported.");
  }
  const direct = validateText(raw.direct, { max: AI_MAX_TARGET_CHARS });
  if (!direct.ok) return direct;
  const indirect = validateText(raw.indirect, { max: AI_MAX_TARGET_CHARS });
  if (!indirect.ok) return indirect;
  let preposition = null;
  if (raw.preposition !== undefined && raw.preposition !== null && raw.preposition !== "") {
    if (typeof raw.preposition !== "string") return failure("The AI intent preposition must be text.");
    preposition = raw.preposition.trim().toLowerCase();
    if (!PREPOSITIONS.has(preposition)) return failure("The AI intent preposition is not supported.");
  }
  const confidence = validateConfidence(raw.confidence, true);
  if (!confidence.ok) return confidence;
  return {
    ok: true,
    intent: {
      version: AI_INTENT_VERSION,
      type: "intent",
      verb: verbRaw,
      direct: direct.value || null,
      indirect: indirect.value || null,
      preposition,
      confidence: confidence.value,
    },
  };
}

function validateMessageShape(raw, type) {
  if (!hasOnlyKeys(raw, MESSAGE_KEYS)) return failure("The AI response contains an unsupported field.");
  if (raw.version !== undefined && raw.version !== AI_INTENT_VERSION) {
    return failure("The AI response version is not supported.");
  }
  const message = validateText(raw.message, {
    max: AI_MAX_MESSAGE_CHARS,
    required: type === "clarify",
    allowNewlines: true,
  });
  if (!message.ok) return message;
  const confidence = validateConfidence(raw.confidence, false);
  if (!confidence.ok) return confidence;
  const intent = { version: AI_INTENT_VERSION, type, message: message.value };
  if (confidence.value !== undefined) intent.confidence = confidence.value;
  return { ok: true, intent };
}

/** Validate an already-parsed model/object response. */
export function validateAiIntent(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return failure("The AI response must be a single JSON object.");
  }
  const type = typeof raw.type === "string" ? raw.type.trim().toLowerCase() : "";
  if (type === "intent") return validateIntentShape(raw);
  if (type === "clarify" || type === "unknown") return validateMessageShape(raw, type);
  if (!type && Object.prototype.hasOwnProperty.call(raw, "verb")) {
    const action = validateIntentShape(raw);
    if (!action.ok) return action;
    return {
      ok: true,
      intent: { ...action.intent, type: "intent" },
    };
  }
  return failure("The AI response type must be intent, clarify, or unknown.");
}

/** Parse a model's text response strictly: no markdown fences, only one object. */
export function parseAiIntentJson(text) {
  if (typeof text !== "string") return failure("The AI response was not text.");
  const trimmed = text.trim();
  if (!trimmed) return failure("The AI response was empty.");
  if (trimmed.length > AI_MAX_RESPONSE_CHARS) return failure("The AI response was too large.");
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return failure("The AI response was not valid JSON.");
  }
  return validateAiIntent(parsed);
}

/** Convert a validated action intent into the parser command shape. */
export function aiIntentToCommand(intent) {
  if (!intent || intent.type !== "intent") return null;
  const verb = intent.verb;
  return {
    ok: true,
    verb,
    raw: "",
    verbPhrase: verb,
    directs: intent.direct ? [intent.direct] : [],
    indirect: intent.indirect || null,
    directAll: false,
    preposition: intent.preposition ?? null,
    meta: META_VERBS.includes(verb),
    aiEligible: false,
  };
}
