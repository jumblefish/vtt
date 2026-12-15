/* Discord message routing, filtering, and per-channel FIFO queues.

   The gateway stays responsive: message handling is queued and runs
   asynchronously against the bridge. Bridge commands are serialized per channel
   and capped to prevent a flood from piling up indefinitely. */

import { BRIDGE_OFFLINE_MESSAGE } from "../../src/discord/bridge-protocol.js";

const MAX_COMMAND_CHARS = 500;

export function createBot({
  config,
  api,
  bridge,
  onError = () => {},
  now = () => Date.now(),
} = {}) {
  if (!config || !api || !bridge) throw new Error("createBot needs config, api, and bridge.");
  const queues = new Map();
  const prefix = config.commandPrefix;
  const allowedChannels = config.allowedChannelSet
    ?? new Set(Array.isArray(config.allowedChannels) ? config.allowedChannels : []);
  let selfId = null;

  function setSelfId(id) {
    selfId = id || null;
  }

  function shouldHandle(message, explicitSelfId = selfId) {
    if (!message || typeof message !== "object") return false;
    if (message.author?.bot) return false;
    if (message.webhook_id) return false;
    if (explicitSelfId && message.author?.id === explicitSelfId) return false;
    const channelId = String(message.channel_id ?? "");
    const isDm = !message.guild_id;
    if (isDm) {
      if (config.allowDms !== true) return false;
    } else if (!allowedChannels.has(channelId)) {
      return false;
    }
    const content = String(message.content ?? "");
    if (!content.startsWith(prefix)) return false;
    return true;
  }

  async function processMessage(message, explicitSelfId = selfId) {
    if (!message || !message.channel_id || !message.author?.id) return;
    const channelId = String(message.channel_id);
    const content = String(message.content ?? "").slice(prefix.length).trim();
    if (!content) {
      await api.sendChunked(
        channelId,
        `Type a command after ${prefix}. Try ${prefix}look or ${prefix}help.`,
        { replyTo: message.id },
      );
      return;
    }
    if (content.length > MAX_COMMAND_CHARS) {
      await api.sendChunked(
        channelId,
        `That command is too long (${MAX_COMMAND_CHARS} characters maximum).`,
        { replyTo: message.id },
      );
      return;
    }

    try {
      await api.triggerTyping?.(channelId);
    } catch { /* typing is optional */ }

    let response;
    try {
      response = await bridge.sendCommand({
        requestId: message.id ? `discord-${message.id}` : undefined,
        discord: {
          userId: String(message.author.id),
          username: message.author.username ?? message.author.global_name ?? "",
          channelId,
          guildId: message.guild_id ?? null,
        },
        text: content,
        receivedAt: new Date(now()).toISOString(),
      });
    } catch (error) {
      onError(error);
      await api.sendChunked(channelId, "The bridge could not process that command.", { replyTo: message.id });
      return;
    }

    const reply = typeof response?.message === "string" && response.message.trim()
      ? response.message
      : BRIDGE_OFFLINE_MESSAGE;
    try {
      await api.sendChunked(channelId, reply, { replyTo: message.id });
    } catch (error) {
      onError(error);
    }
  }

  function handleMessage(message, explicitSelfId = selfId) {
    if (!shouldHandle(message, explicitSelfId)) return false;
    const channelId = String(message.channel_id);
    let state = queues.get(channelId);
    if (!state) {
      state = { tail: Promise.resolve(), pending: 0 };
      queues.set(channelId, state);
    }
    if (state.pending >= config.maxQueuePerChannel) {
      Promise.resolve(api.sendChunked(
        channelId,
        "I'm still working through the previous commands in this channel; try again in a moment.",
        { replyTo: message.id },
      )).catch((error) => onError(error));
      return false;
    }
    state.pending += 1;
    state.tail = state.tail
      .then(() => processMessage(message, explicitSelfId))
      .catch((error) => onError(error))
      .finally(() => {
        state.pending -= 1;
        if (state.pending <= 0) queues.delete(channelId);
      });
    return true;
  }

  return {
    handleMessage,
    processMessage,
    shouldHandle,
    setSelfId,
    get selfId() { return selfId; },
    get queues() { return queues; },
  };
}
