/**
 * Zero-Backend Host-Authoritative Star-Topology LAN Helper
 *
 * Key properties:
 * - Short room key: default <= 4 characters (4-digit numeric code, e.g. "4827"),
 *   unless explicitly customized by the game author via `maxCodeLength`.
 * - Host-Authoritative Star Topology: Host manages `peers` map up to `maxPlayers - 1`
 *   guests, handles room capacity enforcement ("room-full"), and coordinates/broadcasts
 *   authoritative game state.
 * - Trickle ICE WebRTC DataChannel with China-friendly STUN (no Google STUN stall)
 *   for fast direct LAN P2P, plus race-free WSS relay fallback for AP-isolated Wi-Fi.
 * - Optional custom host / signaling WebSocket endpoint (`brokerUrl`, e.g. LAN IP).
 * - Built-in heartbeat Ping/Pong, real-time RTT (ms), and structured stage diagnostics.
 */

export const DEFAULT_BROKER_URL = "wss://broker.emqx.io:8084/mqtt";

export async function detectLocalLanHost() {
  if (typeof fetch !== "function" || typeof location === "undefined") {
    return { isLocalHost: false, wsUrl: DEFAULT_BROKER_URL, rooms: [] };
  }
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 1200) : null;
  try {
    const res = await fetch("./api/lan-info", {
      cache: "no-store",
      signal: ctrl?.signal,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.ok && data.wsPath) {
        const wsProto = location.protocol === "https:" ? "wss:" : "ws:";
        return {
          isLocalHost: true,
          wsUrl: `${wsProto}//${location.host}${data.wsPath}`,
          rooms: Array.isArray(data.rooms) ? data.rooms : [],
        };
      }
    }
  } catch {
    // Not running under local lan-host.mjs
  } finally {
    if (timer) clearTimeout(timer);
  }
  return { isLocalHost: false, wsUrl: DEFAULT_BROKER_URL, rooms: [] };
}

const ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.miwifi.com:3478" },
    { urls: "stun:stun.qq.com:3478" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ],
};

const enc = new TextEncoder();
const dec = new TextDecoder();

function encodeVarInt(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return out;
}

function encodeUtf8Str(str) {
  const bytes = enc.encode(str);
  return [(bytes.length >> 8) & 0xff, bytes.length & 0xff, ...bytes];
}

function buildMqttConnect(clientId) {
  const vh = [...encodeUtf8Str("MQTT"), 4, 0x02, 0x00, 60];
  const pl = encodeUtf8Str(clientId);
  const rem = vh.length + pl.length;
  return new Uint8Array([0x10, ...encodeVarInt(rem), ...vh, ...pl]);
}

function buildMqttSubscribe(packetId, topic) {
  const vh = [(packetId >> 8) & 0xff, packetId & 0xff];
  const pl = [...encodeUtf8Str(topic), 0x00];
  const rem = vh.length + pl.length;
  return new Uint8Array([0x82, ...encodeVarInt(rem), ...vh, ...pl]);
}

function buildMqttPublish(topic, text) {
  const vh = encodeUtf8Str(topic);
  const pl = Array.from(enc.encode(text));
  const rem = vh.length + pl.length;
  return new Uint8Array([0x30, ...encodeVarInt(rem), ...vh, ...pl]);
}

const MQTT_PINGREQ = new Uint8Array([0xc0, 0x00]);

