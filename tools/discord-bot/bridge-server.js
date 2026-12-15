/* Local authenticated bridge between the optional Discord companion and the GM
   browser. Node built-ins only (http, crypto); no npm dependencies.

   The browser owns VTT state. This server only forwards commands and responses:
   the bot calls sendCommand(); the GM browser receives an SSE command event,
   executes against its Store, and POSTs the response. */

import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  BRIDGE_EVENTS,
  BRIDGE_HEADERS,
  BRIDGE_OFFLINE_MESSAGE,
  BRIDGE_PROTOCOL_VERSION,
  BRIDGE_ROUTES,
} from "../../src/discord/bridge-protocol.js";

export const DEFAULT_BRIDGE_HOST = "127.0.0.1";
export const DEFAULT_BRIDGE_PORT = 8137;
export const DEFAULT_APP_ORIGINS = ["http://127.0.0.1:8123", "http://localhost:8123"];
const MAX_BODY_BYTES = 64 * 1024;

function originAllowed(origin, allowed) {
  return !origin || allowed.has(origin);
}

function corsHeaders(origin, allowed) {
  if (!origin || !allowed.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Bridge-Protocol",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
}

function writeJson(res, status, body, headers = {}) {
  if (res.writableEnded) return;
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(text);
}

function writeEvent(client, event, data) {
  if (!client || client.res.writableEnded) return false;
  try {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const error = new Error("Request body is too large.");
        error.statusCode = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve(null);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        const error = new Error("Request body is not valid JSON.");
        error.statusCode = 400;
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createBridgeServer({
  host = DEFAULT_BRIDGE_HOST,
  port = DEFAULT_BRIDGE_PORT,
  token = "",
  allowedOrigins = DEFAULT_APP_ORIGINS,
  commandTimeoutMs = 15_000,
  pingIntervalMs = 15_000,
  onAiInterpret = null,
  now = () => Date.now(),
} = {}) {
  const authToken = token || randomBytes(18).toString("hex");
  const origins = new Set(Array.isArray(allowedOrigins) ? allowedOrigins : DEFAULT_APP_ORIGINS);
  const serverId = randomBytes(6).toString("hex");
  const pending = new Map();
  let httpServer = null;
  let active = null;
  let pingTimer = null;

  const clientOrigin = (req) => {
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : "";
    return origin;
  };

  const corsFor = (req) => corsHeaders(clientOrigin(req), origins);

  const authorized = (req) => {
    const header = req.headers[BRIDGE_HEADERS.AUTHORIZATION.toLowerCase()];
    if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
    return safeEqual(header.slice(7), authToken);
  };

  const protocolOk = (req) => {
    const header = req.headers[BRIDGE_HEADERS.PROTOCOL.toLowerCase()];
    return Number(Array.isArray(header) ? header[0] : header) === BRIDGE_PROTOCOL_VERSION;
  };

  const failPending = (status, message) => {
    for (const [requestId, entry] of pending) {
      clearTimeout(entry.timer);
      pending.delete(requestId);
      entry.resolve({ requestId, status, message, events: [] });
    }
  };

  const sendCommand = (command = {}) => {
    const requestId = typeof command.requestId === "string" && command.requestId
      ? command.requestId
      : `req_${randomBytes(8).toString("hex")}`;
    if (!active) {
      return Promise.resolve({
        requestId,
        status: "offline",
        message: BRIDGE_OFFLINE_MESSAGE,
        events: [],
      });
    }
    if (pending.has(requestId)) return pending.get(requestId).promise;

    const payload = {
      protocol: BRIDGE_PROTOCOL_VERSION,
      requestId,
      discord: command.discord ?? null,
      text: String(command.text ?? ""),
      receivedAt: command.receivedAt ?? new Date(now()).toISOString(),
    };
    let resolvePromise;
    const promise = new Promise((resolve) => { resolvePromise = resolve; });
    const timer = setTimeout(() => {
      if (!pending.has(requestId)) return;
      pending.delete(requestId);
      resolvePromise({
        requestId,
        status: "timeout",
        message: "The GM window did not respond in time.",
        events: [],
      });
    }, commandTimeoutMs);
    timer.unref?.();
    pending.set(requestId, { resolve: resolvePromise, promise, timer });

    if (!writeEvent(active, BRIDGE_EVENTS.COMMAND, payload)) {
      clearTimeout(timer);
      pending.delete(requestId);
      resolvePromise({ requestId, status: "offline", message: BRIDGE_OFFLINE_MESSAGE, events: [] });
    }
    return promise;
  };

  const handleEvents = (req, res) => {
    if (active) {
      writeJson(res, 409, { ok: false, error: "Another GM window is connected to the bridge.", code: "owner-exists" }, corsFor(req));
      return;
    }
    res.writeHead(200, {
      ...corsFor(req),
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const client = { id: randomBytes(6).toString("hex"), res, connectedAt: now() };
    active = client;
    writeEvent(client, BRIDGE_EVENTS.HELLO, {
      protocol: BRIDGE_PROTOCOL_VERSION,
      serverId,
      requestTimeoutMs: commandTimeoutMs,
      aiAvailable: typeof onAiInterpret === "function",
    });
    pingTimer = setInterval(() => {
      if (!active || active !== client) return;
      if (!writeEvent(client, BRIDGE_EVENTS.PING, { at: now() })) {
        try { res.end(); } catch { /* ignore */ }
      }
    }, pingIntervalMs);
    pingTimer.unref?.();

    const close = () => {
      if (active !== client) return;
      active = null;
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = null;
      failPending("offline", "The GM window disconnected.");
    };
    req.on("close", close);
    res.on("close", close);
  };

  const handle = async (req, res) => {
    const origin = clientOrigin(req);
    const cors = corsFor(req);
    const url = new URL(req.url || "/", "http://bridge.local");

    if (req.method === "OPTIONS") {
      if (!originAllowed(origin, origins)) {
        writeJson(res, 403, { ok: false, error: "Origin not allowed." });
        return;
      }
      res.writeHead(204, cors);
      res.end();
      return;
    }

    if (!originAllowed(origin, origins)) {
      writeJson(res, 403, { ok: false, error: "Origin not allowed." });
      return;
    }
    if (!authorized(req)) {
      writeJson(res, 401, { ok: false, error: "Unauthorized." }, cors);
      return;
    }
    if (!protocolOk(req)) {
      writeJson(res, 426, {
        ok: false,
        error: "Bridge protocol mismatch.",
        protocol: BRIDGE_PROTOCOL_VERSION,
      }, cors);
      return;
    }

    if (req.method === "GET" && url.pathname === BRIDGE_ROUTES.HEALTH) {
      writeJson(res, 200, {
        ok: true,
        protocol: BRIDGE_PROTOCOL_VERSION,
        serverId,
        connected: Boolean(active),
        aiEnabled: typeof onAiInterpret === "function",
        requestTimeoutMs: commandTimeoutMs,
      }, cors);
      return;
    }

    if (req.method === "GET" && url.pathname === BRIDGE_ROUTES.EVENTS) {
      handleEvents(req, res);
      return;
    }

    if (req.method === "POST" && url.pathname === BRIDGE_ROUTES.RESPOND) {
      let body;
      try {
        body = await readBody(req);
      } catch (error) {
        writeJson(res, error.statusCode ?? 400, { ok: false, error: error.message }, cors);
        return;
      }
      if (!body || typeof body !== "object" || typeof body.requestId !== "string") {
        writeJson(res, 400, { ok: false, error: "A requestId is required." }, cors);
        return;
      }
      const entry = pending.get(body.requestId);
      if (!entry) {
        // A late response after a timeout is safe to ignore; the browser result
        // cache prevents the same request from being executed twice.
        writeJson(res, 200, { ok: true, ignored: true }, cors);
        return;
      }
      clearTimeout(entry.timer);
      pending.delete(body.requestId);
      const response = { ...body, requestId: body.requestId };
      entry.resolve(response);
      writeJson(res, 200, { ok: true }, cors);
      return;
    }

    if (req.method === "POST" && url.pathname === BRIDGE_ROUTES.AI) {
      if (typeof onAiInterpret !== "function") {
        writeJson(res, 503, { ok: false, error: "AI interpreter is not configured." }, cors);
        return;
      }
      let body;
      try {
        body = await readBody(req);
      } catch (error) {
        writeJson(res, error.statusCode ?? 400, { ok: false, error: error.message }, cors);
        return;
      }
      if (!body || typeof body !== "object" || typeof body.text !== "string") {
        writeJson(res, 400, { ok: false, error: "AI text is required." }, cors);
        return;
      }
      try {
        const result = await onAiInterpret(body);
        writeJson(res, 200, result ?? { type: "unavailable" }, cors);
      } catch {
        writeJson(res, 502, { ok: false, error: "AI interpreter failed." }, cors);
      }
      return;
    }

    writeJson(res, 404, { ok: false, error: "Not found." }, cors);
  };

  const start = () => new Promise((resolve, reject) => {
    if (httpServer) {
      resolve({ host, port: httpServer.address()?.port ?? port, url: `http://${host}:${httpServer.address()?.port ?? port}` });
      return;
    }
    httpServer = http.createServer((req, res) => {
      handle(req, res).catch(() => {
        writeJson(res, 500, { ok: false, error: "Bridge error." });
      });
    });
    httpServer.once("error", reject);
    httpServer.listen(port, host, () => {
      const actualPort = httpServer.address().port;
      resolve({ host, port: actualPort, url: `http://${host}:${actualPort}` });
    });
  });

  const stop = () => new Promise((resolve) => {
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = null;
    if (active) {
      try { active.res.end(); } catch { /* ignore */ }
      active = null;
    }
    failPending("offline", "Bridge stopped.");
    if (!httpServer) {
      resolve();
      return;
    }
    const server = httpServer;
    httpServer = null;
    server.close(() => resolve());
    server.closeAllConnections?.();
  });

  return {
    get token() { return authToken; },
    get serverId() { return serverId; },
    get protocol() { return BRIDGE_PROTOCOL_VERSION; },
    get allowedOrigins() { return [...origins]; },
    get active() { return active; },
    start,
    stop,
    sendCommand,
    handleCommand: sendCommand,
    get url() {
      if (!httpServer) return null;
      const address = httpServer.address();
      return address ? `http://${host}:${address.port}` : null;
    },
  };
}
