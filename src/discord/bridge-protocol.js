/* Shared bridge protocol constants. Used by the GM browser client and the
   optional Node companion server. Tokens are never placed in URLs. */

export const BRIDGE_PROTOCOL_VERSION = 1;
export const BRIDGE_EVENTS = {
  HELLO: "hello",
  COMMAND: "command",
  PING: "ping",
  SEEN: "seen",
};
export const BRIDGE_HEADERS = {
  PROTOCOL: "X-Bridge-Protocol",
  AUTHORIZATION: "Authorization",
};
export const BRIDGE_ROUTES = {
  EVENTS: "/vtt/events",
  RESPOND: "/vtt/respond",
  AI: "/ai/interpret",
  HEALTH: "/health",
};
export const BRIDGE_OFFLINE_MESSAGE = "The GM table is not connected.";
