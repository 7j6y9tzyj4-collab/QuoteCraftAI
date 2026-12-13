// QuoteMaister Geometry Engine v2 — Stage B tests: migration of old rooms (owner, 12 December 2026; plans: issues #32,
// #34 v3). Expectations come from the independent inventory oracle (tests/unit/geo/inventoryOracle.mjs), which imports
// nothing from lib/ and reads only the old room, the generator's numbers and the owner's answers. Every check compares
// in three steps — physical geometry, source → target relation, preview claims — so a result that is wrong but
// self-consistent (record, mapping, coverage and preview changed together) still fails.
//   1. contradictions of the current app        2. findings of the independent audit (C1–C2, H1–H5, M1–M3, L1, FP-1/2)
//   3. preview defects P-1…P-11                  4. record life and multi-room plans
//   5. limits, damaged data, identifiers         6. seeded random surveys (every ready room confirmed)
//   7. coupled mutants                           8. coverage report per invariant / disposition / kind
import assert from "node:assert/strict";
import { migrateRoom, rollbackRoom, surveyStatus } from "../../lib/geo/migrate/migrate.ts";
import { stable, MIGRATOR } from "../../lib/geo/migrate/record.ts";
import { LIMITS } from "../../lib/geo/migrate/legacy.ts";
import { generator } from "./geo/legacyGen.mjs";
import { expect as oracle, key as rk } from "./geo/inventoryOracle.mjs";
import { floorPlan } from "./geo/sketchOracle.mjs";
import { geoFootprint } from "./geo/oracle.mjs";
import { parseLength } from "../../lib/geometry/units.ts";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const clone = x => JSON.parse(JSON.stringify(x));
const NOW = "2026-12-12T23:00:00Z";
/** Values JSON cannot carry (B6-3): non-finite numbers, holes / undefined in arrays, functions, bigints, symbols. */
function jsonIssues(x, path = "$", out = []) {
  if (typeof x === "number") { if (!Number.isFinite(x)) out.push(`${path}=${x}`); }
  else if (typeof x === "bigint" || typeof x === "function" || typeof x === "symbol") out.push(`${path}:${typeof x}`);
  else if (Array.isArray(x)) for (let i = 0; i < x.length; i++) { if (!(i in x) || x[i] === undefined) out.push(`${path}[${i}]=undefined`); else jsonIssues(x[i], `${path}[${i}]`, out); }
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (v !== undefined) jsonIssues(v, `${path}.${k}`, out);
  return out;
}
/** The value as JSON keeps it: undefined properties dropped, -0 as 0 — used to compare data before / after a round trip. */
const asJson = x => (typeof x === "number" ? (Object.is(x, -0) ? 0 : x) : Array.isArray(x) ? x.map(asJson) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => [k, asJson(v)])) : x);
const roundTrip = x => JSON.parse(JSON.stringify(x));
const jsonEq = (a, b, m) => { eq(jsonIssues(a), [], `${m}: JSON-safe`); eq(roundTrip(a), asJson(a), `${m}: same after a round trip`); if (b !== undefined) eq(asJson(a), asJson(b), m); };
const outcome = {};
const num = x => (typeof x === "number" ? (Number.isFinite(x) && x > 0 && x <= 12000 ? x : null) : typeof x === "string" && /^\d+(\.\d+)?$/.test(x) && Number(x) > 0 ? Number(x) : null);
const T = 1e-6, near = (a, b, t = T) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= t;
const same = (a, b) => a === b || near(a, b);
const samePt = (p, q, t = T) => !!p && !!q && near(p.x, q.x, t) && near(p.y, q.y, t);
const room0 = (extra = {}) => ({ id: "r", name: "Room", length: "120", width: "96", height: "96", openings: [], photos: [], notes: "", ...extra });
const survey0 = (...rooms) => ({ id: "s", rooms });
const stats = { inv: {}, disp: {}, kind: {}, mut: {} };
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };

/** Answer every question with the chooser until the room is ready (or cannot be migrated). */
function drive(survey, id, choose, start = {}) {
  const decisions = { ...start };
  for (let i = 0; i < 60; i++) {
    const r = migrateRoom(survey, id, { decisions });
    if (r.status !== "needs-decision") return { r, decisions };
    for (const q of r.questions) if (!(q.id in decisions) || !q.options.includes(decisions[q.id])) decisions[q.id] = choose(q);
  }
  throw new Error("questions never end");
}
const first = q => q.options[0];
const ready = (survey, id, start, choose = first) => { const { r, decisions } = drive(survey, id, choose, start); assert.equal(r.status, "ready", JSON.stringify(r).slice(0, 400)); return { r, decisions }; };
const confirm = (survey, id, decisions, r) => migrateRoom(survey, id, { decisions, confirm: { token: r.token, payload: { record: r.record, preview: r.preview } }, now: NOW });

// ---------------------------------------------------------------------------------------------------------------
// The independent check. `rec` / `pv` may be mutated copies: everything is recomputed from the old room.
function floorExpect(rooms, idx, val) {
  let broken = false, status = "row";
  for (let i = 0; i <= idx; i++) {
    const r = rooms[i], ok = r && typeof r === "object" && !Array.isArray(r), fp = ok ? r.floorPos : undefined;
    const saved = fp && typeof fp === "object" && Number.isFinite(fp.x) && Number.isFinite(fp.y);
    const bad = (!!fp && !saved) || !ok;
    status = saved ? "saved" : bad || broken ? "damaged" : "row";
    if (bad) broken = true;
  }
  return { pos: floorPlan(rooms.map(r => (r && typeof r === "object" ? (r.floorPos && !(Number.isFinite(r.floorPos.x) && Number.isFinite(r.floorPos.y)) ? { ...r, floorPos: undefined } : r) : {})), val)[idx], status };
}
function directedLoop(a, b) {                                   // same corners in the same direction (any start)
  if (a.length !== b.length) return false;
  for (let s = 0; s < a.length; s++) if (a.every((p, i) => samePt(p, b[(i + s) % a.length]))) return true;
  return false;
}
const mergeByRef = pieces => {                                   // consecutive collinear pieces of one source → one
  const out = [];
  for (const p of pieces) {
    const last = out[out.length - 1];
    if (last && last.k === p.k && samePt(last.b, p.a) && Math.abs((last.b.x - last.a.x) * (p.b.y - p.a.y) - (last.b.y - last.a.y) * (p.b.x - p.a.x)) < 1e-6) last.b = p.b;
    else out.push({ ...p });
  }
  if (out.length > 1) { const f = out[0], l = out[out.length - 1]; if (f.k === l.k && samePt(l.b, f.a) && Math.abs((l.b.x - l.a.x) * (f.b.y - f.a.y) - (l.b.y - l.a.y) * (f.b.x - f.a.x)) < 1e-6) { f.a = l.a; out.pop(); } }
  return out;
};
const along = (w, d) => { const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y); return { x: w.a.x + (w.b.x - w.a.x) / l * d, y: w.a.y + (w.b.y - w.a.y) / l * d }; };
const featEq = (x, y) => (!x && !y) || (!!x && !!y && ["offset", "width", "height", "sill", "side"].every(k => (x[k] === undefined && y[k] === undefined) || near(x[k], y[k])));

