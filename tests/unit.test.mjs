import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

require(path.join(root, "src/shared/config.js"));
require(path.join(root, "src/shared/site-rules.data.js"));
require(path.join(root, "src/shared/site-rules.js"));
require(path.join(root, "src/shared/timedtext.js"));

const LIT = globalThis.LIT;
const TT = globalThis.LIT_TIMEDTEXT;

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    console.error(`FAIL  ${name}`);
    throw error;
  }
}

function ruleFor(href) {
  const rule = LIT.matchSiteRule(href);
  return rule ? rule.id : null;
}

console.log("站点规则");

check("规则数量完整", () => {
  assert.ok(LIT.SITE_RULES.length >= 500, `只拿到 ${LIT.SITE_RULES.length} 条规则`);
});

check("X / Twitter 主页命中 twitter", () => {
  assert.equal(ruleFor("https://x.com/home"), "twitter");
});

check("X 推文详情命中 twitter", () => {
  assert.equal(ruleFor("https://x.com/elonmusk/status/1234567890"), "twitter");
});

check("twitter.com 域名命中 twitter", () => {
  assert.equal(ruleFor("https://twitter.com/home"), "twitter");
});

check("platform.twitter.com 嵌入页命中 twitter", () => {
  assert.equal(ruleFor("https://platform.twitter.com/embed/Tweet.html?id=1"), "twitter");
});

check("X 设置页被 excludeMatches 排除", () => {
  assert.equal(ruleFor("https://x.com/settings/account"), null);
});

check("X 规则包含 tweetText 与排除项", () => {
  const rule = LIT.matchSiteRule("https://x.com/home");
  assert.equal(rule.selectors[0], "[data-testid='tweetText']");
  const effective = LIT.effectiveSiteRule(rule);
  assert.ok(effective.selectors.includes("[data-testid='tweetText']"));
  assert.ok(effective.excludeSelectors.includes("[data-testid=User-Name],[data-testid=UserProfileHeader_Items]"));
  assert.ok(effective.excludeSelectors.includes("[data-testid=sidebarColumn]"));
  assert.ok(effective.stayOriginalSelectors.includes('[data-testid="tweetText"] a'));
  assert.ok(effective.inlineSelectors.includes('[data-testid="tweetText"] span'));
  assert.equal(effective.minTextCount, 0);
});

check("X 规则优先使用新版 DOM 并移除弹窗兜底", () => {
  const effective = LIT.effectiveSiteRule(LIT.matchSiteRule("https://x.com/home"));
  assert.equal(
    effective.selectors[0],
    "article div[dir='auto'].text-body.text-primary.whitespace-pre-wrap"
  );
  assert.ok(
    effective.selectors.includes("main div[dir='auto'].text-body.text-primary.whitespace-pre-wrap")
  );
  assert.ok(
    effective.selectors.includes(
      "article div[dir='auto'].text-lead.text-primary:not(.font-semibold):not(.font-bold)"
    )
  );
  assert.ok(
    effective.selectors.includes(
      "article div[dir='ltr'].text-body.text-primary:not(.font-semibold):not(.font-bold)"
    )
  );
  assert.ok(
    effective.selectors.includes("article div[dir][lang]:not(.font-semibold):not(.font-bold)")
  );
  assert.ok(
    effective.selectors.includes(
      "[data-testid='cellInnerDiv'] div[dir='auto'].text-body.text-primary:not(.font-semibold):not(.font-bold)"
    )
  );
  assert.ok(
    effective.selectors.includes(
      "div[data-slot='embedded-tweet-frame'] article > div > div > div[dir]"
    )
  );
  assert.ok(effective.selectors.includes("div[data-slot='embedded-tweet-frame'] div[dir='auto'][lang]"));
  assert.ok(effective.selectors.includes("article article div[dir='auto'].font-normal.text-primary"));
  assert.ok(effective.selectors.includes("article article div[dir='auto'][lang]"));
  assert.ok(effective.selectors.includes("div[data-slot='embedded-tweet-frame'] [lang]"));
  assert.ok(!effective.selectors.includes("[role=dialog]"));
  assert.ok(!effective.selectors.includes("[style*='-webkit-line-clamp']"));
  assert.ok(effective.excludeSelectors.includes("[data-testid='swipe-to-dismiss']"));
  assert.ok(effective.excludeSelectors.includes("[data-testid='tweetPhoto']"));
});

check("YouTube 桌面 watch 页命中 youtube", () => {
  assert.equal(ruleFor("https://www.youtube.com/watch?v=abc123"), "youtube");
});

check("YouTube 只用域名匹配，端口不影响", () => {
  assert.equal(ruleFor("http://www.youtube.com:8765/watch?v=abc123"), "youtube");
});

check("YouTube 嵌入页命中 yotube-embed", () => {
  assert.equal(ruleFor("https://www.youtube.com/embed/abc123"), "yotube-embed");
});

check("YouTube 移动版命中 youtubeMobile", () => {
  assert.equal(ruleFor("https://m.youtube.com/watch?v=abc123"), "youtubeMobile");
});

