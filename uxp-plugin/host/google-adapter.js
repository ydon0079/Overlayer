(function registerGoogleAdapter(global) {
  "use strict";

  const host = global.OverlayerHost;
  const { request, readJsonResponse, errorText } = host.api.transport;

  function headers(token) {
    return {
      "x-goog-api-key": token,
      "Content-Type": "application/json",
    };
  }

  function findImage(payload) {
    if (payload && payload.output_image && typeof payload.output_image.data === "string") {
      return payload.output_image;
    }
    const steps = Array.isArray(payload && payload.steps) ? payload.steps : [];
    for (let stepIndex = steps.length - 1; stepIndex >= 0; stepIndex -= 1) {
      const step = steps[stepIndex];
      if (!step || step.type !== "model_output" || !Array.isArray(step.content)) continue;
      for (let contentIndex = step.content.length - 1; contentIndex >= 0; contentIndex -= 1) {
        const content = step.content[contentIndex];
        if (content && content.type === "image" && typeof content.data === "string" && content.data.trim()) {
          return content;
        }
      }
    }
    return null;
  }

  function normalizeInteraction(payload) {
    const id = String(payload && payload.id || "").trim();
    const providerStatus = String(payload && payload.status || "in_progress").toLowerCase();
    const statusMap = {
      completed: "succeeded",
      in_progress: "running",
      queued: "running",
      cancelled: "cancelled",
      failed: "failed",
      incomplete: "failed",
      requires_action: "failed",
    };
    const status = statusMap[providerStatus] || "running";
    const image = findImage(payload);
    const normalized = {
      generation_id: id,
      status,
      progress: status === "succeeded" ? 1 : null,
      poll_after_ms: 1500,
      output: image ? {
        base64: image.data.trim(),
        mimeType: String(image.mime_type || "image/png"),
      } : null,
      error: null,
    };
    if (!id) throw new host.HostError("INVALID_API_RESPONSE", "Google Gemini 未返回 Interaction ID");
    if (status === "failed") {
      normalized.error = {
        code: `GOOGLE_${providerStatus.toUpperCase()}`,
        message: errorText(payload, providerStatus === "requires_action"
          ? "Google Gemini 请求需要额外操作，无法作为图片任务完成"
          : "Google Gemini 图片生成失败"),
      };
    }
    if (status === "succeeded" && !normalized.output) {
      throw new host.HostError("INVALID_API_RESPONSE", "Google Gemini 任务完成但未返回图片数据");
    }
    return normalized;
  }

  function generationPayload(input, referenceBase64) {
    const model = String(input.model || "").trim();
    const responseFormat = {
      type: "image",
      mime_type: "image/png",
      aspect_ratio: String(input.aspectRatio || "1:1"),
    };
    if (!model.startsWith("gemini-2.5-") && !model.includes("flash-lite-image")) {
      responseFormat.image_size = ["1K", "2K", "4K"].includes(input.outputResolution)
        ? input.outputResolution
        : "1K";
    }
    return {
      model,
      input: [
        { type: "text", text: String(input.prompt || "").trim() },
        { type: "image", mime_type: "image/png", data: referenceBase64 },
      ],
      response_format: responseFormat,
      background: true,
      store: true,
    };
  }

  async function createGeneration(settings, capture, input, _localTaskId, signal) {
    if (!settings.token) throw new host.HostError("PROVIDER_CREDENTIAL_MISSING", "请先保存 Google API Key");
    const referenceBase64 = await host.imageCodec.encodePngBase64(
      capture.pixels,
      capture.width,
      capture.height,
      capture.components,
    );
    if (signal && signal.aborted) throw new host.HostError("CANCELLED", "任务已取消");
    const response = await request(`${settings.apiBaseUrl}/v1beta/interactions`, {
      method: "POST",
      headers: headers(settings.token),
      body: JSON.stringify(generationPayload(input, referenceBase64)),
    }, 90000, signal);
    return normalizeInteraction(await readJsonResponse(response, "Google Gemini 图片请求失败"));
  }

  async function getGeneration(settings, generationId, signal) {
    const response = await request(
      `${settings.apiBaseUrl}/v1beta/interactions/${encodeURIComponent(generationId)}`,
      { method: "GET", headers: headers(settings.token) },
      30000,
      signal,
    );
    return normalizeInteraction(await readJsonResponse(response, "Google Gemini 任务查询失败"));
  }

  async function deleteInteraction(settings, generationId) {
    if (!generationId || !settings || !settings.token) return;
    try {
      await request(
        `${settings.apiBaseUrl}/v1beta/interactions/${encodeURIComponent(generationId)}`,
        { method: "DELETE", headers: headers(settings.token) },
        15000,
      );
    } catch (_) {
      // Deletion is privacy cleanup. A cleanup failure must not discard a valid image.
    }
  }

  async function downloadResult(_settings, generationId, output, target) {
    const encoded = String(output && output.base64 || "").trim();
    if (!encoded) throw new host.HostError("INVALID_API_RESPONSE", `Google Gemini 任务 ${generationId} 缺少图片数据`);
    return host.imageCodec.decodeAndFit(
      host.imageCodec.base64ToBytes(encoded),
      target.width,
      target.height,
    );
  }

  async function cancelGeneration(settings, generationId) {
    if (!generationId) return { cancelled: false };
    try {
      const response = await request(
        `${settings.apiBaseUrl}/v1beta/interactions/${encodeURIComponent(generationId)}/cancel`,
        { method: "POST", headers: headers(settings.token), body: "{}" },
        15000,
      );
      if (!response.ok) return { cancelled: false };
      return { cancelled: true };
    } catch (_) {
      return { cancelled: false };
    }
  }

  host.api.registerAdapter("google", {
    id: "google",
    createGeneration,
    getGeneration,
    downloadResult,
    cancelGeneration,
    cleanupGeneration: deleteInteraction,
    generationPayload,
    normalizeInteraction,
  });
})(globalThis);
