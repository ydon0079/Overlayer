import { readFile } from "node:fs/promises";
import path from "node:path";
import { translationKeys } from "../src/i18n.js";

const root = path.resolve(import.meta.dirname, "..");
const source = await readFile(path.join(root, "src", "App.jsx"), "utf8");
const chinese = new Set(translationKeys("zh-CN"));
const english = new Set(translationKeys("en-US"));
const used = new Set(Array.from(source.matchAll(/\bt\("([A-Za-z][A-Za-z0-9]*)"/g), (match) => match[1]));
const requiredDynamic = [
  "queued", "generating", "queryPaused", "awaitingInsert", "autoInserted", "cancelled",
  "generationFailed", "completed", "failed", "otherModels", "advancedRoutes",
];
requiredDynamic.forEach((key) => used.add(key));

const missingChinese = Array.from(used).filter((key) => !chinese.has(key));
const missingEnglish = Array.from(used).filter((key) => !english.has(key));
const asymmetric = Array.from(new Set([...chinese, ...english])).filter((key) => !chinese.has(key) || !english.has(key));
if (missingChinese.length || missingEnglish.length || asymmetric.length) {
  throw new Error(JSON.stringify({ missingChinese, missingEnglish, asymmetric }, null, 2));
}

console.log(`Overlayer i18n check passed: ${used.size} UI keys, ${chinese.size} bilingual messages.`);
