(function bootstrapProviderRegistry(global) {
  "use strict";

  const host = global.OverlayerHost;
  const GPT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "9:21", "2:1", "1:2"];
  const GOOGLE_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9"];
  const GOOGLE_WIDE_RATIOS = [...GOOGLE_RATIOS, "1:4", "4:1", "1:8", "8:1"];
  const KIE_GPT_RATIOS = [...GPT_RATIOS, "3:1", "1:3"];
  const KIE_MODELS = [
    {
      id: "gpt-image-2-image-to-image",
      name: "GPT Image 2 · 图生图",
      description: "Kie.ai GPT Image 2 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/gpt/gpt-image-2-image-to-image",
      imageField: "input_urls",
      aspectField: "aspect_ratio",
      resolutionField: "resolution",
      capabilities: {
        group: "gpt",
        resolutions: ["1K", "2K", "4K"],
        defaultResolution: "1K",
        aspectRatios: KIE_GPT_RATIOS,
        resolutionLimits: { "1:1": ["1K", "2K"], "5:4": ["1K"], "4:5": ["1K"] },
        qualities: [],
        defaultQuality: null,
        parameterHint: "选区参考图将先上传到 Kie.ai 临时文件服务，再由 GPT Image 2 图生图任务处理。",
      },
    },
    {
      id: "gpt-image/1.5-image-to-image",
      name: "GPT Image 1.5 · 图生图",
      description: "Kie.ai GPT Image 1.5 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/gpt-image/1-5-image-to-image",
      imageField: "input_urls",
      aspectField: "aspect_ratio",
      qualityField: "quality",
      capabilities: {
        group: "gpt",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: ["1:1", "3:2", "2:3"],
        qualities: ["medium", "high"],
        qualityLabels: { medium: "Medium · 均衡", high: "High · 精细" },
        defaultQuality: "medium",
        parameterHint: "GPT Image 1.5 支持 Medium 与 High 两档质量，输出比例为 1:1、3:2 或 2:3。",
      },
    },
    {
      id: "nano-banana-2",
      name: "Nano Banana 2",
      description: "Kie.ai Nano Banana 2 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/google/nanobanana2",
      imageField: "image_input",
      aspectField: "aspect_ratio",
      resolutionField: "resolution",
      extraInput: { output_format: "png" },
      capabilities: {
        group: "banana",
        resolutions: ["1K", "2K", "4K"],
        defaultResolution: "1K",
        aspectRatios: GOOGLE_WIDE_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "支持最多 14 张参考图；Overlayer 会提交当前选区参考图并在 Photoshop 中保留原选区蒙版。",
      },
    },
    {
      id: "nano-banana-2-lite",
      name: "Nano Banana 2 Lite",
      description: "Kie.ai Nano Banana 2 Lite 快速图像编辑模型",
      document: "https://docs.kie.ai/market/google/nano-banana-2-lite",
      imageField: "image_urls",
      aspectField: "aspect_ratio",
      capabilities: {
        group: "banana",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: GOOGLE_WIDE_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Lite 线路不提供分辨率参数，Overlayer 按当前选区比例提交参考图。",
      },
    },
    {
      id: "nano-banana-pro",
      name: "Nano Banana Pro",
      description: "Kie.ai Nano Banana Pro 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/google/pro-image-to-image",
      imageField: "image_input",
      aspectField: "aspect_ratio",
      resolutionField: "resolution",
      extraInput: { output_format: "png" },
      capabilities: {
        group: "banana",
        resolutions: ["1K", "2K", "4K"],
        defaultResolution: "1K",
        aspectRatios: GOOGLE_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Nano Banana Pro 支持 1K、2K、4K，并使用当前选区作为图像参考。",
      },
    },
    {
      id: "google/nano-banana-edit",
      name: "Nano Banana Edit",
      description: "Kie.ai Nano Banana 专用图像编辑模型",
      document: "https://docs.kie.ai/market/google/nano-banana-edit",
      imageField: "image_urls",
      aspectField: "aspect_ratio",
      extraInput: { output_format: "png" },
      capabilities: {
        group: "banana",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: GOOGLE_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Nano Banana Edit 专用于参考图编辑，Kie.ai 当前不提供独立分辨率参数。",
      },
    },
    {
      id: "bytedance/seedream-v4-edit",
      name: "Seedream 4.0 Edit",
      description: "Kie.ai Seedream 4.0 图像编辑模型",
      document: "https://docs.kie.ai/market/seedream/seedream-v4-edit",
      imageField: "image_urls",
      aspectField: "image_size",
      aspectPreset: true,
      resolutionField: "image_resolution",
      extraInput: { max_images: 1 },
      capabilities: {
        group: "seedream",
        resolutions: ["1K", "2K", "4K"],
        defaultResolution: "1K",
        aspectRatios: ["1:1", "4:3", "3:4", "16:9", "9:16"],
        qualities: [],
        defaultQuality: null,
        parameterHint: "Seedream 4.0 使用标准画幅预设，并支持 1K、2K、4K 图像编辑。",
      },
    },
    {
      id: "seedream/4.5-edit",
      name: "Seedream 4.5 Edit",
      description: "Kie.ai Seedream 4.5 图像编辑模型",
      document: "https://docs.kie.ai/market/seedream/4-5-edit",
      imageField: "image_urls",
      aspectField: "aspect_ratio",
      qualityFromResolution: true,
      capabilities: {
        group: "seedream",
        resolutions: ["2K", "4K"],
        defaultResolution: "2K",
        aspectRatios: ["1:1", "4:3", "3:4", "16:9", "9:16", "2:3", "3:2", "21:9"],
        qualities: [],
        defaultQuality: null,
        parameterHint: "Seedream 4.5 的 Basic 对应 2K，High 对应 4K；Overlayer 会根据分辨率自动转换。",
      },
    },
    {
      id: "seedream/5-pro-image-to-image",
      name: "Seedream 5.0 Pro · 图生图",
      description: "Kie.ai Seedream 5.0 Pro 图像编辑模型",
      document: "https://docs.kie.ai/market/seedream/5-pro-image-to-image",
      imageField: "image_urls",
      aspectField: "aspect_ratio",
      qualityFromResolution: true,
      extraInput: { output_format: "png" },
      capabilities: {
        group: "seedream",
        resolutions: ["2K", "4K"],
        defaultResolution: "2K",
        aspectRatios: ["1:1", "4:3", "3:4", "16:9", "9:16", "2:3", "3:2", "21:9"],
        qualities: [],
        defaultQuality: null,
        parameterHint: "Seedream 5.0 Pro 的 Basic 对应 2K，High 对应 4K。",
      },
    },
    {
      id: "flux-2/pro-image-to-image",
      name: "Flux 2 Pro · 图生图",
      description: "Kie.ai Flux 2 Pro 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/flux2/pro-image-to-image",
      imageField: "input_urls",
      aspectField: "aspect_ratio",
      resolutionField: "resolution",
      capabilities: {
        group: "flux",
        resolutions: ["1K", "2K"],
        defaultResolution: "1K",
        aspectRatios: GPT_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Flux 2 Pro 支持 1K、2K 图生图，选区参考图将作为第一张输入图。",
      },
    },
    {
      id: "flux-2/flex-image-to-image",
      name: "Flux 2 Flex · 图生图",
      description: "Kie.ai Flux 2 Flex 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/flux2/flex-image-to-image",
      imageField: "input_urls",
      aspectField: "aspect_ratio",
      resolutionField: "resolution",
      capabilities: {
        group: "flux",
        resolutions: ["1K", "2K"],
        defaultResolution: "1K",
        aspectRatios: GPT_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Flux 2 Flex 支持 1K、2K 图生图，适合快速参考图变换。",
      },
    },
    {
      id: "grok-imagine/image-to-image",
      name: "Grok Imagine · 图生图",
      description: "Kie.ai Grok Imagine 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/grok-imagine/image-to-image",
      imageField: "image_urls",
      capabilities: {
        group: "other",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: GPT_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Grok Imagine 当前由参考图决定基础画幅，最终结果仍会适配 Photoshop 选区。",
      },
    },
    {
      id: "qwen/image-to-image",
      name: "Qwen · 图生图",
      description: "Kie.ai Qwen 图像生成与编辑模型",
      document: "https://docs.kie.ai/market/qwen/image-to-image",
      imageField: "image_url",
      singleImage: true,
      extraInput: { strength: 0.8, output_format: "png", acceleration: "none", num_inference_steps: 30, guidance_scale: 2.5, enable_safety_checker: true },
      capabilities: {
        group: "other",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: GPT_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Qwen 图生图使用当前选区参考图，并采用均衡的默认推理参数。",
      },
    },
    {
      id: "qwen/image-edit",
      name: "Qwen · 图片编辑",
      description: "Kie.ai Qwen 专用图像编辑模型",
      document: "https://docs.kie.ai/market/qwen/image-edit",
      imageField: "image_url",
      singleImage: true,
      aspectField: "image_size",
      aspectPreset: true,
      extraInput: { acceleration: "none", num_inference_steps: 25, guidance_scale: 4, sync_mode: false, enable_safety_checker: true, output_format: "png" },
      capabilities: {
        group: "other",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: ["1:1", "4:3", "3:4", "16:9", "9:16"],
        qualities: [],
        defaultQuality: null,
        parameterHint: "Qwen 图片编辑使用标准画幅预设和均衡的默认推理参数。",
      },
    },
    {
      id: "qwen2/image-edit",
      name: "Qwen 2 · 图片编辑",
      description: "Kie.ai Qwen 2 图像编辑模型",
      document: "https://docs.kie.ai/market/qwen2/image-edit",
      imageField: "image_url",
      singleImage: true,
      aspectField: "image_size",
      extraInput: { output_format: "png" },
      capabilities: {
        group: "other",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"],
        qualities: [],
        defaultQuality: null,
        parameterHint: "Qwen 2 图片编辑支持常用横竖画幅，使用当前选区作为单张参考图。",
      },
    },
    {
      id: "ideogram/v3-remix",
      name: "Ideogram V3 Remix",
      description: "Kie.ai Ideogram V3 参考图重混模型",
      document: "https://docs.kie.ai/market/ideogram/v3-remix",
      imageField: "image_url",
      singleImage: true,
      aspectField: "image_size",
      aspectPreset: true,
      extraInput: { rendering_speed: "BALANCED", style: "AUTO", expand_prompt: true, num_images: "1", strength: 0.8 },
      capabilities: {
        group: "other",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: ["1:1", "4:3", "3:4", "16:9", "9:16"],
        qualities: [],
        defaultQuality: null,
        parameterHint: "Ideogram V3 Remix 使用均衡渲染和 0.8 参考图强度。",
      },
    },
    {
      id: "ideogram/v3-edit",
      name: "Ideogram V3 Edit",
      description: "Kie.ai Ideogram V3 蒙版图像编辑模型",
      document: "https://docs.kie.ai/market/ideogram/v3-edit",
      imageField: "image_url",
      singleImage: true,
      maskField: "mask_url",
      extraInput: { rendering_speed: "BALANCED", expand_prompt: true },
      capabilities: {
        group: "other",
        resolutions: ["1K"],
        defaultResolution: "1K",
        aspectRatios: GPT_RATIOS,
        qualities: [],
        defaultQuality: null,
        parameterHint: "Ideogram V3 Edit 会同时上传选区参考图和选区蒙版，再将结果按原蒙版回传。",
      },
    },
  ];
  const PROVIDERS = [
    {
      id: "kie",
      name: "Kie.ai",
      protocol: "kie-market-async",
      supportsBalance: true,
      modelCatalogRequiresCredential: false,
      credentialLabel: "Kie.ai API Key",
      defaultNodeId: "global",
      nodes: [{ id: "global", name: "全球节点", baseUrl: "https://api.kie.ai" }],
    },
    {
      id: "grsai",
      name: "Grsai",
      protocol: "grsai-async",
      supportsBalance: true,
      modelCatalogRequiresCredential: false,
      credentialLabel: "Grsai API Key",
      defaultNodeId: "global",
      nodes: [
        { id: "global", name: "全球节点", baseUrl: "https://grsaiapi.com" },
        { id: "china", name: "国内节点", baseUrl: "https://grsai.dakka.com.cn" },
      ],
    },
    {
      id: "openai",
      name: "OpenAI",
      protocol: "openai-images",
      supportsBalance: false,
      modelCatalogRequiresCredential: true,
      credentialLabel: "OpenAI API Key",
      defaultNodeId: "official",
      nodes: [{ id: "official", name: "API 节点", baseUrl: "https://api.openai.com" }],
    },
    {
      id: "google",
      name: "Google",
      protocol: "google-interactions",
      supportsBalance: false,
      modelCatalogRequiresCredential: true,
      credentialLabel: "Google API Key",
      defaultNodeId: "official",
      nodes: [{ id: "official", name: "API 节点", baseUrl: "https://generativelanguage.googleapis.com" }],
    },
  ];

  function provider(providerId) {
    const match = PROVIDERS.find((item) => item.id === providerId);
    if (!match) throw new host.HostError("PROVIDER_NOT_FOUND", `不支持的 API 供应商：${providerId}`);
    return match;
  }

  function node(providerId, nodeId) {
    const current = provider(providerId);
    const match = current.nodes.find((item) => item.id === (nodeId || current.defaultNodeId));
    if (!match) throw new host.HostError("PROVIDER_NODE_NOT_FOUND", `不支持的服务节点：${nodeId}`);
    return match;
  }

  function providerError(payload, fallback) {
    const error = payload && payload.error;
    if (typeof error === "string" && error.trim()) return error.trim();
    if (error && typeof error.message === "string" && error.message.trim()) return error.message.trim();
    if (payload && typeof payload.message === "string" && payload.message.trim()) return payload.message.trim();
    if (payload && typeof payload.msg === "string" && payload.msg.trim()) return payload.msg.trim();
    return fallback;
  }

  async function fetchJson(url, options, timeoutMs, timeoutMessage) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 15000))
      : null;
    let response;
    try {
      response = await fetch(url, { ...options, signal: controller ? controller.signal : undefined });
    } catch (error) {
      const code = controller && controller.signal.aborted ? "PROVIDER_TIMEOUT" : "PROVIDER_NETWORK_ERROR";
      const message = code === "PROVIDER_TIMEOUT"
        ? (timeoutMessage || "供应商请求超时")
        : `无法连接模型供应商：${host.utils.errorMessage(error)}`;
      throw new host.HostError(code, message);
    } finally {
      if (timer) clearTimeout(timer);
    }

    let payload;
    try { payload = await response.json(); }
    catch (_) { throw new host.HostError("PROVIDER_INVALID_RESPONSE", "供应商返回了无法解析的数据"); }
    if (!response.ok) {
      throw new host.HostError(
        `PROVIDER_HTTP_${response.status}`,
        providerError(payload, `供应商请求失败（HTTP ${response.status}）`),
        { status: response.status },
      );
    }
    if (!payload || typeof payload !== "object") {
      throw new host.HostError("PROVIDER_INVALID_RESPONSE", "供应商返回了无效数据");
    }
    return payload;
  }

  async function requestGrsaiJson(url, options, timeoutMs) {
    const payload = await fetchJson(url, options, timeoutMs, "获取 Grsai 数据超时");
    if (Number(payload.code) !== 0) {
      throw new host.HostError("PROVIDER_API_ERROR", providerError(payload, "供应商返回错误"), payload);
    }
    return payload;
  }

  function publicProvider(item) {
    return {
      id: item.id,
      name: item.name,
      protocol: item.protocol,
      supportsBalance: item.supportsBalance === true,
      modelCatalogRequiresCredential: item.modelCatalogRequiresCredential === true,
      credentialLabel: item.credentialLabel,
      defaultNodeId: item.defaultNodeId,
      nodes: item.nodes.map((providerNode) => ({ id: providerNode.id, name: providerNode.name })),
    };
  }

  function normalizeGrsaiModel(item) {
    return {
      id: String(item.name || "").trim(),
      name: String(item.name || "").trim(),
      description: String(item.desc || "").trim(),
      maintenance: String(item.maintenance || "").trim(),
      credits: Number.isFinite(Number(item.credits)) ? Number(item.credits) : null,
      priceExample: String(item.priceExample || "").trim(),
      document: String(item.document || "").trim(),
      upstreamModel: String(item.model || "").trim(),
    };
  }

  function openAiCapabilities(modelId) {
    const modern = /^gpt-image-2(?:-|$)/.test(modelId);
    return {
      group: "gpt",
      resolutions: modern ? ["1K", "2K", "4K"] : ["1K"],
      defaultResolution: "1K",
      aspectRatios: modern ? GPT_RATIOS : ["1:1", "3:2", "2:3"],
      qualities: ["auto", "low", "medium", "high"],
      defaultQuality: "auto",
      parameterHint: "通过 OpenAI Images Edit 提交参考图和 Photoshop 选区蒙版。",
    };
  }

  function normalizeOpenAiModel(item) {
    const id = String(item && item.id || "").trim();
    return {
      id,
      name: id,
      description: /^gpt-image-2(?:-|$)/.test(id)
        ? "OpenAI GPT Image 2 图片生成与编辑模型"
        : "OpenAI GPT Image 图片模型",
      maintenance: "",
      credits: null,
      priceExample: "",
      document: "https://developers.openai.com/api/docs/guides/image-generation",
      upstreamModel: id,
      capabilities: openAiCapabilities(id),
    };
  }

  function googleCapabilities(modelId) {
    const fixed1K = modelId.startsWith("gemini-2.5-") || modelId.includes("flash-lite-image");
    const wide = modelId.startsWith("gemini-3.1-flash-image");
    return {
      group: "banana",
      resolutions: fixed1K ? ["1K"] : ["1K", "2K", "4K"],
      defaultResolution: fixed1K ? "1K" : "2K",
      aspectRatios: wide ? GOOGLE_WIDE_RATIOS : GOOGLE_RATIOS,
      qualities: [],
      defaultQuality: null,
      parameterHint: "通过 Google Gemini Interactions API 提交选区参考图；最终范围由 Photoshop 蒙版控制。",
    };
  }

  function normalizeGoogleModel(item) {
    const fullName = String(item && item.name || "").trim();
    const id = fullName.replace(/^models\//, "");
    return {
      id,
      name: String(item && item.displayName || id).trim(),
      description: String(item && item.description || "Google Gemini 图片生成与编辑模型").trim(),
      maintenance: "",
      credits: null,
      priceExample: "",
      document: "https://ai.google.dev/gemini-api/docs/image-generation",
      upstreamModel: fullName || id,
      capabilities: googleCapabilities(id),
    };
  }

  function normalizeKieModel(item) {
    return {
      id: item.id,
      name: item.name,
      description: item.description,
      maintenance: "",
      credits: null,
      priceExample: "",
      document: item.document,
      upstreamModel: item.id,
      capabilities: item.capabilities,
    };
  }

  function requireCredential(current, apiKey) {
    const key = String(apiKey || "").trim();
    if (!key) throw new host.HostError("PROVIDER_CREDENTIAL_MISSING", `请先在设置中保存 ${current.credentialLabel}`);
    return key;
  }

  function list() {
    return PROVIDERS.map(publicProvider);
  }

  async function listGrsaiModels(current, currentNode) {
    const payload = await requestGrsaiJson(`${currentNode.baseUrl}/client/serverGrsai/getModelList`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    }, 15000);
    const source = payload.data && payload.data.list;
    if (!Array.isArray(source)) throw new host.HostError("PROVIDER_INVALID_MODEL_LIST", "供应商响应中缺少模型列表");
    const models = source
      .map(normalizeGrsaiModel)
      .filter((item) => /^(gpt-image-|nano-banana(?:-|$))/.test(item.id));
    if (!models.length) throw new host.HostError("PROVIDER_EMPTY_MODEL_LIST", "供应商当前没有返回 GPT Image 或 Nano Banana 模型");
    return models;
  }

  async function listOpenAiModels(current, currentNode, apiKey) {
    const key = requireCredential(current, apiKey);
    const payload = await fetchJson(`${currentNode.baseUrl}/v1/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
    }, 20000, "获取 OpenAI 模型列表超时");
    const source = Array.isArray(payload.data) ? payload.data : [];
    const models = source.map(normalizeOpenAiModel).filter((item) => /^gpt-image-/.test(item.id));
    if (!models.length) throw new host.HostError("PROVIDER_EMPTY_MODEL_LIST", "此 OpenAI Key 当前没有返回 GPT Image 模型");
    return models;
  }

  async function listGoogleModels(current, currentNode, apiKey) {
    const key = requireCredential(current, apiKey);
    let pageToken = "";
    let page = 0;
    const source = [];
    do {
      const suffix = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
      const payload = await fetchJson(`${currentNode.baseUrl}/v1beta/models?pageSize=1000${suffix}`, {
        method: "GET",
        headers: { "x-goog-api-key": key },
      }, 20000, "获取 Google Gemini 模型列表超时");
      if (Array.isArray(payload.models)) source.push(...payload.models);
      pageToken = String(payload.nextPageToken || "").trim();
      page += 1;
    } while (pageToken && page < 10);
    const models = source
      .map(normalizeGoogleModel)
      .filter((item) => /^gemini-.*image(?:-|$)/.test(item.id));
    if (!models.length) throw new host.HostError("PROVIDER_EMPTY_MODEL_LIST", "此 Gemini Key 当前没有返回图片生成模型");
    return models;
  }

  async function listKieModels() {
    return KIE_MODELS.map(normalizeKieModel);
  }

  async function listModels(providerId, nodeId, apiKey) {
    const current = provider(providerId);
    const currentNode = node(providerId, nodeId);
    let models;
    if (current.id === "grsai") models = await listGrsaiModels(current, currentNode);
    else if (current.id === "openai") models = await listOpenAiModels(current, currentNode, apiKey);
    else if (current.id === "google") models = await listGoogleModels(current, currentNode, apiKey);
    else if (current.id === "kie") models = await listKieModels();
    else throw new host.HostError("PROVIDER_NOT_FOUND", `不支持的 API 供应商：${current.id}`);
    return {
      provider: publicProvider(current),
      node: { id: currentNode.id, name: currentNode.name },
      fetchedAt: Date.now(),
      models,
    };
  }

  async function getModelStatus(providerId, nodeId, modelId, apiKey) {
    const current = provider(providerId);
    const currentNode = node(providerId, nodeId);
    const id = String(modelId || "").trim();
    if (!id) throw new host.HostError("INVALID_MODEL_ID", "模型名称无效");
    if (current.id === "grsai") {
      if (!/^(gpt-image-|nano-banana(?:-|$))/.test(id)) throw new host.HostError("INVALID_MODEL_ID", "模型名称无效");
      const payload = await requestGrsaiJson(
        `${currentNode.baseUrl}/client/common/getModelStatus?model=${encodeURIComponent(id)}`,
        { method: "GET" },
        10000,
      );
      const data = payload.data || {};
      return { modelId: id, nodeId: currentNode.id, available: data.status === true, message: String(data.error || "").trim(), checkedAt: Date.now() };
    }

    if (current.id === "kie") {
      const supported = KIE_MODELS.some((item) => item.id === id);
      if (!supported) throw new host.HostError("INVALID_MODEL_ID", "Kie.ai 图片模型名称无效");
      return {
        modelId: id,
        nodeId: currentNode.id,
        available: true,
        verification: "catalog",
        message: "插件已适配；实际可用性以生成结果为准",
        checkedAt: Date.now(),
      };
    }

    const key = requireCredential(current, apiKey);
    if (current.id === "openai") {
      if (!/^gpt-image-/.test(id)) throw new host.HostError("INVALID_MODEL_ID", "OpenAI 图片模型名称无效");
      await fetchJson(`${currentNode.baseUrl}/v1/models/${encodeURIComponent(id)}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${key}` },
      }, 10000, "检查 OpenAI 模型状态超时");
    } else if (current.id === "google") {
      if (!/^gemini-.*image(?:-|$)/.test(id)) throw new host.HostError("INVALID_MODEL_ID", "Gemini 图片模型名称无效");
      await fetchJson(`${currentNode.baseUrl}/v1beta/models/${encodeURIComponent(id)}`, {
        method: "GET",
        headers: { "x-goog-api-key": key },
      }, 10000, "检查 Google Gemini 模型状态超时");
    }
    return {
      modelId: id,
      nodeId: currentNode.id,
      available: true,
      verification: "account-access",
      message: "当前 API Key 可访问此模型",
      checkedAt: Date.now(),
    };
  }

  async function getBalance(providerId, nodeId, apiKey) {
    const current = provider(providerId);
    if (!current.supportsBalance) {
      throw new host.HostError("PROVIDER_BALANCE_UNSUPPORTED", `${current.name} 不提供 API Key 余额查询接口`);
    }
    const currentNode = node(providerId, nodeId);
    const key = requireCredential(current, apiKey);
    let payload;
    let credits;
    if (current.id === "kie") {
      payload = await fetchJson(`${currentNode.baseUrl}/api/v1/chat/credit`, {
        method: "GET",
        headers: { Authorization: `Bearer ${key}` },
      }, 15000, "获取 Kie.ai 账户积分超时");
      if (Number(payload.code) !== 200) {
        throw new host.HostError("PROVIDER_API_ERROR", providerError(payload, "Kie.ai 返回错误"), payload);
      }
      credits = Number(payload.data);
    } else {
      payload = await requestGrsaiJson(`${currentNode.baseUrl}/client/openapi/getAPIKeyCredits`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: key }),
      }, 15000);
      credits = Number(payload.credits ?? (payload.data && payload.data.credits));
    }
    if (!Number.isFinite(credits)) throw new host.HostError("PROVIDER_INVALID_BALANCE", "供应商响应中缺少有效积分余额");
    return { providerId, nodeId: currentNode.id, credits, checkedAt: Date.now() };
  }

  function resolveBaseUrl(providerId, nodeId) {
    return node(providerId, nodeId).baseUrl;
  }

  function getModelDefinition(providerId, modelId) {
    if (providerId !== "kie") return null;
    return KIE_MODELS.find((item) => item.id === modelId) || null;
  }

  host.providers = { list, listModels, getModelStatus, getBalance, resolveBaseUrl, getModelDefinition };
})(globalThis);
