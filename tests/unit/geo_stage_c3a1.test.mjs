// QuoteMaister Geometry Engine v2 — Stage C3a.1 tests: junction resolution (owner, 13 December 2026; plan: issue #36).
// Every expected number and status comes from the independent oracle (tests/unit/geo/junctionOracle.mjs: walking along
// the main's face line, the identity "trimmed = drawn − shared block", exact point-in-polygon classification) or is
// worked out by hand. The C3a tests keep checking everything C3a measured (with the resolution taken into account).
//   1. hand goldens   2. boundaries   3. order / ID independence   4. random rooms (≥ 5000)   5. migrated rooms
//   6. statuses from the record   7. mutants   8. report
import assert from "node:assert/strict";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { validate } from "../../lib/geo/check.ts";
import { migrateRoom } from "../../lib/geo/migrate/migrate.ts";
import { generator, rng } from "./geo/legacyGen.mjs";
import { coverageEffects, outOfRange } from "./geo/measureOracle.mjs";
import { partitionOracle, junctionOracle, partitionCoverage, convexOverlap, shoelace } from "./geo/partitionOracle.mjs";
import { resolveOracle, throughOf } from "./geo/junctionOracle.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const NOW = "2026-12-13T19:00:00Z";
const cover = { kind: {}, code: {}, status: {}, rooms: {}, mutants: {}, boundary: [] };
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };
const roundTrip = x => JSON.parse(JSON.stringify(x));
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const room = (pts, parts = [], H = 96) => ({ version: 2, height: H, walls: pts.map((a, i) => ({ id: `w${i}`, a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })), openings: [], partitions: parts });
const R = [[0, 0], [120, 0], [120, 96], [0, 96]];
const part = (id, a, b, thickness = 4, extra = {}) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...extra });
const worst = (...s) => (s.includes("unavailable") ? "unavailable" : s.includes("provisional") ? "provisional" : "exact");
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const JCODES = new Set(["junction-t-main-end", "junction-t-through", "junction-t-contained", "junction-t-angle", "junction-t-height", "junction-t-glass", "junction-t-door", "junction-t-length", "junction-l-pending", "junction-x-pending", "junction-x-tie", "junction-multiple", "junction-t-two-mains"]);

