// QuoteMaister 2.0 preview — estimate block (check, remembered rules, options and tiers, archive, deposit, versions).
// The point of these checks: the screens show amounts computed by the application's own functions, and the sample
// data is consistent with them. Run: npx tsx tests/unit/v2_estimate.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };

const D = await import("../../lib/v2/demoEstimate.ts");
const E = await import("../../lib/calcEngine.ts");
const T = await import("../../lib/tiers.ts");
const r2 = x => Math.round(x * 100) / 100;

// ---- sample lines are real CalcItems the engine accepts ----
const lines = D.demoEstimateLines(true);
for (const l of lines) {
  const c = E.computeCalcLine(l, 1, true);
  t(Object.values(c).every(Number.isFinite) && c.lineTotal > 0 && Math.abs(c.labor + c.materials + c.supplies + c.finish - c.lineTotal) < 1e-9, "line computes and its parts add up: " + l.name);
  t(D.UNIT_SHORT[l.unit] && ["basic", "standard", "difficult"].includes(l.difficulty) && l.difficultyMultipliers[l.difficulty] > 0, "line has a known unit and complexity: " + l.name);
}
t(new Set(lines.map(l => l.id)).size === lines.length && lines.some(l => l.optional) && lines.some(l => (l.finishRate || 0) > 0), "ids are unique; the sample has an optional line and a finish allowance");
const noMat = D.demoEstimateLines(false);
t(noMat.every(l => l.materialRate === 0 && !l.finishRate && l.suppliesPct === 0) && noMat.every((l, i) => l.laborRate === lines[i].laborRate), "'Include materials' off: materials are zero, labor is untouched");

// ---- the engine's rules the screen relies on ----
const totals = E.computeCalcTotals(lines, 1, true);
const optional = lines.filter(l => l.optional).reduce((a, l) => a + E.computeCalcLine(l, 1, true).lineTotal, 0);
const everything = lines.reduce((a, l) => a + E.computeCalcLine(l, 1, true).lineTotal, 0);
t(optional > 0 && Math.abs(totals.lineTotal - (everything - optional)) < 1e-6, "optional lines are not in the total");
const hard = E.computeCalcLine({ ...lines[3], difficulty: "difficult" }, 1, true), std = E.computeCalcLine(lines[3], 1, true);
t(Math.abs(hard.labor - std.labor * 1.25) < 1e-9 && hard.materials === std.materials, "complexity changes labor only");

// base summary exactly as the editor calls it
const off = { ...T.DEFAULT_TIERS, enabled: false, mult: [1, 1, 1] };
const base = T.tierSummary(lines.map(l => ({ ...l, tiers: undefined })), off, 0, { loc: 1, includeFinish: true, depositPct: 25 });
t(base.total === r2(totals.lineTotal) && base.deposit === r2(base.total * 0.25) && base.discount === 0, "base total and 25% deposit come from tierSummary and match the engine's total");
t(T.tierSummary(lines.map(l => ({ ...l, tiers: undefined })), off, 0, { loc: 1, includeFinish: true, depositPct: 0 }).deposit === 0, "no deposit when the percentage is zero");

// Good / Better / Best
const tiers = { ...T.DEFAULT_TIERS, enabled: true };
const opt = [0, 1, 2].map(i => T.tierSummary(lines, tiers, i, { loc: 1, includeFinish: true, depositPct: 25 }));
t(opt[0].totals.labor === opt[1].totals.labor && opt[1].totals.labor === opt[2].totals.labor, "three options: labor is the same in each");
t(opt[0].totals.materials < opt[1].totals.materials && opt[1].totals.materials < opt[2].totals.materials && opt[0].total < opt[1].total && opt[1].total < opt[2].total, "three options: materials and totals rise with the option");
t(opt[0].total === base.total, "the first option (×1) equals the plain estimate");
const onlyBest = lines.map(l => (l.id === "i5" ? { ...l, tiers: [2] } : l));
const ob = [0, 1, 2].map(i => T.tierSummary(onlyBest, tiers, i, { loc: 1, includeFinish: true }));
t(ob[0].items.every(l => l.id !== "i5") && ob[2].items.some(l => l.id === "i5") && ob[0].total < opt[0].total, "a line limited to one option is left out of the others");
t(T.inTier({ ...lines[0], tiers: undefined }, 0) && T.inTier({ ...lines[0], tiers: [1, 2] }, 2) && !T.inTier({ ...lines[0], tiers: [1, 2] }, 0), "inTier: no list means every option");

