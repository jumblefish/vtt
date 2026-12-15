/* GM-window client for the local Discord bridge.

   The browser is the state owner. This client receives command requests over an
   authenticated streaming fetch (SSE), resolves the Discord user to a character,
   runs the parser/runner against the live Store, commits the same events the
   command bar would, and posts the response back. It never runs in a player
   window. */

import {
  BRIDGE_EVENTS,
  BRIDGE_HEADERS,
  BRIDGE_PROTOCOL_VERSION,
  BRIDGE_ROUTES,
} from "./bridge-protocol.js";
import { createConversationMemory } from "./conversation.js";
import { resolveActingPlayer } from "./mapping.js";
import { executeMessage } from "./message-runner.js";
import { executeIntent } from "./adapter.js";
import { resolveCommand } from "./resolver.js";
import { AI_MIN_CONFIDENCE, aiIntentToCommand, validateAiIntent } from "./ai-intent.js";
import { buildAiContext } from "./ai-context.js";

export class DiscordBridgeClient {
  constructor(store, settingsStore, {
    fetchImpl = typeof fetch === "function" ? fetch.bind(globalThis) : null,
    now = () => Date.now(),
    memory = createConversationMemory(),
    retryBaseMs = 1200,
    retryMaxMs = 30_000,
    resultCacheMs = 60_000,
    requestTimeoutMs = 15_000,
    aiTimeoutMs = 15_000,
    minAiConfidence = AI_MIN_CONFIDENCE,
    onStatus = null,
    memoryKey = null,
  } = {}) {
    this.store = store;
    this.settingsStore = settingsStore;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.memory = memory;
    this.retryBaseMs = retryBaseMs;
    this.retryMaxMs = retryMaxMs;
    this.resultCacheMs = resultCacheMs;
    this.requestTimeoutMs = requestTimeoutMs;
    this.aiTimeoutMs = aiTimeoutMs;
    this.minAiConfidence = minAiConfidence;
    this.onStatus = onStatus;
    this.status = "disconnected";
    this.statusMessage = "";
    this.queue = Promise.resolve();
    this.cache = new Map();
    this.stopped = true;
    this.generation = 0;
    this.controller = null;
    this.retryTimer = null;
    this.retryDelay = retryBaseMs;
    this.hello = null;
  }

  get settings() { return this.settingsStore.current; }
  get isConnected() { return this.status === "connected"; }

  setOnStatus(handler) {
    this.onStatus = typeof handler === "function" ? handler : null;
  }

  setStatus(status, message = "") {
    this.status = status;
    this.statusMessage = String(message ?? "");
    this.onStatus?.(status, this.statusMessage);
  }

  connect() {
    if (!this.fetchImpl) {
      this.setStatus("error", "This browser cannot open a bridge connection.");
      return Promise.resolve();
    }
    const settings = this.settings;
    if (!settings.enabled) {
      this.setStatus("error", "Enable the Discord bridge first.");
      return Promise.resolve();
    }
    if (!settings.pairingToken) {
      this.setStatus("error", "Enter the pairing token from the bot console first.");
      return Promise.resolve();
    }
    if (this.status === "connected" || this.status === "connecting") return Promise.resolve();
    this.stopped = false;
    this.retryDelay = this.retryBaseMs;
    return this.openStream();
  }

  disconnect() {
    this.stopped = true;
    this.generation += 1;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    if (this.controller) {
      try { this.controller.abort(); } catch { /* ignore */ }
    }
    this.controller = null;
    this.setStatus("disconnected");
  }

