/* Dual-window synchronization over BroadcastChannel.

   The GM window owns state and publishes a player-safe projection. Heavy image
   assets are sent only when their signature changes; the player caches them by
   signature and rehydrates each snapshot. No backend, no polling. */

import { deepClone } from "./core.js";

export const CHANNEL_NAME = "osr-vtt.sync";
export const PROTOCOL_VERSION = 1;

/** Cheap content signature: length plus head and tail of the data URL. */
export function assetSignature(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl) return null;
  return `${dataUrl.length}:${dataUrl.slice(0, 64)}:${dataUrl.slice(-64)}`;
}

/**
 * Build the state a player window may see. GM-only notes, hidden tokens,
 * combat entries for hidden tokens, combat notes, and hidden names in the roll
 * log are removed; audio is forced off so a player window never double-chimes.
 * The input state is never mutated.
 */
export function projectPlayerState(state) {
  const hiddenTokens = state.tokens.filter((token) => token.hidden);
  const hiddenTokenIds = new Set(hiddenTokens.map((token) => token.id));
  const hiddenNames = hiddenTokens
    .map((token) => String(token.name || "").toLowerCase())
    .filter(Boolean);

  const log = (state.combat?.log ?? [])
    .filter((entry) => {
      const text = String(entry.text || "").toLowerCase();
      return !hiddenNames.some((name) => text.includes(name));
    })
    .map((entry) => ({ ...entry }));

  const combatItems = (state.combat?.items ?? [])
    .filter((item) => !item.tokenId || !hiddenTokenIds.has(item.tokenId))
    .map((item) => ({ ...item, notes: "" }));

  const players = (state.players ?? []).map((player) => {
    const projected = deepClone(player);
    delete projected.notes;
    projected.tokenId = player.tokenId && hiddenTokenIds.has(player.tokenId) ? null : player.tokenId;
    return projected;
  });

  return {
    schemaVersion: state.schemaVersion,
    meta: { ...state.meta },
    timers: deepClone(state.timers),
    map: {
      source: { ...state.map.source, dataUrl: "" },
      grid: { ...state.map.grid },
      overlay: { ...state.map.overlay, dataUrl: "" },
      notes: {
        enabled: state.map.notes.enabled,
        items: (state.map.notes.items ?? [])
          .filter((note) => note.showToPlayers === true)
          .map((note) => ({ ...note })),
      },
      fog: deepClone(state.map.fog),
    },
    tokens: state.tokens
      .filter((token) => !token.hidden)
      .map((token) => ({ ...token, image: "" })),
    combat: { ...state.combat, items: combatItems, log },
    audio: { enabled: false, volume: 0 },
    players,
    commands: deepClone(state.commands),
    dungeonTurn: { ...state.dungeonTurn },
    world: {
      ...deepClone(state.world),
      clock: { ...state.world.clock },
      weather: { ...state.world.weather },
    },
  };
}

/** Asset references for the parts of the state a player can see. */
export function collectPlayerAssets(state) {
  const tokens = [];
  for (const token of state.tokens) {
    if (token.hidden || !token.image) continue;
    const sig = assetSignature(token.image);
    if (sig) tokens.push({ id: token.id, sig });
  }
  return {
    map: state.map.source.kind === "data" ? assetSignature(state.map.source.dataUrl) : null,
    overlay: state.map.overlay.enabled ? assetSignature(state.map.overlay.dataUrl) : null,
    tokens,
  };
}

/** Assets to include in a message: only those whose signature changed. */
export function changedAssets(state, refs, previousRefs) {
  const assets = {};
  if (refs.map && refs.map !== previousRefs?.map) {
    assets.map = { sig: refs.map, dataUrl: state.map.source.dataUrl };
  }
  if (refs.overlay && refs.overlay !== previousRefs?.overlay) {
    assets.overlay = { sig: refs.overlay, dataUrl: state.map.overlay.dataUrl };
  }
  const previousTokens = new Map((previousRefs?.tokens ?? []).map((ref) => [ref.id, ref.sig]));
  const tokens = [];
  for (const ref of refs.tokens) {
    if (previousTokens.get(ref.id) === ref.sig) continue;
    const token = state.tokens.find((candidate) => candidate.id === ref.id);
    if (token) tokens.push({ id: ref.id, sig: ref.sig, dataUrl: token.image });
  }
  if (tokens.length) assets.tokens = tokens;
  return assets;
}

export function applyAssets(cache, assets) {
  if (assets?.map) cache.set(assets.map.sig, assets.map.dataUrl);
  if (assets?.overlay) cache.set(assets.overlay.sig, assets.overlay.dataUrl);
  for (const token of assets?.tokens ?? []) cache.set(token.sig, token.dataUrl);
}

/** Drop cached assets that the latest projection no longer references. */
export function pruneAssets(cache, refs) {
  const keep = new Set();
  if (refs?.map) keep.add(refs.map);
  if (refs?.overlay) keep.add(refs.overlay);
  for (const token of refs?.tokens ?? []) keep.add(token.sig);
  for (const key of [...cache.keys()]) {
    if (!keep.has(key)) cache.delete(key);
  }
}