// ---- the oracle for one room -------------------------------------------------------------------------------------
function oracleOf(geo) {
  const O = geo.partitions.map(p => partitionOracle(geo, p)), pairs = [], amb = new Set();
  for (let i = 0; i < O.length; i++) for (let j = i + 1; j < O.length; j++) {
    if (O[i].problems.length || O[j].problems.length) continue;
    const k = junctionOracle(O[i], O[j]);
    if (k.ambiguous) { amb.add(i).add(j); continue; }
    if (k.kind !== "separated") pairs.push({ i, j, kind: k.kind });
  }
  return { O, pairs, amb, R: resolveOracle(geo, O, pairs) };
}
const qv = (v, q, label, x, st) => {
  if (q.status !== st) v.push(`${label}: status ${q.status} ≠ ${st}`);
  if (q.status === "unavailable" ? q.value !== null : typeof q.value !== "number") v.push(`${label}: value with status ${q.status}`);
  if (q.status !== "exact" && !q.reasons.length) v.push(`${label}: no reason`);
  if (q.status === "exact" && q.reasons.length) v.push(`${label}: exact with reasons`);
  if (q.value !== null && x !== null && x !== undefined && !near(q.value, x, 1e-9)) v.push(`${label}: ${q.value} ≠ ${x}`);
};
/** The full C3a.1 check. ctx as in the C3a tests: { base, height, tray, shape, cov }. */
function check(m, geo, ctx = {}, note = true) {
  const v = [];
  const base = ctx.base ?? "exact", hgt = ctx.height ?? "exact", tray = ctx.tray ?? "exact";
  const cov = ctx.cov ?? { per: new Map(), missing: false };
  if (m.partitions.length !== geo.partitions.length) return ["partitions: count"];
  const { O, R: X, amb } = oracleOf(geo), H = geo.height;
  const own = i => worst(base, cov.per.has(geo.partitions[i].id) ? "provisional" : "exact");
  const full = i => geo.partitions[i].height === undefined || geo.partitions[i].height >= H - 1e-6;
  const idx = new Map(geo.partitions.map((p, i) => [p.id, i]));
  m.partitions.forEach((pm, i) => {
    const p = geo.partitions[i], o = O[i], x = X.per[i], tag = `partition ${p.id}`;
    if (amb.has(i)) { hit(cover.kind, "ambiguous (skipped)"); return; }
    const got = [...new Set(pm.reasons.map(r => r.code).filter(c => JCODES.has(c)))].sort(), want = [...x.problems].sort();
    if (JSON.stringify(got) !== JSON.stringify(want)) v.push(`${tag}: junction codes ${got} ≠ ${want}`);
    const bad = o.problems.length > 0, unres = x.problems.size > 0;
    // effective footprint: the trimmed polygon, resting also on its mains' own coverage
    const mainOwn = pm.junctions.filter(j => j.resolution.kind === "t" && j.resolution.butting === p.id).map(j => own(idx.get(j.resolution.main)));
    const effSt = bad || unres ? "unavailable" : worst(own(i), ...mainOwn);
    const effArea = x.effective ? shoelace(x.effective).num() : null;
    qv(v, pm.effective.area, `${tag}.effective.area`, effSt === "unavailable" ? null : effArea, effSt);
    if (effSt !== "unavailable") {
      if (!pm.effective.corners) v.push(`${tag}: no effective corners`);
      else pm.effective.corners.forEach((c, k) => { if (!near(c.x, x.effective[k].x.num()) || !near(c.y, x.effective[k].y.num())) v.push(`${tag}: effective corner ${k}`); });
    }
    const top = bad ? "unavailable" : worst(own(i), full(i) ? hgt : "exact", full(i) ? tray : "exact");
    const volSt = effSt === "unavailable" ? "unavailable" : worst(effSt, top);
    qv(v, pm.effective.volume, `${tag}.effective.volume`, volSt === "unavailable" ? null : effArea * (o.z1 - o.z0), volSt);
    // hidden strips
    const ws = [...x.strips].sort((a, b) => (a.by < b.by ? -1 : 1) || a.face - b.face), gs = [...pm.hidden.strips].sort((a, b) => (a.by < b.by ? -1 : 1) || a.face - b.face);
    if (!bad) {
      if (ws.length !== gs.length) v.push(`${tag}: ${gs.length} strips ≠ ${ws.length}`);
      else gs.forEach((s, k) => {
        const w = ws[k], b = idx.get(w.by);
        if (s.by !== w.by || s.face !== w.face) v.push(`${tag}: strip ${k} by/face`);
        if (!near(s.along[0], w.along[0]) || !near(s.along[1], w.along[1]) || !near(s.up[0], w.up[0]) || !near(s.up[1], w.up[1])) v.push(`${tag}: strip ${k} [${s.along}]×[${s.up}] ≠ [${w.along}]×[${w.up}]`);
        // the bounds' own statuses: a full-height top, or a slab bottom measured down from it, rests on the room height
        const topSt = q => (full(q) ? worst(hgt, tray) : "exact"), botSt = q => (geo.partitions[q].float !== undefined ? topSt(q) : "exact");
        const nr = (a, c) => Math.abs(a - c) <= 1e-6;
        const bnd = worst(nr(w.up[0], O[i].z0) ? botSt(i) : "exact", nr(w.up[0], O[b].z0) ? botSt(b) : "exact", nr(w.up[1], O[i].z1) ? topSt(i) : "exact", nr(w.up[1], O[b].z1) ? topSt(b) : "exact");
        qv(v, s.area, `${tag}.strip${k}`, (w.along[1] - w.along[0]) * (w.up[1] - w.up[0]), worst(base, own(i), own(b), bnd));
      });
    }
    // the main's hidden strip and the butting end's hidden cap describe the same contact: same vertical interval
    for (const st of pm.hidden.strips) {
      const bm = m.partitions[idx.get(st.by)], cap = ["a", "b"].map(e => bm.caps[e]).find(c => (c.kind === "trimmed" || c.kind === "butt") && c.by === p.id);
      if (!cap || !cap.hidden || !near(cap.hidden[0], st.up[0]) || !near(cap.hidden[1], st.up[1])) v.push(`${tag}: strip by ${st.by} [${st.up}] ≠ its cap ${JSON.stringify(cap?.hidden)}`);
    }
    const hidSt = bad || unres || x.hiddenUnknown ? "unavailable" : worst(base, own(i), ...gs.map(s => s.area.status));
    if (pm.hidden.status !== hidSt) v.push(`${tag}: hidden status ${pm.hidden.status} ≠ ${hidSt}`);
    const HC = new Set(["junction-contact-face", "junction-t-two-mains", "junction-strip-overlap", "junction-butt-door", "junction-strip-outside"]);
    const gotU = [...new Set(pm.hidden.reasons.map(r => r.code).filter(c => HC.has(c)))].sort(), wantU = bad || unres ? gotU : [...x.unknownCodes].sort();
    if (JSON.stringify(gotU) !== JSON.stringify(wantU)) v.push(`${tag}: hidden reasons ${gotU} ≠ ${wantU}`);
    // the trimmed polygon never moves a doorway or niche: each lies within both trimmed faces (offsets from a, unchanged)
    if (x.effective && x.trims.length) {
      const ux = (p.b.x - p.a.x), uy = (p.b.y - p.a.y), L = Math.hypot(ux, uy), s = c => ((c.x.num() - p.a.x) * ux + (c.y.num() - p.a.y) * uy) / L;
      const f = x.effective, span = [Math.max(s(f[0]), s(f[3])), Math.min(s(f[1]), s(f[2]))];
      for (const ft of [p.door, p.niche].filter(Boolean)) if (ft.offset < span[0] - 1e-6 || ft.offset + ft.width > span[1] + 1e-6) v.push(`${tag}: a doorway / niche outside the trimmed faces`);
      if (note) hit(cover.kind, "doorway / niche kept in place");
    }
    if (!bad && (pm.caps.a.kind !== x.caps.a || pm.caps.b.kind !== x.caps.b)) v.push(`${tag}: caps ${pm.caps.a.kind}/${pm.caps.b.kind} ≠ ${x.caps.a}/${x.caps.b}`);
    // junction resolutions
    for (const j of pm.junctions) {
      const k = idx.get(j.with), key = i < k ? `${i}|${k}` : `${k}|${i}`, w = X.pairs.get(key);
      if (amb.has(k)) continue;
      if (!w) { if (j.resolution.kind !== "none") v.push(`${tag}: resolution with ${j.with} ${j.resolution.kind} ≠ none`); continue; }
      if (j.resolution.kind !== w.kind || (j.resolution.code ?? null) !== (w.code ?? null)) v.push(`${tag}: resolution with ${j.with} ${j.resolution.kind}/${j.resolution.code} ≠ ${w.kind}/${w.code}`);
      if (w.kind === "t" && !w.code && (j.resolution.main !== w.main || j.resolution.butting !== w.butting)) v.push(`${tag}: main/butting`);
      if (w.kind === "x") { const t = throughOf(geo.partitions, O, i, k); if (j.resolution.through !== (t === null ? null : geo.partitions[t].id)) v.push(`${tag}: X through ${j.resolution.through}`); }
      if (note && i < k) { hit(cover.kind, w.kind); if (w.code) hit(cover.code, w.code); }
    }
    if (note) { hit(cover.status, `effective/${effSt}`); hit(cover.status, `hidden/${hidSt}`); }
  });
  if (JSON.stringify(roundTrip(m)) !== JSON.stringify(m)) v.push("JSON round trip");
  return v;
}
function clean(geo, label, ctx) {
  eq(validate(geo), [], `${label}: valid in Stage A`);
  const frozen = deepFreeze(roundTrip(geo)), before = JSON.stringify(frozen), m = measureRoom({ geo: frozen });
  eq(JSON.stringify(frozen), before, `${label}: input unchanged`);
  eq(check(m, geo, ctx), [], label);
  hit(cover.rooms, "golden");
  return m;
}
const P = (m, id) => m.partitions.find(p => p.id === id);
const res = (m, a, b) => P(m, a).junctions.find(j => j.with === b).resolution;

