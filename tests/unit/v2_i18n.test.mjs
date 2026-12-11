// tsx tests/unit/v2_i18n.test.mjs — QuoteMaister 2.0 preview: every interface string has uk / pl / es translations,
// placeholders survive, the preview never imports Supabase or calls an API, and money stays USD.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
const { KEYS } = await import("../../scripts/v2-i18n-keys.mjs");
const { DICT } = await import("../../lib/v2/dict.ts");
const { translate, LANGS } = await import("../../lib/v2/i18n.ts");
const { money } = await import("../../lib/v2/demo.ts");
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };

t(LANGS.map(l => l.code).join() === "en,uk,pl,es", "four languages: en, uk, pl, es");
const missing = KEYS.filter(k => !DICT[k]);
t(missing.length === 0, "strings without translations: " + JSON.stringify(missing.slice(0, 20)));
const unused = Object.keys(DICT).filter(k => !KEYS.includes(k));
t(unused.length === 0, "dictionary entries not used anywhere: " + JSON.stringify(unused.slice(0, 20)));
for (const [k, v] of Object.entries(DICT)) {
  assert.ok(Array.isArray(v) && v.length === 3 && v.every(x => typeof x === "string" && x.trim()), "3 non-empty translations: " + k);
  const ph = (k.match(/\{[a-z]+\}/g) || []).sort().join();
  for (const x of v) assert.equal((x.match(/\{[a-z]+\}/g) || []).sort().join(), ph, "placeholders kept: " + k);
}
n += Object.keys(DICT).length;
t(translate("uk", "New Estimate") === "Новий кошторис" && translate("pl", "New Estimate") === "Nowa wycena" && translate("es", "New Estimate") === "Nuevo presupuesto", "translate() picks the language");
t(translate("en", "New Estimate") === "New Estimate" && translate("pl", "Not in dict") === "Not in dict", "English is the source; unknown text falls back to itself");
t(translate("es", "{a} of {b} tasks", { a: 3, b: 9 }) === "3 de 9 tareas", "variables are filled in");
t(money(1234.5, true) === "$1,234.50" && money(9400) === "$9,400", "money is always USD in en-US format");

// isolation: the preview must not reach Supabase, the app's API routes or the network
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const files = ["app/v2", "components/v2", "lib/v2"].flatMap(d => walk(path.join(root, d))).filter(f => /\.(tsx?|css)$/.test(f));
for (const f of files) {
  const src = fs.readFileSync(f, "utf8"), rel = path.relative(root, f);
  assert.ok(!/from\s+["'][^"']*supabase|createClient|SUPABASE_|supabase\.co/i.test(src), "no Supabase import / client / URL in " + rel);
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|["'`]\/api\//.test(src), "no network / API call in " + rel);
  for (const m of src.matchAll(/from\s+"(@\/[^"]+)"/g)) assert.ok(/^@\/(components\/v2|lib\/v2)\//.test(m[1]), `${rel} imports only v2 modules (found ${m[1]})`);
}
n += files.length;
console.log(`v2 i18n: ${n} checks passed (${KEYS.length} strings × uk/pl/es, placeholders, USD, ${files.length} preview files isolated from Supabase/API)`);