  scheduleReconnect(message = "Bridge unavailable; reconnecting…") {
    if (this.stopped || this.retryTimer) return;
    this.setStatus("connecting", message);
    const delay = this.retryDelay;
    this.retryDelay = Math.min(this.retryMaxMs, Math.max(this.retryBaseMs, Math.round(this.retryDelay * 1.7)));
    const timer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this.openStream();
    }, delay);
    timer.unref?.();
    this.retryTimer = timer;
  }

  async handleHttpFailure(response) {
    let detail = "";
    try {
      const body = await response.json();
      detail = typeof body?.error === "string" ? body.error : "";
    } catch { /* no JSON body */ }
    if (response.status === 409) {
      this.setStatus("conflict", detail || "Another GM window is connected to the bridge.");
      return;
    }
    if (response.status === 401) {
      this.setStatus("error", "The bridge rejected the pairing token.");
      return;
    }
    if (response.status === 403) {
      this.setStatus("error", "The bridge rejected this page's origin.");
      return;
    }
    if (response.status === 426) {
      this.setStatus("error", "The bridge protocol version does not match. Update both sides.");
      return;
    }
    if (response.status >= 500) {
      this.scheduleReconnect(detail || "The bridge returned a server error; reconnecting…");
      return;
    }
    this.setStatus("error", detail || `The bridge returned HTTP ${response.status}.`);
  }

  async openStream() {
    const generation = ++this.generation;
    const settings = this.settings;
    const base = String(settings.bridgeUrl || "").replace(/\/$/, "");
    if (!base) {
      this.setStatus("error", "Bridge URL is not configured.");
      return;
    }
    if (this.controller) {
      try { this.controller.abort(); } catch { /* ignore */ }
    }
    const controller = new AbortController();
    this.controller = controller;
    this.setStatus("connecting");

    try {
      const response = await this.fetchImpl(`${base}${BRIDGE_ROUTES.EVENTS}`, {
        method: "GET",
        headers: {
          [BRIDGE_HEADERS.AUTHORIZATION]: `Bearer ${settings.pairingToken}`,
          [BRIDGE_HEADERS.PROTOCOL]: String(BRIDGE_PROTOCOL_VERSION),
          Accept: "text/event-stream",
        },
        signal: controller.signal,
        cache: "no-store",
      });
      if (generation !== this.generation || this.stopped) return;
      if (!response.ok) {
        await this.handleHttpFailure(response);
        return;
      }
      this.retryDelay = this.retryBaseMs;
      this.setStatus("connected");
      await this.consumeStream(response, generation);
      if (!this.stopped && generation === this.generation) {
        this.scheduleReconnect("Bridge connection closed; reconnecting…");
      }
    } catch (error) {
      if (this.stopped || generation !== this.generation || error?.name === "AbortError") return;
      this.scheduleReconnect(error?.message || "Bridge unavailable; reconnecting…");
    }
  }

  async consumeStream(response, generation) {
    if (!response.body?.getReader) {
      this.scheduleReconnect("Bridge response did not provide a stream.");
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      while (!this.stopped && generation === this.generation) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
        let boundary;
        while ((boundary = buffer.indexOf("\n\n")) >= 0) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          this.handleFrame(frame, generation);
        }
      }
    } finally {
      try { await reader.cancel(); } catch { /* ignore */ }
    }
  }

  handleFrame(frame, generation = this.generation) {
    let event = "message";
    const dataLines = [];
    for (const line of String(frame).split("\n")) {
      if (!line || line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (!dataLines.length) return;
    let payload;
    try {
      payload = JSON.parse(dataLines.join("\n"));
    } catch {
      // Malformed frame: keep the connection alive and report a short status.
      if (this.status === "connected") this.setStatus("connected", "Ignored a malformed bridge frame.");
      return;
    }
    if (event === BRIDGE_EVENTS.HELLO) {
      this.hello = payload;
      return;
    }
    if (event === BRIDGE_EVENTS.COMMAND) {
      this.enqueueCommand(payload, generation);
    }
  }

  enqueueCommand(payload, generation) {
    this.queue = this.queue.then(async () => {
      if (this.stopped) return;
      const response = await this.processCommand(payload);
      if (response) await this.postResponse(response);
    }).catch((error) => {
      this.statusMessage = `Bridge command handling failed: ${error?.message || "unknown error"}`;
    });
  }

  pruneCache(now) {
    for (const [requestId, entry] of this.cache) {
      if (now - entry.at > this.resultCacheMs) this.cache.delete(requestId);
    }
    while (this.cache.size > 200) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  cacheResponse(requestId, response) {
    this.cache.set(requestId, { at: this.now(), response: { ...response } });
    this.pruneCache(this.now());
  }

  async processCommand(payload) {
    const requestId = typeof payload?.requestId === "string" ? payload.requestId : "";
    if (!requestId) return null;
    const now = this.now();
    this.pruneCache(now);
    const cached = this.cache.get(requestId);
    if (cached) return { ...cached.response };

    const mapping = resolveActingPlayer(
      this.settings,
      this.store.state.players,
      payload.discord?.userId,
    );
    if (!mapping.ok) {
      const response = {
        requestId,
        status: mapping.status,
        message: mapping.message,
        intent: null,
        events: [],
        aiEligible: false,
      };
      this.cacheResponse(requestId, response);
      return response;
    }

    let result;
    try {
      result = executeMessage(this.store.state, payload.text, {
        actingPlayerId: mapping.player.id,
        source: "discord",
        requestId,
        conversationKey: payload.discord?.userId ?? mapping.player.id,
        memory: this.memory,
      });
    } catch {
      const response = {
        requestId,
        status: "error",
        message: "The GM window could not complete that command.",
        intent: null,
        events: [],
        aiEligible: false,
      };
      this.cacheResponse(requestId, response);
      return response;
    }

    const aiResponse = await this.runAi(payload, mapping, result);
    if (aiResponse) {
      this.cacheResponse(requestId, aiResponse);
      return aiResponse;
    }
    const response = this.commitResult(result, requestId);
    this.cacheResponse(requestId, response);
    return response;
  }

  commitResult(result, requestId) {
    const results = Array.isArray(result.results) ? result.results : [];
    const mutated = results.some((entry) => entry.log || (entry.events?.length ?? 0) > 0);
    let committed = [];
    if (mutated) {
      const eventSet = new Set(["commands", "players"]);
      for (const entry of results) {
        for (const event of entry.events ?? []) eventSet.add(event);
      }
      committed = [...eventSet];
      this.store.commit(committed);
    }
    return {
      requestId,
      ok: Boolean(result.ok),
      status: result.status,
      message: result.message,
      intent: result.intent ?? null,
      events: committed,
      aiEligible: Boolean(result.aiEligible),
    };
  }

  shouldAttemptAi() {
    return Boolean(this.settings.aiEnabled && this.hello?.aiAvailable && this.fetchImpl);
  }

  aiMessageResponse(requestId, status, message, deterministic) {
    return {
      requestId,
      ok: false,
      status,
      message: message || deterministic.message,
      intent: null,
      events: [],
      aiEligible: false,
    };
  }

  async runAi(payload, mapping, deterministic) {
    if (!deterministic?.aiEligible || !this.shouldAttemptAi()) return null;
    const context = buildAiContext(this.store.state, mapping.player.id);
    if (!context) return null;
    const base = String(this.settings.bridgeUrl || "").replace(/\/$/, "");
    if (!base) return null;

    const requestId = payload.requestId;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.aiTimeoutMs);
    timer.unref?.();
    let response;
    try {
      response = await this.fetchImpl(`${base}${BRIDGE_ROUTES.AI}`, {
        method: "POST",
        headers: {
          [BRIDGE_HEADERS.AUTHORIZATION]: `Bearer ${this.settings.pairingToken}`,
          [BRIDGE_HEADERS.PROTOCOL]: String(BRIDGE_PROTOCOL_VERSION),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          requestId,
          discordUserId: payload.discord?.userId ?? null,
          channelId: payload.discord?.channelId ?? null,
          text: payload.text,
          context,
        }),
        signal: controller.signal,
        cache: "no-store",
      });
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) return null;

    let body;
    try { body = await response.json(); } catch { return null; }
    if (!body || body.ok === false) return null;
    const candidate = body.intent ?? (body.type ? body : null);
    if (!candidate) return null;
    const validation = validateAiIntent(candidate);
    if (!validation.ok) return null;
    const intent = validation.intent;

    if (intent.type === "clarify") {
      return this.aiMessageResponse(requestId, "ai-clarify", intent.message, deterministic);
    }
    if (intent.type === "unknown") {
      return this.aiMessageResponse(requestId, "ai-unknown", intent.message, deterministic);
    }
    if (intent.confidence < this.minAiConfidence) return null;

    const command = aiIntentToCommand(intent);
    if (!command) return null;
    const key = payload.discord?.userId ?? mapping.player.id;
    const resolved = resolveCommand(this.store.state, command, {
      actingPlayerId: mapping.player.id,
      memory: this.memory,
      conversationKey: key,
    });
    if (!resolved.ok) {
      return {
        requestId,
        ok: false,
        status: resolved.status,
        message: resolved.message,
        intent: null,
        events: [],
        aiEligible: false,
      };
    }

    const results = [];
    let failed = null;
    for (const resolvedIntent of resolved.intents) {
      const outcome = executeIntent(this.store.state, resolvedIntent, {
        actingPlayerId: mapping.player.id,
        source: "discord",
        requestId,
      });
      results.push({ ...outcome, intent: resolvedIntent, command });
      if (!outcome.ok) {
        failed = outcome;
        break;
      }
      if (this.memory && (resolvedIntent.direct || resolvedIntent.indirect)) {
        this.memory.remember(key, {
          direct: resolvedIntent.direct,
          indirect: resolvedIntent.indirect,
        });
      }
    }

    const ok = !failed;
    const status = ok ? "ok" : (failed.status ?? "failed");
    const message = results.map((entry) => entry.message).filter(Boolean).join("\n\n");
    const events = [...new Set(results.flatMap((entry) => entry.events ?? []))];
    const aiResult = {
      ok,
      status,
      message,
      results,
      events,
      intent: results.at(-1)?.intent ?? null,
      aiEligible: false,
      source: "discord",
      requestId,
    };
    return this.commitResult(aiResult, requestId);
  }

  async postResponse(response) {
    const settings = this.settings;
    const base = String(settings.bridgeUrl || "").replace(/\/$/, "");
    if (!base) return;
    try {
      await this.fetchImpl(`${base}${BRIDGE_ROUTES.RESPOND}`, {
        method: "POST",
        headers: {
          [BRIDGE_HEADERS.AUTHORIZATION]: `Bearer ${settings.pairingToken}`,
          [BRIDGE_HEADERS.PROTOCOL]: String(BRIDGE_PROTOCOL_VERSION),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(response),
        cache: "no-store",
      });
    } catch {
      // The stream will normally fail and trigger reconnect; the response is
      // already cached so a retried request cannot be executed twice.
      this.statusMessage = "Could not deliver the command result to the bridge.";
    }
  }
}

export { BRIDGE_PROTOCOL_VERSION, BRIDGE_EVENTS };
