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

// plural forms: Ukrainian and Polish have one / few / many
const { plural, pluralCategory } = await import("../../lib/v2/i18n.ts");
const ROWS = { en: { one: "{n} row", other: "{n} rows" }, uk: { one: "{n} рядок", few: "{n} рядки", many: "{n} рядків", other: "{n} рядка" }, pl: { one: "{n} wiersz", few: "{n} wiersze", many: "{n} wierszy", other: "{n} wiersza" }, es: { one: "{n} fila", other: "{n} filas" } };
t(plural("en", 1, ROWS) === "1 row" && plural("en", 2, ROWS) === "2 rows" && plural("en", 0, ROWS) === "0 rows", "English plural");
t(plural("uk", 1, ROWS) === "1 рядок" && plural("uk", 3, ROWS) === "3 рядки" && plural("uk", 5, ROWS) === "5 рядків" && plural("uk", 11, ROWS) === "11 рядків" && plural("uk", 21, ROWS) === "21 рядок" && plural("uk", 22, ROWS) === "22 рядки", "Ukrainian one / few / many");
t(plural("pl", 1, ROWS) === "1 wiersz" && plural("pl", 2, ROWS) === "2 wiersze" && plural("pl", 5, ROWS) === "5 wierszy" && plural("pl", 12, ROWS) === "12 wierszy" && plural("pl", 22, ROWS) === "22 wiersze", "Polish one / few / many");
t(plural("es", 1, ROWS) === "1 fila" && plural("es", 7, ROWS) === "7 filas" && pluralCategory("uk", 1.5) === "other" && plural("uk", 1.5, ROWS) === "1.5 рядка", "Spanish plural; fractions use `other`");
t(plural("uk", 4, { en: { other: "{n} x" }, uk: { other: "{n} y" }, pl: { other: "" }, es: { other: "" } }) === "4 y", "a missing category falls back to `other`");
// count-dependent interface text must not be glued from a number and a noun: every {n}/{a}/{b} string is count-neutral by wording
for (const k of KEYS.filter(k => /\{(n|a|b)\}/.test(k))) t(["{a} of {b} tasks", "{n} new notifications", "Photo {n}", "Row {n}"].includes(k), "new counted string needs plural(): " + k);

// stable ids: every string has exactly one permanent id
const { load, makeId } = await import("../../scripts/v2-i18n-ids.mjs");
const IDS = load(), byText = new Map(Object.entries(IDS).map(([id, text]) => [text, id]));
t(new Set(Object.values(IDS)).size === Object.keys(IDS).length, "one id per string");
const noId = KEYS.filter(k => !byText.has(k));
t(noId.length === 0, "strings without a stable id (run: node scripts/v2-i18n-ids.mjs --write): " + JSON.stringify(noId.slice(0, 10)));
t(Object.keys(IDS).every(id => /^[a-z0-9_]+\.[0-9a-f]{6}$/.test(id)) && makeId("New Estimate") === byText.get("New Estimate"), "id format is stable");

