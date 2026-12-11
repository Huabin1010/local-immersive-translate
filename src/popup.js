(function () {
  const {
    LANGUAGES,
    languageLabel,
    normalizeSettings,
    normalizeSiteHost,
    siteAutoTranslateSetting,
    isLocalEndpoint
  } = globalThis.LIT;

  const els = {
    settingsIcon: document.getElementById("settingsIcon"),
    statusDot: document.getElementById("statusDot"),
    statusText: document.getElementById("statusText"),
    statusSub: document.getElementById("statusSub"),
    modelBadge: document.getElementById("modelBadge"),
    progressTrack: document.getElementById("progressTrack"),
    progressBar: document.getElementById("progressBar"),
    mainBtn: document.getElementById("mainBtn"),
    langSelect: document.getElementById("langSelect"),
    displayMode: document.getElementById("displayMode"),
    autoToggle: document.getElementById("autoToggle"),
    siteHost: document.getElementById("siteHost"),
    siteAutoSelect: document.getElementById("siteAutoSelect"),
    settingsBtn: document.getElementById("settingsBtn"),
    clearCacheBtn: document.getElementById("clearCacheBtn"),
    cacheInfo: document.getElementById("cacheInfo"),
    usageBtn: document.getElementById("usageBtn"),
    usageInfo: document.getElementById("usageInfo")
  };

  let activeTabId = null;
  let activeTabHost = "";
  let settings = null;
  let state = null;
  let supported = false;
  let pollTimer = null;

  function isSupportedUrl(url) {
    return /^(https?|file):/i.test(String(url || ""));
  }

  async function loadSettings() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "LIT_GET_SETTINGS" });
      if (response?.ok && response.settings) {
        settings = normalizeSettings(response.settings);
        return;
      }
    } catch {
      // 回退到直接读取存储
    }
    const stored = await chrome.storage.local.get("settings");
    settings = normalizeSettings(stored.settings);
  }

  async function saveSettings(patch) {
    settings = normalizeSettings(Object.assign({}, settings, patch));
    try {
      const response = await chrome.runtime.sendMessage({
        type: "LIT_SAVE_SETTINGS",
        settings
      });
      if (response?.ok && response.settings) settings = response.settings;
    } catch {
      await chrome.storage.local.set({ settings });
    }
    return settings;
  }

  function buildLanguageOptions() {
    const current = settings?.targetLang || "zh-CN";
    const options = LANGUAGES.filter((item) => item.code !== "auto");
    if (!options.some((item) => item.code === current)) {
      options.push({ code: current, label: current });
    }
    els.langSelect.textContent = "";
    for (const item of options) {
      const option = document.createElement("option");
      option.value = item.code;
      option.textContent = item.label;
      els.langSelect.appendChild(option);
    }
    els.langSelect.value = current;
  }

  function renderSiteAuto() {
    if (!settings) return;

    const inheritOption = els.siteAutoSelect.querySelector('option[value="inherit"]');
    if (inheritOption) {
      inheritOption.textContent = `跟随默认（${settings.autoTranslate ? "开启" : "关闭"}）`;
    }

    if (!activeTabHost) {
      els.siteHost.textContent = "当前页面无法按网站设置";
      els.siteHost.title = "";
      els.siteAutoSelect.value = "inherit";
      els.siteAutoSelect.disabled = true;
      return;
    }

    const override = siteAutoTranslateSetting(settings, activeTabHost);
    els.siteHost.textContent = activeTabHost;
    els.siteHost.title = activeTabHost;
    els.siteAutoSelect.value =
      override === null ? "inherit" : override ? "on" : "off";
    els.siteAutoSelect.disabled = false;
  }

  function renderSettings() {
    if (!settings) return;
    buildLanguageOptions();

    for (const button of els.displayMode.querySelectorAll("button")) {
      button.classList.toggle("active", button.dataset.mode === settings.displayMode);
    }

    els.autoToggle.checked = !!settings.autoTranslate;
    renderSiteAuto();

    const local = isLocalEndpoint(settings.apiBaseUrl);
    els.modelBadge.textContent = local ? "本地" : "云端";
    els.modelBadge.title = `${settings.apiBaseUrl || "未配置"} · ${settings.model || "未配置模型"}`;
  }

  function setDot(kind) {
    els.statusDot.className = "dot" + (kind ? " " + kind : "");
  }

  function renderState() {
    if (!state) return;

    const active = state.status !== "idle";
    const total = Number(state.total || 0);
    const translated = Number(state.translated || 0);
    const failed = Number(state.failed || 0);
    const pending = Number(state.pending || 0);

    els.mainBtn.disabled = false;
    els.mainBtn.classList.toggle("restore", active);
    els.mainBtn.textContent = active ? "恢复原页面" : "翻译此页面";

    if (state.status === "translating") {
      setDot("busy");
      els.statusText.textContent = "翻译中";
      els.statusSub.textContent = total
        ? `已完成 ${translated} / ${total} 段，正在继续翻译…`
        : "正在识别页面正文…";
      els.progressTrack.hidden = false;
      els.progressBar.style.width = total ? `${Math.round((translated / total) * 100)}%` : "18%";
    } else if (state.status === "done") {
      setDot(failed ? "error" : "done");
      els.statusText.textContent = "已翻译";
      const bits = [`${translated} 段`];
      if (failed) bits.push(`${failed} 段失败`);
      if (pending && state.lazyTranslate) bits.push(`剩余 ${pending} 段滚动时翻译`);
      els.statusSub.textContent = bits.join(" · ");
      els.progressTrack.hidden = false;
      els.progressBar.style.width = total ? `${Math.round((translated / total) * 100)}%` : "100%";
    } else {
      setDot("");
      els.statusText.textContent = "未翻译";
      els.statusSub.textContent = `将使用 ${settings?.model || "未配置模型"} 翻译为 ${languageLabel(
        settings?.targetLang || "zh-CN"
      )}`;
      els.progressTrack.hidden = true;
    }
  }

  function renderUnsupported(message) {
    supported = false;
    state = null;
    setDot("");
    els.statusText.textContent = "当前页面不可用";
    els.statusSub.textContent =
      message || "请在普通网页（http / https）中使用，浏览器内置页面无法注入脚本。";
    els.progressTrack.hidden = true;
    els.mainBtn.disabled = true;
    els.mainBtn.classList.remove("restore");
    els.mainBtn.textContent = "当前页面不支持";
  }

  async function sendToTab(payload) {
    if (!activeTabId) return null;
    try {
      return await chrome.tabs.sendMessage(activeTabId, payload);
    } catch {
      return null;
    }
  }

  async function requestTab(payload) {
    const direct = await sendToTab(payload);
    if (direct) return direct;
    try {
      return await chrome.runtime.sendMessage({
        type: "LIT_REQUEST_TAB",
        tabId: activeTabId,
        payload
      });
    } catch {
      return null;
    }
  }

  async function refreshState() {
    if (!activeTabId || !supported) return;
    const response = await requestTab({ type: "LIT_GET_STATE" });
    if (response?.ok) {
      state = response;
      renderState();
    }
  }

  function startPolling() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(refreshState, 900);
  }

  async function loadCacheStats() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "LIT_CACHE_STATS" });
      const stats = response?.stats;
      if (!stats) {
        els.cacheInfo.textContent = "";
        return;
      }
      const size = stats.bytes > 1024 * 1024
        ? `${(stats.bytes / 1024 / 1024).toFixed(1)} MB`
        : `${Math.max(1, Math.round(stats.bytes / 1024))} KB`;
      els.cacheInfo.textContent = stats.count ? `${stats.count} 条缓存 · ${size}` : "缓存为空";
    } catch {
      els.cacheInfo.textContent = "";
    }
  }

  function compactNumber(value) {
    const number = Number(value) || 0;
    if (number >= 1000000) return `${(number / 1000000).toFixed(1)}M`;
    if (number >= 10000) return `${(number / 10000).toFixed(1)}万`;
    if (number >= 1000) return `${(number / 1000).toFixed(1)}k`;
    return String(Math.round(number));
  }

  async function loadUsageSummary() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "LIT_USAGE_STATS", days: 1 });
      const today = response?.today;
      const total = (Number(today?.cacheHits) || 0) + (Number(today?.cacheMisses) || 0);
      if (!total) {
        els.usageInfo.textContent = "今日还没有翻译";
        return;
      }
      const rate = Math.round(((Number(today.cacheHits) || 0) / total) * 100);
      els.usageInfo.textContent = `今日 ${compactNumber(today.inputChars)} 字 · 缓存 ${rate}%`;
    } catch {
      els.usageInfo.textContent = "";
    }
  }

  function openUsage() {
    chrome.runtime.sendMessage({ type: "LIT_OPEN_USAGE" }).catch(() => {});
  }

  async function onMainClick() {
    if (!activeTabId) return;
    els.mainBtn.disabled = true;
    try {
      if (state && state.status !== "idle") {
        await requestTab({ type: "LIT_RESTORE" });
      } else {
        await requestTab({ type: "LIT_TRANSLATE_PAGE", settings });
      }
    } finally {
      els.mainBtn.disabled = false;
      setTimeout(refreshState, 150);
    }
  }

  async function onLanguageChange() {
    const lang = els.langSelect.value;
    if (!lang || lang === settings.targetLang) return;
    // 保存设置后由 background 广播 LIT_SETTINGS_CHANGED，页面只重译一次。
    await saveSettings({ targetLang: lang });
    if (supported) setTimeout(refreshState, 350);
  }

  async function onDisplayModeClick(event) {
    const button = event.target.closest("button[data-mode]");
    if (!button) return;
    const mode = button.dataset.mode;
    if (mode === settings.displayMode) return;
    // 仅切换显示方式：content script 会复用已有译文重排 DOM，不重新请求模型。
    await saveSettings({ displayMode: mode });
    renderSettings();
    if (supported) setTimeout(refreshState, 250);
  }

  async function onAutoToggle() {
    await saveSettings({ autoTranslate: els.autoToggle.checked });
    renderSiteAuto();
  }

  async function onSiteAutoChange() {
    if (!activeTabHost) return;
    const mode = els.siteAutoSelect.value;
    const next = Object.assign({}, settings.siteAutoTranslate);
    if (mode === "inherit") delete next[activeTabHost];
    else next[activeTabHost] = mode === "on";

    await saveSettings({ siteAutoTranslate: next });
    renderSiteAuto();
    if (supported) setTimeout(refreshState, 350);
  }

  async function onClearCache() {
    try {
      await chrome.runtime.sendMessage({ type: "LIT_CLEAR_CACHE" });
      els.cacheInfo.textContent = "已清理";
      setTimeout(loadCacheStats, 1200);
    } catch {
      els.cacheInfo.textContent = "清理失败";
    }
  }

  function openOptions() {
    chrome.runtime.openOptionsPage();
    window.close();
  }

  function bindEvents() {
    els.mainBtn.addEventListener("click", onMainClick);
    els.langSelect.addEventListener("change", onLanguageChange);
    els.displayMode.addEventListener("click", onDisplayModeClick);
    els.autoToggle.addEventListener("change", onAutoToggle);
    els.siteAutoSelect.addEventListener("change", onSiteAutoChange);
    els.clearCacheBtn.addEventListener("click", onClearCache);
    els.usageBtn?.addEventListener("click", openUsage);
    els.settingsBtn.addEventListener("click", openOptions);
    els.settingsIcon.addEventListener("click", openOptions);

    chrome.runtime.onMessage.addListener((message) => {
      if (message?.type === "LIT_STATE_CHANGED" && message.state && supported) {
        state = message.state;
        renderState();
      }
    });
  }

  async function init() {
    bindEvents();
    await loadSettings();

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabId = tab?.id ?? null;
    activeTabHost = normalizeSiteHost(tab?.url || "");

    renderSettings();
    loadCacheStats();
    loadUsageSummary();

    if (!activeTabId || !isSupportedUrl(tab?.url)) {
      renderUnsupported();
      return;
    }

    supported = true;
    const response = await requestTab({ type: "LIT_GET_STATE" });
    if (!response?.ok) {
      renderUnsupported("页面还没有加载翻译脚本，请刷新页面后再试。");
      return;
    }

    state = response;
    renderState();
    startPolling();
  }

  init().catch(() => {
    renderUnsupported("初始化失败，请重试。");
  });
})();
