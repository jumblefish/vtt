/* Discord companion: config, REST, gateway protocol, routing, and queueing. */

import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";

import { DiscordConfigError, parseConfig, usageText, DISCORD_INTENTS } from "../tools/discord-bot/config.js";
import { DiscordApiError, createDiscordApi, splitMessage } from "../tools/discord-bot/discord-api.js";
import { DiscordGatewayClient, GATEWAY_OPCODES } from "../tools/discord-bot/gateway.js";
import { createBot } from "../tools/discord-bot/bot.js";
import { runBot } from "../tools/discord-bot/main.js";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate, timeoutMs = 2000, intervalMs = 10) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = predicate();
    if (value) return value;
    await wait(intervalMs);
  }
  throw new Error("Timed out waiting for condition.");
}

/* --------------------------------------------------------------------------
   Config
   -------------------------------------------------------------------------- */

const BASE_ENV = {
  DISCORD_BOT_TOKEN: "super-secret-token",
  DISCORD_ALLOWED_CHANNELS: "123, 456, 123",
  DISCORD_COMMAND_PREFIX: "!",
};

test("config validates required values and derives intents", () => {
  const config = parseConfig(BASE_ENV);
  assert.equal(config.token, "super-secret-token");
  assert.deepEqual(config.allowedChannels, ["123", "456"]);
  assert.equal(config.allowedChannelSet.has("456"), true);
  assert.equal(config.commandPrefix, "!");
  assert.equal(config.bridgeHost, "127.0.0.1");
  assert.equal(config.bridgePort, 8137);
  assert.equal(config.allowDms, false);
  assert.equal(config.maxQueuePerChannel, 5);
  assert.equal(config.intents & DISCORD_INTENTS.GUILDS, DISCORD_INTENTS.GUILDS);
  assert.equal(config.intents & DISCORD_INTENTS.GUILD_MESSAGES, DISCORD_INTENTS.GUILD_MESSAGES);
  assert.equal(config.intents & DISCORD_INTENTS.MESSAGE_CONTENT, DISCORD_INTENTS.MESSAGE_CONTENT);
  assert.equal(config.intents & DISCORD_INTENTS.DIRECT_MESSAGES, 0);

  const dm = parseConfig({ ...BASE_ENV, DISCORD_ALLOW_DMS: "true" });
  assert.equal(dm.allowDms, true);
  assert.equal(dm.intents & DISCORD_INTENTS.DIRECT_MESSAGES, DISCORD_INTENTS.DIRECT_MESSAGES);
  assert.deepEqual(dm.appOrigins, ["http://127.0.0.1:8123", "http://localhost:8123"]);

  const custom = parseConfig({
    ...BASE_ENV,
    DISCORD_COMMAND_PREFIX: "??",
    DISCORD_MAX_QUEUE: "12",
    OSR_BRIDGE_HOST: "0.0.0.0",
    OSR_BRIDGE_PORT: "9000",
    OSR_BRIDGE_TOKEN: "pairing-token",
    OSR_APP_ORIGINS: "http://127.0.0.1:9999, https://table.example/",
  });
  assert.equal(custom.commandPrefix, "??");
  assert.equal(custom.maxQueuePerChannel, 12);
  assert.equal(custom.bridgeHost, "0.0.0.0");
  assert.equal(custom.bridgePort, 9000);
  assert.equal(custom.bridgeToken, "pairing-token");
  assert.deepEqual(custom.appOrigins, ["http://127.0.0.1:9999", "https://table.example"]);
});

