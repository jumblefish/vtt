/* Local Discord bridge: server security and browser-client execution. */

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeState } from "../src/core.js";
import { createBridgeServer } from "../tools/discord-bot/bridge-server.js";
import { DiscordBridgeClient } from "../src/discord/bridge-client.js";
import { createSettingsStore } from "../src/discord/settings.js";
import { bindUser } from "../src/discord/mapping.js";
import { createMemoryStorage } from "./helpers/memory-storage.js";

const PLAYER = "player_aria";
const USER = "123456789012345678";
const TOKEN = "bridge-test-token";
const APP_ORIGIN = "http://app.test";

function gameState() {
  return normalizeState({
    map: {
      grid: { size: 40 },
      notes: {
        items: [{
          id: "note_torch", x: 120, y: 100, text: "A burning torch", showToPlayers: true,
          item: {
            itemId: "torch", name: "Torch", description: "A burning brand.",
            isTakeable: true, onUseEffect: "light", weight: 100,
          },
        }],
      },
    },
    tokens: [{ id: "token_aria", name: "Aria", type: "player", x: 100, y: 100, r: 40 }],
    players: [{
      id: PLAYER, name: "Aria", playerName: "Alex", tokenId: "token_aria",
      hp: { current: 8, max: 8 }, abilities: { dex: 16 }, ac: 16,
    }],
  });
}

function fakeStore(state) {
  return {
    state,
    commits: [],
    commit(events) { this.commits.push([...(Array.isArray(events) ? events : [events])]); },
  };
}

function mappedSettings(url, userId = USER, playerId = PLAYER) {
  const store = createSettingsStore({ storage: createMemoryStorage() });
  store.update((draft) => {
    draft.enabled = true;
    draft.bridgeUrl = url;
    draft.pairingToken = TOKEN;
    bindUser(draft, userId, playerId, { discordLabel: "Alex" });
    return draft;
  });
  return store;
}

function waitFor(predicate, timeoutMs = 3000, intervalMs = 20) {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      try {
        const value = predicate();
        if (value) return resolve(value);
      } catch (error) {
        return reject(error);
      }
      if (Date.now() > deadline) return reject(new Error("Timed out waiting for condition."));
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

async function connectClient(store, settings, options = {}) {
  const client = new DiscordBridgeClient(store, settings, {
    retryBaseMs: 25,
    retryMaxMs: 100,
    ...options,
  });
  client.connect();
  await waitFor(() => client.status === "connected");
  return client;
}

/* --------------------------------------------------------------------------
   Server security and protocol
   -------------------------------------------------------------------------- */

test("health requires a bearer token, allowed origin, and matching protocol", async (t) => {
  const server = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => server.stop());
  const { url } = await server.start();

  const goodHeaders = {
    Authorization: `Bearer ${TOKEN}`,
    "X-Bridge-Protocol": "1",
    Origin: APP_ORIGIN,
  };
  const health = await fetch(`${url}/health`, { headers: goodHeaders });
  assert.equal(health.status, 200);
  const body = await health.json();
  assert.equal(body.ok, true);
  assert.equal(body.connected, false);
  assert.equal(JSON.stringify(body).includes(TOKEN), false);

  assert.equal((await fetch(`${url}/health`)).status, 401);
  assert.equal((await fetch(`${url}/health`, { headers: { ...goodHeaders, Authorization: "Bearer wrong" } })).status, 401);
  assert.equal((await fetch(`${url}/health`, { headers: { Authorization: `Bearer ${TOKEN}`, "X-Bridge-Protocol": "1" } })).status, 200, "non-browser clients without Origin are allowed");
  assert.equal((await fetch(`${url}/health`, { headers: { ...goodHeaders, Origin: "http://evil.test" } })).status, 403);
  assert.equal((await fetch(`${url}/health`, { headers: { ...goodHeaders, "X-Bridge-Protocol": "2" } })).status, 426);
  assert.equal((await fetch(`${url}/health`, { headers: { ...goodHeaders, "X-Bridge-Protocol": "not-a-number" } })).status, 426);

  assert.equal((await fetch(`${url}/health`, { method: "OPTIONS", headers: { Origin: APP_ORIGIN } })).status, 204);
  assert.equal((await fetch(`${url}/health`, { method: "OPTIONS", headers: { Origin: "http://evil.test" } })).status, 403);
});

test("the bridge has no active GM until a browser connects", async (t) => {
  const server = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => server.stop());
  const { url } = await server.start();
  const result = await server.sendCommand({ discord: { userId: USER }, text: "take torch", requestId: "offline-1" });
  assert.equal(result.status, "offline");
  assert.match(result.message, /not connected/i);
  assert.equal(server.active, null);
});

