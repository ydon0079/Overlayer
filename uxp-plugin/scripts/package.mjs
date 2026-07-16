import { access, cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const pluginRoot = path.resolve(import.meta.dirname, "..");
const workspaceRoot = path.resolve(pluginRoot, "..");
const manifest = JSON.parse(await readFile(path.join(pluginRoot, "manifest.json"), "utf8"));
const releaseRoot = path.join(workspaceRoot, "artifacts", "release");
const target = path.join(releaseRoot, `Overlayer-${manifest.version}`);
const entries = ["manifest.json", "assets", "host", "webview", "README.md"];

async function exists(file) {
  try { await access(file); return true; }
  catch (_) { return false; }
}

async function productionPackages(projectRoot) {
  const lock = JSON.parse(await readFile(path.join(projectRoot, "package-lock.json"), "utf8"));
  const packages = [];
  for (const [relative, metadata] of Object.entries(lock.packages || {})) {
    if (!relative || metadata.dev === true || !relative.includes("node_modules/")) continue;
    const directory = path.join(projectRoot, relative);
    const packageFile = path.join(directory, "package.json");
    if (!await exists(packageFile)) continue;
    const current = JSON.parse(await readFile(packageFile, "utf8"));
    packages.push({
      name: current.name || relative.split("node_modules/").pop(),
      version: current.version || metadata.version || "unknown",
      license: current.license || metadata.license || "unknown",
      directory,
      relative,
    });
  }
  return packages;
}

async function copyThirdPartyLicenses() {
  const licenseRoot = path.join(target, "third-party-licenses");
  const overrideRoot = path.join(workspaceRoot, "third-party-license-overrides");
  await mkdir(licenseRoot, { recursive: true });
  const projects = [path.join(workspaceRoot, "ui-prototype"), pluginRoot];
  const all = (await Promise.all(projects.map(productionPackages))).flat();
  const unique = new Map();
  for (const current of all) unique.set(`${current.name}@${current.version}`, current);
  const manifestEntries = [];
  for (const [key, current] of Array.from(unique.entries()).sort(([left], [right]) => left.localeCompare(right))) {
    const directoryFiles = await readdir(current.directory);
    let files = directoryFiles.filter((name) => /^(license|copying|notice)(\.|$)/i.test(name));
    if (files.length === 0) {
      const readmes = directoryFiles.filter((name) => /^readme(\.|$)/i.test(name));
      for (const readme of readmes) {
        const content = await readFile(path.join(current.directory, readme), "utf8");
        if (/Permission is hereby granted/i.test(content) && /THE SOFTWARE IS PROVIDED/i.test(content)) {
          files.push(readme);
        }
      }
    }
    const copied = [];
    for (const file of files) {
      const safe = `${key.replace(/[^a-z0-9@._-]+/gi, "_")}__${file.replace(/[^a-z0-9._-]+/gi, "_")}`;
      await cp(path.join(current.directory, file), path.join(licenseRoot, safe));
      copied.push(safe);
    }
    if (copied.length === 0) {
      const overrideName = `${key.replace(/[^a-z0-9@._-]+/gi, "_")}__LICENSE.md`;
      const overrideFile = path.join(overrideRoot, overrideName);
      if (await exists(overrideFile)) {
        await cp(overrideFile, path.join(licenseRoot, overrideName));
        copied.push(overrideName);
      }
    }
    manifestEntries.push({ name: current.name, version: current.version, license: current.license, files: copied });
  }
  await writeFile(path.join(licenseRoot, "MANIFEST.json"), `${JSON.stringify(manifestEntries, null, 2)}\n`, "utf8");
  return manifestEntries;
}

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
for (const entry of entries) {
  await cp(path.join(pluginRoot, entry), path.join(target, entry), { recursive: true });
}
await cp(path.join(workspaceRoot, "THIRD_PARTY_NOTICES.md"), path.join(target, "THIRD_PARTY_NOTICES.md"));
const thirdPartyPackages = await copyThirdPartyLicenses();
const sourceLicense = path.join(workspaceRoot, "LICENSE");
const sourceLicenseIncluded = await exists(sourceLicense);
if (sourceLicenseIncluded) await cp(sourceLicense, path.join(target, "LICENSE"));

const packageInfo = {
  name: manifest.name,
  id: manifest.id,
  version: manifest.version,
  minimumPhotoshopVersion: manifest.host && manifest.host.minVersion,
  createdAt: new Date().toISOString(),
  sourceLicenseIncluded,
  thirdPartyPackages: thirdPartyPackages.length,
};
await writeFile(path.join(target, "PACKAGE.json"), `${JSON.stringify(packageInfo, null, 2)}\n`, "utf8");

console.log(`Release staging created: ${target}`);
if (!sourceLicenseIncluded) {
  console.log("LICENSE not included: project owner confirmation is still required before public distribution.");
}
