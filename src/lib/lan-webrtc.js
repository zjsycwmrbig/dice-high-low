/**
 * Zero-Backend LAN Multiplayer Helper (Short Room Code <= 4 Chars)
 *
 * - Default room key: 4-digit numeric code (e.g. "4827"), max 4 chars unless
 *   explicitly overridden by the game author via `maxCodeLength`.
 * - Automatic WebRTC SDP signaling over public WSS MQTT brokers (scoped to
 *   `aigame/v1/<repo>/<roomCode>`), establishing direct LAN P2P DataChannel.
 * - Seamless WSS relay fallback if campus/corporate Wi-Fi AP isolation blocks
 *   direct WebRTC ICE, so the 4-digit code always connects reliably.
 */

const DEFAULT_BROKERS = [
  "wss://broker.emqx.io:8084/mqtt",
  "wss://broker.hivemq.com:8884/mqtt",
];

const ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.miwifi.com:3478" },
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

function parseMqttPackets(buf) {
  const msgs = [];
  let i = 0;
  while (i < buf.length) {
    const type = buf[i] >> 4;
    const flags = buf[i] & 0x0f;
    i += 1;
    let mult = 1;
    let remLen = 0;
    let b = 0;
    do {
      if (i >= buf.length) return msgs;
      b = buf[i++];
      remLen += (b & 0x7f) * mult;
      mult *= 128;
    } while ((b & 0x80) !== 0);
    const end = i + remLen;
    if (end > buf.length) break;
    if (type === 3) {
      const tLen = (buf[i] << 8) | buf[i + 1];
      let p = i + 2;
      const topic = dec.decode(buf.subarray(p, p + tLen));
      p += tLen;
      if ((flags & 0x06) !== 0) p += 2;
      const payload = dec.decode(buf.subarray(p, end));
      msgs.push({ type, topic, payload });
    } else {
      msgs.push({ type });
    }
    i = end;
  }
  return msgs;
}

class MiniMqttClient {
  constructor(brokers, clientId, onJsonMessage, onClose) {
    this.brokers = brokers;
    this.clientId = clientId;
    this.onJsonMessage = onJsonMessage;
    this.onClose = onClose;
    this.ws = null;
    this.ready = false;
    this.pingTimer = null;
    this.closed = false;
  }

  async connectAndSubscribe(topic) {
    let lastErr = new Error("Unable to connect to signaling broker");
    for (const url of this.brokers) {
      try {
        await this._connectSingle(url, topic);
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  _connectSingle(url, topic) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, "mqtt");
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
          reject(new Error(`Broker timeout: ${url}`));
        }
      }, 6000);

      ws.onopen = () => {
        ws.send(buildMqttConnect(this.clientId));
      };

      ws.onmessage = (ev) => {
        const packets = parseMqttPackets(new Uint8Array(ev.data));
        for (const pkt of packets) {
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
          reject(new Error(`Broker error: ${url}`));
        }
      };

      ws.onclose = () => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          reject(new Error(`Broker closed: ${url}`));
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

function waitForIceComplete(pc, timeoutMs = 2500) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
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
  const host = (location.hostname || "local").replace(/[^a-zA-Z0-9_-]/g, "_");
  const seg = (location.pathname.split("/").filter(Boolean)[0] || "game").replace(
    /[^a-zA-Z0-9_-]/g,
    "_"
  );
  return `${host}_${seg}`;
}

