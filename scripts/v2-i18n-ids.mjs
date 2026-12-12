// Stable translation ids for the QuoteMaister 2.0 preview.
// Today the English text is the lookup key. This file gives every string a permanent id so the wording can later be
// edited without breaking translations: `node scripts/v2-i18n-ids.mjs --write` adds ids for NEW strings and never
// changes or reuses an existing id. tests/unit/v2_i18n.test.mjs fails when a string has no id.
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
import { KEYS } from "./v2-i18n-keys.mjs";
const file = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../lib/v2/i18n-ids.json");
export const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {});
export const makeId = s => {
  const slug = s.toLowerCase().replace(/\{[a-z]+\}/g, " ").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36).replace(/_+$/, "") || "text";
  return `${slug}.${crypto.createHash("sha256").update(s).digest("hex").slice(0, 6)}`;
};
if (process.argv.includes("--write")) {
  const ids = load(), have = new Set(Object.values(ids));
  let added = 0;
  for (const k of KEYS) if (!have.has(k)) { ids[makeId(k)] = k; added++; }
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(ids).sort(([a], [b]) => a.localeCompare(b))), null, 1) + "\n");
  console.log(`i18n ids: ${Object.keys(ids).length} total, ${added} added`);
}
