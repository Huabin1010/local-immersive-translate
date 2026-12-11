import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import https from "node:https";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const EXT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 9335;
const HTTPS_PORT = 8766;
const WORK = "/tmp/lit-e2e-sites";
const PROFILE = mkdtempSync(`${tmpdir()}/lit-e2e-sites-profile-`);
const CERT = `${WORK}/cert.pem`;
const KEY = `${WORK}/key.pem`;
const VIDEO = `${WORK}/x-video.webm`;

const X_URL = `https://x.com:${HTTPS_PORT}/x-mock.html`;
const X_MODERN_URL = `https://x.com:${HTTPS_PORT}/x-modern-mock.html`;
const YT_URL = `https://www.youtube.com:${HTTPS_PORT}/youtube-mock.html`;
const GITHUB_URL = `https://github.com:${HTTPS_PORT}/github-mock.html`;
const GENERIC_URL = `https://127.0.0.1:${HTTPS_PORT}/generic-mock.html`;
const SITE_AUTO_URL = `${GENERIC_URL}?site-auto=1`;
const SITE_NO_AUTO_URL = `${GENERIC_URL}?site-auto=0`;

mkdirSync(WORK, { recursive: true });

if (!existsSync(VIDEO)) {
  const generatedVideo = spawnSync("ffmpeg", [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=320x180:d=12:r=10",
    "-c:v",
    "libvpx",
    "-b:v",
    "80k",
    "-an",
    VIDEO
  ]);
  if (generatedVideo.status !== 0) {
    throw new Error(`ffmpeg failed: ${generatedVideo.stderr}`);
  }
}

if (!existsSync(CERT) || !existsSync(KEY)) {
  const generated = spawnSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    KEY,
    "-out",
    CERT,
    "-days",
    "2",
    "-subj",
    "/CN=local-immersive-translate.test",
    "-addext",
    "subjectAltName=DNS:x.com,DNS:github.com,DNS:www.youtube.com,DNS:*.youtube.com,DNS:music.youtube.com,IP:127.0.0.1"
  ]);
  if (generated.status !== 0) {
    throw new Error(`openssl failed: ${generated.stderr}`);
  }
}

const X_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>X mock</title></head>
<body>
  <header id="appHeader">Home Explore Notifications Messages</header>
  <nav id="appNav"><span>Trending now</span></nav>
  <main>
    <article data-testid="tweet">
      <div data-testid="User-Name"><span>Jane Doe</span><span>@janedoe</span></div>
      <div data-testid="tweetText" id="tweet1">The quick brown fox jumps over the lazy dog.</div>
      <div data-testid="tweetText" id="tweet2">Read the <a href="https://example.com/docs" id="tweetLink">official documentation</a> for more details.</div>
      <div role="group"><button id="likeBtn" type="button">Like</button><span id="likeCount">12</span></div>
    </article>
    <div id="videoHost" style="width:360px;height:200px;margin:20px auto;background:#000">
      <video id="tweetVideo" width="360" height="200" muted playsinline preload="auto" src="/x-video.webm"></video>
    </div>
    <div id="liveHost" style="margin:20px auto;width:360px">
      <div class="r-13awgt0 r-1pi2tsx r-13qz1uu">
        <div role="listbox">
          <div class="r-13awgt0 r-1lzbym2"><div dir="ltr"><span id="liveCaption">Live space caption one</span></div></div>
        </div>
      </div>
      <div class="r-1awozwy r-173mn98 r-1mf7evn r-7e3msg" id="liveReport">Live captions</div>
    </div>
    <aside data-testid="sidebarColumn">What is happening right now</aside>
  </main>
  <script>
    window.__initial = {
      tweet1: document.getElementById("tweet1").textContent,
      tweet2: document.getElementById("tweet2").textContent,
      userName: document.querySelector("[data-testid=User-Name]").textContent,
      header: document.getElementById("appHeader").textContent,
      nav: document.getElementById("appNav").textContent,
      aside: document.querySelector("aside").textContent,
      button: document.getElementById("likeBtn").textContent,
      link: document.getElementById("tweetLink")
    };
  </script>
</body>
</html>`;

const X_MODERN_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>X modern mock</title></head>
<body>
  <nav id="modernPrimaryNav" aria-label="Primary">
    <a id="grokNav" aria-label="Grok" href="/i/grok"><span>Grok</span></a>
    <a id="moneyNav" href="/i/money"><span>Money</span></a>
  </nav>
  <main>
    <article id="modernTweet">
      <div data-testid="User-Name"><span>Modern User</span><span>@modern</span></div>
      <div dir="auto" class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp">Modern X tweet body should be translated by the article rule.</div>
    </article>
    <article id="linkTweet">
      <div data-testid="User-Name"><span>Link User</span><span>@linkuser</span></div>
      <div id="linkBody" dir="auto" lang="en" class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp">Holy f*ck. This UI is absolute beauty.<br><br><a id="linkBodyAnchor" href="https://ranky.dev">ranky.dev</a></div>
    </article>
    <article id="leadTweet">
      <div id="leadBody" dir="auto" class="max-w-full text-lead font-normal text-primary letterforms-chirp wrap-anywhere">Elon musk mote ho rhe</div>
    </article>
    <article id="shortReplyTweet">
      <div id="shortReplyBody" dir="ltr" class="max-w-full text-body font-normal text-primary letterforms-chirp wrap-anywhere">Elon musk mote ho rhe</div>
    </article>
    <div id="adCell" data-testid="cellInnerDiv">
      <article id="promotedTweet">
        <div id="adBody" dir="auto" class="max-w-full text-body font-normal text-primary letterforms-chirp">Level Up with Modern Prop Trading</div>
      </article>
    </div>
    <article id="truncatedTweet">
      <div id="truncatedBody" dir="auto" class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp wrap-anywhere"><span>Lauren Tan eased off her own multi-model AI reviewers. This truncated tweet should also be translated.</span> <button id="showMoreButton" type="button" lang="zh-cn" class="max-w-full font-normal text-brand">显示更多</button></div>
    </article>
    <article id="mixedTweet">
      <div dir="auto" class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp">现在还活着的SKU
[1] g1.2tb.ai_subs_variant
Google AI Pro · 首阶段免费
offerId=12months-eft 免费（0 USD） P1Y [Google AI Pro (5 TB) (Google One)]
基础计划： monthly
阶段1：免费（0 USD） / 每12个月；共1期，持续12个月
阶段2：US$19.99 [USD] / 显示更多</div>
    </article>
    <article id="quoteTweet">
      <div dir="auto" class="max-w-full text-body font-normal text-primary whitespace-pre-wrap letterforms-chirp">Elon quote parent tweet should also be translated.</div>
      <div id="quotedCard" data-slot="embedded-tweet-frame" role="link" aria-labelledby="quotedName">
        <article id="quotedArticle">
          <div class="flex flex-col gap-1 p-3">
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <div class="flex min-w-0 items-center gap-1">
                <div id="quotedName" dir="auto" class="max-w-full text-body font-semibold text-primary">Jess X</div>
                <div id="quotedHandle" dir="ltr" class="max-w-full text-body font-normal text-secondary">@jess_X</div>
              </div>
              <div id="quotedBody" dir="auto" lang="en" class="max-w-full text-body font-normal text-primary line-clamp-5">The physical tension in my body while driving has drastically reduced since getting a Tesla with FSD.</div>
            </div>
          </div>
        </article>
      </div>
      <div id="quotedCardNoSlot" role="link">
        <article id="quotedArticleNoSlot">
          <div class="flex flex-col gap-1 p-3">
            <div class="flex min-w-0 flex-1 flex-col gap-1">
              <div class="flex min-w-0 items-center gap-1">
                <div id="quotedNameNoSlot" dir="auto" class="max-w-full text-body font-semibold text-primary">Legacy Quote</div>
              </div>
              <div id="quotedBodyNoSlot" dir="auto" lang="en" class="max-w-full text-body font-normal text-primary line-clamp-5">Quote tweet without data-slot should still be translated.</div>
            </div>
          </div>
        </article>
      </div>
    </article>
    <div id="profileBio" dir="auto" class="max-w-full text-body font-normal text-primary whitespace-pre-wrap wrap-anywhere">This profile bio outside an article should also be translated.</div>
  </main>
  <div id="photoViewer" role="dialog" aria-modal="true" aria-labelledby="modal-header">
    <div data-testid="swipe-to-dismiss">
      <img alt="Image" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='%23111'/%3E%3C/svg%3E" />
    </div>
    <div id="photoFooter">Photo viewer footer should never be translated.</div>
    <div id="photoCounter">1 of 3</div>
  </div>
</body>
</html>`;

