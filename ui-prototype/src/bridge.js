const CHANNEL = "overlayer.bridge.v2";
const PROTOCOL_VERSION = 2;

const clone = (value) => JSON.parse(JSON.stringify(value));
const delay = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));
const MOCK_PROVIDERS = [{
  id: "kie",
  name: "Kie.ai",
  protocol: "kie-market-async",
  supportsBalance: true,
  modelCatalogRequiresCredential: false,
  credentialLabel: "Kie.ai API Key",
  defaultNodeId: "global",
  nodes: [{ id: "global", name: "全球节点", baseUrl: "https://api.kie.ai" }],
}, {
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
}, {
  id: "openai",
  name: "OpenAI",
  protocol: "openai-images",
  supportsBalance: false,
  modelCatalogRequiresCredential: true,
  credentialLabel: "OpenAI API Key",
  defaultNodeId: "official",
  nodes: [{ id: "official", name: "API 节点", baseUrl: "https://api.openai.com" }],
}, {
  id: "google",
  name: "Google",
  protocol: "google-interactions",
  supportsBalance: false,
  modelCatalogRequiresCredential: true,
  credentialLabel: "Google API Key",
  defaultNodeId: "official",
  nodes: [{ id: "official", name: "API 节点", baseUrl: "https://generativelanguage.googleapis.com" }],
}];

const MOCK_OFFICIAL_MODELS = {
  openai: [{
    id: "gpt-image-2",
    name: "gpt-image-2",
    description: "OpenAI GPT Image 2 图片生成与编辑模型",
    credits: null,
    capabilities: {
      group: "gpt",
      resolutions: ["1K", "2K", "4K"],
      defaultResolution: "1K",
      aspectRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "9:21", "2:1", "1:2"],
      qualities: ["auto", "low", "medium", "high"],
      defaultQuality: "auto",
      parameterHint: "通过 OpenAI Images Edit 提交参考图和 Photoshop 选区蒙版。",
    },
  }],
  google: [{
    id: "gemini-3.1-flash-image",
    name: "Gemini 3.1 Flash Image",
    description: "Google Gemini 图片生成与编辑模型",
    credits: null,
    capabilities: {
      group: "banana",
      resolutions: ["1K", "2K", "4K"],
      defaultResolution: "2K",
      aspectRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "1:4", "4:1", "1:8", "8:1"],
      qualities: [],
      defaultQuality: null,
      parameterHint: "通过 Google Gemini Interactions API 提交选区参考图；最终范围由 Photoshop 蒙版控制。",
    },
  }],
  kie: [{
    id: "gpt-image-2-image-to-image",
    name: "GPT Image 2 · 图生图",
    description: "Kie.ai GPT Image 2 图像生成与编辑模型",
    credits: null,
    capabilities: {
      group: "gpt",
      resolutions: ["1K", "2K", "4K"],
      defaultResolution: "1K",
      aspectRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "9:21", "2:1", "1:2", "3:1", "1:3"],
      resolutionLimits: { "1:1": ["1K", "2K"], "5:4": ["1K"], "4:5": ["1K"] },
      qualities: [],
      defaultQuality: null,
      parameterHint: "选区参考图将先上传到 Kie.ai 临时文件服务，再由 GPT Image 2 图生图任务处理。",
    },
  }, {
    id: "nano-banana-2",
    name: "Nano Banana 2",
    description: "Kie.ai Nano Banana 2 图像生成与编辑模型",
    credits: null,
    capabilities: {
      group: "banana",
      resolutions: ["1K", "2K", "4K"],
      defaultResolution: "1K",
      aspectRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "5:4", "4:5", "21:9", "1:4", "4:1", "1:8", "8:1"],
      qualities: [],
      defaultQuality: null,
      parameterHint: "支持最多 14 张参考图；Overlayer 会提交当前选区参考图并保留 Photoshop 选区蒙版。",
    },
  }, {
    id: "seedream/4.5-edit",
    name: "Seedream 4.5 Edit",
    description: "Kie.ai Seedream 4.5 图像编辑模型",
    credits: null,
    capabilities: {
      group: "seedream",
      resolutions: ["2K", "4K"],
      defaultResolution: "2K",
      aspectRatios: ["1:1", "4:3", "3:4", "16:9", "9:16", "2:3", "3:2", "21:9"],
      qualities: [],
      defaultQuality: null,
      parameterHint: "Basic 对应 2K，High 对应 4K；Overlayer 会根据分辨率自动转换。",
    },
  }, {
    id: "flux-2/pro-image-to-image",
    name: "Flux 2 Pro · 图生图",
    description: "Kie.ai Flux 2 Pro 图像生成与编辑模型",
    credits: null,
    capabilities: {
      group: "flux",
      resolutions: ["1K", "2K"],
      defaultResolution: "1K",
      aspectRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
      qualities: [],
      defaultQuality: null,
      parameterHint: "Flux 2 Pro 支持 1K、2K 图生图。",
    },
  }, {
    id: "qwen2/image-edit",
    name: "Qwen 2 · 图片编辑",
    description: "Kie.ai Qwen 2 图像编辑模型",
    credits: null,
    capabilities: {
      group: "other",
      resolutions: ["1K"],
      defaultResolution: "1K",
      aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "9:16", "16:9", "21:9"],
      qualities: [],
      defaultQuality: null,
      parameterHint: "Qwen 2 使用当前选区作为单张参考图。",
    },
  }],
};