check("YouTube Music 命中 youtube-subtitle", () => {
  assert.equal(ruleFor("https://music.youtube.com/watch?v=abc123"), "youtube-subtitle");
});

check("youtube-nocookie 命中 youtube-subtitle", () => {
  assert.equal(ruleFor("https://www.youtube-nocookie.com/embed/abc123"), "youtube-subtitle");
});

check("YouTube 规则字段与字幕配置", () => {
  const rule = LIT.matchSiteRule("https://www.youtube.com/watch?v=abc123");
  const effective = LIT.effectiveSiteRule(rule);
  assert.ok(effective.selectors.includes("yt-formatted-string#content-text"));
  assert.ok(effective.excludeSelectors.includes(".ytp-caption-window-container"));
  assert.ok(effective.excludeSelectors.includes("ytd-button-renderer"));
  assert.equal(effective.minTextCount, 0);
  assert.equal(effective.subtitleRule.type, "youtube");
  assert.deepEqual(effective.subtitleRule.translateSelectors, [
    ".caption-window",
    ".caption-visual-line"
  ]);
  assert.equal(rule.urlChangeDelay, 2000);
});

check("普通页面不命中站点规则", () => {
  assert.equal(ruleFor("http://127.0.0.1:8765/test.html"), null);
  assert.equal(ruleFor("https://example.com/article"), null);
});

check("规则同时保留域名与完整 URL 匹配", () => {
  const ids = LIT.SITE_RULES.map((rule) => rule.id);
  assert.ok(ids.includes("github"));
  assert.ok(ids.includes("reddit"));
  assert.ok(ids.includes("arxiv"));
});

console.log("字幕解析");

check("JSON3 解析", () => {
  const cues = TT.parse(
    JSON.stringify({
      events: [
        {
          tStartMs: 1000,
          dDurationMs: 2000,
          segs: [{ utf8: "Hello " }, { utf8: "world" }]
        },
        { tStartMs: 3500, dDurationMs: 800, segs: [{ utf8: "Second line" }] }
      ]
    }),
    "application/json"
  );
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], { start: 1, end: 3, text: "Hello world" });
  assert.deepEqual(cues[1], { start: 3.5, end: 4.3, text: "Second line" });
});

check("JSON3 跳过空事件与 aAppend", () => {
  const cues = TT.parseJson3({
    events: [
      { tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: "A" }], aAppend: 1 },
      { tStartMs: 1000, dDurationMs: 1000, segs: [] },
      { tStartMs: 2000, dDurationMs: 1000, segs: [{ utf8: "B" }] }
    ]
  });
  assert.equal(cues.length, 1);
  assert.equal(cues[0].text, "B");
});

check("XML 字幕解析与实体解码", () => {
  const cues = TT.parse(
    '<transcript><text start="1.5" dur="2.25">Hello &amp; welcome<br>line2</text></transcript>',
    "text/xml"
  );
  assert.equal(cues.length, 1);
  assert.equal(cues[0].start, 1.5);
  assert.equal(cues[0].end, 3.75);
  assert.equal(cues[0].text, "Hello & welcome\nline2");
});

check("srv3 XML 毫秒时间轴解析", () => {
  const cues = TT.parse(
    '<timedtext><body><p t="1000" d="2000"><s>Hi</s><s> there</s></p></body></timedtext>'
  );
  assert.equal(cues.length, 1);
  assert.equal(cues[0].start, 1);
  assert.equal(cues[0].end, 3);
  assert.equal(cues[0].text, "Hi there");
});

check("WebVTT 解析", () => {
  const cues = TT.parse(
    "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello <b>world</b>\n\n00:01:00.500 --> 00:01:02.000\nSecond &amp; last\n",
    "text/vtt"
  );
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, "Hello world");
  assert.equal(cues[1].start, 60.5);
  assert.equal(cues[1].text, "Second & last");
});

check("环境音与 >> 过滤", () => {
  assert.equal(TT.cleanCueText("[音乐] Hello >> world", "\\s*\\[[^\\]]*\\]\\s*|\\s*>>\\s*"), "Hello world");
  assert.equal(TT.cleanCueText("  [Applause]   ", "\\s*\\[[^\\]]*\\]\\s*|\\s*>>\\s*"), "");
});

check("时间轴排序与重复滚动字幕合并", () => {
  const cues = TT.normalizeCues([
    { start: 5, end: 6, text: "B" },
    { start: 1, end: 1, text: "A" },
    { start: 6.05, end: 7, text: "B" }
  ]);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, "A");
  assert.equal(cues[0].end, 3);
  assert.equal(cues[1].text, "B");
  assert.equal(cues[1].end, 7);
});

check("旧版配置缺失字幕开关时默认开启", () => {
  assert.equal(LIT.normalizeSettings({}).subtitleTranslate, true);
  assert.equal(LIT.normalizeSettings({ subtitleTranslate: false }).subtitleTranslate, false);
});

check("加载动画默认开启且可关闭", () => {
  assert.equal(LIT.normalizeSettings({}).showLoading, true);
  assert.equal(LIT.normalizeSettings({ showLoading: false }).showLoading, false);
  assert.equal(LIT.normalizeSettings({ showLoading: true }).showLoading, true);
});

