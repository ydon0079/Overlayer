(function registerOpenAiAdapter(global) {
  "use strict";

  const host = global.OverlayerHost;
  const { request, readJsonResponse, authorization } = host.api.transport;
  const LEGACY_SIZES = {
    "1:1": "1024x1024",
    "3:2": "1536x1024",
    "2:3": "1024x1536",
  };

  function outputSize(model, aspectRatio, resolution) {
    if (!/^gpt-image-2(?:-|$)/.test(model)) return LEGACY_SIZES[aspectRatio] || LEGACY_SIZES["1:1"];
    const ratioSizes = host.api.GPT_OUTPUT_SIZES[aspectRatio] || host.api.GPT_OUTPUT_SIZES["1:1"];
    return ratioSizes[resolution] || ratioSizes["1K"];
  }

  function requestTimeout(input) {
    const minutes = Math.max(1, Number(input.timeout) || 10);
    return Math.min(30 * 60 * 1000, minutes * 60 * 1000);
  }

  function outputBytes(payload) {
    const item = Array.isArray(payload && payload.data) ? payload.data[0] : null;
    const encoded = item && typeof item.b64_json === "string" ? item.b64_json.trim() : "";
    if (!encoded) throw new host.HostError("INVALID_API_RESPONSE", "OpenAI 未返回生成图片的 Base64 数据");
    return host.imageCodec.base64ToBytes(encoded);
  }

  async function createGeneration(settings, capture, input, localTaskId, signal) {
    if (!settings.token) throw new host.HostError("PROVIDER_CREDENTIAL_MISSING", "请先保存 OpenAI API Key");
    const [imageBytes, maskBytes] = await Promise.all([
      host.imageCodec.encodePngBytes(capture.pixels, capture.width, capture.height, capture.components),
      host.imageCodec.encodeEditMaskPng(capture.mask, capture.width, capture.height),
    ]);
    if (imageBytes.byteLength >= 50 * 1024 * 1024 || maskBytes.byteLength >= 50 * 1024 * 1024) {
      throw new host.HostError("OPENAI_IMAGE_TOO_LARGE", "OpenAI 编辑图片和蒙版必须分别小于 50MB");
    }
    if (signal && signal.aborted) throw new host.HostError("CANCELLED", "任务已取消");

    const model = String(input.model || "gpt-image-2").trim();
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", String(input.prompt || "").trim());
    form.append("image[]", new Blob([imageBytes], { type: "image/png" }), "selection.png");
    form.append("mask", new Blob([maskBytes], { type: "image/png" }), "selection-mask.png");
    form.append("size", outputSize(model, input.aspectRatio || "1:1", input.outputResolution || "1K"));
    form.append("quality", String(input.quality || "auto"));
    form.append("output_format", "png");
    form.append("n", "1");

    const response = await request(`${settings.apiBaseUrl}/v1/images/edits`, {
      method: "POST",
      headers: authorization(settings.token),
      body: form,
    }, requestTimeout(input), signal);
    const payload = await readJsonResponse(response, "OpenAI 图片编辑请求失败");
    return {
      generation_id: String(payload.id || localTaskId || host.utils.makeId("openai")),
      status: "succeeded",
      progress: 1,
      poll_after_ms: 0,
      output: {
        bytes: outputBytes(payload),
        mimeType: "image/png",
      },
      error: null,
    };
  }

  async function downloadResult(_settings, generationId, output, target) {
    const bytes = output && output.bytes instanceof Uint8Array ? output.bytes : null;
    if (!bytes || !bytes.byteLength) {
      throw new host.HostError("INVALID_API_RESPONSE", `OpenAI 任务 ${generationId} 缺少图片数据`);
    }
    return host.imageCodec.decodeAndFit(bytes, target.width, target.height);
  }

  host.api.registerAdapter("openai", {
    id: "openai",
    createGeneration,
    downloadResult,
    async cancelGeneration() {
      // Images Edit 是单次 HTTP 请求；AbortController 负责本地取消。
      return { cancelled: false };
    },
    outputSize,
  });
})(globalThis);
