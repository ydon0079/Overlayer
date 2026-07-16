(function bootstrapOverlayerCore(global) {
  "use strict";

  const host = global.OverlayerHost = global.OverlayerHost || {};
  const CHANNEL = "overlayer.bridge.v2";
  const PROTOCOL_VERSION = 2;
  const LIMITS = Object.freeze({
    maxSelectionPixels: 4096 * 4096,
    maxImageEdge: 8192,
    maxResultBytes: 64 * 1024 * 1024,
    maxPromptLength: 4000,
  });

  class HostError extends Error {
    constructor(code, message, details) {
      super(message);
      this.name = "HostError";
      this.code = code || "HOST_ERROR";
      this.details = details || null;
    }
  }

  function makeId(prefix) {
    const random = Math.random().toString(36).slice(2, 10);
    return `${prefix || "id"}_${Date.now().toString(36)}_${random}`;
  }

  function errorMessage(error) {
    return error && error.message ? error.message : String(error || "未知错误");
  }

  function pad(value) {
    return String(value).padStart(2, "0");
  }

  function formatDateTime(timestamp) {
    const date = new Date(Number(timestamp) || Date.now());
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }

  function formatCompactTimestamp(timestamp) {
    const date = new Date(Number(timestamp) || Date.now());
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  }

  function serializeError(error) {
    return {
      code: error && error.code ? String(error.code) : "HOST_ERROR",
      message: errorMessage(error),
      details: error && error.details ? error.details : null,
    };
  }

  function normalizeMessage(value) {
    let message = value;
    if (typeof message === "string") {
      try { message = JSON.parse(message); }
      catch (_) { return null; }
    }
    if (!message || typeof message !== "object") return null;
    return message;
  }

  function isPrivateHostname(value) {
    const hostname = String(value || "").toLowerCase().replace(/^\[|\]$/g, "");
    if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
      return true;
    }
    if (hostname.includes(":")) {
      return true;
    }
    const parts = hostname.split(".");
    if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part))) return false;
    const numbers = parts.map(Number);
    if (numbers.some((part) => part < 0 || part > 255)) return true;
    const [first, second] = numbers;
    return first === 0
      || first === 10
      || first === 127
      || (first === 100 && second >= 64 && second <= 127)
      || (first === 169 && second === 254)
      || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168)
      || (first === 198 && (second === 18 || second === 19))
      || first >= 224;
  }

  function assertHttpsImageUrl(value, label) {
    let parsed;
    try { parsed = new URL(String(value || "").trim()); }
    catch (_) { throw new HostError("INVALID_RESULT_URL", `${label || "生成结果"}未返回有效图片地址`); }
    if (parsed.protocol !== "https:") {
      throw new HostError("INSECURE_RESULT_URL", `${label || "生成结果"}返回了非 HTTPS 图片地址`);
    }
    if (isPrivateHostname(parsed.hostname)) {
      throw new HostError("UNSAFE_RESULT_URL", `${label || "生成结果"}返回了本机或私有网络地址`);
    }
    return parsed.href;
  }

  async function readImageResponse(response, label) {
    if (!response || !response.ok) {
      const status = response ? response.status : "unknown";
      throw new HostError(`RESULT_HTTP_${status}`, `${label || "生成结果"}下载失败（HTTP ${status}）`);
    }
    if (response.url) assertHttpsImageUrl(response.url, label);
    const contentType = String(response.headers && response.headers.get
      ? response.headers.get("content-type") || ""
      : "").toLowerCase();
    if (contentType && !contentType.startsWith("image/") && !contentType.includes("octet-stream")) {
      throw new HostError("INVALID_RESULT_CONTENT_TYPE", `${label || "生成结果"}返回的内容不是图片`);
    }
    const contentLength = Number(response.headers && response.headers.get
      ? response.headers.get("content-length")
      : 0);
    if (Number.isFinite(contentLength) && contentLength > LIMITS.maxResultBytes) {
      throw new HostError("RESULT_IMAGE_TOO_LARGE", `生成结果不能超过 ${Math.round(LIMITS.maxResultBytes / 1024 / 1024)}MB`);
    }
    let bytes;
    if (response.body && typeof response.body.getReader === "function") {
      const reader = response.body.getReader();
      const chunks = [];
      let byteLength = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const value = chunk.value instanceof Uint8Array ? chunk.value : new Uint8Array(chunk.value);
        byteLength += value.byteLength;
        if (byteLength > LIMITS.maxResultBytes) {
          try { await reader.cancel(); } catch (_) { /* response is already being rejected */ }
          throw new HostError("RESULT_IMAGE_TOO_LARGE", `生成结果不能超过 ${Math.round(LIMITS.maxResultBytes / 1024 / 1024)}MB`);
        }
        chunks.push(value);
      }
      bytes = new Uint8Array(byteLength);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    if (!bytes.byteLength) throw new HostError("EMPTY_RESULT_IMAGE", "生成结果图片为空");
    if (bytes.byteLength > LIMITS.maxResultBytes) {
      throw new HostError("RESULT_IMAGE_TOO_LARGE", `生成结果不能超过 ${Math.round(LIMITS.maxResultBytes / 1024 / 1024)}MB`);
    }
    return bytes;
  }

  function sleep(milliseconds, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        reject(new HostError("CANCELLED", "任务已取消"));
        return;
      }
      let abortListener = null;
      const timer = setTimeout(() => {
        if (abortListener && signal && typeof signal.removeEventListener === "function") {
          signal.removeEventListener("abort", abortListener);
        }
        resolve();
      }, Math.max(0, milliseconds || 0));
      if (signal && typeof signal.addEventListener === "function") {
        abortListener = () => {
          clearTimeout(timer);
          if (typeof signal.removeEventListener === "function") signal.removeEventListener("abort", abortListener);
          reject(new HostError("CANCELLED", "任务已取消"));
        };
        signal.addEventListener("abort", abortListener, { once: true });
      }
    });
  }

  host.protocol = { CHANNEL, PROTOCOL_VERSION };
  host.limits = LIMITS;
  host.HostError = HostError;
  host.utils = {
    makeId,
    errorMessage,
    serializeError,
    normalizeMessage,
    assertHttpsImageUrl,
    readImageResponse,
    sleep,
    formatDateTime,
    formatCompactTimestamp,
  };
})(globalThis);
