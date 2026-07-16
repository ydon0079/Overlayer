import { access, readFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const requiredFiles = [
  "manifest.json",
  "assets/plugin-icon.png",
  "assets/plugin-icon@2x.png",
  "assets/panel-icon-dark.png",
  "assets/panel-icon-dark@2x.png",
  "assets/panel-icon-light.png",
  "assets/panel-icon-light@2x.png",
  "host/index.html",
  "host/core.js",
  "host/provider-registry.js",
  "host/resource-store.js",
  "host/task-store.js",
  "host/settings-store.js",
  "host/prompt-store.js",
  "host/photoshop-adapter.js",
  "host/image-codec.js",
  "host/api-client.js",
  "host/openai-adapter.js",
  "host/google-adapter.js",
  "host/kie-adapter.js",
  "host/task-manager.js",
  "host/main.js",
  "host/styles.css",
  "webview/index.html",
];

await Promise.all(requiredFiles.map((file) => access(path.join(root, file))));

const manifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));
if (manifest.main !== "host/index.html") throw new Error("manifest.main 必须指向 WebView Host");
if (manifest.requiredPermissions?.webview?.allowLocalRendering !== "yes") {
  throw new Error("manifest 缺少本地 WebView 权限");
}
if (manifest.requiredPermissions?.webview?.enableMessageBridge !== "localOnly") {
  throw new Error("本地 WebView 必须仅启用 localOnly 消息桥");
}
if (Number.parseFloat(manifest.host?.minVersion || "0") < 26) {
  throw new Error("本地 WebView 要求 Photoshop 26.0 / UXP 8.0 或更高版本");
}

const panelEntrypoint = manifest.entrypoints?.find((entrypoint) => entrypoint.type === "panel");
if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
  throw new Error("正式插件必须声明顶层插件图标");
}
if (!Array.isArray(panelEntrypoint?.icons) || panelEntrypoint.icons.length < 2) {
  throw new Error("正式面板必须声明深色与浅色 Photoshop 主题图标");
}

async function assertPngIcon(definition, expectedWidth, expectedHeight) {
  if (definition.width !== expectedWidth || definition.height !== expectedHeight) {
    throw new Error(`图标逻辑尺寸必须为 ${expectedWidth} × ${expectedHeight}：${definition.path}`);
  }
  if (!Array.isArray(definition.scale) || !definition.scale.includes(1) || !definition.scale.includes(2)) {
    throw new Error(`图标必须同时声明 1× 与 2×：${definition.path}`);
  }
  const extension = path.extname(definition.path);
  const retinaPath = `${definition.path.slice(0, -extension.length)}@2x${extension}`;
  for (const [relative, width, height] of [
    [definition.path, expectedWidth, expectedHeight],
    [retinaPath, expectedWidth * 2, expectedHeight * 2],
  ]) {
    const bytes = await readFile(path.join(root, relative));
    const isPng = bytes.length >= 24 && bytes.subarray(1, 4).toString("ascii") === "PNG";
    if (!isPng || bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height) {
      throw new Error(`PNG 图标尺寸无效，应为 ${width} × ${height}：${relative}`);
    }
  }
}

await Promise.all([
  ...manifest.icons.map((icon) => assertPngIcon(icon, 24, 24)),
  ...panelEntrypoint.icons.map((icon) => assertPngIcon(icon, 23, 23)),
]);

const webviewHtml = await readFile(path.join(root, "webview/index.html"), "utf8");
const assetMatches = [...webviewHtml.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]);
for (const asset of assetMatches) {
  if (/^(https?:|data:|#)/.test(asset)) continue;
  await access(path.resolve(root, "webview", asset));
}

const assetDirectory = path.join(root, "webview", "assets");
const { readdir } = await import("node:fs/promises");
const assetFiles = await readdir(assetDirectory);
let webviewJavaScript = "";
for (const file of assetFiles.filter((name) => name.endsWith(".js"))) {
  const source = await readFile(path.join(assetDirectory, file), "utf8");
  webviewJavaScript += source;
  if (source.includes('require("photoshop")') || source.includes("require('photoshop')")) {
    throw new Error(`WebView UI 不得直接依赖 Photoshop：${file}`);
  }
}

if (!webviewJavaScript.includes("overlayer.bridge.v2")) {
  throw new Error("WebView 构建产物缺少 v2 握手桥");
}
if (!webviewJavaScript.includes("history.clear") || !webviewJavaScript.includes("prompts.create") || !webviewJavaScript.includes("tasks.resume")) {
  throw new Error("WebView 构建产物缺少历史清理或提示词库 Bridge");
}
if (!webviewJavaScript.includes("en-US") || !webviewJavaScript.includes("zh-CN") || !webviewJavaScript.includes("Follow Photoshop")) {
  throw new Error("WebView 构建产物缺少中英文界面或主题文案");
}
for (const marker of ["mock-preview", "preview-running", "browser-preview", "红色丝绒扶手椅"]) {
  if (webviewJavaScript.includes(marker)) {
    throw new Error(`正式 WebView 构建产物包含浏览器 Mock 数据：${marker}`);
  }
}

const hostIndex = await readFile(path.join(root, "host/index.html"), "utf8");
if (/uxpallowinspector\s*=\s*["']true["']/i.test(hostIndex)) {
  throw new Error("正式 Host 不得默认启用 WebView Inspector");
}
for (const file of requiredFiles.filter((name) => name.startsWith("host/") && name.endsWith(".js"))) {
  const scriptName = path.basename(file);
  if (!hostIndex.includes(`src="host/${scriptName}"`)) {
    throw new Error(`Host 未加载能力模块：${scriptName}`);
  }
}

const hostMain = await readFile(path.join(root, "host/main.js"), "utf8");
if (!hostMain.includes("bridge.connect") || !hostMain.includes("protocolVersion")) {
  throw new Error("UXP Host 缺少握手协议");
}
if (!hostMain.includes("history.clear") || !hostMain.includes("prompts.create") || !hostMain.includes("tasks.resume") || !hostMain.includes("theme.changed")) {
  throw new Error("UXP Host 缺少历史清理或提示词库协议");
}

const taskManager = await readFile(path.join(root, "host/task-manager.js"), "utf8");
if (!taskManager.includes("HISTORY_LIMIT = 200") || !taskManager.includes("formatCompactTimestamp")) {
  throw new Error("Task Manager 缺少 200 条历史上限或规范图层时间戳");
}

const settingsStore = await readFile(path.join(root, "host/settings-store.js"), "utf8");
if (!settingsStore.includes('themeMode: "system"')) {
  throw new Error("设置缺少跟随 Photoshop 的主题模式");
}
if (!settingsStore.includes('locale: "zh-CN"') || !settingsStore.includes("overlayer.locale")) {
  throw new Error("设置缺少持久化中英文语言选项");
}

const providerRegistry = await readFile(path.join(root, "host/provider-registry.js"), "utf8");
if (!(providerRegistry.indexOf('id: "kie"') < providerRegistry.indexOf('id: "grsai"')
  && providerRegistry.indexOf('id: "grsai"') < providerRegistry.indexOf('id: "openai"')
  && providerRegistry.indexOf('id: "openai"') < providerRegistry.indexOf('id: "google"'))) {
  throw new Error("供应商顺序必须为 Kie.ai、Grsai、OpenAI、Google");
}

console.log("Overlayer validation passed: bilingual WebView + ordered providers + isolated resource/task/Photoshop capability host.");
