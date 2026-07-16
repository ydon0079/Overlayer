import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";

const pluginRoot = path.resolve(import.meta.dirname, "..");

async function verifyImageCodecBundle() {
  const codecContext = vm.createContext({
    console,
    Uint8Array,
    ArrayBuffer,
    Math,
    Date,
    Promise,
    Map,
    Set,
    JSON,
    Number,
    String,
    Boolean,
    Error,
    setTimeout,
    clearTimeout,
  });
  codecContext.self = codecContext;
  codecContext.OverlayerHost = {
    HostError: class HostError extends Error {
      constructor(code, message) {
        super(message);
        this.code = code;
      }
    },
    limits: {
      maxSelectionPixels: 4096 * 4096,
      maxImageEdge: 8192,
      maxResultBytes: 64 * 1024 * 1024,
      maxPromptLength: 4000,
    },
    utils: { errorMessage(error) { return error && error.message ? error.message : String(error); } },
  };
  const codecSource = await readFile(path.join(pluginRoot, "host/image-codec.js"), "utf8");
  new vm.Script(codecSource, { filename: "host/image-codec.js" }).runInContext(codecContext);
  const pixels = new Uint8Array([
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    255, 255, 255, 255,
  ]);
  const dataUrl = await codecContext.OverlayerHost.imageCodec.encodePngDataUrl(pixels, 2, 2, 4);
  assert.match(dataUrl, /^data:image\/png;base64,/);
  const encoded = new Uint8Array(Buffer.from(dataUrl.split(",")[1], "base64"));
  const decoded = await codecContext.OverlayerHost.imageCodec.decodeAndFit(encoded, 4, 2);
  assert.equal(decoded.width, 4);
  assert.equal(decoded.height, 2);
  assert.equal(decoded.components, 4);
  assert.equal(decoded.pixels.byteLength, 4 * 2 * 4);
  const maskBytes = await codecContext.OverlayerHost.imageCodec.encodeEditMaskPng(
    new Uint8Array([0, 255]),
    2,
    1,
  );
  const decodedMask = await codecContext.OverlayerHost.imageCodec.decodeAndFit(maskBytes, 2, 1);
  assert.equal(decodedMask.pixels[3], 255, "unselected pixels must stay opaque in OpenAI mask");
  assert.equal(decodedMask.pixels[7], 0, "selected pixels must be transparent in OpenAI mask");
  const selectionMaskBytes = await codecContext.OverlayerHost.imageCodec.encodeSelectionMaskPng(
    new Uint8Array([0, 255]),
    2,
    1,
  );
  const decodedSelectionMask = await codecContext.OverlayerHost.imageCodec.decodeAndFit(
    selectionMaskBytes,
    2,
    1,
  );
  assert.deepEqual(
    Array.from(decodedSelectionMask.pixels.slice(0, 4)),
    [0, 0, 0, 255],
    "unselected pixels must be opaque black in Kie selection masks",
  );
  assert.deepEqual(
    Array.from(decodedSelectionMask.pixels.slice(4, 8)),
    [255, 255, 255, 255],
    "selected pixels must be opaque white in Kie selection masks",
  );
  const oversizedPngHeader = new Uint8Array(24);
  oversizedPngHeader.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  oversizedPngHeader.set([73, 72, 68, 82], 12);
  oversizedPngHeader.set([0, 0, 39, 16, 0, 0, 39, 16], 16);
  await assert.rejects(
    codecContext.OverlayerHost.imageCodec.decodeAndFit(oversizedPngHeader, 2, 2),
    (error) => error && error.code === "IMAGE_DIMENSIONS_TOO_LARGE",
  );
}

await verifyImageCodecBundle();