// ---- "Check estimate" suggestions, versions, archive, rules, deposit settings ----
for (const s of D.demoCheckSuggestions) t(s.why.length > 10 && E.computeCalcLine(s.item, 1, true).lineTotal > 0 && !lines.some(l => l.name === s.item.name), "suggestion is a priced line that is not in the estimate yet: " + s.item.name);
t(D.demoVersions.filter(v => v.state === "current").length === 1 && D.demoVersions[0].state === "current" && D.demoVersions.slice(1).every(v => v.total > 0 && v.note), "one current version first; earlier versions keep their own total and note");
t([...D.demoVersions].sort((a, b) => b.date.localeCompare(a.date)).map(v => v.id).join() === D.demoVersions.map(v => v.id).join(), "versions are listed newest first");
const demo = await import("../../lib/v2/demo.ts");
t(D.demoArchive.every(a => demo.clientById(a.clientId) && a.total > 0 && /^\d{4}-\d\d-\d\d$/.test(a.date)) && !D.demoArchive.some(a => demo.estimates.some(e => e.id === a.id)), "archived estimates belong to known clients and are not in the active list");
t(D.demoRememberedRules.some(r => r.on) && D.demoRememberedRules.some(r => !r.on) && new Set(D.demoRememberedRules.map(r => r.id)).size === D.demoRememberedRules.length, "remembered rules: some on, some off, unique ids");
t(/@example\.com$/.test(D.demoDepositSettings.zelleTo) && D.demoDepositSettings.minimumJob > 0 && D.demoDepositSettings.defaultPct > 0 && D.demoDepositSettings.defaultPct <= 100, "deposit settings are invented (example.com) and sane");