test("config failures are clear and never echo the bot token", () => {
  assert.throws(() => parseConfig({ DISCORD_ALLOWED_CHANNELS: "123" }), /DISCORD_BOT_TOKEN is required/);
  let error;
  try {
    parseConfig({ DISCORD_BOT_TOKEN: "do-not-print-this", DISCORD_ALLOWED_CHANNELS: "" });
  } catch (caught) {
    error = caught;
  }
  assert.ok(error instanceof DiscordConfigError);
  assert.match(error.message, /DISCORD_ALLOWED_CHANNELS is required/);
  assert.equal(error.message.includes("do-not-print-this"), false);

  assert.throws(() => parseConfig({ ...BASE_ENV, DISCORD_ALLOWED_CHANNELS: "abc,123" }), /invalid channel ID/);
  assert.throws(() => parseConfig({ ...BASE_ENV, DISCORD_ALLOWED_CHANNELS: "abc" }), /invalid channel ID/);
  assert.throws(() => parseConfig({ ...BASE_ENV, DISCORD_COMMAND_PREFIX: "! !" }), /DISCORD_COMMAND_PREFIX/);
  assert.throws(() => parseConfig({ ...BASE_ENV, OSR_BRIDGE_PORT: "70000" }), /OSR_BRIDGE_PORT/);
  assert.throws(() => parseConfig({ ...BASE_ENV, DISCORD_MAX_QUEUE: "0" }), /DISCORD_MAX_QUEUE/);
  assert.throws(() => parseConfig({ ...BASE_ENV, OSR_APP_ORIGINS: "ftp://bad.test" }), /OSR_APP_ORIGINS/);
});

test("AI env is enabled only when URL, key, and model are all present", () => {
  const full = parseConfig({
    ...BASE_ENV,
    OSR_AI_URL: "https://ai.example/v1/chat/completions",
    OSR_AI_KEY: "ai-secret-key",
    OSR_AI_MODEL: "model-x",
    OSR_AI_TIMEOUT_MS: "12000",
  });
  assert.deepEqual(full.ai, {
    url: "https://ai.example/v1/chat/completions",
    key: "ai-secret-key",
    model: "model-x",
    timeoutMs: 12000,
  });
  assert.equal(parseConfig({ ...BASE_ENV, OSR_AI_URL: "https://ai.example/v1/chat/completions" }).ai, null);
  assert.equal(parseConfig({ ...BASE_ENV, OSR_AI_KEY: "only-key" }).ai, null);
  assert.throws(() => parseConfig({ ...BASE_ENV, OSR_AI_URL: "ftp://bad.test" }), /OSR_AI_URL/);
  assert.throws(() => parseConfig({ ...BASE_ENV, OSR_AI_TIMEOUT_MS: "5" }), /OSR_AI_TIMEOUT_MS/);
  let error;
  try {
    parseConfig({ ...BASE_ENV, OSR_AI_URL: "http://user:pass@ai.example/v1" });
  } catch (caught) {
    error = caught;
  }
  assert.ok(error);
  assert.equal(error.message.includes("user:pass"), false);
});

test("usage text documents the required setup without secrets", () => {
  const text = usageText();
  for (const key of ["DISCORD_BOT_TOKEN", "DISCORD_ALLOWED_CHANNELS", "OSR_BRIDGE_TOKEN", "OSR_APP_ORIGINS", "OSR_AI_URL", "OSR_AI_KEY", "OSR_AI_MODEL", "Node 22+"]) {
    assert.ok(text.includes(key), key);
  }
});

/* --------------------------------------------------------------------------
   REST helpers
   -------------------------------------------------------------------------- */

function fakeResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    async json() { return body; },
  };
}

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, options) => {
    calls.push({ url, options });
    return handler(url, options, calls.length);
  };
  fn.calls = calls;
  return fn;
}

test("messages disable mentions, use Bot auth, and support replies", async () => {
  const fetchImpl = fakeFetch(() => fakeResponse(200, { id: "m1" }));
  const api = createDiscordApi({ token: "api-token", fetchImpl });
  await api.sendMessage("111", "Hello", { replyTo: "msg-9" });
  const call = fetchImpl.calls[0];
  assert.equal(call.url, "https://discord.com/api/v10/channels/111/messages");
  assert.equal(call.options.headers.Authorization, "Bot api-token");
  const body = JSON.parse(call.options.body);
  assert.equal(body.content, "Hello");
  assert.deepEqual(body.allowed_mentions, { parse: [] });
  assert.deepEqual(body.message_reference, { message_id: "msg-9", fail_if_not_exists: false });
  assert.equal(call.options.body.includes("api-token"), false);
});

