#!/usr/bin/env node
/**
 * Zero-Dependency Local LAN Host (HTTP Static Server + RFC6455 WebSocket Signaling)
 *
 * Usage:
 *   node scripts/lan-host.mjs [--port 8080]
 *
 * Gives the host machine 100% offline LAN capability:
 * 1. Serves the game static files over LAN HTTP (http://<LAN-IP>:<port>/).
 * 2. Hosts a built-in same-origin WebSocket signaling & room-discovery service
 *    at `/lan-ws` and `/api/lan-info`, requiring ZERO internet and ZERO public broker.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const args = process.argv.slice(2);
let PORT = 8080;
for (let i = 0; i < args.length; i++) {
  if ((args[i] === "--port" || args[i] === "-p") && args[i + 1]) {
    PORT = Number(args[i + 1]) || 8080;
  }
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
};

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

// Active WebSocket clients & topics
// client: { socket, topics: Set<string>, hostTopic: string | null, roomMeta: object | null }
const clients = new Set();
const topicMembers = new Map(); // topic -> Set<client>

function encodeWsTextFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function sendWsJson(client, obj) {
  if (!client.socket || client.socket.destroyed) return;
  try {
    client.socket.write(encodeWsTextFrame(JSON.stringify(obj)));
  } catch {
    // ignore broken pipe
  }
}

function listActiveRooms() {
  const rooms = [];
  for (const c of clients) {
    if (c.roomMeta) {
      rooms.push({
        code: c.roomMeta.code,
        namespace: c.roomMeta.namespace,
        maxPlayers: c.roomMeta.maxPlayers,
        createdAt: c.roomMeta.createdAt,
      });
    }
  }
  return rooms;
}

function cleanupClient(client) {
  for (const topic of client.topics) {
    const set = topicMembers.get(topic);
    if (set) {
      set.delete(client);
      if (set.size === 0) topicMembers.delete(topic);
    }
  }
  client.topics.clear();
  client.roomMeta = null;
  clients.delete(client);
}

function handleWsMessage(client, rawText) {
  let msg;
  try {
    msg = JSON.parse(rawText);
  } catch {
    return;
  }
  if (!msg || typeof msg !== "object") return;

  if (msg.op === "subscribe" && typeof msg.topic === "string") {
    client.topics.add(msg.topic);
    if (!topicMembers.has(msg.topic)) topicMembers.set(msg.topic, new Set());
    topicMembers.get(msg.topic).add(client);
    if (msg.roomMeta && typeof msg.roomMeta === "object") {
      client.roomMeta = {
        code: String(msg.roomMeta.code || ""),
        namespace: String(msg.roomMeta.namespace || ""),
        maxPlayers: Number(msg.roomMeta.maxPlayers) || 2,
        createdAt: Date.now(),
      };
    }
    sendWsJson(client, { op: "subscribed", topic: msg.topic });
  } else if (msg.op === "publish" && typeof msg.topic === "string") {
    const set = topicMembers.get(msg.topic);
    if (!set) return;
    const out = { op: "message", topic: msg.topic, payload: msg.payload };
    for (const member of set) {
      if (member !== client) {
        sendWsJson(member, out);
      }
    }
  } else if (msg.op === "ping") {
    sendWsJson(client, { op: "pong", ts: msg.ts || Date.now() });
  }
}

function attachWsFrameParser(client) {
  let buf = Buffer.alloc(0);
  client.socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const first = buf[0];
      const second = buf[1];
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let payloadLen = second & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        payloadLen = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + payloadLen) return;

      let payload = buf.subarray(offset + maskLen, offset + maskLen + payloadLen);
      if (masked) {
        const maskKey = buf.subarray(offset, offset + 4);
        const unmasked = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ maskKey[i % 4];
        }
        payload = unmasked;
      }

      buf = buf.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        // Close
        try {
          client.socket.end(Buffer.from([0x88, 0x00]));
        } catch {
          // ignore
        }
        cleanupClient(client);
        return;
      } else if (opcode === 0x9) {
        // Ping -> Pong
        try {
          client.socket.write(Buffer.concat([Buffer.from([0x8a, payload.length]), payload]));
        } catch {
          // ignore
        }
      } else if (opcode === 0x1) {
        handleWsMessage(client, payload.toString("utf8"));
      }
    }
  });

  client.socket.on("close", () => cleanupClient(client));
  client.socket.on("error", () => cleanupClient(client));
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  if (pathname === "/api/lan-info") {
    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(
      JSON.stringify({
        ok: true,
        mode: "local-lan-host",
        wsPath: "/lan-ws",
        rooms: listActiveRooms(),
      })
    );
    return;
  }

  let filePath = path.join(ROOT_DIR, pathname === "/" ? "index.html" : pathname);
  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }

  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  fs.createReadStream(filePath).pipe(res);
});

server.on("upgrade", (req, socket) => {
  const urlObj = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (urlObj.pathname !== "/lan-ws") {
    socket.destroy();
    return;
  }

  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash("sha1")
    .update(key + WS_GUID)
    .digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "",
      "",
    ].join("\r\n")
  );

  const client = { socket, topics: new Set(), roomMeta: null };
  clients.add(client);
  attachWsFrameParser(client);
});

function getLanIPv4List() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const ifaces of Object.values(nets)) {
    for (const info of ifaces || []) {
      if (info.family === "IPv4" && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, "0.0.0.0", () => {
  const ips = getLanIPv4List();
  console.log("");
  console.log("====================================================");
  console.log("  AI Games 本地局域网房主宿主已启动（100% 离线可用）");
  console.log("====================================================");
  console.log(`  本机访问:   http://localhost:${PORT}/`);
  for (const ip of ips) {
    console.log(`  局域网访问: http://${ip}:${PORT}/`);
  }
  console.log("----------------------------------------------------");
  console.log("  同一 Wi-Fi 下的手机/电脑打开上方局域网地址即可：");
  console.log("  - 自动识别本机信令（不走任何公网服务器）");
  console.log("  - 自动发现当前局域网房间，一键加入或输入 4 位码");
  console.log("====================================================");
  console.log("");
});
