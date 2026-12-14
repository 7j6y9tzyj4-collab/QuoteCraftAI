// QuoteMaister Geometry Engine v2 — Stage C4 tests: the formulas in use against the Geometry Engine, side by side
// (owner, 14 December 2026; plan, decisions Q1–Q4 and requirements 1–16: issue #36). Reads both, changes neither.
//   1. inventory   2. scenarios (hand goldens, direct canonical vs migrated vs old)   3. random clean rooms (≥ 5000)
//   and every Stage B generator room   4. text formulas F5 / F6 / F7   5. materials   6. boundaries
//   7. JSON round trip and frozen inputs   8. mutants   9. regression and the report
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { runAll, regressionData } from "./geo/c4Run.mjs";
import { renderReport } from "./geo/c4Report.mjs";
import { compareRoom, migrate, causeOf, displayRecord, statusViolation, close } from "./geo/c4Compare.mjs";
import { FLAWS } from "./geo/c4Text.mjs";
import { c4Generator } from "./geo/c4Gen.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const WRITE = process.env.C4_WRITE_REPORT === "1";
const t0 = Date.now();
const run = runAll({ cleanRooms: 5000, stageBRooms: 5000 });
const data = regressionData(run);
const show = x => JSON.stringify(x).slice(0, 1500);

// ---------------------------------------------------------------------------------------------------------------
// 0. The blocking conditions (decision Q2): no new-suspect, no unexplained residual, every cause registered.
ok(run.suspects.length === 0, `new-suspect (blocks C4): ${show(run.suspects.slice(0, 3))}`);
ok(run.unexplained.length === 0, `unexplained differences: ${show(run.unexplained.slice(0, 3))}`);
ok(run.bad.length === 0, `components outside the cause registry: ${show(run.bad.slice(0, 3))}`);

// ---------------------------------------------------------------------------------------------------------------
// 1. Inventory: every call of a geometry formula outside the engine is listed, and nothing listed is gone.
eq(run.inventory.gaps, { unlisted: [], stale: [] }, "inventory matches the code");
ok(run.inventory.formulas.every(F => typeof F.line === "number"), "every formula's definition found");
ok(run.inventory.routeLines.F6 > 0 && run.inventory.routeLines.F7 > 0, "F6 / F7 run from their routes' source");

// ---------------------------------------------------------------------------------------------------------------
// 2. Scenarios: by hand = direct canonical = migrated = old (where the old one means the same).
const val = q => (q === null || q === undefined ? q : typeof q === "number" ? q : q.value);
for (const { sc, e } of run.scenarios) {
  ok(e.rows.length > 0, `${sc.id}: rows`);
  for (const r of e.rows) {
    const label = `${sc.id} ${r.tag} ${r.q}`;
    if (r.hand === null) { ok(r.migrated.status === "unavailable" && r.migrated.value === null, `${label}: unavailable, never 0`); continue; }
    for (const [side, q] of [["direct", r.direct], ["migrated", r.migrated], ["old", r.old]]) {
      if (q === undefined || q === null) continue;
      ok(close(val(q), r.hand, "cuin") && Math.abs(val(q) - r.hand) <= 1e-6 * Math.max(1, Math.abs(r.hand)), `${label}: ${side} ${val(q)} ≠ hand ${r.hand}`);
      if (typeof q === "object") ok(q.status === "exact", `${label}: ${side} exact (${q.status})`);
    }
  }
}
const scen = id => run.scenarios.find(x => x.sc.id === id).e;
const recOf = (id, q, tag) => scen(id).records.find(r => r.q === q && (!tag || r.tag === tag));
const partsOf = r => r.parts.map(p => [causeOf(p).key, p.cls, p.amount]);
// S3: old walls net = exposed walls + partition finish; inner walls differ only by the wall contact (semantics)
eq(recOf("S3", "walls net (old field) vs exposed walls + partition finish").cls, "agree", "S3: walls net agrees");
{ const p3 = partsOf(recOf("S3", "inner walls (partitions)")); ok(p3.length === 1 && p3[0][0] === "end-contact-semantics" && p3[0][1] === "semantics" && Math.abs(p3[0][2] + 432) < 1e-9, `S3: inner walls − finish = the wall contact, semantics (${show(p3)})`); }
// S5: the glass edge on wall A is left in by the old formula
{ const p5 = partsOf(recOf("S5", "walls net (old field) vs exposed walls + partition finish")); ok(p5.length === 1 && p5[0][0] === "glass-contact" && p5[0][1] === "legacy-error" && Math.abs(p5[0][2] - 48) < 1e-9, `S5: glass edge 0.5 × 96 = 48, legacy-error (${show(p5)})`); }
// S11 T: old 28 800 vs new 29 184: P's two wall contacts and B's (semantics), B's end at P counted, P's hidden strip counted
const tI = recOf("S11", "inner walls (partitions)", "T");
ok(Math.abs(tI.old - 28800) < 1e-9 && Math.abs(tI.new - 29184) < 1e-9, "S11 T: inner walls 28 800 vs 29 184");
eq(partsOf(tI).map(x => x[0]).sort(), ["end-contact-semantics", "end-contact-semantics", "end-contact-semantics", "end-junction", "strips"], "S11 T: components");
ok(Math.abs(tI.parts.reduce((t, p) => t + p.amount, 0) - (28800 - 29184)) < 1e-9, "S11 T: components add up to the difference");
// S11 L: two errors that cancel — the record agrees in total, components still shown
const lI = recOf("S11", "inner walls (partitions)", "L");
ok(Math.abs(lI.old - 21120) < 1e-9 && Math.abs(lI.new - 21120) < 1e-9, "S11 L: totals equal");
ok(lI.parts.some(p => causeOf(p).key === "end-junction") && lI.parts.some(p => causeOf(p).key === "end-contact-semantics"), "S11 L: offsetting components are listed, not hidden");
// S7: the per-wall table of an L-shaped outline
ok(scen("S7").records.filter(r => r.q.startsWith("wall ")).every(r => r.cls === "legacy-error" || r.cls === "agree"), "S7: per-wall table legacy-error or agree");
// S9: a partition niche: finish unavailable (missing parameter), never 0
const nf = scen("S9").rows.find(r => r.q === "nicheFinish").migrated;
ok(nf.value === null && nf.reasons.some(r => r.code === "niche-depth-unknown"), "S9: niche depth unknown → unavailable");