const YT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><title>YouTube mock</title>
  <style>
    body { margin: 0; font-family: Roboto, sans-serif; background: #0f0f0f; color: #f1f1f1; }
    #movie_player { position: relative; width: 640px; height: 360px; margin: 24px auto; background: #000; }
    #movie_player video { width: 100%; height: 100%; }
    .ytp-subtitles-button { position: absolute; right: 16px; bottom: 16px; z-index: 70; }
    #ytp-caption-window-container { position: absolute; left: 0; right: 0; bottom: 56px; text-align: center; }
    .caption-window { display: inline-block; padding: 4px 10px; background: rgba(0,0,0,.62); font-size: 20px; }
    .content { width: 760px; margin: 24px auto; }
    yt-formatted-string { display: block; margin: 12px 0; }
    ytd-button-renderer { display: block; margin-top: 18px; }
    #descriptionText { white-space: pre-line; }
  </style>
</head>
<body>
  <div id="movie_player" class="html5-video-player playing-mode">
    <video id="movie_player_video" muted playsinline></video>
    <button class="ytp-subtitles-button" type="button" aria-pressed="true">CC</button>
    <div id="ytp-caption-window-container" class="ytp-caption-window-container">
      <div class="caption-window"><span class="caption-visual-line" id="captionLine">Hello from native captions</span></div>
    </div>
  </div>
  <div class="content">
    <h1 id="title">My YouTube Test Video</h1>
    <yt-formatted-string id="content-text">This description explains what the video is about and why it matters.</yt-formatted-string>
    <ytd-button-renderer><button id="subscribe" type="button">Subscribe</button></ytd-button-renderer>
  </div>
  <script>
    window.__initial = {
      title: document.getElementById("title").textContent,
      description: document.getElementById("content-text").textContent,
      caption: document.getElementById("captionLine").textContent,
      subscribe: document.getElementById("subscribe").textContent,
      player: document.getElementById("movie_player"),
      video: document.getElementById("movie_player_video")
    };
  </script>
</body>
</html>`;

const GENERIC_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Generic docs mock</title></head>
<body>
  <header>
    <a id="brandLink" href="/">LiquidGlass</a>
    <nav id="topNav">
      <button id="docsButton" type="button"><svg width="12" height="12"><path d="M0 0h12v12H0z"></path></svg><span>Docs</span></button>
      <a id="componentsLink" href="/components">Components</a>
      <a id="aiLink" href="/ai">For AI</a>
    </nav>
  </header>
  <div class="layout">
    <aside id="sidebar">
      <a id="installLink" href="/installation">Installation</a>
      <a id="badgeLink" href="/badge">Badge</a>
      <a id="badgeNavLink" href="/badge-link" style="display:flex;align-items:center;gap:8px;height:32px;">
        <span id="badgeNavLabel" class="truncate">Badges</span>
        <span id="badgeNavBadge"><span data-slot="badge">New</span></span>
      </a>
    </aside>
    <main>
      <article>
        <header>
          <div id="breadcrumb">Components</div>
          <h1 id="badgeTitle">Badge</h1>
          <p id="badgeDescription">A small glass badge with its text flowing through the lens.</p>
          <button id="copyPageButton" type="button"><svg width="12" height="12"><path d="M0 0h12v12H0z"></path></svg>Copy page</button>
          <a id="sourceLink" href="/source">Source</a>
        </header>
        <div role="tablist">
          <button id="previewTab" role="tab" type="button">Preview</button>
          <button id="codeTab" role="tab" type="button">Code</button>
        </div>
        <section><p id="bodyText">The badge renders inside a liquid glass lens without losing clarity.</p></section>
      </article>
    </main>
    <aside id="onThisPage">
      <div id="onThisPageTitle">On this page</div>
      <a id="usageLink" href="#usage">Usage</a>
      <a id="apiLink" href="#api">API reference</a>
    </aside>
  </div>
  <footer id="pageFooter">Built with care by the LiquidGlass team</footer>
</body>
</html>`;

const GITHUB_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>GitHub mock issue</title></head>
<body>
<header id="globalNav">Skip to content Sign in</header>
<nav id="repoNav">
  <a id="navOverview" href="/Huabin1010"><span><svg width="16" height="16"></svg></span><span id="navOverviewLabel">Overview</span></a>
  <a id="navRepos" href="?tab=repositories"><span id="navReposLabel">Repositories</span> <span class="Counter" id="navReposCount">47</span></a>
</nav>
<div id="repoStar" data-ga-click="Repository, click star button; text:Star"><button id="starBtn" type="button"><svg width="16" height="16"></svg><span id="starBtnLabel">Star</span></button></div>
<input id="repoFilter" type="search" placeholder="Find a repository...">
<div id="repoMeta">Updated <relative-time id="repoUpdated" datetime="2026-12-10T09:39:21Z">yesterday</relative-time></div>
<a id="followersLink" href="#"><span id="followersCount">2</span> followers</a>
<div id="hiddenTemplate" hidden><h3 id="hiddenOops">Oops! Something went wrong.</h3></div>
<main>
  <div id="repoContent">
    <h1 id="issueTitle">Shell injection in the MCP server</h1>
    <div class="markdown-body" id="issueBody">
      <p id="introPara">The server passes user input directly to <code class="notranslate">exec()</code> without any validation.</p>
      <h3 id="stepsHeading">Steps to reproduce</h3>
      <ul>
        <li id="stepOne">Install the package and start the server.</li>
        <li id="stepTwo">Send a crafted request to the MCP endpoint.</li>
      </ul>
      <p id="codePara">Run <code>pip install wechat-mcp</code> and then execute the command below.</p>
      <pre id="codeBlock"><code>npx wechat-mcp --token secret</code></pre>
      <p id="linkPara">See the <a id="issueLink" href="/octocat/Hello-World/issues/1">original report</a> for the full log.</p>
    </div>
    <div id="commentArea">
      <div class="markdown-body" id="commentBody">
        <p id="commentPara">Thanks for the detailed report. We will ship a fix in the next release.</p>
      </div>
    </div>
  </div>
  <aside id="repoSidebar">
    <p id="repoDescription" class="SidebarAbout-module_eqNI3a_description prc-Text-Text-9mHv3">Hello-World: a sample repository used by the test fixtures.</p>
  </aside>
</main>
<script>
  window.__initial = {
    title: document.getElementById("issueTitle").textContent,
    intro: document.getElementById("introPara").textContent,
    heading: document.getElementById("stepsHeading").textContent,
    stepOne: document.getElementById("stepOne").textContent,
    stepTwo: document.getElementById("stepTwo").textContent,
    codePara: document.getElementById("codePara").textContent,
    codeBlock: document.getElementById("codeBlock").textContent,
    linkPara: document.getElementById("linkPara").textContent,
    sidebar: document.getElementById("repoDescription").textContent,
    comment: document.getElementById("commentPara").textContent
  };
</script>
</body>
</html>`;

const TIMEDTEXT = {
  events: [
    { tStartMs: 1000, dDurationMs: 2000, segs: [{ utf8: "Hello world" }] },
    { tStartMs: 3500, dDurationMs: 1500, segs: [{ utf8: "Second line" }] }
  ]
};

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

const server = https.createServer(
  { key: readFileSync(KEY), cert: readFileSync(CERT) },
  async (request, response) => {
    const url = new URL(request.url || "/", `https://localhost:${HTTPS_PORT}`);
    if (url.pathname === "/api/timedtext") {
      response.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(TIMEDTEXT));
      return;
    }
    if (url.pathname === "/v1/chat/completions" && request.method === "POST") {
      try {
        apiCalls += 1;
        const body = JSON.parse(await readBody(request));
        if (body.model === "mock-slow-model") await sleep(1400);
        const user = (body.messages || []).find((item) => item.role === "user")?.content || "";
        const start = user.indexOf("[");
        const items = start >= 0 ? JSON.parse(user.slice(start)) : [];
        const output = items.map((item) => ({
          id: item.id,
          text: `中文翻译：${item.text}`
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
    if (url.pathname === "/x-video.webm") {
      response.writeHead(200, { "content-type": "video/webm" });
      response.end(readFileSync(VIDEO));
      return;
    }
    if (url.pathname === "/x-mock.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(X_HTML);
      return;
    }
    if (url.pathname === "/x-modern-mock.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(X_MODERN_HTML);
      return;
    }
    if (url.pathname === "/youtube-mock.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(YT_HTML);
      return;
    }
    if (url.pathname === "/github-mock.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(GITHUB_HTML);
      return;
    }
    if (url.pathname === "/generic-mock.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(GENERIC_HTML);
      return;
    }
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("not found");
  }
);

await new Promise((resolve) => server.listen(HTTPS_PORT, "127.0.0.1", resolve));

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
        if (message.id && this.pending.has(message.id)) {
          const { resolve: done, reject: fail } = this.pending.get(message.id);
          this.pending.delete(message.id);
          if (message.error) fail(new Error(message.error.message));
          else done(message.result);
        } else if (message.method === "Runtime.exceptionThrown") {
          const text = message.params?.exceptionDetails?.exception?.description;
          if (text) console.log("[page exception]", text.split("\n")[0]);
        }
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

async function waitFor(check, label, timeout = 60000, interval = 400) {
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
    "--ignore-certificate-errors",
    "--host-resolver-rules=MAP x.com 127.0.0.1, MAP github.com 127.0.0.1, MAP www.youtube.com 127.0.0.1, MAP m.youtube.com 127.0.0.1, MAP platform.twitter.com 127.0.0.1",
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

const settings = {
  apiBaseUrl: `https://127.0.0.1:${HTTPS_PORT}/v1`,
  apiKey: "mock-key",
  model: "mock-model",
  targetLang: "zh-CN",
  sourceLang: "auto",
  displayMode: "replace",
  lazyTranslate: false,
  showLoading: false,
  pageContextEnabled: false,
  cacheEnabled: false,
  autoTranslate: false,
  siteAutoTranslate: {},
  subtitleTranslate: true,
  batchSize: 6,
  maxBatchChars: 3000,
  concurrency: 2,
  minTextLength: 1,
  requestDelayMs: 0,
  selectionTranslate: "off"
};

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
    30000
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

  await workerEval(
    `(async () => { await chrome.storage.local.set({ settings: ${JSON.stringify(settings)} }); return "ok"; })()`
  );

  async function openPage(url, readyExpression) {
    await browser.send("Target.createTarget", { url });
    const target = await waitFor(
      async () => {
        const list = await browser.send("Target.getTargets");
        return list.targetInfos.find((info) => info.type === "page" && info.url === url) || null;
      },
      `target ${url}`,
      20000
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
    await waitFor(() => evaluate(readyExpression), `ready ${url}`, 30000);
    return { evaluate, session, targetId: target.targetId };
  }

  async function sendToTab(prefix, message, options = {}) {
    return workerEval(`(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((item) => item.url && item.url.startsWith(${JSON.stringify(prefix)}));
      if (!tab) return "no tab";
      try {
        return await chrome.tabs.sendMessage(tab.id, ${JSON.stringify(message)}, ${JSON.stringify(options)});
      } catch (error) {
        return "error: " + error.message;
      }
    })()`);
  }

  const contentState = (prefix) => sendToTab(prefix, { type: "LIT_GET_STATE" }, { frameId: 0 });

  async function waitContentDone(prefix, label) {
    return waitFor(
      async () => {
        const state = await contentState(prefix);
        if (!state || state.error) return null;
        if (state.status === "translating" || state.pending > 0) return null;
        return state.translated > 0 ? state : null;
      },
      label,
      90000
    );
  }

  // ---------- X / Twitter ----------
  const x = await openPage(X_URL, `document.readyState === 'complete' && !!document.getElementById('tweet1')`);
  await waitFor(
    async () => {
      const state = await contentState(`https://x.com:${HTTPS_PORT}/`);
      return state?.siteRule === "twitter" ? state : null;
    },
    "x rule detected",
    20000
  );
  report("X 命中 twitter 站点规则", true);

  const xInitial = await x.evaluate(`(() => ({
    tweet1: window.__initial.tweet1,
    tweet2: window.__initial.tweet2,
    userName: window.__initial.userName,
    header: window.__initial.header,
    nav: window.__initial.nav,
    aside: window.__initial.aside,
    button: window.__initial.button
  }))()`);

  await sendToTab(`https://x.com:${HTTPS_PORT}/`, {
    type: "LIT_TRANSLATE_PAGE",
    settings
  });
  const xState = await waitContentDone(`https://x.com:${HTTPS_PORT}/`, "x translation");
  report("X 只翻译推文正文区块", xState.siteRule === "twitter" && xState.translated === 2, xState);

  const xView = await x.evaluate(`(() => {
    const tweet1 = document.getElementById("tweet1");
    const tweet2 = document.getElementById("tweet2");
    const link = document.getElementById("tweetLink");
    return {
      tweet1: tweet1.textContent,
      tweet1Marked: tweet1.getAttribute("data-lit-translation-only"),
      tweet1Wrapper: !!tweet1.querySelector(".lit-translation"),
      tweet2: tweet2.textContent,
      tweet2Translation: tweet2.querySelector(".lit-translation")?.textContent || "",
      linkConnected: link.isConnected,
      linkHidden: !!link.closest("[data-lit-inline-hidden]"),
      linkClickable: link.getAttribute("href"),
      userName: document.querySelector("[data-testid=User-Name]").textContent,
      header: document.getElementById("appHeader").textContent,
      nav: document.getElementById("appNav").textContent,
      aside: document.querySelector("aside").textContent,
      button: document.getElementById("likeBtn").textContent
    };
  })()`);

  assert.match(xView.tweet1, /[\u4e00-\u9fff]/);
  report("推文正文就地替换为译文", xView.tweet1Marked === "1" && !xView.tweet1Wrapper, {
    text: xView.tweet1,
    marked: xView.tweet1Marked,
    wrapper: xView.tweet1Wrapper
  });
  report(
    "含链接推文在仅译文模式保留原文且不重复追加",
    xView.tweet2 === xInitial.tweet2 &&
      xView.tweet2Translation === "" &&
      xView.linkConnected &&
      !xView.linkHidden &&
      xView.linkClickable === "https://example.com/docs",
    {
      translation: xView.tweet2Translation,
      text: xView.tweet2,
      hidden: xView.linkHidden
    }
  );
  report(
    "用户名 / 导航 / 侧栏 / 按钮保持原文",
    xView.userName === xInitial.userName &&
      xView.header === xInitial.header &&
      xView.nav === xInitial.nav &&
      xView.aside === xInitial.aside &&
      xView.button === xInitial.button,
    {
      userName: xView.userName,
      header: xView.header,
      nav: xView.nav,
      aside: xView.aside,
      button: xView.button
    }
  );

  const expandedTweet2 =
    "Read the official documentation for more details. This expanded paragraph adds the rest of the story.";
  await x.evaluate(`(() => {
    document.getElementById("tweet2").textContent = ${JSON.stringify(expandedTweet2)};
    return true;
  })()`);
  const xExpanded = await waitFor(
    () =>
      x.evaluate(`(() => {
        const tweet2 = document.getElementById("tweet2");
        return tweet2.textContent.includes("expanded paragraph") &&
          tweet2.getAttribute("data-lit-translation-only") === "1" &&
          !tweet2.querySelector(".lit-translation") &&
          /[\\u4e00-\\u9fff]/.test(tweet2.textContent)
          ? {
              text: tweet2.textContent,
              marked: tweet2.getAttribute("data-lit-translation-only"),
              translationWrap: !!tweet2.querySelector(".lit-translation")
            }
          : null;
      })()`),
    "x expanded retranslation",
    20000
  );
  report(
    "推文展开重译后仍保持仅译文替换",
    xExpanded.marked === "1" && !xExpanded.translationWrap,
    xExpanded
  );

  await x.evaluate(`(() => {
    document.getElementById("tweet2").innerHTML =
      'Read the <a href="https://example.com/docs" id="tweetLink">official documentation</a> for more details.';
    return true;
  })()`);

  await sendToTab(`https://x.com:${HTTPS_PORT}/`, { type: "LIT_RESTORE" });
  const expectedTweet1 = xInitial.tweet1;
  const xRestored = await waitFor(
    async () => {
      const value = await x.evaluate(`(() => {
        const tweet1 = document.getElementById("tweet1");
        const tweet2 = document.getElementById("tweet2");
        return {
          tweet1: tweet1.textContent,
          tweet1Clean: !tweet1.hasAttribute("data-lit-translation-only"),
          tweet2Clean: !tweet2.querySelector(".lit-translation"),
          linkConnected: document.getElementById("tweetLink").isConnected
        };
      })()`);
      return value.tweet1Clean &&
        value.tweet2Clean &&
        value.linkConnected &&
        value.tweet1 === expectedTweet1
        ? value
        : null;
    },
    "x restore",
    20000
  );
  report("X 恢复后原文完全还原", !!xRestored, xRestored);

  // ---------- 新版 X DOM / 图片查看器 ----------
  const xModern = await openPage(
    X_MODERN_URL,
    `document.readyState === 'complete' && !!document.getElementById('modernTweet')`
  );
  await waitFor(
    async () => {
      const state = await contentState(X_MODERN_URL);
      return state?.siteRule === "twitter" ? state : null;
    },
    "x modern rule detected",
    20000
  );

  const modernInitial = await xModern.evaluate(`(() => ({
    modern: document.getElementById('modernTweet').textContent,
    lead: document.getElementById('leadBody').textContent,
    shortReply: document.getElementById('shortReplyBody').textContent,
    ad: document.getElementById('adBody').textContent,
    truncated: document.getElementById('truncatedBody').textContent,
    truncatedButton: document.getElementById('showMoreButton').textContent,
    mixed: document.getElementById('mixedTweet').textContent,
    quote: document.getElementById('quotedBody').textContent,
    quoteName: document.getElementById('quotedName').textContent,
    quoteNoSlot: document.getElementById('quotedBodyNoSlot').textContent,
    quoteNoSlotName: document.getElementById('quotedNameNoSlot').textContent,
    grokNav: document.getElementById('grokNav').textContent,
    moneyNav: document.getElementById('moneyNav').textContent,
    link: document.getElementById('linkBody').textContent,
    linkHref: document.getElementById('linkBodyAnchor').getAttribute('href'),
    photo: document.getElementById('photoViewer').textContent
  }))()`);

  const modernSettings = { ...settings, model: "mock-slow-model", showLoading: true };
  await sendToTab(X_MODERN_URL, {
    type: "LIT_TRANSLATE_PAGE",
    settings: modernSettings
  });
  await sleep(450);
  const modernInFlight = await xModern.evaluate(`(() => {
    const viewer = document.getElementById('photoViewer');
    return {
      dialogLoading: viewer.querySelectorAll('.lit-loading').length,
      dialogTranslations: viewer.querySelectorAll('.lit-translation').length,
      footerText: document.getElementById('photoFooter').textContent,
      counterText: document.getElementById('photoCounter').textContent
    };
  })()`);
  report(
    "X 图片查看器内不出现翻译中或译文",
    modernInFlight.dialogLoading === 0 &&
      modernInFlight.dialogTranslations === 0 &&
      modernInFlight.footerText === "Photo viewer footer should never be translated." &&
      modernInFlight.counterText === "1 of 3",
    modernInFlight
  );

  const modernDone = await waitFor(
    () =>
      xModern.evaluate(`(() => {
        const modern = document.getElementById('modernTweet');
        const lead = document.getElementById('leadBody');
        const shortReply = document.getElementById('shortReplyBody');
        const ad = document.getElementById('adBody');
        const truncated = document.getElementById('truncatedBody');
        const truncatedButton = document.getElementById('showMoreButton');
        const mixed = document.getElementById('mixedTweet');
        const bio = document.getElementById('profileBio');
        const quote = document.getElementById('quotedBody');
        const quoteName = document.getElementById('quotedName');
        const quoteNoSlot = document.getElementById('quotedBodyNoSlot');
        const quoteNoSlotName = document.getElementById('quotedNameNoSlot');
        const viewer = document.getElementById('photoViewer');
        const grokNav = document.getElementById('grokNav');
        const moneyNav = document.getElementById('moneyNav');
        const linkBody = document.getElementById('linkBody');
        const linkAnchor = linkBody.querySelector('.lit-replace a');
        const result = {
          modernText: modern.textContent,
          leadText: lead.textContent,
          leadMarked: lead.hasAttribute('data-lit-translation-only'),
          shortReplyText: shortReply.textContent,
          shortReplyMarked: shortReply.hasAttribute('data-lit-translation-only'),
          adText: ad.textContent,
          adMarked: ad.hasAttribute('data-lit-translation-only'),
          bioText: bio.textContent,
          truncatedText: truncated.textContent,
          truncatedMarked: truncated.hasAttribute('data-lit-translation-only'),
          truncatedButton: truncatedButton.textContent,
          mixedText: mixed.textContent,
          mixedMarked: mixed.hasAttribute('data-lit-translation-only'),
          mixedTranslations: mixed.querySelectorAll('.lit-translation').length,
          quoteText: quote.textContent,
          quoteMarked: quote.hasAttribute('data-lit-translation-only'),
          quoteName: quoteName.textContent,
          quoteNoSlotText: quoteNoSlot.textContent,
          quoteNoSlotMarked: quoteNoSlot.hasAttribute('data-lit-translation-only'),
          quoteNoSlotName: quoteNoSlotName.textContent,
          viewerText: viewer.textContent,
          viewerTranslations: viewer.querySelectorAll('.lit-translation').length,
          grokNavText: grokNav.textContent,
          grokNavMarked: grokNav.hasAttribute('data-lit-translation-only'),
          moneyNavText: moneyNav.textContent,
          linkText: linkBody.textContent,
          linkMarked: linkBody.hasAttribute('data-lit-translation-only'),
          linkAnchorHref: linkAnchor ? linkAnchor.getAttribute('href') : null,
          linkAnchorText: linkAnchor ? linkAnchor.textContent.trim() : null,
          loading: document.querySelectorAll('.lit-loading').length
        };
        return /[\\u4e00-\\u9fff]/.test(result.modernText) &&
          /[\\u4e00-\\u9fff]/.test(result.leadText) &&
          /[\\u4e00-\\u9fff]/.test(result.shortReplyText) &&
          /[\\u4e00-\\u9fff]/.test(result.adText) &&
          /[\\u4e00-\\u9fff]/.test(result.bioText) &&
          /[\\u4e00-\\u9fff]/.test(result.truncatedText) &&
          /[\\u4e00-\\u9fff]/.test(result.quoteText) &&
          /[\\u4e00-\\u9fff]/.test(result.quoteNoSlotText) &&
          /[\\u4e00-\\u9fff]/.test(result.linkText) &&
          result.linkAnchorHref === ${JSON.stringify(modernInitial.linkHref)} &&
          result.truncatedButton === ${JSON.stringify(modernInitial.truncatedButton)} &&
          result.mixedText === ${JSON.stringify(modernInitial.mixed)} &&
          result.quoteName === ${JSON.stringify(modernInitial.quoteName)} &&
          result.quoteNoSlotName === ${JSON.stringify(modernInitial.quoteNoSlotName)} &&
          result.viewerText === ${JSON.stringify(modernInitial.photo)} &&
          result.loading === 0
          ? result
          : null;
      })()`),
    "modern x translation",
    30000
  );
  report(
    "新版 X 正文/简介命中规则，图片查看器保持原样",
    modernDone.mixedMarked === false &&
      modernDone.mixedTranslations === 0 &&
      modernDone.viewerTranslations === 0 &&
      modernDone.loading === 0,
    modernDone
  );
  report(
    "中英混排的中文内容不会重复翻译",
    modernDone.mixedText === modernInitial.mixed &&
      modernDone.mixedMarked === false &&
      modernDone.mixedTranslations === 0,
    { text: modernDone.mixedText.slice(0, 80), marked: modernDone.mixedMarked }
  );
  report(
    "带「显示更多」按钮的长推文只翻译正文并保留按钮",
    modernDone.truncatedMarked === true &&
      modernDone.truncatedText !== modernInitial.truncated &&
      modernDone.truncatedText.includes("显示更多") &&
      modernDone.truncatedButton === modernInitial.truncatedButton,
    {
      text: modernDone.truncatedText,
      marked: modernDone.truncatedMarked,
      button: modernDone.truncatedButton
    }
  );
  report(
    "引用推文正文自动翻译且作者信息保持原文",
    modernDone.quoteMarked === true &&
      modernDone.quoteText !== modernInitial.quote &&
      modernDone.quoteName === modernInitial.quoteName,
    {
      quoteText: modernDone.quoteText,
      quoteMarked: modernDone.quoteMarked,
      quoteName: modernDone.quoteName
    }
  );
  report(
    "无 data-slot 的引用推文也会翻译且不误伤作者名",
    modernDone.quoteNoSlotMarked === true &&
      modernDone.quoteNoSlotText !== modernInitial.quoteNoSlot &&
      modernDone.quoteNoSlotName === modernInitial.quoteNoSlotName,
    {
      quoteNoSlotText: modernDone.quoteNoSlotText,
      quoteNoSlotMarked: modernDone.quoteNoSlotMarked,
      quoteNoSlotName: modernDone.quoteNoSlotName
    }
  );
  report(
    "X 左侧导航的 Grok / Money 等界面文案保持原文",
    modernDone.grokNavText === modernInitial.grokNav &&
      modernDone.moneyNavText === modernInitial.moneyNav &&
      modernDone.grokNavMarked === false,
    {
      grok: modernDone.grokNavText,
      grokMarked: modernDone.grokNavMarked,
      money: modernDone.moneyNavText
    }
  );
  report(
    "仅译文模式保留推文正文里的超链接",
    modernDone.linkAnchorHref === modernInitial.linkHref &&
      modernDone.linkAnchorText === "ranky.dev" &&
      modernDone.linkText.includes("ranky.dev"),
    {
      href: modernDone.linkAnchorHref,
      anchorText: modernDone.linkAnchorText,
      body: modernDone.linkText.slice(0, 120)
    }
  );
  report(
    "新版 X 的 text-lead 主帖、无 lang 的短回复和广告文案都会翻译",
    modernDone.leadMarked === true &&
      modernDone.leadText !== modernInitial.lead &&
      modernDone.shortReplyMarked === true &&
      modernDone.shortReplyText !== modernInitial.shortReply &&
      modernDone.adMarked === true &&
      modernDone.adText !== modernInitial.ad,
    {
      lead: modernDone.leadText,
      shortReply: modernDone.shortReplyText,
      ad: modernDone.adText
    }
  );

  await browser.send("Target.closeTarget", { targetId: xModern.targetId });
  await sleep(300);

  // URL 变化后重新匹配站点规则
  await x.evaluate(`history.pushState({}, "", "/home"); true`);
  await sleep(1200);
  const xRuleAfterPush = await contentState(`https://x.com:${HTTPS_PORT}/`);
  report("X 站内跳转重新匹配规则", xRuleAfterPush?.siteRule === "twitter", xRuleAfterPush);

  const xSubtitleState = () =>
    x.evaluate(`(() => {
      const overlay = document.getElementById("lit-subtitle-overlay");
      return {
        exists: !!overlay,
        visible: !!overlay && overlay.classList.contains("lit-subtitle-visible"),
        xMode: !!overlay && overlay.classList.contains("lit-subtitle-x"),
        original: overlay?.querySelector(".lit-subtitle-original")?.textContent || "",
        translation: overlay?.querySelector(".lit-subtitle-translation")?.textContent || "",
        nativeHidden: document.documentElement.classList.contains("lit-subtitle-native-hidden"),
        top: overlay?.style.top || "",
        left: overlay?.style.left || ""
      };
    })()`);

  await waitFor(
    async () =>
      x.evaluate(`document.getElementById("tweetVideo").readyState >= 2`),
    "x video metadata",
    30000
  );

  const xTrackReady = await x.evaluate(`(() => {
    const video = document.getElementById("tweetVideo");
    video.currentTime = 0;
    const track = video.addTextTrack("captions", "English", "en");
    track.mode = "showing";
    track.addCue(new VTTCue(0, 4, "X native caption one"));
    track.addCue(new VTTCue(5, 9, "X native caption two"));
    window.__xTrack = track;
    return { cues: track.cues.length, mode: track.mode, currentTime: video.currentTime };
  })()`);
  report("X 视频字幕轨已就绪", xTrackReady?.cues === 2, xTrackReady);

  const xCueOne = await waitFor(
    async () => {
      const value = await xSubtitleState();
      return value.visible &&
        value.xMode &&
        value.original.includes("X native caption one") &&
        /[\u4e00-\u9fff]/.test(value.translation) &&
        value.nativeHidden
        ? value
        : null;
    },
    "x video cue subtitle",
    30000
  );
  report("X 视频字幕显示原文与译文并隐藏原生字幕", !!xCueOne, xCueOne);

  await browser.send("Page.bringToFront", {}, x.session);
  const xSeek = await x.evaluate(`(async () => {
    const video = document.getElementById("tweetVideo");
    video.playbackRate = 8;
    try { await video.play(); } catch (error) {}
    const started = performance.now();
    while (video.currentTime < 5.2 && performance.now() - started < 10000) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    video.pause();
    video.dispatchEvent(new Event("timeupdate"));
    return {
      currentTime: video.currentTime,
      duration: video.duration,
      readyState: video.readyState,
      mode: window.__xTrack?.mode,
      active: window.__xTrack?.activeCues?.[0]?.text || ""
    };
  })()`);
  const xCueTwo = await waitFor(
    async () => {
      const value = await xSubtitleState();
      return value.visible &&
        value.original.includes("X native caption two") &&
        /[\u4e00-\u9fff]/.test(value.translation)
        ? value
        : null;
    },
    "x second video cue",
    20000
  );
  report("X 视频播放推进后切换字幕", !!xCueTwo, { ...xCueTwo, seek: xSeek.currentTime });

  await x.evaluate(`(() => {
    if (window.__xTrack) window.__xTrack.mode = "disabled";
    return true;
  })()`);
  const xLive = await waitFor(
    async () => {
      const value = await xSubtitleState();
      return value.visible &&
        value.original === "" &&
        value.translation.includes("Live space caption one") &&
        !value.nativeHidden
        ? value
        : null;
    },
    "x live caption",
    30000
  );
  report("X 直播字幕浮层只显示译文", !!xLive, xLive);

  await x.evaluate(`(() => {
    document.getElementById("liveCaption").textContent = "Live space caption updated";
    return true;
  })()`);
  const xLiveUpdated = await waitFor(
    async () => {
      const value = await xSubtitleState();
      return value.visible && value.translation.includes("Live space caption updated") ? value : null;
    },
    "x live caption update",
    30000
  );
  report("X 直播字幕变化后同步更新", !!xLiveUpdated, xLiveUpdated);

  await x.evaluate(`(() => {
    document.getElementById("liveHost").remove();
    return true;
  })()`);
  await waitFor(async () => ((await xSubtitleState()).visible ? null : true), "x live hidden", 15000);
  report("X 离开直播字幕场景后浮层隐藏", true);

  // ---------- YouTube ----------
  const yt = await openPage(
    YT_URL,
    `document.readyState === 'complete' && !!document.getElementById('movie_player')`
  );
  const ytState0 = await waitFor(
    async () => {
      const state = await contentState(`https://www.youtube.com:${HTTPS_PORT}/`);
      return state?.siteRule === "youtube" ? state : null;
    },
    "youtube rule detected",
    20000
  );
  report("YouTube 命中 youtube 站点规则", true, ytState0);

  await sendToTab(`https://www.youtube.com:${HTTPS_PORT}/`, {
    type: "LIT_TRANSLATE_PAGE",
    settings
  });
  const ytState = await waitContentDone(`https://www.youtube.com:${HTTPS_PORT}/`, "youtube translation");
  report("YouTube 页面翻译完成", ytState.siteRule === "youtube" && ytState.translated >= 2, ytState);

  const ytView = await yt.evaluate(`(() => ({
    title: document.getElementById("title").textContent,
    description: document.getElementById("content-text").textContent,
    subscribe: document.getElementById("subscribe").textContent,
    caption: document.getElementById("captionLine").textContent,
    captionTranslated: !!document.querySelector(".ytp-caption-window-container .lit-translation")
  }))()`);
  report(
    "YouTube 标题与描述翻译，按钮与原生字幕不动",
    /[\u4e00-\u9fff]/.test(ytView.title) &&
      /[\u4e00-\u9fff]/.test(ytView.description) &&
      ytView.subscribe === "Subscribe" &&
      ytView.caption === "Hello from native captions" &&
      !ytView.captionTranslated,
    ytView
  );

  const subtitleState = () =>
    yt.evaluate(`(() => {
      const overlay = document.getElementById("lit-subtitle-overlay");
      return {
        exists: !!overlay,
        visible: !!overlay && overlay.classList.contains("lit-subtitle-visible"),
        original: overlay?.querySelector(".lit-subtitle-original")?.textContent || "",
        translation: overlay?.querySelector(".lit-subtitle-translation")?.textContent || "",
        nativeHidden: document.documentElement.classList.contains("lit-subtitle-native-hidden")
      };
    })()`);

  const domSubtitle = await waitFor(
    async () => {
      const value = await subtitleState();
      return value.visible && /[\u4e00-\u9fff]/.test(value.translation) ? value : null;
    },
    "dom subtitle translation",
    30000
  );
  report(
    "DOM 字幕兜底：浮层只显示译文，原生保持可见",
    domSubtitle.original === "" &&
      domSubtitle.translation.includes("Hello from native captions") &&
      !domSubtitle.nativeHidden,
    domSubtitle
  );

  await yt.evaluate(`(() => {
    document.getElementById("captionLine").textContent = "A freshly changed caption line";
    return true;
  })()`);
  const changedSubtitle = await waitFor(
    async () => {
      const value = await subtitleState();
      return value.visible && value.translation.includes("A freshly changed caption line") ? value : null;
    },
    "changed dom subtitle",
    30000
  );
  report("原生字幕变化后浮层同步更新", !!changedSubtitle, changedSubtitle);

  await yt.evaluate(`(() => {
    document.getElementById("captionLine").textContent = "";
    return true;
  })()`);
  await waitFor(async () => ((await subtitleState()).visible ? null : true), "subtitle hidden", 15000);
  report("字幕清空后浮层隐藏", true);

  const timedtextResult = await yt.evaluate(`(async () => {
    const response = await fetch("/api/timedtext?v=abc123&lang=en");
    const data = await response.json();
    return data.events.length;
  })()`);
  report("timedtext 请求被 MAIN world 钩子捕获", timedtextResult === 2, { events: timedtextResult });

  await yt.evaluate(`(() => {
    const video = document.getElementById("movie_player_video");
    try { video.currentTime = 1.4; } catch (error) {}
    document.getElementById("captionLine").textContent = "Native caption during cue playback";
    return video.currentTime;
  })()`);

  const cueSubtitle = await waitFor(
    async () => {
      const value = await subtitleState();
      return value.visible &&
        value.original.includes("Hello world") &&
        /[\u4e00-\u9fff]/.test(value.translation)
        ? value
        : null;
    },
    "cue subtitle",
    30000
  );
  report(
    "timedtext 字幕按播放时间显示，原生字幕隐藏",
    cueSubtitle.nativeHidden &&
      cueSubtitle.original === "Hello world" &&
      cueSubtitle.translation.includes("Hello world"),
    cueSubtitle
  );

  await yt.evaluate(`(() => {
    document.getElementById("movie_player_video").currentTime = 3.7;
    return true;
  })()`);
  const secondCue = await waitFor(
    async () => {
      const value = await subtitleState();
      return value.visible &&
        value.original.includes("Second line") &&
        /[\u4e00-\u9fff]/.test(value.translation)
        ? value
        : null;
    },
    "second cue subtitle",
    20000
  );
  report("播放推进后切换到下一条字幕", !!secondCue, secondCue);

  await yt.evaluate(`(() => {
    document.getElementById("movie_player").classList.add("ad-showing");
    return true;
  })()`);
  await waitFor(async () => ((await subtitleState()).visible ? null : true), "ad hides subtitle", 15000);
  await yt.evaluate(`(() => {
    document.getElementById("movie_player").classList.remove("ad-showing");
    return true;
  })()`);
  const afterAd = await waitFor(
    async () => {
      const value = await subtitleState();
      return value.visible ? value : null;
    },
    "subtitle after ad",
    15000
  );
  report("广告期间隐藏字幕浮层，结束后恢复", afterAd.visible && afterAd.nativeHidden, afterAd);

  await yt.evaluate(`(() => {
    document.querySelector(".ytp-subtitles-button").setAttribute("aria-pressed", "false");
    return true;
  })()`);
  await waitFor(async () => ((await subtitleState()).visible ? null : true), "cc off", 15000);
  report("关闭 CC 后字幕浮层消失", true);

  await yt.evaluate(`(() => {
    document.querySelector(".ytp-subtitles-button").setAttribute("aria-pressed", "true");
    return true;
  })()`);
  const ccOn = await waitFor(
    async () => {
      const value = await subtitleState();
      return value.visible ? value : null;
    },
    "cc on",
    15000
  );
  report("重新开启 CC 后字幕浮层恢复", !!ccOn, ccOn);

  await sendToTab(`https://www.youtube.com:${HTTPS_PORT}/`, { type: "LIT_RESTORE" });
  const ytRestored = await waitFor(
    async () => {
      const value = await yt.evaluate(`(() => ({
        title: document.getElementById("title").textContent,
        description: document.getElementById("content-text").textContent,
        translations: document.querySelectorAll(".lit-translation[data-lit-translation]").length
      }))()`);
      return value.title === "My YouTube Test Video" &&
        value.description === "This description explains what the video is about and why it matters." &&
        value.translations === 0
        ? value
        : null;
    },
    "youtube restore",
    20000
  );
  report("YouTube 恢复页面翻译", !!ytRestored, ytRestored);

  await sendToTab(`https://www.youtube.com:${HTTPS_PORT}/`, {
    type: "LIT_SETTINGS_CHANGED",
    settings: { ...settings, subtitleTranslate: false }
  });
  await waitFor(async () => ((await subtitleState()).visible ? null : true), "subtitle disabled", 15000);
  const subsOff = await subtitleState();
  report("关闭字幕翻译设置后浮层停止", !subsOff.visible && !subsOff.nativeHidden, subsOff);

  // ---------- 通用页面：页头 / 导航 / 侧栏 / 按钮文案 ----------
  const generic = await openPage(
    GENERIC_URL,
    `document.readyState === 'complete' && !!document.getElementById('badgeTitle')`
  );
  const genericState0 = await waitFor(
    async () => {
      const state = await contentState(`https://127.0.0.1:${HTTPS_PORT}/`);
      return state && !state.error ? state : null;
    },
    "generic page ready",
    20000
  );
  report("通用页面未命中站点规则", genericState0.siteRule === "", genericState0);

  await sendToTab(`https://127.0.0.1:${HTTPS_PORT}/`, {
    type: "LIT_TRANSLATE_PAGE",
    settings
  });
  const genericState = await waitContentDone(
    `https://127.0.0.1:${HTTPS_PORT}/`,
    "generic translation"
  );
  const genericView = await generic.evaluate(`(() => ({
    docs: document.getElementById('docsButton').textContent,
    navComponents: document.getElementById('componentsLink').textContent,
    navAi: document.getElementById('aiLink').textContent,
    breadcrumb: document.getElementById('breadcrumb').textContent,
    title: document.getElementById('badgeTitle').textContent,
    description: document.getElementById('badgeDescription').textContent,
    copy: document.getElementById('copyPageButton').textContent,
    source: document.getElementById('sourceLink').textContent,
    preview: document.getElementById('previewTab').textContent,
    code: document.getElementById('codeTab').textContent,
    sidebarInstall: document.getElementById('installLink').textContent,
    sidebarBadge: document.getElementById('badgeLink').textContent,
    onThisPage: document.getElementById('onThisPageTitle').textContent,
    usage: document.getElementById('usageLink').textContent,
    api: document.getElementById('apiLink').textContent,
    footer: document.getElementById('pageFooter').textContent,
    docsSvg: !!document.querySelector('#docsButton svg'),
    copySvg: !!document.querySelector('#copyPageButton svg'),
    badgeNavLabel: document.getElementById('badgeNavLabel').textContent,
    badgeNavBadge: document.getElementById('badgeNavBadge').textContent,
    badgeNavTranslations: document.querySelectorAll('#badgeNavLink .lit-translation').length,
    badgeNavDisplay: getComputedStyle(document.getElementById('badgeNavLink')).display,
    badgeNavChildren: document.getElementById('badgeNavLink').children.length
  }))()`);
  const genericTexts = [
    genericView.docs,
    genericView.navComponents,
    genericView.navAi,
    genericView.breadcrumb,
    genericView.title,
    genericView.description,
    genericView.copy,
    genericView.source,
    genericView.preview,
    genericView.code,
    genericView.sidebarInstall,
    genericView.sidebarBadge,
    genericView.onThisPage,
    genericView.usage,
    genericView.api,
    genericView.footer
  ];
  report(
    "通用页面页头 / 导航 / 侧栏 / 按钮文案均被翻译",
    genericState.translated >= 15 && genericTexts.every((text) => /[\u4e00-\u9fff]/.test(text)),
    { translated: genericState.translated, texts: genericTexts }
  );
  report(
    "翻译按钮时保留图标节点",
    genericView.docsSvg && genericView.copySvg,
    { docsSvg: genericView.docsSvg, copySvg: genericView.copySvg }
  );
  report(
    "侧边栏链接原地翻译，不破坏 flex 布局与徽标",
    /[\u4e00-\u9fff]/.test(genericView.badgeNavLabel) &&
      /[\u4e00-\u9fff]/.test(genericView.badgeNavBadge) &&
      genericView.badgeNavTranslations === 0 &&
      genericView.badgeNavDisplay === "flex" &&
      genericView.badgeNavChildren === 2,
    {
      label: genericView.badgeNavLabel,
      badge: genericView.badgeNavBadge,
      translations: genericView.badgeNavTranslations,
      display: genericView.badgeNavDisplay,
      children: genericView.badgeNavChildren
    }
  );

  await sendToTab(`https://127.0.0.1:${HTTPS_PORT}/`, { type: "LIT_RESTORE" });
  const genericRestored = await waitFor(
    async () => {
      const value = await generic.evaluate(`(() => ({
        title: document.getElementById('badgeTitle').textContent,
        docs: document.getElementById('docsButton').textContent,
        badgeNavLabel: document.getElementById('badgeNavLabel').textContent,
        badgeNavBadge: document.getElementById('badgeNavBadge').textContent,
        badgeNavChildren: document.getElementById('badgeNavLink').children.length,
        footer: document.getElementById('pageFooter').textContent,
        translations: document.querySelectorAll('.lit-translation').length
      }))()`);
      return value.title === "Badge" &&
        value.docs === "Docs" &&
        value.badgeNavLabel === "Badges" &&
        value.badgeNavBadge === "New" &&
        value.badgeNavChildren === 2 &&
        value.footer === "Built with care by the LiquidGlass team" &&
        value.translations === 0
        ? value
        : null;
    },
    "generic restore",
    20000
  );
  report("通用页面恢复后原文完全还原", !!genericRestored, genericRestored);

  // ---------- GitHub README / Issue 正文 ----------
  const github = await openPage(
    GITHUB_URL,
    `document.readyState === 'complete' && !!document.getElementById('introPara')`
  );
  const githubPrefix = `https://github.com:${HTTPS_PORT}/`;
  await waitFor(
    async () => {
      const state = await contentState(githubPrefix);
      return state && !state.error && state.siteRule === "github" ? state : null;
    },
    "github rule detected",
    20000
  );
  report("GitHub 命中 github 站点规则", true);

  const githubInitial = await github.evaluate(`({ ...window.__initial })`);

  await sendToTab(githubPrefix, { type: "LIT_TRANSLATE_PAGE", settings });
  const githubState = await waitContentDone(githubPrefix, "github translation");
  report("GitHub issue 正文按段落翻译", githubState.translated >= 6, githubState);

  const visibleCodes = (id) => `[...document.getElementById('${id}').querySelectorAll('code')]
    .filter((el) => !el.hasAttribute('data-lit-inline-hidden'))
    .map((el) => el.textContent)`;
  const githubView = await github.evaluate(`(() => {
    const issueBody = document.getElementById('issueBody');
    const issueLink = document.getElementById('issueLink');
    return {
      title: document.getElementById('issueTitle').textContent,
      intro: document.getElementById('introPara').textContent,
      introMarked: document.getElementById('introPara').getAttribute('data-lit-translation-only'),
      introCodes: ${visibleCodes("introPara")},
      introCodeCount: document.querySelectorAll('#introPara code').length,
      heading: document.getElementById('stepsHeading').textContent,
      stepOne: document.getElementById('stepOne').textContent,
      stepTwo: document.getElementById('stepTwo').textContent,
      codePara: document.getElementById('codePara').textContent,
      codeParaCodes: ${visibleCodes("codePara")},
      codeBlock: document.getElementById('codeBlock').textContent,
      codeBlockHidden: document.querySelector('#codeBlock code').hasAttribute('data-lit-inline-hidden'),
      linkText: document.getElementById('linkPara').textContent,
      linkHref: issueLink.getAttribute('href'),
      linkHidden: issueLink.hasAttribute('data-lit-inline-hidden'),
      linkClones: [...document.getElementById('linkPara').querySelectorAll('a')]
        .filter((el) => !el.closest('[data-lit-inline-hidden]'))
        .map((el) => ({ href: el.getAttribute('href'), text: el.textContent })),
      bodyMarked: issueBody.getAttribute('data-lit-translation-only'),
      sidebar: document.getElementById('repoDescription').textContent,
      comment: document.getElementById('commentPara').textContent
    };
  })()`);
  const chinese = (text) => /[\u4e00-\u9fff]/.test(text);

  report(
    "GitHub issue 标题 / 段落 / 列表项翻译为中文",
    chinese(githubView.title) &&
      chinese(githubView.intro) &&
      chinese(githubView.heading) &&
      chinese(githubView.stepOne) &&
      chinese(githubView.stepTwo) &&
      chinese(githubView.sidebar) &&
      chinese(githubView.comment),
    {
      title: githubView.title,
      heading: githubView.heading,
      stepOne: githubView.stepOne,
      sidebar: githubView.sidebar,
      comment: githubView.comment
    }
  );
  report(
    "含行内代码的段落整段替换且代码原位保留",
    githubView.introMarked === "1" &&
      githubView.introCodes.length === 1 &&
      githubView.introCodes[0] === "exec()" &&
      githubView.introCodeCount === 2 &&
      githubView.codeParaCodes.includes("pip install wechat-mcp"),
    {
      marked: githubView.introMarked,
      text: githubView.intro,
      codes: githubView.introCodes,
      codeCount: githubView.introCodeCount,
      codeParaCodes: githubView.codeParaCodes
    }
  );
  report(
    "代码块保持原文，不被翻译也不被隐藏",
    githubView.codeBlock === githubInitial.codeBlock &&
      !chinese(githubView.codeBlock) &&
      !githubView.codeBlockHidden,
    { codeBlock: githubView.codeBlock, hidden: githubView.codeBlockHidden }
  );
  report(
    "正文链接在译文中保留可点击",
    chinese(githubView.linkText) &&
      githubView.linkHref === "/octocat/Hello-World/issues/1" &&
      githubView.linkHidden &&
      githubView.linkClones.length === 1 &&
      githubView.linkClones[0].href === "/octocat/Hello-World/issues/1" &&
      githubView.linkClones[0].text === "original report",
    {
      text: githubView.linkText,
      href: githubView.linkHref,
      hidden: githubView.linkHidden,
      clones: githubView.linkClones
    }
  );
  report(
    "markdown 容器本身不整体替换，而是逐段翻译",
    githubView.bodyMarked === null,
    { bodyMarked: githubView.bodyMarked }
  );

  const githubAutoView = await github.evaluate(`(() => ({
    navLabel: document.getElementById('navOverviewLabel').textContent,
    navCount: document.getElementById('navReposCount').textContent,
    placeholder: document.getElementById('repoFilter').getAttribute('placeholder'),
    followers: document.getElementById('followersLink').textContent.replace(/\\s+/g, ' ').trim(),
    followersCount: document.getElementById('followersCount').textContent,
    meta: document.getElementById('repoMeta').textContent.replace(/\\s+/g, ' ').trim(),
    hiddenOops: document.getElementById('hiddenOops').textContent.trim(),
    hiddenMarked: document.getElementById('hiddenOops').hasAttribute('data-lit-translation-only'),
    starLabel: document.getElementById('starBtnLabel').textContent.trim(),
    starInjected: document.querySelectorAll('#repoStar .lit-translation').length,
    starSvgKept: !!document.querySelector('#starBtn svg'),
    injectedInNav: document.querySelectorAll('#repoNav .lit-translation, #repoMeta .lit-translation, #followersLink .lit-translation').length,
    navSvgKept: !!document.querySelector('#navOverview svg')
  }))()`);
  report(
    "站点规则之外的界面文字自动探测并就地翻译",
    chinese(githubAutoView.navLabel) &&
      chinese(githubAutoView.placeholder) &&
      chinese(githubAutoView.followers) &&
      chinese(githubAutoView.meta),
    githubAutoView
  );
  report(
    "自动探测不插入译文节点、不破坏导航与徽标",
    githubAutoView.injectedInNav === 0 &&
      githubAutoView.navSvgKept &&
      githubAutoView.navCount.trim() === "47" &&
      githubAutoView.followersCount.trim() === "2",
    githubAutoView
  );
  report(
    "未渲染的隐藏模板保持原文",
    githubAutoView.hiddenOops === "Oops! Something went wrong." &&
      githubAutoView.hiddenMarked === false,
    { hiddenOops: githubAutoView.hiddenOops, hiddenMarked: githubAutoView.hiddenMarked }
  );
  report(
    "站点排除的星标按钮仍就地翻译，不插入节点、不丢图标",
    chinese(githubAutoView.starLabel) &&
      githubAutoView.starInjected === 0 &&
      githubAutoView.starSvgKept,
    {
      starLabel: githubAutoView.starLabel,
      starInjected: githubAutoView.starInjected,
      starSvgKept: githubAutoView.starSvgKept
    }
  );

  const githubRepass = await (async () => {
    await sendToTab(githubPrefix, { type: "LIT_TRANSLATE_PAGE", settings });
    await sleep(2000);
    const state = await contentState(githubPrefix);
    const view = await github.evaluate(`(() => ({
      introMarked: document.getElementById('introPara').getAttribute('data-lit-translation-only'),
      intro: document.getElementById('introPara').textContent,
      translations: document.querySelectorAll('.lit-translation').length
    }))()`);
    return { state, view };
  })();
  report(
    "重复触发翻译不会重置已翻译段落",
    githubRepass.state.pending === 0 &&
      githubRepass.state.translated === githubState.translated &&
      githubRepass.view.introMarked === "1" &&
      chinese(githubRepass.view.intro),
    githubRepass
  );

  await sendToTab(githubPrefix, { type: "LIT_RESTORE" });
  const githubRestored = await waitFor(
    async () => {
      const value = await github.evaluate(`(() => ({
        title: document.getElementById('issueTitle').textContent,
        intro: document.getElementById('introPara').textContent,
        heading: document.getElementById('stepsHeading').textContent,
        stepOne: document.getElementById('stepOne').textContent,
        stepTwo: document.getElementById('stepTwo').textContent,
        codePara: document.getElementById('codePara').textContent,
        codeBlock: document.getElementById('codeBlock').textContent,
        linkPara: document.getElementById('linkPara').textContent,
        sidebar: document.getElementById('repoDescription').textContent,
        comment: document.getElementById('commentPara').textContent,
        introCodeCount: document.querySelectorAll('#introPara code').length,
        introClean: !document.getElementById('introPara').hasAttribute('data-lit-translation-only'),
        bodyClean: !document.getElementById('issueBody').hasAttribute('data-lit-translation-only'),
        hiddenLeft: document.querySelectorAll('[data-lit-inline-hidden]').length,
        linkConnected: document.getElementById('issueLink').isConnected,
        navLabel: document.getElementById('navOverviewLabel').textContent,
        placeholder: document.getElementById('repoFilter').getAttribute('placeholder'),
        followers: document.getElementById('followersLink').textContent.replace(/\\s+/g, ' ').trim(),
        hiddenOops: document.getElementById('hiddenOops').textContent.trim(),
        starLabel: document.getElementById('starBtnLabel').textContent.trim(),
        translations: document.querySelectorAll('.lit-translation').length
      }))()`);
      const restored =
        value.title === githubInitial.title &&
        value.intro === githubInitial.intro &&
        value.heading === githubInitial.heading &&
        value.stepOne === githubInitial.stepOne &&
        value.stepTwo === githubInitial.stepTwo &&
        value.codePara === githubInitial.codePara &&
        value.codeBlock === githubInitial.codeBlock &&
        value.linkPara === githubInitial.linkPara &&
        value.sidebar === githubInitial.sidebar &&
        value.comment === githubInitial.comment &&
        value.introCodeCount === 1 &&
        value.introClean &&
        value.bodyClean &&
        value.hiddenLeft === 0 &&
        value.linkConnected &&
        value.navLabel === "Overview" &&
        value.placeholder === "Find a repository..." &&
        !chinese(value.followers) &&
        value.hiddenOops === "Oops! Something went wrong." &&
        value.starLabel === "Star" &&
        value.translations === 0;
      return restored ? value : null;
    },
    "github restore",
    20000
  );
  report("GitHub 恢复后原文完全还原", !!githubRestored, githubRestored);

  // ---------- 按站点自动翻译 ----------
  const siteAutoOnSettings = {
    ...settings,
    autoTranslate: false,
    siteAutoTranslate: { "127.0.0.1": true }
  };
  await workerEval(
    `(async () => { await chrome.storage.local.set({ settings: ${JSON.stringify(siteAutoOnSettings)} }); return "ok"; })()`
  );

  await openPage(
    SITE_AUTO_URL,
    `document.readyState === 'complete' && !!document.getElementById('badgeTitle')`
  );
  const siteAutoPrefix = `https://127.0.0.1:${HTTPS_PORT}/generic-mock.html?site-auto=1`;
  const siteAutoReady = await waitFor(
    async () => {
      const state = await contentState(siteAutoPrefix);
      return state && !state.error && state.autoTranslate === true ? state : null;
    },
    "site auto enabled",
    20000
  );
  report(
    "站点覆盖开启后即使全局关闭也会自动翻译",
    siteAutoReady.autoTranslate === true && siteAutoReady.siteAutoTranslate === true,
    siteAutoReady
  );
  const siteAutoDone = await waitContentDone(siteAutoPrefix, "site auto translation");
  report("站点自动翻译已实际执行", siteAutoDone.translated > 0, siteAutoDone);
  await sendToTab(siteAutoPrefix, { type: "LIT_RESTORE" });

  const siteAutoOffSettings = {
    ...settings,
    autoTranslate: true,
    siteAutoTranslate: { "127.0.0.1": false }
  };
  await workerEval(
    `(async () => { await chrome.storage.local.set({ settings: ${JSON.stringify(siteAutoOffSettings)} }); return "ok"; })()`
  );

  await openPage(
    SITE_NO_AUTO_URL,
    `document.readyState === 'complete' && !!document.getElementById('badgeTitle')`
  );
  const siteNoAutoPrefix = `https://127.0.0.1:${HTTPS_PORT}/generic-mock.html?site-auto=0`;
  const siteNoAutoReady = await waitFor(
    async () => {
      const state = await contentState(siteNoAutoPrefix);
      return state && !state.error && state.autoTranslate === false ? state : null;
    },
    "site auto disabled",
    20000
  );
  await sleep(1500);
  const siteNoAutoState = await contentState(siteNoAutoPrefix);
  report(
    "站点覆盖关闭后即使全局开启也不会自动翻译",
    siteNoAutoReady.siteAutoTranslate === false &&
      siteNoAutoState.status === "idle" &&
      siteNoAutoState.translated === 0,
    siteNoAutoState
  );

  await sendToTab(siteNoAutoPrefix, {
    type: "LIT_SETTINGS_CHANGED",
    settings: {
      ...settings,
      autoTranslate: true,
      siteAutoTranslate: { "127.0.0.1": true }
    }
  });
  const siteAutoStarted = await waitContentDone(siteNoAutoPrefix, "site auto started dynamically");
  report("切换站点自动翻译开关后当前页立即开始翻译", siteAutoStarted.translated > 0, siteAutoStarted);

  report("Mock 翻译接口确实被调用", apiCalls > 0, { apiCalls });

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log("FAILED:", failed.map((item) => item.name).join(", "));
    process.exitCode = 1;
  }
} catch (error) {
  console.error("TEST ERROR:", error.message);
  process.exitCode = 1;
} finally {
  await cleanup();
  await sleep(300);
  process.exit(process.exitCode || 0);
}
