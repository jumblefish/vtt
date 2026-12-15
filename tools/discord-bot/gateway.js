/* Minimal Discord Gateway client using Node's built-in WebSocket.

   Handles the subset needed for a text bot: hello, identify/resume, heartbeat
   with ACK tracking, READY session tracking, dispatch, reconnect/backoff, and
   graceful shutdown. Socket/timer factories are injectable for node:test. */

export const GATEWAY_OPCODES = {
  DISPATCH: 0,
  HEARTBEAT: 1,
  IDENTIFY: 2,
  RESUME: 6,
  RECONNECT: 7,
  INVALID_SESSION: 9,
  HELLO: 10,
  HEARTBEAT_ACK: 11,
};

export const DEFAULT_GATEWAY_URL = "wss://gateway.discord.gg/?v=10&encoding=json";

const FATAL_CLOSE_CODES = new Set([4004, 4010, 4011, 4012, 4013, 4014]);
const INVALID_SESSION_CLOSE_CODES = new Set([4007, 4009]);

function gatewayUrlWithParams(url) {
  if (!url) return DEFAULT_GATEWAY_URL;
  if (url.includes("?")) return url;
  return `${url.replace(/\/$/, "")}/?v=10&encoding=json`;
}

function defaultSocketFactory(url) {
  if (typeof WebSocket !== "function") {
    throw new Error("Node 22+ with global WebSocket is required for the Discord Gateway.");
  }
  return new WebSocket(url);
}

export class DiscordGatewayClient {
  constructor({
    token,
    intents,
    gatewayUrl = DEFAULT_GATEWAY_URL,
    socketFactory = defaultSocketFactory,
    onDispatch = () => {},
    onReady = () => {},
    onStatus = () => {},
    onError = () => {},
    heartbeatJitter = 0.1,
    reconnectBaseMs = 1000,
    reconnectMaxMs = 30_000,
    random = () => Math.random(),
    now = () => Date.now(),
  } = {}) {
    if (!token) throw new Error("A Discord bot token is required for the gateway.");
    this.token = token;
    this.intents = Number(intents) || 0;
    this.gatewayUrl = gatewayUrl;
    this.socketFactory = socketFactory;
    this.onDispatch = onDispatch;
    this.onReady = onReady;
    this.onStatus = onStatus;
    this.onError = onError;
    this.heartbeatJitter = heartbeatJitter;
    this.reconnectBaseMs = reconnectBaseMs;
    this.reconnectMaxMs = reconnectMaxMs;
    this.random = random;
    this.now = now;

    this.socket = null;
    this.sequence = null;
    this.sessionId = null;
    this.resumeGatewayUrl = null;
    this.user = null;
    this.stopped = true;
    this.status = "idle";
    this.heartbeatInterval = 0;
    this.heartbeatTimer = null;
    this.awaitingAck = false;
    this.reconnectTimer = null;
    this.reconnectDelay = reconnectBaseMs;
    this.resumeOnNextHello = false;
    this.hasConnected = false;
  }

  setStatus(status, message = "") {
    this.status = status;
    this.onStatus(status, message);
  }

  report(error) {
    try { this.onError(error); } catch { /* listener failure must not break the socket */ }
  }

  start() {
    if (!this.stopped && this.socket) return;
    this.stopped = false;
    this.resumeOnNextHello = false;
    this.reconnectDelay = this.reconnectBaseMs;
    this.connect({ resume: false });
  }