export class LanPeer {
  constructor({
    repoId = "",
    onMessage,
    onStatus,
    maxCodeLength = 4,
    brokers = DEFAULT_BROKERS,
  } = {}) {
    this.namespace = sanitizeNamespace(repoId);
    this.maxCodeLength = Math.max(1, Number(maxCodeLength) || 4);
    this.brokers = brokers;
    this.onMessage = onMessage || (() => {});
    this.onStatus = onStatus || (() => {});

    this.clientId = `ag_${Math.random().toString(36).slice(2, 10)}`;
    this.role = "none"; // "host" | "guest"
    this.roomCode = "";
    this.topic = "";
    this.remoteId = null;
    this.transport = "none"; // "none" | "webrtc" | "relay"

    this.mqtt = null;
    this.pc = null;
    this.dc = null;
    this._joinTimer = null;
    this._fallbackTimer = null;
    this._connectedEmitted = false;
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

  async createRoom(customCode = "") {
    this.close();
    this.role = "host";
    this.roomCode = customCode
      ? this.normalizeCode(customCode)
      : generateShortCode(Math.min(4, this.maxCodeLength));
    this.topic = `aigame/v1/${this.namespace}/${this.roomCode}/signal`;

    this.onStatus("connecting");
    this.mqtt = new MiniMqttClient(
      this.brokers,
      this.clientId,
      (msg) => this._onSignal(msg),
      () => this._handleSignalDisconnect()
    );
    await this.mqtt.connectAndSubscribe(this.topic);
    this.onStatus("waiting");
    return this.roomCode;
  }

  async joinRoom(rawCode) {
    this.close();
    this.role = "guest";
    this.roomCode = this.normalizeCode(rawCode);
    this.topic = `aigame/v1/${this.namespace}/${this.roomCode}/signal`;

    this.onStatus("connecting");
    this.mqtt = new MiniMqttClient(
      this.brokers,
      this.clientId,
      (msg) => this._onSignal(msg),
      () => this._handleSignalDisconnect()
    );
    await this.mqtt.connectAndSubscribe(this.topic);
    this.onStatus("waiting");

    let attempts = 0;
    const sendJoin = () => {
      if (this.remoteId || this.transport !== "none") {
        clearInterval(this._joinTimer);
        return;
      }
      attempts += 1;
      this.mqtt?.publish(this.topic, { kind: "join", from: this.clientId });
      if (attempts >= 8) {
        clearInterval(this._joinTimer);
        if (!this.remoteId && this.transport === "none") {
          this.onStatus("timeout");
        }
      }
    };
    sendJoin();
    this._joinTimer = setInterval(sendJoin, 1200);
    return this.roomCode;
  }

  _createRtc() {
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
    }
    this.pc = new RTCPeerConnection(ICE_CONFIG);
    this.pc.onconnectionstatechange = () => {
      if (
        this.transport === "webrtc" &&
        (this.pc.connectionState === "disconnected" ||
          this.pc.connectionState === "failed" ||
          this.pc.connectionState === "closed")
      ) {
        this._emitDisconnected();
      }
    };
  }

  _bindDataChannel(channel) {
    this.dc = channel;
    this.dc.onopen = () => {
      clearTimeout(this._fallbackTimer);
      this.transport = "webrtc";
      this._emitConnected();
      // Keep signaling quiet once direct P2P WebRTC is open
      if (this.mqtt) {
        this.mqtt.close();
        this.mqtt = null;
      }
    };
    this.dc.onclose = () => {
      if (this.transport === "webrtc") {
        this._emitDisconnected();
      }
    };
    this.dc.onmessage = (ev) => {
      try {
        this.onMessage(JSON.parse(ev.data));
      } catch {
        this.onMessage(ev.data);
      }
    };
  }

  _emitConnected() {
    if (this._connectedEmitted) return;
    this._connectedEmitted = true;
    this.onStatus("connected");
  }

  _emitDisconnected() {
    if (!this._connectedEmitted) return;
    this._connectedEmitted = false;
    this.transport = "none";
    this.onStatus("disconnected");
  }

  _handleSignalDisconnect() {
    if (this.transport === "relay") {
      this._emitDisconnected();
    }
  }

