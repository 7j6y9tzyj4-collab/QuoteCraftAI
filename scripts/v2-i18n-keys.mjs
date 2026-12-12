// Lists every translatable string used by the QuoteMaister 2.0 preview: t("…") in app/v2 + components/v2,
// d("…") document strings, tab labels (label: "…") in layouts, and L("…") data labels in lib/v2.
import fs from "node:fs"; import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.(tsx?|mts)$/.test(e.name) ? [path.join(d, e.name)] : []);
const files = ["app/v2", "components/v2", "lib/v2"].flatMap(d => walk(path.join(root, d))).filter(f => !f.endsWith("dict.ts"));
const keys = new Set();
const un = s => JSON.parse('"' + s + '"');
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/\b(?:t|d|L)\(\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(un(m[1]));
  if (/(layout|Shell)\.tsx$/.test(f)) for (const m of src.matchAll(/label:\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(un(m[1]));
}
export const KEYS = [...keys].sort((a, b) => a.localeCompare(b));
if (process.argv[1] && process.argv[1].endsWith("v2-i18n-keys.mjs")) console.log(KEYS.join("\n"));