function mockProviderNode(providerId, nodeId) {
  const provider = MOCK_PROVIDERS.find((item) => item.id === providerId);
  if (!provider) throw new Error(`不支持的 API 供应商：${providerId}`);
  const node = provider.nodes.find((item) => item.id === (nodeId || provider.defaultNodeId));
  if (!node) throw new Error(`不支持的服务节点：${nodeId}`);
  return { provider, node };
}

async function fetchGrsaiJson(url, options) {
  const response = await fetch(url, options);
  let payload;
  try { payload = await response.json(); }
  catch (_) { throw new Error("供应商返回了无法解析的数据"); }
  if (!response.ok) throw new Error(`供应商请求失败（HTTP ${response.status}）`);
  if (!payload || Number(payload.code) !== 0) {
    throw new Error(String((payload && (payload.msg || payload.message)) || "供应商返回错误"));
  }
  return payload;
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

class EventBridge {
  constructor() {
    this.listeners = new Set();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(type, payload) {
    this.listeners.forEach((listener) => listener({ type, payload }));
  }
}

class MockBridge extends EventBridge {
  constructor() {
    super();
    const now = Date.now();
    this.selection = {
      state: "ready",
      label: "当前选区",
      detail: "1024 × 768 px",
      width: 1024,
      height: 768,
      documentId: 1,
      documentTitle: "产品合成.psd",
    };
    this.tasks = [
      {
        id: "preview-running",
        createdAt: now - 35 * 1000,
        status: "generating",
        stage: "模型生成中",
        model: "GPT Image 2",
        modelValue: "gpt-image-2",
        prompt: "把选区中的白色马克杯替换成磨砂黑陶杯，保留桌面阴影与原有透视",
        size: "1024 × 768",
        outputResolution: "1K",
        aspectMode: "selection",
        aspectRatio: "4:3",
        timeout: "10",
        error: null,
      },
      {
        id: "preview-ready",
        createdAt: now - 2 * 60 * 1000,
        status: "ready-to-insert",
        stage: "等待回传",
        model: "Banana Edit",
        modelValue: "banana-edit",
        prompt: "将背景改成清晨的雾气森林，主体轮廓保持不变",
        size: "896 × 1152",
        outputResolution: "2K",
        aspectMode: "selection",
        aspectRatio: "3:4",
        timeout: "10",
        error: "目标文档当前未激活",
      },
      {
        id: "preview-inserted",
        createdAt: now - 8 * 60 * 1000,
        completedAt: now - 7 * 60 * 1000 - 15 * 1000,
        status: "inserted",
        stage: "已自动回传",
        model: "GPT Image 2",
        modelValue: "gpt-image-2",
        prompt: "将选区中的椅子替换成一把红色丝绒扶手椅，柔和侧光，保持原有透视",
        size: "1024 × 768",
        outputResolution: "1K",
        aspectMode: "selection",
        aspectRatio: "4:3",
        timeout: "10",
        error: null,
      },
    ];
    this.history = [
      {
        id: "history-1",
        completedAt: now - 7 * 60 * 1000 - 15 * 1000,
        taskId: "preview-inserted",
        status: "inserted",
        model: "GPT Image 2",
        modelValue: "gpt-image-2",
        prompt: "将选区中的椅子替换成一把红色丝绒扶手椅，柔和侧光，保持原有透视",
        size: "1024 × 768",
        outputResolution: "1K",
        aspectMode: "selection",
        aspectRatio: "4:3",
        timeout: "10",
      },
      {
        id: "history-2",
        completedAt: now - 24 * 60 * 60 * 1000,
        taskId: "preview-history-failed",
        status: "failed",
        model: "Banana Edit",
        modelValue: "banana-edit",
        prompt: "移除人物身后的路牌，并自然补全建筑立面与玻璃反光",
        size: "1536 × 1024",
        outputResolution: "1K",
        aspectMode: "manual",
        aspectRatio: "3:2",
        timeout: "5",
      },
    ];
    this.promptLibrary = [
      {
        id: "prompt-preview-1",
        title: "自然移除物体",
        content: "移除选区中的物体，并根据周围纹理、光线和透视自然补全背景，不改变选区外内容。",
        createdAt: now - 3 * 24 * 60 * 60 * 1000,
        updatedAt: now - 2 * 60 * 60 * 1000,
      },
      {
        id: "prompt-preview-2",
        title: "保持主体的背景替换",
        content: "仅替换背景环境，保持主体轮廓、材质细节、原始光照方向和相机透视不变。",
        createdAt: now - 5 * 24 * 60 * 60 * 1000,
        updatedAt: now - 24 * 60 * 60 * 1000,
      },
    ];
    this.settings = {
      providerId: "grsai",
      nodeId: "global",
      token: "",
      timeout: "10",
      themeMode: "system",
      locale: "zh-CN",
      hasToken: false,
      tokenHint: "",
      credentialKind: "none",
      transport: "mock-preview",
    };
    this.credentials = new Map();
    this.timers = new Map();
  }

  async bootstrap() {
    return clone({
      selection: this.selection,
      tasks: this.tasks,
      history: this.history,
      historyLimit: 200,
      promptLibrary: this.promptLibrary,
      settings: this.settings,
      providers: MOCK_PROVIDERS,
      theme: { hostTheme: window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark" },
      runtime: "mock",
      bridge: { protocolVersion: PROTOCOL_VERSION, sessionId: "browser-preview" },
    });
  }

  updateTask(id, patch) {
    if (["inserted", "cancelled", "failed"].includes(patch.status) && !patch.completedAt) {
      patch = { ...patch, completedAt: Date.now() };
    }
    this.tasks = this.tasks.map((task) => task.id === id ? { ...task, ...patch } : task);
    this.emit("tasks.changed", clone(this.tasks));
    const updated = this.tasks.find((task) => task.id === id);
    if (updated && ["inserted", "cancelled", "failed"].includes(updated.status)) {
      this.recordHistory(updated);
    }
  }

  recordHistory(task) {
    if (this.history.some((record) => record.taskId === task.id)) return;
    this.history = [{
      id: `history-${Date.now()}`,
      taskId: task.id,
      status: task.status,
      model: task.model,
      modelValue: task.modelValue,
      prompt: task.prompt,
      size: task.size,
      outputResolution: task.outputResolution || (task.modelValue === "banana-edit" ? "2K" : "1K"),
      aspectMode: task.aspectMode || "selection",
      aspectRatio: task.aspectRatio || "1:1",
      timeout: task.timeout || "10",
      completedAt: task.completedAt || Date.now(),
      error: task.error || null,
    }, ...this.history].slice(0, 200);
    this.emit("history.changed", clone(this.history));
  }

  async createTask(input) {
    const model = input.model;
    const task = {
      id: `task-${Date.now()}`,
      createdAt: Date.now(),
      status: "queued",
      progress: 5,
      stage: "等待捕获",
      model,
      modelValue: input.model,
      providerId: input.providerId || "grsai",
      prompt: input.prompt,
      size: `${this.selection.width} × ${this.selection.height}`,
      transport: "mock-preview",
      outputResolution: input.outputResolution || "1K",
      aspectMode: input.aspectMode || "selection",
      aspectRatio: input.aspectRatio || "1:1",
      timeout: input.timeout || "10",
      quality: input.quality || null,
      error: null,
    };
    this.tasks = [task, ...this.tasks];
    this.emit("tasks.changed", clone(this.tasks));
    const timers = [
      window.setTimeout(() => this.updateTask(task.id, { status: "generating", progress: 35, stage: "捕获选区" }), 350),
      window.setTimeout(() => this.updateTask(task.id, { progress: 72, stage: "模型生成中" }), 1100),
      window.setTimeout(() => this.updateTask(task.id, { status: "inserted", progress: 100, stage: "已自动回传" }), 2100),
    ];
    this.timers.set(task.id, timers);
    return clone(task);
  }

  async cancelTask(id) {
    (this.timers.get(id) || []).forEach(window.clearTimeout);
    this.timers.delete(id);
    this.updateTask(id, { status: "cancelled", progress: 0, stage: "已取消" });
    return { cancelled: true };
  }

  async insertTask(id) {
    this.updateTask(id, { status: "inserted", progress: 100, stage: "已回传", error: null });
    return { inserted: true };
  }

  async resumeTask(id) {
    this.updateTask(id, { status: "generating", progress: 55, stage: "继续查询远程任务", error: null });
    const timer = window.setTimeout(() => this.updateTask(id, { status: "inserted", progress: 100, stage: "已自动回传" }), 1200);
    this.timers.set(id, [timer]);
    return clone(this.tasks.find((task) => task.id === id));
  }

  async clearHistory() {
    const cleared = this.history.length;
    this.history = [];
    this.emit("history.changed", []);
    return { cleared, count: 0, limit: 200 };
  }

  async createPrompt(input) {
    const content = String(input && input.content || "").trim();
    if (!content) throw new Error("提示词内容不能为空");
    if (this.promptLibrary.some((item) => item.content === content)) throw new Error("相同提示词已经保存在词库中");
    const now = Date.now();
    const item = {
      id: `prompt-${now}`,
      title: String(input && input.title || "").trim() || content.split(/\r?\n/)[0].slice(0, 80),
      content,
      createdAt: now,
      updatedAt: now,
    };
    this.promptLibrary = [item, ...this.promptLibrary];
    this.emit("prompts.changed", clone(this.promptLibrary));
    return clone(item);
  }

  async updatePrompt(id, input) {
    const content = String(input && input.content || "").trim();
    if (!content) throw new Error("提示词内容不能为空");
    if (this.promptLibrary.some((item) => item.id !== id && item.content === content)) throw new Error("相同提示词已经保存在词库中");
    let updated = null;
    this.promptLibrary = this.promptLibrary.map((item) => {
      if (item.id !== id) return item;
      updated = {
        ...item,
        title: String(input && input.title || "").trim() || content.split(/\r?\n/)[0].slice(0, 80),
        content,
        updatedAt: Date.now(),
      };
      return updated;
    });
    if (!updated) throw new Error("提示词不存在");
    this.emit("prompts.changed", clone(this.promptLibrary));
    return clone(updated);
  }

  async deletePrompt(id) {
    const before = this.promptLibrary.length;
    this.promptLibrary = this.promptLibrary.filter((item) => item.id !== id);
    if (this.promptLibrary.length === before) throw new Error("提示词不存在");
    this.emit("prompts.changed", clone(this.promptLibrary));
    return { removed: true, id };
  }

  async saveSettings(settings) {
    const providerId = settings.providerId || this.settings.providerId;
    if (settings.clearToken) this.credentials.delete(providerId);
    if (settings.token && settings.token.trim()) this.credentials.set(providerId, settings.token.trim());
    const savedToken = this.credentials.get(providerId) || "";
    const credentialKind = savedToken ? "live" : "none";
    this.settings = {
      ...this.settings,
      ...settings,
      providerId,
      token: "",
      clearToken: false,
      hasToken: Boolean(savedToken),
      tokenHint: savedToken ? `key ·•••• ${savedToken.slice(-4)}` : "",
      credentialKind,
      transport: savedToken ? "provider-api" : "unconfigured",
    };
    this.emit("settings.changed", clone(this.settings));
    return clone(this.settings);
  }

  async getSettings(providerId) {
    const provider = MOCK_PROVIDERS.find((item) => item.id === providerId);
    if (!provider) throw new Error(`不支持的 API 供应商：${providerId}`);
    const savedToken = this.credentials.get(providerId) || "";
    return clone({
      ...this.settings,
      providerId,
      nodeId: provider.defaultNodeId,
      token: "",
      hasToken: Boolean(savedToken),
      tokenHint: savedToken ? `key ·•••• ${savedToken.slice(-4)}` : "",
      credentialKind: savedToken ? "live" : "none",
      transport: savedToken ? "provider-api" : "unconfigured",
    });
  }

  async deleteCredential(providerId) {
    this.credentials.delete(providerId);
    return this.saveSettings({ providerId, clearToken: true });
  }

  async listModels(providerId, nodeId) {
    const connection = mockProviderNode(providerId, nodeId);
    if (MOCK_OFFICIAL_MODELS[providerId]) {
      return {
        provider: clone(connection.provider),
        node: { id: connection.node.id, name: connection.node.name },
        fetchedAt: Date.now(),
        models: clone(MOCK_OFFICIAL_MODELS[providerId]),
      };
    }
    const payload = await fetchGrsaiJson(
      `${connection.node.baseUrl}/client/serverGrsai/getModelList`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      },
    );
    const source = payload.data && payload.data.list;
    if (!Array.isArray(source)) throw new Error("供应商响应中缺少模型列表");
    const models = source
      .map(normalizeGrsaiModel)
      .filter((item) => /^(gpt-image-|nano-banana-)/.test(item.id));
    if (!models.length) throw new Error("供应商当前没有返回 GPT Image 或 Nano Banana 模型");
    return {
      provider: { ...connection.provider, nodes: connection.provider.nodes.map(({ id, name }) => ({ id, name })) },
      node: { id: connection.node.id, name: connection.node.name },
      fetchedAt: Date.now(),
      models,
    };
  }

  async getModelStatus(providerId, nodeId, modelId) {
    const connection = mockProviderNode(providerId, nodeId);
    if (MOCK_OFFICIAL_MODELS[providerId]) {
      return {
        modelId,
        nodeId: connection.node.id,
        available: true,
        verification: providerId === "kie" ? "catalog" : "account-access",
        message: providerId === "kie" ? "插件已适配；实际可用性以生成结果为准" : "当前 API Key 可访问此模型",
        checkedAt: Date.now(),
      };
    }
    const payload = await fetchGrsaiJson(
      `${connection.node.baseUrl}/client/common/getModelStatus?model=${encodeURIComponent(modelId)}`,
      { method: "GET" },
    );
    const data = payload.data || {};
    return {
      modelId,
      nodeId: connection.node.id,
      available: data.status === true,
      message: String(data.error || "").trim(),
      checkedAt: Date.now(),
    };
  }

  async getBalance(providerId) {
    const provider = MOCK_PROVIDERS.find((item) => item.id === providerId);
    if (provider && !provider.supportsBalance) throw new Error(`${provider.name} 不提供 API Key 余额查询接口`);
    const token = this.credentials.get(providerId) || "";
    if (!token) throw new Error("请先保存供应商 API Key");
    const connection = mockProviderNode(providerId, this.settings.nodeId);
    if (providerId === "kie") {
      const response = await fetch(`${connection.node.baseUrl}/api/v1/chat/credit`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      const payload = await response.json();
      if (!response.ok || Number(payload.code) !== 200 || !Number.isFinite(Number(payload.data))) {
        throw new Error(String(payload.msg || "Kie.ai 积分查询失败"));
      }
      return { providerId, nodeId: connection.node.id, credits: Number(payload.data), checkedAt: Date.now() };
    }
    const payload = await fetchGrsaiJson(
      `${connection.node.baseUrl}/client/openapi/getAPIKeyCredits`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKey: token }),
      },
    );
    const credits = Number(payload.credits ?? (payload.data && payload.data.credits));
    if (!Number.isFinite(credits)) throw new Error("供应商响应中缺少有效积分余额");
    return { providerId, nodeId: connection.node.id, credits, checkedAt: Date.now() };
  }
}