// ---------------------------------------------------------------------------------------------------------------
// 3. Populations: ≥ 5000 random clean rooms compared; every migrating Stage B room compared.
ok(run.P.clean.compared >= 5000, `clean rooms compared (${run.P.clean.compared})`);
ok(run.P.stageB.compared >= 4000, `Stage B rooms compared (${run.P.stageB.compared})`);
for (const [name, x] of [["clean", run.P.clean], ["stageB", run.P.stageB]]) {
  const cls = Object.values(x.components).reduce((t, b) => { for (const [k, v] of Object.entries(b)) t[k] = (t[k] ?? 0) + v; return t; }, {});
  for (const c of ["legacy-error", "semantics", "missing-parameter", "unsupported-geometry", "numeric"]) ok((cls[c] ?? 0) > 0, `${name}: class ${c} occurs (coverage)`);
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Text formulas: complete texts agree; every declared flaw shows as legacy-error; incomplete texts never semantics.
for (const t of run.texts) ok(!t.parts.some(p => p.cls === "unexplained"), `text ${t.formula} ${t.text} ${t.q}: ${show(t.parts)}`);
for (const flaw of ["second-group", "no-count", "mixed-units", "cyrillic-height", "mixed-units-height"])
  ok(run.texts.some(t => t.parts.some(p => p.cls === "legacy-error" && p.cause === FLAWS[flaw])), `declared flaw ${flaw} found`);
ok(run.texts.filter(t => ["t7", "b4"].includes(t.text)).every(t => !t.parts.some(p => p.cls === "semantics" && p.cause !== "a fixed 20 sq ft door allowance instead of the drawn doors and windows")), "incomplete texts: no semantics hiding a gap");
ok(run.texts.some(t => t.text === "t7" && t.parts.some(p => p.cls === "missing-parameter")) && run.texts.some(t => t.text === "b4" && t.parts.some(p => p.cls === "missing-parameter")), "incomplete texts are missing-parameter");
ok(run.texts.filter(t => ["t1", "t2", "t8"].includes(t.text)).every(t => t.cls === "agree"), "complete room texts agree with the engine");

// ---------------------------------------------------------------------------------------------------------------
// 4a. Dimension text recognition in EN, UK, PL, ES: today's outcomes are the baseline (kept in c4Expected.json); a
// future fix of F5 / F6 / F7 changes them on purpose. Pinned here: English is read; D15 — F7 reads no Ukrainian height.
ok(["EN", "UK", "PL", "ES"].every(l => run.lang.some(r => r.lang === l)), "cases in all four languages");
ok(run.lang.filter(r => r.lang === "EN").every(r => r.outcome === "read"), "EN: every case read today");
ok(run.lang.filter(r => r.lang === "UK" && r.formula === "F7").every(r => r.outcome === "nothing") && run.lang.filter(r => r.lang === "UK" && r.formula === "F6").every(r => r.outcome === "read"), "D15: F7 reads no Ukrainian height; F6 does");
ok(run.lang.every(r => ["read", "wrong", "nothing"].includes(r.outcome) && r.want && Object.keys(r.want).length > 0), "every case has an intended value and an outcome");

// ---------------------------------------------------------------------------------------------------------------
// 5. Materials (requirement 8): read, never changed.
for (const r of run.materials) ok(r.ok, `materials: ${r.check} — ${r.task}: ${r.detail}`);

// ---------------------------------------------------------------------------------------------------------------
// 6. Boundaries.
const legacy = (x = {}) => ({ id: "r", name: "Room", length: "120", width: "96", height: "96", openings: [], photos: [], notes: "", ...x });
const cmp = (lg, opts) => { const s = { id: "s", rooms: [lg] }, mg = migrate(s, lg.id); return compareRoom(lg, mg.survey, lg.id, opts); };
const causes = res => res.records.flatMap(r => r.parts.map(p => causeOf(p).key));
// an end exactly its thickness from the outline: the old formula takes it for an end on a wall; 1e-6" further: free
ok(causes(cmp(legacy({ walls: [{ id: "p", x1: 60, y1: 4, x2: 60, y2: 50, th: 4 }] }))).includes("end-near"), "end at th from the wall: old 'touch' (legacy-error)");
ok(!causes(cmp(legacy({ walls: [{ id: "p", x1: 60, y1: 4 + 1e-6, x2: 60, y2: 50, th: 4 }] }))).includes("end-near"), "end at th + 1e-6: free in both");
ok(causes(cmp(legacy({ walls: [{ id: "p", x1: 60, y1: 0, x2: 60, y2: 50, th: 4 }] }))).includes("end-contact-semantics"), "end on the wall: semantics");
// no height / zero height: missing-parameter, provisional, never exact
for (const h of ["", "0", "abc"]) { const r = cmp(legacy({ height: h })); ok(r.unexplained.length === 0 && r.records.some(x => x.parts.some(p => causeOf(p).key === "no-height")), `height "${h}": missing-parameter`); }
// display rounding: exactly half a step, and beyond it
ok(displayRecord("x", 10.1, 10.05).cls === "numeric" && displayRecord("x", 10.2, 10.05).cls === "unexplained" && displayRecord("x", 10.05, 10.05).cls === "agree", "roomAreas rounding edges");
// tolerances
ok(close(1000, 1000 + 1e-6, "sqin") && !close(1000, 1000 + 2e-6, "sqin") && close(1e9, 1e9 + 1e-4, "sqin"), "area tolerance: max(1e-6, 1e-12·|b|)");
// openings exactly filling a wall, and one more inch
const full = cmp(legacy({ length: "120", openings: [{ id: "d", name: "Door", w: "120", h: "80", count: 1, wall: "A", t: 0 }] }));
ok(!causes(full).includes("opening-outside") && full.unexplained.length === 0, "an opening as wide as its wall: nothing outside");

// ---------------------------------------------------------------------------------------------------------------
// 7. JSON round trip of the records; frozen inputs.
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
{
  const G = c4Generator(77), sample = [];
  for (let i = 0; i < 300; i++) {
    const { room } = G.room(), s = { id: "s", rooms: [room] }, mg = migrate(s, room.id);
    if (!mg.survey) continue;
    const a = compareRoom(room, mg.survey, room.id);
    const b = compareRoom(deepFreeze(structuredClone(room)), deepFreeze(structuredClone(mg.survey)), room.id);
    eq(JSON.stringify(b.records), JSON.stringify(a.records), `frozen inputs: same records (${room.id})`);
    sample.push(...a.records);
  }
  const back = JSON.parse(JSON.stringify(sample));
  eq(back.map(r => r.parts.map(p => causeOf(p))), sample.map(r => r.parts.map(p => causeOf(p))), "JSON round trip: same causes and classes");
  eq(back.map(r => r.cls), sample.map(r => r.cls), "JSON round trip: same record classes");
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Mutants: each must be caught.
const mutants = {};
const caught = (name, c) => { mutants[name] = c; ok(c, `mutant not caught: ${name}`); };
{
  const P = legacy({ walls: [{ id: "p", x1: 60, y1: 2, x2: 60, y2: 50, th: 4 }] });
  // a legacy error classified as semantics
  const near = cmp(P).records.flatMap(r => r.parts).find(p => causeOf(p).key === "end-near");
  caught("legacy-error classified as semantics", !causeOf({ ...near, cls: "semantics" }).ok);
  caught("legacy-error classified as missing-parameter", !causeOf({ ...near, cls: "missing-parameter" }).ok);
  // a new-suspect hidden: an engine number moved away from its oracle
  caught("new value off its oracle (floor)", cmp(P, { mutate: m => { m.grossFloor.value += 1; } }).suspects.some(s => s.q === "grossFloor"));
  caught("new value off its oracle (exposed walls)", cmp(P, { mutate: m => { m.exposed.wallsTotal.value += 1; } }).suspects.some(s => s.q === "exposedWalls"));
  caught("new value off its oracle (partition finish)", cmp(P, { mutate: m => { m.partitionSurfaces.finish.total.value += 0.5; } }).suspects.some(s => s.q === "partitionFinish"));
  caught("new value off its oracle (net air)", cmp(P, { mutate: m => { m.volume.netAir.total.value -= 10; } }).suspects.some(s => s.q === "netAir"));
  // a known subtotal / an upper bound used as a quantity
  const N = legacy({ walls: [{ id: "p", x1: 60, y1: 0, x2: 60, y2: 96, th: 6, niche: { at: 30, w: 14, h: 24, y: 36, side: 1 } }] });
  caught("known subtotal used as the total", cmp(N, { mutate: m => { m.partitionSurfaces.finish.total = { ...m.partitionSurfaces.finish.known }; } }).unexplained.length > 0);
  caught("atMost used as net air", cmp(legacy({ walls: [{ id: "p", x1: 60, y1: 0, x2: 60, y2: 96, th: 6, niche: { at: 30, w: 14, h: 24, y: 36, side: 1 } }] }), { mutate: m => { if (m.volume.netAir.atMost) m.volume.netAir.total = { ...m.volume.netAir.atMost }; else m.volume.netAir.total = { value: 1, unit: "cuin", status: "provisional", reasons: [{ code: "upper-bound", text: "x" }], sources: [] }; } }).unexplained.length > 0);
  caught("statusViolation: unavailable with 0", statusViolation({ value: 0, status: "unavailable", reasons: [{ code: "tray-ceiling", text: "" }] }) !== null);
  // numeric beyond rounding
  caught("numeric beyond the display step", displayRecord("roomAreas floor", 100.3, 100.12).cls === "unexplained");
  // a missing parameter given a default and called exact
  caught("assumed height reported exact", cmp(legacy({ height: "" }), { mutate: m => { m.height.status = "exact"; m.height.reasons = []; } }).unexplained.length > 0);
  // a difference with no cause: the old room changed after the migration
  { const lg = legacy(), s = { id: "s", rooms: [lg] }, mg = migrate(s, "r"); const lg2 = { ...lg, length: "130" }; caught("difference without a cause", compareRoom(lg2, mg.survey, "r").unexplained.length > 0); }
  // a registered semantics cause relabelled legacy-error
  const sem = cmp(legacy({ walls: [{ id: "p", x1: 60, y1: 0, x2: 60, y2: 50, th: 4 }] })).records.flatMap(r => r.parts).find(p => causeOf(p).key === "end-contact-semantics");
  caught("semantics relabelled legacy-error", !causeOf({ ...sem, cls: "legacy-error" }).ok);
  caught("an unknown cause", !causeOf({ cause: "something else", cls: "semantics" }).ok);
}

// ---------------------------------------------------------------------------------------------------------------
// 9. Regression (every count stored; a change fails until reviewed) and the report.
const EXP = new URL("./geo/c4Expected.json", import.meta.url), DOC = new URL("../../docs/QM2-GEO-C4-REPORT.md", import.meta.url);
const report = renderReport(run, data);
if (WRITE) { writeFileSync(EXP, JSON.stringify(data, null, 1) + "\n"); writeFileSync(DOC, report); console.log("C4: wrote tests/unit/geo/c4Expected.json and docs/QM2-GEO-C4-REPORT.md"); }
const expected = JSON.parse(readFileSync(EXP, "utf8"));
eq(data, expected, "C4 regression: class counts changed — review, then regenerate (C4_WRITE_REPORT=1)");
const doc = readFileSync(DOC, "utf8"), block = doc.match(/<!-- c4-data\n([\s\S]*?)\n-->/);
ok(!!block && JSON.stringify(JSON.parse(block[1])) === JSON.stringify(data), "the report's data block matches this run");
// the whole report is reproduced by this run (only the inventory's symbol:line numbers, which follow the code, are masked)
const mask = t => t.replace(/\b([A-Za-z_]+):\d+\b/g, "$1:N");
ok(mask(doc) === mask(report), "docs/QM2-GEO-C4-REPORT.md is what this run generates — regenerate with C4_WRITE_REPORT=1");

console.log(`geo stage C4: ${n} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s — clean ${run.P.clean.compared}, Stage B ${run.P.stageB.compared}, scenarios ${run.P.scenarios.compared}; new-suspect ${data.suspects}, unexplained ${data.unexplained}; mutants ${Object.keys(mutants).length}/${Object.keys(mutants).length} caught`);