check("AI 高级上下文默认关闭且范围合法", () => {
  assert.equal(LIT.normalizeSettings({}).advancedContextEnabled, false);
  assert.equal(LIT.normalizeSettings({ advancedContextEnabled: true }).advancedContextEnabled, true);
  assert.equal(LIT.normalizeSettings({}).advancedContextScope, "article");
  assert.equal(LIT.normalizeSettings({ advancedContextScope: "page" }).advancedContextScope, "page");
  assert.equal(LIT.normalizeSettings({ advancedContextScope: "viewport" }).advancedContextScope, "viewport");
  assert.equal(LIT.normalizeSettings({ advancedContextScope: "invalid" }).advancedContextScope, "article");
});

check("默认排除不再跳过页头、导航和侧栏", () => {
  const selectors = LIT.normalizeSettings({}).excludeSelectors.split(",").map((item) => item.trim());
  for (const selector of ["nav", "header", "aside", "footer", "[role=navigation]", ".sidebar", ".menu", ".nav"]) {
    assert.ok(!selectors.includes(selector), `不应默认排除 ${selector}`);
  }
  assert.ok(selectors.includes("[aria-hidden=true]"));
  assert.ok(selectors.includes("pre"));
});

check("旧版默认排除配置自动迁移，自定义配置保持不变", () => {
  const legacy = [
    "nav", "footer", "header", "aside", "[role=navigation]",
    "[aria-hidden=true]", ".sidebar", ".menu", ".nav",
    ".ad", ".ads", ".advertisement", "pre", "code", "textarea",
    "input", "select", "option", "script", "style", "noscript",
    ".lit-translation", ".lit-ui-host"
  ].join(", ");
  assert.equal(
    LIT.normalizeSettings({ excludeSelectors: legacy }).excludeSelectors,
    LIT.DEFAULT_SETTINGS.excludeSelectors
  );
  assert.equal(
    LIT.normalizeSettings({ excludeSelectors: ".my-own-exclude" }).excludeSelectors,
    ".my-own-exclude"
  );
});

check("站点自动翻译默认继承全局开关", () => {
  assert.equal(
    LIT.autoTranslateForSite({ autoTranslate: false, siteAutoTranslate: {} }, "example.com"),
    false
  );
  assert.equal(
    LIT.autoTranslateForSite({ autoTranslate: true, siteAutoTranslate: {} }, "example.com"),
    true
  );
  assert.equal(LIT.siteAutoTranslateSetting({ autoTranslate: true }, "example.com"), null);
});

check("站点自动翻译覆盖全局开关", () => {
  const offGlobal = {
    autoTranslate: false,
    siteAutoTranslate: { "docs.example.com": true, "news.example.com": false }
  };
  assert.equal(LIT.autoTranslateForSite(offGlobal, "docs.example.com"), true);
  assert.equal(LIT.autoTranslateForSite(offGlobal, "www.docs.example.com"), true);
  assert.equal(LIT.autoTranslateForSite(offGlobal, "news.example.com"), false);

  const onGlobal = {
    autoTranslate: true,
    siteAutoTranslate: { "example.com": false }
  };
  assert.equal(LIT.autoTranslateForSite(onGlobal, "www.example.com"), false);
  assert.equal(LIT.autoTranslateForSite(onGlobal, "other.example.com"), true);
});

check("站点域名归一化支持链接、端口和 www", () => {
  assert.equal(LIT.normalizeSiteHost("https://www.Example.com/docs?q=1"), "example.com");
  assert.equal(LIT.normalizeSiteHost("docs.example.com:8443/path"), "docs.example.com");
  assert.equal(LIT.normalizeSiteHost("  example.com.  "), "example.com");
  assert.equal(LIT.normalizeSiteHost("file:///tmp/page.html"), "");
  assert.equal(LIT.normalizeSiteHost("*.example.com"), "");
  assert.equal(LIT.normalizeSiteHost(""), "");
});

check("站点配置会清洗非法键值并限制数量", () => {
  const normalized = LIT.normalizeSettings({
    siteAutoTranslate: {
      "https://WWW.Example.com/path": true,
      "bad host": false,
      "other.example.com": "yes",
      "file:///tmp/a.html": true
    }
  });
  assert.deepEqual(normalized.siteAutoTranslate, { "example.com": true });

  const many = {};
  for (let index = 0; index < 600; index += 1) {
    many[`site${index}.example.com`] = index % 2 === 0;
  }
  assert.equal(Object.keys(LIT.normalizeSettings({ siteAutoTranslate: many }).siteAutoTranslate).length, 500);
});

check("兜底注入内容脚本与 manifest 声明一致", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const declared = manifest.content_scripts[0].js;
  const background = fs.readFileSync(path.join(root, "src/background.js"), "utf8");
  const block = background.match(/executeScript\(\{[\s\S]*?files:\s*\[([\s\S]*?)\]/);
  assert.ok(block, "background.js 未找到 executeScript 的文件列表");
  const injected = [...block[1].matchAll(/"([^"]+)"/g)].map((item) => item[1]);
  assert.deepEqual(injected, declared);
});

console.log(`\n${passed} 项全部通过`);
