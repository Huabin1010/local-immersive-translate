(function () {
  if (globalThis.__LIT_CONTENT_LOADED__) return;
  // 后台兜底注入时如果漏掉了共享脚本，globalThis.LIT 不完整。此时不要标记已加载，
  // 否则后续重新注入会被这行 guard 直接挡掉，页面永久处于半初始化状态。
  if (!globalThis.LIT || typeof globalThis.LIT.effectiveSiteRule !== "function") {
    console.warn("[LIT] 共享脚本尚未加载，跳过本次内容脚本初始化");
    return;
  }
  globalThis.__LIT_CONTENT_LOADED__ = true;

  const {
    SETTINGS_KEY,
    DEFAULT_SETTINGS,
    normalizeSettings,
    cloneDefaults,
    normalizeSiteHost,
    siteAutoTranslateSetting,
    autoTranslateForSite,
    parseGlossary,
    filterGlossary,
    languageLabel,
    matchSiteRule,
    effectiveSiteRule,
    siteRuleMatchesSelector,
    siteRuleClosest
  } = globalThis.LIT;

  const BLOCK_TAGS = new Set([
    "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "DD", "DETAILS", "DIALOG",
    "DIV", "DL", "DT", "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM",
    "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "LI", "MAIN", "NAV", "OL",
    "P", "SECTION", "SUMMARY", "TABLE", "TBODY", "TD", "TFOOT", "TH", "THEAD", "TR", "UL"
  ]);

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION",
    "CODE", "PRE", "SVG", "CANVAS", "VIDEO", "AUDIO", "IFRAME", "RT", "RP"
  ]);

  const SKIP_SELECTOR = [
    "script", "style", "noscript", "textarea", "input", "select", "option",
    "code", "pre", "svg", "canvas", "iframe", "video", "audio", "rt", "rp",
    "button", "[role='button']",
    "[contenteditable='true']", "[contenteditable='']", "[translate='no']",
    ".notranslate", ".lit-translation", ".lit-ui-host"
  ].join(",");
  // 推文正文里的「显示更多」等控件必须保留，但不应挡住同一容器里正文的翻译。
  const INTERACTIVE_SELECTOR =
    "button, input, select, textarea, [role='button'], [contenteditable='true'], [contenteditable='']";

  // 通用页面里这些控件的文字本身就是需要翻译的界面文案：
  // 顶栏/侧栏导航链接、按钮、标签页、菜单项。X 等带站点规则的页面不走这里。
  const GENERIC_CONTROL_SELECTOR = [
    "button",
    "[role='button']",
    "[role='tab']",
    "[role='menuitem']",
    "[role='option']",
    "summary",
    "nav a",
    "header a",
    "aside a",
    "footer a",
    ".sidebar a",
    ".menu a",
    ".nav a"
  ].join(",");
  // 卡片式链接内部还有标题、段落等结构，交给普通文本块处理，避免整张卡片挤成一句。
  const CONTROL_STRUCTURE_SELECTOR =
    "div, p, li, article, section, ul, ol, dl, table, blockquote, pre, h1, h2, h3, h4, h5, h6";

  // 自动探测只改写已有文本节点，所以按钮、链接这类「控件」也可以纳入；
  // 输入框、代码、图标等仍然整棵子树跳过。
  const AUTO_SKIP_SELECTOR = [
    "script", "style", "noscript", "textarea", "input", "select", "option",
    "code", "pre", "svg", "canvas", "iframe", "video", "audio", "rt", "rp",
    "[contenteditable='true']", "[contenteditable='']", "[translate='no']",
    ".notranslate", ".lit-translation", ".lit-ui-host"
  ].join(",");
  // 这些子元素本身不含可翻译文字，不影响「叶子文本容器」的判定。
  const NON_TEXT_CHILD_TAGS = new Set([
    "BR", "HR", "SVG", "IMG", "PICTURE", "VIDEO", "CANVAS", "IFRAME",
    "INPUT", "USE", "PATH", "CIRCLE", "RECT", "LINE", "POLYLINE", "POLYGON",
    "G", "DEFS", "MASK", "CLIPPATH", "LINEARGRADIENT", "STOP"
  ]);
  const AUTO_MAX_NODES = 8;
  const AUTO_MAX_CHARS = 320;
  const PLACEHOLDER_ATTR = "placeholder";

  const CJK_TARGET = (lang) => /^(zh|ja|ko)/i.test(lang);

  const TEXT_ONLY_ATTR = "data-lit-translation-only";
  const INLINE_HIDDEN_ATTR = "data-lit-inline-hidden";
  // 仅译文模式没有独立的 loading 节点，用这个属性在原段落上做一次背景扫光，
  // 不改变文本、不占额外高度，翻译完成后再移除。
  const TRANSLATING_ATTR = "data-lit-translating";
  // 仅译文模式下失败时，用这个属性在原文底部留一条细红虚线，
  // 避免出现「页面什么都没发生」的错觉。
  const ERROR_ATTR = "data-lit-error";
  // 译文哪怕命中缓存也会瞬间返回；给扫光一个最短展示时间，
  // 否则用户只能看到「原文直接变中文」，感知不到加载过程。
  const MIN_INLINE_LOADING_MS = 700;

  const state = {
    settings: cloneDefaults(),
    settingsExcludeIsDefault: true,
    siteRule: null,
    siteConfig: null,
    status: "idle",
    records: new Set(),
    recordByEl: new WeakMap(),
    appliedValueByNode: new WeakMap(),
    muteScanUntil: 0,
    queue: [],
    inFlight: 0,
    session: 0,
    pageContext: "",
    advancedContext: null,
    glossary: [],
    lazyObserver: null,
    mutationObserver: null,
    initDone: false,
    lastHref: "",
    urlTimer: null,
    urlTranslateTimer: null,
    titleBackup: null,
    titleTranslation: ""
  };

  const ui = {
    host: null,
    shadow: null,
    wrap: null,
    mode: null,
    text: "",
    rect: null,
    translation: "",
    token: 0
  };

  let blockStyleCache = new WeakMap();
  let notifyTimer = null;
  let scanTimer = null;
  let retranslateTimer = null;
  let pumpTimer = null;

  const UI_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .wrap {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
        "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      font-size: 14px;
      color: #0f172a;
      line-height: 1.6;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 44px;
      height: 34px;
      padding: 0 12px;
      border: 0;
      border-radius: 10px;
      background: linear-gradient(135deg, #2563eb, #4f46e5);
      color: #fff;
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.02em;
      cursor: pointer;
      box-shadow: 0 10px 24px rgba(37, 99, 235, 0.35), 0 2px 6px rgba(15, 23, 42, 0.18);
    }
    .btn:hover { filter: brightness(1.06); }
    .btn:active { transform: translateY(1px); }
    .panel {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border: 1px solid rgba(15, 23, 42, 0.08);
      border-radius: 14px;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.2), 0 2px 8px rgba(15, 23, 42, 0.08);
      overflow: hidden;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 10px 12px 10px 16px;
      border-bottom: 1px solid #f1f5f9;
    }
    .title { font-size: 13px; font-weight: 650; color: #0f172a; }
    .lang {
      font-size: 11px;
      color: #64748b;
      background: #f1f5f9;
      border-radius: 999px;
      padding: 1px 8px;
    }
    .close {
      margin-left: auto;
      width: 26px;
      height: 26px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: #94a3b8;
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
    }
    .close:hover { background: #f1f5f9; color: #475569; }
    .body { padding: 14px 16px; max-height: 46vh; overflow: auto; }
    .text { white-space: pre-wrap; word-break: break-word; font-size: 14px; color: #1e293b; }
    .error { color: #b91c1c; font-size: 13px; word-break: break-word; }
    .skeleton { display: grid; gap: 8px; }
    .skeleton span {
      display: block;
      height: 11px;
      border-radius: 6px;
      background: linear-gradient(90deg, #eef2f7 25%, #e2e8f0 37%, #eef2f7 63%);
      background-size: 400% 100%;
      animation: lit-shimmer 1.3s ease infinite;
    }
    .skeleton span:nth-child(1) { width: 92%; }
    .skeleton span:nth-child(2) { width: 78%; }
    .skeleton span:nth-child(3) { width: 55%; }
    .panel-loading { display: grid; gap: 10px; }
    .panel-loading-head { display: flex; align-items: center; gap: 8px; }
    .panel-loading-spinner {
      display: inline-block;
      flex: none;
      box-sizing: border-box;
      width: 13px;
      height: 13px;
      border: 2px solid rgba(37, 99, 235, 0.22);
      border-top-color: #2563eb;
      border-radius: 50%;
      animation: lit-spin 0.6s linear infinite;
    }
    .panel-loading-text { font-size: 12px; color: #64748b; }
    .panel-loading-quiet { font-size: 13px; color: #64748b; }
    .foot {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 12px 10px 16px;
      border-top: 1px solid #f1f5f9;
    }
    .hint { font-size: 11px; color: #94a3b8; }
    .actions { margin-left: auto; display: flex; gap: 6px; }
    .ghost {
      border: 0;
      background: transparent;
      color: #2563eb;
      font-size: 12px;
      font-weight: 600;
      padding: 4px 8px;
      border-radius: 7px;
      cursor: pointer;
    }
    .ghost:hover { background: #eff6ff; }
    .ghost:disabled { color: #cbd5e1; cursor: default; background: transparent; }
    @keyframes lit-shimmer {
      0% { background-position: 100% 50%; }
      100% { background-position: 0 50%; }
    }
    @keyframes lit-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(359deg); }
    }
    @media (prefers-reduced-motion: reduce) {
      .skeleton span { animation: none; background-position: 0 50%; }
      .panel-loading-spinner { animation: none; }
    }
    @media (prefers-color-scheme: dark) {
      .wrap { color: #e2e8f0; }
      .panel { background: #0f172a; border-color: rgba(148, 163, 184, 0.18); }
      .head, .foot { border-color: rgba(148, 163, 184, 0.12); }
      .title { color: #f1f5f9; }
      .lang { background: #1e293b; color: #94a3b8; }
      .close:hover { background: #1e293b; color: #cbd5e1; }
      .text { color: #e2e8f0; }
      .error { color: #fca5a5; }
      .skeleton span {
        background: linear-gradient(90deg, #1e293b 25%, #334155 37%, #1e293b 63%);
        background-size: 400% 100%;
      }
      .panel-loading-spinner {
        border-color: rgba(147, 197, 253, 0.24);
        border-top-color: #93c5fd;
      }
      .panel-loading-text, .panel-loading-quiet { color: #94a3b8; }
      .ghost { color: #93c5fd; }
      .ghost:hover { background: rgba(59, 130, 246, 0.14); }
    }
  `;

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function errorMessage(error) {
    if (!error) return "未知错误";
    return String(error.message || error);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function matchesAny(element, selectors) {
    if (!element || !selectors || !selectors.length) return false;
    for (const selector of selectors) {
      if (siteRuleMatchesSelector(element, selector)) return true;
    }
    return false;
  }

  function closestAny(element, selectors) {
    if (!element || !selectors || !selectors.length) return null;
    for (const selector of selectors) {
      const found = siteRuleClosest(element, selector);
      if (found) return found;
    }
    return null;
  }

  function isBlockElement(element) {
    if (!element || element.nodeType !== 1) return false;
    if (state.siteConfig?.inlineSelectors?.length && matchesAny(element, state.siteConfig.inlineSelectors)) {
      return false;
    }
    if (BLOCK_TAGS.has(element.tagName)) return true;
    const cached = blockStyleCache.get(element);
    if (cached !== undefined) return cached;
    let result = false;
    try {
      const display = getComputedStyle(element).display;
      result = /^(block|list-item|table-cell|table-caption|flex|grid|flow-root)$/.test(display);
    } catch {
      result = false;
    }
    blockStyleCache.set(element, result);
    return result;
  }

  function genericControlFor(element) {
    if (!element || element.nodeType !== 1 || state.siteConfig?.hasBlockSelectors) return null;
    let control = null;
    try {
      control = element.closest(GENERIC_CONTROL_SELECTOR);
    } catch {
      return null;
    }
    if (!control) return null;
    if (control.tagName === "A" && control.querySelector(CONTROL_STRUCTURE_SELECTOR)) return null;
    return control;
  }

  function getBlockAncestor(textNode) {
    let element = textNode.parentElement;
    const control = genericControlFor(element);
    if (control) return control;
    if (state.siteConfig?.extraBlockSelectors?.length) {
      const extra = closestAny(element, state.siteConfig.extraBlockSelectors);
      if (extra && extra !== document.body) return extra;
    }
    while (element && element !== document.body && !isBlockElement(element)) {
      element = element.parentElement;
    }
    return element || document.body;
  }

  function isMediaViewer(element) {
    if (!element || element.nodeType !== 1) return false;
    if (state.siteConfig?.id !== "twitter") return false;
    if (
      element.closest(
        "[data-testid='swipe-to-dismiss'], [data-testid='tweetPhoto'], [aria-label='Image']"
      )
    ) {
      return true;
    }
    const dialog = element.closest("[role='dialog'], [aria-modal='true']");
    if (!dialog) return false;
    return !!dialog.querySelector(
      "[data-testid='swipe-to-dismiss'], [data-testid='tweetPhoto'], img[src*='pbs.twimg.com/media/']"
    );
  }

  // 站点规则里的部分排除项针对的是「整块替换会出问题」的容器（例如 GitHub 的
  // 星标按钮 [data-ga-click*=Star]）。自动探测只就地改写已有文本节点、不插入任何
  // 元素，所以这类选择器对它可以放行，否则按钮文案会一直停在英文。
  const AUTO_BYPASS_SITE_EXCLUDES = new Set(["[data-ga-click*=Star]"]);

  function isExcluded(element, bypassSelectors) {
    if (!element || element.nodeType !== 1) return false;
    if (isMediaViewer(element)) return true;
    if (element.closest("[translate='no'], .notranslate")) return true;

    const config = state.siteConfig;
    let excludes = config?.excludeSelectors;
    if (excludes?.length && bypassSelectors?.size) {
      excludes = excludes.filter((selector) => !bypassSelectors.has(selector));
    }
    if (excludes?.length && closestAny(element, excludes)) {
      return true;
    }
    // 站点规则自带精确的排除列表时，默认的「nav/header/aside」等通用排除会让规则失效，
    // 因此只在用户自定义过排除选择器时继续应用全局排除。
    if (config?.hasBlockSelectors && state.settingsExcludeIsDefault) return false;

    const selector = state.settings.excludeSelectors;
    if (!selector) return false;
    try {
      return !!element.closest(selector);
    } catch {
      return false;
    }
  }

  function isHidden(element) {
    if (element.hidden) return true;
    try {
      const style = getComputedStyle(element);
      return style.display === "none" || style.visibility === "hidden" || style.opacity === "0";
    } catch {
      return false;
    }
  }

  function cleanText(text) {
    return String(text || "")
      .replace(/\u00a0/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/[ \t\f\v]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function looksLikeTargetLanguage(text, targetLang) {
    const compact = text.replace(/\s/g, "");
    if (!compact) return false;
    const total = compact.length;
    const kana = (text.match(/[\u3040-\u30ff]/g) || []).length;
    const hangul = (text.match(/[\uac00-\ud7af]/g) || []).length;
    const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;

    if (/^zh/i.test(targetLang)) {
      if (kana / total >= 0.02 || hangul / total >= 0.02) return false;
      if (cjk === 0) return false;
      if (cjk / total >= 0.5) return true;
      // 中英混排的推文/商品信息里，SKU、URL、英文品牌会拉低「中文字符 / 总字符」，
      // 改为同时参考中文与拉丁词的比例，避免把已经主要是中文的内容再次翻译。
      const latinWords = (text.match(/[A-Za-z]+/g) || []).length;
      if (latinWords === 0) return cjk >= 6;
      if (cjk < 8) return false;
      if (cjk / (cjk + latinWords) >= 0.45) return true;
      const cjkPunctuation = (text.match(/[，。！？；：、“”‘’（）《》【】…—]/g) || []).length;
      return cjkPunctuation > 0 && cjk / latinWords >= 0.6;
    }
    if (/^ja/i.test(targetLang)) {
      return kana / total >= 0.02 || (kana > 0 && cjk / total >= 0.5);
    }
    if (/^ko/i.test(targetLang)) {
      return hangul / total >= 0.3;
    }
    return false;
  }

  function isTranslatableText(text, minTextLength, minWordCount) {
    const value = text.trim();
    if (!value) return false;
    const minText = typeof minTextLength === "number" ? minTextLength : state.settings.minTextLength;
    if (value.length < minText) return false;
    if (minWordCount > 0) {
      const words = value.match(/[\p{L}\p{N}]+/gu);
      if (!words || words.length < minWordCount) return false;
    }
    if (!/\p{L}/u.test(value)) return false;
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(value)) return false;
    // 裸域名 + 路径（例如侧栏里的 Homepage 链接文本）不需要送模型
    if (/^[\w.-]+\.[a-z]{2,}(?:[/:?#]\S*)$/i.test(value)) return false;
    if (/^[\d\s.,:;!?()[\]{}<>+\-*/=%$#@&"'`~|\\^_]+$/.test(value)) return false;
    if (looksLikeTargetLanguage(value, state.settings.targetLang)) return false;
    return true;
  }

  // 行内代码 / 快捷键等节点的文本不在 textNodes 里，直接按 DOM 顺序拼接，
  // 这样送给模型的原文包含它们，译文里也能按原位置放回代码。
  function extractRuleBlockText(element, fallback) {
    if (!element?.querySelector?.(PRESERVED_INLINE_SELECTOR)) return fallback;
    const chunks = [];
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          chunks.push(child.nodeValue || "");
          continue;
        }
        if (child.nodeType !== 1) continue;
        if (child.matches(PRESERVED_INLINE_SELECTOR)) {
          chunks.push(` ${cleanText(child.textContent || "")} `);
          continue;
        }
        if (SKIP_TAGS.has(child.tagName) || child.matches(SKIP_SELECTOR)) continue;
        if (isExcluded(child)) continue;
        walk(child);
      }
    };
    walk(element);
    return cleanText(chunks.join(" ")) || fallback;
  }

  function extractOwnText(block) {
    let output = "";
    const blockControl = genericControlFor(block);
    const blockIsControl = !!blockControl && blockControl === block;

    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          output += child.nodeValue || "";
          continue;
        }
        if (child.nodeType !== 1) continue;

        if (SKIP_TAGS.has(child.tagName)) continue;
        if (child.matches(SKIP_SELECTOR)) continue;
        const childControl = genericControlFor(child);
        if (childControl && childControl !== block) continue;
        if (isExcluded(child)) continue;

        if (child.tagName === "BR") {
          output += "\n";
          continue;
        }

        if (child !== block && isBlockElement(child) && !blockIsControl) continue;
        walk(child);
      }
    };

    walk(block);
    return cleanText(output);
  }

  function collectGenericBlocks() {
    blockStyleCache = new WeakMap();
    const blocks = [];
    const seen = new Set();
    if (!document.body) return blocks;

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const value = node.nodeValue;
        if (!value || !value.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        // 按钮、导航链接等控件的文字由控件自身作为独立区块翻译，
        // 否则会被 button 跳过规则漏掉，或被外层导航合并成一大段。
        const control = genericControlFor(parent);
        if (!control && parent.closest(SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (isExcluded(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let node = walker.nextNode();
    while (node) {
      const block = getBlockAncestor(node);
      if (block && !seen.has(block)) {
        seen.add(block);
        if (!isHidden(block)) {
          const text = extractOwnText(block);
          if (isTranslatableText(text)) blocks.push({ el: block, text });
        }
      }
      node = walker.nextNode();
    }

    return blocks;
  }

  // 自动探测：只有「文字全部来自直接文本节点」的元素才算叶子文本容器，
  // 这样导航项、按钮、元信息会被切成最小单元，改写时不会跨结构。
  function isAutoLeafTextContainer(element) {
    for (const child of element.childNodes) {
      if (child.nodeType === 3) continue;
      if (child.nodeType !== 1) continue;
      if (NON_TEXT_CHILD_TAGS.has(child.tagName)) continue;
      if ((child.textContent || "").trim()) return false;
    }
    return true;
  }

  function autoTextUnitFor(node) {
    let element = node.parentElement;
    while (element && element !== document.body) {
      if (element.closest(AUTO_SKIP_SELECTOR)) return null;
      if (isExcluded(element, AUTO_BYPASS_SITE_EXCLUDES)) return null;
      if (isAutoLeafTextContainer(element)) return element;
      element = element.parentElement;
    }
    // 没有叶子容器时（例如 <div>Updated <relative-time>…</relative-time></div>），
    // 退回直接包含这段文字的父元素，只改写它的直接文本节点，子元素保持不动。
    const parent = node.parentElement;
    if (!parent || parent === document.body) return null;
    if (parent.closest(AUTO_SKIP_SELECTOR) || isExcluded(parent, AUTO_BYPASS_SITE_EXCLUDES)) return null;
    return parent;
  }

  // 隐藏模板 / 懒加载占位内容没有渲染盒子，没必要翻译（打开时会重新扫描）。
  function isRendered(element) {
    if (!element || !element.isConnected || element.hidden) return false;
    try {
      if (element.getClientRects().length) return true;
      return getComputedStyle(element).display === "contents";
    } catch {
      return false;
    }
  }

  // 纯标识符（版本号、用户名、仓库名、文件名）不值得送模型。
  function isAutoUiText(parts) {
    if (!parts.some((part) => /[A-Za-z]{2,}/.test(part))) return false;
    return !parts.every((part) => /^[\w./+-]+$/.test(part) && /[\d_-]/.test(part));
  }

  function collectAutoBlocks(coveredNodes, minText, minWords) {
    const config = state.siteConfig;
    const blocks = [];
    if (!config?.autoDetect || !document.body) return blocks;

    const autoGroups = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (coveredNodes?.has(node)) return NodeFilter.FILTER_REJECT;
        const value = node.nodeValue;
        if (!value || !value.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest(AUTO_SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
        if (isExcluded(parent, AUTO_BYPASS_SITE_EXCLUDES)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let node = walker.nextNode();
    while (node) {
      const unit = autoTextUnitFor(node);
      if (unit) {
        let group = autoGroups.get(unit);
        if (!group) {
          group = { el: unit, nodes: [] };
          autoGroups.set(unit, group);
        }
        if (!group.nodes.includes(node)) group.nodes.push(node);
      }
      node = walker.nextNode();
    }

    for (const group of autoGroups.values()) {
      const element = group.el;
      if (!element.isConnected) continue;
      if (element.closest(AUTO_SKIP_SELECTOR)) continue;
      if (isExcluded(element, AUTO_BYPASS_SITE_EXCLUDES)) continue;
      if (!isRendered(element)) continue;
      const nodes = group.nodes.filter((item) => (item.nodeValue || "").trim());
      if (!nodes.length || nodes.length > AUTO_MAX_NODES) continue;
      const parts = nodes.map((item) => cleanText(item.nodeValue || "")).filter(Boolean);
      if (!parts.length) continue;
      if (!isAutoUiText(parts)) continue;
      const text = cleanText(parts.join(" "));
      if (!text || text.length > AUTO_MAX_CHARS) continue;
      if (!isTranslatableText(text, minText, minWords)) continue;
      blocks.push({ el: element, text, nodes, auto: true });
    }

    return blocks;
  }

  // 输入框的 placeholder 也是用户会看到的界面文案（例如 GitHub 的
  // 「Find a repository...」）。只改属性值，不插入任何节点，布局零变化。
  function collectPlaceholderBlocks() {
    const blocks = [];
    if (!state.siteConfig?.autoDetect || !document.body) return blocks;
    let elements;
    try {
      elements = document.querySelectorAll(`input[${PLACEHOLDER_ATTR}], textarea[${PLACEHOLDER_ATTR}]`);
    } catch {
      return blocks;
    }
    for (const element of elements) {
      if (element.closest(".lit-ui-host, .lit-translation")) continue;
      if (element.closest("[translate='no'], .notranslate")) continue;
      if (isExcluded(element, AUTO_BYPASS_SITE_EXCLUDES)) continue;
      if (!isRendered(element)) continue;
      const value = cleanText(element.getAttribute(PLACEHOLDER_ATTR) || "");
      if (!isTranslatableText(value)) continue;
      blocks.push({ el: element, text: value, nodes: [], attr: PLACEHOLDER_ATTR, auto: true });
    }
    return blocks;
  }

  // 站点规则把「每个文本节点归属到最具体的命中元素」，
  // 这样推文正文不会被 [role=dialog] 这类大容器合并，嵌套标题也不会被拆碎。
  function collectRuleBlocks() {
    blockStyleCache = new WeakMap();
    const config = state.siteConfig;
    const blocks = [];
    if (!document.body || !config) return blocks;

    const selectors = config.selectors || [];
    const extraBlocks = config.extraBlockSelectors || [];
    const rankCache = new WeakMap();
    const assignments = new Map();
    const skipSelector = config.autoDetect ? AUTO_SKIP_SELECTOR : SKIP_SELECTOR;

    const rankOf = (element) => {
      const cached = rankCache.get(element);
      if (cached !== undefined) return cached;
      let rank = Infinity;
      for (let i = 0; i < selectors.length; i += 1) {
        if (siteRuleMatchesSelector(element, selectors[i])) {
          rank = i;
          break;
        }
      }
      if (rank === Infinity) {
        for (let i = 0; i < extraBlocks.length; i += 1) {
          if (siteRuleMatchesSelector(element, extraBlocks[i])) {
            rank = selectors.length + i;
            break;
          }
        }
      }
      rankCache.set(element, rank);
      return rank;
    };

    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const value = node.nodeValue;
        if (!value || !value.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest(skipSelector)) return NodeFilter.FILTER_REJECT;
        if (isExcluded(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    const coveredNodes = new Set();
    let node = walker.nextNode();
    while (node) {
      let element = node.parentElement;
      let best = null;
      let bestRank = Infinity;
      while (element && element !== document.body) {
        const rank = rankOf(element);
        if (rank < bestRank) {
          bestRank = rank;
          best = element;
          if (rank === 0) break;
        }
        element = element.parentElement;
      }

      if (best) {
        coveredNodes.add(node);
        let group = assignments.get(best);
        if (!group) {
          group = { el: best, nodes: [], parts: [] };
          assignments.set(best, group);
        }
        group.nodes.push(node);
        group.parts.push(node.nodeValue || "");
      }
      node = walker.nextNode();
    }

    const minText = config.minTextCount ?? state.settings.minTextLength;
    const minWords = config.minWordCount ?? 0;

    for (const group of assignments.values()) {
      const element = group.el;
      if (!element.isConnected) continue;
      if (element.closest(skipSelector)) continue;
      if (isExcluded(element)) continue;
      if (isHidden(element)) continue;
      const text = extractRuleBlockText(element, cleanText(group.parts.join(" ")));
      if (!isTranslatableText(text, minText, minWords)) continue;
      blocks.push({ el: element, text, nodes: group.nodes });
    }

    blocks.push(...collectAutoBlocks(coveredNodes, minText, minWords));

    return blocks;
  }

  function collectBlocks() {
    if (state.siteConfig?.hasBlockSelectors) return collectRuleBlocks();
    return collectGenericBlocks();
  }

  function splitText(text, maxChars) {
    if (text.length <= maxChars) return [text];

    const parts = [];
    let rest = text;

    while (rest.length > maxChars) {
      const windowText = rest.slice(0, maxChars);
      let cut = -1;
      const punctuation = /[。！？；.!?;]/g;
      let match = punctuation.exec(windowText);
      while (match) {
        cut = match.index + 1;
        match = punctuation.exec(windowText);
      }

      if (cut <= 0) {
        const space = windowText.lastIndexOf(" ");
        cut = space > maxChars * 0.5 ? space + 1 : maxChars;
      }

      const part = rest.slice(0, cut).trim();
      if (part) parts.push(part);
      rest = rest.slice(cut);
    }

    const tail = rest.trim();
    if (tail) parts.push(tail);
    return parts.length ? parts : [text];
  }

  function buildPageContext() {
    if (!state.settings.pageContextEnabled) return "";
    const limit = state.settings.contextExcerptLength;
    if (limit <= 0) return "";

    const title = (document.title || "").trim();
    const root = findArticleRoot();
    let content = "";
    try {
      content = root.innerText || root.textContent || "";
    } catch {
      content = "";
    }
    content = cleanText(content).slice(0, limit);
    if (!title && !content) return "";
    return `标题：${title}\n\n正文摘录：${content}`;
  }

  function findArticleRoot() {
    return (
      document.querySelector("article, main, [role='main'], .article-content, .post-content") ||
      document.body
    );
  }

  // viewport 模式从视口中心向外找第一个有足够正文的容器，
  // 比直接取 body 更贴近“当前正在读的内容”，也不会把导航/侧栏整页塞进提示词。
  function findViewportRoot() {
    let node = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    while (node && node !== document.body) {
      if (node.nodeType === 1) {
        let text = "";
        try {
          text = (node.innerText || "").trim();
        } catch {
          text = "";
        }
        if (text.length >= 200) return node;
      }
      node = node.parentElement;
    }
    return findArticleRoot();
  }

  function getContextRoot(scope = "article") {
    if (scope === "page") return document.body;
    if (scope === "viewport") return findViewportRoot();
    return findArticleRoot();
  }

  function metaContent(selector) {
    const element = document.querySelector(selector);
    return cleanText(element?.getAttribute("content") || "");
  }

  function collectHeadings(root, limit = 8) {
    const headings = [];
    const seen = new Set();
    for (const element of root.querySelectorAll("h1, h2, h3")) {
      if (headings.length >= limit) break;
      if (isHidden(element) || isExcluded(element)) continue;
      const text = cleanText(element.textContent || "").slice(0, 120);
      if (!text || seen.has(text)) continue;
      seen.add(text);
      headings.push(text);
    }
    return headings;
  }

  // 高级上下文只抽取「标题 / 站点 / 小标题 / 正文摘要」，不把动态 DOM 全文塞进缓存 key。
  // contextKey 用 URL 与标题生成，保证刷新页面、切换双语/仅译文时仍命中同一份缓存。
  function buildAdvancedContext() {
    if (!state.settings.advancedContextEnabled) return null;
    const limit = Math.max(0, state.settings.contextExcerptLength);
    const title = cleanText(document.title || "").slice(0, 200);
    const root = getContextRoot(state.settings.advancedContextScope);
    let excerpt = "";
    try {
      excerpt = cleanText(root.innerText || root.textContent || "");
    } catch {
      excerpt = "";
    }
    if (excerpt.length > limit) excerpt = excerpt.slice(0, limit);

    const description =
      metaContent("meta[name='description']") ||
      metaContent("meta[property='og:description']") ||
      "";
    const siteName =
      metaContent("meta[property='og:site_name']") || cleanText(location.hostname);
    const headings = collectHeadings(root);
    const contextKey = [location.origin, location.pathname, title].join("|");

    return {
      title,
      description: description.slice(0, 400),
      siteName: siteName.slice(0, 120),
      url: location.href,
      headings,
      excerpt,
      scope: state.settings.advancedContextScope,
      contextKey
    };
  }

  function getGlossary() {
    if (!state.glossary.length) {
      state.glossary = parseGlossary(state.settings.glossary);
    }
    return state.glossary;
  }

  // 参考沉浸式翻译 content_main.js 的「仅译文」实现：
  // 不覆盖 innerHTML，而是把译文写回原有文本节点，备份原值用于还原。
  function isContentEditableNode(node) {
    const parent = node.parentElement;
    if (!parent) return false;
    return !!parent.closest("[contenteditable=''],[contenteditable='true']");
  }

  function isMentionLinkNode(node) {
    const parent = node.parentElement;
    if (!parent || parent.tagName !== "A") return false;
    return (node.nodeValue || "").trim().startsWith("@");
  }

  function collectOwnTextNodes(block, record) {
    const allowed = record?.textNodes ? new Set(record.textNodes) : null;
    const nodes = [];
    const blockControl = genericControlFor(block);
    const blockIsControl = !!blockControl && blockControl === block;

    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 3) {
          if (!(child.nodeValue || "").trim()) continue;
          if (isContentEditableNode(child)) continue;
          if (allowed && !allowed.has(child)) continue;
          nodes.push(child);
          continue;
        }
        if (child.nodeType !== 1) continue;
        if (child.tagName === "BR") continue;
        if (SKIP_TAGS.has(child.tagName)) continue;
        if (child.matches(SKIP_SELECTOR)) continue;
        const childControl = genericControlFor(child);
        if (childControl && childControl !== block) continue;
        if (isExcluded(child)) continue;
        // 文本节点已经按站点规则归属到具体区块时，不跨入其它区块的容器
        if (allowed && child !== block) {
          const ownNodes = record.textNodes.some(
            (textNode) => textNode.parentElement && child.contains(textNode)
          );
          if (!ownNodes) continue;
          walk(child);
          continue;
        }
        if (child !== block && isBlockElement(child) && !blockIsControl) continue;
        walk(child);
      }
    };

    walk(block);
    return nodes;
  }

  function applyTextOnlyTranslation(record, text) {
    const block = record.el;
    if (!block || !block.isConnected) return false;

    const nodes = collectOwnTextNodes(block, record);
    // 参考实现要求源/译文文本节点一一对应；这里译文是纯文本，只对单文本节点做就地改写
    if (nodes.length !== 1) return false;
    const node = nodes[0];
    if (isMentionLinkNode(node)) return false;

    const original = node.nodeValue || "";
    if (!original.trim()) return false;

    const leading = /^\s*/.exec(original)[0];
    const trailing = /\s*$/.exec(original)[0];
    const nextValue = leading + text + trailing;
    if (nextValue === original) return false;

    record.textBackup = {
      items: [{ node, value: original, mapValue: nextValue }],
      hidden: []
    };
    state.appliedValueByNode.set(node, nextValue);
    node.nodeValue = nextValue;
    block.setAttribute(TEXT_ONLY_ATTR, "1");
    return true;
  }

  function applyAttributeTranslation(record, text) {
    const element = record.el;
    if (!element || !element.isConnected || !record.attr) return false;
    if (!record.attrBackup) {
      record.attrBackup = element.getAttribute(record.attr) || "";
    }
    if ((element.getAttribute(record.attr) || "") === text) return false;
    element.setAttribute(record.attr, text);
    record.appliedText = text;
    return true;
  }

  function restoreAttributeBackup(record) {
    if (!record.attr) return;
    const element = record.el;
    if (!element || !element.isConnected) return;
    const applied = record.appliedText || "";
    if (applied && (element.getAttribute(record.attr) || "") === applied) {
      element.setAttribute(record.attr, record.attrBackup || record.sourceText);
    }
    record.appliedText = "";
  }

  function blockHasStayOriginal(block, except) {
    const selectors = state.siteConfig?.stayOriginalSelectors;
    if (!selectors || !selectors.length) return false;
    for (const selector of selectors) {
      try {
        for (const element of block.querySelectorAll(selector)) {
          if (!except || !except.has(element)) return true;
        }
      } catch {
        // 忽略无效选择器
      }
    }
    return false;
  }

  // 推文正文里的 @ 提及、# 话题和链接都被站点渲染成 <a>；译文是纯文本，
  // 如果整块替换，这些超链接会被一起隐藏。这里按锚点原文在译文中的位置重建节点，
  // 保证译文可读的同时链接仍然可点击。
  function findAnchorLabel(text, label, from) {
    const direct = text.indexOf(label, from);
    if (direct >= 0) return { index: direct, length: label.length };
    const at = text.toLowerCase().indexOf(label.toLowerCase(), from);
    if (at >= 0) return { index: at, length: label.length };
    const tokens = label.split(/\s+/).filter(Boolean);
    if (tokens.length > 1) {
      const pattern = tokens
        .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("\\s+");
      const match = new RegExp(pattern, "i").exec(text.slice(from));
      if (match) return { index: from + match.index, length: match[0].length };
    }
    return null;
  }

  function cloneAnchorForTranslation(anchor) {
    const clone = anchor.cloneNode(true);
    clone.removeAttribute("id");
    clone.removeAttribute(INLINE_HIDDEN_ATTR);
    clone.removeAttribute(TEXT_ONLY_ATTR);
    for (const element of clone.querySelectorAll("[id]")) element.removeAttribute("id");
    for (const element of clone.querySelectorAll(".lit-translation, .lit-ui-host")) element.remove();
    return clone;
  }

  function collectTranslationAnchors(block, record) {
    if (!record?.textNodes?.length) return [];
    const anchors = [];
    for (const anchor of block.querySelectorAll("a[href]")) {
      if (anchor.closest(SKIP_SELECTOR)) continue;
      if (isExcluded(anchor)) continue;
      if (!record.textNodes.some((node) => anchor.contains(node))) continue;
      const label = cleanText(anchor.textContent || "");
      if (!label) continue;
      // 先克隆：随后 applyClassicReplacement 会清空原文文本节点，
      // 那时再克隆只会得到空链接。
      anchors.push({ anchor, label, clone: cloneAnchorForTranslation(anchor) });
    }
    return anchors;
  }

  // 段落里的行内代码 / 快捷键 / 上下标 / 表情：整块替换时这些节点的样式和内容
  // 不能丢。和超链接一样先克隆，再按原文在译文中的位置放回去。
  const PRESERVED_INLINE_SELECTOR = [
    "code", "kbd", "tt", "samp", "var", "sup", "sub", "g-emoji", "math",
    "span.katex", ".MathJax", ".mwe-math-element", ".ltx_Math"
  ].join(",");
  const PRESERVED_INLINE_BLOCK_SELECTOR =
    "pre, table.processedcode, .blob-code, .codeRepository, svg, .js-suggested-changes-blob";

  function collectPreservedInlines(block, record) {
    if (!record?.textNodes?.length) return [];
    const output = [];
    for (const element of block.querySelectorAll(PRESERVED_INLINE_SELECTOR)) {
      if (element === block) continue;
      // 代码块整体不翻译，行内代码才重建
      if (element.closest(PRESERVED_INLINE_BLOCK_SELECTOR)) continue;
      // 链接整体交给锚点逻辑处理，避免同一个节点克隆两次
      if (element.closest("a[href]")) continue;
      if (element.querySelector("div, p, li, article, section, ul, ol, table, h1, h2, h3, h4, h5, h6")) {
        continue;
      }
      // GitHub 给行内代码加了 class="notranslate"；它只需要原样保留内容，
      // 不能因为 .notranslate 就让整段正文放弃翻译。
      if (isMediaViewer(element)) continue;
      // 外层已保留时（例如 sup > code）不再重复克隆，否则译文里会出现两份
      if (output.some((item) => item.el.contains(element))) continue;
      const label = cleanText(element.textContent || "");
      if (!label) continue;
      output.push({ el: element, label, clone: cloneAnchorForTranslation(element) });
    }
    return output;
  }

  function fillTranslationText(span, text, anchors) {
    if (!anchors.length) {
      span.textContent = text;
      return;
    }
    const fragment = document.createDocumentFragment();
    const missed = [];
    let cursor = 0;
    for (const { label, clone } of anchors) {
      const found = findAnchorLabel(text, label, cursor);
      if (!found) {
        missed.push(clone);
        continue;
      }
      if (found.index > cursor) {
        fragment.appendChild(document.createTextNode(text.slice(cursor, found.index)));
      }
      fragment.appendChild(clone);
      cursor = found.index + found.length;
    }
    if (cursor < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }
    // 模型把链接文字一起翻译掉时无法定位位置，但链接本身不能丢，补在译文末尾。
    for (const clone of missed) {
      fragment.appendChild(document.createTextNode(" "));
      fragment.appendChild(clone);
    }
    span.appendChild(fragment);
  }

  function holderContainsOnly(holder, allowedNodes) {
    if (!allowedNodes) return true;
    const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return (node.nodeValue || "").trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      }
    });
    let node = walker.nextNode();
    while (node) {
      if (!allowedNodes.has(node)) return false;
      node = walker.nextNode();
    }
    return true;
  }

  // 无法一一映射时走参考实现的 classic replacement：隐藏原有内联内容，显示译文节点，
  // DOM 与事件监听都保留，恢复时只需取消隐藏。
  function applyClassicReplacement(record, text) {
    const block = record.el;
    if (!block || !block.isConnected) return false;
    const preserved = collectPreservedInlines(block, record);
    const preservedSet = new Set(preserved.map((item) => item.el));
    // 站点要求保持原文的元素（公式、代码、推文里的链接/提及）无法用纯文本重建，
    // 降级为双语更安全；行内代码 / 上下标等已经克隆保留，不再挡住整段翻译。
    if (blockHasStayOriginal(block, preservedSet)) return false;

    const nodes = collectOwnTextNodes(block, record);
    const anchors = collectTranslationAnchors(block, record);
    const allowed = record.textNodes ? new Set(record.textNodes) : null;
    const hidden = [];
    const hiddenSet = new Set();
    const items = [];

    for (const node of nodes) {
      let holder = node.parentElement;
      while (holder && holder.parentElement !== block) holder = holder.parentElement;

      if (holder && holder !== block) {
        // 控件（例如推文里的「显示更多」）不能随正文一起隐藏；
        // 只清空正文节点，保留按钮本身。
        if (
          !hiddenSet.has(holder) &&
          !isBlockElement(holder) &&
          !holder.querySelector(INTERACTIVE_SELECTOR) &&
          holderContainsOnly(holder, allowed)
        ) {
          hiddenSet.add(holder);
          hidden.push(holder);
          holder.setAttribute(INLINE_HIDDEN_ATTR, "1");
          continue;
        }
      }

      const original = node.nodeValue || "";
      if (!original) continue;
      items.push({ node, value: original, mapValue: "" });
      state.appliedValueByNode.set(node, "");
      node.nodeValue = "";
    }

    // 行内代码等节点的文本不在 item 里，需要单独隐藏原节点；
    // 译文里的克隆节点负责保留样式和内容。
    for (const item of preserved) {
      const element = item.el;
      if (!element || !element.isConnected || hiddenSet.has(element)) continue;
      hiddenSet.add(element);
      hidden.push(element);
      element.setAttribute(INLINE_HIDDEN_ATTR, "1");
    }

    const placements = [
      ...anchors.map((anchor) => ({ label: anchor.label, clone: anchor.clone, el: anchor.anchor })),
      ...preserved
    ].sort((a, b) => {
      if (a.el === b.el) return 0;
      return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });

    const span = createTranslationElement();
    span.classList.add("lit-replace");
    fillTranslationText(span, text, placements);
    block.appendChild(span);

    record.translationEl = span;
    record.textBackup = { items, hidden };
    block.setAttribute(TEXT_ONLY_ATTR, "1");
    return true;
  }

  function restoreTextBackup(record) {
    const backup = record.textBackup;
    record.textBackup = null;
    record.appliedText = "";
    if (!backup) {
      if (record.el && record.el.isConnected) record.el.removeAttribute(TEXT_ONLY_ATTR);
      return;
    }

    for (const item of backup.items || []) {
      const node = item.node;
      if (!node || !node.isConnected) continue;
      if ((node.nodeValue || "").trim() !== (item.mapValue || "").trim()) continue;
      state.appliedValueByNode.set(node, null);
      node.nodeValue = item.value;
    }

    for (const element of backup.hidden || []) {
      if (element && element.isConnected) element.removeAttribute(INLINE_HIDDEN_ATTR);
    }

    if (record.el && record.el.isConnected) {
      record.el.removeAttribute(TEXT_ONLY_ATTR);
    }
  }

  function isTextBackupIntact(record) {
    const backup = record.textBackup;
    if (!backup) return false;
    const itemsOk = (backup.items || []).every((item) => {
      const node = item.node;
      return (
        !!node &&
        node.isConnected &&
        (node.nodeValue || "").trim() === (item.mapValue || "").trim()
      );
    });
    const hiddenOk = (backup.hidden || []).every(
      (element) => element && element.isConnected && element.hasAttribute(INLINE_HIDDEN_ATTR)
    );
    return itemsOk && hiddenOk;
  }

  // 导航链接 / 按钮这类「控件」常把文案和徽标拆成多个文本节点，
  // 整块替换会在 flex 容器里插入块级译文，把图标、徽标和文字顺序挤乱。
  // 对这种短控件改为逐个文本节点就地改写：布局、图标和徽标完全不动。
  function collectPerNodeParts(block) {
    const auto = !!block.auto;
    if (!auto) {
      if (state.siteConfig?.hasBlockSelectors) return null;
      if (genericControlFor(block.el) !== block.el) return null;
    }
    const source = auto && Array.isArray(block.nodes) ? block.nodes : collectOwnTextNodes(block.el, null);
    const nodes = source.filter((node) => node?.isConnected && (node.nodeValue || "").trim());
    if (nodes.length < (auto ? 1 : 2) || nodes.length > AUTO_MAX_NODES) return null;
    let total = 0;
    const parts = [];
    for (const node of nodes) {
      const value = (node.nodeValue || "").trim();
      total += value.length;
      parts.push(value);
    }
    if (total > (auto ? AUTO_MAX_CHARS : 160)) return null;
    return { nodes, parts };
  }

  function applyPerNodeTranslations(record) {
    const nodes = record.nodeParts;
    if (!nodes?.length) return false;
    const items = [];
    for (let index = 0; index < nodes.length; index += 1) {
      const node = nodes[index];
      if (!node || !node.isConnected) continue;
      const translation = record.partTranslations[index];
      if (typeof translation !== "string" || !translation.trim()) continue;
      const original = node.nodeValue || "";
      if (!original.trim()) continue;
      if (normalizeComparableText(original) === normalizeComparableText(translation)) continue;
      const leading = /^\s*/.exec(original)[0];
      const trailing = /\s*$/.exec(original)[0];
      // 双语模式把译文接在原文后面，同样留在原来的行内文本节点里，避免破坏布局
      const core = record.mode === "below" ? `${original.trim()} ${translation}` : translation;
      const nextValue = leading + core + trailing;
      if (nextValue === original) continue;
      items.push({ node, value: original, mapValue: nextValue });
      state.appliedValueByNode.set(node, nextValue);
      node.nodeValue = nextValue;
    }
    if (!items.length) return false;
    record.textBackup = { items, hidden: [] };
    record.el.setAttribute(TEXT_ONLY_ATTR, "1");
    return true;
  }

  function createRecord(block) {
    const maxChars = Math.max(400, Math.min(3000, state.settings.maxBatchChars));
    const attr = block.attr || "";
    const perNode = attr ? null : collectPerNodeParts(block);
    const parts = perNode ? perNode.parts : splitText(block.text, maxChars);
    const joinWith = /\n/.test(block.text) ? "\n" : CJK_TARGET(state.settings.targetLang) ? "" : " ";
    const mode = state.settings.displayMode === "replace" ? "replace" : "below";

    const record = {
      el: block.el,
      sourceText: block.text,
      auto: !!block.auto,
      attr,
      attrBackup: attr ? block.el.getAttribute(attr) || "" : "",
      textNodes: Array.isArray(block.nodes) ? block.nodes.slice() : null,
      nodeParts: perNode ? perNode.nodes : null,
      perNode: !!perNode,
      parts,
      partTranslations: new Array(parts.length).fill(null),
      status: "pending",
      queued: false,
      mode,
      textBackup: null,
      appliedText: "",
      translationEl: null,
      inlineLoading: false,
      loadingAt: 0,
      pendingRender: null,
      renderSeq: 0,
      joinWith,
      error: ""
    };

    state.records.add(record);
    state.recordByEl.set(block.el, record);
    return record;
  }

  function resetRecord(record, block) {
    if (record.pendingRender) {
      clearTimeout(record.pendingRender);
      record.pendingRender = null;
    }
    record.loadingAt = 0;
    clearLoading(record);
    restoreTextBackup(record);
    if (record.translationEl && record.translationEl.parentNode) {
      record.translationEl.remove();
    }
    const maxChars = Math.max(400, Math.min(3000, state.settings.maxBatchChars));
    const attr = record.attr || block.attr || "";
    const perNode = attr ? null : collectPerNodeParts(block);
    record.sourceText = block.text;
    record.auto = !!block.auto;
    record.attr = attr;
    record.attrBackup = attr ? block.el.getAttribute(attr) || "" : "";
    record.textNodes = Array.isArray(block.nodes) ? block.nodes.slice() : null;
    record.nodeParts = perNode ? perNode.nodes : null;
    record.perNode = !!perNode;
    record.parts = perNode ? perNode.parts : splitText(block.text, maxChars);
    record.partTranslations = new Array(record.parts.length).fill(null);
    record.status = "pending";
    record.queued = false;
    // 内容更新（例如 X 展开推文）时沿用该区块已经确定的显示方式。
    // 否则 replace 因链接降级为 below 后，重译会再次尝试 replace，导致原文突然消失。
    record.translationEl = null;
    record.error = "";
  }

  function createTranslationElement() {
    const span = document.createElement("span");
    span.className = "lit-translation";
    span.setAttribute("data-lit-translation", "");
    span.setAttribute("dir", "auto");
    span.lang = state.settings.targetLang;
    return span;
  }

  function clearStaleMarks() {
    document.querySelectorAll(`[${TRANSLATING_ATTR}], [${ERROR_ATTR}]`).forEach((el) => {
      el.removeAttribute(TRANSLATING_ATTR);
      el.removeAttribute(ERROR_ATTR);
    });
  }

  function clearLoading(record) {
    if (record.el && record.el.isConnected) {
      record.el.removeAttribute(TRANSLATING_ATTR);
      record.el.removeAttribute(ERROR_ATTR);
    }
    record.inlineLoading = false;
    const element = record.translationEl;
    if (!element || !element.classList?.contains("lit-loading")) return false;
    if (element.parentNode) element.remove();
    record.translationEl = null;
    return true;
  }

  const STATUS_UNSAFE_ANCESTOR = [
    "[data-testid='swipe-to-dismiss']",
    "[data-testid='tweetPhoto']",
    "[data-testid='videoComponent']",
    "[aria-label='Image']"
  ].join(",");

  // 仅译文模式不应该出现独立的「翻译中」块；图片查看器 / 弹窗也不应该把状态块追加到底部。
  function canRenderInlineStatus(record) {
    if (record.mode === "replace") return false;
    const element = record.el;
    if (!element || !element.isConnected) return false;
    if (element.matches?.("body, main, article, [role='dialog'], [aria-modal='true']")) return false;
    if (isMediaViewer(element)) return false;
    return !element.closest(STATUS_UNSAFE_ANCESTOR);
  }

  function normalizeComparableText(text) {
    return String(text || "")
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[\s\p{P}\p{S}]+/gu, "");
  }

  function isEssentiallySameText(source, translation, targetLang) {
    // 只在「原文和译文都已经是目标语言」时才判定重复，
    // 否则正常翻译里保留少量原文（品牌名、链接文本）会被误伤。
    if (
      !looksLikeTargetLanguage(source, targetLang) ||
      !looksLikeTargetLanguage(translation, targetLang)
    ) {
      return false;
    }
    const a = normalizeComparableText(source);
    const b = normalizeComparableText(translation);
    if (!a || !b) return false;
    if (a === b) return true;
    const shorter = a.length <= b.length ? a : b;
    const longer = a.length <= b.length ? b : a;
    if (shorter.length >= 12 && longer.includes(shorter) && shorter.length / longer.length >= 0.8) {
      return true;
    }
    if (a.length < 16 || b.length < 16) return false;

    const pairs = new Map();
    for (let i = 0; i < a.length - 1; i += 1) {
      const pair = a.slice(i, i + 2);
      pairs.set(pair, (pairs.get(pair) || 0) + 1);
    }
    let overlap = 0;
    for (let i = 0; i < b.length - 1; i += 1) {
      const pair = b.slice(i, i + 2);
      const count = pairs.get(pair) || 0;
      if (count > 0) {
        overlap += 1;
        pairs.set(pair, count - 1);
      }
    }
    return (2 * overlap) / (a.length - 1 + b.length - 1) >= 0.9;
  }

  // 模型有时把「拉丁字母转写」当成英文原样返回，例如印地语/印尼语转写。
  // 这种结果不是有效译文，需要带强制提示再请求一次；单个品牌名不触发，
  // 避免把本就不该翻译的专有名词判成失败。
  function isUntranslatedEcho(source, translation, targetLang) {
    if (!/^(zh|ja|ko)/i.test(targetLang || "")) return false;
    if (!translation || looksLikeTargetLanguage(source, targetLang)) return false;
    const a = normalizeComparableText(source);
    const b = normalizeComparableText(translation);
    if (!a || a !== b) return false;
    const latinWords = (String(source).match(/[A-Za-z]+/g) || []).length;
    return latinWords >= 2;
  }

  function renderLoading(record) {
    if (!state.settings.showLoading) {
      clearLoading(record);
      return;
    }
    // 自动探测出来的碎片（导航词、按钮、占位符）都很短，加载态反而更显眼，
    // 直接静默等待，保证「无感」。
    if (record.auto || record.attr) {
      clearLoading(record);
      return;
    }

    const element = record.el;
    // 仅译文模式：不插入「翻译中」块，也不改变原文布局；
    // 只在原文容器上挂一个临时属性，由 CSS 做背景扫光。
    if (record.mode === "replace") {
      clearLoading(record);
      if (!element || !element.isConnected) return;
      if (
        element.matches?.("body, main, article, [role='dialog'], [aria-modal='true']") ||
        isMediaViewer(element) ||
        element.closest(STATUS_UNSAFE_ANCESTOR)
      ) {
        return;
      }
      element.setAttribute(TRANSLATING_ATTR, "1");
      record.inlineLoading = true;
      record.loadingAt = Date.now();
      return;
    }

    if (!canRenderInlineStatus(record)) {
      clearLoading(record);
      return;
    }
    if (record.translationEl?.classList?.contains("lit-loading")) return;

    if (element && element.isConnected && element.hasAttribute(TRANSLATING_ATTR)) {
      element.removeAttribute(TRANSLATING_ATTR);
    }
    record.inlineLoading = false;

    if (record.translationEl && record.translationEl.parentNode) {
      record.translationEl.remove();
    }
    const span = createTranslationElement();
    span.classList.add("lit-loading");
    span.setAttribute("role", "status");
    span.setAttribute("aria-live", "polite");
    span.setAttribute("aria-label", "翻译中");

    const head = document.createElement("span");
    head.className = "lit-loading-head";
    const spinner = document.createElement("span");
    spinner.className = "lit-loading-spinner";
    spinner.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "lit-loading-label";
    label.textContent = "翻译中";
    head.append(spinner, label);
    span.appendChild(head);

    for (const width of ["64%", "88%", "52%"]) {
      const bar = document.createElement("span");
      bar.className = "lit-loading-bar";
      bar.style.width = width;
      span.appendChild(bar);
    }
    record.el.appendChild(span);
    record.translationEl = span;
    record.loadingAt = Date.now();
  }

  function syncLoadingVisibility() {
    for (const record of state.records) {
      if (!state.settings.showLoading) {
        clearLoading(record);
      } else if (record.status === "loading" || record.queued) {
        renderLoading(record);
      }
    }
  }
  function readRecordText(record) {
    if (record.textNodes?.length) {
      return cleanText(record.textNodes.map((node) => node.nodeValue || "").join(" "));
    }
    return cleanText(extractOwnText(record.el));
  }

  function renderTranslation(record, text) {
    if (record.pendingRender) {
      clearTimeout(record.pendingRender);
      record.pendingRender = null;
    }
    record.renderSeq = (record.renderSeq || 0) + 1;
    clearLoading(record);
    record.loadingAt = 0;
    if (record.translationEl && record.translationEl.parentNode) {
      record.translationEl.remove();
    }
    record.translationEl = null;

    if (record.attr) {
      applyAttributeTranslation(record, text);
      return;
    }
    if (record.mode === "replace") restoreTextBackup(record);

    // 通用控件（导航链接、按钮）逐节点就地改写：不插入任何元素，
    // 图标 / 徽标 / flex 间距都保持站点原样。
    if (record.perNode) {
      applyPerNodeTranslations(record);
      record.appliedText = readRecordText(record);
      return;
    }

    // 模型偶尔会把已经主要是目标语言的内容原样返回；此时追加一份几乎相同的译文
    // 只会让页面出现重复内容，直接保留原文。
    if (isEssentiallySameText(record.sourceText, text, state.settings.targetLang)) {
      record.appliedText = readRecordText(record);
      return;
    }
    // 品牌名 / 导航词（Grok、Money 等）模型通常也原样返回；这种情况不要去隐藏原文
    // 再插入一个同样文字的节点，否则站点的排版和内联样式会丢失。
    const normalizedSource = normalizeComparableText(record.sourceText);
    const normalizedTranslation = normalizeComparableText(text);
    if (normalizedTranslation && normalizedTranslation === normalizedSource) {
      record.appliedText = readRecordText(record);
      return;
    }

    if (record.mode === "replace") {
      const applied =
        applyTextOnlyTranslation(record, text) || applyClassicReplacement(record, text);
      if (applied) {
        record.appliedText = readRecordText(record);
        return;
      }
      // 「仅译文」模式不能降级成双语：那会和原文一起出现两份内容。
      // 无法安全改写的区块（例如带链接的推文）保留原文，等 DOM 变化后再重试。
      record.appliedText = readRecordText(record);
      return;
    }

    const span = createTranslationElement();
    span.textContent = text;
    record.el.appendChild(span);
    record.translationEl = span;
  }

  function renderError(record, message) {
    clearLoading(record);
    if (record.translationEl && record.translationEl.parentNode) {
      record.translationEl.remove();
    }
    record.translationEl = null;
    // 自动探测的碎片失败时保持原文即可，不画红线也不插错误块。
    if (record.auto || record.attr) return;
    // 仅译文模式不插入元素，但需要留下可见痕迹，否则用户会以为扩展没工作。
    if (record.mode === "replace") {
      if (record.el && record.el.isConnected) {
        record.el.setAttribute(ERROR_ATTR, "1");
      }
      return;
    }
    if (!canRenderInlineStatus(record)) return;

    const span = createTranslationElement();
    span.classList.add("lit-error");

    const label = document.createElement("span");
    label.className = "lit-error-text";
    label.textContent = "翻译失败";
    label.title = message || "";

    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "lit-retry";
    retry.textContent = "重试";
    retry.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      retryRecord(record);
    });

    span.appendChild(label);
    span.appendChild(retry);
    record.el.appendChild(span);
    record.translationEl = span;
  }

  function completeRecord(record) {
    if (record.partTranslations.some((value) => typeof value !== "string" || !value)) {
      return;
    }
    const text = record.partTranslations.join(record.joinWith).trim();
    if (!text) {
      record.status = "error";
      record.error = "译文为空";
      renderError(record, record.error);
      return;
    }
    record.status = "done";
    record.queued = false;
    renderCompletedTranslation(record, text);
    refreshStatus();
  }

  // 命中缓存时译文可能 100ms 内就返回；直接替换会让用户完全看不到加载态。
  // 仅译文模式给扫光一个最短展示时间，然后把译文一次性写回原文位置。
  function renderCompletedTranslation(record, text) {
    const elapsed = record.loadingAt ? Date.now() - record.loadingAt : MIN_INLINE_LOADING_MS;
    const remaining = MIN_INLINE_LOADING_MS - elapsed;
    if (record.mode !== "replace" || !record.inlineLoading || remaining <= 0) {
      renderTranslation(record, text);
      return;
    }
    if (record.pendingRender) {
      clearTimeout(record.pendingRender);
      record.pendingRender = null;
    }
    const session = state.session;
    const seq = record.renderSeq || 0;
    record.pendingRender = setTimeout(() => {
      record.pendingRender = null;
      if (session !== state.session || record.status !== "done") return;
      if ((record.renderSeq || 0) !== seq) return;
      if (!record.el || !record.el.isConnected) {
        clearLoading(record);
        return;
      }
      renderTranslation(record, text);
    }, remaining);
  }

  // 收集页面的同步扫描结束后再统一 pump，否则第一个区块会立刻单独发请求，
  // batchSize / maxBatchChars 形同虚设，缓存命中率也会被拆批拖低。
  function schedulePump() {
    if (pumpTimer) return;
    pumpTimer = setTimeout(() => {
      pumpTimer = null;
      pump();
    }, 0);
  }

  function enqueueRecord(record) {
    if (record.status !== "pending" || record.queued) return;
    record.queued = true;
    renderLoading(record);
    record.parts.forEach((part, index) => {
      if (record.partTranslations[index] === null) {
        state.queue.push({ record, partIndex: index, text: part });
      }
    });
    schedulePump();
  }

  function retryRecord(record) {
    if (record.status === "done") return;
    record.partTranslations = new Array(record.parts.length).fill(null);
    record.status = "pending";
    record.queued = false;
    record.error = "";
    renderLoading(record);
    enqueueRecord(record);
  }

  function takeBatch() {
    const items = [];
    let chars = 0;

    while (state.queue.length) {
      const next = state.queue[0];
      if (!next) {
        state.queue.shift();
        continue;
      }
      const record = next.record;
      if (
        record.status === "done" ||
        record.status === "error" ||
        record.partTranslations[next.partIndex] !== null
      ) {
        state.queue.shift();
        continue;
      }

      if (
        items.length > 0 &&
        (items.length >= state.settings.batchSize ||
          chars + next.text.length > state.settings.maxBatchChars)
      ) {
        break;
      }

      items.push(state.queue.shift());
      chars += next.text.length;
    }

    return items;
  }

  async function withTimeout(promise, ms) {
    let timer = null;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("后台响应超时")), ms);
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function requestTranslations(texts, options = {}) {
    const glossary = filterGlossary(getGlossary(), texts);
    if (state.settings.advancedContextEnabled && !state.advancedContext) {
      state.advancedContext = buildAdvancedContext();
    }
    const advancedContext = state.settings.advancedContextEnabled ? state.advancedContext : null;
    const response = await withTimeout(
      chrome.runtime.sendMessage({
        type: "LIT_TRANSLATE_BATCH",
        texts,
        targetLang: state.settings.targetLang,
        pageContext: state.pageContext,
        advancedContext,
        contextKey: advancedContext?.contextKey || "",
        source: options.source || "page",
        forceTranslate: options.forceTranslate === true,
        site: location.hostname,
        glossary,
        settings: state.settings
      }),
      190000
    );
    if (!response) throw new Error("没有收到后台响应，请重试");
    return response;
  }

  function finishItem(item, translation, session) {
    if (session !== state.session) return;
    const record = item.record;
    record.partTranslations[item.partIndex] = translation;
    if (record.partTranslations.every((value) => typeof value === "string" && value)) {
      completeRecord(record);
    }
  }

  function failItem(item, message, session) {
    if (session !== state.session) return;
    const record = item.record;
    record.status = "error";
    record.queued = false;
    record.error = message || "翻译失败";
    renderError(record, record.error);
    refreshStatus();
  }

  async function retryItem(item, session, forceTranslate = false) {
    try {
      const response = await requestTranslations([item.text], {
        source: "page",
        forceTranslate
      });
      if (session !== state.session) return;
      const value = response.ok ? response.translations?.[0] || "" : "";
      const echoed =
        !!value && isUntranslatedEcho(item.text, value, state.settings.targetLang);
      if (value && !echoed) {
        finishItem(item, value, session);
      } else if (echoed && item.record.perNode) {
        finishItem(item, item.text, session);
      } else {
        failItem(
          item,
          echoed ? "模型没有翻译该内容" : response.error || "模型没有返回译文",
          session
        );
      }
    } catch (error) {
      failItem(item, errorMessage(error), session);
    }
  }

  async function processBatch(items, session) {
    const records = new Set(items.map((item) => item.record));
    for (const record of records) {
      if (record.status !== "error") {
        record.status = "loading";
        renderLoading(record);
      }
    }

    let response = null;
    try {
      response = await requestTranslations(items.map((item) => item.text), { source: "page" });
    } catch (error) {
      if (session === state.session) {
        items.forEach((item) => failItem(item, errorMessage(error), session));
      }
      return;
    }

    if (session !== state.session) return;

    if (!response.ok) {
      items.forEach((item) => failItem(item, response.error || "翻译请求失败", session));
      return;
    }

    const failures = new Set(Array.isArray(response.failures) ? response.failures : []);
    for (let i = 0; i < items.length; i += 1) {
      if (session !== state.session) return;
      const item = items[i];
      const value = response.translations?.[i] || "";
      const echoed =
        !!value && isUntranslatedEcho(item.text, value, state.settings.targetLang);
      if (value && !failures.has(i) && !echoed) {
        finishItem(item, value, session);
      } else if (echoed && item.record.perNode) {
        // 导航 / 按钮里的品牌词、版本号模型常常原样返回，这并不算失败；
        // 视为「保持原文」让区块正常收尾，避免控件上出现错误标记。
        finishItem(item, item.text, session);
      } else {
        await retryItem(item, session, echoed);
      }
    }
  }

  function pump() {
    const concurrency = Math.max(1, state.settings.concurrency);

    while (state.inFlight < concurrency && state.queue.length) {
      const batch = takeBatch();
      if (!batch.length) break;
      state.inFlight += 1;
      const session = state.session;
      processBatch(batch, session).finally(() => {
        if (session !== state.session) return;
        state.inFlight = Math.max(0, state.inFlight - 1);
        pump();
        refreshStatus();
      });
    }

    refreshStatus();
  }

  function currentSiteHost() {
    return normalizeSiteHost(location.hostname || location.href);
  }

  function autoTranslateEnabled() {
    return autoTranslateForSite(state.settings, currentSiteHost());
  }

  function getState() {
    const records = Array.from(state.records);
    return {
      ok: true,
      status: state.status,
      active: state.status !== "idle",
      total: records.length,
      translated: records.filter((record) => record.status === "done").length,
      failed: records.filter((record) => record.status === "error").length,
      pending: records.filter(
        (record) => record.status === "pending" || record.status === "loading"
      ).length,
      targetLang: state.settings.targetLang,
      model: state.settings.model,
      displayMode: state.settings.displayMode,
      lazyTranslate: state.settings.lazyTranslate,
      selectionTranslate: state.settings.selectionTranslate,
      autoTranslate: autoTranslateEnabled(),
      siteHost: currentSiteHost(),
      siteAutoTranslate: siteAutoTranslateSetting(state.settings, currentSiteHost()),
      siteRule: state.siteRule?.id || "",
      siteSelectors: state.siteConfig?.selectors?.length || 0,
      subtitle: !!document.querySelector("#lit-subtitle-overlay.lit-subtitle-visible")
    };
  }

  function notifyState() {
    if (notifyTimer) return;
    notifyTimer = setTimeout(() => {
      notifyTimer = null;
      try {
        chrome.runtime
          .sendMessage({ type: "LIT_STATE_CHANGED", state: getState() })
          .catch(() => {});
      } catch {
        // 扩展已重载时忽略
      }
    }, 120);
  }

  // X 等虚拟列表会直接卸载滚出屏幕的节点；这些 pending 记录永远不会
  // 进入视口，留着只会让弹窗一直显示「还有 N 条待翻译」。
  function pruneDetachedPendingRecords() {
    for (const record of state.records) {
      if (record.status !== "pending" || record.queued) continue;
      if (record.el && record.el.isConnected) continue;
      if (record.pendingRender) {
        clearTimeout(record.pendingRender);
        record.pendingRender = null;
      }
      state.records.delete(record);
    }
  }

  function refreshStatus() {
    pruneDetachedPendingRecords();
    const busy = state.queue.length > 0 || state.inFlight > 0;
    if (busy) {
      state.status = "translating";
    } else if (state.records.size > 0) {
      state.status = "done";
    } else {
      state.status = "idle";
    }
    notifyState();
  }

  function clearRetranslateTimer() {
    if (retranslateTimer) {
      clearTimeout(retranslateTimer);
      retranslateTimer = null;
    }
  }

  function scheduleRetranslate() {
    clearRetranslateTimer();
    retranslateTimer = setTimeout(() => {
      retranslateTimer = null;
      if (state.status !== "idle") translatePage(true);
    }, 400);
  }

  function ensureLazyObserver() {
    if (state.lazyObserver) return state.lazyObserver;
    state.lazyObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const record = state.recordByEl.get(entry.target);
          state.lazyObserver.unobserve(entry.target);
          if (record && record.status === "pending") enqueueRecord(record);
        }
      },
      { rootMargin: "500px 0px" }
    );
    return state.lazyObserver;
  }

  function observeRecord(record) {
    ensureLazyObserver().observe(record.el);
  }

  function isNearViewport(element) {
    const rect = element.getBoundingClientRect();
    return rect.bottom >= -800 && rect.top <= window.innerHeight + 800;
  }

  function syncExistingRecord(record, block) {
    if (record.attr) {
      const element = record.el;
      const current = element?.isConnected ? element.getAttribute(record.attr) || "" : "";
      if (current === record.appliedText) return 0;
      if (record.status !== "done" && current === record.sourceText) return 0;
      restoreAttributeBackup(record);
      resetRecord(record, block);
      if (state.settings.lazyTranslate) observeRecord(record);
      else enqueueRecord(record);
      return 1;
    }

    // 逐节点就地改写会把译文写回原文本节点，双语模式下 block.text 变成
    // 「原文 译文」；只要里面已经包含上一次的呈现结果就不算页面变化。
    if (record.perNode && record.status === "done") {
      const applied = normalizeComparableText(record.appliedText);
      if (applied && normalizeComparableText(block.text).includes(applied)) return 0;
    }

    if (record.mode === "replace") {
      if (record.status !== "done" && record.sourceText === block.text) return 0;
      if (record.status === "done") {
        const current = block.text;
        if (current === record.appliedText) return 0;
        // 仅译文模式下 block.text 是从已翻译的 DOM 重新拼出来的，
        // 行内代码/链接克隆带来的空格和标点差异不应触发重新翻译。
        if (
          record.appliedText &&
          normalizeComparableText(current) === normalizeComparableText(record.appliedText)
        ) {
          return 0;
        }
        if (current === record.sourceText) {
          if (isTextBackupIntact(record)) return 0;
          const text = record.partTranslations.join(record.joinWith).trim();
          if (text) {
            record.textNodes = Array.isArray(block.nodes) ? block.nodes.slice() : null;
            renderTranslation(record, text);
            return 0;
          }
        }
      }

      restoreTextBackup(record);
      resetRecord(record, block);
      if (state.settings.lazyTranslate) observeRecord(record);
      else enqueueRecord(record);
      return 1;
    }

    if (record.sourceText === block.text) return 0;
    if (record.status === "loading" || record.queued) return 0;

    resetRecord(record, block);
    if (state.settings.lazyTranslate) observeRecord(record);
    else enqueueRecord(record);
    return 1;
  }

  // 双语 / 仅译文的切换只改变 DOM 呈现，不重新请求模型。
  // 所有译文本就在 record.partTranslations 中，直接恢复原文再按新模式渲染。
  function applyDisplayMode() {
    const mode = state.settings.displayMode === "replace" ? "replace" : "below";
    let changed = false;

    for (const record of state.records) {
      if (record.mode === mode) continue;
      clearLoading(record);
      if (record.translationEl && record.translationEl.parentNode) {
        record.translationEl.remove();
      }
      record.translationEl = null;
      restoreTextBackup(record);
      record.mode = mode;

      if (
        record.status === "done" &&
        record.partTranslations.every((value) => typeof value === "string" && value)
      ) {
        const text = record.partTranslations.join(record.joinWith).trim();
        if (text) renderTranslation(record, text);
      } else if (record.status === "error") {
        renderError(record, record.error);
      } else if (record.status === "loading" || record.queued) {
        renderLoading(record);
      }
      changed = true;
    }

    if (changed) refreshStatus();
    return changed;
  }

  async function translatePage(force) {
    clearRetranslateTimer();
    if (force && state.status !== "idle") {
      await restore();
    }
    if (state.status === "translating") return;

    state.session += 1;
    state.status = "translating";
    state.queue = [];
    state.inFlight = 0;
    if (!state.siteConfig) refreshSiteRule();
    applySiteCss(state.siteConfig?.injectedCss || []);
    state.pageContext = buildPageContext();
    state.advancedContext = buildAdvancedContext();
    state.glossary = parseGlossary(state.settings.glossary);
    clearStaleMarks();
    const session = state.session;

    const blocks = collectBlocks();
    blocks.push(...collectPlaceholderBlocks());
    let added = 0;

    for (const block of blocks) {
      const existing = state.recordByEl.get(block.el);
      if (existing) {
        added += syncExistingRecord(existing, block);
        continue;
      }

      const record = createRecord(block);
      added += 1;
      if (state.settings.lazyTranslate) observeRecord(record);
      else enqueueRecord(record);
    }

    if (state.settings.lazyTranslate) {
      for (const record of state.records) {
        if (record.status === "pending" && isNearViewport(record.el)) {
          enqueueRecord(record);
        }
      }
    }

    maybeTranslateTitle(session);

    if (!added && !state.records.size) {
      state.status = "idle";
    }
    refreshStatus();
  }

  function scanNewBlocks() {
    if (state.status === "idle" && !autoTranslateEnabled()) return;
    const blocks = collectBlocks();
    blocks.push(...collectPlaceholderBlocks());
    let added = 0;

    for (const block of blocks) {
      const existing = state.recordByEl.get(block.el);
      if (existing) {
        added += syncExistingRecord(existing, block);
        continue;
      }

      const record = createRecord(block);
      added += 1;
      if (state.settings.lazyTranslate) observeRecord(record);
      else enqueueRecord(record);
    }

    if (added) refreshStatus();
  }

  async function restore() {
    clearRetranslateTimer();
    if (pumpTimer) {
      clearTimeout(pumpTimer);
      pumpTimer = null;
    }
    state.session += 1;
    state.muteScanUntil = Date.now() + 1500;
    state.queue = [];
    state.inFlight = 0;
    if (state.lazyObserver) {
      state.lazyObserver.disconnect();
      state.lazyObserver = null;
    }

    for (const record of state.records) {
      if (record.pendingRender) {
        clearTimeout(record.pendingRender);
        record.pendingRender = null;
      }
      clearLoading(record);
      if (record.translationEl && record.translationEl.parentNode) {
        record.translationEl.remove();
      }
      if (record.attr) restoreAttributeBackup(record);
      restoreTextBackup(record);
    }

    state.records.clear();
    state.recordByEl = new WeakMap();
    state.status = "idle";
    state.pageContext = "";
    state.advancedContext = null;
    state.glossary = [];
    clearStaleMarks();
    restoreDocumentTitle();
    applySiteCss([]);
    hideUi();
    notifyState();
  }

  function isOurNode(node) {
    if (!node) return false;
    if (node.nodeType === 3) return isOurNode(node.parentElement);
    if (node.nodeType !== 1) return false;
    if (node.matches?.(".lit-translation, .lit-ui-host")) return true;
    return !!node.closest?.(".lit-translation, .lit-ui-host");
  }

  function isOurMutation(mutation) {
    const target = mutation.target;
    if (mutation.type === "characterData") {
      const applied = state.appliedValueByNode.get(target);
      if (applied === null) return true;
      if (typeof applied === "string" && (target.nodeValue || "").trim() === applied.trim()) {
        return true;
      }
    }
    if (target.nodeType === 1 && target.closest?.(".lit-translation, .lit-ui-host")) return true;
    if (target.nodeType === 3 && target.parentElement?.closest(".lit-translation, .lit-ui-host")) {
      return true;
    }
    if (mutation.type === "childList") {
      const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
      if (nodes.length && nodes.every((node) => isOurNode(node))) return true;
    }
    return false;
  }

  function initMutationObserver() {
    if (!document.body) return;
    state.mutationObserver = new MutationObserver((mutations) => {
      let relevant = false;
      for (const mutation of mutations) {
        if (isOurMutation(mutation)) continue;
        relevant = true;
        break;
      }
      if (!relevant) return;
      if (state.status === "idle" && !autoTranslateEnabled()) return;
      if (scanTimer) return;
      scanTimer = setTimeout(() => {
        scanTimer = null;
        if (Date.now() < state.muteScanUntil) return;
        if (state.status !== "idle" || autoTranslateEnabled()) scanNewBlocks();
      }, 900);
    });
    state.mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function applyFontSize() {
    document.documentElement.style.setProperty("--lit-font-size", `${state.settings.fontSize}em`);
  }

  function applySiteCss(cssList) {
    const id = "lit-site-rule-style";
    let style = document.getElementById(id);
    const css = (cssList || []).filter(Boolean).join("\n").trim();
    if (!css) {
      if (style) style.remove();
      return;
    }
    if (!style) {
      style = document.createElement("style");
      style.id = id;
      style.setAttribute("data-lit-site-rule", "1");
      (document.head || document.documentElement).appendChild(style);
    }
    if (style.textContent !== css) style.textContent = css;
  }

  function refreshSiteRule() {
    let rule = null;
    try {
      rule = matchSiteRule(location.href);
    } catch {
      rule = null;
    }
    state.siteRule = rule;
    state.siteConfig = effectiveSiteRule(rule);
    applySiteCss(state.siteConfig?.injectedCss || []);
    return state.siteConfig;
  }

  function updateExcludeDefaultFlag() {
    state.settingsExcludeIsDefault =
      String(state.settings.excludeSelectors || "").trim() ===
      String(DEFAULT_SETTINGS.excludeSelectors || "").trim();
  }

  function maybeTranslateTitle(session) {
    if (!state.siteRule?.isTranslateTitle) return;
    const original = (document.title || "").trim();
    if (!original || original.length < 2) return;
    if (looksLikeTargetLanguage(original, state.settings.targetLang)) return;
    if (state.titleBackup === null) state.titleBackup = original;

    requestTranslations([original], { source: "title" })
      .then((response) => {
        if (session !== state.session) return;
        const value = response?.ok ? response.translations?.[0] || "" : "";
        if (!value) return;
        if ((document.title || "").trim() !== original) return;
        state.titleTranslation = value;
        document.title = value;
      })
      .catch(() => {});
  }

  function restoreDocumentTitle() {
    if (
      state.titleBackup &&
      state.titleTranslation &&
      (document.title || "").trim() === state.titleTranslation.trim()
    ) {
      document.title = state.titleBackup;
    }
    state.titleBackup = null;
    state.titleTranslation = "";
  }

  function currentUrlKey() {
    return `${location.origin}${location.pathname}${location.search}`;
  }

  function checkUrlChange() {
    const key = currentUrlKey();
    if (key === state.lastHref) return;
    state.lastHref = key;

    const wasActive = state.status !== "idle" || state.records.size > 0;
    refreshSiteRule();
    if (!wasActive && !autoTranslateEnabled()) return;

    if (wasActive) restore();
    const delay = Math.max(200, Number(state.siteRule?.urlChangeDelay) || 800);
    if (state.urlTranslateTimer) clearTimeout(state.urlTranslateTimer);
    state.urlTranslateTimer = setTimeout(() => {
      state.urlTranslateTimer = null;
      if (state.status === "idle") translatePage(false);
    }, delay);
  }

  function initUrlWatcher() {
    state.lastHref = currentUrlKey();
    if (state.urlTimer) clearInterval(state.urlTimer);
    state.urlTimer = setInterval(checkUrlChange, 800);
    window.addEventListener("popstate", checkUrlChange);
  }

  function ensureUiHost() {
    if (ui.host && ui.host.isConnected) return ui.host;

    const host = document.createElement("div");
    host.className = "lit-ui-host";
    host.setAttribute("data-lit-ui", "");
    host.style.cssText =
      "all: initial; position: fixed !important; display: none; " +
      "z-index: 2147483647 !important; pointer-events: auto !important;";

    const shadow = host.attachShadow({ mode: "open" });
    let styled = false;
    try {
      if (typeof CSSStyleSheet !== "undefined") {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(UI_CSS);
        shadow.adoptedStyleSheets = [sheet];
        styled = true;
      }
    } catch {
      styled = false;
    }
    if (!styled) {
      const style = document.createElement("style");
      style.textContent = UI_CSS;
      shadow.appendChild(style);
    }

    const wrap = document.createElement("div");
    wrap.className = "wrap";
    shadow.appendChild(wrap);

    document.documentElement.appendChild(host);
    ui.host = host;
    ui.shadow = shadow;
    ui.wrap = wrap;
    return host;
  }

  function hideUi() {
    ui.token += 1;
    if (ui.host) ui.host.style.display = "none";
    ui.mode = null;
    ui.text = "";
    ui.translation = "";
    if (ui.wrap) ui.wrap.textContent = "";
  }

  function positionButton(rect) {
    const host = ui.host;
    const width = 48;
    const height = 34;
    let left = rect.left + rect.width / 2 - width / 2;
    let top = rect.bottom + 8;
    left = clamp(left, 8, window.innerWidth - width - 8);
    if (top + height > window.innerHeight - 8) {
      top = rect.top - height - 8;
    }
    top = clamp(top, 8, window.innerHeight - height - 8);
    host.style.width = "auto";
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
  }

  function positionPanel(rect) {
    const host = ui.host;
    const panel = ui.wrap.querySelector(".panel");
    const width = Math.min(440, window.innerWidth - 24);
    host.style.width = `${width}px`;
    let left = rect.left;
    left = clamp(left, 12, window.innerWidth - width - 12);
    host.style.left = `${left}px`;

    const height = panel ? panel.offsetHeight : 220;
    let top = rect.bottom + 10;
    if (top + height > window.innerHeight - 12) {
      top = rect.top - height - 10;
    }
    top = clamp(top, 12, Math.max(12, window.innerHeight - height - 12));
    host.style.top = `${top}px`;
  }

  function showSelectionButton(rect, text) {
    const host = ensureUiHost();
    ui.mode = "button";
    ui.text = text;
    ui.rect = rect;
    ui.translation = "";
    ui.wrap.textContent = "";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn";
    button.textContent = "译";
    button.title = "翻译选中内容";
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const current = ui.text;
      const currentRect = ui.rect;
      hideUi();
      translateSelection(current, currentRect);
    });

    ui.wrap.appendChild(button);
    host.style.display = "block";
    positionButton(rect);
  }

  function createPanelLoading() {
    const box = document.createElement("div");
    box.setAttribute("role", "status");
    box.setAttribute("aria-label", "翻译中");
    if (!state.settings.showLoading) {
      box.className = "panel-loading-quiet";
      box.textContent = "翻译中…";
      return box;
    }

    box.className = "panel-loading";
    const head = document.createElement("div");
    head.className = "panel-loading-head";
    const spinner = document.createElement("span");
    spinner.className = "panel-loading-spinner";
    spinner.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "panel-loading-text";
    label.textContent = "翻译中";
    head.append(spinner, label);

    const skeleton = document.createElement("div");
    skeleton.className = "skeleton";
    for (let index = 0; index < 3; index += 1) {
      skeleton.appendChild(document.createElement("span"));
    }
    box.append(head, skeleton);
    return box;
  }

  function showSelectionPanel(rect, text) {
    const host = ensureUiHost();
    ui.mode = "panel";
    ui.text = text;
    ui.rect = rect;
    ui.translation = "";
    ui.token += 1;
    const token = ui.token;

    ui.wrap.textContent = "";
    const panel = document.createElement("div");
    panel.className = "panel";

    const head = document.createElement("div");
    head.className = "head";
    const title = document.createElement("span");
    title.className = "title";
    title.textContent = "译文";
    const lang = document.createElement("span");
    lang.className = "lang";
    lang.textContent = languageLabel(state.settings.targetLang);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "close";
    close.textContent = "×";
    close.title = "关闭";
    close.addEventListener("click", (event) => {
      event.preventDefault();
      hideUi();
    });
    head.append(title, lang, close);

    const body = document.createElement("div");
    body.className = "body";
    body.appendChild(createPanelLoading());

    const foot = document.createElement("div");
    foot.className = "foot";
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = "本地模型";
    const actions = document.createElement("span");
    actions.className = "actions";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "ghost copy";
    copy.textContent = "复制";
    copy.disabled = true;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "ghost retry";
    retry.textContent = "重试";
    actions.append(copy, retry);
    foot.append(hint, actions);

    panel.append(head, body, foot);
    ui.wrap.appendChild(panel);
    host.style.display = "block";
    positionPanel(rect);

    copy.addEventListener("click", async (event) => {
      event.preventDefault();
      if (!ui.translation) return;
      const ok = await copyToClipboard(ui.translation);
      copy.textContent = ok ? "已复制" : "复制失败";
      if (ok) {
        setTimeout(() => {
          copy.textContent = "复制";
        }, 1200);
      }
    });

    retry.addEventListener("click", (event) => {
      event.preventDefault();
      const current = ui.text;
      const currentRect = ui.rect;
      translateSelection(current, currentRect);
    });

    return { token, body, copy, panel };
  }

  function renderPanelLoading() {
    const body = ui.wrap.querySelector(".body");
    if (!body) return;
    body.textContent = "";
    body.appendChild(createPanelLoading());
    const copy = ui.wrap.querySelector(".copy");
    if (copy) copy.disabled = true;
  }

  function renderPanelText(text) {
    const body = ui.wrap.querySelector(".body");
    if (!body) return;
    const div = document.createElement("div");
    div.className = "text";
    div.dir = "auto";
    div.textContent = text;
    body.textContent = "";
    body.appendChild(div);
    const copy = ui.wrap.querySelector(".copy");
    if (copy) {
      copy.disabled = false;
      copy.textContent = "复制";
    }
    positionPanel(ui.rect);
  }

  function renderPanelError(message) {
    const body = ui.wrap.querySelector(".body");
    if (!body) return;
    const div = document.createElement("div");
    div.className = "error";
    div.textContent = message || "翻译失败，请点击重试";
    body.textContent = "";
    body.appendChild(div);
    const copy = ui.wrap.querySelector(".copy");
    if (copy) copy.disabled = true;
    positionPanel(ui.rect);
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // 回退到 execCommand
    }
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async function translateSelection(text, rect) {
    const value = String(text || "").trim();
    if (!value) return;

    const view = showSelectionPanel(rect, value);
    const token = view.token;

    if (!state.pageContext) state.pageContext = buildPageContext();
    if (state.settings.advancedContextEnabled && !state.advancedContext) {
      state.advancedContext = buildAdvancedContext();
    }
    if (!state.glossary.length) state.glossary = parseGlossary(state.settings.glossary);

    try {
      const response = await requestTranslations([value], { source: "selection" });
      if (ui.token !== token || ui.mode !== "panel") return;

      const translation = response?.ok ? response.translations?.[0] || "" : "";
      if (translation) {
        ui.translation = translation;
        renderPanelText(translation);
      } else {
        renderPanelError(response?.error || "模型没有返回译文，请重试");
      }
    } catch (error) {
      if (ui.token !== token || ui.mode !== "panel") return;
      renderPanelError(errorMessage(error));
    }
  }

  function handleSelectionMouseUp(event) {
    if (event.button !== 0) return;
    if (ui.host && event.composedPath().includes(ui.host)) return;

    setTimeout(() => {
      if (ui.host && event.composedPath().includes(ui.host)) return;

      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        if (ui.mode === "button") hideUi();
        return;
      }

      const text = selection.toString().trim();
      if (!text || text.length > 5000) return;
      if (!/\p{L}/u.test(text)) return;
      if (state.settings.selectionTranslate === "off") return;

      const range = selection.getRangeAt(0);
      const container = range.commonAncestorContainer;
      const element =
        container.nodeType === 1 ? container : container.parentElement || null;
      if (element && element.closest(".lit-ui-host")) return;

      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) return;

      if (state.settings.selectionTranslate === "auto") {
        translateSelection(text, rect);
      } else {
        showSelectionButton(rect, text);
      }
    }, 20);
  }

  function initSelection() {
    document.addEventListener("mouseup", handleSelectionMouseUp);

    document.addEventListener(
      "mousedown",
      (event) => {
        if (!ui.host || !ui.mode) return;
        if (event.composedPath().includes(ui.host)) return;
        hideUi();
      },
      true
    );

    document.addEventListener("selectionchange", () => {
      if (ui.mode !== "button") return;
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) hideUi();
    });

    window.addEventListener(
      "scroll",
      () => {
        if (ui.mode === "button") hideUi();
      },
      { passive: true }
    );

    window.addEventListener("resize", () => {
      if (ui.mode === "panel" && ui.rect) positionPanel(ui.rect);
    });

    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && ui.mode) hideUi();
    });
  }

  async function loadSettings() {
    try {
      const stored = await chrome.storage.local.get(SETTINGS_KEY);
      state.settings = normalizeSettings(stored[SETTINGS_KEY]);
    } catch {
      state.settings = normalizeSettings(cloneDefaults());
    }
    updateExcludeDefaultFlag();
  }

  function initMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      const type = message?.type;
      if (!type) return false;

      if (type === "LIT_GET_STATE") {
        // 弹窗只关心顶层页面，避免 iframe 抢答
        if (window === window.top) sendResponse(getState());
        return false;
      }

      if (type === "LIT_TOGGLE") {
        sendResponse({ ok: true });
        if (state.status === "idle") translatePage(false);
        else restore();
        return false;
      }

      if (type === "LIT_TRANSLATE_PAGE") {
        sendResponse({ ok: true });
        if (message.settings) {
          state.settings = normalizeSettings(message.settings);
          updateExcludeDefaultFlag();
          applyFontSize();
        }
        refreshSiteRule();
        translatePage(true);
        return false;
      }

      if (type === "LIT_RESTORE") {
        sendResponse({ ok: true });
        restore();
        return false;
      }

      if (type === "LIT_SET_TARGET_LANG") {
        const lang = String(message.targetLang || "").trim();
        sendResponse({ ok: true });
        if (message.settings) {
          state.settings = normalizeSettings(message.settings);
          updateExcludeDefaultFlag();
          applyFontSize();
        }
        if (lang && lang !== state.settings.targetLang) {
          state.settings.targetLang = lang;
        }
        if (lang && state.status !== "idle") {
          restore().then(() => translatePage(false));
        }
        return false;
      }

      if (type === "LIT_TRANSLATE_SELECTION") {
        sendResponse({ ok: true });
        const selection = window.getSelection();
        let rect = null;
        if (selection && !selection.isCollapsed && selection.rangeCount) {
          rect = selection.getRangeAt(0).getBoundingClientRect();
        }
        if (!rect || (rect.width === 0 && rect.height === 0)) {
          const width = Math.min(440, window.innerWidth - 24);
          rect = {
            left: (window.innerWidth - width) / 2,
            top: Math.max(80, window.innerHeight * 0.2),
            right: (window.innerWidth + width) / 2,
            bottom: Math.max(80, window.innerHeight * 0.2),
            width,
            height: 0
          };
        }
        const text = String(message.text || selection?.toString() || "").trim();
        translateSelection(text, rect);
        return false;
      }

      if (type === "LIT_SETTINGS_CHANGED") {
        const previousTarget = state.settings.targetLang;
        const previousMode = state.settings.displayMode;
        const previousLoading = state.settings.showLoading;
        const previousAutoTranslate = autoTranslateEnabled();
        const previousContext = [
          state.settings.pageContextEnabled,
          state.settings.contextExcerptLength,
          state.settings.advancedContextEnabled,
          state.settings.advancedContextScope
        ].join("|");
        state.settings = normalizeSettings(message.settings || state.settings);
        updateExcludeDefaultFlag();
        applyFontSize();
        const nextContext = [
          state.settings.pageContextEnabled,
          state.settings.contextExcerptLength,
          state.settings.advancedContextEnabled,
          state.settings.advancedContextScope
        ].join("|");
        if (previousContext !== nextContext) {
          state.pageContext = "";
          state.advancedContext = null;
        }
        if (previousLoading !== state.settings.showLoading) {
          syncLoadingVisibility();
        }
        // 只切换显示方式时复用已有译文，只重排 DOM，不发起任何翻译请求。
        if (previousMode !== state.settings.displayMode) {
          applyDisplayMode();
        }
        if (previousTarget !== state.settings.targetLang) {
          scheduleRetranslate();
        }
        // 用户刚把当前站点/全局自动翻译打开时，立即补一次翻译，不必手动刷新。
        if (!previousAutoTranslate && autoTranslateEnabled() && state.status === "idle" && isSupportedPage()) {
          setTimeout(() => {
            if (state.status === "idle" && autoTranslateEnabled()) translatePage(false);
          }, 350);
        }
        return false;
      }

      return false;
    });
  }

  function isSupportedPage() {
    return /^(https?|file):$/.test(location.protocol);
  }

  async function init() {
    await loadSettings();
    applyFontSize();
    refreshSiteRule();
    initUrlWatcher();
    initMutationObserver();
    state.initDone = true;

    if (autoTranslateEnabled() && isSupportedPage()) {
      setTimeout(() => {
        if (state.status === "idle") translatePage(false);
      }, 900);
    }
  }

  initMessageListener();
  initSelection();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      init().catch(() => {});
    });
  } else {
    init().catch(() => {});
  }
})();