function check(survey, idx, rec, pv, val, note = true) {
  const v = [], room = survey.rooms[idx], dec = rec.decisions;
  const ex = oracle(room, dec, val, undefined, rec.geo.walls.map(w => w.id));
  const inv = k => note && hit(stats.inv, k);
  if (ex.status !== "ready") return [`oracle:${ex.status}`];
  // I3 questions: exactly the questions the oracle expects were answered
  const qs = new Map(ex.questions.map(q => [q.id, q.options]));
  for (const [id, a] of Object.entries(dec)) if (!qs.has(id) || !qs.get(id).includes(a)) v.push(`decision-unexpected:${id}`);
  for (const id of qs.keys()) if (!(id in dec)) v.push(`decision-missing:${id}`);
  // walls: directed loop and locks
  const W = rec.geo.walls;
  if (!directedLoop(W.map(w => w.a), ex.corners)) v.push("walls"); inv("walls");
  W.forEach((w, i) => { const nx = W[(i + 1) % W.length]; if (!samePt(w.b, nx.a)) v.push("loop-open"); if (w.lock === "H" ? !near(w.a.y, w.b.y) : w.lock === "V" ? !near(w.a.x, w.b.x) : false) v.push(`lock:${w.id}`); });
  // I2 provenance: every wall covered exactly once, in order; pieces per source equal the oracle's (both ways)
  const prov = new Map(rec.provenance.map(p => [p.wallId, p.spans]));
  const got = [];
  for (const w of W) {
    const sp = prov.get(w.id), len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    if (!sp || !sp.length) { v.push(`provenance-missing:${w.id}`); continue; }
    let at = 0;
    for (const s of sp) { if (!near(s.from, at, 1e-6) || !(s.to > s.from + 1e-9)) v.push(`provenance-gap:${w.id}`); at = s.to; got.push({ k: rk(s.ref), a: along(w, s.from), b: along(w, s.to) }); }
    if (!near(at, len, 1e-6)) v.push(`provenance-cover:${w.id}`);
  }
  if (rec.provenance.length !== W.length) v.push("provenance-count");
  const want = mergeByRef(ex.pieces.map(p => ({ k: rk(p.ref), a: p.a, b: p.b }))), have = mergeByRef(got);
  const findP = (list, p) => list.some(q => q.k === p.k && samePt(q.a, p.a) && samePt(q.b, p.b));
  for (const p of want) if (!findP(have, p)) v.push(`span-missing:${p.k}`);
  for (const p of have) if (!findP(want, p)) v.push(`span-extra:${p.k}`);
  inv("provenance");
  if (note) { const mx = Math.max(...rec.provenance.map(p => p.spans.length)); if (mx >= 2) hit(stats.inv, "walls with 2 spans"); if (mx >= 3) hit(stats.inv, "walls with 3+ spans"); }
  // I1 / I3 sources: the same typed occurrences, copies and subfeatures, with the same reasons and disposition
  const src = new Map(rec.sources.map(e => [rk(e.ref), e]));
  if (src.size !== rec.sources.length) v.push("source-duplicate");
  for (const [k, e] of ex.entries) {
    const s = src.get(k);
    if (!s) { v.push(`source-missing:${k}`); continue; }
    const codes = new Set(s.reasons.map(r => r.code));
    if (s.disposition !== e.disposition) v.push(`disposition:${k}:${s.disposition}≠${e.disposition}`);
    if ([...e.codes].some(c => !codes.has(c)) || [...codes].some(c => !e.codes.has(c))) v.push(`reasons:${k}:${[...codes].sort()}≠${[...e.codes].sort()}`);
    if ((s.savedId ?? null) !== (e.savedId ?? null)) v.push(`savedId:${k}`);
    if (e.range && stable(s.range) !== stable(e.range)) v.push(`range:${k}`);
    if (note) { hit(stats.disp, e.disposition); hit(stats.kind, e.ref.kind + (e.ref.copy !== undefined ? "-copy" : "") + (e.ref.sub && e.ref.kind !== "shape" ? "-sub" : "")); }
  }
  for (const k of src.keys()) if (!ex.entries.has(k)) v.push(`source-extra:${k}`);
  inv("sources");
  // I5 physical + relation: each expected result exists, and the source points at exactly that canonical object
  const ops = new Map(rec.geo.openings.map(o => [o.id, o])), pts = new Map(rec.geo.partitions.map(p => [p.id, p]));
  const fp = geoFootprint(rec.geo);
  const claimed = new Map();
  for (const [k, e] of ex.entries) {
    const s = src.get(k); if (!s) continue;
    const tg = s.targets ?? [];
    for (const t of tg) if (t.kind !== "wall") { const c = `${t.kind}:${t.id}`; if (!e.ref.sub) claimed.set(c, (claimed.get(c) ?? 0) + 1); }
    if (e.ref.kind === "opening" && e.expect) {
      const x = e.expect, ot = tg.filter(t => t.kind === "opening");
      if (ot.length !== 1) { v.push(`targets:${k}`); continue; }
      const o = ops.get(ot[0].id), f = fp.get(ot[0].id);
      const [s0, s1] = x.a.x < x.b.x - T || (near(x.a.x, x.b.x) && x.a.y <= x.b.y) ? [x.a, x.b] : [x.b, x.a];
      if (!o || !f || !near(f.sx, s0.x) || !near(f.sy, s0.y) || !near(f.ex, s1.x) || !near(f.ey, s1.y)) v.push(`opening-place:${k}`);
      else if (!near(f.z0, x.z0) || !near(f.z1, x.z1) || o.kind !== x.kind || (o.swing ?? null) !== x.swing || (o.hinge ?? null) !== x.hinge || (o.label ?? null) !== x.label || !near(o.width, x.width)) v.push(`opening-attrs:${k}`);
      // physical: such an opening exists at all
      if (![...rec.geo.openings].some(q => { const g = fp.get(q.id); return g && near(g.sx, s0.x) && near(g.sy, s0.y) && near(g.ex, s1.x) && near(g.ey, s1.y) && near(g.z0, x.z0) && near(g.z1, x.z1); })) v.push(`opening-absent:${k}`);
    } else if (e.ref.kind === "opening" && tg.length) v.push(`opening-claims:${k}`);
    if (e.ref.kind === "partition" && !e.ref.sub) {
      if (e.expect) {
        const x = e.expect, pt = tg.filter(t => t.kind === "partition");
        if (pt.length !== 1) { v.push(`targets:${k}`); continue; }
        const p = pts.get(pt[0].id);
        if (!p || !samePt(p.a, x.a) || !samePt(p.b, x.b)) v.push(`partition-place:${k}`);
        else if (!near(p.thickness, x.thickness) || (p.height ?? null) !== (x.height ?? null) && !near(p.height, x.height) || !featEq(p.door, x.door) || !featEq(p.niche, x.niche) || (p.glass ?? null) !== x.glass || (p.float ?? null) !== (x.float ?? null) && !near(p.float, x.float) || (p.label ?? null) !== x.label) v.push(`partition-attrs:${k}`);
        if (![...rec.geo.partitions].some(q => samePt(q.a, x.a) && samePt(q.b, x.b) && (q.label ?? null) === x.label)) v.push(`partition-absent:${k}`);
        const door = ex.entries.get(rk({ kind: "partition", occurrence: e.ref.occurrence, sub: "door" })), niche = ex.entries.get(rk({ kind: "partition", occurrence: e.ref.occurrence, sub: "niche" }));
        for (const [sub, has] of [[door, !!x.door], [niche, !!x.niche]]) if (sub) { const st = src.get(rk(sub.ref))?.targets ?? []; if (has !== (st.length === 1 && st[0].kind === "partition" && st[0].id === pt[0].id)) v.push(`feature-claims:${rk(sub.ref)}`); }
      } else if (tg.length) v.push(`partition-claims:${k}`);
    }
  }
  // idMap: per saved element, exactly the canonical objects its sources point at, in copy order
  for (const kind of ["opening", "partition"]) {
    const by = new Map();
    for (const e of rec.sources) if (e.ref.kind === kind && !e.ref.sub) for (const t of e.targets ?? []) if (t.kind === kind) { const k = `${kind}:${e.ref.occurrence}`; by.set(k, [...(by.get(k) ?? []), t.id]); }
    for (const [k, ids] of by) if (stable(rec.idMap[k]) !== stable(ids)) v.push(`idMap:${k}`);
    for (const k of Object.keys(rec.idMap)) if (k.startsWith(kind + ":") && !by.has(k)) v.push(`idMap-extra:${k}`);
  }
  if (rec.keyFormat !== 1) v.push("keyFormat");
  for (const o of rec.geo.openings) if (claimed.get(`opening:${o.id}`) !== 1) v.push(`opening-owner:${o.id}`);
  for (const p of rec.geo.partitions) if (claimed.get(`partition:${p.id}`) !== 1) v.push(`partition-owner:${p.id}`);
  inv("relation");
  // I4 / I6 / I8 preview: one item per source, the same claims, the record's footprints, the oracle's old geometry
  if (!pv) return v;
  const items = new Map(pv.items.map(i => [rk(i.ref), i]));
  if (items.size !== pv.items.length || items.size !== src.size) v.push("preview-items");
  for (const [k, e] of ex.entries) {
    const it = items.get(k), s = src.get(k);
    if (!it || !s) { v.push(`preview-missing:${k}`); continue; }
    if (it.disposition !== e.disposition || stable(it.reasons) !== stable(s.reasons) || (it.savedId ?? null) !== (e.savedId ?? null)) v.push(`preview-reasons:${k}`);
    if (e.ref.kind === "shape" || e.ref.kind === "part") {
      const mine = ex.pieces.filter(p => (e.ref.kind === "shape" ? p.ref.kind === "shape" : p.ref.kind === "part" && p.ref.occurrence === e.ref.occurrence)).map(p => ({ k: "x", a: p.a, b: p.b }));
      const shown = (it.new ?? []).map(x => ({ k: "x", a: x.a, b: x.b }));
      const wm = mergeByRef(mine), sm = mergeByRef(shown);
      if (wm.length !== sm.length || wm.some(p => !findP(sm, p))) v.push(`preview-spans:${k}`);
      if ((it.new ?? []).some(x => x.target.kind !== "wall")) v.push(`preview-kind:${k}`);
    } else {
      const tg = s.targets ?? [];
      if ((it.new ?? []).length !== tg.length || tg.some((t, j) => it.new[j].target.kind !== t.kind || it.new[j].target.id !== t.id)) v.push(`preview-targets:${k}`);
      for (const nv of it.new ?? []) { const f = fp.get(nv.target.id); if (nv.target.kind !== "wall" && (!f || stable(Object.values(f)) !== stable(Object.values(geoFootprint(rec.geo).get(nv.target.id))))) v.push(`preview-footprint:${k}`); }
      if ((e.disposition === "migrated" || e.disposition === "adjusted" || e.disposition === "partial") !== ((it.new ?? []).length > 0) && (e.ref.kind === "opening" || (e.ref.kind === "partition" && !e.ref.sub))) v.push(`preview-shown-as:${k}`);
    }
    // old geometry
    const o = e.old, io = it.old;
    if (e.ref.kind === "opening" && o) { if (o.unavailable ? !io?.unavailable : !(io?.opening && samePt(io.opening.a, o.a) && samePt(io.opening.b, o.b) && same(io.opening.z0, o.z0) && same(io.opening.z1, o.z1))) v.push(`preview-old:${k} ${JSON.stringify(io)} vs ${JSON.stringify(o)}`); }
    if (e.ref.kind === "partition" && !e.ref.sub && o) { if (!(io?.partition && samePt(io.partition.a, o.a) && samePt(io.partition.b, o.b) && same(io.partition.th2d, o.th2d) && same(io.partition.h3d, o.h3d) && io.partition.drawn3d === o.drawn3d)) v.push(`preview-old:${k} ${JSON.stringify(io)} vs ${JSON.stringify(o)}`); }
    if (e.ref.kind === "part" && o) { if (!(io?.part && io.part.pts.length === o.pts.length && io.part.pts.every((p, j) => samePt(p, o.pts[j])))) v.push(`preview-old:${k} ${JSON.stringify(io)} vs ${JSON.stringify(o)}`); }
    if (e.ref.kind === "part" && !o && io) v.push(`preview-old-extra:${k}`);
    if (e.ref.kind === "shape") { if (!(io?.shape && io.shape.sketch.length === o.sketch.length && io.shape.sketch.every((p, j) => samePt(p, o.sketch[j])) && io.shape.floorPlan.every((p, j) => samePt(p, o.floorPlan[j])))) v.push(`preview-old:${k} ${JSON.stringify(io)} vs ${JSON.stringify(o)}`); }
    if (e.ref.kind === "height" && !(io?.height && same(io.height.value, o.value))) v.push(`preview-old:${k} ${JSON.stringify(io)} vs ${JSON.stringify(o)}`);
  }
  inv("preview");
  // I3 / I8 completeness and the floor
  if (rec.coverage.complete !== ex.complete || pv.complete !== ex.complete) v.push(`complete:${rec.coverage.complete}≠${ex.complete}`);
  inv("complete");
  const fe = floorExpect(survey.rooms, idx, val);
  if (!samePt(rec.floor, fe.pos) || rec.floorStatus !== fe.status || pv.floorStatus !== fe.status) v.push(`floor:${rec.floorStatus}≠${fe.status}`);
  inv("floor");
  if (stable(pv.geo) !== stable(rec.geo) || stable(pv.walls) !== stable(rec.provenance)) v.push("preview-geo");
  return v;
}
let goldenChecks = 0, matrixChecks = 0;
const clean = (s, idx, r, m) => { goldenChecks++; const v = check(s, idx, r.record, r.preview, num); eq(v, [], m); };

