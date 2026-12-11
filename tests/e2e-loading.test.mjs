import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const EXT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 9336;
const HTTP_PORT = 8767;
const WORK = "/tmp/lit-e2e-loading";
const PROFILE = mkdtempSync(`${tmpdir()}/lit-e2e-loading-profile-`);
const PAGE_URL = `http://127.0.0.1:${HTTP_PORT}/loading-mock.html`;

mkdirSync(WORK, { recursive: true });

const PAGE_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Loading mock</title></head>
<body>
  <main>
    <p id="p1">The loading skeleton should be visible while translation is running.</p>
    <p id="p2">A second paragraph keeps the translation batch busy for a while.</p>
    <p id="p3">Elon musk mote ho rhe</p>
  </main>
</body>
</html>`;

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += chunk;
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

let apiCalls = 0;

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://127.0.0.1:${HTTP_PORT}`);
  if (url.pathname === "/loading-mock.html") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(PAGE_HTML);
    return;
  }
  if (url.pathname === "/v1/chat/completions" && request.method === "POST") {
    apiCalls += 1;
    try {
      const body = JSON.parse(await readBody(request));
      const messages = body.messages || [];
      const user = messages.find((item) => item.role === "user")?.content || "";
      const system = messages.find((item) => item.role === "system")?.content || "";
      const forced = system.includes("用户已确认下面的内容不是");
      const start = user.indexOf("[");
      const items = start >= 0 ? JSON.parse(user.slice(start)) : [];
      if (body.model === "mock-slow-model") await sleep(1400);
      const output = items.map((item) => ({
        id: item.id,
        text:
          !forced && item.text === "Elon musk mote ho rhe"
            ? item.text
            : `中文翻译：${item.text}`
      }));
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(
        JSON.stringify({
          id: "mock",
          choices: [{ message: { role: "assistant", content: JSON.stringify(output) } }]
        })
      );
    } catch (error) {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: String(error.message || error) } }));
    }
    return;
  }
  response.writeHead(404, { "content-type": "text/plain" });
  response.end("not found");
});

await new Promise((resolve) => server.listen(HTTP_PORT, "127.0.0.1", resolve));

class Cdp {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (event) => reject(new Error(`ws error: ${event.message || "unknown"}`));
      this.ws.onmessage = (event) => {
        const message = JSON.parse(event.data);
        if (!message.id || !this.pending.has(message.id)) return;
        const { resolve: done, reject: fail } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) fail(new Error(message.error.message));
        else done(message.result);
      };
    });
  }

  send(method, params = {}, sessionId) {
    const id = ++this.id;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} -> ${response.status}`);
  return response.json();
}

async function waitFor(check, label, timeout = 30000, interval = 200) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      last = await check();
      if (last) return last;
    } catch (error) {
      last = String(error.message || error);
    }
    await sleep(interval);
  }
  throw new Error(`timeout waiting for ${label}; last=${JSON.stringify(last)}`);
}

const results = [];
function report(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${JSON.stringify(detail)}` : ""}`);
}

const settings = {
  apiBaseUrl: `http://127.0.0.1:${HTTP_PORT}/v1`,
  apiKey: "mock-key",
  model: "mock-slow-model",
  targetLang: "zh-CN",
  sourceLang: "auto",
  displayMode: "below",
  lazyTranslate: false,
  showLoading: true,
  pageContextEnabled: false,
  cacheEnabled: false,
  autoTranslate: false,
  subtitleTranslate: false,
  batchSize: 6,
  maxBatchChars: 3000,
  concurrency: 1,
  minTextLength: 1,
  requestDelayMs: 0,
  selectionTranslate: "off"
};

const chrome = spawn(
  "google-chrome",
  [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--no-first-run",
    "--no-default-browser-check",
    "--no-proxy-server",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    "about:blank"
  ],
  { stdio: ["ignore", "ignore", "pipe"] }
);

let cleanupDone = false;
async function cleanup() {
  if (cleanupDone) return;
  cleanupDone = true;
  try {
    chrome.kill("SIGKILL");
  } catch {
    // ignore
  }
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  rmSync(PROFILE, { recursive: true, force: true });
}