// ---- the screens: amounts come from the app's functions, not from formulas written in the preview ----
const editor = read("components/v2/owner/EstimateEditor.tsx"), data = read("lib/v2/demoEstimate.ts");
t(/import \{ computeCalcLine \} from "@\/lib\/calcEngine"/.test(editor) && /import \{[^}]*\btierSummary\b[^}]*\} from "@\/lib\/tiers"/.test(editor), "the editor imports the app's line and totals functions");
const code = editor.replace(/\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
t(!/Math\.(round|floor|ceil)|toFixed|\.reduce\(/.test(code), "the editor does no rounding or summing of its own");
t(!/(quantity|laborRate|materialRate|finishRate|lineTotal|total|deposit|labor|materials)\s*[*/+-]\s*[\w(]/.test(code.replace(/className="[^"]*"/g, "").replace(/"[^"]*"/g, '""')), "no arithmetic on amounts in the editor");
t(!/[*/]\s*\d|\breduce\(|Math\./.test(data.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "")), "the sample-data file holds data only, no formula");
t(editor.includes("calc.base.deposit") && editor.includes("o.deposit") && editor.includes("calc.base.total") && editor.includes("lineOf(l).lineTotal"), "total, deposit and line amounts shown are the functions' results");
t(/disabled=\{items\.filter\(shown\)\.length === 0\}/.test(editor), "'Send' is disabled when the estimate has no non-optional line");
t(!/localStorage|sessionStorage|indexedDB|\bfetch\s*\(/.test(editor + read("app/v2/(owner)/tools/remembered/page.tsx") + read("app/v2/(owner)/estimates/page.tsx")), "nothing is stored or sent by the new screens");
const list = read("app/v2/(owner)/estimates/page.tsx"), form = read("app/v2/(owner)/estimates/new/page.tsx");
t(list.includes("`/v2/estimates/new?demo=result&id=${e.id}`") && form.includes('est.status === "accepted"') && editor.includes('t("Create Project")'), "an accepted estimate opens with 'Create Project'");
t(list.includes('t("Archive")') && read("app/v2/(owner)/more/page.tsx").includes('href="/v2/tools/remembered"'), "archive and 'What the app remembers' are reachable");

// ---- Codex round 1 (PR #14) ----
// 1. typing a decimal: the draft text is kept, a number is reported only when the text is one
const N = await import("../../lib/v2/numDraft.ts");
for (const [text, want] of [["1", 1], ["1.", 1], ["1.5", 1.5], ["1,5", 1.5], [".5", 0.5], ["0.", 0], ["012", 12], [" 2.50 ", 2.5], ["", null], [".", null], [",", null], ["abc", null], ["1.2.3", null], ["-1", null], ["1e3", null], ["Infinity", null]]) t(N.parseDraft(text) === want, `parseDraft(${JSON.stringify(text)}) → ${want}`);
t(N.draftShows("1.", 1) && N.draftShows("1.50", 1.5) && !N.draftShows("1.", 1.5) && !N.draftShows("", 0), "a draft that already shows the value is not rewritten");
const numField = read("components/v2/NumField.tsx");
t(/setText\(e\.target\.value\)/.test(numField) && /if \(n !== null && n >= min\) onValue\(n\)/.test(numField) && /onBlur/.test(numField), "NumField keeps the typed text and tidies it on blur");
t((editor.match(/<NumField /g) || []).length === 5 && !/value=\{l\.(quantity|laborRate|materialRate)\} onChange/.test(editor) && !/value=\{tiers\.mult\[i\]\}[^>]*onChange/.test(editor), "quantity, rates and the option multiplier use NumField");
// 2. the PDF preview of three options lists each option's own lines and prices
t(/calc\.options \? calc\.options\.map\(\(o, i\) => \(\s*<table key=\{i\}>/.test(editor) && editor.includes("o.items.filter(shown).map(l =>") && editor.includes("usd(o.deposit)"), "PDF preview: one table per option, built from that option's items");
{
  const only = lines.map(l => (l.id === "i5" ? { ...l, tiers: [2] } : l));
  for (const i of [0, 1, 2]) {
    const o = T.tierSummary(only, tiers, i, { loc: 1, includeFinish: true });
    const shownSum = o.items.filter(l => !l.optional).reduce((a, l) => a + E.computeCalcLine(l, 1, true).lineTotal, 0);
    t(Math.abs(shownSum - o.total) < 0.005 && o.items.some(l => l.id === "i5") === (i === 2), `option ${i}: the listed lines add up to the option total and include only its lines`);
  }
}
// 3. a result generated on the screen is a new estimate, not the one named in the link
t(/const \[openedId, setOpenedId\] = useState<string \| null>\(\(\) => sp\.get\("id"\)\)/.test(form) && (form.match(/setOpenedId\(null\)/g) || []).length === 2 && !/estimates\.find\(e => e\.id === sp\.get\("id"\)\)/.test(form), "generating or starting by hand clears the opened estimate");

// ---- Codex round 2 (PR #14) ----
// 4. an option's material multiplier cannot be zero: lib/tiers.ts reads 0 as 1, so 0 would show x0 and charge x1
{
  const zero = T.tierSummary(lines, { ...tiers, mult: [0, 1.4, 2] }, 0, { loc: 1, includeFinish: true }), one = T.tierSummary(lines, { ...tiers, mult: [1, 1.4, 2] }, 0, { loc: 1, includeFinish: true });
  t(zero.total === one.total, "(the app's rule) a multiplier of 0 is calculated as 1");
  t(D.MIN_TIER_MULT === 0.1 && /Math\.max\(0\.1,/.test(read("components/TiersPanel.tsx")), "the preview uses the same minimum as the current app");
  t(/min=\{MIN_TIER_MULT\} value=\{tiers\.mult\[i\]\}/.test(editor) && /n !== null && n >= min\) onValue\(n\)/.test(numField), "the multiplier field never reports a value below the minimum");
  const low = T.tierSummary(lines, { ...tiers, mult: [0.1, 1.4, 2] }, 0, { loc: 1, includeFinish: true });
  t(low.totals.materials < one.totals.materials && low.total < one.total, "the smallest allowed multiplier really lowers materials");
}
// 5. "Include materials" off also applies to suggestions from Check Estimate
{
  for (const sg of D.demoCheckSuggestions) { const c = E.computeCalcLine(D.laborOnly(sg.item), 1, true), full = E.computeCalcLine(sg.item, 1, true); t(c.materials === 0 && c.supplies === 0 && c.finish === 0 && c.labor === full.labor && c.lineTotal === c.labor, "labor-only suggestion has no materials and the same labor: " + sg.item.name); }
  t(JSON.stringify(D.demoEstimateLines(false)) === JSON.stringify(D.demoEstimateLines(true).map(D.laborOnly)), "generated lines and suggestions use the same labor-only rule");
  t(/includeMaterials \? s : \{ \.\.\.s, item: laborOnly\(s\.item\) \}/.test(editor) && /includeMaterials=\{openedId \? true : withMat\}/.test(form), "the editor receives the materials setting and applies it to the suggestion shown and added");
  t(/setItems\(xs => \[\.\.\.xs, \{ \.\.\.s\.item,/.test(editor), "the line added is the suggestion as shown");
}

// ---- Codex round 3 (PR #14) ----
// 6. every charged component of a line can be edited: quantity, labor rate, material rate and the finish allowance
{
  t(/value=\{l\.finishRate \|\| 0\} onValue=\{n => upd\(l\.id, \{ finishRate: n, finishOwn: true \}\)\}/.test(editor), "the finish allowance has its own field and marks the line as edited by hand");
  const tile = lines.find(l => (l.finishRate || 0) > 0), zeroed = { ...tile, laborRate: 0, materialRate: 0, finishRate: 0, suppliesPct: 0 };
  t(E.computeCalcLine({ ...tile, laborRate: 0, materialRate: 0 }, 1, true).lineTotal > 0 && E.computeCalcLine(zeroed, 1, true).lineTotal === 0, "with the finish rate set to zero too, nothing is left charged on the line");
  const supplied = E.computeCalcLine({ ...tile, finishRate: 0 }, 1, true), full = E.computeCalcLine(tile, 1, true);
  t(supplied.finish === 0 && supplied.labor === full.labor && supplied.materials === full.materials && supplied.lineTotal < full.lineTotal, "client-supplied tile: removing the allowance changes only the finish part");
}

console.log(`v2 estimate block: ${n} checks passed (engine reuse, options and tiers, deposit, check, versions, archive, rules)`);