function concatBytes(a, b) {
  if (!a.length) return b;
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function consumeMqttPackets(buf) {
  const msgs = [];
  let offset = 0;
  while (offset < buf.length) {
    const start = offset;
    const type = buf[offset] >> 4;
    const flags = buf[offset] & 0x0f;
    offset += 1;

    let mult = 1;
    let remLen = 0;
    let b = 0;
    let completeHeader = false;
    while (offset < buf.length) {
      b = buf[offset++];
      remLen += (b & 0x7f) * mult;
      mult *= 128;
      if ((b & 0x80) === 0) {
        completeHeader = true;
        break;
      }
    }
    if (!completeHeader || offset + remLen > buf.length) {
      return { msgs, rest: buf.subarray(start) };
    }

    const end = offset + remLen;
    if (type === 3) {
      const tLen = (buf[offset] << 8) | buf[offset + 1];
      let p = offset + 2;
      const topic = dec.decode(buf.subarray(p, p + tLen));
      p += tLen;
      if ((flags & 0x06) !== 0) p += 2;
      const payload = dec.decode(buf.subarray(p, end));
      msgs.push({ type, topic, payload });
    } else {
      msgs.push({ type });
    }
    offset = end;
  }
  return { msgs, rest: new Uint8Array(0) };
}

class MiniMqttClient {
  constructor(url, clientId, onJsonMessage, onClose) {
    this.url = url;
    this.clientId = clientId;
    this.onJsonMessage = onJsonMessage;
    this.onClose = onClose;
    this.ws = null;
    this.ready = false;
    this.pingTimer = null;
    this.closed = false;
    this._rxBuf = new Uint8Array(0);
  }

  connectAndSubscribe(topic) {
    return new Promise((resolve, reject) => {
      let ws;
      try {
        ws = new WebSocket(this.url, "mqtt");
      } catch (err) {
        reject(err);
        return;
      }
      ws.binaryType = "arraybuffer";
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error(`信令服务器连接超时 (${this.url})`));
        }
      }, 7000);

      ws.onopen = () => {
        ws.send(buildMqttConnect(this.clientId));
      };

      ws.onmessage = (ev) => {
        const chunk = new Uint8Array(ev.data);
        this._rxBuf = concatBytes(this._rxBuf, chunk);
        const { msgs, rest } = consumeMqttPackets(this._rxBuf);
        this._rxBuf = rest;

        for (const pkt of msgs) {
          if (pkt.type === 2) {
            ws.send(buildMqttSubscribe(1, topic));
          } else if (pkt.type === 9) {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              this.ws = ws;
              this.ready = true;
              this.pingTimer = setInterval(() => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                  this.ws.send(MQTT_PINGREQ);
                }
              }, 25000);
              resolve();
            }
          } else if (pkt.type === 3) {
            try {
              this.onJsonMessage(JSON.parse(pkt.payload));
            } catch {
              // ignore non-JSON
            }
          }
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`无法连接信令服务器 (${this.url})`));
        }
      };

      ws.onclose = () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error(`信令连接意外关闭 (${this.url})`));
          return;
        }
        this.ready = false;
        clearInterval(this.pingTimer);
        if (!this.closed && this.onClose) this.onClose();
      };
    });
  }

  publish(topic, obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(buildMqttPublish(topic, JSON.stringify(obj)));
    return true;
  }

  close() {
    this.closed = true;
    this.ready = false;
    clearInterval(this.pingTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

class LocalWsSignalClient {
  constructor(url, onJsonMessage, onClose) {
    this.url = url;
    this.onJsonMessage = onJsonMessage;
    this.onClose = onClose;
    this.ws = null;
    this.ready = false;
    this.pingTimer = null;
    this.closed = false;
  }

  connectAndSubscribe(topic, roomMeta = null) {
    return new Promise((resolve, reject) => {
      let ws;
      try {
        ws = new WebSocket(this.url);
      } catch (err) {
        reject(err);
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close();
          } catch {
            // ignore
          }
          reject(new Error(`本地局域网信令连接超时 (${this.url})`));
        }
      }, 5000);

      ws.onopen = () => {
        ws.send(JSON.stringify({ op: "subscribe", topic, roomMeta }));
      };

      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.op === "subscribed") {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            this.ws = ws;
            this.ready = true;
            this.pingTimer = setInterval(() => {
              if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                this.ws.send(JSON.stringify({ op: "ping", ts: Date.now() }));
              }
            }, 25000);
            resolve();
          }
        } else if (msg.op === "message") {
          this.onJsonMessage(msg.payload);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error(`无法连接本地局域网信令 (${this.url})`));
        }
      };

      ws.onclose = () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error(`本地局域网信令连接关闭 (${this.url})`));
          return;
        }
        this.ready = false;
        clearInterval(this.pingTimer);
        if (!this.closed && this.onClose) this.onClose();
      };
    });
  }

  publish(topic, obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ op: "publish", topic, payload: obj }));
    return true;
  }

  close() {
    this.closed = true;
    this.ready = false;
    clearInterval(this.pingTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}

export function normalizeBrokerUrl(input) {
  const raw = String(input || "").trim();
  if (!raw) return DEFAULT_BROKER_URL;

  let url = raw;
  if (!/^wss?:\/\//i.test(url)) {
    const isHttpsPage =
      typeof location !== "undefined" && location.protocol === "https:";
    const proto = isHttpsPage ? "wss://" : "ws://";
    const hasPath = url.includes("/");
    const hasPort = /:\d+($|\/)/.test(url);
    url = `${proto}${url}${hasPort ? "" : ":8084"}${hasPath ? "" : "/mqtt"}`;
  }

  if (
    typeof location !== "undefined" &&
    location.protocol === "https:" &&
    url.startsWith("ws://")
  ) {
    throw new Error(
      "当前页面为 HTTPS，浏览器禁止直连明文 ws:// 内网 IP；请改用 wss:// 或通过局域网 HTTP 打开游戏"
    );
  }
  return url;
}

function generateShortCode(length = 4) {
  const digits = "0123456789";
  const buf = new Uint32Array(length);
  crypto.getRandomValues(buf);
  let code = "";
  for (let i = 0; i < length; i++) {
    code += digits[buf[i] % 10];
  }
  return code;
}

function sanitizeNamespace(repoId) {
  if (repoId && typeof repoId === "string") {
    return repoId.replace(/[^a-zA-Z0-9_-]/g, "_");
  }
  const host = (
    (typeof location !== "undefined" && location.hostname) ||
    "local"
  ).replace(/[^a-zA-Z0-9_-]/g, "_");
  const seg = (
    (typeof location !== "undefined" &&
      location.pathname.split("/").filter(Boolean)[0]) ||
    "game"
  ).replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${host}_${seg}`;
}

export class LanPeer {
  constructor({
    repoId = "",
    maxPlayers = 2,
    maxCodeLength = 4,
    brokerUrl = DEFAULT_BROKER_URL,
    onMessage,
    onStatus,
    onPeerJoin,
    onPeerLeave,
    onDiagnostics,
  } = {}) {
    this.namespace = sanitizeNamespace(repoId);
    this.maxPlayers = Math.max(2, Number(maxPlayers) || 2);
    this.maxCodeLength = Math.max(1, Number(maxCodeLength) || 4);
    this._explicitBroker = brokerUrl !== DEFAULT_BROKER_URL && Boolean(brokerUrl);
    this.brokerUrl = normalizeBrokerUrl(brokerUrl);
    this.signalingMode = this.brokerUrl.endsWith("/lan-ws")
      ? "local-lan-host"
      : "public-wss";

    this.onMessage = onMessage || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onPeerJoin = onPeerJoin || (() => {});
    this.onPeerLeave = onPeerLeave || (() => {});
    this.onDiagnostics = onDiagnostics || (() => {});

    this.clientId = `ag_${Math.random().toString(36).slice(2, 10)}`;
    this.role = "none"; // "host" | "guest"
    this.roomCode = "";
    this.topic = "";
    this.stage = "idle";
    this.rttMs = null;

    // Host: Map<guestId, PeerSlot>; Guest: single entry for hostId
    this.peers = new Map();
    this.hostId = null;

    this.mqtt = null;
    this._joinTimer = null;
    this._heartbeatTimer = null;
    this._anyConnected = false;
  }

  get transport() {
    for (const slot of this.peers.values()) {
      if (slot.connected) return slot.transport;
    }
    return "none";
  }

  getPeerCount() {
    let count = 0;
    for (const slot of this.peers.values()) {
      if (slot.connected) count += 1;
    }
    return count;
  }

  getPeerIds() {
    return Array.from(this.peers.values())
      .filter((s) => s.connected)
      .map((s) => s.id);
  }

  getConnectionInfo() {
    return {
      role: this.role,
      roomCode: this.roomCode,
      stage: this.stage,
      transport: this.transport,
      rttMs: this.rttMs,
      peerCount: this.getPeerCount(),
      maxPlayers: this.maxPlayers,
      brokerUrl: this.brokerUrl,
      signalingMode: this.signalingMode,
    };
  }

  async _createSignalClient(customBrokerUrl = "") {
    if (customBrokerUrl) {
      this.brokerUrl = normalizeBrokerUrl(customBrokerUrl);
      this._explicitBroker = true;
    } else if (!this._explicitBroker) {
      const detected = await detectLocalLanHost();
      if (detected.isLocalHost) {
        this.brokerUrl = detected.wsUrl;
      }
    }

    if (this.brokerUrl.endsWith("/lan-ws")) {
      this.signalingMode = "local-lan-host";
      return new LocalWsSignalClient(
        this.brokerUrl,
        (msg) => this._onSignal(msg),
        () => this._handleSignalDisconnect()
      );
    }

    this.signalingMode = "public-wss";
    return new MiniMqttClient(
      this.brokerUrl,
      this.clientId,
      (msg) => this._onSignal(msg),
      () => this._handleSignalDisconnect()
    );
  }

  _emitDiag(stage, note = "") {
    if (stage) this.stage = stage;
    this.onDiagnostics({
      ...this.getConnectionInfo(),
      note,
    });
  }

  normalizeCode(raw) {
    const cleaned = String(raw || "")
      .trim()
      .toUpperCase();
    const re = new RegExp(`^[A-Z0-9]{1,${this.maxCodeLength}}$`);
    if (!re.test(cleaned)) {
      throw new Error(`房间密钥需为 1–${this.maxCodeLength} 位数字或字母`);
    }
    return cleaned;
  }

  async createRoom(customCode = "", customBrokerUrl = "") {
    this.close();
    this.role = "host";
    this.roomCode = customCode
      ? this.normalizeCode(customCode)
      : generateShortCode(Math.min(4, this.maxCodeLength));
    this.topic = `aigame/v1/${this.namespace}/${this.roomCode}/signal`;

    this.onStatus("connecting");
    this.mqtt = await this._createSignalClient(customBrokerUrl);
    const modeLabel =
      this.signalingMode === "local-lan-host" ? "本机局域网信令" : "公网 WSS 信令";
    this._emitDiag("connecting-broker", `正在连接${modeLabel}...`);

    await this.mqtt.connectAndSubscribe(this.topic, {
      code: this.roomCode,
      namespace: this.namespace,
      maxPlayers: this.maxPlayers,
    });
    this._startHeartbeat();
    this.onStatus("waiting");
    this._emitDiag(
      "waiting-peer",
      `房间 ${this.roomCode} 已就绪（${modeLabel}），等待玩家加入`
    );
    return this.roomCode;
  }

  async joinRoom(rawCode, customBrokerUrl = "") {
    this.close();
    this.role = "guest";
    this.roomCode = this.normalizeCode(rawCode);
    this.topic = `aigame/v1/${this.namespace}/${this.roomCode}/signal`;

    this.onStatus("connecting");
    this.mqtt = await this._createSignalClient(customBrokerUrl);
    const modeLabel =
      this.signalingMode === "local-lan-host" ? "本机局域网信令" : "公网 WSS 信令";
    this._emitDiag("connecting-broker", `正在连接${modeLabel}...`);

    await this.mqtt.connectAndSubscribe(this.topic);
    this._startHeartbeat();
    this.onStatus("waiting");
    this._emitDiag(
      "searching-host",
      `正在通过${modeLabel}探测房间 ${this.roomCode} 的房主...`
    );

    let attempts = 0;
    const sendJoin = () => {
      if (this.hostId) {
        clearInterval(this._joinTimer);
        return;
      }
      attempts += 1;
      this.mqtt?.publish(this.topic, { kind: "join", from: this.clientId });
      if (attempts >= 8) {
        clearInterval(this._joinTimer);
        if (!this.hostId) {
          this._emitDiag("timeout", `未找到房间 ${this.roomCode} 的房主`);
          this.onStatus("timeout");
        }
      }
    };
    sendJoin();
    this._joinTimer = setInterval(sendJoin, 1200);
    return this.roomCode;
  }

  _createPeerSlot(peerId) {
    const slot = {
      id: peerId,
      pc: null,
      dc: null,
      transport: "none",
      connected: false,
      lastSeen: Date.now(),
      rttMs: null,
      fallbackTimer: null,
      pendingIce: [],
      remoteDescSet: false,
    };
    this.peers.set(peerId, slot);
    return slot;
  }

  _initRtcForSlot(slot) {
    if (typeof RTCPeerConnection === "undefined") {
      return false;
    }
    const pc = new RTCPeerConnection(ICE_CONFIG);
    slot.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate && this.mqtt?.ready) {
        this.mqtt.publish(this.topic, {
          kind: "ice",
          from: this.clientId,
          to: slot.id,
          candidate: ev.candidate,
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (
        slot.transport === "webrtc" &&
        (pc.connectionState === "failed" || pc.connectionState === "closed")
      ) {
        // Fall back to relay if MQTT is still alive, otherwise mark peer left
        if (this.mqtt?.ready) {
          slot.transport = "relay";
          this._emitDiag("connected", "P2P 中断，已自动切换中继保持在线");
        } else {
          this._removePeer(slot.id);
        }
      }
    };
    return true;
  }

  _bindDataChannel(slot, channel) {
    slot.dc = channel;
    channel.onopen = () => {
      clearTimeout(slot.fallbackTimer);
      slot.transport = "webrtc";
      slot.lastSeen = Date.now();
      this._markSlotConnected(slot, "局域网 P2P 直连已建立");
    };
    channel.onclose = () => {
      if (slot.transport === "webrtc") {
        if (this.mqtt?.ready) {
          slot.transport = "relay";
          this._emitDiag("connected", "P2P 通道关闭，自动回退中继");
        } else {
          this._removePeer(slot.id);
        }
      }
    };
    channel.onmessage = (ev) => {
      let data = ev.data;
      try {
        data = JSON.parse(ev.data);
      } catch {
        // raw string
      }
      this._handleIncomingData(slot, data);
    };
  }

  _markSlotConnected(slot, note) {
    const wasConnected = slot.connected;
    slot.connected = true;
    slot.lastSeen = Date.now();
    this._emitDiag("connected", note);

    if (!wasConnected) {
      this.onPeerJoin(slot.id, this.getConnectionInfo());
      if (!this._anyConnected) {
        this._anyConnected = true;
        this.onStatus("connected");
      }
    }
  }

  _removePeer(peerId) {
    const slot = this.peers.get(peerId);
    if (!slot) return;
    clearTimeout(slot.fallbackTimer);
    if (slot.dc) {
      try {
        slot.dc.close();
      } catch {
        // ignore
      }
    }
    if (slot.pc) {
      try {
        slot.pc.close();
      } catch {
        // ignore
      }
    }
    const wasConnected = slot.connected;
    this.peers.delete(peerId);
    if (this.hostId === peerId) this.hostId = null;

    if (wasConnected) {
      this.onPeerLeave(peerId, this.getConnectionInfo());
      if (this.getPeerCount() === 0 && this._anyConnected) {
        this._anyConnected = false;
        this.rttMs = null;
        this._emitDiag("disconnected", "对手已断开连接");
        this.onStatus("disconnected");
      }
    }
  }

  _handleIncomingData(slot, data) {
    slot.lastSeen = Date.now();
    if (data && typeof data === "object" && data.__lan) {
      if (data.__lan === "ping") {
        this._sendRawToSlot(slot, { __lan: "pong", ts: data.ts });
      } else if (data.__lan === "pong" && typeof data.ts === "number") {
        const rtt = Math.max(1, Math.round(Date.now() - data.ts));
        slot.rttMs = rtt;
        this.rttMs = rtt;
        this._emitDiag(null, "");
      }
      return;
    }
    this.onMessage(data, slot.id);
  }

  _sendRawToSlot(slot, obj) {
    if (!slot) return false;
    if (slot.transport === "webrtc" && slot.dc && slot.dc.readyState === "open") {
      slot.dc.send(JSON.stringify(obj));
      return true;
    }
    if (this.mqtt?.ready) {
      return this.mqtt.publish(this.topic, {
        kind: "app",
        from: this.clientId,
        to: slot.id,
        payload: obj,
      });
    }
    return false;
  }

  _startHeartbeat() {
    clearInterval(this._heartbeatTimer);
    this._heartbeatTimer = setInterval(() => {
      const now = Date.now();
      for (const slot of Array.from(this.peers.values())) {
        if (!slot.connected) continue;
        if (now - slot.lastSeen > 16000) {
          this._removePeer(slot.id);
          continue;
        }
        this._sendRawToSlot(slot, { __lan: "ping", ts: now });
      }
    }, 5000);
  }

  _handleSignalDisconnect() {
    // Only disconnect peers that are relying on relay
    for (const slot of Array.from(this.peers.values())) {
      if (slot.transport !== "webrtc") {
        this._removePeer(slot.id);
      }
    }
  }

  async _flushPendingIce(slot) {
    if (!slot.pc || !slot.remoteDescSet) return;
    while (slot.pendingIce.length) {
      const cand = slot.pendingIce.shift();
      try {
        await slot.pc.addIceCandidate(cand);
      } catch {
        // ignore stale ICE candidate
      }
    }
  }

  async _onSignal(msg) {
    if (!msg || typeof msg !== "object" || msg.from === this.clientId) return;
    if (msg.to && msg.to !== this.clientId) return;

    if (msg.kind === "bye") {
      this._removePeer(msg.from);
      return;
    }

    if (msg.kind === "app") {
      const slot = this.peers.get(msg.from);
      if (slot) {
        if (!slot.connected) {
          slot.transport = "relay";
          this._markSlotConnected(slot, "中继通道已建立");
        }
        this._handleIncomingData(slot, msg.payload);
      }
      return;
    }

    if (msg.kind === "ice") {
      const slot = this.peers.get(msg.from);
      if (!slot || !slot.pc || !msg.candidate) return;
      if (slot.remoteDescSet) {
        try {
          await slot.pc.addIceCandidate(msg.candidate);
        } catch {
          // ignore
        }
      } else {
        slot.pendingIce.push(msg.candidate);
      }
      return;
    }

    // ---- HOST SIGNALING ----
    if (this.role === "host") {
      if (msg.kind === "join") {
        const existing = this.peers.get(msg.from);
        if (existing) return;

        // Enforce strict Star-Topology capacity (maxPlayers - 1 guests)
        if (this.peers.size >= this.maxPlayers - 1) {
          this.mqtt?.publish(this.topic, {
            kind: "room-full",
            from: this.clientId,
            to: msg.from,
          });
          return;
        }

        const slot = this._createPeerSlot(msg.from);
        this._emitDiag("negotiating", "发现玩家加入，正在建立局域网 P2P 通道...");

        const hasRtc = this._initRtcForSlot(slot);
        if (!hasRtc) {
          slot.transport = "relay";
          this.mqtt?.publish(this.topic, {
            kind: "use-relay",
            from: this.clientId,
            to: slot.id,
          });
          this._markSlotConnected(slot, "已通过中继通道连接");
          return;
        }

        try {
          this._bindDataChannel(slot, slot.pc.createDataChannel("aigame-lan"));
          const offer = await slot.pc.createOffer();
          await slot.pc.setLocalDescription(offer);
          // Send offer immediately (Trickle ICE streams candidates as they arrive)
          this.mqtt?.publish(this.topic, {
            kind: "offer",
            from: this.clientId,
            to: slot.id,
            sdp: slot.pc.localDescription,
          });

          // If P2P does not open within 3.5s (e.g. AP-isolated Wi-Fi), switch cleanly to relay
          slot.fallbackTimer = setTimeout(() => {
            if (!slot.connected && this.mqtt?.ready) {
              slot.transport = "relay";
              this.mqtt.publish(this.topic, {
                kind: "use-relay",
                from: this.clientId,
                to: slot.id,
              });
              this._markSlotConnected(slot, "局域网直连受限，已自动切换中继通道");
            }
          }, 3500);
        } catch {
          slot.transport = "relay";
          this.mqtt?.publish(this.topic, {
            kind: "use-relay",
            from: this.clientId,
            to: slot.id,
          });
          this._markSlotConnected(slot, "已通过中继通道连接");
        }
      } else if (msg.kind === "answer") {
        const slot = this.peers.get(msg.from);
        if (!slot || !slot.pc) return;
        try {
          await slot.pc.setRemoteDescription(msg.sdp);
          slot.remoteDescSet = true;
          await this._flushPendingIce(slot);
        } catch {
          // fallback timer handles relay cleanly
        }
      } else if (msg.kind === "relay-ack") {
        const slot = this.peers.get(msg.from);
        if (slot && !slot.connected) {
          slot.transport = "relay";
          this._markSlotConnected(slot, "中继通道已确认连接");
        }
      }
      return;
    }

    // ---- GUEST SIGNALING ----
    if (msg.kind === "room-full") {
      clearInterval(this._joinTimer);
      this._emitDiag("room-full", "房间已满");
      this.onStatus("room-full");
      this.close();
      return;
    }

    if (msg.kind === "offer") {
      if (this.hostId && this.hostId !== msg.from) return;
      clearInterval(this._joinTimer);
      this.hostId = msg.from;
      const slot = this.peers.get(msg.from) || this._createPeerSlot(msg.from);
      this._emitDiag("negotiating", "已连接房主，正在协商局域网 P2P 通道...");

      if (!this._initRtcForSlot(slot)) {
        slot.transport = "relay";
        this.mqtt?.publish(this.topic, {
          kind: "relay-ack",
          from: this.clientId,
          to: slot.id,
        });
        this._markSlotConnected(slot, "已通过中继通道连接");
        return;
      }

      try {
        slot.pc.ondatachannel = (ev) => this._bindDataChannel(slot, ev.channel);
        await slot.pc.setRemoteDescription(msg.sdp);
        slot.remoteDescSet = true;
        await this._flushPendingIce(slot);

        const answer = await slot.pc.createAnswer();
        await slot.pc.setLocalDescription(answer);
        this.mqtt?.publish(this.topic, {
          kind: "answer",
          from: this.clientId,
          to: slot.id,
          sdp: slot.pc.localDescription,
        });
      } catch {
        // host fallback timer will switch to relay
      }
      return;
    }

    if (msg.kind === "use-relay") {
      // CRITICAL FIX: bind hostId even if use-relay arrives before offer
      if (this.hostId && this.hostId !== msg.from) return;
      clearInterval(this._joinTimer);
      this.hostId = msg.from;
      const slot = this.peers.get(msg.from) || this._createPeerSlot(msg.from);
      clearTimeout(slot.fallbackTimer);
      slot.transport = "relay";
      this.mqtt?.publish(this.topic, {
        kind: "relay-ack",
        from: this.clientId,
        to: slot.id,
      });
      this._markSlotConnected(slot, "已通过中继通道连接房主");
    }
  }

  sendTo(peerId, payload) {
    const slot = this.peers.get(peerId);
    if (!slot || !slot.connected) return false;
    return this._sendRawToSlot(slot, payload);
  }

  broadcast(payload, excludePeerId = null) {
    let sent = 0;
    for (const slot of this.peers.values()) {
      if (!slot.connected || slot.id === excludePeerId) continue;
      if (this._sendRawToSlot(slot, payload)) sent += 1;
    }
    return sent > 0;
  }

  send(payload) {
    return this.broadcast(payload);
  }

  close() {
    clearInterval(this._joinTimer);
    clearInterval(this._heartbeatTimer);
    if (this.mqtt?.ready) {
      for (const slot of this.peers.values()) {
        this.mqtt.publish(this.topic, {
          kind: "bye",
          from: this.clientId,
          to: slot.id,
        });
      }
    }
    for (const slot of this.peers.values()) {
      clearTimeout(slot.fallbackTimer);
      try {
        slot.dc?.close();
      } catch {
        // ignore
      }
      try {
        slot.pc?.close();
      } catch {
        // ignore
      }
    }
    this.peers.clear();
    if (this.mqtt) {
      this.mqtt.close();
      this.mqtt = null;
    }
    this.hostId = null;
    this.rttMs = null;
    this._anyConnected = false;
    this.stage = "idle";
  }
}