const calls = {
  putPixels: [],
  putLayerMask: [],
  createdLayers: [],
  layerMoves: [],
  generateBody: null,
  resultPolls: 0,
  openAiForm: null,
  openAiAuthorization: "",
  googleBody: null,
  googleApiKey: "",
  googlePolls: 0,
  googleDeletes: 0,
  kieUploadBody: null,
  kieBody: null,
  kieAuthorization: "",
  kiePolls: 0,
};
const localStorageValues = new Map();
let simulateResultNetworkFailure = false;
const secureStorageValues = new Map();
const seededHistory = Array.from({ length: 205 }, (_, index) => ({
  id: `seed-history-${index}`,
  taskId: `seed-task-${index}`,
  completedAt: Date.now() - index * 1000,
  status: "inserted",
  model: "seed-model",
  modelValue: "seed-model",
  providerId: "grsai",
  prompt: `seed prompt ${index}`,
  size: "16 × 12",
  outputResolution: "1K",
  aspectMode: "selection",
  aspectRatio: "4:3",
  quality: null,
  timeout: "5",
  error: null,
}));
localStorageValues.set("overlayer.history.v1", JSON.stringify(seededHistory));
const localStorageMock = {
  getItem(key) { return localStorageValues.get(key) || null; },
  setItem(key, value) { localStorageValues.set(key, String(value)); },
};
const grsaiModels = [
  {
    name: "gpt-image-2",
    credits: 600,
    desc: "supports 1K",
    maintenance: "",
    document: "https://grsai.ai/dashboard/documents/gpt-image",
    model: "",
  },
  {
    name: "nano-banana-2",
    credits: 1200,
    desc: "supports 1K, 2K, 4K",
    maintenance: "",
    document: "https://grsai.ai/dashboard/documents/nano-banana",
    model: "gemini-3.1-flash-image-preview",
  },
];

function imageData({ width, height, components, componentSize = 8, data, colorProfile }) {
  return {
    width,
    height,
    components,
    componentSize,
    colorProfile,
    async getData() { return data; },
    dispose() {},
  };
}

const document = {
  id: 7,
  width: 64,
  height: 48,
  title: "smoke-test.psd",
  name: "smoke-test.psd",
  selection: { bounds: { left: 8, top: 6, right: 24, bottom: 18 } },
  activeLayers: [{ id: 3 }],
  layers: [{ id: 3, name: "anchor" }],
  async createPixelLayer(options) {
    const layer = {
      id: 99,
      name: options && options.name,
      async move(anchor, placement) { calls.layerMoves.push({ layerId: this.id, anchorId: anchor.id, placement }); },
      async delete() {},
    };
    calls.createdLayers.push(layer);
    return layer;
  },
};

const photoshop = {
  app: { documents: [document], activeDocument: document, version: "smoke" },
  core: {
    setExecutionMode() {},
    isModal() { return false; },
    async executeAsModal(callback) {
      return callback({
        hostControl: {
          async suspendHistory() { return "history-1"; },
          async resumeHistory() {},
        },
      });
    },
  },
  imaging: {
    async getPixels(options) {
      const width = options.sourceBounds.right - options.sourceBounds.left;
      const height = options.sourceBounds.bottom - options.sourceBounds.top;
      const pixels = new Uint8Array(width * height * 4);
      pixels.fill(180);
      return {
        sourceBounds: options.sourceBounds,
        imageData: imageData({
          width,
          height,
          components: 4,
          data: pixels,
          colorProfile: "sRGB IEC61966-2.1",
        }),
      };
    },
    async getSelection(options) {
      const width = options.sourceBounds.right - options.sourceBounds.left;
      const height = options.sourceBounds.bottom - options.sourceBounds.top;
      const mask = new Uint8Array(width * height);
      mask.fill(255);
      return {
        sourceBounds: options.sourceBounds,
        imageData: imageData({
          width,
          height,
          components: 1,
          data: mask,
          colorProfile: "Gray Gamma 2.2",
        }),
      };
    },
    async createImageDataFromBuffer(data, options) {
      return imageData({
        width: options.width,
        height: options.height,
        components: options.components,
        data,
        colorProfile: options.colorProfile,
      });
    },
    async putPixels(options) { calls.putPixels.push(options); },
    async putLayerMask(options) { calls.putLayerMask.push(options); },
  },
  constants: { ElementPlacement: { PLACEBEFORE: "placeBefore" } },
};

class MemoryFile {
  constructor(name, parent) { this.name = name; this.parent = parent; this.value = null; }
  async write(value) {
    this.value = typeof value === "string" ? value : new Uint8Array(value);
  }
  async read() {
    return typeof this.value === "string" ? this.value : new Uint8Array(this.value || []);
  }
  async delete() { this.parent.entries.delete(this.name); }
}

