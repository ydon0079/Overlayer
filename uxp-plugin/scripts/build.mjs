import { spawn } from "node:child_process";
import { build, context } from "esbuild";
import path from "node:path";
import process from "node:process";

const pluginRoot = path.resolve(import.meta.dirname, "..");
const uiRoot = path.resolve(pluginRoot, "..", "ui-prototype");
const watch = process.argv.includes("--watch");
const isWindows = process.platform === "win32";
const npm = isWindows ? process.env.ComSpec || "cmd.exe" : "npm";
const script = watch ? "watch:uxp" : "build:uxp";
const args = isWindows
  ? ["/d", "/s", "/c", `npm.cmd run ${script}`]
  : ["run", script];

await import("./generate-icons.mjs");

const codecOptions = {
  entryPoints: [path.join(pluginRoot, "codec", "image-codec-entry.mjs")],
  outfile: path.join(pluginRoot, "host", "image-codec.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2018",
  minify: true,
  sourcemap: false,
  define: { "process.env.NODE_ENV": '"production"' },
};

let codecContext = null;
if (watch) {
  codecContext = await context(codecOptions);
  await codecContext.watch();
} else {
  await build(codecOptions);
}

const child = spawn(npm, args, {
  cwd: uiRoot,
  stdio: "inherit",
  windowsHide: true,
});

child.on("error", (error) => {
  console.error(error);
  process.exitCode = 1;
});

child.on("exit", async (code) => {
  if (codecContext) await codecContext.dispose();
  if (code !== 0 || watch) {
    process.exitCode = code || 0;
    return;
  }
  await import("./validate.mjs");
});
