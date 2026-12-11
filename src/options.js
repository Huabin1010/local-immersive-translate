(function () {
  const {
    LANGUAGES,
    normalizeSettings,
    normalizeSiteHost,
    cloneDefaults,
    parseGlossary
  } = globalThis.LIT;

  const PRESETS = {
    ollama: { apiBaseUrl: "http://127.0.0.1:11434/v1", model: "qwen2.5:7b" },
    lmstudio: { apiBaseUrl: "http://127.0.0.1:1234/v1" },
    llamacpp: { apiBaseUrl: "http://127.0.0.1:8080/v1" }
  };

  const els = {
    saveBtn: document.getElementById("saveBtn"),
    resetBtn: document.getElementById("resetBtn"),
    saveHint: document.getElementById("saveHint"),
    apiBaseUrl: document.getElementById("apiBaseUrl"),
    apiKey: document.getElementById("apiKey"),
    toggleKey: document.getElementById("toggleKey"),
    model: document.getElementById("model"),
    testBtn: document.getElementById("testBtn"),
    testResult: document.getElementById("testResult"),
    targetLang: document.getElementById("targetLang"),
    displayMode: document.getElementById("displayMode"),
    batchSize: document.getElementById("batchSize"),
    maxBatchChars: document.getElementById("maxBatchChars"),
    concurrency: document.getElementById("concurrency"),
    minTextLength: document.getElementById("minTextLength"),
    fontSize: document.getElementById("fontSize"),
    fontSizeValue: document.getElementById("fontSizeValue"),
    fontPreview: document.getElementById("fontPreview"),
    autoTranslate: document.getElementById("autoTranslate"),
    lazyTranslate: document.getElementById("lazyTranslate"),
    cacheEnabled: document.getElementById("cacheEnabled"),
    showLoading: document.getElementById("showLoading"),
    subtitleTranslate: document.getElementById("subtitleTranslate"),
    pageContextEnabled: document.getElementById("pageContextEnabled"),
    advancedContextEnabled: document.getElementById("advancedContextEnabled"),
    advancedContextScope: document.getElementById("advancedContextScope"),
    contextExcerptLength: document.getElementById("contextExcerptLength"),
    glossary: document.getElementById("glossary"),
    glossaryCount: document.getElementById("glossaryCount"),
    stylePrompt: document.getElementById("stylePrompt"),
    selectionTranslate: document.getElementById("selectionTranslate"),
    requestTimeoutMs: document.getElementById("requestTimeoutMs"),
    requestDelayMs: document.getElementById("requestDelayMs"),
    maxTokens: document.getElementById("maxTokens"),
    temperature: document.getElementById("temperature"),
    temperatureValue: document.getElementById("temperatureValue"),
    excludeSelectors: document.getElementById("excludeSelectors"),
    siteAutoHost: document.getElementById("siteAutoHost"),
    siteAutoMode: document.getElementById("siteAutoMode"),
    siteAutoAddBtn: document.getElementById("siteAutoAddBtn"),
    siteAutoHint: document.getElementById("siteAutoHint"),
    siteAutoList: document.getElementById("siteAutoList"),
    cacheStats: document.getElementById("cacheStats"),
    clearCacheBtn: document.getElementById("clearCacheBtn"),
    usageSummary: document.getElementById("usageSummary"),
    openUsageBtn: document.getElementById("openUsageBtn"),
    clearUsageBtn: document.getElementById("clearUsageBtn")
  };

  let settings = cloneDefaults();
  let dirty = false;

  function valueOf(element) {
    return element ? element.value : "";
  }

  function checked(element) {
    return !!element?.checked;
  }

  function showSaveHint(text, isError) {
    els.saveHint.textContent = text || "";
    els.saveHint.classList.toggle("error", !!isError);
    if (text && !isError) {
      setTimeout(() => {
        if (els.saveHint.textContent === text) els.saveHint.textContent = "";
      }, 2200);
    }
  }

  function markDirty() {
    dirty = true;
    if (els.saveHint.textContent !== "有未保存的修改") {
      els.saveHint.textContent = "有未保存的修改";
      els.saveHint.classList.remove("error");
    }
  }

  function setSiteAutoHint(text, isError) {
    els.siteAutoHint.textContent = text || "";
    els.siteAutoHint.classList.toggle("error", !!isError);
    if (!text) return;
    setTimeout(() => {
      if (els.siteAutoHint.textContent === text) els.siteAutoHint.textContent = "";
    }, 2400);
  }

  function renderSiteRules() {
    const entries = Object.entries(settings.siteAutoTranslate || {}).sort((a, b) =>
      a[0].localeCompare(b[0])
    );
    els.siteAutoList.textContent = "";

    if (!entries.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "暂无单独设置的网站，所有网站都跟随默认开关。";
      els.siteAutoList.appendChild(empty);
      return;
    }

    for (const [host, enabled] of entries) {
      const row = document.createElement("div");
      row.className = "site-rule";

      const name = document.createElement("span");
      name.className = "site-rule-host";
      name.textContent = host;
      name.title = host;

      const mode = document.createElement("span");
      mode.className = "site-rule-mode" + (enabled ? "" : " off");
      mode.textContent = enabled ? "自动翻译" : "不自动翻译";

      const remove = document.createElement("button");
      remove.className = "btn ghost site-rule-remove";
      remove.type = "button";
      remove.dataset.siteHost = host;
      remove.textContent = "删除";

      row.append(name, mode, remove);
      els.siteAutoList.appendChild(row);
    }
  }

  function onSiteAutoAdd() {
    const host = normalizeSiteHost(els.siteAutoHost.value);
    if (!host) {
      setSiteAutoHint("请输入有效的网站域名或链接", true);
      return;
    }

    const enabled = els.siteAutoMode.value !== "off";
    settings = normalizeSettings({
      ...settings,
      siteAutoTranslate: { ...settings.siteAutoTranslate, [host]: enabled }
    });
    els.siteAutoHost.value = "";
    markDirty();
    renderSiteRules();
    setSiteAutoHint(`${host} 已设为${enabled ? "自动翻译" : "不自动翻译"}，保存后生效`);
  }

  function onSiteAutoRemove(event) {
    const button = event.target.closest("button[data-site-host]");
    if (!button) return;
    const host = button.dataset.siteHost;
    const next = { ...settings.siteAutoTranslate };
    delete next[host];
    settings = normalizeSettings({ ...settings, siteAutoTranslate: next });
    markDirty();
    renderSiteRules();
    setSiteAutoHint(`${host} 已恢复跟随默认开关，保存后生效`);
  }

  function buildLanguageOptions() {
    const options = LANGUAGES.filter((item) => item.code !== "auto");
    if (!options.some((item) => item.code === settings.targetLang)) {
      options.push({ code: settings.targetLang, label: settings.targetLang });
    }
    els.targetLang.textContent = "";
    for (const item of options) {
      const option = document.createElement("option");
      option.value = item.code;
      option.textContent = item.label;
      els.targetLang.appendChild(option);
    }
    els.targetLang.value = settings.targetLang;
  }

  function updateFontPreview() {
    const size = Number(els.fontSize.value) || settings.fontSize;
    els.fontSizeValue.textContent = `${size.toFixed(2)}em`;
    els.fontPreview.style.fontSize = `${size}em`;
  }

  function updateGlossaryCount() {
    const count = parseGlossary(els.glossary.value).length;
    els.glossaryCount.textContent = count ? `${count} 条` : "";
  }

  function updateTemperatureLabel() {
    els.temperatureValue.textContent = Number(els.temperature.value).toFixed(2);
  }

  function populate(next) {
    settings = normalizeSettings(next);
    els.apiBaseUrl.value = settings.apiBaseUrl;
    els.apiKey.value = settings.apiKey;
    els.model.value = settings.model;
    els.batchSize.value = settings.batchSize;
    els.maxBatchChars.value = settings.maxBatchChars;
    els.concurrency.value = settings.concurrency;
    els.minTextLength.value = settings.minTextLength;
    els.fontSize.value = settings.fontSize;
    els.autoTranslate.checked = settings.autoTranslate;
    els.lazyTranslate.checked = settings.lazyTranslate;
    els.cacheEnabled.checked = settings.cacheEnabled;
    els.showLoading.checked = settings.showLoading;
    els.subtitleTranslate.checked = settings.subtitleTranslate;
    els.pageContextEnabled.checked = settings.pageContextEnabled;
    els.advancedContextEnabled.checked = settings.advancedContextEnabled;
    els.advancedContextScope.value = settings.advancedContextScope;
    els.contextExcerptLength.value = settings.contextExcerptLength;
    els.glossary.value = settings.glossary;
    els.stylePrompt.value = settings.stylePrompt;
    els.selectionTranslate.value = settings.selectionTranslate;
    els.requestTimeoutMs.value = settings.requestTimeoutMs;
    els.requestDelayMs.value = settings.requestDelayMs;
    els.maxTokens.value = settings.maxTokens;
    els.temperature.value = settings.temperature;
    els.excludeSelectors.value = settings.excludeSelectors;

    buildLanguageOptions();
    renderSiteRules();

    for (const button of els.displayMode.querySelectorAll("button")) {
      button.classList.toggle("active", button.dataset.mode === settings.displayMode);
    }

    updateFontPreview();
    updateGlossaryCount();
    updateTemperatureLabel();
    dirty = false;
    els.saveHint.textContent = "";
    els.saveHint.classList.remove("error");
  }

  function readForm() {
    const modeButton = els.displayMode.querySelector("button.active");
    return normalizeSettings({
      ...settings,
      apiBaseUrl: valueOf(els.apiBaseUrl),
      apiKey: valueOf(els.apiKey),
      model: valueOf(els.model),
      targetLang: valueOf(els.targetLang),
      displayMode: modeButton ? modeButton.dataset.mode : settings.displayMode,
      batchSize: valueOf(els.batchSize),
      maxBatchChars: valueOf(els.maxBatchChars),
      concurrency: valueOf(els.concurrency),
      minTextLength: valueOf(els.minTextLength),
      fontSize: valueOf(els.fontSize),
      autoTranslate: checked(els.autoTranslate),
      lazyTranslate: checked(els.lazyTranslate),
      cacheEnabled: checked(els.cacheEnabled),
      showLoading: checked(els.showLoading),
      subtitleTranslate: checked(els.subtitleTranslate),
      pageContextEnabled: checked(els.pageContextEnabled),
      advancedContextEnabled: checked(els.advancedContextEnabled),
      advancedContextScope: valueOf(els.advancedContextScope),
      contextExcerptLength: valueOf(els.contextExcerptLength),
      glossary: valueOf(els.glossary),
      stylePrompt: valueOf(els.stylePrompt),
      selectionTranslate: valueOf(els.selectionTranslate),
      requestTimeoutMs: valueOf(els.requestTimeoutMs),
      requestDelayMs: valueOf(els.requestDelayMs),
      maxTokens: valueOf(els.maxTokens),
      temperature: valueOf(els.temperature),
      excludeSelectors: valueOf(els.excludeSelectors)
    });
  }

  function validate(next) {
    if (!/^https?:\/\//i.test(next.apiBaseUrl)) {
      return "接口地址需要以 http:// 或 https:// 开头";
    }
    if (!next.model) {
      return "请填写模型名称";
    }
    return "";
  }

  async function persist(next) {
    const response = await chrome.runtime.sendMessage({
      type: "LIT_SAVE_SETTINGS",
      settings: next
    });
    if (!response?.ok) throw new Error(response?.error || "保存失败");
    settings = response.settings || next;
    return settings;
  }

  async function onSave() {
    const next = readForm();
    const error = validate(next);
    if (error) {
      showSaveHint(error, true);
      return;
    }

    els.saveBtn.disabled = true;
    try {
      await persist(next);
      populate(settings);
      showSaveHint("已保存");
    } catch (err) {
      showSaveHint(String(err.message || err), true);
    } finally {
      els.saveBtn.disabled = false;
    }
  }

  async function onReset() {
    if (!confirm("确定要恢复默认设置吗？当前配置会被覆盖。")) return;
    const defaults = cloneDefaults();
    populate(defaults);
    try {
      await persist(defaults);
      showSaveHint("已恢复默认设置");
    } catch (err) {
      showSaveHint(String(err.message || err), true);
    }
  }

  async function onTest() {
    const next = readForm();
    const error = validate(next);
    if (error) {
      els.testResult.className = "test-result error";
      els.testResult.textContent = error;
      return;
    }

    els.testBtn.disabled = true;
    els.testResult.className = "test-result";
    els.testResult.textContent = "正在连接模型…";

    try {
      const result = await chrome.runtime.sendMessage({
        type: "LIT_TEST_CONNECTION",
        settings: next
      });
      if (result?.ok) {
        els.testResult.className = "test-result ok";
        els.testResult.textContent = `连接成功 · ${result.latencyMs} ms · ${result.model} · 返回：${result.sample}`;
      } else {
        els.testResult.className = "test-result error";
        els.testResult.textContent = result?.error || "连接失败";
      }
    } catch (err) {
      els.testResult.className = "test-result error";
      els.testResult.textContent = String(err.message || err);
    } finally {
      els.testBtn.disabled = false;
    }
  }

  function applyPreset(name) {
    const preset = PRESETS[name];
    if (!preset) return;
    els.apiBaseUrl.value = preset.apiBaseUrl;
    if (preset.model) els.model.value = preset.model;
    if (preset.apiKey !== undefined) els.apiKey.value = preset.apiKey;
    markDirty();
    els.testResult.className = "test-result";
    els.testResult.textContent = preset.model
      ? `已填入 ${name} 默认配置，记得保存。`
      : `已填入 ${name} 接口地址，请填写已加载的模型名称。`;
  }

  function formatBytes(bytes) {
    if (!bytes) return "0 KB";
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  async function loadCacheStats() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "LIT_CACHE_STATS" });
      const stats = response?.stats;
      if (!stats) {
        els.cacheStats.textContent = "无法读取缓存信息";
        return;
      }
      els.cacheStats.textContent = stats.count
        ? `${stats.count} 条译文 · ${formatBytes(stats.bytes)} · 上限 ${stats.limit} 条`
        : "暂无缓存";
    } catch {
      els.cacheStats.textContent = "无法读取缓存信息";
    }
  }

  async function onClearCache() {
    els.clearCacheBtn.disabled = true;
    try {
      await chrome.runtime.sendMessage({ type: "LIT_CLEAR_CACHE" });
      els.cacheStats.textContent = "已清理";
      setTimeout(loadCacheStats, 1000);
    } catch {
      els.cacheStats.textContent = "清理失败";
    } finally {
      els.clearCacheBtn.disabled = false;
    }
  }

  function formatCount(value) {
    const number = Number(value) || 0;
    if (number >= 1e8) return `${(number / 1e8).toFixed(2)} 亿`;
    if (number >= 1e4) return `${(number / 1e4).toFixed(1)} 万`;
    return number.toLocaleString("zh-CN");
  }

  function cacheHitRate(stats) {
    const hits = Number(stats?.cacheHits) || 0;
    const misses = Number(stats?.cacheMisses) || 0;
    const total = hits + misses;
    return total ? Math.round((hits / total) * 100) : 0;
  }

  async function loadUsageSummary() {
    try {
      const response = await chrome.runtime.sendMessage({
        type: "LIT_USAGE_STATS",
        days: 1
      });
      const today = response?.today;
      if (!response?.ok || !today) {
        els.usageSummary.textContent = "无法读取消耗统计";
        return;
      }
      const rate = cacheHitRate(today);
      els.usageSummary.textContent =
        `今日 ${formatCount(today.requests)} 次请求 · ${formatCount(today.totalTokens)} tokens · 缓存命中 ${rate}%`;
    } catch {
      els.usageSummary.textContent = "无法读取消耗统计";
    }
  }

  async function onClearUsage() {
    if (!confirm("确定要清空今天的翻译消耗统计吗？缓存译文不会被删除。")) return;
    els.clearUsageBtn.disabled = true;
    try {
      await chrome.runtime.sendMessage({ type: "LIT_CLEAR_USAGE" });
      await loadUsageSummary();
    } catch {
      els.usageSummary.textContent = "清空失败";
    } finally {
      els.clearUsageBtn.disabled = false;
    }
  }

  function openUsage() {
    chrome.runtime.sendMessage({ type: "LIT_OPEN_USAGE" });
  }

  async function loadSettings() {
    try {
      const response = await chrome.runtime.sendMessage({ type: "LIT_GET_SETTINGS" });
      if (response?.ok && response.settings) return response.settings;
    } catch {
      // 回退到直接读取存储
    }
    const stored = await chrome.storage.local.get("settings");
    return stored.settings || cloneDefaults();
  }

  function bind() {
    els.saveBtn.addEventListener("click", onSave);
    els.resetBtn.addEventListener("click", onReset);
    els.testBtn.addEventListener("click", onTest);
    els.clearCacheBtn.addEventListener("click", onClearCache);
    els.openUsageBtn.addEventListener("click", openUsage);
    els.clearUsageBtn.addEventListener("click", onClearUsage);
    els.siteAutoAddBtn.addEventListener("click", onSiteAutoAdd);
    els.siteAutoList.addEventListener("click", onSiteAutoRemove);
    els.siteAutoHost.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      onSiteAutoAdd();
    });

    els.toggleKey.addEventListener("click", () => {
      const visible = els.apiKey.type === "text";
      els.apiKey.type = visible ? "password" : "text";
      els.toggleKey.textContent = visible ? "显示" : "隐藏";
    });

    els.displayMode.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-mode]");
      if (!button) return;
      for (const item of els.displayMode.querySelectorAll("button")) {
        item.classList.toggle("active", item === button);
      }
      markDirty();
    });

    for (const chip of document.querySelectorAll(".chip[data-preset]")) {
      chip.addEventListener("click", () => applyPreset(chip.dataset.preset));
    }

    els.fontSize.addEventListener("input", () => {
      updateFontPreview();
      markDirty();
    });
    els.temperature.addEventListener("input", () => {
      updateTemperatureLabel();
      markDirty();
    });
    els.glossary.addEventListener("input", () => {
      updateGlossaryCount();
      markDirty();
    });

    const formElements = document.querySelectorAll(
      "input, select, textarea"
    );
    for (const element of formElements) {
      element.addEventListener("input", markDirty);
      element.addEventListener("change", markDirty);
    }

    window.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        onSave();
      }
    });

    window.addEventListener("beforeunload", (event) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    });
  }

  async function init() {
    bind();
    const loaded = await loadSettings();
    populate(loaded);
    loadCacheStats();
    loadUsageSummary();
  }

  init().catch(() => {
    showSaveHint("初始化失败，请刷新页面", true);
  });
})();