  stop() {
    this.stopped = true;
    this.clearHeartbeat();
    this.clearReconnectTimer();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try { socket.close(1000); } catch { /* ignore */ }
    }
    this.setStatus("stopped");
  }

  clearHeartbeat() {
    if (this.heartbeatTimer) clearTimeout(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.awaitingAck = false;
  }

  clearReconnectTimer() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  scheduleReconnect({ resume = false, delay = this.reconnectDelay } = {}) {
    if (this.stopped || this.reconnectTimer) return;
    const wait = Math.max(0, Math.min(this.reconnectMaxMs, delay));
    this.reconnectDelay = Math.min(this.reconnectMaxMs, Math.max(this.reconnectBaseMs, Math.round(this.reconnectDelay * 1.7)));
    this.setStatus("reconnecting");
    const timer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.stopped) this.connect({ resume });
    }, wait);
    timer.unref?.();
    this.reconnectTimer = timer;
  }

  connect({ resume = false } = {}) {
    if (this.stopped) return;
    this.clearReconnectTimer();
    this.clearHeartbeat();
    this.resumeOnNextHello = Boolean(resume && this.sessionId);
    this.setStatus(this.hasConnected ? "reconnecting" : "connecting");
    const usingResume = this.resumeOnNextHello && this.resumeGatewayUrl;
    const url = gatewayUrlWithParams(usingResume ? this.resumeGatewayUrl : this.gatewayUrl);
    let socket;
    try {
      socket = this.socketFactory(url);
    } catch (error) {
      this.report(error);
      this.scheduleReconnect({ resume: false });
      return;
    }
    this.socket = socket;
    const onOpen = () => {
      if (this.socket === socket && !this.stopped) this.setStatus(this.hasConnected ? "reconnecting" : "connecting");
    };
    const onMessage = (event) => {
      if (this.socket !== socket) return;
      this.handleMessage(event?.data);
    };
    const onClose = (event) => {
      if (this.socket !== socket) return;
      this.handleClose(event);
    };
    const onError = () => {
      // Most errors are followed by a close event; report but let close decide.
      this.report(new Error("Discord gateway socket error."));
    };
    socket.addEventListener("open", onOpen);
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", onClose);
    socket.addEventListener("error", onError);
  }

  send(payload) {
    const socket = this.socket;
    if (!socket) return false;
    if (typeof socket.readyState === "number" && socket.readyState !== 1) return false;
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      this.report(error);
      this.reconnectNow({ resume: Boolean(this.sessionId) });
      return false;
    }
  }

  reconnectNow({ resume = true } = {}) {
    if (this.stopped) return;
    this.clearHeartbeat();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try { socket.close(4000); } catch { /* ignore */ }
    }
    this.scheduleReconnect({ resume: Boolean(resume && this.sessionId) });
  }

  handleHeartbeatMiss() {
    this.reconnectNow({ resume: Boolean(this.sessionId) });
  }

  startHeartbeat(intervalMs) {
    this.clearHeartbeat();
    this.heartbeatInterval = Math.max(1, Number(intervalMs) || 0);
    const jitter = Math.max(0, Math.min(1, Number(this.heartbeatJitter) || 0));
    const firstDelay = Math.floor(this.heartbeatInterval * jitter * this.random());
    this.heartbeatTimer = setTimeout(() => {
      this.heartbeatTimer = null;
      this.sendHeartbeat();
    }, Math.max(0, firstDelay));
    this.heartbeatTimer.unref?.();
  }

  sendHeartbeat() {
    if (this.stopped || !this.socket) return;
    if (this.awaitingAck) {
      this.handleHeartbeatMiss();
      return;
    }
    if (!this.send({ op: GATEWAY_OPCODES.HEARTBEAT, d: this.sequence })) return;
    this.awaitingAck = true;
    this.heartbeatTimer = setTimeout(() => {
      this.heartbeatTimer = null;
      this.sendHeartbeat();
    }, this.heartbeatInterval);
    this.heartbeatTimer.unref?.();
  }

  sendIdentify() {
    return this.send({
      op: GATEWAY_OPCODES.IDENTIFY,
      d: {
        token: this.token,
        intents: this.intents,
        properties: { os: process.platform ?? "unknown", browser: "osr-vtt", device: "osr-vtt" },
      },
    });
  }

  sendResume() {
    return this.send({
      op: GATEWAY_OPCODES.RESUME,
      d: { token: this.token, session_id: this.sessionId, seq: this.sequence },
    });
  }

  handleMessage(raw) {
    let payload;
    try {
      payload = typeof raw === "string" ? JSON.parse(raw) : JSON.parse(String(raw));
    } catch (error) {
      this.report(new Error("Discord gateway sent invalid JSON."));
      return;
    }
    if (!payload || typeof payload !== "object") return;
    if (Number.isInteger(payload.s)) this.sequence = payload.s;

    switch (payload.op) {
      case GATEWAY_OPCODES.HELLO: {
        const interval = payload.d?.heartbeat_interval;
        this.startHeartbeat(interval);
        if (this.resumeOnNextHello && this.sessionId) this.sendResume();
        else this.sendIdentify();
        this.resumeOnNextHello = false;
        break;
      }
      case GATEWAY_OPCODES.HEARTBEAT:
        this.send({ op: GATEWAY_OPCODES.HEARTBEAT, d: this.sequence });
        break;
      case GATEWAY_OPCODES.HEARTBEAT_ACK:
        this.awaitingAck = false;
        break;
      case GATEWAY_OPCODES.RECONNECT:
        this.reconnectNow({ resume: Boolean(this.sessionId) });
        break;
      case GATEWAY_OPCODES.INVALID_SESSION: {
        const resumable = payload.d === true;
        if (!resumable) {
          this.sessionId = null;
          this.sequence = null;
          this.resumeGatewayUrl = null;
        }
        this.reconnectNow({ resume: resumable && Boolean(this.sessionId) });
        break;
      }
      case GATEWAY_OPCODES.DISPATCH: {
        if (payload.t === "READY") {
          this.sessionId = payload.d?.session_id ?? null;
          this.resumeGatewayUrl = payload.d?.resume_gateway_url ?? null;
          this.user = payload.d?.user ?? null;
          this.hasConnected = true;
          this.reconnectDelay = this.reconnectBaseMs;
          this.setStatus("connected");
          this.invoke(this.onReady, payload.d);
          return;
        }
        this.invoke(this.onDispatch, payload.t, payload.d);
        break;
      }
      default:
        break;
    }
  }

  invoke(handler, ...args) {
    try {
      const result = handler?.(...args);
      if (result && typeof result.then === "function") {
        result.catch((error) => this.report(error));
      }
    } catch (error) {
      this.report(error);
    }
  }

  handleClose(event) {
    if (this.socket === null) return;
    this.socket = null;
    this.clearHeartbeat();
    if (this.stopped) return;
    const code = Number(event?.code) || 1006;
    if (FATAL_CLOSE_CODES.has(code)) {
      this.setStatus("error");
      this.report(new Error(`Discord gateway closed with fatal code ${code}.`));
      this.stopped = true;
      return;
    }
    if (INVALID_SESSION_CLOSE_CODES.has(code)) {
      this.sessionId = null;
      this.sequence = null;
      this.resumeGatewayUrl = null;
    }
    this.scheduleReconnect({ resume: Boolean(this.sessionId) });
  }
}
