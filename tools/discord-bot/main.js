/* Optional Discord text bot companion.

   Starts the authenticated local bridge, connects to Discord's Gateway using
   Node 22+ built-in WebSocket/fetch, and forwards allowlisted channel messages
   through the bridge to the GM browser. No npm dependencies. */

import { pathToFileURL } from "node:url";
import { parseConfig, usageText, DiscordConfigError } from "./config.js";
import { createBridgeServer } from "./bridge-server.js";
import { createDiscordApi } from "./discord-api.js";
import { createAiProvider } from "./ai-provider.js";
import { DiscordGatewayClient } from "./gateway.js";
import { createBot } from "./bot.js";

export async function runBot({
  env = process.env,
  fetchImpl = typeof fetch === "function" ? fetch.bind(globalThis) : null,
  socketFactory = undefined,
  log = (...args) => console.log(...args),
  logError = (...args) => console.error(...args),
} = {}) {
  const config = parseConfig(env);
  if (!socketFactory && typeof WebSocket !== "function") {
    throw new Error("Node 22+ with global WebSocket/fetch is required for the Discord companion.");
  }
  if (!fetchImpl) throw new Error("This Node runtime does not provide fetch.");

  const aiProvider = createAiProvider({
    ...(config.ai ?? {}),
    fetchImpl,
  });
  const bridge = createBridgeServer({
    host: config.bridgeHost,
    port: config.bridgePort,
    token: config.bridgeToken,
    allowedOrigins: config.appOrigins,
    onAiInterpret: aiProvider.available ? (request) => aiProvider.interpret(request) : null,
  });
  let started;
  try {
    started = await bridge.start();
  } catch (error) {
    logError(`Could not start the local bridge: ${error.message}`);
    throw error;
  }

  log("OSR Remote VTT — Discord companion");
  log(`Bridge: ${started.url}`);
  if (config.bridgeToken) {
    log("Pairing token: configured via OSR_BRIDGE_TOKEN (not printed).");
  } else {
    log(`Pairing token (shown once; enter it in the GM Discord settings): ${bridge.token}`);
  }
  log(aiProvider.available
    ? `AI interpreter: enabled (model ${config.ai.model}).`
    : "AI interpreter: disabled (OSR_AI_URL, OSR_AI_KEY, and OSR_AI_MODEL must all be set).");
  log("Waiting for the GM browser and Discord…");

  const api = createDiscordApi({ token: config.token, fetchImpl });
  const bot = createBot({
    config,
    api,
    bridge,
    onError: (error) => logError(`[discord] ${error?.message || "unknown error"}`),
  });

  const gateway = new DiscordGatewayClient({
    token: config.token,
    intents: config.intents,
    socketFactory,
    onReady: (ready) => {
      bot.setSelfId(ready?.user?.id ?? null);
      log(`Discord ready as ${ready?.user?.username ?? "bot"} (${ready?.user?.id ?? "unknown id"}).`);
    },
    onDispatch: (type, data) => {
      if (type === "MESSAGE_CREATE") {
        bot.handleMessage(data, gateway.user?.id ?? null);
      }
    },
    onStatus: (status) => {
      if (status === "connected" || status === "reconnecting" || status === "stopped") {
        log(`[discord] gateway ${status}.`);
      }
    },
    onError: (error) => logError(`[discord gateway] ${error?.message || "unknown error"}`),
  });

  gateway.start();

  const close = async () => {
    gateway.stop();
    await bridge.stop();
  };
  return { config, api, aiProvider, bridge, gateway, bot, close };
}

async function main() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(usageText());
    return;
  }
  let runtime;
  try {
    runtime = await runBot();
  } catch (error) {
    console.error(error instanceof DiscordConfigError ? `Configuration error: ${error.message}` : error.message);
    console.error("Run with --help for environment variables.");
    process.exitCode = 1;
    return;
  }
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    await runtime.close();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  main().catch((error) => {
    console.error(error?.message || "Discord companion failed.");
    process.exitCode = 1;
  });
}
