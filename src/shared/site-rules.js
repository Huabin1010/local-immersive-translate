(function () {
  const RULES = Array.isArray(globalThis.LIT_SITE_RULES) ? globalThis.LIT_SITE_RULES : [];

  // 参考扩展 generalRule 的全局默认值（站点规则未覆盖时使用）
  const DEFAULT_EXCLUDE_TAGS = [
    "TITLE", "LINK", "SCRIPT", "STYLE", "TEXTAREA", "SVG", "G", "NOSCRIPT", "BASE",
    "PRE", "KBD", "WBR", "RT", "RP", "META", "MATH", "TTS-SENTENCE", "AIO-CODE",
    "RELIN-TARGET", "DATETIME"
  ];
  const DEFAULT_INLINE_SELECTORS = [
    "p a span",
    "article a span",
    "p > span a span",
    'a[data-testid="Link"] span',
    ".MathJax_Preview",
    ".MathJax",
    "math",
    ".highlighter--highlighted",
    ".rw-highlight",
    "ruby *",
    "p button"
  ];
  const DEFAULT_STAY_ORIGINAL_SELECTORS = [
    "span.katex", ".math-block", ".MathJax_Preview", ".MathJax_Display",
    ".math-container", ".MathJax", ".MathJax_SVG", "math-renderer",
    '[aria-labelledby^="MathJax-SVG"]', ".mwe-math-element", "em[translate=no]",
    "code[translate=no]", "a[translate=no]", "b[translate=no]", "span.math.inline",
    "span.math.display", ".ltx_Math", ".mathjax-block", ".MathJax_CHTML", "kbd",
    "span.pretex-inline", "span.math-inline", ".reference-citations", ".code",
    "[data-test='json-editor']", ".jp-CodeMirrorEditor", "cds-code-snippet",
    ".interactive-markdown__code", "span.variable[translate=no]", "#ace-editor",
    "table.processedcode"
  ];

  // 新版 X 不再使用 tweetText / css-* 这些旧类名。主帖用 text-lead，回复用 text-body；
  // 部分短回复没有 whitespace-pre-wrap，也可能使用 dir=ltr 或缺少 lang。
  // 作者名/用户名分别是 font-semibold / text-secondary，因此正文选择器都带上
  // text-primary 且排除 font-semibold，避免把用户信息一起翻译。
  const TWITTER_MODERN_SELECTORS = [
    "article div[dir='auto'].text-body.text-primary.whitespace-pre-wrap",
    "main div[dir='auto'].text-body.text-primary.whitespace-pre-wrap",
    "article div[dir='auto'].text-body.text-primary:not(.font-semibold):not(.font-bold)",
    "article div[dir='ltr'].text-body.text-primary:not(.font-semibold):not(.font-bold)",
    "article div[dir='auto'].text-lead.text-primary:not(.font-semibold):not(.font-bold)",
    "article div[dir='ltr'].text-lead.text-primary:not(.font-semibold):not(.font-bold)",
    // 兜底：正文一定带 lang，作者名通常不带；font-semibold / font-bold 仍用于排除引用卡作者。
    "article div[dir][lang]:not(.font-semibold):not(.font-bold)",
    // 广告推文的文案有时挂在 article 之外的 cellInnerDiv 里。
    "[data-testid='cellInnerDiv'] div[dir='auto'].text-body.text-primary:not(.font-semibold):not(.font-bold)",
    "article div[dir='auto'][class*='font-article']",
    // 引用推文（quote tweet）经常会带 line-clamp 或省略 whitespace-pre-wrap，
    // 上面的通用选择器会漏掉；这里用引用卡的结构和 lang 精确定位正文。
    "div[data-slot='embedded-tweet-frame'] article > div > div > div[dir]",
    "div[data-slot='embedded-tweet-frame'] div[dir='auto'][lang]",
    "div[data-slot='embedded-tweet-frame'] div[dir='auto'].text-body.font-normal.text-primary",
    // 有些引用卡渲染时没有 data-slot / whitespace-pre-wrap，只能靠嵌套 article 的结构识别。
    // 正文是 font-normal + text-primary，作者名是 font-semibold，不会误伤作者信息。
    "article article div[dir='auto'].font-normal.text-primary",
    "article article div[dir='auto'][lang]",
    "div[data-slot='embedded-tweet-frame'] [lang]"
  ];
  const TWITTER_DISABLED_SELECTORS = new Set([
    "[role=dialog]",
    "[style*='-webkit-line-clamp']"
  ]);
  const TWITTER_EXTRA_EXCLUDE_SELECTORS = [
    "[data-testid='swipe-to-dismiss']",
    "[data-testid='tweetPhoto']",
    "[aria-label='Image']"
  ];

  // GitHub 的 README / Issue 正文都挂在 .markdown-body 下。参考配置把整个
  // markdown 容器当成一个区块，正文里只要出现代码就会整段放弃翻译。
  // 这里改为按段落 / 列表项 / 标题切分，代码块保持原样，正文逐段翻译。
  const GITHUB_MARKDOWN_BLOCK_SELECTORS = [
    ".markdown-body p",
    ".markdown-body h1",
    ".markdown-body h2",
    ".markdown-body h3",
    ".markdown-body h4",
    ".markdown-body h5",
    ".markdown-body h6",
    ".markdown-body li",
    ".markdown-body blockquote",
    ".markdown-body td",
    ".markdown-body th",
    ".markdown-body dt",
    ".markdown-body dd",
    ".markdown-body summary"
  ];
  const GITHUB_DISABLED_SELECTORS = new Set([".markdown-body"]);
  const GITHUB_DISABLED_EXCLUDES = new Set([".markdown-body h3"]);
  // 仓库侧栏 About 的描述类名是 CSS Module 哈希，只保留前缀比较稳定。
  const GITHUB_EXTRA_SELECTORS = [
    "[class*='SidebarAbout-module'][class*='_description']",
    "[class*='SidebarSection-module'] p"
  ];
  // GitHub 的星标 / 列表等下拉菜单挂在 dialog-helper 里，弹层关闭时内容仍是
  // 「模板」状态。整块翻译会把译文节点插进弹层容器，把一个隐藏模板撑成一列
  // 竖排文字（页面上表现为右侧多出一列乱码）。这些子树一律不碰。
  const GITHUB_POPOVER_EXCLUDE_SELECTORS = [
    "dialog-helper",
    "select-panel",
    ".js-user-list-menu",
    "[class*='SelectPanel-module']",
    // 编辑资料表单的隐藏模板（waiting-form 的兜底内容）也不翻译，
    // 避免往模板里插入译文节点，弹窗打开时出现多余内容。
    "waiting-form"
  ];

  const patternCache = new Map();
  const compiledCache = new WeakMap();
  const effectiveCache = new WeakMap();

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function globToRegExp(pattern) {
    let source = "^";
    for (const char of pattern) {
      source += char === "*" ? "[\\s\\S]*" : escapeRegExp(char);
    }
    source += "$";
    return new RegExp(source, "i");
  }

  function compilePattern(pattern) {
    const raw = String(pattern || "").trim();
    if (!raw) return null;
    const cached = patternCache.get(raw);
    if (cached) return cached;

    let mode = "host";
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) || raw.startsWith("*://")) {
      mode = "url";
    } else if (raw.includes("/")) {
      mode = "hostpath";
    }
    const compiled = {
      raw,
      mode,
      regexp: globToRegExp(raw),
      specificity: raw.replace(/\*/g, "").length
    };
    patternCache.set(raw, compiled);
    return compiled;
  }

  function compileRule(rule) {
    const cached = compiledCache.get(rule);
    if (cached) return cached;
    const compiled = {
      rule,
      matches: (rule.matches || []).map(compilePattern).filter(Boolean),
      excludes: (rule.excludeMatches || []).map(compilePattern).filter(Boolean),
      specificity: 0
    };
    compiled.specificity = compiled.matches.reduce(
      (max, pattern) => Math.max(max, pattern.specificity),
      0
    );
    compiledCache.set(rule, compiled);
    return compiled;
  }

  const sortedRules = RULES.map(compileRule).sort((a, b) => b.specificity - a.specificity);

  function patternTarget(pattern, url) {
    const hasPortPattern = /:\d+(?:\/|$)/.test(pattern.raw);
    const host = hasPortPattern ? url.host : url.hostname;
    if (pattern.mode === "url") {
      return `${url.protocol}//${host}${url.pathname}${url.search}`;
    }
    if (pattern.mode === "hostpath") {
      return `${host}${url.pathname}${url.search}`;
    }
    return url.hostname;
  }

  function patternMatches(pattern, url) {
    return pattern.regexp.test(patternTarget(pattern, url));
  }

  function selectorAvailable(selectorMatches, root) {
    if (!selectorMatches || !selectorMatches.length || !root?.querySelector) return true;
    for (const selector of selectorMatches) {
      try {
        if (root.querySelector(selector)) return true;
      } catch {
        // 忽略参考配置里浏览器不支持的复杂选择器
      }
    }
    return false;
  }

  function matchSiteRule(href, options = {}) {
    let url;
    try {
      url = new URL(href || (globalThis.location && globalThis.location.href) || "");
    } catch {
      return null;
    }
    const root = options.document || (typeof document !== "undefined" ? document : null);

    for (const compiled of sortedRules) {
      if (!compiled.matches.some((pattern) => patternMatches(pattern, url))) continue;
      if (compiled.excludes.some((pattern) => patternMatches(pattern, url))) continue;
      if (!selectorAvailable(compiled.rule.selectorMatches, root)) continue;
      return compiled.rule;
    }
    return null;
  }

  function uniqueList(values) {
    const seen = new Set();
    const out = [];
    for (const value of values || []) {
      const text = String(value || "").trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push(text);
    }
    return out;
  }

  function firstNumber(...values) {
    for (const value of values) {
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    return null;
  }

  function referenceCssToLocal(css) {
    return String(css || "")
      .replace(/\.immersive-translate-target-wrapper\b/g, ".lit-translation")
      .replace(/#immersive-translate-caption-window\b/g, "#lit-subtitle-overlay")
      .replace(/\.imt-caption-window\b/g, "#lit-subtitle-overlay")
      .replace(/\.imt-caption-container\b/g, "#lit-subtitle-overlay");
  }

  function effectiveSiteRule(rule) {
    if (!rule) return null;
    const cached = effectiveCache.get(rule);
    if (cached) return cached;

    let selectors = uniqueList(rule.selectors);
    const extraBlockSelectors = uniqueList(rule.extraBlockSelectors);
    const inlineSelectors = uniqueList([
      ...DEFAULT_INLINE_SELECTORS,
      ...(rule.inlineSelectors || [])
    ]);
    const excludeTags = (rule.excludeTags || DEFAULT_EXCLUDE_TAGS)
      .map((tag) => String(tag || "").trim().toLowerCase())
      .filter(Boolean);
    let excludeSelectors = uniqueList([
      ...(rule.excludeSelectors || []),
      ...excludeTags
    ]);
    const stayOriginalSelectors = uniqueList([
      ...DEFAULT_STAY_ORIGINAL_SELECTORS,
      ...(rule.stayOriginalSelectors || [])
    ]);
    const injectedCss = (rule.injectedCss || []).map(referenceCssToLocal);

    if (rule.id === "twitter") {
      // [role=dialog] 会把图片查看器 / 整条长推文当成一个翻译块，loading 就会追加到弹窗底部。
      // 新版 X 的正文有独立的 dir=auto 容器，无需再用弹窗兜底。
      selectors = selectors.filter(
        (selector) => !TWITTER_DISABLED_SELECTORS.has(selector.replace(/\s+/g, ""))
      );
      selectors = uniqueList([...TWITTER_MODERN_SELECTORS, ...selectors]);
      excludeSelectors = uniqueList([
        ...excludeSelectors,
        ...TWITTER_EXTRA_EXCLUDE_SELECTORS
      ]);
    }

    if (rule.id === "github") {
      selectors = selectors.filter((selector) => !GITHUB_DISABLED_SELECTORS.has(selector));
      selectors = uniqueList([
        ...GITHUB_MARKDOWN_BLOCK_SELECTORS,
        ...GITHUB_EXTRA_SELECTORS,
        ...selectors
      ]);
      excludeSelectors = uniqueList([
        ...GITHUB_POPOVER_EXCLUDE_SELECTORS,
        ...excludeSelectors.filter((selector) => !GITHUB_DISABLED_EXCLUDES.has(selector))
      ]);
    }

    const effective = {
      rule,
      id: rule.id,
      selectors,
      extraBlockSelectors,
      inlineSelectors,
      excludeSelectors,
      stayOriginalSelectors,
      injectedCss,
      minTextCount: firstNumber(rule.blockMinTextCount, rule.paragraphMinTextCount),
      minWordCount: firstNumber(rule.blockMinWordCount, rule.paragraphMinWordCount),
      hasBlockSelectors: selectors.length > 0,
      // 显式选择器之外，再把规则没覆盖到的界面文字按「最小文本容器」自动分块，
      // 像沉浸式翻译一样兜住导航、按钮、元信息等零散文案。
      autoDetect: rule.autoDetect === true || rule.id === "github",
      subtitleRule: rule.subtitleRule || null
    };
    effectiveCache.set(rule, effective);
    return effective;
  }

  function safeMatches(element, selector) {
    if (!element || element.nodeType !== 1 || !selector) return false;
    try {
      return element.matches(selector);
    } catch {
      return false;
    }
  }

  function safeClosest(element, selector) {
    if (!element || element.nodeType !== 1 || !selector) return false;
    try {
      return element.closest(selector);
    } catch {
      return null;
    }
  }

  function safeQuerySelector(root, selectors) {
    if (!root || !root.querySelector) return null;
    for (const selector of selectors || []) {
      try {
        const found = root.querySelector(selector);
        if (found) return found;
      } catch {
        // 忽略无效选择器
      }
    }
    return null;
  }

  globalThis.LIT = Object.assign(globalThis.LIT || {}, {
    SITE_RULES: RULES,
    DEFAULT_SITE_EXCLUDE_TAGS: DEFAULT_EXCLUDE_TAGS,
    DEFAULT_SITE_INLINE_SELECTORS: DEFAULT_INLINE_SELECTORS,
    DEFAULT_SITE_STAY_ORIGINAL_SELECTORS: DEFAULT_STAY_ORIGINAL_SELECTORS,
    matchSiteRule,
    effectiveSiteRule,
    siteRuleMatchesSelector: safeMatches,
    siteRuleClosest: safeClosest,
    siteRuleQuerySelector: safeQuerySelector
  });
})();