class UxpBridge extends EventBridge {
  constructor() {
    super();
    this.pending = new Map();
    this.sequence = 0;
    this.connected = false;
    this.connecting = null;
    this.sessionId = null;
    this.heartbeat = null;
    this.onMessage = this.onMessage.bind(this);
    window.addEventListener("message", this.onMessage);
  }

  onMessage(event) {
    if (event.source && window.uxpHost && event.source !== window.uxpHost) return;
    let message = event.data;
    if (typeof message === "string") {
      try { message = JSON.parse(message); }
      catch (_) { return; }
    }
    if (
      !message
      || message.channel !== CHANNEL
      || message.sender !== "uxp"
      || Number(message.protocolVersion) !== PROTOCOL_VERSION
    ) return;
    if (this.sessionId && message.sessionId && message.sessionId !== this.sessionId) return;

    if (message.kind === "event") {
      if (message.sessionId) this.sessionId = message.sessionId;
      this.emit(message.type, message.payload);
      return;
    }
    if (message.kind !== "response") return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    window.clearTimeout(pending.timer);
    this.pending.delete(message.id);
    if (message.error) {
      const error = new Error(message.error.message || "UXP Bridge 请求失败");
      error.code = message.error.code || "BRIDGE_ERROR";
      error.details = message.error.details || null;
      pending.reject(error);
    } else {
      if (message.sessionId) this.sessionId = message.sessionId;
      pending.resolve(message.result);
    }
  }

