#!/usr/bin/env node
// 常驻 CDP 桥：只向 Chrome 建立一条 WebSocket 连接，所有调试请求复用这条连接。
//
// Chrome 144+ 对 chrome://inspect 的远程调试是「每条新连接弹一次授权」，
// 脚本每次新建连接就会反复弹「要允许远程调试吗？」。这个桥常驻后，
// 一次授权可以持续到 Chrome 关闭或调试连接断开。
//
// 用法：
//   node tools/cdp-bridge.mjs            # 默认监听 127.0.0.1:9333
//   LIT_CDP_BRIDGE_PORT=9333 node tools/cdp-bridge.mjs
//
// HTTP 接口（都只监听 127.0.0.1）：
//   GET  /health
//   GET  /targets
//   POST /eval    { expression, urlPrefix?, targetId?, reload?, awaitPromise? }
//   POST /cmd     { method, params?, targetId? }
//   POST /quit

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const BRIDGE_PORT = Number(process.env.LIT_CDP_BRIDGE_PORT || 9333);
const PROFILE_DIR = process.env.CHROME_PROFILE_DIR || path.join(os.homedir(), ".config/google-chrome");
const ACTIVE_PORT_FILE = path.join(PROFILE_DIR, "DevToolsActivePort");
const LOG_PREFIX = "[cdp-bridge]";

let socket = null;
let connecting = null;
let endpointUrl = "";
let seq = 0;
const pending = new Map();
const sessions = new Map();
const lastEvents = [];

function log(...args) {
  console.log(LOG_PREFIX, ...args);
}

function readEndpoint() {
  const raw = fs.readFileSync(ACTIVE_PORT_FILE, "utf8").split("\n").map((line) => line.trim());
  const port = Number(raw[0]);
  const wsPath = raw[1] || "";
  if (!port || !wsPath.startsWith("/devtools/browser/")) {
    throw new Error(`无法从 ${ACTIVE_PORT_FILE} 读取调试地址`);
  }
  return `ws://127.0.0.1:${port}${wsPath}`;
}

function noteEvent(message) {
  lastEvents.push({ at: Date.now(), message });
  if (lastEvents.length > 20) lastEvents.shift();
}

function onMessage(event) {
  let message;
  try {
    message = JSON.parse(event.data);
  } catch {
    return;
  }
  if (message.id && pending.has(message.id)) {
    const waiter = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message || "CDP error"));
    else waiter.resolve(message.result);
    return;
  }
  if (message.method) noteEvent(message.method);
}

async function connect() {
  if (socket && socket.readyState === WebSocket.OPEN) return socket;
  if (connecting) return connecting;
  connecting = (async () => {
    const url = readEndpoint();
    endpointUrl = url;
    const next = new WebSocket(url);
    next.addEventListener("message", onMessage);
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          try {
            next.close();
          } catch {
            // ignore
          }
          reject(new Error("等待 Chrome 授权超时：请在浏览器里点一次「允许」"));
        }, 120000);
        next.addEventListener(
          "open",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
        next.addEventListener(
          "error",
          (event) => {
            clearTimeout(timer);
            reject(new Error(`CDP 连接失败：${event?.message || endpointUrl}`));
          },
          { once: true }
        );
      });
    } catch (error) {
      try {
        next.close();
      } catch {
        // ignore
      }
      throw error;
    }
    socket = next;
    log("connected", endpointUrl);
    next.addEventListener("close", () => {
      if (socket === next) socket = null;
      sessions.clear();
      for (const waiter of pending.values()) waiter.reject(new Error("CDP 连接已关闭"));
      pending.clear();
      log("closed");
    });
    return socket;
  })().finally(() => {
    connecting = null;
  });
  return connecting;
}

async function send(method, params = {}, sessionId) {
  await connect();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`CDP 超时：${method}`));
    }, 60000);
    pending.set(id, {
      resolve: (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      }
    });
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    socket.send(JSON.stringify(payload));
  });
}

