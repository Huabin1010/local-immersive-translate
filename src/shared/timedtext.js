(function () {
  const ENTITY_MAP = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " "
  };

  function decodeEntities(text) {
    return String(text || "")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(Number.parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, num) => safeCodePoint(Number.parseInt(num, 10)))
      .replace(/&([a-z]+);/gi, (match, name) => ENTITY_MAP[name.toLowerCase()] || match);
  }

  function safeCodePoint(value) {
    try {
      return String.fromCodePoint(value);
    } catch {
      return "";
    }
  }

  function stripTags(text) {
    return String(text || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<[^>]+>/g, "");
  }

  function normalizeCueText(text) {
    return String(text || "")
      .replace(/\u00a0/g, " ")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
      .filter(Boolean)
      .join("\n")
      .trim();
  }

  function cleanCueText(text, ambientRegex) {
    let value = String(text || "");
    if (ambientRegex) {
      try {
        value = value.replace(new RegExp(ambientRegex, "g"), " ");
      } catch {
        // 参考规则的正在表达式可能不兼容，忽略
      }
    }
    return normalizeCueText(value);
  }

  function parseTime(value, fallbackScale) {
    const raw = String(value || "").trim();
    if (!raw) return NaN;
    if (raw.includes(":")) {
      const parts = raw.replace(",", ".").split(":").map((part) => Number.parseFloat(part));
      if (parts.some((part) => !Number.isFinite(part))) return NaN;
      let seconds = 0;
      for (const part of parts) seconds = seconds * 60 + part;
      return seconds;
    }
    const number = Number.parseFloat(raw);
    return Number.isFinite(number) ? number * fallbackScale : NaN;
  }

  function parseJson3(input) {
    let data;
    try {
      data = typeof input === "string" ? JSON.parse(input) : input;
    } catch {
      return [];
    }
    const events = Array.isArray(data?.events) ? data.events : [];
    const cues = [];
    for (const event of events) {
      if (!event || event.aAppend) continue;
      const start = Number(event.tStartMs);
      const duration = Number(event.dDurationMs);
      if (!Number.isFinite(start)) continue;
      const text = (event.segs || [])
        .map((seg) => (seg && typeof seg.utf8 === "string" ? seg.utf8 : ""))
        .join("");
      const clean = normalizeCueText(text);
      if (!clean) continue;
      cues.push({
        start: start / 1000,
        end: (start + (Number.isFinite(duration) ? duration : 0)) / 1000,
        text: clean
      });
    }
    return cues;
  }

  function parseXml(input) {
    const source = String(input || "");
    const cues = [];
    const tagRegex = /<(text|p)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let match = tagRegex.exec(source);
    while (match) {
      const attrs = match[2] || "";
      const body = match[3] || "";
      const startRaw = /\bstart\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const durRaw = /\bdur\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const tRaw = /\bt\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const dRaw = /\bd\s*=\s*["']([^"']+)["']/i.exec(attrs);
      const start = startRaw ? parseTime(startRaw[1], 1) : tRaw ? parseTime(tRaw[1], 0.001) : NaN;
      const duration = durRaw ? parseTime(durRaw[1], 1) : dRaw ? parseTime(dRaw[1], 0.001) : 0;
      if (!Number.isFinite(start)) {
        match = tagRegex.exec(source);
        continue;
      }
      const text = normalizeCueText(decodeEntities(stripTags(body)));
      if (text) cues.push({ start, end: start + (Number.isFinite(duration) ? duration : 0), text });
      match = tagRegex.exec(source);
    }
    return cues;
  }

  function parseVtt(input) {
    const source = String(input || "").replace(/\r\n?/g, "\n");
    const blocks = source.split(/\n{2,}/);
    const cues = [];
    for (const block of blocks) {
      const lines = block.split("\n").filter((line) => line.trim());
      const timingIndex = lines.findIndex((line) => line.includes("-->"));
      if (timingIndex < 0) continue;
      const timing = lines[timingIndex].split("-->");
      const start = parseTime(timing[0], 1);
      const end = parseTime((timing[1] || "").trim().split(/\s+/)[0], 1);
      if (!Number.isFinite(start)) continue;
      const text = normalizeCueText(
        decodeEntities(stripTags(lines.slice(timingIndex + 1).join("\n")))
      );
      if (text) cues.push({ start, end: Number.isFinite(end) ? end : start + 2, text });
    }
    return cues;
  }

  function normalizeCues(cues) {
    const list = (Array.isArray(cues) ? cues : [])
      .filter((cue) => cue && Number.isFinite(cue.start) && cue.text)
      .map((cue) => ({
        start: cue.start,
        end: Number.isFinite(cue.end) && cue.end > cue.start ? cue.end : cue.start + 2,
        text: normalizeCueText(cue.text)
      }))
      .filter((cue) => cue.text)
      .sort((a, b) => a.start - b.start);

    // 去掉与上一条完全重复的滚动字幕，避免时间轴里出现大量重复文本
    const out = [];
    for (const cue of list) {
      const previous = out[out.length - 1];
      if (previous && previous.text === cue.text && cue.start - previous.end < 0.15) {
        previous.end = Math.max(previous.end, cue.end);
        continue;
      }
      out.push(cue);
    }
    return out;
  }

  function parse(input, contentType) {
    const text = String(input || "");
    if (!text.trim()) return [];
    if (/^\s*\{/.test(text) && text.includes("\"events\"")) return normalizeCues(parseJson3(text));
    if (/^\s*WEBVTT/i.test(text)) return normalizeCues(parseVtt(text));
    if (text.includes("<text") || text.includes("<p ") || text.includes("<transcript")) {
      const cues = parseXml(text);
      if (cues.length) return normalizeCues(cues);
    }
    if ((contentType || "").includes("json")) return normalizeCues(parseJson3(text));
    if ((contentType || "").includes("vtt")) return normalizeCues(parseVtt(text));
    return normalizeCues(parseXml(text));
  }

  globalThis.LIT_TIMEDTEXT = {
    parse,
    parseJson3,
    parseXml,
    parseVtt,
    normalizeCues,
    normalizeCueText,
    cleanCueText,
    decodeEntities
  };
})();
