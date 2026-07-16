import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";

const root = path.resolve(import.meta.dirname, "..");
const uiRoot = path.join(root, "ui-prototype");
const outputRoot = path.join(root, "artifacts", "ui-review");
const isWindows = process.platform === "win32";
const npm = isWindows ? process.env.ComSpec || "cmd.exe" : "npm";
const edgeCandidates = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
];

async function command(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      windowsHide: true,
      ...options,
    });
    child.on("error", reject);
    child.on("exit", (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with ${code}`)));
  });
}

async function findEdge() {
  for (const candidate of edgeCandidates) {
    try {
      await access(candidate);
      return candidate;
    } catch (_) {}
  }
  throw new Error("没有找到 Microsoft Edge，无法生成无头截图");
}

async function waitForServer(url) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Vite Preview 未能启动：${url}`);
}

await mkdir(outputRoot, { recursive: true });
const npmArgs = (args) => isWindows
  ? ["/d", "/s", "/c", `npm.cmd ${args.map((arg) => /\s/.test(arg) ? `"${arg}"` : arg).join(" ")}`]
  : args;

await command(npm, npmArgs(["run", "build"]), { cwd: uiRoot });

const preview = spawn(npm, npmArgs(["run", "preview", "--", "--strictPort"]), {
  cwd: uiRoot,
  stdio: "ignore",
  windowsHide: true,
});

const userData = await mkdtemp(path.join(os.tmpdir(), "overlayer-edge-"));
try {
  await waitForServer("http://127.0.0.1:4174/");
  const edge = await findEdge();
  const captures = [
    { name: "generate-300.png", width: 300, height: 760, query: "view=create&width=300" },
    { name: "generate-340.png", width: 340, height: 760, query: "view=create&width=340" },
    { name: "generate-400.png", width: 400, height: 760, query: "view=create&width=400" },
    { name: "parameters-gpt-340.png", width: 340, height: 820, query: "view=create&width=340&model=gpt-image-2&parameters=1" },
    { name: "parameters-banana-340.png", width: 340, height: 820, query: "view=create&width=340&model=banana-edit&parameters=1" },
    { name: "parameters-banana-manual-340.png", width: 340, height: 820, query: "view=create&width=340&model=banana-edit&parameters=1&ratio=1:1" },
    { name: "parameters-banana-300.png", width: 300, height: 940, query: "view=create&width=300&model=banana-edit&parameters=1" },
    { name: "tasks-340.png", width: 340, height: 900, query: "view=tasks&width=340" },
    { name: "history-340.png", width: 340, height: 820, query: "view=history&width=340" },
    { name: "prompts-300.png", width: 300, height: 820, query: "view=prompts&width=300" },
    { name: "prompts-340.png", width: 340, height: 820, query: "view=prompts&width=340" },
    { name: "settings-340.png", width: 340, height: 760, query: "view=create&width=340&settings=1" },
    { name: "about-300.png", width: 300, height: 760, query: "view=create&width=300&about=1" },
    { name: "about-340.png", width: 340, height: 760, query: "view=create&width=340&about=1" },
    { name: "kie-gpt-340.png", width: 340, height: 820, query: "view=create&width=340&provider=kie&model=gpt-image-2-image-to-image&parameters=1" },
    { name: "kie-banana-300.png", width: 300, height: 940, query: "view=create&width=300&provider=kie&model=nano-banana-2&parameters=1" },
    { name: "kie-settings-340.png", width: 340, height: 760, query: "view=create&width=340&provider=kie&settings=1" },
  ];
  const captureFilter = String(process.env.CAPTURE_FILTER || "").trim();
  const selectedCaptures = captureFilter
    ? captures.filter((capture) => capture.name.includes(captureFilter))
    : captures;
  if (!selectedCaptures.length) throw new Error(`没有匹配 CAPTURE_FILTER=${captureFilter} 的截图配置`);

  for (const capture of selectedCaptures) {
    const output = path.join(outputRoot, capture.name);
    const url = `http://127.0.0.1:4174/?embed=1&${capture.query}`;
    await command(edge, [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--run-all-compositor-stages-before-draw",
      "--virtual-time-budget=800",
      `--user-data-dir=${userData}`,
      `--window-size=${capture.width},${capture.height}`,
      `--screenshot=${output}`,
      url,
    ], { cwd: root });
  }
  console.log(`UI review captures written to ${outputRoot}`);
} finally {
  preview.kill();
  const resolvedTemp = path.resolve(userData);
  if (resolvedTemp.startsWith(path.resolve(os.tmpdir()))) {
    await rm(resolvedTemp, { recursive: true, force: true });
  }
}