// ---------------------------------------------------------------------------------------------------------------
// 1. Hand goldens.
{
  // snapped perpendicular T: P x = 60 (t 4, full), B (0,48)→(60,48) t 4 → B' = 4 × 58 = 232; strip 4 × 96 on x = 58
  const m = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48])]), "snapped T");
  eq(res(m, "B", "P").kind, "t", "snapped T: resolved"); eq(res(m, "B", "P").main, "P", "main is P (geometry)");
  eq(P(m, "B").effective.area.value, 232, "B' = 232"); eq(P(m, "P").effective.area.value, 384, "P unchanged 384");
  eq(P(m, "P").hidden.strips.map(s => [s.face, s.along, s.up, s.area.value]), [[1, [46, 50], [0, 96], 384]], "strip on the face toward B, 4 × 96");
  ok(384 + 232 === 616, "union 384 + 240 − 8 = 616 = 384 + 232");
  eq(P(m, "B").effective.volume.value, 232 * 96, "B volume 232 × 96"); eq(P(m, "B").caps.b.kind, "trimmed", "B's end trimmed");
  eq([P(m, "P").status, P(m, "B").status], ["exact", "exact"], "both exact");
  // butting T drawn to the face: the same strip, nothing trimmed
  const bt = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [58, 48])]), "butting T");
  eq(res(bt, "B", "P").kind, "butt", "butt"); eq(P(bt, "B").effective.area.value, 232, "butt: 232"); eq(P(bt, "P").hidden.strips[0].area.value, 384, "butt: strip 384"); eq(P(bt, "B").caps.b.kind, "butt", "butt cap");
  // non-90° angles: 30°, 45°, 60°, 120°, 150° — strip t / sin φ, B' = t_B × axis length to the face
  for (const deg of [30, 45, 60, 120, 150]) {
    const r = deg * Math.PI / 180, end = [60, 48], start = [60 - 40 * Math.cos(r), 48 - 40 * Math.sin(r)], tb = 3.5;
    const g = room(R, [part("P", [60, 0], [60, 96]), part("B", start, end, tb)]);
    if (validate(g).length) continue;
    const mm = clean(g, `snapped T at ${deg}°`), sinPhi = Math.abs(Math.cos(r));       // φ between B and the vertical P
    const s = P(mm, "P").hidden.strips[0];
    ok(near(s.along[1] - s.along[0], tb / sinPhi, 1e-9), `${deg}°: strip width t / sin φ = ${(tb / sinPhi).toFixed(4)}`);
    ok(near(P(mm, "B").effective.area.value, tb * (40 - 2 / sinPhi), 1e-9), `${deg}°: B' = t × (40 − (t_P/2)/sin φ)`);
  }
  // different thickness and a lower B: strip 3.5 × 42
  const th = clean(room(R, [part("P", [60, 0], [60, 96], 6), part("B", [0, 30], [60, 30], 3.5, { height: 42 })]), "P 6, B 3.5 × 42");
  eq(P(th, "P").hidden.strips[0].area.value, 3.5 * 42, "strip 3.5 × 42"); eq(P(th, "B").effective.area.value, 3.5 * 57, "B' = 3.5 × 57");
  // failures, each with its reason
  const fails = [
    ["B taller than P", [part("P", [60, 0], [60, 96], 4, { height: 40 }), part("B", [0, 48], [60, 48])], "junction-t-height"],
    ["P glass", [part("P", [60, 0], [60, 96], 1, { glass: "panel" }), part("B", [0, 48], [60, 48])], "junction-t-glass"],
    ["B's corner out of P's far face", [part("P", [60, 0], [60, 96]), part("B", [21.5, 8], [61.5, 48], 3.5)], "junction-t-through"],
    ["B's end past P's far face (a crossing with a stub)", [part("P", [60, 0], [60, 96]), part("B", [0, 48], [62.5, 48])], "junction-x-tie"],
    ["P doorway at the joint", [part("P", [60, 0], [60, 96], 4, { door: { offset: 40, width: 30, height: 80 } }), part("B", [0, 48], [60, 48])], "junction-t-door"],
    ["B doorway in its cut-off part", [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { door: { offset: 40, width: 19, height: 80 } })], "junction-t-door"],
    ["B snapped into P's mitred end zone", [part("P", [40, 0], [80, 40]), part("B", [40 + 3 / Math.SQRT2 - 30 / Math.SQRT2, 3 / Math.SQRT2 + 30 / Math.SQRT2], [40 + 3 / Math.SQRT2, 3 / Math.SQRT2])], "junction-t-main-end"],
    ["L corner", [part("A", [20, 20], [20, 80]), part("B", [20, 80], [80, 80])], "junction-l-pending"],
    ["X, B lower", [part("A", [60, 0], [60, 96]), part("B", [0, 48], [120, 48], 4, { height: 42 })], "junction-x-pending"],
    ["X tie", [part("A", [60, 0], [60, 96]), part("B", [0, 48], [120, 48])], "junction-x-tie"],
    ["three in one block", [part("A", [60, 0], [60, 96]), part("B", [0, 48], [60, 48]), part("C", [59, 30], [59, 70], 2)], "junction-multiple"],
  ];
  for (const [label, parts, code] of fails) {
    const mm = clean(room(R, parts), label);
    ok(mm.partitions.some(p => p.reasons.some(r => r.code === code)), `${label}: ${code}`);
    ok(mm.partitions.filter(p => p.reasons.some(r => r.code === code)).every(p => p.effective.area.value === null && p.status === "unavailable"), `${label}: unavailable, no number`);
  }
  // B doorway clear of the joint → resolved
  const dc = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { door: { offset: 10, width: 30, height: 80 } })]), "B doorway clear of the joint");
  eq(res(dc, "B", "P").kind, "t", "doorway clear: resolved");
  // glass B into a solid P → resolved (still glass)
  const gb = clean(room(R, [part("P", [60, 0], [60, 96]), part("G", [0, 48], [60, 48], 0.5, { glass: "panel" })]), "glass into a solid partition");
  ok(res(gb, "G", "P").kind === "t" && P(gb, "G").glass, "glass B resolved, still glass");
  // B snapped to two mains at both ends
  const two = clean(room(R, [part("P", [30, 0], [30, 96]), part("Q", [90, 0], [90, 96]), part("B", [30, 48], [90, 48])]), "B between two mains");
  eq(P(two, "B").effective.area.value, 4 * 56, "both ends trimmed: 4 × 56"); eq([P(two, "B").caps.a.kind, P(two, "B").caps.b.kind], ["trimmed", "trimmed"], "both caps trimmed");
  // a bench and the glass above it, both snapped into P: two strips stacked on one face, the bench / glass contact apart
  const bg = clean(room(R, [part("P", [60, 0], [60, 96]), part("bench", [0, 48], [60, 48], 4, { height: 40 }), part("glass", [0, 48], [60, 48], 0.5, { glass: "panel", height: 96, float: 56 })]), "bench and glass into P");
  eq(P(bg, "P").hidden.strips.map(s => [s.by, s.area.value]).sort(), [["bench", 160], ["glass", 28]], "strips 4 × 40 and 0.5 × 56");
  eq(res(bg, "bench", "glass").kind, "none", "bench / glass: horizontal contact, nothing resolved here (C3b)");
  // one end inside two partitions (through P1, flush against P2 beside it): never pick one — unavailable, both mains'
  // hidden areas unknown; the same whatever the order, the IDs or the direction of each partition
  const twoMains = flip => {
    const ps = [part("P1", [60, 0], [60, 96]), part("P2", [64, 10], [64, 90]), part("B", [0, 48], [62, 48])];
    return flip(ps);
  };
  const variants = {
    "as drawn": ps => ps,
    "reversed order": ps => [...ps].reverse(),
    "new IDs": ps => ps.map((p, k) => ({ ...p, id: ["zz", "a0", "m"][k] })),
    "reversed directions": ps => ps.map(p => ({ ...p, a: p.b, b: p.a })),
    "all three": ps => [...ps].reverse().map((p, k) => ({ ...p, id: `q${k}`, a: p.b, b: p.a })),
  };
  for (const [label, f] of Object.entries(variants)) {
    const g = room(R, twoMains(f)), mm = clean(g, `one end inside two partitions — ${label}`);
    const Bm = mm.partitions.find(p => Math.abs(p.footprint.area.value - 4 * 62) < 1e-9);
    ok(Bm.status === "unavailable" && Bm.reasons.some(r => r.code === "junction-t-two-mains") && Bm.effective.area.value === null, `${label}: the butting end is unavailable (no choice made)`);
    ok(mm.partitions.filter(p => p !== Bm).every(p => p.hidden.status === "unavailable" && p.hidden.strips.length === 0), `${label}: neither main gets a strip; their hidden areas unavailable`);
    ok(Bm.junctions.every(j => j.resolution.ok === false && j.resolution.code === "junction-t-two-mains"), `${label}: neither junction reads as resolved`);
    ok([Bm.effective.area, Bm.effective.volume].every(q => q.status === "unavailable" && q.value === null) && Bm.hidden.status === "unavailable", `${label}: nothing of the butting partition becomes exact`);
  }
  // vertical intervals: the strip is the real vertical contact
  const hang = clean(room(R, [part("P", [60, 0], [60, 96]), part("S", [0, 48], [60, 48], 4, { height: 96, float: 36 })]), "hanging slab into P");
  eq(P(hang, "P").hidden.strips[0].up, [60, 96], "hanging: strip 60…96"); eq(P(hang, "P").hidden.strips[0].area.value, 4 * 36, "hanging: 4 × 36");
  const low = clean(room(R, [part("P", [60, 0], [60, 96]), part("L", [0, 48], [60, 48], 4, { height: 30 })]), "low partition into P");
  eq(P(low, "P").hidden.strips[0].up, [0, 30], "low: strip 0…30");
  const tallButt = clean(room(R, [part("P", [60, 0], [60, 96], 4, { height: 40 }), part("B", [0, 48], [58, 48])]), "taller partition butting a low one");
  eq(P(tallButt, "P").hidden.strips[0].up, [0, 40], "butt: strip = the shared interval 0…40, not B's full height");
  eq(P(tallButt, "B").caps.b.hidden, [0, 40], "butt: B's end hidden 0…40 only");
  const hangButt = clean(room(R, [part("P", [60, 0], [60, 96], 4, { height: 50 }), part("B", [0, 48], [58, 48], 4, { height: 96, float: 66 })]), "hanging slab butting a low partition");
  eq(P(hangButt, "P").hidden.strips[0].up, [30, 50], "butt: strip 30…50 (the overlap of 30…96 and 0…50)");
  // several partitions into one: strips on both faces and along one face, none overlapping → each counted once
  const many = clean(room(R, [part("P", [60, 0], [60, 96]), part("B1", [0, 20], [60, 20]), part("B2", [0, 70], [60, 70], 3.5), part("B3", [120, 48], [60, 48], 2, { height: 50 })]), "three into one");
  eq(P(many, "P").hidden.status, "exact", "three into one: hidden exact");
  ok(Math.abs(P(many, "P").hidden.strips.reduce((t, s) => t + s.area.value, 0) - (4 * 96 + 3.5 * 96 + 2 * 50)) < 1e-9, "three into one: 384 + 336 + 100, each once");
  // two butting partitions overlapping each other into the same strip → overlapping strips → hidden unavailable
  const dbl = clean(room(R, [part("P", [60, 0], [60, 96]), part("B1", [0, 48], [58, 48]), part("B2", [10, 49], [58, 49], 2)]), "two butting partitions overlapping each other on one face");
  ok(P(dbl, "P").hidden.status === "unavailable" && P(dbl, "P").hidden.reasons.some(r => r.code === "junction-strip-overlap"), "overlapping strips: never subtracted twice — unavailable");
  // doorways stay where they are: B trimmed at its end a, its doorway offset still from the stored a
  const dk = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [60, 48], [0, 48], 4, { door: { offset: 12, width: 30, height: 80 } })]), "doorway kept in place after the cut");
  ok(res(dk, "B", "P").kind === "t" && P(dk, "B").effective.corners.every(c => c.x >= -1e-9 && c.x <= 58 + 1e-9), "trimmed at a (x = 58); doorway still 12…42 from the stored a (2…40 into the kept part)");
  // Codex C3a.1-1: a doorway at a flush butt — only the material above the head touches; the main's doorway → unknown
  const bd = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [58, 48], 4, { door: { offset: 28, width: 30, height: 80 } })]), "doorway reaching the butting end");
  eq(P(bd, "P").hidden.strips[0].up, [80, 96], "butt with a doorway: strip 80…96"); eq(P(bd, "P").hidden.strips[0].area.value, 64, "butt with a doorway: 4 × 16 = 64");
  eq(P(bd, "B").caps.b.hidden, [80, 96], "butt with a doorway: cap hidden 80…96 only");
  const bdT = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [58, 48], 4, { door: { offset: 28, width: 30, height: 96 } })]), "doorway as tall as the contact");
  ok(res(bdT, "B", "P").kind === "edge" && P(bdT, "P").hidden.strips.length === 0, "doorway takes the whole contact: nothing hidden");
  const md = clean(room(R, [part("P", [60, 0], [60, 96], 4, { door: { offset: 30, width: 30, height: 80 } }), part("B", [0, 48], [58, 48])]), "main's doorway at a flush butt");
  ok(P(md, "P").hidden.status === "unavailable" && res(md, "B", "P").code === "junction-butt-door", "main's doorway at the contact: hidden unavailable");
  const bn = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [58, 48], 4, { niche: { offset: 50, width: 8, height: 20, sill: 30, side: 1 } })]), "butting niche reaching its end");
  ok(P(bn, "P").hidden.status === "unavailable", "niche reaching the butting end: hidden unavailable");
  // Codex C3a.1-4: a doorway ending exactly at a snapped-T cut — heights and widths
  for (const [w, h, off] of [[30, 80, 28], [20, 40, 38], [10, 95, 48], [30, 96, 28], [30, 80, 27.5]]) {
    const g = room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { door: { offset: off, width: w, height: h } })]);
    const mm = clean(g, `doorway ${w}×${h} ending ${off + w === 58 ? "at" : "before"} the cut`), sp = P(mm, "P").hidden.strips;
    if (off + w !== 58) ok(sp.length === 1 && sp[0].area.value === 384, `${w}×${h} clear of the cut: full strip 384`);
    else if (h >= 96) ok(sp.length === 0 && res(mm, "B", "P").kind === "t", `${w}×${h} as tall as B: resolved, nothing hidden`);
    else ok(sp.length === 1 && near(sp[0].area.value, 4 * (96 - h)) && near(P(mm, "B").caps.b.hidden[0], h), `${w}×${h} at the cut: strip 4 × ${96 - h}, cap hidden from ${h}`);
  }
  const ob = 60 * Math.PI / 180, obl = room(R, [part("P", [60, 0], [60, 96]), part("B", [60 - 40 * Math.cos(ob), 48 - 40 * Math.sin(ob)], [60, 48], 3.5)]);
  { const m0 = measureRoom({ geo: obl }), Bp = obl.partitions[1], L = Math.hypot(Bp.b.x - Bp.a.x, Bp.b.y - Bp.a.y);
    // keepTo for this oblique cut: where the earlier face meets the main's face (the oracle's corners)
    const keep = 40 - (2 / Math.cos(ob)) - (3.5 / 2) * Math.tan(ob); void m0;
    const g2 = { ...obl, partitions: [obl.partitions[0], { ...Bp, door: { offset: keep - 20, width: 20, height: 80 } }] };
    const m2 = clean(g2, "doorway ending at an oblique cut"); ok(P(m2, "B").reasons.some(r => r.code === "junction-t-door"), "oblique cut with a doorway at it → unavailable");
    void L; }
  // the doorway's end exactly at the cut and on both sides of it (the cut is at x = 58: B's axis s = 58)
  for (const [d, want] of [[-2e-6, "full"], [-0.5e-6, "clipped"], [0, "clipped"], [0.5e-6, "clipped"], [2e-6, "unavailable"], [-0.5, "full"], [0.5, "unavailable"]]) {
    const g = room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { door: { offset: 28 + d, width: 30, height: 80 } })]);
    const mm = clean(g, `doorway ending ${d}" from the cut`), sp = P(mm, "P").hidden.strips;
    const got = P(mm, "B").reasons.some(r => r.code === "junction-t-door") ? "unavailable" : sp.length === 1 && near(sp[0].area.value, 384, 1e-6) ? "full" : sp.length === 1 && near(sp[0].area.value, 64, 1e-6) ? "clipped" : "?";
    eq(got, want, `doorway ending ${d}" from the cut: ${want}`); cover.boundary.push(`doorway end ${d}" from the cut`);
  }
  // a doorway with a partial vertical contact: a low branch (60") with an 50" doorway at the cut → strip 50…60
  const lowDoor = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { height: 60, door: { offset: 28, width: 30, height: 50 } })]), "low branch, doorway at the cut");
  eq(P(lowDoor, "P").hidden.strips.map(st => [st.up, st.area.value]), [[[50, 60], 40]], "low branch with a doorway: strip 50…60 = 40");
  // a tall flush butt against a low main, with a doorway at its end: strip from the head to the main's top
  const tallDoor = clean(room(R, [part("P", [60, 0], [60, 96], 4, { height: 70 }), part("B", [0, 48], [58, 48], 4, { door: { offset: 28, width: 30, height: 60 } })]), "tall butt, low main, doorway at the end");
  eq(P(tallDoor, "P").hidden.strips.map(st => [st.up, st.area.value]), [[[60, 70], 40]], "tall butt with a doorway: strip 60…70 = 40");
  eq(P(tallDoor, "B").caps.b.hidden, [60, 70], "its cap hidden 60…70: the same contact");
  // a doorway as tall as the branch at the cut and a low main: nothing hidden on either
  const fullDoor = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { height: 80, door: { offset: 28, width: 30, height: 80 } })]), "doorway as tall as the branch at the cut");
  ok(P(fullDoor, "P").hidden.strips.length === 0 && P(fullDoor, "B").caps.b.hidden === null && P(fullDoor, "P").hidden.status === "exact", "full-height doorway at the cut: nothing hidden, exact");
  const nz = clean(room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { niche: { offset: 48, width: 10, height: 20, sill: 30, side: 1 } })]), "niche ending at the cut");
  ok(P(nz, "B").reasons.some(r => r.code === "junction-t-door"), "niche ending at the cut → unavailable");
  // Codex C3a.1-3: a trimmed partition whose contact lies on the part cut off → that contact is not exact
  const cb = clean(room(R, [part("A", [0, 48], [120, 48]), part("B", [60, 0], [60, 48]), part("C", [10, 47], [58, 47], 1)]), "contact on a cut-off face");
  ok(P(cb, "B").hidden.status === "unavailable" && P(cb, "B").hidden.strips.length === 0, "B's strip on its cut-off part removed; hidden unavailable");
  // vertical contacts: side by side (hidden not modelled → hidden unavailable, C3a numbers unchanged); edge only
  const sb = clean(room(R, [part("A", [20, 20], [20, 80]), part("B", [24, 30], [24, 70])]), "side by side");
  ok(P(sb, "A").hidden.status === "unavailable" && P(sb, "A").status === "exact" && res(sb, "A", "B").code === "junction-contact-face", "side by side: hidden unavailable, C3a status unchanged");
  const ed = clean(room(R, [part("A", [30, 20], [30, 60]), part("B", [32, 62], [80, 62])]), "corner to corner");
  eq(res(ed, "A", "B").kind, "edge", "corner to corner: nothing hidden");
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Boundaries.
{
  for (const d of [0, 0.5e-6, 2e-6, 1e-3]) {                    // B's end d inside P's near face (x = 58)
    const g = room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [58 + d, 48])]), m = clean(g, `B's end ${d}" inside the face`);
    const k = res(m, "B", "P").kind;
    ok(d <= 1e-6 ? k === "butt" : k === "t", `${d}": ${k}`);
    ok(near(P(m, "B").effective.area.value, 232, 1e-6), `${d}": B' = 232 either way`);
    cover.boundary.push(`end ${d}" inside`);
  }
  for (const top of [96, 96 - 0.5e-6]) {                         // B's top at P's top ± 1e-6 (P 96)
    const g = room(R, [part("P", [60, 0], [60, 96], 4, { height: 96 - 1e-3 }), part("B", [0, 48], [60, 48], 4, { height: top - 1e-3 + (top === 96 ? 2e-6 : 0) })]);
    if (validate(g).length) continue;
    const m = clean(g, `B top vs P top ${top}`); cover.boundary.push(`B top ${top === 96 ? "+2e-6" : "−0.5e-6"}`);
    ok((top === 96) === P(m, "B").reasons.some(r => r.code === "junction-t-height"), `B top ${top === 96 ? "above by 2e-6 → stepped" : "within"}`);
  }
  for (const deg of [0.9, 1.1, 3]) {
    const r = deg * Math.PI / 180, g = room(R, [part("P", [5, 48], [115, 48], 0.5), part("B", [80 - 70 * Math.cos(r), 48 - 70 * Math.sin(r)], [80, 48], 0.25)]);
    if (validate(g).length) continue;
    const m = measureRoom({ geo: g }); eq(check(m, g), [], `angle ${deg}°`); cover.boundary.push(`angle ${deg}°`);
    ok((deg < 1) === P(m, "B").reasons.some(r => r.code === "junction-t-angle"), `angle ${deg}°: ${deg < 1 ? "below 1° → unavailable" : "within"}`);
  }
  for (const x of [61.9, 62 + 0.5e-6, 62.1]) {                  // B's end near P's far face (62)
    const g = room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [x - 2, 48])]);
    const m = clean(g, `B end corner near far face ${x}`); cover.boundary.push(`far face ${x}`); void m;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Order / ID independence: reversed partitions, reversed axes, new IDs → the same numbers and kinds.
