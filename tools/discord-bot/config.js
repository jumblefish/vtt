/* Environment validation for the optional Discord companion.

   Secrets come only from the environment. Error messages never include a token
   value, and the parsed config is the only place the token is held. */

import { DEFAULT_APP_ORIGINS } from "./bridge-server.js";

export class DiscordConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "DiscordConfigError";
  }
}

const INTENT = {
  GUILDS: 1 << 0,
  GUILD_MESSAGES: 1 << 9,
  DIRECT_MESSAGES: 1 << 12,
  MESSAGE_CONTENT: 1 << 15,
};

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function parseBoolean(value, fallback = false) {
  const text = clean(value).toLowerCase();
  if (!text) return fallback;
  if (["1", "true", "yes", "on"].includes(text)) return true;
  if (["0", "false", "no", "off"].includes(text)) return false;
  return fallback;
}

function parseChannels(value, errors) {
  const raw = clean(value);
  if (!raw) {
    errors.push("DISCORD_ALLOWED_CHANNELS is required (comma-separated channel IDs).");
    return [];
  }
  const out = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (!/^\d{1,32}$/.test(id)) {
      errors.push(`DISCORD_ALLOWED_CHANNELS contains an invalid channel ID: "${id.slice(0, 40)}".`);
      continue;
    }
    if (!out.includes(id)) out.push(id);
  }
  if (!out.length) errors.push("DISCORD_ALLOWED_CHANNELS must contain at least one numeric channel ID.");
  return out;
}

function parseOrigins(value, errors) {
  const raw = clean(value);
  const list = raw ? raw.split(",").map((entry) => entry.trim()).filter(Boolean) : [...DEFAULT_APP_ORIGINS];
  const out = [];
  for (const entry of list) {
    try {
      const url = new URL(entry);
      if (!/^https?:$/.test(url.protocol)) throw new Error("protocol");
      out.push(url.origin);
    } catch {
      errors.push(`OSR_APP_ORIGINS contains an invalid origin: "${entry.slice(0, 80)}".`);
    }
  }
  return out;
}

export function parseConfig(env = process.env) {
  const errors = [];
  const token = clean(env.DISCORD_BOT_TOKEN);
  if (!token) errors.push("DISCORD_BOT_TOKEN is required.");

  const allowedChannels = parseChannels(env.DISCORD_ALLOWED_CHANNELS, errors);
  const commandPrefix = clean(env.DISCORD_COMMAND_PREFIX) || "!";
  if (commandPrefix.length > 5 || /\s/.test(commandPrefix)) {
    errors.push("DISCORD_COMMAND_PREFIX must be 1–5 characters with no whitespace.");
  }

  const bridgePortRaw = clean(env.OSR_BRIDGE_PORT) || "8137";
  const bridgePort = Number(bridgePortRaw);
  if (!Number.isInteger(bridgePort) || bridgePort < 1 || bridgePort > 65535) {
    errors.push("OSR_BRIDGE_PORT must be an integer between 1 and 65535.");
  }
  const bridgeHost = clean(env.OSR_BRIDGE_HOST) || "127.0.0.1";
  const bridgeToken = clean(env.OSR_BRIDGE_TOKEN);
  const appOrigins = parseOrigins(env.OSR_APP_ORIGINS, errors);
  const allowDms = parseBoolean(env.DISCORD_ALLOW_DMS, false);

  const maxQueueRaw = clean(env.DISCORD_MAX_QUEUE) || "5";
  const maxQueuePerChannel = Number(maxQueueRaw);
  if (!Number.isInteger(maxQueuePerChannel) || maxQueuePerChannel < 1 || maxQueuePerChannel > 50) {
    errors.push("DISCORD_MAX_QUEUE must be an integer between 1 and 50.");
  }

  const aiUrl = clean(env.OSR_AI_URL);
  const aiKey = clean(env.OSR_AI_KEY);
  const aiModel = clean(env.OSR_AI_MODEL);
  const aiTimeoutRaw = clean(env.OSR_AI_TIMEOUT_MS) || "10000";
  const aiTimeoutMs = Number(aiTimeoutRaw);
  if (!Number.isInteger(aiTimeoutMs) || aiTimeoutMs < 1000 || aiTimeoutMs > 60000) {
    errors.push("OSR_AI_TIMEOUT_MS must be an integer between 1000 and 60000.");
  }
  if (aiUrl) {
    try {
      const url = new URL(aiUrl);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
        throw new Error("unsupported URL");
      }
      if (aiUrl.length > 500) throw new Error("too long");
    } catch {
      errors.push("OSR_AI_URL must be an http(s) URL without credentials.");
    }
  }
  if (aiKey && aiKey.length > 2000) errors.push("OSR_AI_KEY is too long.");
  if (aiModel && aiModel.length > 120) errors.push("OSR_AI_MODEL is too long.");
  const ai = aiUrl && aiKey && aiModel
    ? { url: aiUrl, key: aiKey, model: aiModel, timeoutMs: aiTimeoutMs }
    : null;

  if (errors.length) throw new DiscordConfigError(errors.join(" "));

  const intents = INTENT.GUILDS | INTENT.GUILD_MESSAGES | INTENT.MESSAGE_CONTENT
    | (allowDms ? INTENT.DIRECT_MESSAGES : 0);

  return {
    token,
    allowedChannels,
    allowedChannelSet: new Set(allowedChannels),
    commandPrefix,
    bridgeHost,
    bridgePort,
    bridgeToken,
    appOrigins,
    allowDms,
    intents,
    maxQueuePerChannel,
    ai,
  };
}

export const DISCORD_INTENTS = INTENT;

export function usageText() {
  return `OSR Remote VTT — optional Discord companion

Usage: node tools/discord-bot/main.js

Required environment:
  DISCORD_BOT_TOKEN          Discord bot token (never commit or log it)
  DISCORD_ALLOWED_CHANNELS   Comma-separated channel IDs; the bot ignores all others

Optional environment:
  DISCORD_COMMAND_PREFIX     Prefix for commands (default: !)
  DISCORD_ALLOW_DMS          true to also accept DMs (MESSAGE_CONTENT + DIRECT_MESSAGES intents)
  DISCORD_MAX_QUEUE          Per-channel FIFO command cap (default: 5)
  OSR_BRIDGE_HOST            Bridge bind address (default: 127.0.0.1)
  OSR_BRIDGE_PORT            Bridge port (default: 8137)
  OSR_BRIDGE_TOKEN           Pairing token; generated and shown once if absent
  OSR_APP_ORIGINS            Comma-separated allowed browser origins
                             (default: http://127.0.0.1:8123, http://localhost:8123)
  OSR_AI_URL                 OpenAI-compatible chat-completions endpoint
  OSR_AI_KEY                 AI provider API key (never commit or print it)
  OSR_AI_MODEL               AI model name
  OSR_AI_TIMEOUT_MS          AI request timeout in ms (default: 10000)
                             The three OSR_AI_URL/KEY/MODEL values are all required;
                             otherwise AI interpretation is disabled.

The bot requires Node 22+ (global WebSocket/fetch), plus the GM browser window
connected to the bridge. No npm packages are used.`;
}
