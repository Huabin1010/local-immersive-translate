(function () {
  const SETTINGS_KEY = "settings";

  const LANGUAGES = [
    { code: "auto", label: "自动检测" },
    { code: "zh-CN", label: "简体中文" },
    { code: "zh-TW", label: "繁體中文" },
    { code: "en", label: "English" },
    { code: "ja", label: "日本語" },
    { code: "ko", label: "한국어" },
    { code: "fr", label: "Français" },
    { code: "de", label: "Deutsch" },
    { code: "es", label: "Español" },
    { code: "ru", label: "Русский" },
    { code: "pt", label: "Português" },
    { code: "it", label: "Italiano" },
    { code: "nl", label: "Nederlands" },
    { code: "pl", label: "Polski" },
    { code: "tr", label: "Türkçe" },
    { code: "ar", label: "العربية" },
    { code: "hi", label: "हिन्दी" },
    { code: "th", label: "ไทย" },
    { code: "vi", label: "Tiếng Việt" },
    { code: "id", label: "Bahasa Indonesia" },
    { code: "uk", label: "Українська" }
  ];

  // 旧版默认排除列表。用户没有自定义过排除项时，读取设置时自动迁移到新版，
  // 否则导航、侧栏、页头会一直被旧默认值挡住。
  const LEGACY_DEFAULT_EXCLUDE_SELECTORS = [
    "nav",
    "footer",
    "header",
    "aside",
    "[role=navigation]",
    "[aria-hidden=true]",
    ".sidebar",
    ".menu",
    ".nav",
    ".ad",
    ".ads",
    ".advertisement",
    "pre",
    "code",
    "textarea",
    "input",
    "select",
    "option",
    "script",
    "style",
    "noscript",
    ".lit-translation",
    ".lit-ui-host"
  ].join(", ");

  const DEFAULT_SETTINGS = Object.freeze({
    // 接口、密钥、模型全部留空，由使用者首次打开设置页时自行填写。
    // 仓库里不放任何内置服务地址或密钥，避免把私有额度公开出去。
    apiBaseUrl: "",
    apiKey: "",
    model: "",
    temperature: 0.2,
    maxTokens: 2048,
    requestTimeoutMs: 120000,

    targetLang: "zh-CN",
    sourceLang: "auto",
    autoTranslate: false,
    // 按站点覆盖自动翻译：{ "example.com": true, "news.example.com": false }
    // 没有记录的站点沿用 autoTranslate。
    siteAutoTranslate: {},
    selectionTranslate: "button",

    batchSize: 6,
    maxBatchChars: 3000,
    concurrency: 2,
    minTextLength: 2,
    requestDelayMs: 0,

    pageContextEnabled: true,
    contextExcerptLength: 1200,
    advancedContextEnabled: false,
    advancedContextScope: "article",
    glossary: "",
    stylePrompt: "",

    displayMode: "below",
    fontSize: 0.96,
    showLoading: true,
    subtitleTranslate: true,

    lazyTranslate: true,
    cacheEnabled: true,

    excludeSelectors: [
      "[aria-hidden=true]",
      ".ad",
      ".ads",
      ".advertisement",
      "pre",
      "code",
      "textarea",
      "input",
      "select",
      "option",
      "script",
      "style",
      "noscript",
      ".lit-translation",
      ".lit-ui-host"
    ].join(", ")
  });

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  }

  function toInt(value, fallback, min, max) {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function toFloat(value, fallback, min, max) {
    const n = Number.parseFloat(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeSiteHost(input) {
    let raw = String(input || "").trim().toLowerCase();
    if (!raw || raw.includes("*")) return "";
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;

    let host = "";
    try {
      const url = new URL(raw);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      host = url.hostname;
    } catch {
      return "";
    }

    if (!host) return "";
    host = host.replace(/\.+$/, "");
    if (!host) return "";
    if (host.startsWith("www.")) host = host.slice(4);
    if (!host) return "";
    if (host === "__proto__" || host === "constructor" || host === "prototype") return "";
    return host;
  }

  function normalizeSiteAutoTranslate(raw) {
    const out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;

    for (const [input, enabled] of Object.entries(raw)) {
      if (Object.keys(out).length >= 500) break;
      const host = normalizeSiteHost(input);
      if (!host || typeof enabled !== "boolean") continue;
      out[host] = enabled;
    }
    return out;
  }

  function siteAutoTranslateSetting(settings, host) {
    const key = normalizeSiteHost(host);
    if (!key) return null;
    const overrides = settings && settings.siteAutoTranslate;
    if (!overrides || typeof overrides !== "object") return null;
    return Object.prototype.hasOwnProperty.call(overrides, key) ? overrides[key] === true : null;
  }

  function autoTranslateForSite(settings, host) {
    const override = siteAutoTranslateSetting(settings, host);
    if (override !== null) return override;
    return settings && settings.autoTranslate === true;
  }

  function normalizeSettings(raw) {
    const out = Object.assign(cloneDefaults(), raw && typeof raw === "object" ? raw : {});

    out.apiBaseUrl = String(out.apiBaseUrl || "").trim().replace(/\/+$/, "");
    out.apiKey = String(out.apiKey || "");
    out.model = String(out.model || "").trim();
    out.temperature = toFloat(out.temperature, 0.2, 0, 2);
    out.maxTokens = toInt(out.maxTokens, 2048, 0, 32768);
    out.requestTimeoutMs = toInt(out.requestTimeoutMs, 120000, 1000, 600000);

    out.targetLang = String(out.targetLang || "zh-CN");
    out.sourceLang = String(out.sourceLang || "auto");
    out.autoTranslate = out.autoTranslate === true;
    out.siteAutoTranslate = normalizeSiteAutoTranslate(out.siteAutoTranslate);
    out.selectionTranslate = ["button", "auto", "off"].includes(out.selectionTranslate)
      ? out.selectionTranslate
      : "button";

    out.batchSize = toInt(out.batchSize, 6, 1, 20);
    out.maxBatchChars = toInt(out.maxBatchChars, 3000, 200, 20000);
    out.concurrency = toInt(out.concurrency, 2, 1, 6);
    out.minTextLength = toInt(out.minTextLength, 2, 1, 50);
    out.requestDelayMs = toInt(out.requestDelayMs, 0, 0, 10000);

    out.pageContextEnabled = out.pageContextEnabled !== false;
    out.contextExcerptLength = toInt(out.contextExcerptLength, 1200, 0, 8000);
    out.advancedContextEnabled = out.advancedContextEnabled === true;
    out.advancedContextScope = ["article", "page", "viewport"].includes(out.advancedContextScope)
      ? out.advancedContextScope
      : "article";
    out.glossary = String(out.glossary || "");
    out.stylePrompt = String(out.stylePrompt || "");

    out.displayMode = out.displayMode === "replace" ? "replace" : "below";
    out.fontSize = toFloat(out.fontSize, 0.96, 0.8, 1.4);
    out.showLoading = out.showLoading !== false;
    out.subtitleTranslate = out.subtitleTranslate !== false;

    out.lazyTranslate = out.lazyTranslate !== false;
    out.cacheEnabled = out.cacheEnabled !== false;

    const rawExcludeSelectors = String(out.excludeSelectors || "").trim();
    const normalizedExcludeSelectors = rawExcludeSelectors
      .replace(/\s*,\s*/g, ", ")
      .replace(/\s+/g, " ");
    out.excludeSelectors =
      !rawExcludeSelectors || normalizedExcludeSelectors === LEGACY_DEFAULT_EXCLUDE_SELECTORS
        ? DEFAULT_SETTINGS.excludeSelectors
        : rawExcludeSelectors;
    return out;
  }

  function languageLabel(code) {
    const found = LANGUAGES.find((item) => item.code === code);
    return found ? found.label : code;
  }

  function parseGlossary(text) {
    const seen = new Set();
    const list = [];

    for (const rawLine of String(text || "").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;

      let source = "";
      let target = "";
      const match = line.match(/^(.+?)\s*(?:=>|=|\t)\s*(.+)$/);
      if (match) {
        source = match[1];
        target = match[2];
      } else {
        const colon = line.indexOf(":");
        if (colon > 0) {
          source = line.slice(0, colon);
          target = line.slice(colon + 1);
        }
      }

      source = source.trim().replace(/^["'“”]|["'“”]$/g, "").trim();
      target = target.trim().replace(/^["'“”]|["'“”]$/g, "").trim();
      if (!source || !target) continue;

      const key = source.toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ source, target });
    }

    return list;
  }

  function filterGlossary(list, texts) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const haystack = texts.join("\n").toLocaleLowerCase();
    return list.filter((item) => haystack.includes(item.source.toLocaleLowerCase()));
  }

  function glossaryToPrompt(list) {
    return list.map((item) => `${item.source} => ${item.target}`).join("\n");
  }

  function chatCompletionsUrl(baseUrl) {
    const base = String(baseUrl || "").trim().replace(/\/+$/, "");
    if (!base) return "";
    if (/\/chat\/completions$/i.test(base)) return base;
    if (/\/v1$/i.test(base)) return base + "/chat/completions";
    return base + "/v1/chat/completions";
  }

  function isLocalEndpoint(baseUrl) {
    try {
      const host = new URL(chatCompletionsUrl(baseUrl)).hostname;
      return (
        host === "localhost" ||
        host === "127.0.0.1" ||
        host === "0.0.0.0" ||
        host === "::1" ||
        host === "[::1]" ||
        host.endsWith(".local")
      );
    } catch {
      return false;
    }
  }

  globalThis.LIT = {
    SETTINGS_KEY,
    DEFAULT_SETTINGS,
    LANGUAGES,
    cloneDefaults,
    normalizeSettings,
    normalizeSiteHost,
    normalizeSiteAutoTranslate,
    siteAutoTranslateSetting,
    autoTranslateForSite,
    languageLabel,
    parseGlossary,
    filterGlossary,
    glossaryToPrompt,
    chatCompletionsUrl,
    isLocalEndpoint
  };
})();