function permuted(g, r) {
  const ids = g.partitions.map((_, i) => `z${(i * 7 + 3) % 97}-${Math.floor(r() * 1e6)}`);
  const ps = g.partitions.map((p, i) => ({ ...p, id: ids[i], ...(r() < 0.5 && !p.door && !p.niche ? { a: p.b, b: p.a } : {}) }));
  return { g2: { ...g, partitions: [...ps].reverse() }, map: ids };
}
function sameNumbers(m, m2, g) {
  const v = [], k = g.partitions.length;
  m.partitions.forEach((p, i) => {
    const q = m2.partitions[k - 1 - i];
    const vals = x => [x.status, x.effective.area.value === null ? null : +x.effective.area.value.toFixed(6), x.hidden.status, x.hidden.strips.map(s => +s.area.value?.toFixed(6)).sort().join(","), [...new Set(x.reasons.map(r => r.code))].sort().join(",")];
    if (JSON.stringify(vals(p)) !== JSON.stringify(vals(q))) v.push(`${p.id}: ${JSON.stringify(vals(p))} ≠ ${JSON.stringify(vals(q))}`);
  });
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Random rooms (≥ 5000), built to exercise junctions.
const rnd = rng(20261214);
const s16 = (a, b) => Math.round((a + rnd() * (b - a)) * 16) / 16;
const pick = a => a[Math.floor(rnd() * a.length)];
function randomRoom() {
  const Lx = s16(120, 300), Wy = s16(96, 240), H = pick([96, 96, 108, s16(84, 130)]);
  const g = room([[0, 0], [Lx, 0], [Lx, Wy], [0, Wy]], [], H), parts = [];
  // the main: across the room (vertical or horizontal) or free; sometimes glass, low, with a doorway
  const vertical = rnd() < 0.5, c = vertical ? s16(Lx * 0.3, Lx * 0.7) : s16(Wy * 0.3, Wy * 0.7), tp = pick([3.5, 4.5, 6, s16(2, 8)]);
  const across = rnd() < 0.7, lo = across ? 0 : s16(10, 40), hi = across ? (vertical ? Wy : Lx) : (vertical ? Wy : Lx) - s16(10, 40);
  const P0 = vertical ? part("main", [c, lo], [c, hi], tp) : part("main", [lo, c], [hi, c], tp);
  if (rnd() < 0.15) P0.height = s16(30, H);
  if (rnd() < 0.05) P0.glass = "panel";
  parts.push(P0);
  const uP = vertical ? [0, 1] : [1, 0], nP = vertical ? [-1, 0] : [0, 1], Lp = hi - lo;
  const k = 1 + Math.floor(rnd() * 3);
  for (let q = 0; q < k; q++) {
    const kind = pick(["t", "t", "t", "t", "butt", "l", "x", "free"]);
    const f = pick([s16(0.15, 0.85), s16(0.15, 0.85), s16(0, 0.08), s16(0.92, 1)]), X = [P0.a.x + uP[0] * Lp * f, P0.a.y + uP[1] * Lp * f];
    const deg = pick([90, 90, s16(20, 160), s16(2, 20)]), side = pick([1, -1]), r = deg * Math.PI / 180;
    const dir = [uP[0] * Math.cos(r) + nP[0] * side * Math.sin(r), uP[1] * Math.cos(r) + nP[1] * side * Math.sin(r)];      // from X away from P
    const tb = pick([0.5, 2, 3.5, 4.5, s16(1, 6)]), len = s16(12, 70), sinPhi = Math.abs(Math.sin(r));
    let a, b;
    if (kind === "t") { const depth = pick([s16(-1, 1), 0, s16(-1.2, -1), s16(1, 1.2)]) * (tp / 2) / sinPhi; b = [X[0] - dir[0] * depth, X[1] - dir[1] * depth]; a = [X[0] + dir[0] * len, X[1] + dir[1] * len]; }
    else if (kind === "butt") { const F = [X[0] + nP[0] * side * tp / 2, X[1] + nP[1] * side * tp / 2]; b = F; a = [F[0] + nP[0] * side * len, F[1] + nP[1] * side * len]; }
    else if (kind === "l") { const E = vertical ? [c, rnd() < 0.5 ? lo + 0.001 : hi] : [rnd() < 0.5 ? lo : hi, c]; a = E; b = [E[0] + dir[0] * len, E[1] + dir[1] * len]; if (across) continue; }
    else if (kind === "x") { a = [X[0] - dir[0] * len, X[1] - dir[1] * len]; b = [X[0] + dir[0] * len, X[1] + dir[1] * len]; }
    else { a = [s16(10, Lx - 10), s16(10, Wy - 10)]; b = [a[0] + s16(-50, 50), a[1] + s16(-50, 50)]; }
    if (rnd() < 0.5) [a, b] = [b, a];
    const B = part(`p${q}`, a, b, tb);
    if (rnd() < 0.25) B.height = s16(20, H);
    if (rnd() < 0.08) B.glass = "panel";
    if (rnd() < 0.12) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); B.door = { offset: s16(0, Math.max(0, l - 20)), width: Math.min(20, l), height: Math.min(70, B.height ?? H) }; }
    parts.push(B);
  }
  if (rnd() < 0.1) { const l = Lp; P0.door = { offset: s16(0, Math.max(0, l - 30)), width: 30, height: Math.min(80, P0.height ?? H) }; }
  return { ...g, partitions: parts };
}
const rs = { measured: 0, invalid: 0, partitions: 0, permuted: 0, migrated: 0, migratedParts: 0 };
const samples = [];
while (rs.measured < 5000) {
  const g = randomRoom();
  if (validate(g).length) { rs.invalid++; continue; }
  const m = measureRoom({ geo: deepFreeze(roundTrip(g)) });
  const v = check(m, g);
  if (v.length) assert.fail(`random room ${JSON.stringify(g)}: ${v.slice(0, 6).join(", ")}`);
  n++; rs.measured++; rs.partitions += g.partitions.length;
  if (rs.measured % 5 === 0) {
    const { g2 } = permuted(g, rnd);
    if (!validate(g2).length) { const m2 = measureRoom({ geo: g2 }); const d = sameNumbers(m, m2, g); if (d.length) assert.fail(`order / ID dependence ${JSON.stringify(g)}: ${d.slice(0, 3)}`); n++; rs.permuted++; }
  }
  // 3D no double counting for every resolved T: V(main) + V(butting') = V(main ∪ butting)
  for (const p of m.partitions) for (const j of p.junctions) if (j.resolution.kind === "t" && j.resolution.butting === p.id && p.effective.volume.value !== null) {
    const M = m.partitions.find(x => x.id === j.resolution.main), gi = g.partitions.findIndex(x => x.id === p.id), gm = g.partitions.findIndex(x => x.id === M.id);
    const Ob = partitionOracle(g, g.partitions[gi]), Om = partitionOracle(g, g.partitions[gm]);
    const S = convexOverlap(Ob.corners, Om.corners).area.num(), hb = Ob.z1 - Ob.z0;
    const trims = p.junctions.filter(x => x.resolution.kind === "t" && x.resolution.butting === p.id).length;
    if (trims === 1) { ok(near(p.effective.volume.value, (Ob.area.num() - S) * hb, 1e-9), `3D: V(butting') = (A − S) × h for ${p.id}`); hit(cover.kind, "3D identity checked"); }
  }
  if (samples.length < 500) samples.push({ g, m });
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Migrated rooms with partitions (the old app's snapped Ts) and 6. statuses from the record.
const legacy = (extra = {}) => ({ id: "r", name: "Room", length: "120", width: "96", height: "96", openings: [], photos: [], notes: "", ...extra });
function migrated(rooms, id = "r", choose = q => q.options[0]) {
  const s = { id: "s", rooms }, d = {};
  for (let i = 0; i < 40; i++) {
    const r = migrateRoom(s, id, { decisions: d });
    if (r.status === "needs-decision") { for (const q of r.questions) if (!(q.id in d)) d[q.id] = choose(q); continue; }
    if (r.status !== "ready") return null;
    return migrateRoom(s, id, { decisions: d, confirm: { token: r.token, payload: { record: r.record, preview: r.preview } }, now: NOW }).survey;
  }
  return null;
}
const recOf = (s, id = "r") => s.rooms.find(r => r.id === id).geo;
const ctxOf = (rec, lr, flags = {}) => { const eff = coverageEffects(rec, lr); return { base: flags.edited || flags.stale ? "provisional" : "exact", height: eff.height.length ? "provisional" : "exact", tray: eff.ceiling.length ? "provisional" : "exact", cov: partitionCoverage(rec, rec.geo) }; };
{
  const G = generator(20261215);
  let seen = 0;
  while (rs.migratedParts < 1500 && seen < 60000) {
    const s0 = G.survey();
    for (const r of s0.rooms) {
      seen++;
      if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1 || !r.walls) continue;
      const s = migrated(s0.rooms, r.id); if (!s) continue;
      const rec = recOf(s, r.id), g = rec.geo, m = measureRoom({ survey: s, roomId: r.id });
      if (validate(g).length || outOfRange(g)) continue;
      const v = check(m, g, ctxOf(rec, s.rooms.find(x => x.id === r.id)));
      if (v.length) assert.fail(`migrated room ${r.id}: ${v.slice(0, 6).join(", ")}`);
      n++; rs.migrated++; rs.migratedParts += g.partitions.length;
    }
  }
  ok(rs.migratedParts >= 1000, `migrated partitions (${rs.migratedParts})`);
  // the old app's snapped T: a partition drawn to the other's line
  const st = migrated([legacy({ walls: [{ id: "a", x1: 60, y1: 0, x2: 60, y2: 96, th: 4 }, { id: "b", x1: 0, y1: 48, x2: 60, y2: 48, th: 4 }] })]);
  const ms = measureRoom({ survey: st, roomId: "r" });
  eq(check(ms, recOf(st).geo, ctxOf(recOf(st), st.rooms[0])), [], "migrated snapped T");
  ok(ms.partitions.every(p => p.status === "exact") && ms.partitions[1].effective.area.value === 232, "migrated snapped T: resolved, B' = 232");
  // the main partly migrated → the butting partition's trimmed footprint is provisional too
  const pp = migrated([legacy({ walls: [{ id: "a", x1: 60, y1: 0, x2: 60, y2: 96, th: 4, glassTop: true }, { id: "b", x1: 0, y1: 48, x2: 60, y2: 48, th: 4 }] })]);
  const mp = measureRoom({ survey: pp, roomId: "r" });
  eq(check(mp, recOf(pp).geo, ctxOf(recOf(pp), pp.rooms[0])), [], "main with a part not migrated");
  ok(mp.partitions[1].effective.area.status === "provisional" && mp.partitions[1].footprint.area.status === "exact", "trimmed footprint rests on the main's coverage");
  // Codex C3a.1-2: a full-height main with a slab float (its bottom rests on the room height) and a flush butting
  // partition of explicit height: the strip's lower bound comes from the main → provisional with a default height
  {
    const g = room(R, [part("P", [60, 0], [60, 96], 4, { float: 10 }), part("B", [0, 48], [58, 48], 4, { height: 90 })]);
    const m2 = measureRoom({ geo: g }); eq(check(m2, g, { height: "provisional" }).filter(x => !/status/.test(x)), [], "float main + explicit butting: numbers");
    const st = m2.partitions[0].hidden.strips[0]; eq(st.up, [86, 90], "strip 86…90");
  }
  const fm = migrated([legacy({ height: "", walls: [{ id: "a", x1: 60, y1: 0, x2: 60, y2: 96, th: 4, float: 10 }, { id: "b", x1: 0, y1: 48, x2: 58, y2: 48, th: 4, h: 90 }] })]);
  ok(!!fm, "default height, float main: migrated");
  { const mf = measureRoom({ survey: fm, roomId: "r" }); eq(check(mf, recOf(fm).geo, ctxOf(recOf(fm), fm.rooms[0])), [], "default height, float main, flush butt"); const s2 = mf.partitions[0].hidden.strips[0];
    ok(!!s2 && s2.area.status === "provisional" && s2.area.reasons.some(r => r.code === "height-default"), `strip from the main's slab bottom: provisional (${JSON.stringify(s2 && [s2.up, s2.area.status])})`); }
  // default room height → strips of full-height butting partitions provisional
  const dh = migrated([legacy({ height: "", walls: [{ id: "a", x1: 60, y1: 0, x2: 60, y2: 96, th: 4 }, { id: "b", x1: 0, y1: 48, x2: 60, y2: 48, th: 4 }] })]);
  if (dh) { const md = measureRoom({ survey: dh, roomId: "r" }); eq(check(md, recOf(dh).geo, ctxOf(recOf(dh), dh.rooms[0])), [], "default height"); ok(md.partitions[0].hidden.strips[0].area.status === "provisional", "default height: strip provisional"); }
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Mutants.
{
  const resolved = samples.filter(s => s.m.partitions.some(p => p.junctions.some(j => j.resolution.kind === "t" && j.resolution.butting === p.id && p.effective.area.value !== null)));
  const oblique = resolved.filter(s => s.m.partitions.some(p => p.hidden.strips.some(st => Math.abs(st.along[1] - st.along[0] - s.g.partitions.find(x => x.id === st.by).thickness) > 1e-3)));
  const pick1 = (m, f) => m.partitions.find(f);
  const butting = m => pick1(m, p => p.junctions.some(j => j.resolution.kind === "t" && j.resolution.butting === p.id) && p.effective.area.value !== null);
  const withStrip = m => pick1(m, p => p.hidden.strips.length && p.hidden.strips[0].area.value !== null);
  const failedPool = code => samples.filter(s => s.m.partitions.some(p => p.reasons.some(r => r.code === code)));
  const gold = ps => { const g = room(R, ps); return { g, m: measureRoom({ geo: g }) }; };
  const twoM = gold([part("P1", [60, 0], [60, 96]), part("P2", [64, 10], [64, 90]), part("B", [0, 48], [62, 48])]);
  const dblS = gold([part("P", [60, 0], [60, 96]), part("B1", [0, 48], [58, 48]), part("B2", [10, 49], [58, 49], 2)]);
  const tallB = gold([part("P", [60, 0], [60, 96], 4, { height: 40 }), part("B", [0, 48], [58, 48])]);
  const hangT = gold([part("P", [60, 0], [60, 96]), part("S", [0, 48], [60, 48], 4, { height: 96, float: 36 })]);
  const mutants = {
    "one of two mains picked": [[twoM], m => { const b = m.partitions[2]; b.reasons = b.reasons.filter(r => r.code !== "junction-t-two-mains"); m.partitions[0].hidden.strips.push({ face: 1, along: [46, 50], up: [0, 96], by: "B", area: { value: 384, unit: "sqin", status: "exact", reasons: [], sources: [] } }); }],
    "overlapping strips both subtracted": [[dblS], m => { const p = m.partitions[0]; p.hidden.status = "exact"; p.hidden.reasons = []; }],
    "butt strip over the butting partition's full height": [[tallB], m => { const st = m.partitions[0].hidden.strips[0]; st.up = [0, 96]; st.area.value = 384; }],
    "hanging strip from the floor": [[hangT], m => { const st = m.partitions[0].hidden.strips[0]; st.up = [0, 96]; st.area.value = 384; }],
    "doorway at a snapped-T cut ignored": [[gold([part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48], 4, { door: { offset: 28, width: 30, height: 80 } })])], m => { const st = m.partitions[0].hidden.strips[0]; st.up = [0, 96]; st.area.value = 384; }],
    "shared block counted twice": [resolved, m => { const p = butting(m); p.effective.area.value = p.footprint.area.value; }],
    "trimmed to the axis, not the face": [resolved, m => { const p = butting(m); p.effective.area.value += 1; }],
    "main and butting swapped": [resolved, m => { const p = butting(m); const j = p.junctions.find(x => x.resolution.kind === "t" && x.resolution.butting === p.id); [j.resolution.main, j.resolution.butting] = [j.resolution.butting, j.resolution.main]; }],
    "strip width t instead of t / sin φ": [oblique, m => { const p = m.partitions.find(x => x.hidden.strips.some(st => st.along[1] - st.along[0] > 0)); const st = p.hidden.strips[0]; const by = m.partitions.find(x => x.id === st.by); void by; st.along = [st.along[0], st.along[0] + 0.5]; }],
    "strip on both faces": [resolved.filter(s => withStrip(s.m)), m => { const p = withStrip(m); p.hidden.strips.push({ ...p.hidden.strips[0], face: -p.hidden.strips[0].face }); }],
    "L resolved silently": [failedPool("junction-l-pending"), m => { const p = pick1(m, x => x.reasons.some(r => r.code === "junction-l-pending")); p.reasons = p.reasons.filter(r => r.code !== "junction-l-pending"); p.effective.area = { ...p.effective.area, value: p.footprint.area.value, status: "exact", reasons: [] }; }],
    "X resolved silently": [failedPool("junction-x-pending"), m => { const p = pick1(m, x => x.reasons.some(r => r.code === "junction-x-pending")); p.reasons = p.reasons.filter(r => r.code !== "junction-x-pending"); p.effective.area = { ...p.effective.area, value: p.footprint.area.value, status: "exact", reasons: [] }; }],
    "taller butting accepted": [failedPool("junction-t-height"), m => { const p = pick1(m, x => x.reasons.some(r => r.code === "junction-t-height")); p.reasons = p.reasons.filter(r => r.code !== "junction-t-height"); }],
    "a stepped end measured as 0": [failedPool("junction-t-height"), m => { const p = pick1(m, x => x.reasons.some(r => r.code === "junction-t-height")); p.effective.area = { ...p.effective.area, value: 0, status: "exact", reasons: [] }; }],
    "main's doorway ignored": [failedPool("junction-t-door"), m => { const p = pick1(m, x => x.reasons.some(r => r.code === "junction-t-door")); p.reasons = p.reasons.filter(r => r.code !== "junction-t-door"); }],
    "X through by order": [failedPool("junction-x-pending"), m => { const p = pick1(m, x => x.junctions.some(j => j.resolution.kind === "x" && j.resolution.through)); if (!p) return false; const j = p.junctions.find(x => x.resolution.kind === "x" && x.resolution.through); j.resolution.through = j.resolution.through === p.id ? j.with : p.id; }],
    "hidden contact marked exact": [samples.filter(s => s.m.partitions.some(p => p.junctions.some(j => j.resolution.kind === "face"))), m => { const p = pick1(m, x => x.junctions.some(j => j.resolution.kind === "face")); p.hidden.status = "exact"; p.hidden.reasons = []; }],
    "trimmed volume from the drawn area": [resolved, m => { const p = butting(m); p.effective.volume.value = p.footprint.area.value * (p.top.value - p.bottom.value); }],
  };
  for (const [name, [pool, mut]] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    for (const smp of pool.slice(0, 200)) {
      const m = roundTrip(smp.m);
      if (mut(m) === false) continue;
      tried++;
      if (check(m, smp.g, {}, false).length) caught++;
    }
    cover.mutants[name] = `${caught}/${tried}`;
    ok(tried > 0 && caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Report.
const fmt = o => Object.entries(o).sort().map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`geo stage C3a.1: ${rs.measured} random rooms (${rs.partitions} partitions; ${rs.invalid} generated invalid skipped; ${rs.permuted} re-measured reversed / renamed); ${rs.migrated} migrated rooms (${rs.migratedParts} partitions)`);
console.log(`geo stage C3a.1: junctions — ${fmt(cover.kind)}`);
console.log(`geo stage C3a.1: unresolved reasons — ${fmt(cover.code)}`);
console.log(`geo stage C3a.1: statuses — ${fmt(cover.status)}`);
console.log(`geo stage C3a.1: boundaries — ${cover.boundary.length}: ${cover.boundary.join("; ")}`);
console.log(`geo stage C3a.1: mutants — ${fmt(cover.mutants)}`);
console.log(`geo stage C3a.1: ${n} checks passed`);