// ---------------------------------------------------------------------------------------------------------------
// 1. Contradictions of the current app (13), each against the oracle.
{
  // 1 — opening without a wall: sketch by list place, survey / areas on A
  const s = survey0(room0({ openings: [{ id: "a", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }, { id: "b", name: "Window", w: "30", h: "40", count: 1 }] }));
  const r0 = migrateRoom(s, "r");
  ok(r0.status === "needs-decision" && r0.questions.some(q => q.id === "opening/1/wall" && q.options.join() === "sketch,wall-A,skip"), "1 asked");
  for (const a of ["sketch", "wall-A", "skip"]) clean(s, 0, ready(s, "r", { "opening/1/wall": a }).r, `1 ${a}`);
  const a0 = ready(s, "r", { "opening/1/wall": "sketch" }).r.record.geo.openings.find(o => o.id === "a"), a1 = ready(s, "r", { "opening/1/wall": "wall-A" }).r.record.geo.openings.find(o => o.id === "a");
  eq([a1.wallId, a1.offset], [a0.wallId, a0.offset], "1 the other opening never moves");
}
{
  // 2 — part without a wall at list place 1: sketch B, survey A
  const s = survey0(room0({ parts: [{ id: "c", kind: "cut", length: "10", depth: "10", wall: "CD" }, { id: "n", kind: "add", length: "20", depth: "10" }] }));
  for (const a of ["sketch", "survey", "skip"]) clean(s, 0, ready(s, "r", { "part/1/wall": a }).r, `2 ${a}`);
}
{
  // 3 — door drawn into a cut corner
  const s = survey0(room0({ parts: [{ id: "c", kind: "cut", length: "30", depth: "30", wall: "AB" }], openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 1 }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "3");
  ok(x.r.record.sources.find(e => e.ref.kind === "opening").disposition === "skipped" && !x.r.record.coverage.complete, "3 skipped, not complete");
}
{
  // 4 — overlapping openings; 5 — second cut; 6 — clamped niche; 9 — door taller than the room
  const cases = [
    room0({ openings: [{ id: "a", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }, { id: "b", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.55 }] }),
    room0({ parts: [{ id: "c1", kind: "cut", length: "10", depth: "10", wall: "AB" }, { id: "c2", kind: "cut", length: "20", depth: "20", wall: "AB" }] }),
    room0({ parts: [{ id: "n", kind: "add", length: "200", depth: "10", wall: "A" }] }),
    room0({ height: "80", openings: [{ id: "d", name: "Door", w: "32", h: "90", count: 1, wall: "A" }] }),
  ];
  for (const [i, room] of cases.entries()) { const s = survey0(room); clean(s, 0, ready(s, "r").r, `4-9 case ${i} first options`); clean(s, 0, ready(s, "r", {}, q => q.options[q.options.length - 1]).r, `4-9 case ${i} last options`); }
}
{
  // 7 — partitions outside the floor / door longer; 8 — odd counts; 10 — locks; 11 — real lengths; 12 — inches once; 13 — outline + niche
  const s7 = survey0(room0({ walls: [{ id: "p", x1: 60, y1: -20, x2: 60, y2: 50 }, { id: "q", x1: 10, y1: 60, x2: 50, y2: 60, door: { at: 0, w: 80, h: 70 } }] }));
  clean(s7, 0, ready(s7, "r").r, "7");
  for (const count of [0, -1, 2.5, 1000, "2", NaN, 2]) for (const pick of [first, q => q.options[q.options.length - 1]]) { const s = survey0(room0({ openings: [{ id: "o", name: "Window", w: "10", h: "20", count, wall: "A" }] })); clean(s, 0, ready(s, "r", {}, pick).r, `8 count ${String(count)}`); }
  const s10 = survey0(room0({ outline: { pts: [[0, 0], [120, 0.3], [120, 96], [0, 96]] }, locks: ["H", "V", "H", "V"] }));
  const x10 = ready(s10, "r"); clean(s10, 0, x10.r, "10"); ok(!x10.r.record.geo.walls[0].lock, "10 lock not kept");
  const s11 = survey0(room0({ outline: { pts: [[0, 0], [120, 0], [120, 50], [70, 50], [70, 96], [0, 96]] } }));
  const x11 = ready(s11, "r"); clean(s11, 0, x11.r, "11");
  ok(near(x11.r.record.geo.walls.reduce((t, w) => t + Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), 0), 432), "11 real lengths");
  const s12 = survey0(room0({ openings: [{ id: "w", name: "Window", w: "30", h: "40", count: 1, wall: "A", t: 0.25, sill: 30 }] }));
  const x12 = ready(s12, "r"); clean(s12, 0, x12.r, "12"); ok(near(x12.r.record.geo.openings[0].offset, 22.5), "12 inches");
  const s13 = survey0(room0({ outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] }, parts: [{ id: "n", kind: "add", length: "20", depth: "10", wall: "A" }] }));
  for (const a of ["rectangle", "outline"]) clean(s13, 0, ready(s13, "r", { "room/shape": a }).r, `13 ${a}`);
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Findings of the independent audit.
{
  // FP-1 / C1: two identical partitions with labels Alpha / Beta. The checks of d7eedda accepted the swap (reproduced
  // in the round-6 notes); the three-step check rejects it and accepts the correct result.
  const s = survey0(room0({ walls: [{ id: "a", x1: 20, y1: 20, x2: 60, y2: 20, label: "Alpha" }, { id: "b", x1: 20, y1: 20, x2: 60, y2: 20, label: "Beta" }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "FP-1 correct accepted");
  const rec = clone(x.r.record), pv = clone(x.r.preview);
  const ea = rec.sources.find(e => e.ref.kind === "partition" && e.ref.occurrence === 0), eb = rec.sources.find(e => e.ref.kind === "partition" && e.ref.occurrence === 1);
  [ea.targets, eb.targets] = [eb.targets, ea.targets];
  [rec.idMap["partition:0"], rec.idMap["partition:1"]] = [rec.idMap["partition:1"], rec.idMap["partition:0"]];
  const ia = pv.items.find(i => i.ref.kind === "partition" && i.ref.occurrence === 0), ib = pv.items.find(i => i.ref.kind === "partition" && i.ref.occurrence === 1);
  [ia.new, ib.new] = [ib.new, ia.new];
  const v = check(s, 0, rec, pv, num, false);
  ok(v.some(x => x.startsWith("partition-attrs")), `FP-1 coupled swap rejected (${v.join(",")})`);
  // fully identical entities: allocation by source order
  const s2 = survey0(room0({ walls: [{ id: "a", x1: 20, y1: 20, x2: 60, y2: 20 }, { id: "b", x1: 20, y1: 20, x2: 60, y2: 20 }] }));
  const x2 = ready(s2, "r"); clean(s2, 0, x2.r, "C1 identical");
  eq(x2.r.record.sources.filter(e => e.ref.kind === "partition").map(e => e.targets[0].id), ["a", "b"], "C1 identical: allocated by source order");
}
{
  // FP-2 / H2: multi-run clipping. The checks of d7eedda accepted a substituted run x = 0…40; the exact run is asserted.
  const out = { outline: { pts: [[0, 0], [40, 0], [40, 50], [70, 50], [70, 0], [120, 0], [120, 96], [0, 96]] } };
  const s = survey0(room0({ ...out, walls: [{ id: "p", x1: -10, y1: 20, x2: 130, y2: 20 }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "FP-2 correct accepted");
  const p = x.r.record.geo.partitions[0];
  ok(samePt(p.a, { x: 70, y: 20 }) && samePt(p.b, { x: 120, y: 20 }), "FP-2 the run with the midpoint");
  const rec = clone(x.r.record), pv = clone(x.r.preview);
  rec.geo.partitions[0].a = { x: 0, y: 20 }; rec.geo.partitions[0].b = { x: 40, y: 20 };
  pv.geo = rec.geo;
  ok(check(s, 0, rec, pv, num, false).some(x => x.startsWith("partition-place")), "FP-2 substituted run rejected");
  // tie: two equal runs are asked, never chosen
  const tie = survey0(room0({ outline: { pts: [[0, 0], [50, 0], [50, 50], [70, 50], [70, 0], [120, 0], [120, 96], [0, 96]] }, walls: [{ id: "p", x1: 0, y1: 20, x2: 120, y2: 20 }] }));
  const q = migrateRoom(tie, "r", { decisions: { "room/shape": "outline" } }).questions?.find(x => x.id === "partition/0/fit");
  ok(q && q.options.join() === "run-0,run-1,skip", `H2 tie asked (${q?.options})`);
  for (const a of ["run-0", "run-1"]) clean(tie, 0, ready(tie, "r", { "partition/0/fit": a }).r, `H2 tie ${a}`);
  // midpoint in the shorter run wins; features trimmed / omitted, never moved
  const mid = survey0(room0({ ...out, walls: [{ id: "p", x1: 45, y1: 20, x2: 135, y2: 20, door: { at: 0, w: 20, h: 70 }, niche: { at: 60, w: 30, h: 20, y: 10, side: 1 } }] }));
  const xm = ready(mid, "r"); clean(mid, 0, xm.r, "H2 midpoint / features");
  const pm = xm.r.record.geo.partitions[0];
  ok(samePt(pm.a, { x: 70, y: 20 }) && samePt(pm.b, { x: 120, y: 20 }), "H2 run with the midpoint");
  ok(!pm.door && xm.r.record.sources.find(e => e.ref.sub === "door").reasons.some(r => r.code === "feature-omitted"), "H2 door outside the run omitted");
  ok(pm.niche && near(pm.niche.offset, 35) && near(pm.niche.width, 15), "H2 niche trimmed in place");
}
{
  // C2: a part and a door with the same saved ID
  const s = survey0(room0({ parts: [{ id: "x", kind: "add", length: "20", depth: "10", wall: "A", pos: "start" }], openings: [{ id: "x", name: "Door", w: "10", h: "80", count: 1, wall: "A", t: 0.5 }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "C2");
  const part = x.r.preview.items.find(i => i.ref.kind === "part");
  ok(part.new.length === 3 && part.new.every(v => v.target.kind === "wall"), "C2 the part shows its three walls, not the door");
}
{
  // H1: shared wall provenance — a cut and a niche flush on one wall
  const s = survey0(room0({ length: "120", width: "96", parts: [{ id: "c", kind: "cut", length: "20", depth: "10", wall: "AB" }, { id: "n", kind: "add", length: "20", depth: "10", wall: "B", pos: "start" }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "H1");
  const w = x.r.record.provenance.find(p => p.spans.length >= 2 && p.spans.some(s => s.ref.kind === "part" && s.ref.occurrence === 0) && p.spans.some(s => s.ref.kind === "part" && s.ref.occurrence === 1));
  ok(w, "H1 one wall, two sources");
  // more than two spans on one wall; a wall wrapping around the outline's start; a zero-length edge
  const three = survey0(room0({ outline: { pts: [[0, 0], [40, 0], [80, 0], [120, 0], [120, 96], [0, 96]] } }));
  const x3 = ready(three, "r"); clean(three, 0, x3.r, "H1 three spans");
  ok(x3.r.record.geo.walls.length === 6, "H1 an outline keeps every stored edge as its own wall");
  const wrap = survey0(room0({ outline: { pts: [[60, 0], [120, 0], [120, 96], [0, 96], [0, 0]] } }));
  const xw = ready(wrap, "r"); clean(wrap, 0, xw.r, "H1 wraparound");
  ok(xw.r.record.geo.walls.length === 5, "H1 wraparound: stored edges kept");
  // more than two spans on one wall of the rectangle: a cut's second piece, a flush niche side, … (all collinear)
  const many = survey0(room0({ parts: [{ id: "c", kind: "cut", length: "20", depth: "10", wall: "AB" }, { id: "n", kind: "add", length: "20", depth: "20", wall: "B", pos: "start" }] }));
  const xm = ready(many, "r"); clean(many, 0, xm.r, "H1 cut + flush niche");
  ok(xm.r.record.provenance.some(p => p.spans.length >= 2), "H1 a wall with spans from two sources");
  const zero = survey0(room0({ outline: { pts: [[0, 0], [120, 0], [120, 0], [120, 96], [0, 96]] } }));
  const rz = drive(zero, "r", first).r;
  if (rz.status === "ready") clean(zero, 0, rz, "H1 zero-length edge"); else ok(oracle(zero.rooms[0], drive(zero, "r", first).decisions, num).status === "incomplete", "H1 zero-length edge: both refuse");
  // every corner, both orders
  for (const [cut, side, pos] of [["AB", "B", "start"], ["BC", "B", "end"], ["CD", "D", "start"], ["DA", "A", "start"], ["DA", "D", "end"]]) {
    const r = survey0(room0({ parts: [{ id: "n", kind: "add", length: "20", depth: "10", wall: side, pos }, { id: "c", kind: "cut", length: "20", depth: "10", wall: cut }] }));
    clean(r, 0, ready(r, "r").r, `H1 ${cut}/${side}/${pos}`);
  }
}
{
  // H3: per-view partition contract
  const combos = [
    { h: 30, float: 6, door: { at: 5, w: 12, h: 24 } }, { glass: "panel", door: { at: 5, w: 12, h: 60 } }, { glass: "door", niche: { at: 5, w: 10, h: 20, y: 10, side: -1 } },
    { glass: "frosted" }, { float: 120 }, { float: -2 }, { h: 200 }, { door: { at: 50, w: 40, h: 120 } }, { niche: { at: 70, w: 30, h: 20, y: 10 } }, { niche: { at: 5, w: 10, h: 20, y: 10, side: 1, shelves: 2 }, access: 1, glassTop: true },
  ];
  for (const [i, c] of combos.entries()) {
    const s = survey0(room0({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, ...c }] }));
    for (const pick of [first, q => q.options[Math.min(1, q.options.length - 1)], q => q.options[q.options.length - 1]]) clean(s, 0, ready(s, "r", {}, pick).r, `H3 combo ${i}`);
  }
  const s = survey0(room0({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, h: 30, float: 6, door: { at: 5, w: 12, h: 24 } }] }));
  const r = migrateRoom(s, "r");
  ok(r.status === "needs-decision" && r.questions.some(q => q.id === "partition/0/door" && q.options.includes("keep-door")), "H3 float + door asked");
}
{
  // H4: malformed collections and a lost outline are never complete
  for (const bad of [{ openings: { id: "d" } }, { walls: "x" }, { parts: 5 }, { fixtures: { a: 1 } }, { ceiling: "x" }]) {
    const s = survey0(room0(bad)), x = ready(s, "r"); clean(s, 0, x.r, `H4 ${JSON.stringify(bad)}`); ok(!x.r.record.coverage.complete, `H4 not complete ${JSON.stringify(bad)}`);
  }
  const tri = survey0(room0({ outline: { pts: [[0, 0], [120, 0], [0, 96]] } }));
  const xt = ready(tri, "r", { "room/shape": "rectangle" }); clean(tri, 0, xt.r, "H4 triangle → rectangle");
  ok(!xt.r.record.coverage.complete && xt.r.record.sources.find(e => e.ref.kind === "shape").disposition === "partial", "H4 triangle dropped: partial");
  const fx = survey0(room0({ fixtures: [{ id: "f1" }, { id: "f2" }], ceiling: { tiers: [{}, {}] } }));
  const xf = ready(fx, "r"); clean(fx, 0, xf.r, "H4 fixtures / tiers listed each");
  eq(xf.r.record.sources.filter(e => e.disposition === "unsupported").length, 5, "H4 2 fixtures + ceiling + 2 tiers");
}
{
  // H5: the confirmation must carry the reviewed payload
  const s = survey0(room0({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }] }));
  const { r, decisions } = ready(s, "r");
  const tampered = clone(r.preview); tampered.items.find(i => i.ref.kind === "opening").new[0].footprint.sx += 5;
  eq(migrateRoom(s, "r", { decisions, confirm: { token: r.token, payload: { record: r.record, preview: tampered } }, now: NOW }).error, "stale-confirmation", "H5 edited preview + old token refused");
  const tr = clone(r.record); tr.geo.openings[0].offset += 1;
  eq(migrateRoom(s, "r", { decisions, confirm: { token: r.token, payload: { record: tr, preview: r.preview } }, now: NOW }).error, "stale-confirmation", "H5 edited record refused");
  eq(migrateRoom(s, "r", { decisions, confirm: { token: r.token }, now: NOW }).error, "stale-confirmation", "H5 token without payload refused");
  const moved = { ...s, rooms: [{ ...s.rooms[0], floorPos: { x: 5, y: 5 } }] };
  eq(migrateRoom(moved, "r", { decisions, confirm: { token: r.token, payload: { record: r.record, preview: r.preview } }, now: NOW }).error, "stale-confirmation", "H5 moved room refused");
  const okr = confirm(s, "r", decisions, r);
  ok(okr.status === "ok" && stable({ ...okr.record, migratedAt: "" }) === stable(r.record) && stable(okr.preview) === stable(r.preview), "H5 ok returns exactly the confirmed payload");
}
{
  // M1: the app rounds to 1/10 000", the new geometry is exact
  const s = survey0(room0({ length: "120.00004" }));
  const x = ready(s, "r");
  ok(near(Math.max(...x.r.record.geo.walls.map(w => w.b.x)), 120.00004, 1e-9), "M1 exact length kept");
  ok(near(x.r.preview.items.find(i => i.ref.kind === "shape").old.shape.sketch[1].x, 120.00004, 1e-9), "M1 old view at the stored length (rounding below the tolerance)");
}
{
  // M2: floor layout
  const s = survey0(room0({ id: "a" }), room0({ id: "b", floorPos: { x: 500, y: 0 } }), room0({ id: "c" }), room0({ id: "d", floorPos: {} }), room0({ id: "e" }));
  const st = surveyStatus(s);
  eq(st.rooms.map(r => r.floor), ["row", "saved", "row", "damaged", "damaged"], "M2 statuses (damaged place breaks the row after it)");
  ok(!st.floorOk, "M2 plan not fully correct");
  for (const id of ["a", "b", "c", "d", "e"]) { const x = ready(s, id); clean(s, s.rooms.findIndex(r => r.id === id), x.r, `M2 ${id}`); }
  ok(ready(s, "d").r.record.coverage.complete, "M2 damaged place does not block the room's geometry");
  // a row-placed room moves when a room is inserted before it (b's saved place does not move the row after it)
  const s2 = survey0(room0({ id: "a" }), room0({ id: "c" })), re = { ...s2, rooms: [room0({ id: "z", length: "200" }), ...s2.rooms] };
  const xc = ready(s2, "c"), done = confirm(s2, "c", xc.decisions, xc.r).survey;
  eq(surveyStatus({ ...done, rooms: [room0({ id: "z", length: "200" }), ...done.rooms] }).rooms[2].status, "stale", "M2 insertion before: stale");
  eq(migrateRoom(re, "c", { decisions: xc.decisions, confirm: { token: xc.r.token, payload: { record: xc.r.record, preview: xc.r.preview } }, now: NOW }).error, "stale-confirmation", "M2 stale token after a move");
  const sb = { ...s, rooms: [room0({ id: "z", length: "200" }), ...s.rooms] };
  const xs = ready(s, "c"), ds = confirm(s, "c", xs.decisions, xs.r).survey;
  eq(surveyStatus({ ...ds, rooms: [room0({ id: "z", length: "200" }), ...ds.rooms] }).rooms[3].status, "current", "M2 the row continues after a saved place: unchanged");
  void sb;
  eq(migrateRoom(survey0(room0({ id: "r" }), room0({ id: "r" }), room0({ id: "t" })), "t").status, "ready", "M2 repeated IDs before a unique target");
  ok(ready(survey0(null, room0({ id: "t" })), "t").r.record.floorStatus === "damaged", "M2 unreadable room before: damaged place");
}
{
  // M3: keys, copies, summaries, cursor reset
  const s = survey0(room0({ openings: [{ id: "d", name: "Window", w: "10", h: "20", count: 2, wall: "A" }, { id: "d#1", name: "Window", w: "10", h: "20", count: 1, wall: "C" }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "M3 d#1");
  eq(x.r.record.sources.filter(e => e.ref.kind === "opening").map(e => `${e.ref.occurrence}/${e.ref.copy}`), ["0/0", "0/1", "1/0"], "M3 typed copies");
  const s2 = survey0(room0({ openings: ["x", "x", "x@1"].map((id, i) => ({ id, name: "Window", w: "6", h: "20", count: 1, wall: "ABC"[i] })) }));
  const x2 = ready(s2, "r"); clean(s2, 0, x2.r, "M3 x,x,x@1");
  ok(x2.r.record.geo.openings.some(o => o.id === "x@1") && x2.r.record.sources.find(e => e.ref.occurrence === 2).targets[0].id === "x@1", "M3 saved x@1 keeps its ID");
  const s3 = survey0(room0({ openings: [{ id: "a", name: "Window", w: "1", h: "20", count: 1000, wall: "A" }] }));
  const x3 = ready(s3, "r", { "opening/0/count": "one" }); clean(s3, 0, x3.r, "M3 1000 → one");
  const cs = x3.r.record.sources.filter(e => e.ref.kind === "opening");
  ok(cs.length === 51 && cs[50].range[0] === 50 && cs[50].range[1] === 999 && cs.slice(0, 50).every((e, i) => e.ref.copy === i), "M3 copies 0–49 concrete, 50–999 one disjoint summary");
  const s4 = survey0(room0({ length: "300", openings: [{ id: "big", name: "Window", w: "1", h: "20", count: 1000, wall: "A" }, { id: "t", name: "Window", w: "10", h: "20", count: 1, wall: "A", t: 0.5 }, { id: "after", name: "Window", w: "10", h: "20", count: 1, wall: "A" }] }));
  const x4 = ready(s4, "r", { "opening/0/count": "skip" }); clean(s4, 0, x4.r, "M3 reset after t");
  ok(x4.r.record.sources.find(e => e.ref.occurrence === 2).disposition !== "damaged", "M3 the place after a t-opening is read again");
  for (const count of [2.5, 3.5]) { const sf = survey0(room0({ openings: [{ id: "f", name: "Window", w: "10", h: "20", count, wall: "A" }] })); for (const a of ["drawn", "one", "skip"]) clean(sf, 0, ready(sf, "r", { "opening/0/count": a }).r, `M3 fractional ${count} ${a}`); }
}
{
  // L1: directed comparison (winding), locks, swing / hinge
  const s = survey0(room0({ outline: { pts: [[0, 96], [120, 96], [120, 0], [0, 0]] }, openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wall: "A", t: 0.2, swing: "out", hinge: "right" }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "L1 reversed outline");
  const rec = clone(x.r.record); rec.geo.walls = rec.geo.walls.map(w => ({ ...w, a: w.b, b: w.a })).reverse();
  ok(check(s, 0, rec, null, num, false).includes("walls"), "L1 reversed winding rejected");
}

// ---------------------------------------------------------------------------------------------------------------
// 2b. Round 7: B6-2 (PR #29 openings: old place on the saved geometry) and B6-3 (damaged counts).
{
  const oldOf = (r, occ = 0) => r.preview.items.find(i => i.ref.kind === "opening" && i.ref.occurrence === occ).old;
  // door / window / passage on the rectangle
  for (const [name, sill, z] of [["Door", undefined, [0, 80]], ["Window", 30, [30, 70]], ["Opening", undefined, [0, 80]], ["Passage", undefined, [4, 84]], ["Window", undefined, [96 - 40 - 12, 96 - 12]]]) {
    const h = name === "Window" ? "40" : "80";
    const s = survey0(room0({ openings: [{ id: "d", name, w: "30", h, count: 1, wallId: "A", at: 10, ...(sill !== undefined ? { sill } : {}) }] }));
    const x = ready(s, "r"); clean(s, 0, x.r, `B6-2 ${name} sill ${sill}`);
    const o = oldOf(x.r);
    ok(o.opening && samePt(o.opening.a, { x: 10, y: 0 }) && samePt(o.opening.b, { x: 40, y: 0 }) && near(o.opening.z0, z[0]) && near(o.opening.z1, z[1]), `B6-2 ${name}: old place = the saved one (${JSON.stringify(o)})`);
  }
  // on a stored outline wall (saved IDs), and the owner picks the rectangle: the old place stays on the saved outline
  const out = { outline: { pts: [[0, 0], [120, 0], [120, 50], [70, 50], [70, 96], [0, 96]], ids: ["n", "e1", "s1", "e2", "s2", "w"] }, parts: [{ id: "c", kind: "add", length: "10", depth: "5", wall: "A" }] };
  const so = survey0(room0({ ...out, openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wallId: "s1", at: 10 }] }));
  for (const shape of ["outline", "rectangle"]) {
    const x = ready(so, "r", { "room/shape": shape }); clean(so, 0, x.r, `B6-2 outline wall, ${shape} chosen`);
    const o = oldOf(x.r);
    ok(o.opening && samePt(o.opening.a, { x: 110, y: 50 }) && samePt(o.opening.b, { x: 80, y: 50 }), `B6-2 old place on the saved outline wall s1 (${shape} chosen)`);
    const e = x.r.record.sources.find(e => e.ref.kind === "opening");
    ok(shape === "outline" ? e.disposition !== "skipped" : e.targets.length === 0 || e.disposition !== "migrated", `B6-2 ${shape}: placed only where it lies (${e.disposition})`);
  }
  // an unknown wallId: asked, left out, old view says why — not "unreadable"
  const sz = survey0(room0({ openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wallId: "Q", at: 10 }] }));
  const xz = ready(sz, "r"); clean(sz, 0, xz.r, "B6-2 no such wall");
  eq(oldOf(xz.r), { unavailable: "no-such-wall" }, "B6-2 no such wall: the reason, not place-unreadable");
  const sx = survey0(room0({ openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wallId: "w2", at: 10 }] }));
  clean(sx, 0, ready(sx, "r").r, "B6-2 outline ID on a rectangle room");
  // B6-3: counts JSON / the app cannot carry: damaged, no copies, no range, never 0 / null in place of the value
  for (const count of [Infinity, -Infinity, NaN, "1e309", "-1e309", 2 ** 60, -(2 ** 60), "12345678901234567890", "abc", "2x", true, false, [2], { n: 2 }]) {
    const s = survey0(room0({ openings: [{ id: "d", name: "Door", w: "30", h: "80", count, wall: "A" }, { id: "e", name: "Window", w: "20", h: "30", count: 1, wall: "A" }] }));
    const r0 = migrateRoom(s, "r");
    ok(!(r0.questions ?? []).some(q => q.id === "opening/0/count"), `B6-3 ${String(count)}: not asked`);
    const x = ready(s, "r"); clean(s, 0, x.r, `B6-3 count ${String(count)}`);
    const es = x.r.record.sources.filter(e => e.ref.kind === "opening" && e.ref.occurrence === 0);
    ok(es.length === 1 && es[0].disposition === "damaged" && es[0].reasons[0].code === "count-damaged" && !es[0].range && es[0].targets.length === 0, `B6-3 ${String(count)}: one damaged entry, no range`);
    ok(!x.r.record.coverage.complete, `B6-3 ${String(count)}: not complete`);
    jsonEq({ record: x.r.record, preview: x.r.preview }, undefined, `B6-3 ${String(count)}`);
    const back = roundTrip({ record: x.r.record, preview: x.r.preview });
    eq(migrateRoom(s, "r", { decisions: x.decisions, confirm: { token: x.r.token, payload: back }, now: NOW }).status, "ok", `B6-3 ${String(count)}: confirmed after JSON`);
  }
  // readable odd counts keep their questions
  for (const count of ["2", "2.5", 2.5, 0, "", -1, 1000, " 2", "1e3", "0x10", "-1e3"]) { const s = survey0(room0({ openings: [{ id: "d", name: "Window", w: "10", h: "20", count, wall: "A" }] })); const q = migrateRoom(s, "r").questions?.some(q => q.id === "opening/0/count"); ok(count === "" || count === 0 ? q !== undefined : q === true, `B6-3 readable count ${JSON.stringify(count)} still asked`); clean(s, 0, ready(s, "r").r, `B6-3 readable ${JSON.stringify(count)}`); }
}

// ---------------------------------------------------------------------------------------------------------------
// 2c. Round 8: B7-1 (wall IDs), B7-2 (questions after a skip), B7-3 (numeric range), B7-4 (numeric fields as the views
//     read them) — goldens and a matrix of boundary / damaged values per numeric field.
const fieldCover = {};                                       // field → outcome → count (printed in §8)
// sizes: the old views' parseInches grammar (shared units module), positive and within 12 000"
const sizeVal = x => { const v = typeof x === "string" ? parseLength(x) : typeof x === "number" && Number.isFinite(x) ? parseLength(String(x)) : null; return v !== null && Number.isFinite(v) && v > 0 && v <= 12000 ? v : null; };
function matrixRun(label, room, picks = [first, q => q.options[q.options.length - 1]]) {
  const s = survey0(room);
  for (const pick of picks) {
    const { r, decisions } = drive(s, "r", pick);
    jsonEq(r.status === "ready" ? { record: r.record, preview: r.preview } : r, undefined, label);
    ok(!(r.status === "incomplete" && r.reasons.includes("numeric-overflow")), `${label}: never caught only by the safety net`);
    let out = r.status;
    if (r.status === "ready") {
      matrixChecks++;
      eq(check(s, 0, r.record, r.preview, sizeVal, false), [], label);
      const back = roundTrip({ record: r.record, preview: r.preview });
      eq(migrateRoom(s, "r", { decisions, confirm: { token: r.token, payload: back }, now: NOW }).status, "ok", `${label}: confirmed after JSON`);
      const worst = r.record.sources.reduce((w, e) => Math.max(w, ["migrated", "adjusted", "partial", "summarized", "unsupported", "skipped", "damaged"].indexOf(e.disposition)), 0);
      out = `ready/${["migrated", "adjusted", "partial", "summarized", "unsupported", "skipped", "damaged"][worst]}`;
    } else ok(oracle(room, decisions, sizeVal).status === "incomplete", `${label}: incomplete as the oracle`);
    const f = label.split(" = ")[0]; fieldCover[f] ??= {}; hit(fieldCover[f], out);
  }
}
{
  // B7-1: an outline wall saved as "room" (or any other awkward ID) keeps its PR #29 openings on that physical wall
  const box = [[0, 0], [120, 0], [120, 96], [0, 96]];
  for (const id of ["room", "__proto__", "constructor", "toString", "a b/c#1", "ключ", "d", "B", "w3"]) {
    const s = survey0(room0({ outline: { pts: box, ids: [id, "B2", "C2", "D2"] }, openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wallId: id, at: 10 }], walls: [{ id: "B", x1: 20, y1: 50, x2: 60, y2: 50 }] }));
    const r0 = migrateRoom(s, "r");
    ok(!(r0.questions ?? []).some(q => q.id === "opening/0/place"), `B7-1 "${id}": not asked`);
    const x = ready(s, "r"); clean(s, 0, x.r, `B7-1 "${id}"`);
    const o = x.r.record.geo.openings[0], w = x.r.record.geo.walls.find(w => w.id === o?.wallId);
    ok(o && w && samePt(w.a, { x: 0, y: 0 }) && samePt(w.b, { x: 120, y: 0 }) && near(o.offset, 10), `B7-1 "${id}": on the physical first wall at 10" (wall ${w?.id})`);
  }
  // repeated saved IDs: the PR #29 engine gave both edges w<k>; an opening saved on the repeated ID is asked, never guessed
  const dup = survey0(room0({ outline: { pts: box, ids: ["dup", "dup", "C2", "D2"] }, openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wallId: "dup", at: 10 }] }));
  const q = migrateRoom(dup, "r").questions?.find(q => q.id === "opening/0/place");
  eq(q?.options, ["edge-0", "edge-1", "skip"], "B7-1 repeated wall ID asked");
  for (const a of ["edge-0", "edge-1", "skip"]) {
    const x = ready(dup, "r", { "opening/0/place": a }); clean(dup, 0, x.r, `B7-1 repeated ID ${a}`);
    const it = x.r.preview.items.find(i => i.ref.kind === "opening");
    if (a === "edge-1") ok(samePt(it.old.opening.a, { x: 120, y: 10 }) && x.r.record.sources.find(e => e.ref.kind === "opening").reasons.some(r => r.code === "wall-chosen"), "B7-1 edge-1: the chosen place, with the reason");
    if (a === "skip") ok(it.disposition === "skipped" && it.reasons.some(r => r.code === "ambiguous-wall") && it.old.unavailable === "ambiguous-wall", "B7-1 skip: left out, the reason shown");
  }
  // fallback IDs colliding with saved ones: ["w1", "", …] — the PR #29 engine named edge 1 "w2"
  const fb = survey0(room0({ outline: { pts: box, ids: ["w1", "", "C2", "D2"] }, openings: [{ id: "d", name: "Door", w: "30", h: "40", count: 1, wallId: "w2", at: 10, sill: 30 }] }));
  const xf = ready(fb, "r"); clean(fb, 0, xf.r, "B7-1 fallback IDs");
  ok(samePt(xf.r.preview.items.find(i => i.ref.kind === "opening").old.opening.a, { x: 120, y: 10 }), "B7-1 w2 = the second edge");
}
{
  // B7-2: after a skip nothing more is asked about that element; its copies and the reason stay listed
  for (const [count, extra] of [["2", {}], [1000, {}], [2.5, { w: "", h: "abc", sill: 500 }], ["1e3", { name: "Thing" }]]) {
    const o = { id: "b", name: "Window", w: "20", h: "30", count, ...extra };
    const s = survey0(room0({ openings: [{ id: "a", name: "Door", w: "30", h: "80", count: 1, wall: "A" }, o] }));
    const r = migrateRoom(s, "r", { decisions: { "opening/1/wall": "skip" } });
    ok(r.status === "ready" || !r.questions.some(q => q.id.startsWith("opening/1/")), `B7-2 count ${count}: nothing more asked (${r.questions?.map(q => q.id)})`);
    const x = ready(s, "r", { "opening/1/wall": "skip" }); clean(s, 0, x.r, `B7-2 count ${count}`);
    const es = x.r.record.sources.filter(e => e.ref.kind === "opening" && e.ref.occurrence === 1);
    ok(es.length >= 1 && es.every(e => e.disposition === "skipped" && e.reasons.some(r => r.code === "opening-skipped")), `B7-2 count ${count}: every copy listed as skipped (${es.length})`);
  }
}
{
  // B7-3 / B7-4 matrix: every numeric field the migration reads, with boundary and damaged values
  const V = [40, "40", " 2", "1e3", "1e309", "-1e309", "", null, true, false, NaN, Infinity, -Infinity, -5, 2.5, 0, 12000, 12000.5, -12000, 1e308, -1e308, 2 ** 60, "abc", [2]];
  const R = (extra) => room0(extra);
  const fields = {
    "room.length": v => R({ length: v }), "room.width": v => R({ width: v }), "room.height": v => R({ height: v }),
    "opening.w": v => R({ openings: [{ id: "o", name: "Window", w: v, h: "30", count: 1, wall: "A" }] }),
    "opening.h": v => R({ openings: [{ id: "o", name: "Window", w: "20", h: v, count: 1, wall: "A" }] }),
    "opening.sill": v => R({ openings: [{ id: "o", name: "Window", w: "20", h: "30", count: 1, wall: "A", sill: v }] }),
    "opening.t": v => R({ openings: [{ id: "o", name: "Window", w: "20", h: "30", count: 1, wall: "A", t: v }, { id: "p", name: "Window", w: "20", h: "30", count: 1, wall: "A" }] }),
    "opening.count": v => R({ openings: [{ id: "o", name: "Window", w: "10", h: "30", count: v, wall: "A" }, { id: "p", name: "Door", w: "20", h: "80", count: 1, wall: "A" }] }),
    "opening.at (PR #29)": v => R({ openings: [{ id: "o", name: "Window", w: "20", h: "30", count: 1, wallId: "A", at: v }] }),
    "opening.sill (PR #29)": v => R({ openings: [{ id: "o", name: "Window", w: "20", h: "30", count: 1, wallId: "B", at: 10, sill: v }] }),
    "part.length": v => R({ parts: [{ id: "n", kind: "add", length: v, depth: "10", wall: "A" }] }),
    "part.depth": v => R({ parts: [{ id: "c", kind: "cut", length: "20", depth: v, wall: "AB" }] }),
    "outline.x": v => R({ outline: { pts: [[0, 0], [v, 0], [120, 96], [0, 96]] } }),
    "outline.offset": v => (typeof v === "number" && Number.isFinite(v) ? R({ outline: { pts: [[v, 0], [v + 120, 0], [v + 120, 96], [v, 96]] } }) : R({ outline: { pts: [[0, 0], [120, 0], [120, 96], [0, v]] } })),
    "partition.x1": v => R({ walls: [{ id: "p", x1: v, y1: 50, x2: 90, y2: 50 }] }),
    "partition.th": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, th: v }] }),
    "partition.h": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, h: v }] }),
    "partition.float": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, h: 40, float: v }] }),
    "partition.door.at": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, door: { at: v, w: 20, h: 70 } }] }),
    "partition.door.w": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, door: { at: 5, w: v, h: 70 } }] }),
    "partition.door.h": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, door: { at: 5, w: 20, h: v } }] }),
    "partition.niche.at": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, niche: { at: v, w: 10, h: 20, y: 10 } }] }),
    "partition.niche.y": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, niche: { at: 5, w: 10, h: 20, y: v } }] }),
    "partition.niche.side": v => R({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, niche: { at: 5, w: 10, h: 20, y: 10, side: v } }] }),
  };
  for (const [f, mk] of Object.entries(fields)) for (const v of V) matrixRun(`${f} = ${typeof v === "string" ? JSON.stringify(v) : Array.isArray(v) ? "[2]" : String(v)}`, mk(v));
  // the B7-4 regressions, stated directly
  const ph = ready(survey0(room0({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, h: "40" }] })), "r").r;
  ok(ph.record.geo.partitions[0].height === 40 && ph.preview.items.find(i => i.ref.kind === "partition" && !i.ref.sub).old.partition.h3d === 40, "B7-4 h \"40\": 40\" in the record and the old view, no question");
  const pc = ready(survey0(room0({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, h: "1e3" }] })), "r", { "partition/0/height": "as-drawn" }).r;
  ok(pc.record.geo.partitions[0].height === 96, "B7-4 h \"1e3\" as drawn: 96\" (the ceiling), as the 3D view");
  const pt = ready(survey0(room0({ walls: [{ id: "p", x1: 10, y1: 50, x2: 90, y2: 50, th: "6", h: 40, float: "6" }] })), "r").r;
  ok(pt.record.geo.partitions[0].thickness === 6 && pt.record.geo.partitions[0].float === 6, "B7-4 th \"6\", float \"6\": read as numbers");
  const c2 = ready(survey0(room0({ openings: [{ id: "o", name: "Window", w: "10", h: "30", count: " 2", wall: "A" }] })), "r", { "opening/0/count": "drawn" }).r;
  ok(c2.record.geo.openings.length === 2 && c2.record.sources.every(e => e.disposition !== "damaged"), "B7-4 count \" 2\": two copies, as the sketch draws");
  // B7-3: the Codex example
  const big = survey0(room0({ outline: { pts: [[-1e308, 0], [1e308, 0], [1e308, 1e308], [-1e308, 1e308]] } }));
  const xb = drive(big, "r", first).r;
  ok(xb.status === "ready" && xb.record.sources.find(e => e.ref.kind === "shape").reasons.some(r => r.code === "outline-out-of-range"), "B7-3 ±1e308 outline: reported, the rectangle kept");
  ok(!(migrateRoom(big, "r").questions ?? []).find(q => q.id === "room/shape")?.options.includes("outline"), "B7-3 the outline is not offered");
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Preview defects P-1…P-11.
{
  const s = survey0(room0({ parts: [{ id: "n", kind: "add", length: "20", depth: "10", wall: "A", pos: "middle" }, { id: "n:x", kind: "add", length: "20", depth: "10", wall: "C", pos: "start" }],
    openings: [{ id: "A", name: "Door", w: "30", h: "80", count: 1, wall: "Z" }, { id: "n", name: "Door", w: "20", h: "80", count: 1, wall: "B", t: 0.5 }],
    walls: [{ id: "n", x1: 10, y1: 50, x2: 100, y2: 50, th: 6, h: 42, door: { at: 5, w: 20, h: 40 }, access: 1 }] }));
  const x = ready(s, "r"); clean(s, 0, x.r, "P-1…P-9 combined");
  const part0 = x.r.preview.items.find(i => i.ref.kind === "part" && i.ref.occurrence === 0);
  ok(part0.new.length === 3 && part0.old.part.pts.length === 4, "P-1 / P-3 niche n: its 3 walls, 4 old points (not n:x's)");
  ok(!x.r.preview.items.find(i => i.ref.kind === "shape").reasons.some(r => /wall the app/.test(r.text)), "P-6 the wall-Z opening's reason is not on the shape");
  ok(x.r.preview.items.find(i => i.ref.kind === "part" && i.ref.occurrence === 0).reasons.every(r => !/hatch|thickness/.test(r.text)), "P-7 partition notes not on the part");
  const shape = x.r.preview.items.find(i => i.ref.kind === "shape");
  ok(shape.old.shape.sketch.length > 4 && shape.old.shape.floorPlan.length === 4, "P-8 both old views shown");
  ok(x.r.preview.items.find(i => i.ref.kind === "partition" && !i.ref.sub).old.partition.th2d === 6, "P-9 old partition with thickness");
  ok(x.r.preview.items.some(i => i.ref.sub === "access" && i.disposition === "unsupported"), "P-11 attribute listed");
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Record life and multi-room plans.
{
  const original = room0({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }] });
  const s = deepFreeze(survey0(original, room0({ id: "r2" })));
  const before = stable(s), { r, decisions } = ready(s, "r");
  ok(stable(s) === before, "ready changes nothing");
  const done = confirm(s, "r", decisions, r);
  ok(done.status === "ok" && done.survey.rooms[1] === s.rooms[1], "ok: other rooms untouched");
  const again = migrateRoom(done.survey, "r");
  ok(again.status === "unchanged" && again.survey === done.survey, "repeat: same object");
  const rb = rollbackRoom(done.survey, "r");
  ok(rb.status === "ok" && JSON.stringify(rb.survey) === JSON.stringify(s), "rollback exact");
  const edited = { ...done.survey, rooms: [{ ...done.survey.rooms[0], length: "130" }, done.survey.rooms[1]] };
  eq(surveyStatus(edited).rooms.map(x => x.status), ["stale", "none"], "stale after a legacy edit");
  const g = done.survey.rooms[0].geo, changedGeo = { ...done.survey, rooms: [{ ...done.survey.rooms[0], geo: { ...g, geo: { ...g.geo, height: 100 } } }, done.survey.rooms[1]] };
  eq(migrateRoom(changedGeo, "r").error, "edited-after-migration", "edited: no re-migration");
  eq(rollbackRoom(changedGeo, "r").error, "edited-after-migration", "edited: no rollback");
  eq(surveyStatus({ ...done.survey, rooms: [{ ...done.survey.rooms[0], geo: { ...g, migrator: MIGRATOR - 1 } }, done.survey.rooms[1]] }).rooms[0].status, "outdated", "outdated");
  const back = JSON.parse(JSON.stringify(done.survey));
  ok(surveyStatus(back).rooms[0].status === "current" && migrateRoom(back, "r").status === "unchanged", "JSON round trip: current");
}
{
  const s = survey0(room0({ id: "a" }), room0({ id: "b", length: "150" }), room0({ id: "c", floorPos: { x: 500, y: 0 } }), room0({ id: "d" }));
  const run = ids => { let cur = s; for (const id of ids) { const { r, decisions } = ready(cur, id); cur = confirm(cur, id, decisions, r).survey; } return cur; };
  const ab = run(["a", "b", "c", "d"]), ba = run(["d", "c", "b", "a"]);
  for (const id of ["a", "b", "c", "d"]) eq(stable(ab.rooms.find(r => r.id === id).geo), stable(ba.rooms.find(r => r.id === id).geo), `order does not matter (${id})`);
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Limits, damaged data, identifiers.
{
  const many = k => Array.from({ length: k }, (_, i) => ({ id: `o${i}`, name: "Window", w: "1", h: "1", count: 1, wall: "A" }));
  eq(migrateRoom(survey0(room0({ openings: many(LIMITS.openings + 1) })), "r"), { status: "incomplete", reasons: ["too-many-openings"] }, "limit: openings");
  const big = Array.from({ length: 200000 }, (_, i) => [i % 120, Math.floor(i / 120) % 96]);
  const t0 = Date.now();
  ok(ready(survey0(room0({ id: "big", outline: { pts: big } }), room0({ id: "r" })), "r").r.status === "ready" && Date.now() - t0 < 5000, "huge outline elsewhere: no throw, quick");
  for (const bad of [{ length: "abc" }, { width: NaN }, { length: "1e9" }]) eq(migrateRoom(survey0(room0(bad)), "r").status, "incomplete", `damaged ${JSON.stringify(bad)}`);
  const PROTO = ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty", "room", "a:b#1@2'/ x", "ключ"];
  const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort().join();
  const s = survey0(room0({ length: "400", openings: PROTO.map((id, i) => ({ id, name: "Window", w: "6", h: "20", count: 1, wall: "B", t: i / 9 })),
    walls: PROTO.map((id, i) => ({ id, x1: 10 + i * 30, y1: 20, x2: 10 + i * 30, y2: 70 })), parts: PROTO.slice(0, 2).map((id, i) => ({ id, kind: "add", length: "10", depth: "5", wall: "D", pos: i ? "start" : "end" })) }));
  const x = ready(s, "r"); clean(s, 0, x.r, "IDs that are prototype names / special characters");
  ok(Object.getOwnPropertyNames(Object.prototype).sort().join() === protoBefore, "Object.prototype unchanged");
  const done = confirm(s, "r", x.decisions, x.r), back = JSON.parse(JSON.stringify(done.survey));
  ok(migrateRoom(back, "r").status === "unchanged" && JSON.stringify(rollbackRoom(back, "r").survey) === JSON.stringify(s), "JSON round trip with those IDs");
  const unk = survey0(room0({ parts: [{ id: "p", kind: "unexpected", length: "20", depth: "10", wall: "A" }, null, { kind: "add", length: "", depth: "5", wall: "B" }] }));
  const xu = ready(unk, "r"); clean(unk, 0, xu.r, "unknown / damaged parts");
  ok(xu.r.record.geo.walls.length === 4 && !xu.r.record.coverage.complete, "never turned into geometry");
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Seeded random surveys: every room through the check; every ready room confirmed, repeated and rolled back.
const rs = { rooms: 0, ready: 0, incomplete: 0, refused: 0, confirmed: 0, answers: 0, storedRoundTrip: 0, inputNotJson: 0, questionsJson: 0 };
const samples = [];
{
  const G = generator(20261213);
  while (rs.rooms < 5000) {
    const s = deepFreeze(G.survey()), before = stable(s), val = G.val;
    for (const [idx, room] of s.rooms.entries()) {
      rs.rooms++;
      if (!room || typeof room.id !== "string" || !room.id || s.rooms.filter(r => r?.id === room.id).length > 1) { const ref = migrateRoom(s, room?.id); ok(ref.status === "invalid", "no / repeated room ID refused"); jsonEq(ref, undefined, "refused result"); hit(outcome, `refused: ${ref.error}`); rs.refused++; continue; }
      const choose = q => (G.chance(0.6) ? q.options[0] : G.pick(q.options));
      const first0 = migrateRoom(s, room.id);
      if (first0.status === "needs-decision") { jsonEq(first0, undefined, "needs-decision result"); rs.questionsJson++; }
      const { r, decisions } = drive(s, room.id, choose);
      rs.answers += Object.keys(decisions).length;
      ok(stable(s) === before, "never changes its input");
      if (r.status === "incomplete") {
        rs.incomplete++; hit(outcome, `incomplete: ${r.reasons.join("+")}`);
        const ex = oracle(room, decisions, val); ok(ex.status === "incomplete" || r.reasons.some(x => /too-many/.test(x)), `incomplete agrees with the oracle (${r.reasons} / ${ex.status})`);
        jsonEq(r, undefined, "incomplete result"); continue;
      }
      assert.equal(r.status, "ready", JSON.stringify(r).slice(0, 300));
      rs.ready++;
      const v = check(s, idx, r.record, r.preview, val);
      if (v.length) assert.fail(`room ${room.id}: ${v.slice(0, 8).join(", ")}\n${JSON.stringify(room)}\n${JSON.stringify(r.record.decisions)}`);
      n++;
      const dmg = r.record.sources.some(e => e.disposition === "damaged");
      hit(outcome, r.record.coverage.complete ? "ready: complete" : dmg ? "ready: not complete, with damaged data" : "ready: not complete");
      if (r.record.floorStatus === "damaged") hit(outcome, "ready: damaged floor place");
      if (r.record.sources.some(e => e.reasons.some(x => x.code === "count-damaged"))) hit(outcome, "ready: damaged count");
      if (r.record.sources.some(e => e.ref.kind === "opening" && typeof room.openings?.[e.ref.occurrence]?.wallId === "string")) hit(outcome, "ready: PR #29 opening");
      // B6-3: the reviewed payload goes through JSON, as it would to the screen and back; the deserialized one confirms
      const payload = { record: r.record, preview: r.preview };
      jsonEq(payload, undefined, "payload");
      const back = roundTrip(payload);
      const done = migrateRoom(s, room.id, { decisions, confirm: { token: r.token, payload: back }, now: NOW });
      ok(done.status === "ok", `confirmed with the deserialized payload (${done.error ?? ""})`);
      eq(asJson(done.preview), back.preview, "ok preview = the reviewed preview");
      eq(asJson({ ...done.record, migratedAt: undefined }), asJson({ ...back.record, migratedAt: undefined }), "ok record = the reviewed record");
      rs.confirmed++;
      ok(done.survey.rooms.every((x, i) => i === idx || x === s.rooms[i]), "other rooms untouched");
      const again = migrateRoom(done.survey, room.id);
      ok(again.status === "unchanged" && again.survey === done.survey, "idempotent");
      ok(stable(rollbackRoom(done.survey, room.id).survey) === before, "rollback exact");
      // the stored survey read back from JSON: still current, unchanged, and rolled back to the stored original
      if (jsonIssues(s).length === 0) {
        const stored = roundTrip(done.survey);
        eq(jsonIssues(done.survey.rooms[idx].geo), [], "stored record JSON-safe");
        eq(surveyStatus(stored).rooms[idx].status, "current", "read back: current");
        ok(migrateRoom(stored, room.id).status === "unchanged", "read back: unchanged");
        eq(rollbackRoom(stored, room.id).survey, roundTrip(s), "read back: rollback to the stored original");
        rs.storedRoundTrip++;
      } else {
        // the input itself is not JSON (NaN, Infinity in the old fields): storage would have turned it into JSON first —
        // migrate that stored form end to end and read it back
        rs.inputNotJson++;
        const sj = roundTrip(s), ix = sj.rooms.findIndex(x => x?.id === room.id);
        const dj = drive(sj, room.id, q => q.options[0]);
        if (dj.r.status === "ready") {
          eq(check(sj, ix, dj.r.record, dj.r.preview, val, false), [], "stored form: full check");
          const bj = roundTrip({ record: dj.r.record, preview: dj.r.preview });
          const dn = migrateRoom(sj, room.id, { decisions: dj.decisions, confirm: { token: dj.r.token, payload: bj }, now: NOW });
          ok(dn.status === "ok", "stored form: confirmed after JSON");
          const stored = roundTrip(dn.survey);
          ok(surveyStatus(stored).rooms[ix].status === "current" && migrateRoom(stored, room.id).status === "unchanged", "stored form: read back current");
          eq(rollbackRoom(stored, room.id).survey, sj, "stored form: rollback");
          rs.storedRoundTrip++;
        } else jsonEq(dj.r, undefined, "stored form: incomplete result");
      }
      if (samples.length < 400) samples.push({ s, idx, r, val });
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Coupled mutants: record, mapping, coverage and preview changed together must still fail.
{
  const swapTargets = (a, b, x) => { [a.targets, b.targets] = [b.targets, a.targets]; const ia = x.preview.items.find(i => rk(i.ref) === rk(a.ref)), ib = x.preview.items.find(i => rk(i.ref) === rk(b.ref)); [ia.new, ib.new] = [ib.new, ia.new]; };
  const mutants = {
    "two sources swapped (record + preview)": x => { const ps = x.record.sources.filter(e => e.targets.length && (e.ref.kind === "opening" || (e.ref.kind === "partition" && !e.ref.sub))); for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) { if (ps[i].ref.kind !== ps[j].ref.kind) continue; swapTargets(ps[i], ps[j], x); return true; } return false; },
    "copies swapped": x => { const cs = x.record.sources.filter(e => e.ref.kind === "opening" && e.ref.copy !== undefined && e.targets.length); for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) if (cs[i].ref.occurrence === cs[j].ref.occurrence) { swapTargets(cs[i], cs[j], x); return true; } return false; },
    "shared-wall span given to the wrong source": x => { const pr = x.record.provenance.find(p => p.spans.some(s => s.ref.kind === "part")); if (!pr) return false; const s = pr.spans.find(s => s.ref.kind === "part"); s.ref = { kind: "shape", occurrence: 0, sub: "A" }; x.preview.walls = x.record.provenance; return true; },
    "span dropped while the wall stays claimed": x => { const pr = x.record.provenance.find(p => p.spans.length > 1); if (!pr) return false; const [a, b] = pr.spans; pr.spans = [{ ...a, to: b.to }, ...pr.spans.slice(2)]; x.preview.walls = x.record.provenance; return true; },
    "another clipping run": x => { const e = x.record.sources.find(e => e.reasons.some(r => r.code === "clipped") && e.targets.length); if (!e) return false; const p = x.record.geo.partitions.find(q => q.id === e.targets[0].id); p.a = { x: p.a.x + 1, y: p.a.y }; x.preview.geo = x.record.geo; return true; },
    "skipped element marked migrated everywhere": x => { const e = x.record.sources.find(e => e.disposition === "skipped"); if (!e) return false; e.disposition = "migrated"; e.reasons = []; const it = x.preview.items.find(i => rk(i.ref) === rk(e.ref)); it.disposition = "migrated"; it.reasons = []; x.record.coverage.complete = x.record.sources.every(s => s.disposition === "migrated" || s.disposition === "adjusted"); x.preview.complete = x.record.coverage.complete; return true; },
    "unsupported element dropped from both outputs": x => { const i = x.record.sources.findIndex(e => e.disposition === "unsupported"); if (i < 0) return false; const k = rk(x.record.sources[i].ref); x.record.sources.splice(i, 1); x.preview.items = x.preview.items.filter(it => rk(it.ref) !== k); return true; },
    "reason attached to another subject": x => { const a = x.record.sources.find(e => e.reasons.length), b = x.record.sources.find(e => e !== a && e.ref.kind !== a?.ref.kind); if (!a || !b) return false; b.reasons = [...b.reasons, a.reasons[0]]; x.preview.items.find(i => rk(i.ref) === rk(b.ref)).reasons = b.reasons; return true; },
    "opening moved 1\" (record + preview)": x => { const o = x.record.geo.openings[0]; if (!o) return false; o.offset += 1; x.preview.geo = x.record.geo; return true; },
    "old geometry shifted": x => { const it = x.preview.items.find(i => i.old?.opening); if (!it) return false; it.old.opening.a = { x: it.old.opening.a.x + 1, y: it.old.opening.a.y }; return true; },
    "complete although something is lost": x => { if (x.record.coverage.complete) return false; x.record.coverage.complete = true; x.preview.complete = true; return true; },
    "floor place off": x => { x.record.floor.x += 1; x.preview.floor = x.record.floor; return true; },
  };
  for (const [name, m] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    for (const smp of samples) {
      const x = { record: clone(smp.r.record), preview: clone(smp.r.preview) };
      if (!m(x)) continue;
      tried++;
      if (check(smp.s, smp.idx, x.record, x.preview, smp.val, false).length) caught++;
    }
    stats.mut[name] = `${caught}/${tried}`;
    ok(tried > 0, `mutant "${name}" applicable`);
    ok(caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Coverage report (counts, not just a total).
const fmt = o => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`geo stage B: ${rs.rooms} random rooms (${rs.ready} ready and confirmed, ${rs.incomplete} incomplete, ${rs.refused} refused), ${rs.answers} answers`);
console.log(`geo stage B: outcomes — ${Object.entries(outcome).sort().map(([k, v]) => `${k} ${v}`).join("; ")}`);
console.log(`geo stage B: JSON — ${rs.confirmed} payloads confirmed after a round trip, ${rs.storedRoundTrip} stored surveys read back (${rs.inputNotJson} inputs not JSON themselves), ${rs.questionsJson} question lists`);
console.log(`geo stage B: numeric fields (field: outcome × count over both answer strategies) —\n${Object.entries(fieldCover).map(([f, o]) => `  ${f}: ${Object.entries(o).sort().map(([k, v]) => `${k} ${v}`).join(", ")}`).join("\n")}`);
console.log(`geo stage B: rooms through the full check — ${rs.ready} random + ${goldenChecks} golden + ${matrixChecks} numeric-matrix = ${rs.ready + goldenChecks + matrixChecks} (invariant counts above: random + golden)`);
console.log(`geo stage B: invariants checked — ${fmt(stats.inv)}`);
console.log(`geo stage B: dispositions — ${fmt(stats.disp)}`);
console.log(`geo stage B: kinds — ${fmt(stats.kind)}`);
console.log(`geo stage B: mutants — ${fmt(stats.mut)}`);
console.log(`geo stage B: ${n} checks passed`);