  rawRequest(method, params = {}, timeout = 20000) {
    const id = `ui-${Date.now()}-${++this.sequence}`;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        const error = new Error(`UXP Bridge 超时：${method}`);
        error.code = "BRIDGE_TIMEOUT";
        reject(error);
      }, timeout);
      this.pending.set(id, { resolve, reject, timer, method });
      const message = {
        channel: CHANNEL,
        protocolVersion: PROTOCOL_VERSION,
        sender: "webview",
        kind: "request",
        id,
        method,
        params,
        sessionId: method === "bridge.connect" ? null : this.sessionId,
      };
      try {
        window.uxpHost.postMessage(message);
      } catch (error) {
        window.clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  async connect() {
    if (this.connected) return { sessionId: this.sessionId };
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      let lastError = null;
      for (let attempt = 0; attempt < 16; attempt += 1) {
        try {
          const result = await this.rawRequest(
            "bridge.connect",
            { protocolVersion: PROTOCOL_VERSION, client: "overlayer-react" },
            1500,
          );
          if (result.protocolVersion !== PROTOCOL_VERSION) {
            const mismatch = new Error("UXP Host 与 WebView 协议版本不一致");
            mismatch.code = "PROTOCOL_MISMATCH";
            throw mismatch;
          }
          this.connected = true;
          this.sessionId = result.sessionId;
          this.startHeartbeat();
          this.emit("bridge.connected", result);
          return result;
        } catch (error) {
          lastError = error;
          await delay(Math.min(800, 150 + attempt * 50));
        }
      }
      throw lastError || new Error("无法连接 UXP Host");
    })().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  startHeartbeat() {
    if (this.heartbeat) return;
    this.heartbeat = window.setInterval(() => {
      if (!this.connected) return;
      this.rawRequest("bridge.ping", {}, 3000).catch(() => {
        this.connected = false;
        this.emit("bridge.disconnected", { sessionId: this.sessionId });
      });
    }, 10000);
  }

  async request(method, params = {}) {
    await this.connect();
    try {
      return await this.rawRequest(method, params);
    } catch (error) {
      if (error.code !== "BRIDGE_NOT_CONNECTED") throw error;
      this.connected = false;
      await this.connect();
      return this.rawRequest(method, params);
    }
  }

  bootstrap() { return this.request("app.bootstrap"); }
  createTask(input) { return this.request("tasks.create", input); }
  cancelTask(id) { return this.request("tasks.cancel", { id }); }
  resumeTask(id) { return this.request("tasks.resume", { id }); }
  insertTask(id) { return this.request("tasks.insert", { id }); }
  clearHistory() { return this.request("history.clear"); }
  createPrompt(input) { return this.request("prompts.create", input); }
  updatePrompt(id, input) { return this.request("prompts.update", { id, ...input }); }
  deletePrompt(id) { return this.request("prompts.delete", { id }); }
  saveSettings(settings) { return this.request("settings.save", settings); }
  getSettings(providerId) { return this.request("settings.read", { providerId }); }
  listModels(providerId, nodeId) { return this.request("providers.models", { providerId, nodeId }); }
  getModelStatus(providerId, nodeId, modelId) {
    return this.request("providers.modelStatus", { providerId, nodeId, modelId });
  }
  deleteCredential(providerId) { return this.request("settings.deleteCredential", { providerId }); }
  getBalance(providerId) { return this.request("providers.balance", { providerId }); }
}

export const isUxpWebView = Boolean(window.uxpHost && window.uxpHost.postMessage);
export const runtimeBridge = __OVERLAYER_UXP_BUILD__ || isUxpWebView
  ? new UxpBridge()
  : new MockBridge();
