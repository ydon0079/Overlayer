(function registerKieAdapter(global) {
  "use strict";

  const host = global.OverlayerHost;
  const { request, readJsonResponse, authorization, errorText } = host.api.transport;
  const UPLOAD_BASE_URL = "https://kieai.redpandaai.co";
  const ASPECT_PRESETS = {
    "1:1": "square_hd",
    "4:3": "landscape_4_3",
    "3:4": "portrait_4_3",
    "16:9": "landscape_16_9",
    "9:16": "portrait_16_9",
  };

  function assertKieSuccess(payload, fallback) {
    if (Number(payload && payload.code) !== 200 && payload && payload.success !== true) {
      throw new host.HostError(
        `KIE_${String(payload && payload.code || "API_ERROR")}`,
        errorText(payload, fallback || "Kie.ai 返回错误"),
        payload,
      );
    }
    return payload;
  }

  async function uploadPng(settings, bytes, fileName, signal) {
    let response;
    if (bytes.byteLength <= 7.5 * 1024 * 1024) {
      response = await request(`${UPLOAD_BASE_URL}/api/file-base64-upload`, {
        method: "POST",
        headers: {
          ...authorization(settings.token),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          base64Data: `data:image/png;base64,${host.imageCodec.bytesToBase64(bytes)}`,
          uploadPath: "overlayer/selections",
          fileName,
        }),
      }, 120000, signal);
    } else {
      const form = new FormData();
      form.append("file", new Blob([bytes], { type: "image/png" }), fileName);
      form.append("uploadPath", "overlayer/selections");
      form.append("fileName", fileName);
      response = await request(`${UPLOAD_BASE_URL}/api/file-stream-upload`, {
        method: "POST",
        headers: authorization(settings.token),
        body: form,
      }, 180000, signal);
    }
    const payload = assertKieSuccess(
      await readJsonResponse(response, "Kie.ai 临时文件上传失败"),
      "Kie.ai 临时文件上传失败",
    );
    const data = payload.data || {};
    return host.utils.assertHttpsImageUrl(
      data.downloadUrl || data.fileUrl,
      "Kie.ai 临时文件上传",
    );
  }

  function definition(modelId) {
    const current = host.providers.getModelDefinition("kie", modelId);
    if (!current) throw new host.HostError("INVALID_MODEL_ID", `Kie.ai 暂不支持模型：${modelId}`);
    return current;
  }

  function aspectValue(current, aspectRatio) {
    const ratio = String(aspectRatio || "1:1");
    if (!current.aspectPreset) return ratio;
    return ASPECT_PRESETS[ratio] || ASPECT_PRESETS["1:1"];
  }

  function generationPayload(current, input, referenceUrl, maskUrl) {
    const body = {
      prompt: String(input.prompt || "").trim(),
      ...(current.extraInput || {}),
    };
    body[current.imageField] = current.singleImage ? referenceUrl : [referenceUrl];
    if (current.maskField && maskUrl) body[current.maskField] = maskUrl;
    if (current.aspectField) body[current.aspectField] = aspectValue(current, input.aspectRatio);
    if (current.resolutionField) body[current.resolutionField] = String(input.outputResolution || "1K");
    if (current.qualityField) body[current.qualityField] = String(input.quality || current.capabilities.defaultQuality || "medium");
    if (current.qualityFromResolution) body.quality = input.outputResolution === "4K" ? "high" : "basic";
    return { model: current.id, input: body };
  }

  function parseResultJson(value) {
    if (!value) return null;
    if (typeof value === "object") return value;
    try { return JSON.parse(String(value)); }
    catch (_) { throw new host.HostError("KIE_INVALID_RESULT", "Kie.ai 返回了无法解析的任务结果"); }
  }

  function normalizeTask(payload, fallbackTaskId) {
    assertKieSuccess(payload, "Kie.ai 任务请求失败");
    const data = payload.data || {};
    const id = String(data.taskId || fallbackTaskId || "").trim();
    if (!id) throw new host.HostError("KIE_INVALID_TASK", "Kie.ai 未返回任务 ID");
    const providerState = String(data.state || "waiting").toLowerCase();
    const statusMap = {
      waiting: "running",
      queuing: "running",
      generating: "running",
      success: "succeeded",
      fail: "failed",
      failed: "failed",
      cancelled: "cancelled",
      canceled: "cancelled",
    };
    const status = statusMap[providerState] || "running";
    const result = parseResultJson(data.resultJson);
    const urls = result && Array.isArray(result.resultUrls) ? result.resultUrls : [];
    const url = String(urls.find((item) => typeof item === "string" && item.trim()) || "").trim();
    const progress = Number(data.progress);
    const normalized = {
      generation_id: id,
      status,
      progress: Number.isFinite(progress) ? Math.max(0, Math.min(1, progress / 100)) : null,
      poll_after_ms: 2500,
      output: url ? { url } : null,
      error: null,
    };
    if (status === "failed") {
      normalized.error = {
        code: String(data.failCode || "KIE_GENERATION_FAILED"),
        message: String(data.failMsg || payload.msg || "Kie.ai 模型生成失败"),
      };
    }
    if (status === "succeeded" && !url) {
      throw new host.HostError("KIE_RESULT_MISSING", "Kie.ai 任务成功但未返回图片地址");
    }
    return normalized;
  }

  async function createGeneration(settings, capture, input, localTaskId, signal) {
    if (!settings.token) throw new host.HostError("PROVIDER_CREDENTIAL_MISSING", "请先保存 Kie.ai API Key");
    const current = definition(String(input.model || "").trim());
    const imageBytes = await host.imageCodec.encodePngBytes(
      capture.pixels,
      capture.width,
      capture.height,
      capture.components,
    );
    if (signal && signal.aborted) throw new host.HostError("CANCELLED", "任务已取消");
    const referenceUrl = await uploadPng(settings, imageBytes, `${localTaskId}-selection.png`, signal);
    let maskUrl = "";
    if (current.maskField) {
      const maskBytes = await host.imageCodec.encodeSelectionMaskPng(capture.mask, capture.width, capture.height);
      maskUrl = await uploadPng(settings, maskBytes, `${localTaskId}-mask.png`, signal);
    }
    const response = await request(`${settings.apiBaseUrl}/api/v1/jobs/createTask`, {
      method: "POST",
      headers: {
        ...authorization(settings.token),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(generationPayload(current, input, referenceUrl, maskUrl)),
    }, 90000, signal);
    return normalizeTask(await readJsonResponse(response, "Kie.ai 创建图像任务失败"));
  }

  async function getGeneration(settings, generationId, signal) {
    const response = await request(
      `${settings.apiBaseUrl}/api/v1/jobs/recordInfo?taskId=${encodeURIComponent(generationId)}`,
      { method: "GET", headers: authorization(settings.token) },
      30000,
      signal,
    );
    return normalizeTask(await readJsonResponse(response, "Kie.ai 查询任务失败"), generationId);
  }

  async function downloadResult(_settings, generationId, output, target, signal) {
    const url = host.utils.assertHttpsImageUrl(output && output.url, `Kie.ai 任务 ${generationId}`);
    const response = await request(url, {
      method: "GET",
      headers: { Accept: "image/png, image/jpeg, image/webp, image/*" },
    }, 120000, signal);
    const bytes = await host.utils.readImageResponse(response, "Kie.ai 生成结果");
    return host.imageCodec.decodeAndFit(bytes, target.width, target.height);
  }

  host.api.registerAdapter("kie", {
    id: "kie",
    createGeneration,
    getGeneration,
    downloadResult,
    async cancelGeneration() {
      // Kie Market API 当前没有公开任务取消接口；本地停止轮询即可。
      return { cancelled: false };
    },
    generationPayload,
    normalizeTask,
  });
})(globalThis);