test("long replies split below the Discord limit and only the first chunk replies", async () => {
  const fetchImpl = fakeFetch(() => fakeResponse(200, { id: "m" }));
  const api = createDiscordApi({ token: "t", fetchImpl });
  const text = `${"word ".repeat(600)}END`;
  const chunks = splitMessage(text, 200);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 200));
  assert.ok(chunks.join(" ").includes("END"));

  const sent = await api.sendChunked("111", text, { replyTo: "msg-1", limit: 200 });
  assert.equal(sent.length, chunks.length);
  const bodies = fetchImpl.calls.map((call) => JSON.parse(call.options.body));
  assert.ok(bodies.every((body) => body.content.length <= 2000));
  assert.equal(Boolean(bodies[0].message_reference), true);
  assert.equal(Boolean(bodies[1].message_reference), false);

  await assert.rejects(() => api.sendMessage("111", "x".repeat(2001)), (error) => {
    assert.ok(error instanceof DiscordApiError);
    assert.equal(error.status, 400);
    return true;
  });
});

test("429 responses wait retry_after and retry the request", async () => {
  const sleeps = [];
  const fetchImpl = fakeFetch((url, options, count) => (
    count === 1
      ? fakeResponse(429, { retry_after: 0.01, message: "rate limited" })
      : fakeResponse(200, { id: "ok" })
  ));
  const api = createDiscordApi({ token: "t", fetchImpl, sleep: async (ms) => { sleeps.push(ms); } });
  const result = await api.sendMessage("111", "retry me");
  assert.equal(result.id, "ok");
  assert.equal(fetchImpl.calls.length, 2);
  assert.equal(sleeps.length, 1);
  assert.ok(sleeps[0] >= 50);
});

test("API failures preserve a safe status message and trigger typing correctly", async () => {
  const fetchImpl = fakeFetch((url, options, count) => {
    if (count === 1) return fakeResponse(401, { message: "401: Unauthorized" });
    return fakeResponse(204, null);
  });
  const api = createDiscordApi({ token: "api-secret-token", fetchImpl });
  await assert.rejects(() => api.sendMessage("111", "no"), (error) => {
    assert.ok(error instanceof DiscordApiError);
    assert.equal(error.status, 401);
    assert.match(error.message, /401: Unauthorized/);
    assert.equal(error.message.includes("api-secret-token"), false);
    return true;
  });
  await api.triggerTyping("111");
  assert.match(fetchImpl.calls.at(-1).url, /\/channels\/111\/typing$/);
  assert.equal(fetchImpl.calls.at(-1).options.method, "POST");
});

/* --------------------------------------------------------------------------
   Gateway
   -------------------------------------------------------------------------- */

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.listeners = new Map();
    this.readyState = 1;
    this.closedWith = null;
  }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }
  emit(type, event = {}) {
    for (const handler of this.listeners.get(type) ?? []) handler(event);
  }
  send(data) { this.sent.push(JSON.parse(data)); }
  close(code) { this.closedWith = code; this.readyState = 3; }
}

function gatewayFixture(options = {}) {
  const sockets = [];
  const events = { ready: [], dispatch: [], status: [], errors: [] };
  const client = new DiscordGatewayClient({
    token: "gateway-token",
    intents: 33281,
    socketFactory: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    onReady: (ready) => events.ready.push(ready),
    onDispatch: (type, data) => events.dispatch.push([type, data]),
    onStatus: (status) => events.status.push(status),
    onError: (error) => events.errors.push(error),
    heartbeatJitter: 0,
    random: () => 0,
    reconnectBaseMs: 10,
    reconnectMaxMs: 50,
    now: () => 1_700_000_000_000,
    ...options,
  });
  return { client, sockets, events };
}

