/* Minimal Discord REST helpers (native fetch; no discord.js).

   Only message sending, typing, and gateway discovery are needed by the text
   bot. Rate limits are retried once or twice using retry_after; tokens stay in
   the Authorization header and are never logged or included in errors. */

export const DISCORD_API_BASE = "https://discord.com/api/v10";
export const MESSAGE_LIMIT = 2000;
export const CHUNK_LIMIT = 1900;

export class DiscordApiError extends Error {
  constructor(message, { status = 0, code = null, retryAfter = null } = {}) {
    super(message);
    this.name = "DiscordApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/** Split long replies on newline/space boundaries, never exceeding limit. */
export function splitMessage(text, limit = CHUNK_LIMIT) {
  const source = String(text ?? "");
  if (!source) return [];
  const max = Math.max(1, Math.min(MESSAGE_LIMIT, Math.floor(limit) || CHUNK_LIMIT));
  if (source.length <= max) return [source];
  const chunks = [];
  let remaining = source;
  while (remaining.length > max) {
    const candidate = remaining.slice(0, max);
    let cut = Math.max(candidate.lastIndexOf("\n"), candidate.lastIndexOf(" "));
    if (cut < Math.floor(max * 0.5)) cut = max;
    let chunk = remaining.slice(0, cut).replace(/[ \t]+$/g, "");
    if (!chunk) chunk = remaining.slice(0, max);
    chunks.push(chunk);
    remaining = remaining.slice(chunk.length).replace(/^\s+/g, "");
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

export function createDiscordApi({
  token,
  fetchImpl = typeof fetch === "function" ? fetch.bind(globalThis) : null,
  apiBase = DISCORD_API_BASE,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  maxRetries = 2,
} = {}) {
  if (!token) throw new Error("A Discord bot token is required for the API.");
  if (!fetchImpl) throw new Error("This Node runtime does not provide fetch.");

  async function request(method, path, body, attempt = 0) {
    const headers = { Authorization: `Bot ${token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetchImpl(`${apiBase}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (response.status === 429) {
      if (attempt >= maxRetries) {
        throw new DiscordApiError("Discord rate limit persisted after retries.", {
          status: 429, retryAfter: null,
        });
      }
      let retryAfter = null;
      try {
        const payload = await response.json();
        retryAfter = Number(payload?.retry_after);
      } catch { /* fall back to header */ }
      if (!Number.isFinite(retryAfter)) {
        retryAfter = Number(response.headers?.get?.("retry-after"));
      }
      if (!Number.isFinite(retryAfter)) retryAfter = 1;
      await sleep(Math.max(50, Math.ceil(retryAfter * 1000) + 50));
      return request(method, path, body, attempt + 1);
    }

    if (!response.ok) {
      let detail = "";
      let code = null;
      try {
        const payload = await response.json();
        detail = typeof payload?.message === "string" ? payload.message : "";
        code = payload?.code ?? null;
      } catch { /* ignore */ }
      throw new DiscordApiError(
        `Discord API request failed (${response.status}${detail ? `: ${detail}` : ""}).`,
        { status: response.status, code },
      );
    }
    if (response.status === 204) return null;
    try { return await response.json(); } catch { return null; }
  }

  return {
    request,
    /** Create a single message. Callers should chunk long replies first. */
    async sendMessage(channelId, content, { replyTo = null } = {}) {
      const text = String(content ?? "");
      if (!text.trim()) throw new DiscordApiError("Cannot send an empty Discord message.", { status: 400 });
      if (text.length > MESSAGE_LIMIT) {
        throw new DiscordApiError("Discord message exceeds 2000 characters; use sendChunked.", { status: 400 });
      }
      const body = {
        content: text,
        allowed_mentions: { parse: [] },
      };
      if (replyTo) {
        body.message_reference = { message_id: String(replyTo), fail_if_not_exists: false };
      }
      return request("POST", `/channels/${encodeURIComponent(channelId)}/messages`, body);
    },

    async sendChunked(channelId, content, { replyTo = null, limit = CHUNK_LIMIT } = {}) {
      const chunks = splitMessage(content, limit);
      const sent = [];
      for (let index = 0; index < chunks.length; index += 1) {
        sent.push(await this.sendMessage(channelId, chunks[index], {
          replyTo: index === 0 ? replyTo : null,
        }));
      }
      return sent;
    },

    async triggerTyping(channelId) {
      return request("POST", `/channels/${encodeURIComponent(channelId)}/typing`);
    },

    async gatewayBot() {
      return request("GET", "/gateway/bot");
    },
  };
}
