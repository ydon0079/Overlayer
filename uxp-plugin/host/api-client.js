(function bootstrapApiClient(global) {
  "use strict";

  const host = global.OverlayerHost;
  const adapters = new Map();
  const GPT_VIP_SIZES = {
    "1:1": { "1K": "1024x1024", "2K": "2048x2048", "4K": "2880x2880" },
    "16:9": { "1K": "1280x720", "2K": "2048x1152", "4K": "3840x2160" },
    "9:16": { "1K": "720x1280", "2K": "1152x2048", "4K": "2160x3840" },
    "4:3": { "1K": "1152x864", "2K": "2304x1728", "4K": "3264x2448" },
    "3:4": { "1K": "864x1152", "2K": "1728x2304", "4K": "2448x3264" },
    "3:2": { "1K": "1536x1024", "2K": "2048x1360", "4K": "3504x2336" },
    "2:3": { "1K": "1024x1536", "2K": "1360x2048", "4K": "2336x3504" },
    "5:4": { "1K": "1120x896", "2K": "2240x1792", "4K": "3200x2560" },
    "4:5": { "1K": "896x1120", "2K": "1792x2240", "4K": "2560x3200" },
    "21:9": { "1K": "1456x624", "2K": "2912x1248", "4K": "3840x1648" },
    "9:21": { "1K": "624x1456", "2K": "1248x2912", "4K": "1648x3840" },
    "2:1": { "1K": "1536x768", "2K": "3072x1536", "4K": "3840x1920" },
    "1:2": { "1K": "768x1536", "2K": "1536x3072", "4K": "1920x3840" },
  };

  function authorization(token) {
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  function errorText(payload, fallback) {
    const error = payload && payload.error;
    if (typeof error === "string" && error.trim()) return error.trim();
    if (error && typeof error.message === "string" && error.message.trim()) return error.message.trim();
    if (payload && typeof payload.message === "string" && payload.message.trim()) return payload.message.trim();
    if (payload && typeof payload.msg === "string" && payload.msg.trim()) return payload.msg.trim();
    return fallback;
  }

  async function request(url, options, timeoutMs, externalSignal) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timeout = null;
    let abortListener = null;
    if (controller) {
      if (externalSignal && externalSignal.aborted) controller.abort();
      if (externalSignal && typeof externalSignal.addEventListener === "function") {
        abortListener = () => controller.abort();
        externalSignal.addEventListener("abort", abortListener, { once: true });
      }
      timeout = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 60000));
    }
    try {
      return await fetch(url, { ...options, signal: controller ? controller.signal : undefined });
    } catch (error) {
      if (externalSignal && externalSignal.aborted) {
        throw new host.HostError("CANCELLED", "任务已取消");
      }
      if (controller && controller.signal.aborted) {
        throw new host.HostError("NETWORK_TIMEOUT", "网络请求超时");
      }
      throw new host.HostError("NETWORK_ERROR", host.utils.errorMessage(error));
    } finally {
      if (timeout) clearTimeout(timeout);
      if (abortListener && externalSignal && typeof externalSignal.removeEventListener === "function") {
        externalSignal.removeEventListener("abort", abortListener);
      }
    }
  }

  async function readJsonResponse(response, fallbackMessage) {
    let payload = null;
    try { payload = await response.json(); }
    catch (_) { payload = null; }
    if (!response.ok) {
      const apiError = payload && payload.error;
      throw new host.HostError(
        apiError && typeof apiError === "object" && apiError.code
          ? String(apiError.code)
          : `HTTP_${response.status}`,
        errorText(payload, fallbackMessage || `API 请求失败（HTTP ${response.status}）`),
        { status: response.status, payload },
      );
    }
    if (!payload || typeof payload !== "object") {
      throw new host.HostError("INVALID_API_RESPONSE", "API 返回了无法解析的 JSON 数据");
    }
    return payload;
  }

  function registerAdapter(providerId, adapter) {
    const id = String(providerId || "").trim();
    if (!id || !adapter || typeof adapter.createGeneration !== "function") {
      throw new host.HostError("INVALID_PROVIDER_ADAPTER", `供应商适配器无效：${id || "unknown"}`);
    }
    adapters.set(id, adapter);
  }

  function getAdapter(providerId) {
    const id = String(providerId || "grsai").trim();
    const adapter = adapters.get(id);
    if (!adapter) throw new host.HostError("PROVIDER_ADAPTER_NOT_FOUND", `未加载供应商适配器：${id}`);
    return adapter;
  }

  function normalizeGeneration(payload) {
    const id = String(payload.id || payload.generation_id || "").trim();
    const originalStatus = String(payload.status || "running").trim().toLowerCase();
    const status = originalStatus === "violation" ? "failed" : originalStatus;
    const result = Array.isArray(payload.results)
      ? payload.results.find((item) => item && typeof item.url === "string" && item.url.trim())
      : null;
    const progressValue = Number(payload.progress);
    const normalized = {
      generation_id: id,
      status,
      progress: Number.isFinite(progressValue) ? Math.max(0, Math.min(1, progressValue / 100)) : null,
      poll_after_ms: 1500,
      output: result ? { url: result.url.trim() } : null,
      error: null,
    };
    if (status === "failed") {
      normalized.error = {
        code: originalStatus === "violation" ? "CONTENT_VIOLATION" : "GENERATION_FAILED",
        message: errorText(payload, originalStatus === "violation" ? "请求未通过供应商内容检查" : "模型生成失败"),
      };
    }
    if (!id) throw new host.HostError("INVALID_API_RESPONSE", "Grsai 未返回任务 ID");
    if (status === "succeeded" && !normalized.output) {
      throw new host.HostError("INVALID_API_RESPONSE", "Grsai 任务成功但未返回图片 URL");
    }
    return normalized;
  }

  function gptVipSize(aspectRatio, resolution) {
    const sizes = GPT_VIP_SIZES[aspectRatio] || GPT_VIP_SIZES["1:1"];
    return sizes[resolution] || sizes["1K"];
  }

  function generationPayload(input, referenceImage) {
    const model = String(input.model || "").trim();
    const aspectRatio = String(input.aspectRatio || "1:1").trim();
    const outputResolution = ["1K", "2K", "4K"].includes(input.outputResolution)
      ? input.outputResolution
      : "1K";
    const payload = {
      model,
      prompt: String(input.prompt || "").trim(),
      images: [referenceImage],
      aspectRatio: model === "gpt-image-2-vip"
        ? gptVipSize(aspectRatio, outputResolution)
        : aspectRatio,
      replyType: "async",
    };
    if (model.startsWith("nano-banana")) payload.imageSize = outputResolution;
    return payload;
  }

  const grsaiAdapter = {
    id: "grsai",
    generationPayload,
    async createGeneration(settings, capture, input, _localTaskId, signal) {
      if (!settings.token) throw new host.HostError("PROVIDER_CREDENTIAL_MISSING", "请先保存 Grsai API Key");
      const referenceImage = await host.imageCodec.encodePngDataUrl(
        capture.pixels,
        capture.width,
        capture.height,
        capture.components,
      );
      if (signal && signal.aborted) throw new host.HostError("CANCELLED", "任务已取消");
      const response = await request(`${settings.apiBaseUrl}/v1/api/generate`, {
        method: "POST",
        headers: {
          ...authorization(settings.token),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(generationPayload(input, referenceImage)),
      }, 90000, signal);
      return normalizeGeneration(await readJsonResponse(response));
    },
    async getGeneration(settings, generationId, signal) {
      const response = await request(
        `${settings.apiBaseUrl}/v1/api/result?id=${encodeURIComponent(generationId)}`,
        { method: "GET", headers: authorization(settings.token) },
        30000,
        signal,
      );
      return normalizeGeneration(await readJsonResponse(response));
    },
    async downloadResult(_settings, generationId, output, target, signal) {
      const url = host.utils.assertHttpsImageUrl(output && output.url, `Grsai 任务 ${generationId}`);
      const response = await request(url, {
        method: "GET",
        headers: { Accept: "image/png, image/jpeg, image/webp, image/*" },
      }, 120000, signal);
      const bytes = await host.utils.readImageResponse(response, "Grsai 生成结果");
      return host.imageCodec.decodeAndFit(bytes, target.width, target.height);
    },
    async cancelGeneration() {
      // Grsai 当前异步协议没有公开远程取消接口；本地停止轮询即可。
      return { cancelled: false };
    },
  };

  registerAdapter("grsai", grsaiAdapter);

  host.api = {
    registerAdapter,
    getAdapter,
    createGeneration(settings, capture, input, localTaskId, signal) {
      return getAdapter(settings.providerId).createGeneration(settings, capture, input, localTaskId, signal);
    },
    getGeneration(settings, generationId, signal) {
      const adapter = getAdapter(settings.providerId);
      if (typeof adapter.getGeneration !== "function") {
        throw new host.HostError("PROVIDER_POLL_UNSUPPORTED", "当前供应商不支持异步任务查询");
      }
      return adapter.getGeneration(settings, generationId, signal);
    },
    downloadResult(settings, generationId, output, target, signal) {
      return getAdapter(settings.providerId).downloadResult(settings, generationId, output, target, signal);
    },
    cancelGeneration(settings, generationId) {
      const adapter = getAdapter(settings.providerId);
      return typeof adapter.cancelGeneration === "function"
        ? adapter.cancelGeneration(settings, generationId)
        : Promise.resolve({ cancelled: false });
    },
    cleanupGeneration(settings, generationId) {
      const adapter = getAdapter(settings.providerId);
      return typeof adapter.cleanupGeneration === "function"
        ? adapter.cleanupGeneration(settings, generationId)
        : Promise.resolve();
    },
    generationPayload,
    GPT_OUTPUT_SIZES: GPT_VIP_SIZES,
    transport: { request, readJsonResponse, authorization, errorText },
  };
})(globalThis);
