(function () {
  if (globalThis.__LIT_SUBTITLE_LOADED__) return;
  globalThis.__LIT_SUBTITLE_LOADED__ = true;

  const {
    SETTINGS_KEY,
    normalizeSettings,
    cloneDefaults,
    filterGlossary,
    parseGlossary
  } = globalThis.LIT;
  const Parser = globalThis.LIT_TIMEDTEXT;
  const HOST = String(location.hostname || "").toLowerCase();
  const IS_X_SITE =
    HOST === "x.com" ||
    HOST.endsWith(".x.com") ||
    HOST === "twitter.com" ||
    HOST.endsWith(".twitter.com");

  const AMBIENT_REGEX = "\\s*\\[[^\\]]*\\]\\s*|\\s*>>\\s*";
  const CUE_FRESH_MS = 2 * 60 * 60 * 1000;
  const CACHE_LIMIT = 800;

  const state = {
    settings: cloneDefaults(),
    active: false,
    player: null,
    video: null,
    overlay: null,
    originalEl: null,
    translationEl: null,
    observer: null,
    updateTimer: null,
    tickTimer: null,
    urlTimer: null,
    lastUrl: "",
    cues: [],
    cuesAt: 0,
    currentMode: "",
    currentSource: "",
    currentTranslation: "",
    domText: "",
    failed: new Set(),
    cache: new Map(),
    queue: [],
    inFlight: 0,
    session: 0,
    prefetching: false,
    nativeHidden: false,
    xSubtitleRule: null
  };

  function errorMessage(error) {
    return String(error?.message || error || "翻译失败");
  }

  function looksLikeTargetLanguage(text, targetLang) {
    const compact = String(text || "").replace(/\s/g, "");
    if (!compact) return false;
    const total = compact.length;
    const kana = (text.match(/[\u3040-\u30ff]/g) || []).length;
    const hangul = (text.match(/[\uac00-\ud7af]/g) || []).length;
    const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
    if (/^zh/i.test(targetLang)) {
      return cjk / total >= 0.55 && kana / total < 0.02 && hangul / total < 0.02;
    }
    if (/^ja/i.test(targetLang)) {
      return kana / total >= 0.02 || (kana > 0 && cjk / total >= 0.5);
    }
    if (/^ko/i.test(targetLang)) return hangul / total >= 0.3;
    return false;
  }

  function cleanSubtitle(text) {
    let value = String(text || "");
    try {
      value = Parser?.cleanCueText
        ? Parser.cleanCueText(value, AMBIENT_REGEX)
        : value.replace(/\s*\[[^\]]*\]\s*|\s*>>\s*/g, " ").trim();
    } catch {
      value = value.trim();
    }
    return value;
  }

  function cacheKey(text) {
    return `${state.settings.targetLang}\n${text}`;
  }

  function cacheGet(text) {
    const value = state.cache.get(cacheKey(text));
    return typeof value === "string" ? value : "";
  }

  function usableTranslation(text, value) {
    if (!value) return "";
    return value === text ? "" : value;
  }

  function cacheSet(text, value) {
    if (!value) return;
    const key = cacheKey(text);
    state.cache.delete(key);
    state.cache.set(key, value);
    while (state.cache.size > CACHE_LIMIT) {
      const first = state.cache.keys().next().value;
      state.cache.delete(first);
    }
  }

  function getOverlayStyle() {
    let style = document.getElementById("lit-subtitle-style");
    if (style) return style;
    style = document.createElement("style");
    style.id = "lit-subtitle-style";
    style.textContent = `
      #lit-subtitle-overlay {
        position: absolute !important;
        left: 50% !important;
        bottom: 64px !important;
        transform: translateX(-50%) !important;
        display: none;
        flex-direction: column;
        align-items: center;
        gap: 0.16em;
        width: max-content;
        max-width: 88%;
        padding: 0.22em 0.7em 0.28em;
        border-radius: 8px;
        background: rgba(8, 8, 8, 0.58);
        color: #fff;
        font-family: "YouTube Sans", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: clamp(15px, 2.1vw, 28px);
        font-weight: 500;
        line-height: 1.32;
        text-align: center;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.9);
        white-space: pre-line;
        overflow-wrap: anywhere;
        pointer-events: none !important;
        user-select: none;
        z-index: 55;
      }
      #lit-subtitle-overlay.lit-subtitle-visible { display: flex; }
      #lit-subtitle-overlay .lit-subtitle-original {
        color: rgba(241, 245, 249, 0.82);
        font-size: 0.78em;
        font-weight: 400;
        line-height: 1.28;
      }
      #lit-subtitle-overlay .lit-subtitle-original:empty { display: none; }
      #lit-subtitle-overlay .lit-subtitle-translation {
        color: #fff;
        font-weight: 650;
      }
      #lit-subtitle-overlay .lit-subtitle-translation:empty { display: none; }
      #shorts-player #lit-subtitle-overlay,
      ytd-shorts #lit-subtitle-overlay {
        top: 12% !important;
        bottom: auto !important;
        max-width: 80%;
        font-size: clamp(14px, 2.6vw, 24px);
      }
      #lit-subtitle-overlay.lit-subtitle-x {
        position: fixed !important;
        bottom: auto !important;
        z-index: 2147483000 !important;
      }
      .lit-subtitle-native-hidden .caption-window,
      .lit-subtitle-native-hidden .ytp-caption-segment {
        display: none !important;
      }
      .lit-subtitle-native-hidden video::cue {
        color: transparent !important;
        background-color: transparent !important;
        text-shadow: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
    return style;
  }

  function createOverlay(player) {
    const overlay = document.createElement("div");
    overlay.id = "lit-subtitle-overlay";
    overlay.setAttribute("data-lit-subtitle", "1");
    overlay.setAttribute("dir", "auto");

    const original = document.createElement("span");
    original.className = "lit-subtitle-original";
    original.setAttribute("dir", "auto");

    const translation = document.createElement("span");
    translation.className = "lit-subtitle-translation";
    translation.setAttribute("dir", "auto");
    translation.lang = state.settings.targetLang;

    overlay.append(original, translation);
    if (IS_X_SITE) {
      overlay.classList.add("lit-subtitle-x");
      (document.body || document.documentElement).appendChild(overlay);
    } else {
      player.appendChild(overlay);
    }
    state.overlay = overlay;
    state.originalEl = original;
    state.translationEl = translation;
    return overlay;
  }

  function isOurNode(node) {
    if (!node) return false;
    if (node.nodeType === 3) return isOurNode(node.parentElement);
    return node.nodeType === 1 && !!node.closest?.("#lit-subtitle-overlay, #lit-subtitle-style");
  }

  function findPlayer() {
    const candidates = [
      "#movie_player.html5-video-player",
      "#shorts-player",
      ".html5-video-player.playing-mode",
      ".html5-video-player.paused-mode",
      ".html5-video-player",
      "#player",
      ".html5-video-player-container"
    ];
    for (const selector of candidates) {
      const element = document.querySelector(selector);
      if (!element) continue;
      if (element.tagName === "VIDEO") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 80) return element;
      if (element.querySelector("video")) return element;
    }
    const video = document.querySelector("video");
    if (video) {
      return (
        video.closest(".html5-video-player, #player, .html5-video-player-container") ||
        video.parentElement ||
        null
      );
    }
    return null;
  }

  function refreshXSubtitleRule() {
    if (!IS_X_SITE || typeof globalThis.LIT?.matchSiteRule !== "function") return;
    const rule = globalThis.LIT.matchSiteRule(location.href);
    const subtitleRule = rule?.subtitleRule;
    state.xSubtitleRule =
      subtitleRule && (subtitleRule.type === "twitter" || subtitleRule.liveSubtitleRule)
        ? subtitleRule
        : null;
  }

  function pickXVideo() {
    let best = null;
    let bestArea = 0;
    for (const video of document.querySelectorAll("video")) {
      if (!video.isConnected) continue;
      const rect = video.getBoundingClientRect();
      const area = Math.max(0, rect.width) * Math.max(0, rect.height);
      if (area > bestArea) {
        best = video;
        bestArea = area;
      }
    }
    return best;
  }

  function xLiveCaptionText() {
    const live = state.xSubtitleRule?.liveSubtitleRule;
    if (!live) return "";
    const container = live.containerSelector
      ? document.querySelector(live.containerSelector)
      : document;
    if (!container) return "";
    const texts = [];
    for (const selector of live.textSelectors || []) {
      let elements = [];
      try {
        elements = container.querySelectorAll(selector);
      } catch {
        continue;
      }
      for (const element of elements) {
        const text = cleanSubtitle(element.innerText || element.textContent || "");
        if (text && !texts.includes(text)) texts.push(text);
      }
    }
    return texts.join("\n");
  }

  function xTrackCue(video) {
    const tracks = video?.textTracks;
    if (!tracks) return null;
    for (const track of tracks) {
      if (track.mode !== "showing" || !track.cues) continue;
      const time = Number(video.currentTime) || 0;
      for (const cue of track.cues) {
        if (cue.startTime <= time && time <= cue.endTime + 0.15) {
          const text = cleanSubtitle(cue.text || "");
          if (text) return { text };
        }
      }
    }
    return null;
  }

  function ensureXPlayer() {
    const video = pickXVideo();
    if (!video) {
      state.video = null;
      return false;
    }
    if (video !== state.video) {
      state.video = video;
      state.player = video;
      if (state.overlay && state.overlay.isConnected) state.overlay.remove();
      state.overlay = null;
      state.originalEl = null;
      state.translationEl = null;
      try {
        video.addEventListener("seeked", () => scheduleUpdate(0));
        video.addEventListener("timeupdate", () => scheduleUpdate(0));
        video.addEventListener("play", () => scheduleUpdate(0));
        video.addEventListener("pause", () => scheduleUpdate(0));
        video.textTracks?.addEventListener?.("addtrack", () => scheduleUpdate(0));
      } catch {
        // 忽略无法监听的播放器
      }
    }
    if (!state.overlay || !state.overlay.isConnected) createOverlay(video);
    return true;
  }

  function positionXOverlay() {
    const overlay = state.overlay;
    const video = state.video;
    if (!overlay || !video) return false;
    const rect = video.getBoundingClientRect();
    if (rect.width < 80 || rect.height < 60) return false;
    if (rect.bottom <= 0 || rect.top >= window.innerHeight) return false;
    overlay.style.left = `${rect.left + rect.width / 2}px`;
    overlay.style.top = `${Math.max(rect.top + 12, rect.top + rect.height * 0.76)}px`;
    overlay.style.maxWidth = `${Math.max(180, rect.width * 0.88)}px`;
    overlay.style.fontSize = `${Math.min(28, Math.max(14, rect.width / 34))}px`;
    return true;
  }

  function updateX() {
    if (!ensureXPlayer()) {
      clearSubtitle();
      return;
    }
    if (!positionXOverlay()) {
      hideOverlay();
      return;
    }
    const cue = xTrackCue(state.video);
    if (cue) {
      showCue(cue);
      return;
    }
    const liveText = xLiveCaptionText();
    if (liveText) {
      showDomCaption(liveText);
      return;
    }
    clearSubtitle();
  }

  function ensurePlayer() {
    const player = findPlayer();
    if (!player) return false;
    const video = player.querySelector("video") || document.querySelector("video");
    if (player !== state.player) {
      state.player = player;
      if (state.overlay && state.overlay.isConnected) state.overlay.remove();
      state.overlay = null;
      state.originalEl = null;
      state.translationEl = null;
    }
    if (!state.overlay || !state.overlay.isConnected) createOverlay(player);
    if (video && video !== state.video) {
      state.video = video;
      try {
        video.addEventListener("seeked", () => scheduleUpdate(0));
        video.addEventListener("timeupdate", () => scheduleUpdate(0));
        video.addEventListener("play", () => scheduleUpdate(0));
      } catch {
        // 忽略无法监听的播放器
      }
    }
    return true;
  }

  function setNativeHidden(hidden) {
    if (hidden === state.nativeHidden) return;
    state.nativeHidden = hidden;
    document.documentElement.classList.toggle("lit-subtitle-native-hidden", hidden);
  }

  function hideOverlay() {
    state.currentMode = "";
    if (state.overlay) state.overlay.classList.remove("lit-subtitle-visible");
  }

  function clearSubtitle() {
    state.currentSource = "";
    state.currentTranslation = "";
    state.domText = "";
    hideOverlay();
    setNativeHidden(false);
  }

  function render(mode, source, translation) {
    if (!state.overlay) return;
    state.currentMode = mode;
    const showOriginal = mode === "cue";
    state.originalEl.textContent = showOriginal ? source : "";
    state.translationEl.textContent = translation || "";
    if (!state.translationEl.textContent && !state.originalEl.textContent) {
      hideOverlay();
      return;
    }
    state.overlay.classList.add("lit-subtitle-visible");
    state.overlay.setAttribute(
      "aria-label",
      translation ? `${source}\n${translation}` : source
    );
  }

  function isAdPlaying() {
    return !!document.querySelector(
      ".html5-video-player.ad-showing, .ytp-ad-player-overlay, .ytp-ad-module .ad-showing"
    );
  }

  function captionWindow() {
    const windows = document.querySelectorAll(
      "#ytp-caption-window-container .caption-window, .ytp-caption-window-container .caption-window, .caption-window"
    );
    for (let i = windows.length - 1; i >= 0; i -= 1) {
      const element = windows[i];
      if (!element.isConnected) continue;
      const text = cleanSubtitle(element.innerText || element.textContent || "");
      if (text) return { element, text };
    }
    return null;
  }

  function captionsEnabled(windowInfo) {
    const button = document.querySelector(".ytp-subtitles-button");
    if (button) {
      const pressed = button.getAttribute("aria-pressed");
      if (pressed === "true") return true;
      if (pressed === "false") return false;
    }
    if (windowInfo) return true;
    return state.cues.length > 0;
  }

  function findCue(time) {
    const cues = state.cues;
    if (!cues.length) return null;
    let lo = 0;
    let hi = cues.length - 1;
    let best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= time) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best < 0) return null;
    const cue = cues[best];
    if (time <= cue.end + 0.15) return cue;
    return null;
  }

  function requestTranslation(text) {
    if (!text || state.failed.has(text) || cacheGet(text)) return;
    if (looksLikeTargetLanguage(text, state.settings.targetLang)) {
      cacheSet(text, text);
      return;
    }
    if (state.queue.some((item) => item.text === text)) return;
    if (state.inFlight >= 2 && state.queue.length > 40) return;
    state.queue.push({ text });
    pump();
  }

  function takeBatch() {
    const batch = [];
    let chars = 0;
    const batchSize = Math.max(1, Math.min(8, state.settings.batchSize || 6));
    while (state.queue.length) {
      const item = state.queue[0];
      if (cacheGet(item.text) || state.failed.has(item.text)) {
        state.queue.shift();
        continue;
      }
      if (
        batch.length > 0 &&
        (batch.length >= batchSize || chars + item.text.length > state.settings.maxBatchChars)
      ) {
        break;
      }
      batch.push(state.queue.shift());
      chars += item.text.length;
    }
    return batch;
  }

  async function processBatch(batch, session) {
    const texts = batch.map((item) => item.text);
    try {
      const glossary = filterGlossary(parseGlossary(state.settings.glossary), texts);
      const response = await chrome.runtime.sendMessage({
        type: "LIT_TRANSLATE_BATCH",
        texts,
        targetLang: state.settings.targetLang,
        pageContext: "",
        pageContextEnabled: false,
        source: "subtitle",
        site: location.hostname,
        glossary,
        settings: state.settings
      });
      if (session !== state.session) return;
      if (!response?.ok) {
        texts.forEach((text) => state.failed.add(text));
        return;
      }
      texts.forEach((text, index) => {
        const value = response.translations?.[index] || "";
        if (value) cacheSet(text, value);
        else state.failed.add(text);
      });
      scheduleUpdate(0);
    } catch {
      texts.forEach((text) => state.failed.add(text));
    }
  }

  function pump() {
    while (state.inFlight < 2 && state.queue.length) {
      const batch = takeBatch();
      if (!batch.length) break;
      state.inFlight += 1;
      const session = state.session;
      processBatch(batch, session)
        .catch(() => {})
        .finally(() => {
          state.inFlight = Math.max(0, state.inFlight - 1);
          pump();
        });
    }
  }

  function prefetchCues() {
    if (state.prefetching) return;
    const video = state.video;
    if (!video || !state.cues.length) return;
    state.prefetching = true;
    const now = video.currentTime;
    let queued = 0;
    for (const cue of state.cues) {
      if (cue.start < now - 2) continue;
      if (cue.start > now + 75) break;
      if (queued >= 24) break;
      const text = cleanSubtitle(cue.text);
      if (!text || cacheGet(text) || state.failed.has(text)) continue;
      requestTranslation(text);
      queued += 1;
    }
    state.prefetching = false;
  }

  function showCue(cue) {
    const text = cleanSubtitle(cue.text);
    if (!text) {
      hideOverlay();
      setNativeHidden(false);
      return;
    }
    if (state.currentSource !== text) {
      state.currentSource = text;
      state.currentTranslation = usableTranslation(text, cacheGet(text));
      if (!state.currentTranslation) requestTranslation(text);
    }
    if (!state.currentTranslation) {
      state.currentTranslation = usableTranslation(text, cacheGet(text));
    }
    setNativeHidden(true);
    render("cue", text, state.currentTranslation);
  }

  function showDomCaption(text) {
    const value = cleanSubtitle(text);
    if (!value) {
      state.domText = "";
      hideOverlay();
      setNativeHidden(false);
      return;
    }
    state.domText = value;
    const cached = usableTranslation(value, cacheGet(value));
    if (!cached) requestTranslation(value);
    // DOM 兜底时原生字幕显示原文，浮层只显示译文，避免重复
    setNativeHidden(false);
    if (!cached) {
      hideOverlay();
      return;
    }
    render("dom", "", cached);
  }

  function update() {
    if (!state.settings.subtitleTranslate) {
      clearSubtitle();
      return;
    }
    if (IS_X_SITE) {
      if (!state.xSubtitleRule) refreshXSubtitleRule();
      updateX();
      return;
    }
    if (!ensurePlayer()) {
      clearSubtitle();
      return;
    }
    if (isAdPlaying()) {
      hideOverlay();
      setNativeHidden(false);
      return;
    }

    const windowInfo = captionWindow();
    if (!captionsEnabled(windowInfo)) {
      clearSubtitle();
      return;
    }

    if (state.cues.length && Date.now() - state.cuesAt < CUE_FRESH_MS && state.video) {
      const cue = findCue(state.video.currentTime);
      if (cue) {
        showCue(cue);
        prefetchCues();
        return;
      }
      if (!windowInfo) {
        hideOverlay();
        return;
      }
    }

    if (windowInfo) {
      showDomCaption(windowInfo.text);
      return;
    }
    clearSubtitle();
  }

  function scheduleUpdate(delay) {
    if (state.updateTimer) {
      if (delay > 0) return;
      clearTimeout(state.updateTimer);
    }
    state.updateTimer = setTimeout(() => {
      state.updateTimer = null;
      update();
    }, delay || 90);
  }

  function initObserver() {
    if (state.observer) return;
    state.observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (isOurNode(mutation.target)) continue;
        if (mutation.type === "childList") {
          const nodes = [...mutation.addedNodes, ...mutation.removedNodes];
          if (nodes.length && nodes.every((node) => isOurNode(node))) continue;
        }
        scheduleUpdate(120);
        return;
      }
    });
    state.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function onTimedtext(message) {
    const cues = Array.isArray(message?.cues) ? Parser.normalizeCues(message.cues) : [];
    if (!cues.length) return;
    state.cues = cues;
    state.cuesAt = Date.now();
    state.failed.clear();
    state.currentSource = "";
    state.currentTranslation = "";
    scheduleUpdate(0);
  }

  function resetForNavigation() {
    state.cues = [];
    state.cuesAt = 0;
    state.failed.clear();
    state.currentSource = "";
    state.currentTranslation = "";
    state.domText = "";
    state.player = null;
    state.video = null;
    state.nativeHidden = false;
    document.documentElement.classList.remove("lit-subtitle-native-hidden");
    if (IS_X_SITE) refreshXSubtitleRule();
    scheduleUpdate(80);
  }

  function currentUrlKey() {
    return `${location.origin}${location.pathname}${location.search}`;
  }

  function start() {
    if (state.active) return;
    state.active = true;
    if (IS_X_SITE) refreshXSubtitleRule();
    getOverlayStyle();
    initObserver();
    if (state.tickTimer) clearInterval(state.tickTimer);
    state.tickTimer = setInterval(() => update(), 250);
    if (state.urlTimer) clearInterval(state.urlTimer);
    state.lastUrl = currentUrlKey();
    state.urlTimer = setInterval(() => {
      const key = currentUrlKey();
      if (key === state.lastUrl) return;
      state.lastUrl = key;
      resetForNavigation();
    }, 1000);
    update();
  }

  function stop() {
    state.active = false;
    if (state.tickTimer) clearInterval(state.tickTimer);
    if (state.urlTimer) clearInterval(state.urlTimer);
    state.tickTimer = null;
    state.urlTimer = null;
    if (state.observer) {
      state.observer.disconnect();
      state.observer = null;
    }
    clearSubtitle();
  }

  function applySettings(settings) {
    const previousTarget = state.settings.targetLang;
    const wasEnabled = state.settings.subtitleTranslate;
    state.settings = normalizeSettings(settings || state.settings);
    if (previousTarget !== state.settings.targetLang) {
      state.cache.clear();
      state.failed.clear();
      state.currentSource = "";
      state.currentTranslation = "";
      state.domText = "";
    }
    if (state.settings.subtitleTranslate !== false) {
      if (!wasEnabled) start();
      else {
        getOverlayStyle();
        scheduleUpdate(0);
      }
    } else if (wasEnabled) {
      stop();
    }
  }

  async function loadSettings() {
    try {
      const stored = await chrome.storage.local.get(SETTINGS_KEY);
      state.settings = normalizeSettings(stored[SETTINGS_KEY]);
    } catch {
      state.settings = normalizeSettings(cloneDefaults());
    }
  }

  function initMessages() {
    window.addEventListener("message", (event) => {
      if (event.source !== window) return;
      const message = event.data;
      if (!message || message.source !== "lit-youtube-hook" || message.type !== "timedtext") {
        return;
      }
      onTimedtext(message);
    });

    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "LIT_SETTINGS_CHANGED") {
        applySettings(message.settings || state.settings);
      }
      return false;
    });

    try {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local" || !changes[SETTINGS_KEY]) return;
        applySettings(changes[SETTINGS_KEY].newValue);
      });
    } catch {
      // 老版本浏览器没有 storage.onChanged 时忽略
    }
  }

  async function init() {
    await loadSettings();
    initMessages();
    if (state.settings.subtitleTranslate !== false) start();
  }

  init().catch((error) => {
    console.warn("[lit-subtitle]", errorMessage(error));
  });
})();