  async _onSignal(msg) {
    if (!msg || typeof msg !== "object" || msg.from === this.clientId) return;
    if (msg.to && msg.to !== this.clientId) return;

    if (msg.kind === "bye" && msg.from === this.remoteId) {
      this._emitDisconnected();
      this.close();
      return;
    }

    if (msg.kind === "app" && msg.from === this.remoteId) {
      this.onMessage(msg.payload);
      return;
    }

    if (this.role === "host") {
      if (msg.kind === "join") {
        if (this.remoteId && this.remoteId !== msg.from) {
          this.mqtt?.publish(this.topic, {
            kind: "room-full",
            from: this.clientId,
            to: msg.from,
          });
          return;
        }
        if (this.remoteId === msg.from) return;

        this.remoteId = msg.from;
        try {
          this._createRtc();
          this._bindDataChannel(this.pc.createDataChannel("aigame-lan"));
          const offer = await this.pc.createOffer();
          await this.pc.setLocalDescription(offer);
          await waitForIceComplete(this.pc);
          this.mqtt?.publish(this.topic, {
            kind: "offer",
            from: this.clientId,
            to: this.remoteId,
            sdp: this.pc.localDescription,
          });

          // If campus/corporate Wi-Fi blocks P2P ICE, fall back to WSS relay automatically
          clearTimeout(this._fallbackTimer);
          this._fallbackTimer = setTimeout(() => {
            if (this.transport === "none" && this.mqtt?.ready) {
              this.transport = "relay";
              this.mqtt.publish(this.topic, {
                kind: "use-relay",
                from: this.clientId,
                to: this.remoteId,
              });
              this._emitConnected();
            }
          }, 4500);
        } catch {
          this.transport = "relay";
          this.mqtt?.publish(this.topic, {
            kind: "use-relay",
            from: this.clientId,
            to: this.remoteId,
          });
          this._emitConnected();
        }
      } else if (msg.kind === "answer" && msg.from === this.remoteId && this.pc) {
        try {
          await this.pc.setRemoteDescription(msg.sdp);
        } catch {
          // fallback timer handles relay if SDP fails
        }
      }
      return;
    }

    // Guest role
    if (msg.kind === "room-full") {
      clearInterval(this._joinTimer);
      this.onStatus("room-full");
      this.close();
    } else if (msg.kind === "offer" && !this.remoteId) {
      clearInterval(this._joinTimer);
      this.remoteId = msg.from;
      try {
        this._createRtc();
        this.pc.ondatachannel = (ev) => this._bindDataChannel(ev.channel);
        await this.pc.setRemoteDescription(msg.sdp);
        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        await waitForIceComplete(this.pc);
        this.mqtt?.publish(this.topic, {
          kind: "answer",
          from: this.clientId,
          to: this.remoteId,
          sdp: this.pc.localDescription,
        });
      } catch {
        // wait for host relay fallback
      }
    } else if (msg.kind === "use-relay" && msg.from === this.remoteId) {
      clearTimeout(this._fallbackTimer);
      this.transport = "relay";
      this._emitConnected();
    }
  }

  send(payload) {
    if (this.transport === "webrtc" && this.dc && this.dc.readyState === "open") {
      this.dc.send(JSON.stringify(payload));
      return true;
    }
    if (this.transport === "relay" && this.mqtt?.ready && this.remoteId) {
      return this.mqtt.publish(this.topic, {
        kind: "app",
        from: this.clientId,
        to: this.remoteId,
        payload,
      });
    }
    return false;
  }

  close() {
    clearInterval(this._joinTimer);
    clearTimeout(this._fallbackTimer);
    if (this.mqtt?.ready && this.remoteId) {
      this.mqtt.publish(this.topic, {
        kind: "bye",
        from: this.clientId,
        to: this.remoteId,
      });
    }
    if (this.dc) {
      try {
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
    if (this.mqtt) {
      this.mqtt.close();
      this.mqtt = null;
    }
    this.remoteId = null;
    this.transport = "none";
    this._connectedEmitted = false;
  }
}
