(function () {
  if (globalThis.__LIT_YOUTUBE_SUBTITLE_HOOK__) return;
  globalThis.__LIT_YOUTUBE_SUBTITLE_HOOK__ = true;

  const TARGET = /\/api\/timedtext\b/i;
  const MAX_CHARS = 2_000_000;

  function post(url, body, contentType) {
    if (!body || typeof body !== "string" || body.length > MAX_CHARS) return;
    let cues = [];
    try {
      cues = globalThis.LIT_TIMEDTEXT?.parse(body, contentType) || [];
    } catch {
      return;
    }
    if (!cues.length) return;
    window.postMessage(
      {
        source: "lit-youtube-hook",
        type: "timedtext",
        url: String(url || ""),
        cues
      },
      "*"
    );
  }

  function targetUrl(value) {
    try {
      const raw = typeof value === "string" ? value : value?.url || String(value || "");
      return { raw, match: TARGET.test(raw) };
    } catch {
      return { raw: "", match: false };
    }
  }

  const originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = function litFetch(input, init) {
      const promise = originalFetch.apply(this, arguments);
      const info = targetUrl(input);
      if (info.match) {
        promise
          .then((response) => {
            try {
              const clone = response.clone();
              const type = clone.headers.get("content-type") || "";
              clone
                .text()
                .then((body) => post(info.raw, body, type))
                .catch(() => {});
            } catch {
              // 响应不是可克隆的文本时忽略
            }
          })
          .catch(() => {});
      }
      return promise;
    };
  }

  const xhrProto = XMLHttpRequest.prototype;
  const originalOpen = xhrProto.open;
  const originalSend = xhrProto.send;

  xhrProto.open = function litOpen(method, url) {
    try {
      this.__litTimedtextUrl = String(url || "");
    } catch {
      this.__litTimedtextUrl = "";
    }
    return originalOpen.apply(this, arguments);
  };

  xhrProto.send = function litSend() {
    const url = this.__litTimedtextUrl || "";
    if (url && TARGET.test(url)) {
      this.addEventListener(
        "load",
        function onTimedtextLoad() {
          try {
            const body = this.responseText;
            const type = this.getResponseHeader("content-type") || "";
            post(url, body, type);
          } catch {
            // responseType 不是文本时忽略
          }
        },
        { once: true }
      );
    }
    return originalSend.apply(this, arguments);
  };
})();