function isSessionGone(error) {
  return /Session with given id not found|No session with given id|Session not found|Target closed/i.test(
    String(error?.message || error)
  );
}

async function attach(targetId) {
  const cached = sessions.get(targetId);
  if (cached) return cached;
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  sessions.set(targetId, sessionId);
  return sessionId;
}

async function withSession(targetId, run) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const sessionId = await attach(targetId);
    try {
      return await run(sessionId);
    } catch (error) {
      lastError = error;
      if (!isSessionGone(error)) throw error;
      sessions.delete(targetId);
    }
  }
  throw lastError;
}

async function listTargets() {
  const { targetInfos } = await send("Target.getTargets");
  return targetInfos;
}

function resolveTarget(targets, { targetId, urlPrefix, url }) {
  if (targetId) return targets.find((t) => t.targetId === targetId) || null;
  const pages = targets.filter((t) => t.type === "page");
  if (urlPrefix) return pages.find((t) => t.url.startsWith(urlPrefix)) || null;
  if (url) return pages.find((t) => t.url.includes(url)) || null;
  return null;
}

async function evaluate(target, expression, { reload = false, awaitPromise = true } = {}) {
  return withSession(target.targetId, async (sessionId) => {
    if (reload) {
      await send("Page.enable", {}, sessionId);
      await send("Page.reload", { ignoreCache: false }, sessionId);
    }
    const result = await send(
      "Runtime.evaluate",
      { expression, awaitPromise, returnByValue: true, userGesture: true },
      sessionId
    );
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails;
      throw new Error(detail.exception?.description || detail.text || "页面脚本执行失败");
    }
    return result.result?.value;
  });
}

function json(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  res.end(text);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${BRIDGE_PORT}`);
    if (req.method === "GET" && url.pathname === "/health") {
      return json(res, 200, {
        ok: true,
        pid: process.pid,
        connected: !!socket && socket.readyState === WebSocket.OPEN,
        endpoint: endpointUrl,
        profile: PROFILE_DIR,
        sessions: sessions.size,
        lastEvents
      });
    }
    if (req.method === "GET" && url.pathname === "/targets") {
      const targets = await listTargets();
      return json(
        res,
        200,
        targets.map((t) => ({ id: t.targetId, type: t.type, url: t.url, title: t.title }))
      );
    }
    if (req.method === "POST" && url.pathname === "/eval") {
      const body = await readBody(req);
      if (!body.expression) return json(res, 400, { error: "缺少 expression" });
      const targets = await listTargets();
      const target = resolveTarget(targets, body);
      if (!target) return json(res, 404, { error: "没有找到匹配的标签页", targets });
      const value = await evaluate(target, body.expression, {
        reload: !!body.reload,
        awaitPromise: body.awaitPromise !== false
      });
      return json(res, 200, { ok: true, targetId: target.targetId, url: target.url, value });
    }
    if (req.method === "POST" && url.pathname === "/cmd") {
      const body = await readBody(req);
      if (!body.method) return json(res, 400, { error: "缺少 method" });
      if (body.targetId) {
        const result = await withSession(body.targetId, (sessionId) =>
          send(body.method, body.params || {}, sessionId)
        );
        return json(res, 200, { ok: true, result });
      }
      const result = await send(body.method, body.params || {});
      return json(res, 200, { ok: true, result });
    }
    if (req.method === "POST" && url.pathname === "/quit") {
      json(res, 200, { ok: true });
      setTimeout(() => process.exit(0), 50);
      return;
    }
    json(res, 404, { error: "not found" });
  } catch (error) {
    json(res, 500, { error: String(error?.message || error) });
  }
});

server.listen(BRIDGE_PORT, "127.0.0.1", () => {
  log(`listening on http://127.0.0.1:${BRIDGE_PORT}`);
  connect().catch((error) => log("connect error:", error.message));
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    try {
      socket?.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
}