try {
  const version = await waitFor(
    async () => {
      try {
        return await fetchJson(`http://127.0.0.1:${PORT}/json/version`);
      } catch {
        return null;
      }
    },
    "chrome devtools",
    30000,
    400
  );
  const browser = new Cdp(version.webSocketDebuggerUrl);
  await browser.connect();

  const loaded = await browser.send("Extensions.loadUnpacked", { path: EXT });
  report("载入扩展", !!loaded?.id, loaded);
  await sleep(1000);

  const targetInfos = await browser.send("Target.getTargets");
  const workerTarget = targetInfos.targetInfos.find(
    (info) => info.type === "service_worker" && info.url.includes(loaded.id)
  );
  if (!workerTarget) throw new Error("service worker not found");
  const workerSession = (
    await browser.send("Target.attachToTarget", { targetId: workerTarget.targetId, flatten: true })
  ).sessionId;
  await browser.send("Runtime.enable", {}, workerSession);

  const workerEval = async (expression) => {
    const result = await browser.send(
      "Runtime.evaluate",
      { expression, awaitPromise: true, returnByValue: true },
      workerSession
    );
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    }
    return result.result?.value;
  };

  const saveSettings = (next) =>
    workerEval(
      `(async () => { await chrome.storage.local.set({ settings: ${JSON.stringify(next)} }); return "ok"; })()`
    );

  async function openPage(url, readyExpression) {
    await browser.send("Target.createTarget", { url });
    const target = await waitFor(
      async () => {
        const list = await browser.send("Target.getTargets");
        return list.targetInfos.find((info) => info.type === "page" && info.url === url) || null;
      },
      `target ${url}`,
      20000,
      300
    );
    const session = (
      await browser.send("Target.attachToTarget", { targetId: target.targetId, flatten: true })
    ).sessionId;
    await browser.send("Runtime.enable", {}, session);
    await browser.send("Page.enable", {}, session);
    const evaluate = async (expression) => {
      const result = await browser.send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        session
      );
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      }
      return result.result?.value;
    };
    await waitFor(() => evaluate(readyExpression), `ready ${url}`, 30000, 300);
    return { evaluate, session };
  }

  async function sendToTab(message) {
    return workerEval(`(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((item) => item.url && item.url.startsWith(${JSON.stringify(PAGE_URL)}));
      if (!tab) return "no tab";
      try {
        return await chrome.tabs.sendMessage(tab.id, ${JSON.stringify(message)}, { frameId: 0 });
      } catch (error) {
        return "error: " + error.message;
      }
    })()`);
  }

  const contentState = () => sendToTab({ type: "LIT_GET_STATE" });

  await saveSettings(settings);

  // ---------- 设置页开关 ----------
  const optionsUrl = `chrome-extension://${loaded.id}/src/options.html`;
  const options = await openPage(
    optionsUrl,
    `document.readyState === 'complete' && !!document.getElementById('showLoading')`
  );
  await sleep(500);
  const optionsBefore = await options.evaluate(
    `document.getElementById('showLoading').checked`
  );
  await options.evaluate(`(async () => {
    const input = document.getElementById('showLoading');
    input.checked = false;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('saveBtn').click();
    await new Promise((resolve) => setTimeout(resolve, 500));
    return true;
  })()`);
  const storedLoading = await workerEval(
    `(async () => { const stored = await chrome.storage.local.get("settings"); return stored.settings?.showLoading; })()`
  );
  report(
    "设置页可关闭加载动画并持久化",
    optionsBefore === true && storedLoading === false,
    { before: optionsBefore, stored: storedLoading }
  );
  const advancedControls = await options.evaluate(`({
    toggle: !!document.getElementById('advancedContextEnabled'),
    scopes: Array.from(document.querySelectorAll('#advancedContextScope option')).map((item) => item.value),
    usage: !!document.getElementById('usageSummary'),
    openUsage: !!document.getElementById('openUsageBtn')
  })`);
  report(
    "设置页提供高级上下文与今日消耗入口",
    advancedControls.toggle &&
      advancedControls.scopes.join(",") === "article,page,viewport" &&
      advancedControls.usage &&
      advancedControls.openUsage,
    advancedControls
  );

  await saveSettings(settings);

  // ---------- 页面加载动画 ----------
  const page = await openPage(
    PAGE_URL,
    `document.readyState === 'complete' && !!document.getElementById('p1')`
  );
  await waitFor(async () => (await contentState())?.ok, "content script ready", 20000, 300);

  await sendToTab({ type: "LIT_TRANSLATE_PAGE", settings });
  const belowLoading = await waitFor(
    () =>
      page.evaluate(`(() => {
        const loading = document.querySelector('#p1 .lit-loading');
        if (!loading) return null;
        return {
          spinner: !!loading.querySelector('.lit-loading-spinner'),
          label: loading.querySelector('.lit-loading-label')?.textContent || "",
          bars: loading.querySelectorAll('.lit-loading-bar').length,
          busy: loading.getAttribute('aria-busy') || ""
        };
      })()`),
    "below loading indicator",
    5000,
    100
  );
  report(
    "双语模式翻译时显示 spinner + shimmer",
    belowLoading.spinner && belowLoading.bars === 3 && belowLoading.label === "翻译中",
    belowLoading
  );

  const belowDone = await waitFor(
    () =>
      page.evaluate(`(() => {
        const wrap = document.querySelector('#p1 .lit-translation:not(.lit-loading)');
        return wrap && /[\\u4e00-\\u9fff]/.test(wrap.textContent)
          ? { text: wrap.textContent, loading: !!document.querySelector('#p1 .lit-loading') }
          : null;
      })()`),
    "below translation done",
    30000
  );
  report("翻译完成后移除加载态并显示译文", !belowDone.loading, belowDone);

  const echoRetried = await waitFor(
    () =>
      page.evaluate(`(() => {
        const block = document.getElementById('p3');
        const wrap = block.querySelector('.lit-translation:not(.lit-loading)');
        return wrap && /[\\u4e00-\\u9fff]/.test(wrap.textContent)
          ? { text: wrap.textContent }
          : null;
      })()`),
    "untranslated echo retried",
    20000
  );
  report(
    "模型原样返回拉丁字母内容时会带强制提示重试",
    echoRetried.text !== "Elon musk mote ho rhe",
    echoRetried
  );

  // ---------- 双语 / 仅译文切换不重新请求 ----------
  const callsBeforeModeSwitch = apiCalls;
  await sendToTab({
    type: "LIT_SETTINGS_CHANGED",
    settings: { ...settings, displayMode: "replace" }
  });
  const switchedToReplace = await waitFor(
    () =>
      page.evaluate(`(() => {
        const block = document.getElementById('p1');
        return block.getAttribute('data-lit-translation-only') === '1' &&
          /[\\u4e00-\\u9fff]/.test(block.textContent) &&
          !block.querySelector('.lit-translation')
          ? { text: block.textContent }
          : null;
      })()`),
    "switch to replace without request",
    5000,
    100
  );
  report(
    "切换仅译文只重排 DOM，不重新请求",
    apiCalls === callsBeforeModeSwitch,
    { apiCalls, before: callsBeforeModeSwitch, text: switchedToReplace.text.slice(0, 40) }
  );

  await sendToTab({
    type: "LIT_SETTINGS_CHANGED",
    settings: { ...settings, displayMode: "below" }
  });
  const switchedBack = await waitFor(
    () =>
      page.evaluate(`(() => {
        const block = document.getElementById('p1');
        const wrap = block.querySelector('.lit-translation');
        return !block.hasAttribute('data-lit-translation-only') &&
          block.textContent.includes('The loading skeleton should be visible') &&
          wrap && /[\\u4e00-\\u9fff]/.test(wrap.textContent)
          ? { text: wrap.textContent }
          : null;
      })()`),
    "switch back to below without request",
    5000,
    100
  );
  report(
    "切回双语复用已有译文，不重新请求",
    apiCalls === callsBeforeModeSwitch,
    { apiCalls, before: callsBeforeModeSwitch, text: switchedBack.text.slice(0, 40) }
  );

  // ---------- 译文缓存命中 ----------
  await workerEval(
    `(async () => { await cacheClear(); return true; })()`
  );
  const cacheSettings = { ...settings, cacheEnabled: true };
  await sendToTab({ type: "LIT_RESTORE" });
  const callsBeforeWarm = apiCalls;
  await sendToTab({ type: "LIT_TRANSLATE_PAGE", settings: cacheSettings });
  await waitFor(
    () =>
      page.evaluate(
        `/[\\u4e00-\\u9fff]/.test(document.querySelector('#p1 .lit-translation:not(.lit-loading)')?.textContent || '')`
      ),
    "warm cache translation",
    30000
  );
  await waitFor(
    () =>
      page.evaluate(
        `/[\\u4e00-\\u9fff]/.test(document.querySelector('#p3 .lit-translation:not(.lit-loading)')?.textContent || '')`
      ),
    "warm cache echo retry",
    30000
  );
  const callsAfterWarm = apiCalls;
  await sendToTab({ type: "LIT_RESTORE" });
  await sendToTab({ type: "LIT_TRANSLATE_PAGE", settings: cacheSettings });
  const cachedAgain = await waitFor(
    () =>
      page.evaluate(
        `/[\\u4e00-\\u9fff]/.test(document.querySelector('#p1 .lit-translation:not(.lit-loading)')?.textContent || '')`
      ),
    "cached translation",
    15000
  );
  report(
    "再次翻译命中缓存，不新增接口请求",
    callsAfterWarm > callsBeforeWarm && apiCalls === callsAfterWarm && cachedAgain === true,
    { before: callsBeforeWarm, afterWarm: callsAfterWarm, now: apiCalls }
  );

  // ---------- 仅译文模式加载动画 ----------
  await sendToTab({ type: "LIT_RESTORE" });
  await waitFor(
    () => page.evaluate(`!document.querySelector('#p1 .lit-translation') && !document.querySelector('#p1').hasAttribute('data-lit-translation-only')`),
    "restore before replace test",
    10000
  );

  const replaceSettings = { ...settings, displayMode: "replace" };
  const replaceBaseline = await page.evaluate(
    `({ height: document.getElementById('p1').offsetHeight })`
  );
  await sendToTab({ type: "LIT_TRANSLATE_PAGE", settings: replaceSettings });
  await sleep(450);
  const replaceLoading = await page.evaluate(`(() => {
    const block = document.getElementById('p1');
    const style = getComputedStyle(block);
    return {
      loading: !!block.querySelector('.lit-loading'),
      inlineMarked: block.getAttribute('data-lit-translating') === '1',
      shimmer: /(linear-gradient|lit-inline-shimmer)/.test(style.backgroundImage + ' ' + style.animationName),
      height: block.offsetHeight,
      originalKept: block.textContent.includes('loading skeleton should be visible')
    };
  })()`);
  report(
    "仅译文模式不插入加载块，改为原文背景扫光且不改变高度",
    replaceLoading.loading === false &&
      replaceLoading.inlineMarked === true &&
      replaceLoading.shimmer === true &&
      replaceLoading.originalKept &&
      Math.abs(replaceLoading.height - replaceBaseline.height) <= 1,
    { ...replaceLoading, baselineHeight: replaceBaseline.height }
  );

  const replaceDone = await waitFor(
    () =>
      page.evaluate(`(() => {
        const block = document.getElementById('p1');
        return {
          text: block.textContent,
          loading: !!block.querySelector('.lit-loading'),
          inlineMarked: block.getAttribute('data-lit-translating') === '1',
          marked: block.getAttribute('data-lit-translation-only') === '1',
          translationCount: block.querySelectorAll('.lit-translation').length
        };
      })()`).then((value) =>
        !value.loading && !value.inlineMarked && value.marked && /[\u4e00-\u9fff]/.test(value.text) ? value : null
      ),
    "replace translation done",
    30000
  );
  const replaceSourceHits = replaceDone.text.split("The loading skeleton should be visible").length - 1;
  report(
    "仅译文完成时清理加载态且只保留译文",
    replaceSourceHits === 1 && replaceDone.translationCount === 0 && replaceDone.inlineMarked === false,
    { ...replaceDone, sourceHits: replaceSourceHits }
  );

  await sendToTab({ type: "LIT_RESTORE" });
  const replaceRestored = await waitFor(
    () =>
      page.evaluate(`(() => {
        const block = document.getElementById('p1');
        return {
          text: block.textContent,
          clean:
            !block.hasAttribute('data-lit-translation-only') &&
            !block.hasAttribute('data-lit-translating') &&
            !block.querySelector('.lit-translation')
        };
      })()`).then((value) =>
        value.clean && value.text.includes("loading skeleton should be visible") ? value : null
      ),
    "replace restore",
    10000
  );
  report("仅译文模式恢复原文", !!replaceRestored, replaceRestored);

  // ---------- 关闭开关后不显示加载动画 ----------
  const withoutLoading = { ...settings, showLoading: false };
  await sendToTab({ type: "LIT_TRANSLATE_PAGE", settings: withoutLoading });
  await sleep(400);
  const hiddenLoading = await page.evaluate(
    `({
      loading: !!document.querySelector('.lit-loading'),
      inlineMarked: !!document.querySelector('[data-lit-translating="1"]')
    })`
  );
  report(
    "关闭开关后翻译时不出现加载节点或扫光",
    hiddenLoading.loading === false && hiddenLoading.inlineMarked === false,
    hiddenLoading
  );

  await waitFor(
    () => page.evaluate(`document.querySelector('#p1 .lit-translation')?.textContent.includes("中文翻译")`),
    "translation completes without loading",
    30000
  );

  // ---------- 划词面板加载动画 ----------
  await sendToTab({ type: "LIT_SETTINGS_CHANGED", settings });
  await sendToTab({ type: "LIT_TRANSLATE_SELECTION", text: "Translate this selected sentence." });
  const panelLoading = await waitFor(
    () =>
      page.evaluate(`(() => {
        const host = document.querySelector('.lit-ui-host');
        const root = host?.shadowRoot;
        const body = root?.querySelector('.panel .body');
        if (!body) return null;
        return {
          spinner: !!body.querySelector('.panel-loading-spinner'),
          skeleton: body.querySelectorAll('.skeleton span').length,
          label: body.querySelector('.panel-loading-text')?.textContent || ""
        };
      })()`),
    "selection panel loading",
    5000,
    100
  );
  report(
    "划词面板显示 spinner + skeleton",
    panelLoading.spinner && panelLoading.skeleton === 3 && panelLoading.label === "翻译中",
    panelLoading
  );

  await waitFor(
    () =>
      page.evaluate(`(() => {
        const root = document.querySelector('.lit-ui-host')?.shadowRoot;
        const text = root?.querySelector('.panel .text')?.textContent || "";
        return /[\\u4e00-\\u9fff]/.test(text) ? text : null;
      })()`),
    "selection panel translation",
    30000
  );

  await sendToTab({ type: "LIT_SETTINGS_CHANGED", settings: withoutLoading });
  await sendToTab({ type: "LIT_TRANSLATE_SELECTION", text: "Another selected sentence." });
  const quietPanel = await waitFor(
    () =>
      page.evaluate(`(() => {
        const root = document.querySelector('.lit-ui-host')?.shadowRoot;
        const body = root?.querySelector('.panel .body');
        if (!body) return null;
        return body.querySelector('.panel-loading-quiet')?.textContent || "";
      })()`),
    "selection panel quiet loading",
    5000,
    100
  );
  report("关闭开关后划词面板只显示文字状态", quietPanel === "翻译中…", { text: quietPanel });

  // ---------- 今日消耗页面 ----------
  const usagePage = await openPage(
    `chrome-extension://${loaded.id}/src/usage.html`,
    `document.readyState === 'complete' && document.querySelectorAll('#details .detail-item').length === 9`
  );
  await sleep(500);
  const usageView = await usagePage.evaluate(`({
    requests: document.getElementById('heroRequests').textContent,
    hitRate: document.getElementById('heroHitRate').textContent,
    tokens: document.getElementById('heroTokens').textContent,
    trendCols: document.querySelectorAll('#trend .trend-col').length,
    hourCols: document.querySelectorAll('#hours .hour-col').length,
    details: document.querySelectorAll('#details .detail-item').length,
    hint: document.getElementById('heroHint').textContent
  })`);
  report(
    "今日消耗页面展示请求、缓存命中率与 24 小时分布",
    usageView.requests !== "—" &&
      /%$/.test(usageView.hitRate) &&
      usageView.tokens !== "—" &&
      usageView.trendCols === 7 &&
      usageView.hourCols === 24 &&
      usageView.details === 9,
    usageView
  );

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`);
  if (failed.length) process.exitCode = 1;
} finally {
  await cleanup();
}