// isolation: the preview must not reach Supabase, the app's API routes or the network
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
// lib/calcEngine, lib/tiers, lib/calcTypes, lib/types: estimate block (owner approval, 11 December 2026).
// lib/statement, lib/receiptBatch, lib/storeImport: project money (owner approval, 11 December 2026); lib/changeOrder
// is their only in-repository transitive dependency (a type referenced from lib/statement) and is held to the same
// rules. lib/storeImport also imports two functions of the npm package "fflate" (unzipping an Excel file in memory);
// that is the only package any reused module may import, and only those two names.
// lib/outline (finger drawing → walls, RoomDraw) and lib/floorGeo (floor-plan geometry, moved out of FloorDraft
// unchanged): the room plan (C06); no imports but lib/survey, not protected areas.
// Type-only references a reused module may keep to a module the preview never loads: TypeScript erases them, so no
// code of the target reaches the preview. lib/survey's Room names lib/tiles' RoomTiles type (lib/tiles itself uses
// three.js and is NOT reusable); the preview does not use that field.
// lib/geometry/*: the QuoteMaister Geometry Engine (owner, 12 December 2026) — one source of geometry for the survey,
// the plan, 3D, scans and the estimate; pure (no imports but each other, lib/survey and lib/floorGeo).
const TYPE_ONLY = { "lib/survey": ["lib/tiles"] };
// lib/survey: the site survey's shape and exact areas (C05; no imports, not a protected area).
// lib/aiCredits/core: the business-independent AI credits rules (S05; no imports, no money, held to the same rules).
// lib/company: the company profile's shape and cleanCompany, for the first-run set-up (S02; not a protected area,
// no imports of its own; held to the same rules).
const REUSED = ["lib/calcEngine", "lib/tiers", "lib/calcTypes", "lib/types", "lib/statement", "lib/receiptBatch", "lib/changeOrder", "lib/storeImport", "lib/company", "lib/aiCredits/core", "lib/survey", "lib/outline", "lib/floorGeo", "lib/geometry/units", "lib/geometry/shape", "lib/geometry/measure", "lib/geometry/fit", "lib/geometry/openings", "lib/geometry/model", "lib/geometry/ops", "lib/geometry/history", "lib/geometry/draft", "lib/geometry/floor", "lib/geo/types", "lib/geo/walls", "lib/geo/match", "lib/geo/openings", "lib/geo/partitions", "lib/geo/check", "lib/geo/build", "lib/geo/ops", "lib/geo/migrate/legacy", "lib/geo/migrate/kinds", "lib/geo/migrate/sources", "lib/geo/migrate/read", "lib/geo/migrate/record", "lib/geo/migrate/migrate", "lib/geo/measure/quantity", "lib/geo/measure/units", "lib/geo/measure/display", "lib/geo/measure/area", "lib/geo/measure/gate", "lib/geo/measure/openings", "lib/geo/measure/walls", "lib/geo/measure/index", "lib/geo/measure/partitions", "lib/geo/measure/junctions", "lib/geo/measure/faces", "lib/geo/measure/surfaces", "lib/geo/measure/room", "lib/geo/measure/runtime"];
const PACKAGES = { "lib/storeImport": { fflate: ["unzipSync", "strFromU8"] } };
const files = ["app/v2", "components/v2", "lib/v2"].flatMap(d => walk(path.join(root, d))).filter(f => /\.(tsx?|css)$/.test(f));
for (const f of files) {
  const src = fs.readFileSync(f, "utf8"), rel = path.relative(root, f);
  assert.ok(!/from\s+["'][^"']*supabase|createClient|SUPABASE_|supabase\.co/i.test(src), "no Supabase import / client / URL in " + rel);
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|["'`]\/api\//.test(src), "no network / API call in " + rel);
  // Imports: v2 modules, plus a short list of the application's own PURE calculation modules that the preview reuses
  // unchanged instead of copying their formulas (estimate lines, totals, Good / Better / Best). Nothing else.
  for (const m of src.matchAll(/from\s+"(@\/[^"]+)"/g)) assert.ok(/^@\/(components\/v2|lib\/v2)\//.test(m[1]) || REUSED.includes(m[1].slice(2)), `${rel} imports only v2 modules or an allowed calculation module (found ${m[1]})`);
  // a relative import must not be a way around the rule above
  for (const m of src.matchAll(/from\s+"(\.\.?\/[^"]+)"/g)) {
    const target = path.relative(root, path.resolve(path.dirname(f), m[1])).split(path.sep).join("/");
    assert.ok(/^(app\/v2|components\/v2|lib\/v2)\//.test(target) || REUSED.includes(target), `${rel}: relative import stays inside the preview or goes to an allowed calculation module (found ${target})`);
  }
}
// The allowed calculation modules are pure: no Supabase, no network, no environment, no storage, and they import
// only each other. If one of them ever gains such a dependency, the preview must stop importing it.
for (const mod of REUSED) {
  const file = path.join(root, mod + ".ts"), raw = fs.readFileSync(file, "utf8");
  // comments are not code: a comment may mention where a field is stored (e.g. "Supabase Storage"). Block comments
  // and line comments are removed before the checks; "//" right after ":" (a URL in a string) is kept.
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.ok(!/supabase|createClient|process\.env|\bfetch\s*\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|document\.|window\./i.test(src), "allowed calculation module is pure: " + mod);
  // no way to load anything else at run time, read the environment or reach a global
  assert.ok(!/\brequire\s*\(|\bprocess\b|globalThis|\beval\s*\(|new\s+Function|navigator\.|cookie/i.test(src), "allowed calculation module has no dynamic import, environment or global access: " + mod);
  // `import("./x").Type` is allowed only as a type reference to another allowed module; a run-time import() is not
  for (const m of src.matchAll(/(\bawait\s+)?\bimport\s*\(\s*([^)]*)\)(\.[A-Za-z_]\w*)?/g)) {
    const lit = /^"([^"]+)"$/.exec(m[2].trim());
    const target = lit ? (lit[1].startsWith("@/") ? lit[1].slice(2) : path.relative(root, path.resolve(path.dirname(file), lit[1])).split(path.sep).join("/")) : "";
    assert.ok(!m[1] && !!m[3] && (REUSED.includes(target) || TYPE_ONLY[mod]?.includes(target)), `${mod}: import(...) is only a type reference to an allowed module (found ${m[0]})`);
  }
  // every import statement is accounted for below (static `from "..."` only; side-effect imports are not allowed)
  assert.ok((src.match(/^\s*import\b/gm) || []).length === (src.match(/from\s+"[^"]+"/g) || []).length && !/^\s*import\s+["']/m.test(src), "allowed calculation module has only plain static imports: " + mod);
  for (const m of src.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g)) {
    if (!/^[.@]/.test(m[3])) {
      const allowed = PACKAGES[mod]?.[m[3]];
      const names = m[2].split(",").map(x => x.trim()).filter(Boolean);
      assert.ok(!!allowed && names.every(x => allowed.includes(x)), `${mod} imports a package it is not allowed to (found ${m[3]}: ${names.join(", ")})`);
      continue;
    }
    const target = m[3].startsWith("@/") ? m[3].slice(2) : path.relative(root, path.resolve(path.dirname(file), m[3])).split(path.sep).join("/");
    assert.ok(REUSED.includes(target), `${mod} imports only other allowed calculation modules (found ${target})`);
  }
  // every import statement has the `import {…} from "…"` / `import type {…} from "…"` form checked above
  assert.ok((src.match(/^\s*import\b/gm) || []).length === [...src.matchAll(/import\s+(type\s+)?\{[^}]*\}\s+from\s+"[^"]+"/g)].length, "allowed module imports only named bindings: " + mod);
  n += 4;
}
n += files.length;
console.log(`v2 i18n: ${n} checks passed (${KEYS.length} strings × uk/pl/es, placeholders, USD, ${files.length} preview files isolated from Supabase/API)`);