/** Replace the blank asset slots in a projection with cached data URLs. */
export function hydratePlayerState(projected, refs, cache) {
  const state = deepClone(projected);
  if (refs?.map && cache.has(refs.map)) state.map.source.dataUrl = cache.get(refs.map);
  if (refs?.overlay && cache.has(refs.overlay)) state.map.overlay.dataUrl = cache.get(refs.overlay);
  for (const ref of refs?.tokens ?? []) {
    const token = state.tokens.find((candidate) => candidate.id === ref.id);
    if (token && cache.has(ref.sig)) token.image = cache.get(ref.sig);
  }
  return state;
}

function defaultChannelFactory(name) {
  if (typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(name);
  } catch {
    return null;
  }
}

/**
 * Create a sync endpoint. The GM publishes; a player acknowledges with a hello
 * and receives projections. Players never publish, so a player window cannot
 * mutate the GM session.
 */
export function createSyncManager({
  role = "gm",
  channelFactory = defaultChannelFactory,
  channelName = CHANNEL_NAME,
  debounceMs = 20,
  helloRetryMs = 1500,
  now = () => Date.now(),
  sessionId = null,
  getSnapshot = null,
} = {}) {
  const isGM = role === "gm";
  const session = sessionId ?? `session_${Math.random().toString(36).slice(2, 10)}`;
  const cache = new Map();

  let channel = null;
  let started = false;
  let status = "idle";
  let seq = 0;
  let lastSeq = 0;
  let lastGmSession = null;
  let previousRefs = null;
  let pending = null;
  let flushTimer = null;
  let helloTimer = null;

  let stateHandler = null;
  let statusHandler = null;
  let lastDelivery = null;

  function setStatus(next) {
    if (status === next) return;
    status = next;
    statusHandler?.(next);
  }

  function sendHello() {
    if (!channel) return;
    channel.postMessage({ type: "hello", protocol: PROTOCOL_VERSION, role, session });
  }

  function flush(forceAssets = false) {
    if (!channel || !isGM) return;
    const payload = pending ?? (getSnapshot ? getSnapshot() : null);
    if (!payload) return;
    pending = null;

    const projected = projectPlayerState(payload.state);
    const refs = collectPlayerAssets(payload.state);
    const assets = changedAssets(payload.state, refs, forceAssets ? null : previousRefs);
    previousRefs = refs;
    seq += 1;
    channel.postMessage({
      type: "state",
      protocol: PROTOCOL_VERSION,
      role: "gm",
      session,
      seq,
      sentAt: now(),
      state: projected,
      refs,
      assets,
      viewport: payload.viewport ?? null,
    });
  }

  function schedule(state, viewport) {
    if (!isGM) return;
    pending = { state, viewport };
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      flush();
    }, debounceMs);
    flushTimer.unref?.();
  }

  function handleMessage(event) {
    const message = event?.data;
    if (!message || message.protocol !== PROTOCOL_VERSION) return;

    if (isGM) {
      if (message.type === "hello" && message.role === "player") {
        setStatus("connected");
        flush(true);
      }
      return;
    }

    if (message.type !== "state" || message.role !== "gm") return;
    if (message.session === session) return;
    if (message.seq <= lastSeq) return;

    if (lastGmSession !== null && message.session !== lastGmSession) {
      // A different GM window took over; start from a clean asset cache.
      cache.clear();
      lastSeq = 0;
      if (message.seq <= lastSeq) return;
    }
    lastGmSession = message.session;
    lastSeq = message.seq;
    const receivedAt = now();
    lastDelivery = {
      seq: message.seq,
      sentAt: Number.isFinite(message.sentAt) ? message.sentAt : null,
      receivedAt,
      latency: Number.isFinite(message.sentAt) ? receivedAt - message.sentAt : null,
    };

    applyAssets(cache, message.assets);
    pruneAssets(cache, message.refs);
    const state = hydratePlayerState(message.state, message.refs, cache);
    setStatus("connected");
    if (helloTimer) {
      clearInterval(helloTimer);
      helloTimer = null;
    }
    stateHandler?.(state, message.viewport ?? null);
  }

  function start() {
    if (started) return;
    started = true;
    channel = channelFactory(channelName);
    if (!channel) {
      setStatus("unsupported");
      return;
    }
    if (typeof channel.addEventListener === "function") {
      channel.addEventListener("message", handleMessage);
    } else {
      channel.onmessage = handleMessage;
    }
    setStatus("waiting");

    if (isGM) {
      flush(true);
      return;
    }

    sendHello();
    helloTimer = setInterval(sendHello, helloRetryMs);
    helloTimer.unref?.();
  }

  function stop() {
    if (flushTimer) clearTimeout(flushTimer);
    if (helloTimer) clearInterval(helloTimer);
    flushTimer = null;
    helloTimer = null;
    started = false;
    pending = null;
    if (channel) {
      try { channel.close(); } catch { /* already closed */ }
    }
    channel = null;
    setStatus("idle");
  }

  return {
    get role() { return role; },
    get sessionId() { return session; },
    get status() { return status; },
    get supported() { return Boolean(channel); },
    get seq() { return seq; },
    get lastSeq() { return lastSeq; },
    get lastDelivery() { return lastDelivery; },
    get cachedAssets() { return cache.size; },
    onState(handler) { stateHandler = handler; },
    onStatus(handler) { statusHandler = handler; },
    publish(state, viewport) { schedule(state, viewport); },
    broadcastNow() { flush(true); },
    start,
    stop,
  };
}