class MemoryFolder {
  constructor(name) { this.name = name; this.entries = new Map(); }
  async getEntry(name) {
    if (!this.entries.has(name)) throw new Error("entry not found");
    return this.entries.get(name);
  }
  async createFolder(name) {
    const current = new MemoryFolder(name);
    this.entries.set(name, current);
    return current;
  }
  async createFile(name) {
    const current = new MemoryFile(name, this);
    this.entries.set(name, current);
    return current;
  }
  async getEntries() { return Array.from(this.entries.values()); }
}

const pluginDataFolder = new MemoryFolder("data");
const uxp = {
  storage: {
    formats: { binary: "binary", utf8: "utf8" },
    localFileSystem: { async getDataFolder() { return pluginDataFolder; } },
    secureStorage: {
      async getItem(key) { return secureStorageValues.get(key) || null; },
      async setItem(key, value) {
        if (typeof value === "string") {
          secureStorageValues.set(key, Uint8Array.from(value, (character) => character.charCodeAt(0)));
          return;
        }
        secureStorageValues.set(key, new Uint8Array(value));
      },
      async removeItem(key) { secureStorageValues.delete(key); },
    },
  },
};

const context = vm.createContext({
  console,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  AbortController,
  URL,
  Blob,
  FormData,
  async fetch(url, options = {}) {
    const text = String(url);
    if (text.includes("getModelList")) {
      return new Response(JSON.stringify({ code: 0, data: { list: grsaiModels } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (text.includes("getModelStatus")) {
      return new Response(JSON.stringify({ code: 0, data: { status: true, error: "" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (text.includes("getAPIKeyCredits")) {
      return new Response(JSON.stringify({ code: 0, credits: 607200, message: "success" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (text === "https://api.kie.ai/api/v1/chat/credit") {
      calls.kieAuthorization = options.headers && options.headers.Authorization;
      return new Response(JSON.stringify({ code: 200, msg: "success", data: 80 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (text === "https://kieai.redpandaai.co/api/file-base64-upload") {
      calls.kieAuthorization = options.headers && options.headers.Authorization;
      calls.kieUploadBody = JSON.parse(String(options.body || "{}"));
      return new Response(JSON.stringify({
        success: true,
        code: 200,
        msg: "File uploaded successfully",
        data: { downloadUrl: "https://upload.test/selection.png", mimeType: "image/png" },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text === "https://api.kie.ai/api/v1/jobs/createTask") {
      calls.kieAuthorization = options.headers && options.headers.Authorization;
      calls.kieBody = JSON.parse(String(options.body || "{}"));
      return new Response(JSON.stringify({
        code: 200,
        msg: "success",
        data: { taskId: "kie-smoke-1" },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text === "https://api.kie.ai/api/v1/jobs/recordInfo?taskId=kie-smoke-1") {
      calls.kiePolls += 1;
      return new Response(JSON.stringify({
        code: 200,
        msg: "success",
        data: {
          taskId: "kie-smoke-1",
          model: "nano-banana-2",
          state: "success",
          resultJson: JSON.stringify({ resultUrls: ["https://result.test/kie.png"] }),
          failCode: "",
          failMsg: "",
          creditsConsumed: 8,
        },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text === "https://api.openai.com/v1/models") {
      calls.openAiAuthorization = options.headers && options.headers.Authorization;
      return new Response(JSON.stringify({
        object: "list",
        data: [
          { id: "gpt-image-2", object: "model" },
          { id: "gpt-image-1", object: "model" },
          { id: "gpt-5", object: "model" },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text === "https://api.openai.com/v1/models/gpt-image-2") {
      return new Response(JSON.stringify({ id: "gpt-image-2", object: "model" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (text === "https://api.openai.com/v1/images/edits") {
      const form = options.body;
      calls.openAiForm = {
        model: form.get("model"),
        prompt: form.get("prompt"),
        size: form.get("size"),
        quality: form.get("quality"),
        outputFormat: form.get("output_format"),
        image: form.get("image[]"),
        mask: form.get("mask"),
      };
      calls.openAiAuthorization = options.headers && options.headers.Authorization;
      return new Response(JSON.stringify({
        created: 1770000000,
        data: [{ b64_json: "b3BlbmFpLWltYWdl" }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text.startsWith("https://generativelanguage.googleapis.com/v1beta/models?pageSize=")) {
      calls.googleApiKey = options.headers && options.headers["x-goog-api-key"];
      return new Response(JSON.stringify({
        models: [
          {
            name: "models/gemini-3.1-flash-image",
            displayName: "Gemini 3.1 Flash Image",
            description: "official image model",
          },
          { name: "models/gemini-3.5-flash", displayName: "Gemini 3.5 Flash" },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text === "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-image") {
      return new Response(JSON.stringify({
        name: "models/gemini-3.1-flash-image",
        displayName: "Gemini 3.1 Flash Image",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text === "https://generativelanguage.googleapis.com/v1beta/interactions" && options.method === "POST") {
      calls.googleBody = JSON.parse(String(options.body || "{}"));
      calls.googleApiKey = options.headers && options.headers["x-goog-api-key"];
      return new Response(JSON.stringify({
        id: "google-smoke-1",
        status: "in_progress",
        object: "interaction",
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text === "https://generativelanguage.googleapis.com/v1beta/interactions/google-smoke-1" && options.method === "DELETE") {
      calls.googleDeletes += 1;
      return new Response(null, { status: 204 });
    }
    if (text === "https://generativelanguage.googleapis.com/v1beta/interactions/google-smoke-1") {
      calls.googlePolls += 1;
      return new Response(JSON.stringify({
        id: "google-smoke-1",
        status: "completed",
        object: "interaction",
        steps: [{
          type: "model_output",
          content: [{ type: "image", mime_type: "image/png", data: "Z29vZ2xlLWltYWdl" }],
        }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (text.includes("/v1/api/generate")) {
      calls.generateBody = JSON.parse(String(options.body || "{}"));
      return new Response(JSON.stringify({
        id: "generation-smoke-1",
        status: "running",
        progress: 0,
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (text.includes("/v1/api/result")) {
      if (simulateResultNetworkFailure) throw new Error("simulated result network failure");
      calls.resultPolls += 1;
      return new Response(JSON.stringify({
        id: "generation-smoke-1",
        status: "succeeded",
        progress: 100,
        results: [{ url: "https://result.test/generated.png" }],
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (text === "https://result.test/generated.png") {
      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    }
    if (text === "https://result.test/kie.png") {
      return new Response(new Uint8Array([137, 80, 78, 71]), {
        status: 200,
        headers: { "Content-Type": "image/png" },
      });
    }
    throw new Error(`Unexpected fetch in smoke test: ${text}`);
  },
  Response,
  Uint8Array,
  Float32Array,
  Math,
  Date,
  Promise,
  Map,
  Set,
  JSON,
  Number,
  String,
  Boolean,
  Error,
  localStorage: localStorageMock,
  window: {
    localStorage: localStorageMock,
  },
  require(name) {
    if (name === "photoshop") return photoshop;
    if (name === "uxp") return uxp;
    throw new Error(`Unexpected module: ${name}`);
  },
});

for (const relativePath of [
  "host/core.js",
  "host/provider-registry.js",
  "host/resource-store.js",
  "host/task-store.js",
  "host/settings-store.js",
  "host/prompt-store.js",
  "host/photoshop-adapter.js",
  "host/api-client.js",
  "host/openai-adapter.js",
  "host/google-adapter.js",
  "host/kie-adapter.js",
  "host/task-manager.js",
]) {
  const source = await readFile(path.join(pluginRoot, relativePath), "utf8");
  new vm.Script(source, { filename: relativePath }).runInContext(context);
  if (relativePath === "host/core.js") {
    context.OverlayerHost.imageCodec = {
      async encodePngDataUrl() {
        return "data:image/png;base64,c21va2U=";
      },
      async encodePngBytes() {
        return new Uint8Array([137, 80, 78, 71]);
      },
      async encodePngBase64() {
        return "c21va2U=";
      },
      async encodeEditMaskPng() {
        return new Uint8Array([137, 80, 78, 71, 1]);
      },
      async encodeSelectionMaskPng() {
        return new Uint8Array([137, 80, 78, 71, 2]);
      },
      base64ToBytes() {
        return new Uint8Array([137, 80, 78, 71]);
      },
      bytesToBase64(bytes) {
        return Buffer.from(bytes).toString("base64");
      },
      async decodeAndFit(_bytes, width, height) {
        const pixels = new Uint8Array(width * height * 4);
        pixels.fill(180);
        return {
          pixels,
          width,
          height,
          components: 4,
          colorProfile: "sRGB IEC61966-2.1",
        };
      },
    };
  }
}

const host = context.OverlayerHost;
const persistenceTask = {
  id: "task_smoke_persistence",
  createdAt: Date.now(),
  model: "smoke-model",
  modelValue: "smoke-model",
  providerId: "grsai",
  prompt: "persist smoke",
  size: "2 × 1",
  outputResolution: "1K",
  aspectMode: "selection",
  aspectRatio: "2:1",
  quality: null,
  timeout: "5",
  transport: "provider-api",
  generationId: "remote-smoke",
  deadlineAt: Date.now() + 300000,
};
const persistenceInput = { ...persistenceTask, model: persistenceTask.modelValue };
const persistenceCapture = {
  documentId: 7,
  documentWidth: 64,
  documentHeight: 48,
  documentTitle: "smoke-test.psd",
  anchorLayerId: 3,
  bounds: { left: 0, top: 0, right: 2, bottom: 1, width: 2, height: 1 },
  width: 2,
  height: 1,
  components: 4,
  colorProfile: "sRGB IEC61966-2.1",
  maskColorProfile: "Gray Gamma 2.2",
  mask: new Uint8Array([0, 255]),
};
await host.taskStore.saveRemote(persistenceTask, persistenceCapture, persistenceInput);
let restoredPersistence = await host.taskStore.loadAll();
assert.equal(restoredPersistence.length, 1);
assert.equal(restoredPersistence[0].capture.mask.byteLength, 2);
await host.taskStore.saveReady(persistenceTask, persistenceCapture, {
  width: 2,
  height: 1,
  components: 4,
  colorProfile: "sRGB IEC61966-2.1",
  pixels: new Uint8Array(8),
}, persistenceInput);
restoredPersistence = await host.taskStore.loadAll();
assert.equal(restoredPersistence[0].result.pixels.byteLength, 8);
await host.taskStore.remove(persistenceTask.id);
assert.equal((await host.taskStore.loadAll()).length, 0);
assert.deepEqual(Array.from(host.providers.list(), (item) => item.id), ["kie", "grsai", "openai", "google"]);
assert.deepEqual(Array.from(host.providers.list(), (item) => item.name), ["Kie.ai", "Grsai", "OpenAI", "Google"]);
assert.match(host.utils.formatDateTime(Date.now()), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
assert.match(host.utils.formatCompactTimestamp(Date.now()), /^\d{8}-\d{6}$/);
assert.equal(host.utils.assertHttpsImageUrl("https://cdn.example.com/result.png"), "https://cdn.example.com/result.png");
assert.throws(() => host.utils.assertHttpsImageUrl("http://cdn.example.com/result.png"), (error) => error.code === "INSECURE_RESULT_URL");
assert.throws(() => host.utils.assertHttpsImageUrl("https://127.0.0.1/result.png"), (error) => error.code === "UNSAFE_RESULT_URL");
const originalSelectionBounds = document.selection.bounds;
document.selection.bounds = { left: 0, top: 0, right: 10000, bottom: 10000 };
document.width = 10000;
document.height = 10000;
assert.equal(host.photoshop.getSelectionSummary().state, "selection-too-large");
document.selection.bounds = originalSelectionBounds;
document.width = 64;
document.height = 48;
assert.equal(host.tasks.history().length, 200, "history must retain at most 200 records");
assert.equal(host.tasks.HISTORY_LIMIT, 200);
const initialClear = host.tasks.clearHistory();
assert.equal(initialClear.cleared, 200);
assert.equal(initialClear.count, 0);
assert.equal(initialClear.limit, 200);
assert.equal(host.tasks.history().length, 0);
assert.equal(localStorageValues.get("overlayer.history.v1"), "[]");

let latestPrompts = [];
host.prompts.setEmitter((type, payload) => {
  if (type === "prompts.changed") latestPrompts = payload;
});
const savedPrompt = host.prompts.create({ title: "自然移除", content: "移除物体并自然补全背景" });
assert.equal(savedPrompt.title, "自然移除");
assert.equal(latestPrompts.length, 1);
assert.equal(JSON.parse(localStorageValues.get("overlayer.promptLibrary.v1")).length, 1);
const updatedPrompt = host.prompts.update(savedPrompt.id, { title: "自然移除物体", content: "移除选区物体并自然补全背景" });
assert.equal(updatedPrompt.title, "自然移除物体");
assert.equal(host.prompts.list()[0].content, "移除选区物体并自然补全背景");
const removedPrompt = host.prompts.remove(savedPrompt.id);
assert.equal(removedPrompt.removed, true);
assert.equal(removedPrompt.id, savedPrompt.id);
assert.equal(host.prompts.list().length, 0);
assert.equal(localStorageValues.get("overlayer.promptLibrary.v1"), "[]");
const catalog = await host.providers.listModels("grsai");
assert.deepEqual(Array.from(catalog.models, (item) => item.id), ["gpt-image-2", "nano-banana-2"]);
assert.equal(catalog.node.id, "global");
const chinaCatalog = await host.providers.listModels("grsai", "china");
assert.equal(chinaCatalog.node.id, "china");
const modelStatus = await host.providers.getModelStatus("grsai", "global", "nano-banana-2");
assert.equal(modelStatus.available, true);
const savedCredential = await host.settings.save({
  providerId: "grsai",
  nodeId: "global",
  timeout: "10",
  themeMode: "system",
  locale: "en-US",
  token: "sk-smoke-test-only",
});
assert.equal(savedCredential.hasToken, true);
assert.equal(savedCredential.credentialKind, "live");
assert.equal(savedCredential.token, "");
assert.equal(savedCredential.locale, "en-US");
assert.equal(localStorageValues.get("overlayer.locale"), "en-US");
const privateSettings = await host.settings.read({ providerId: "grsai", includeToken: true });
assert.equal(privateSettings.token, "sk-smoke-test-only");
assert.equal(privateSettings.transport, "provider-api");
const balance = await host.providers.getBalance("grsai", "global", privateSettings.token);
assert.equal(balance.credits, 607200);
let latestTasks = [];
let latestHistory = [];
host.tasks.setEmitter((type, payload) => {
  if (type === "tasks.changed") latestTasks = payload;
  if (type === "history.changed") latestHistory = payload;
});

async function waitForTask(taskId) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const current = latestTasks.find((task) => task.id === taskId);
    if (current && ["inserted", "failed", "cancelled"].includes(current.status)) return current;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  return latestTasks.find((task) => task.id === taskId);
}

async function waitForStatus(taskId, status) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const current = latestTasks.find((task) => task.id === taskId);
    if (current && current.status === status) return current;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  return latestTasks.find((task) => task.id === taskId);
}

assert.throws(() => host.tasks.create({
  providerId: "grsai",
  model: "gpt-image-2",
  prompt: "x".repeat(host.limits.maxPromptLength + 1),
}), (error) => error && error.code === "PROMPT_TOO_LONG");

const created = host.tasks.create({
  providerId: "grsai",
  model: "gpt-image-2",
  prompt: "smoke test",
  outputResolution: "1K",
  aspectMode: "selection",
  aspectRatio: "4:3",
  timeout: "5",
});
const completed = await waitForTask(created.id);
assert.equal(completed && completed.status, "inserted", completed && completed.error);
assert.equal(completed.transport, "provider-api");
assert.equal(calls.generateBody.model, "gpt-image-2");
assert.equal(calls.generateBody.prompt, "smoke test");
assert.equal(calls.generateBody.aspectRatio, "4:3");
assert.equal(calls.generateBody.replyType, "async");
assert.equal(calls.generateBody.images[0], "data:image/png;base64,c21va2U=");
assert.equal(calls.resultPolls, 1);
assert.equal(calls.createdLayers.length, 1);
assert.deepEqual(calls.layerMoves[0], { layerId: 99, anchorId: 3, placement: "placeBefore" });
assert.match(calls.createdLayers[0].name, /^Overlayer · gpt-image-2 · \d{8}-\d{6}$/);
assert.ok(calls.createdLayers[0].name.endsWith(host.utils.formatCompactTimestamp(completed.completedAt)));
assert.equal(calls.putPixels.length, 1);
assert.equal(calls.putLayerMask.length, 1);
assert.equal(calls.putPixels[0].targetBounds.left, 8);
assert.equal(calls.putPixels[0].targetBounds.top, 6);
assert.equal(calls.putLayerMask[0].targetBounds.left, 8);
assert.equal(calls.putLayerMask[0].targetBounds.top, 6);
assert.equal(calls.putLayerMask[0].imageData.components, 1);
assert.equal(latestHistory.length, 1);
assert.equal(latestHistory[0].status, "inserted");
assert.equal(latestHistory[0].prompt, "smoke test");
assert.equal(latestHistory[0].outputResolution, "1K");
assert.equal(latestHistory[0].aspectMode, "selection");
assert.equal(latestHistory[0].aspectRatio, "4:3");
assert.match(latestHistory[0].time, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
assert.equal(latestHistory[0].completedAt, completed.completedAt);

await host.settings.save({
  providerId: "openai",
  nodeId: "official",
  timeout: "10",
  token: "sk-openai-smoke",
});
const openAiSettings = await host.settings.read({ providerId: "openai", includeToken: true });
const openAiCatalog = await host.providers.listModels("openai", "official", openAiSettings.token);
assert.deepEqual(Array.from(openAiCatalog.models, (item) => item.id), ["gpt-image-2", "gpt-image-1"]);
assert.deepEqual(Array.from(openAiCatalog.models[0].capabilities.resolutions), ["1K", "2K", "4K"]);
assert.equal((await host.providers.getModelStatus("openai", "official", "gpt-image-2", openAiSettings.token)).available, true);
const openAiTask = host.tasks.create({
  providerId: "openai",
  model: "gpt-image-2",
  prompt: "openai edit smoke test",
  outputResolution: "2K",
  aspectMode: "manual",
  aspectRatio: "16:9",
  quality: "high",
  timeout: "10",
});
const openAiCompleted = await waitForTask(openAiTask.id);
assert.equal(openAiCompleted && openAiCompleted.status, "inserted", openAiCompleted && openAiCompleted.error);
assert.equal(calls.openAiAuthorization, "Bearer sk-openai-smoke");
assert.equal(calls.openAiForm.model, "gpt-image-2");
assert.equal(calls.openAiForm.prompt, "openai edit smoke test");
assert.equal(calls.openAiForm.size, "2048x1152");
assert.equal(calls.openAiForm.quality, "high");
assert.equal(calls.openAiForm.outputFormat, "png");
assert.ok(calls.openAiForm.image instanceof Blob);
assert.ok(calls.openAiForm.mask instanceof Blob);
await assert.rejects(
  host.providers.getBalance("openai", "official", openAiSettings.token),
  (error) => error && error.code === "PROVIDER_BALANCE_UNSUPPORTED",
);

await host.settings.save({
  providerId: "google",
  nodeId: "official",
  timeout: "10",
  token: "google-smoke-key",
});
const googleSettings = await host.settings.read({ providerId: "google", includeToken: true });
const googleCatalog = await host.providers.listModels("google", "official", googleSettings.token);
assert.deepEqual(Array.from(googleCatalog.models, (item) => item.id), ["gemini-3.1-flash-image"]);
assert.deepEqual(Array.from(googleCatalog.models[0].capabilities.resolutions), ["1K", "2K", "4K"]);
assert.equal((await host.providers.getModelStatus("google", "official", "gemini-3.1-flash-image", googleSettings.token)).available, true);
const googleTask = host.tasks.create({
  providerId: "google",
  model: "gemini-3.1-flash-image",
  prompt: "google edit smoke test",
  outputResolution: "2K",
  aspectMode: "manual",
  aspectRatio: "4:3",
  timeout: "10",
});
const googleCompleted = await waitForTask(googleTask.id);
assert.equal(googleCompleted && googleCompleted.status, "inserted", googleCompleted && googleCompleted.error);
assert.equal(calls.googleApiKey, "google-smoke-key");
assert.equal(calls.googleBody.model, "gemini-3.1-flash-image");
assert.equal(calls.googleBody.input[0].text, "google edit smoke test");
assert.equal(calls.googleBody.input[1].data, "c21va2U=");
assert.equal(calls.googleBody.response_format.aspect_ratio, "4:3");
assert.equal(calls.googleBody.response_format.image_size, "2K");
assert.equal(calls.googleBody.background, true);
assert.equal(calls.googlePolls, 1);
assert.equal(calls.googleDeletes, 1);
await host.settings.save({
  providerId: "kie",
  nodeId: "global",
  timeout: "10",
  token: "kie-smoke-key",
});
const kieSettings = await host.settings.read({ providerId: "kie", includeToken: true });
const kieCatalog = await host.providers.listModels("kie", "global", kieSettings.token);
assert.ok(kieCatalog.models.length >= 10);
assert.ok(kieCatalog.models.some((item) => item.id === "gpt-image-2-image-to-image"));
assert.ok(kieCatalog.models.some((item) => item.id === "nano-banana-2"));
assert.equal((await host.providers.getModelStatus("kie", "global", "nano-banana-2", kieSettings.token)).available, true);
const kieBalance = await host.providers.getBalance("kie", "global", kieSettings.token);
assert.equal(kieBalance.credits, 80);
assert.equal(calls.kieAuthorization, "Bearer kie-smoke-key");
const kieTask = host.tasks.create({
  providerId: "kie",
  model: "nano-banana-2",
  prompt: "kie edit smoke test",
  outputResolution: "1K",
  aspectMode: "manual",
  aspectRatio: "4:3",
  timeout: "10",
});
const kieCompleted = await waitForTask(kieTask.id);
assert.equal(kieCompleted && kieCompleted.status, "inserted", kieCompleted && kieCompleted.error);
assert.match(calls.kieUploadBody.base64Data, /^data:image\/png;base64,/);
assert.equal(calls.kieUploadBody.uploadPath, "overlayer/selections");
assert.equal(calls.kieBody.model, "nano-banana-2");
assert.equal(calls.kieBody.input.prompt, "kie edit smoke test");
assert.deepEqual(Array.from(calls.kieBody.input.image_input), ["https://upload.test/selection.png"]);
assert.equal(calls.kieBody.input.aspect_ratio, "4:3");
assert.equal(calls.kieBody.input.resolution, "1K");
assert.equal(calls.kieBody.input.output_format, "png");
assert.equal(calls.kiePolls, 1);
assert.equal(calls.createdLayers.length, 4);
assert.equal(calls.layerMoves.length, 4);
assert.match(calls.createdLayers[1].name, /^Overlayer · gpt-image-2 · \d{8}-\d{6}$/);
assert.match(calls.createdLayers[2].name, /^Overlayer · gemini-3\.1-flash-image · \d{8}-\d{6}$/);
assert.match(calls.createdLayers[3].name, /^Overlayer · nano-banana-2 · \d{8}-\d{6}$/);
assert.equal(calls.putPixels.length, 4);
assert.equal(calls.putLayerMask.length, 4);
assert.equal(latestHistory.length, 4);
simulateResultNetworkFailure = true;
const pausedTask = host.tasks.create({
  providerId: "grsai",
  model: "gpt-image-2",
  prompt: "pause and resume smoke test",
  outputResolution: "1K",
  aspectMode: "selection",
  aspectRatio: "4:3",
  timeout: "5",
});
const paused = await waitForStatus(pausedTask.id, "paused");
assert.equal(paused && paused.status, "paused", paused && paused.error);
assert.match(paused.error, /远程任务信息已保留/);
simulateResultNetworkFailure = false;
await host.tasks.resume(pausedTask.id);
const resumed = await waitForTask(pausedTask.id);
assert.equal(resumed && resumed.status, "inserted", resumed && resumed.error);
assert.equal(calls.createdLayers.length, 5);
assert.equal(calls.layerMoves.length, 5);
assert.equal(calls.putPixels.length, 5);
assert.equal(calls.putLayerMask.length, 5);
assert.equal(latestHistory.length, 5);
const finalClear = host.tasks.clearHistory();
assert.equal(finalClear.cleared, 5);
assert.equal(finalClear.count, 0);
assert.equal(finalClear.limit, 200);
assert.equal(host.tasks.history().length, 0);
assert.equal(latestHistory.length, 0);
assert.equal(host.resources.stats().count, 0);
await host.settings.deleteCredential("grsai");
await host.settings.deleteCredential("openai");
await host.settings.deleteCredential("google");
await host.settings.deleteCredential("kie");
assert.equal((await host.settings.read({ providerId: "grsai" })).hasToken, false);

console.log("Overlayer smoke test passed: ordered providers + persisted locale -> secure image limits -> pause/resume -> anchored Photoshop layer/mask -> history + prompt library.");