function openHello(socket, interval = 60_000) {
  socket.emit("open");
  socket.emit("message", {
    data: JSON.stringify({ op: GATEWAY_OPCODES.HELLO, d: { heartbeat_interval: interval } }),
  });
}

test("gateway identifies with the configured intents and tracks READY/dispatch", () => {
  const { client, sockets, events } = gatewayFixture();
  client.start();
  assert.equal(sockets.length, 1);
  const socket = sockets[0];
  assert.match(socket.url, /^wss:\/\//);
  openHello(socket);

  const identify = socket.sent.find((payload) => payload.op === GATEWAY_OPCODES.IDENTIFY);
  assert.ok(identify);
  assert.equal(identify.d.token, "gateway-token");
  assert.equal(identify.d.intents, 33281);
  assert.deepEqual(identify.d.properties, { os: process.platform, browser: "osr-vtt", device: "osr-vtt" });

  socket.emit("message", {
    data: JSON.stringify({
      op: 0, s: 1, t: "READY",
      d: { session_id: "sess-1", resume_gateway_url: "wss://resume.test", user: { id: "bot-1", username: "osr" } },
    }),
  });
  assert.equal(client.sessionId, "sess-1");
  assert.equal(client.user.id, "bot-1");
  assert.equal(events.ready.length, 1);
  assert.equal(events.status.includes("connected"), true);

  socket.emit("message", {
    data: JSON.stringify({ op: 0, s: 2, t: "MESSAGE_CREATE", d: { id: "msg-1", content: "!look" } }),
  });
  assert.deepEqual(events.dispatch.at(-1), ["MESSAGE_CREATE", { id: "msg-1", content: "!look" }]);
  assert.equal(client.sequence, 2);
  client.stop();
  assert.equal(client.status, "stopped");
  assert.equal(socket.closedWith, 1000);
});

test("gateway sends heartbeats and handles ACKs", async () => {
  const { client, sockets, events } = gatewayFixture();
  client.start();
  const socket = sockets[0];
  openHello(socket, 30);
  await waitFor(() => socket.sent.some((payload) => payload.op === GATEWAY_OPCODES.HEARTBEAT));
  socket.emit("message", { data: JSON.stringify({ op: GATEWAY_OPCODES.HEARTBEAT_ACK }) });
  assert.equal(client.awaitingAck, false);
  assert.equal(events.errors.length, 0);
  client.stop();
});

test("gateway reconnects and resumes with session/sequence", async () => {
  const { client, sockets, events } = gatewayFixture();
  client.start();
  const first = sockets[0];
  openHello(first);
  first.emit("message", {
    data: JSON.stringify({
      op: 0, s: 7, t: "READY",
      d: { session_id: "sess-1", resume_gateway_url: "wss://resume.test", user: { id: "bot-1" } },
    }),
  });
  first.emit("close", { code: 1006 });
  await waitFor(() => sockets.length === 2);
  const second = sockets[1];
  second.emit("open");
  second.emit("message", { data: JSON.stringify({ op: GATEWAY_OPCODES.HELLO, d: { heartbeat_interval: 60_000 } }) });
  const resume = second.sent.find((payload) => payload.op === GATEWAY_OPCODES.RESUME);
  assert.ok(resume);
  assert.equal(resume.d.session_id, "sess-1");
  assert.equal(resume.d.seq, 7);
  assert.equal(resume.d.token, "gateway-token");
  assert.equal(events.errors.length, 0);
  client.stop();
});

test("fatal gateway close codes stop without reconnect", async () => {
  const { client, sockets, events } = gatewayFixture();
  client.start();
  const socket = sockets[0];
  openHello(socket);
  socket.emit("close", { code: 4004 });
  await wait(30);
  assert.equal(client.stopped, true);
  assert.equal(sockets.length, 1);
  assert.equal(events.status.at(-1), "error");
  assert.match(events.errors.at(-1).message, /fatal code 4004/);
});

/* --------------------------------------------------------------------------
   Bot routing
   -------------------------------------------------------------------------- */

function botConfig(overrides = {}) {
  return {
    commandPrefix: "!",
    allowedChannels: ["111"],
    allowedChannelSet: new Set(["111"]),
    allowDms: false,
    maxQueuePerChannel: 2,
    ...overrides,
  };
}

function message(overrides = {}) {
  return {
    id: "msg-1",
    channel_id: "111",
    guild_id: "guild-1",
    content: "!take torch",
    author: { id: "user-1", username: "Alex", bot: false },
    ...overrides,
  };
}

function fakeApi() {
  return {
    sent: [],
    typing: [],
    async sendChunked(channelId, text, options) { this.sent.push({ channelId, text, options }); return []; },
    async triggerTyping(channelId) { this.typing.push(channelId); },
  };
}

function fakeBridge(response = { status: "ok", message: "Picked up Torch." }, delayMs = 0) {
  return {
    calls: [],
    active: 0,
    maxActive: 0,
    async sendCommand(command) {
      this.calls.push(command);
      this.active += 1;
      this.maxActive = Math.max(this.maxActive, this.active);
      if (delayMs) await wait(delayMs);
      this.active -= 1;
      return typeof response === "function" ? response(command) : response;
    },
  };
}

test("the bot ignores bots, self, webhooks, other channels, and non-prefixed chat", () => {
  const api = fakeApi();
  const bridge = fakeBridge();
  const bot = createBot({ config: botConfig(), api, bridge });
  const cases = [
    message({ author: { id: "bot-2", bot: true } }),
    message({ webhook_id: "hook" }),
    message({ author: { id: "self", bot: false } }),
    message({ channel_id: "222" }),
    message({ content: "look around" }),
  ];
  for (const entry of cases) assert.equal(bot.shouldHandle(entry, "self"), false);
  assert.equal(bot.shouldHandle(message()), true);
  assert.equal(bot.shouldHandle(message({ guild_id: null })), false);
});

test("a prefixed message is forwarded with Discord identity and replied to", async () => {
  const api = fakeApi();
  const bridge = fakeBridge();
  const bot = createBot({ config: botConfig(), api, bridge });
  assert.equal(bot.handleMessage(message()), true);
  await waitFor(() => api.sent.length === 1);
  assert.equal(bridge.calls.length, 1);
  assert.equal(bridge.calls[0].requestId, "discord-msg-1");
  assert.deepEqual(bridge.calls[0].discord, {
    userId: "user-1", username: "Alex", channelId: "111", guildId: "guild-1",
  });
  assert.equal(bridge.calls[0].text, "take torch");
  assert.equal(api.typing[0], "111");
  assert.deepEqual(api.sent[0], { channelId: "111", text: "Picked up Torch.", options: { replyTo: "msg-1" } });
});

test("empty and overlong commands get local replies without calling the bridge", async () => {
  const api = fakeApi();
  const bridge = fakeBridge();
  const bot = createBot({ config: botConfig(), api, bridge });
  bot.handleMessage(message({ content: "!" }));
  await waitFor(() => api.sent.length === 1);
  bot.handleMessage(message({ content: `!${"x".repeat(501)}` }));
  await waitFor(() => api.sent.length === 2);
  assert.equal(bridge.calls.length, 0);
  assert.match(api.sent[0].text, /Type a command/);
  assert.match(api.sent[1].text, /too long/);
});

test("bridge timeout and offline replies are forwarded to Discord", async () => {
  const api = fakeApi();
  const offline = fakeBridge({ status: "offline", message: "The GM table is not connected." });
  const bot = createBot({ config: botConfig(), api, bridge: offline });
  bot.handleMessage(message({ id: "offline-msg" }));
  await waitFor(() => api.sent.length === 1);
  assert.match(api.sent[0].text, /GM table is not connected/);

  const timeoutApi = fakeApi();
  const timeout = fakeBridge({ status: "timeout", message: "The GM window did not respond in time." });
  const timeoutBot = createBot({ config: botConfig(), api: timeoutApi, bridge: timeout });
  timeoutBot.handleMessage(message({ id: "timeout-msg" }));
  await waitFor(() => timeoutApi.sent.length === 1);
  assert.match(timeoutApi.sent[0].text, /did not respond in time/);
});

test("bridge failures produce a safe reply, not a crash", async () => {
  const api = fakeApi();
  const bridge = { sendCommand: async () => { throw new Error("boom"); } };
  const bot = createBot({ config: botConfig(), api, bridge, onError: () => {} });
  bot.handleMessage(message());
  await waitFor(() => api.sent.length === 1);
  assert.match(api.sent[0].text, /could not process/);
});

test("per-channel commands are serialized and capped", async () => {
  let releaseFirst;
  const pending = [];
  const api = fakeApi();
  const bridge = {
    calls: [],
    async sendCommand(command) {
      this.calls.push(command);
      pending.push(command);
      await new Promise((resolve) => { command.release = resolve; });
      return { status: "ok", message: "done" };
    },
  };
  const bot = createBot({ config: botConfig({ maxQueuePerChannel: 1 }), api, bridge });
  const first = message({ id: "m1" });
  const second = message({ id: "m2" });
  assert.equal(bot.handleMessage(first), true);
  await waitFor(() => bridge.calls.length === 1);
  assert.equal(bot.handleMessage(second), false, "queue cap rejects a second pending command");
  await waitFor(() => api.sent.some((entry) => /still working/.test(entry.text)));
  bridge.calls[0].release();
  await waitFor(() => api.sent.some((entry) => entry.text === "done"));
  assert.equal(bridge.calls.length, 1);

  const sequentialBridge = fakeBridge({ status: "ok", message: "done" }, 15);
  const api2 = fakeApi();
  const bot2 = createBot({ config: botConfig({ maxQueuePerChannel: 3 }), api: api2, bridge: sequentialBridge });
  bot2.handleMessage(message({ id: "s1" }));
  bot2.handleMessage(message({ id: "s2" }));
  await waitFor(() => api2.sent.length === 2);
  assert.equal(sequentialBridge.maxActive, 1);
  assert.equal(sequentialBridge.calls.length, 2);
});

/* --------------------------------------------------------------------------
   Companion startup with fake Discord transport
   -------------------------------------------------------------------------- */

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

test("the companion starts the bridge/gateway and closes cleanly without printing secrets", async () => {
  const port = await freePort();
  const sockets = [];
  const logs = [];
  const errors = [];
  const env = {
    DISCORD_BOT_TOKEN: "discord-secret-token",
    DISCORD_ALLOWED_CHANNELS: "111",
    OSR_BRIDGE_PORT: String(port),
    OSR_BRIDGE_TOKEN: "configured-pairing-token",
    OSR_APP_ORIGINS: "http://127.0.0.1:8123",
  };
  const runtime = await runBot({
    env,
    socketFactory: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    fetchImpl: async () => fakeResponse(200, {}),
    log: (...args) => logs.push(args.join(" ")),
    logError: (...args) => errors.push(args.join(" ")),
  });
  try {
    assert.match(logs.find((line) => line.startsWith("Bridge:")) ?? "", new RegExp(`:${port}`));
    assert.ok(logs.some((line) => /configured via OSR_BRIDGE_TOKEN/.test(line)));
    assert.equal(logs.join("\n").includes("discord-secret-token"), false);
    assert.equal(logs.join("\n").includes("configured-pairing-token"), false);
    assert.equal(sockets.length, 1);
    openHello(sockets[0]);
    sockets[0].emit("message", {
      data: JSON.stringify({
        op: 0, s: 1, t: "READY",
        d: { session_id: "sess-start", user: { id: "bot-start", username: "osr-start" } },
      }),
    });
    await waitFor(() => logs.some((line) => /Discord ready as osr-start/.test(line)));
    assert.equal(runtime.bot.selfId, "bot-start");
    assert.equal(Array.isArray(runtime.config.allowedChannels), true);
    assert.equal(errors.length, 0);
  } finally {
    await runtime.close();
  }
});
