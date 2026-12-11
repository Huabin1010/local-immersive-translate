(function () {
  const SOURCE_LABELS = {
    page: "整页翻译",
    selection: "划词翻译",
    title: "页面标题",
    subtitle: "字幕翻译",
    connection: "连接测试"
  };

  const els = {
    subtitle: document.getElementById("subtitle"),
    heroTitle: document.getElementById("heroTitle"),
    heroHint: document.getElementById("heroHint"),
    heroRequests: document.getElementById("heroRequests"),
    heroRequestsNote: document.getElementById("heroRequestsNote"),
    heroHitRate: document.getElementById("heroHitRate"),
    heroHitRateNote: document.getElementById("heroHitRateNote"),
    heroTokens: document.getElementById("heroTokens"),
    heroTokensNote: document.getElementById("heroTokensNote"),
    heroChars: document.getElementById("heroChars"),
    heroCharsNote: document.getElementById("heroCharsNote"),
    trend: document.getElementById("trend"),
    sources: document.getElementById("sources"),
    sites: document.getElementById("sites"),
    hours: document.getElementById("hours"),
    hourLabels: document.getElementById("hourLabels"),
    updatedAt: document.getElementById("updatedAt"),
    details: document.getElementById("details"),
    refreshBtn: document.getElementById("refreshBtn"),
    clearBtn: document.getElementById("clearBtn"),
    optionsBtn: document.getElementById("optionsBtn")
  };

  function num(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
  }

  function formatNumber(value) {
    return Math.round(num(value)).toLocaleString("zh-CN");
  }

  function compact(value) {
    const number = num(value);
    if (number >= 1e8) return `${(number / 1e8).toFixed(2)} 亿`;
    if (number >= 1e4) return `${(number / 1e4).toFixed(number >= 1e5 ? 0 : 1)} 万`;
    if (number >= 1e3) return `${(number / 1e3).toFixed(number >= 1e4 ? 0 : 1)}k`;
    return formatNumber(number);
  }

  function hitRate(bucket) {
    const hits = num(bucket?.cacheHits);
    const misses = num(bucket?.cacheMisses);
    const total = hits + misses;
    return total ? Math.round((hits / total) * 100) : 0;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function shortDate(dateKey) {
    const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
    return match ? `${match[1]}/${match[2]}` : String(dateKey || "");
  }

  function renderHero(today) {
    const requests = num(today.requests);
    const hits = num(today.cacheHits);
    const misses = num(today.cacheMisses);
    const failures = num(today.failures);

    els.heroRequests.textContent = compact(requests);
    els.heroRequestsNote.textContent = requests
      ? `失败 ${formatNumber(failures)} 次`
      : "今天还没有调用 API";

    els.heroHitRate.textContent = `${hitRate(today)}%`;
    els.heroHitRateNote.textContent = `命中 ${compact(hits)} · 未命中 ${compact(misses)}`;

    els.heroTokens.textContent = compact(today.totalTokens);
    els.heroTokensNote.textContent =
      `输入 ${compact(today.promptTokens)} · 输出 ${compact(today.completionTokens)}`;

    els.heroChars.textContent = compact(today.inputChars);
    els.heroCharsNote.textContent = `输出 ${compact(today.outputChars)} 字符`;

    els.heroHint.textContent = requests || hits || misses
      ? `缓存命中 ${compact(hits)} 条，未命中 ${compact(misses)} 条，失败 ${formatNumber(failures)} 次。`
      : "今天还没有翻译记录。打开任意网页翻译后，这里会实时汇总。";
  }

  function renderTrend(days) {
    els.trend.textContent = "";
    const list = Array.isArray(days) ? days : [];
    if (!list.length) {
      els.trend.appendChild(el("div", "skeleton", "暂无趋势数据"));
      return;
    }

    const todayKey = list[list.length - 1]?.date;
    const max = Math.max(
      1,
      ...list.map((day) => num(day.requests)),
      ...list.map((day) => num(day.cacheHits))
    );

    for (const day of list) {
      const col = el("div", "trend-col");
      if (day.date === todayKey) col.classList.add("today");

      const bars = el("div", "trend-bars");
      const apiBar = el("div", "trend-bar");
      apiBar.style.height = `${Math.max(3, (num(day.requests) / max) * 100)}%`;
      const cacheBar = el("div", "trend-bar cache");
      cacheBar.style.height = `${Math.max(3, (num(day.cacheHits) / max) * 100)}%`;
      bars.appendChild(apiBar);
      bars.appendChild(cacheBar);

      col.title =
        `${day.date}\n请求 ${formatNumber(day.requests)} 次 · 缓存命中 ${formatNumber(day.cacheHits)} 条\n` +
        `tokens ${formatNumber(day.totalTokens)} · 命中率 ${hitRate(day)}%`;

      col.appendChild(bars);
      col.appendChild(
        el("span", "trend-label", day.date === todayKey ? "今天" : shortDate(day.date))
      );
      els.trend.appendChild(col);
    }
  }

  function renderBreakdown(container, entries, emptyText, describe) {
    container.textContent = "";
    if (!entries.length) {
      container.appendChild(el("div", "breakdown-empty", emptyText));
      return;
    }

    const max = Math.max(1, ...entries.map((entry) => entry.weight));
    for (const entry of entries) {
      const row = el("div", "breakdown-row");
      row.appendChild(el("span", "breakdown-name", entry.label));
      row.appendChild(el("span", "breakdown-value", describe(entry.bucket)));
      const track = el("div", "breakdown-track");
      const fill = el("div", "breakdown-fill");
      fill.style.width = `${Math.max(2, (entry.weight / max) * 100)}%`;
      track.appendChild(fill);
      row.appendChild(track);
      container.appendChild(row);
    }
  }

  function renderSources(today) {
    const source = today.bySource && typeof today.bySource === "object" ? today.bySource : {};
    const entries = Object.entries(source)
      .map(([name, bucket]) => ({
        label: SOURCE_LABELS[name] || name,
        bucket,
        weight: num(bucket.totalTokens) || num(bucket.requests)
      }))
      .filter((entry) => entry.weight > 0)
      .sort((a, b) => b.weight - a.weight);

    renderBreakdown(
      els.sources,
      entries,
      "今天还没有翻译请求",
      (bucket) => `${formatNumber(bucket.requests)} 次 · ${compact(bucket.totalTokens)} tokens`
    );
  }

  function renderSites(today) {
    const site = today.bySite && typeof today.bySite === "object" ? today.bySite : {};
    const entries = Object.entries(site)
      .map(([name, bucket]) => ({
        label: name,
        bucket,
        weight: num(bucket.totalTokens) || num(bucket.requests)
      }))
      .filter((entry) => entry.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 8);

    renderBreakdown(
      els.sites,
      entries,
      "今天还没有访问站点记录",
      (bucket) => `${formatNumber(bucket.requests)} 次 · ${compact(bucket.totalTokens)} tokens`
    );
  }

  function renderHours(today) {
    els.hours.textContent = "";
    const buckets = Array.isArray(today.byHour) ? today.byHour : [];
    const max = Math.max(1, ...buckets.map((bucket) => num(bucket.requests)));
    const currentHour = new Date().getHours();

    for (let hour = 0; hour < 24; hour += 1) {
      const bucket = buckets[hour] || {};
      const col = el("div", "hour-col");
      if (hour === currentHour) col.classList.add("now");
      const bar = el("div", "hour-bar");
      bar.style.height = `${Math.max(2, (num(bucket.requests) / max) * 100)}%`;
      col.title =
        `${String(hour).padStart(2, "0")}:00\n请求 ${formatNumber(bucket.requests)} 次 · ` +
        `缓存命中 ${formatNumber(bucket.cacheHits)} 条 · tokens ${formatNumber(bucket.totalTokens)}`;
      col.appendChild(bar);
      els.hours.appendChild(col);
    }

    els.hourLabels.textContent = "";
    for (let hour = 0; hour < 24; hour += 1) {
      els.hourLabels.appendChild(el("span", "", hour % 6 === 0 ? String(hour) : ""));
    }
  }

  function renderDetails(today) {
    els.details.textContent = "";
    const items = [
      ["API 请求", formatNumber(today.requests), "次"],
      ["缓存命中", formatNumber(today.cacheHits), "条"],
      ["缓存未命中", formatNumber(today.cacheMisses), "条"],
      ["失败请求", formatNumber(today.failures), "次"],
      ["输入字符", formatNumber(today.inputChars), "字符"],
      ["输出字符", formatNumber(today.outputChars), "字符"],
      ["缓存节省", compact(today.savedChars), "字符"],
      ["输入 tokens", formatNumber(today.promptTokens), "tokens"],
      ["输出 tokens", formatNumber(today.completionTokens), "tokens"]
    ];

    for (const [label, value, unit] of items) {
      const wrap = el("div", "detail-item");
      wrap.appendChild(el("dt", "", label));
      const dd = el("dd", "", value);
      dd.appendChild(el("small", "", unit));
      wrap.appendChild(dd);
      els.details.appendChild(wrap);
    }
  }

  function render(data) {
    const today = data?.today;
    if (!today) {
      els.heroHint.textContent = "无法读取消耗统计，请稍后重试。";
      return;
    }

    els.heroTitle.textContent = `${today.date} 的翻译消耗`;
    els.subtitle.textContent = "本地统计 · 每天 0 点重新计算";
    els.updatedAt.textContent = `更新于 ${new Date().toLocaleTimeString("zh-CN")}`;

    renderHero(today);
    renderTrend(data.days);
    renderSources(today);
    renderSites(today);
    renderHours(today);
    renderDetails(today);
  }

  function showError(message) {
    els.heroHint.textContent = message;
    els.subtitle.textContent = "读取失败";
    els.heroRequests.textContent = "—";
    els.heroHitRate.textContent = "—";
    els.heroTokens.textContent = "—";
    els.heroChars.textContent = "—";
  }

  async function load() {
    els.refreshBtn.disabled = true;
    try {
      const response = await chrome.runtime.sendMessage({
        type: "LIT_USAGE_STATS",
        days: 7
      });
      if (!response?.ok) {
        showError(response?.error || "无法读取消耗统计，请确认扩展已重新加载。");
        return;
      }
      render(response);
    } catch (error) {
      showError(String(error?.message || error));
    } finally {
      els.refreshBtn.disabled = false;
    }
  }

  async function clearToday() {
    if (!confirm("确定要清空今天的翻译消耗统计吗？缓存译文不会被删除。")) return;
    els.clearBtn.disabled = true;
    try {
      await chrome.runtime.sendMessage({ type: "LIT_CLEAR_USAGE" });
      await load();
    } finally {
      els.clearBtn.disabled = false;
    }
  }

  function bind() {
    els.refreshBtn.addEventListener("click", load);
    els.clearBtn.addEventListener("click", clearToday);
    els.optionsBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "LIT_OPEN_OPTIONS" });
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") load();
    });
  }

  bind();
  load();
})();