test("the AI endpoint proxies only when a handler is configured", async (t) => {
  let received = null;
  const server = createBridgeServer({
    port: 0,
    token: TOKEN,
    allowedOrigins: [APP_ORIGIN],
    onAiInterpret: async (body) => {
      received = body;
      return { type: "intent", verb: "pickup", direct: "torch" };
    },
  });
  t.after(() => server.stop());
  const { url } = await server.start();
  const headers = {
    Authorization: `Bearer ${TOKEN}`,
    "X-Bridge-Protocol": "1",
    "Content-Type": "application/json",
    Origin: APP_ORIGIN,
  };
  const response = await fetch(`${url}/ai/interpret`, {
    method: "POST", headers, body: JSON.stringify({ requestId: "ai-1", discordUserId: USER, text: "grab the torch", context: {} }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { type: "intent", verb: "pickup", direct: "torch" });
  assert.equal(received.text, "grab the torch");

  const noAi = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => noAi.stop());
  const noAiUrl = (await noAi.start()).url;
  const disabled = await fetch(`${noAiUrl}/ai/interpret`, {
    method: "POST", headers, body: JSON.stringify({ text: "look", context: {} }),
  });
  assert.equal(disabled.status, 503);
});

/* --------------------------------------------------------------------------
   Browser client execution
   -------------------------------------------------------------------------- */

test("a mapped Discord command executes against live state and commits events", async (t) => {
  const server = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => server.stop());
  const { url } = await server.start();
  const store = fakeStore(gameState());
  const settings = mappedSettings(url);
  const client = await connectClient(store, settings);
  t.after(() => client.disconnect());

  const response = await server.sendCommand({
    requestId: "req-take", discord: { userId: USER, username: "Alex" }, text: "take torch",
  });
  assert.equal(response.status, "ok");
  assert.equal(response.requestId, "req-take");
  assert.match(response.message, /Picked up Torch/);
  assert.equal(store.state.players[0].inventory[0].name, "Torch");
  assert.equal(store.state.map.notes.items.length, 0);
  assert.equal(store.state.commands.log.at(-1).actor, "Aria");
  assert.equal(store.state.commands.log.at(-1).ok, true);
  assert.ok(store.commits.length >= 1);
  assert.ok(store.commits.at(-1).includes("commands"));
  assert.ok(store.commits.at(-1).includes("players"));
  assert.equal(JSON.stringify(store.state).includes(TOKEN), false);
});

test("an unmapped user changes nothing and gets the mapping message", async (t) => {
  const server = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => server.stop());
  const { url } = await server.start();
  const store = fakeStore(gameState());
  const settings = mappedSettings(url);
  const client = await connectClient(store, settings);
  t.after(() => client.disconnect());
  const before = JSON.stringify(store.state);

  const response = await server.sendCommand({
    discord: { userId: "999999999999999999" }, text: "take torch",
  });
  assert.equal(response.status, "unmapped");
  assert.match(response.message, /Ask the GM/);
  assert.equal(JSON.stringify(store.state), before);
  assert.equal(store.commits.length, 0);
});

test("duplicate request ids return the cached result without executing twice", async (t) => {
  const server = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => server.stop());
  const { url } = await server.start();
  const store = fakeStore(gameState());
  const settings = mappedSettings(url);
  const client = await connectClient(store, settings);
  t.after(() => client.disconnect());

  const first = await server.sendCommand({
    requestId: "req-dup", discord: { userId: USER }, text: "take torch",
  });
  const logLength = store.state.commands.log.length;
  const inventoryLength = store.state.players[0].inventory.length;
  const second = await server.sendCommand({
    requestId: "req-dup", discord: { userId: USER }, text: "take torch",
  });
  assert.equal(first.status, "ok");
  assert.equal(second.status, "ok");
  assert.equal(second.message, first.message);
  assert.equal(store.state.commands.log.length, logLength, "no second command-log entry");
  assert.equal(store.state.players[0].inventory.length, inventoryLength, "no second pickup");
});

/* --------------------------------------------------------------------------
   Ownership, timeout, reconnect
   -------------------------------------------------------------------------- */

test("only one GM window owns the bridge; a second receives conflict", async (t) => {
  const server = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => server.stop());
  const { url } = await server.start();
  const settings = mappedSettings(url);
  const first = await connectClient(fakeStore(gameState()), settings);
  t.after(() => first.disconnect());
  const second = new DiscordBridgeClient(fakeStore(gameState()), settings, { retryBaseMs: 25 });
  t.after(() => second.disconnect());
  second.connect();
  await waitFor(() => second.status === "conflict");
  assert.match(second.statusMessage, /Another GM window/);
  assert.equal(first.status, "connected");
  assert.equal(server.active !== null, true);
});

test("a silent browser request times out with a clear reply", async (t) => {
  const server = createBridgeServer({
    port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN], commandTimeoutMs: 100, pingIntervalMs: 50,
  });
  t.after(() => server.stop());
  const { url } = await server.start();
  const controller = new AbortController();
  const response = await fetch(`${url}/vtt/events`, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "X-Bridge-Protocol": "1",
      Origin: APP_ORIGIN,
    },
    signal: controller.signal,
  });
  assert.equal(response.status, 200);
  await waitFor(() => server.active !== null);
  const reader = response.body.getReader();
  const result = await server.sendCommand({ requestId: "timeout-1", discord: { userId: USER }, text: "look" });
  assert.equal(result.status, "timeout");
  assert.match(result.message, /did not respond/);
  controller.abort();
  try { await reader.cancel(); } catch { /* ignore */ }
});

test("the client reconnects after a bridge restart and keeps executing", async (t) => {
  const firstServer = createBridgeServer({ port: 0, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  const started = await firstServer.start();
  const port = started.port;
  t.after(() => firstServer.stop());
  const store = fakeStore(gameState());
  const settings = mappedSettings(started.url);
  const client = await connectClient(store, settings);
  t.after(() => client.disconnect());
  assert.equal(client.status, "connected");

  await firstServer.stop();
  await waitFor(() => client.status !== "connected", 1500);

  const secondServer = createBridgeServer({ port, token: TOKEN, allowedOrigins: [APP_ORIGIN] });
  t.after(() => secondServer.stop());
  await secondServer.start();
  await waitFor(() => client.status === "connected", 3000);
  const response = await secondServer.sendCommand({
    discord: { userId: USER }, text: "look",
  });
  assert.equal(response.status, "ok");
  assert.match(response.message, /You see:/);
});
