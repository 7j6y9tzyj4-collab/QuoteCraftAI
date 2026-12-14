// QuoteMaister Geometry Engine v2 — Stage C3a tests: partition geometry (owner, 13 December 2026; plan: issue #36,
// decisions Q1–Q8). Every expected number and status comes from the independent oracle
// (tests/unit/geo/partitionOracle.mjs: walking along the wall instead of intersecting lines, exact orientation tests
// instead of clipped areas, convex hulls instead of clipping, its own reading of the record) or is worked out by hand.
//   1. hand goldens   2. boundaries (angle, on-wall distance, float, gaps, vertical touch)   3. statuses from the record
//   4. random canonical rooms (≥ 5000)   5. every ready migrated room with partitions   6. fuzz   7. mutants   8. report
import assert from "node:assert/strict";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { validate } from "../../lib/geo/check.ts";
import { migrateRoom } from "../../lib/geo/migrate/migrate.ts";
import { generator, rng } from "./geo/legacyGen.mjs";
import { Q, ABS, close, unionArea, coverageEffects, outOfRange } from "./geo/measureOracle.mjs";
import { partitionOracle, junctionOracle, partitionCoverage } from "./geo/partitionOracle.mjs";
import { resolveOracle, certOf } from "./geo/junctionOracle.mjs";

let n = 0;
const T0 = Date.now(), lap = l => { if (process.env.C3A_TIME) console.error(`${l}: ${((Date.now() - T0) / 1000).toFixed(1)}s`); };
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const NOW = "2026-12-13T15:00:00Z";
const cover = { status: {}, reason: {}, rooms: {}, junction: {}, problem: {}, mutants: {}, boundary: [], ends: {} };
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };
const roundTrip = x => JSON.parse(JSON.stringify(x));
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
function jsonIssues(x, path = "$", out = []) {
  if (typeof x === "number") { if (!Number.isFinite(x)) out.push(`${path}=${x}`); }
  else if (Array.isArray(x)) x.forEach((v, i) => (v === undefined ? out.push(`${path}[${i}]`) : jsonIssues(v, `${path}[${i}]`, out)));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (v !== undefined) jsonIssues(v, `${path}.${k}`, out);
  return out;
}
const room = (pts, parts = [], H = 96, openings = []) => ({ version: 2, height: H, walls: pts.map((a, i) => ({ id: `w${i}`, a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })), openings, partitions: parts });
const R = [[0, 0], [120, 0], [120, 96], [0, 96]];
const part = (id, a, b, thickness = 4, extra = {}) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...extra });
const worst = (...s) => (s.includes("unavailable") ? "unavailable" : s.includes("provisional") ? "provisional" : "exact");
const PCODE = { "end-corner": "partition-end-corner", mitre: "partition-mitre", outside: "partition-outside", float: "partition-float", height: "partition-height", door: "partition-door" };

// ---- the full C3a check against the oracle -------------------------------------------------------------------------
const qv = (v, q, label, x, st) => {
  if (q.status !== st) v.push(`${label}: status ${q.status} ≠ ${st}`);
  if (q.status === "unavailable" ? q.value !== null : typeof q.value !== "number") v.push(`${label}: value with status ${q.status}`);
  if (q.status !== "exact" && !q.reasons.length) v.push(`${label}: no reason`);
  if (q.status === "exact" && q.reasons.length) v.push(`${label}: exact with reasons`);
  if (q.value !== null && x !== null && x !== undefined && !close(q.value, x instanceof Q ? x : Q.of(x), ABS.area)) v.push(`${label}: ${q.value} ≠ ${x instanceof Q ? x.num() : x}`);
};
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
/** The oracle's partitions and junction table for one room (cached per room object: mutants re-check the same room). */
const ORACLE = new WeakMap();
function oracleOf(geo, ctx = {}) {
  const cert = certOf(geo, ctx), ck = JSON.stringify(cert), bag = ORACLE.get(geo) ?? new Map();
  ORACLE.set(geo, bag);
  if (bag.has(ck)) return bag.get(ck);
  const O = geo.partitions.map(p => partitionOracle(geo, p)), J = O.map(() => new Map());
  for (let i = 0; i < O.length; i++) for (let j = i + 1; j < O.length; j++) {
    if (O[i].problems.length || O[j].problems.length) continue;
    const k = junctionOracle(O[i], O[j]);
    if (k.ambiguous) { hit(cover.junction, "ambiguous (skipped)"); J[i].set(geo.partitions[j].id, null); J[j].set(geo.partitions[i].id, null); continue; }
    J[i].set(geo.partitions[j].id, k); J[j].set(geo.partitions[i].id, k);
  }
  const pairs = [];
  for (let i = 0; i < O.length; i++) for (const [other, k] of J[i]) { const j = geo.partitions.findIndex(x => x.id === other); if (k && i < j) pairs.push({ i, j, kind: k.kind }); }
  const r = { O, J, R: resolveOracle(geo, O, pairs, cert) }; bag.set(ck, r); return r;
}
/** ctx: { base, height, tray, ceilingOff, shape, cov: {per, missing} } — expected dependency statuses. */
function check(m, geo, ctx = {}, note = true) {
  const v = [];
  const base = ctx.base ?? "exact", hgt = ctx.height ?? "exact", tray = ctx.tray ?? "exact", shape = ctx.shape ?? "exact", ceilingOff = !!ctx.ceilingOff;
  const cov = ctx.cov ?? { per: new Map(), missing: false };
  if (m.partitions.length !== geo.partitions.length || m.partitions.some((p, i) => p.id !== geo.partitions[i].id)) return ["partitions: ids / order"];
  const { O, J, R: JR } = oracleOf(geo, ctx);
  const H = geo.height;
  m.partitions.forEach((pm, i) => {
    const p = geo.partitions[i], o = O[i], tag = `partition ${p.id}`;
    const got = [...new Set(pm.reasons.filter(r => r.code in Object.fromEntries(Object.values(PCODE).map(c => [c, 1]))).map(r => r.code))].sort();
    const want = [...new Set(o.problems.map(c => PCODE[c]))].sort();
    if (JSON.stringify(got) !== JSON.stringify(want)) v.push(`${tag}: problems ${got} ≠ ${want}`);
    if (note) for (const c of o.problems) hit(cover.problem, c);
    if (pm.glass !== o.glass) v.push(`${tag}: glass`);
    // ends
    pm.ends.forEach((e, k) => {
      const x = o.ends[k];
      if (e.end !== x.end || e.kind !== x.kind || e.wallId !== x.wallId) v.push(`${tag}: end ${x.end} ${e.kind}/${e.wallId} ≠ ${x.kind}/${x.wallId}`);
      if (!near(e.gap, x.gap, 1e-7)) v.push(`${tag}: end gap ${e.gap} ≠ ${x.gap}`);
      if ((e.angleDeg === null) !== (x.angleDeg === null) || (e.angleDeg !== null && !near(e.angleDeg, x.angleDeg, 1e-7))) v.push(`${tag}: angle ${e.angleDeg} ≠ ${x.angleDeg}`);
      if (note) hit(cover.ends, x.kind);
    });
    const bad = o.problems.length > 0;
    const own = worst(base, cov.per.has(p.id) ? "provisional" : "exact");
    const full = p.height === undefined || p.height >= H - 1e-6;
    const top = bad ? "unavailable" : worst(own, full ? hgt : "exact", full ? tray : "exact");
    const bottom = bad ? "unavailable" : p.float !== undefined ? top : own;
    const area = bad ? "unavailable" : own;
    qv(v, pm.top, `${tag}.top`, bad ? null : o.z1, top);
    qv(v, pm.bottom, `${tag}.bottom`, bad ? null : o.z0, bottom);
    qv(v, pm.footprint.area, `${tag}.area`, bad ? null : o.area, area);
    if (!bad) {
      if (!pm.footprint.corners || pm.footprint.corners.length !== 4) v.push(`${tag}: corners`);
      else pm.footprint.corners.forEach((c, k) => { if (!near(c.x, o.corners[k].x.num(), 1e-9) || !near(c.y, o.corners[k].y.num(), 1e-9)) v.push(`${tag}: corner ${k} (${c.x},${c.y}) ≠ (${o.corners[k].x.num()},${o.corners[k].y.num()})`); });
      // the mitres cancel: area = t × the axis between the wall lines / free ends (= t·ℓ for ends exactly on walls)
      if (!close(pm.footprint.area.value, o.areaTL, ABS.area)) v.push(`${tag}: area ≠ t·ℓ`);
    } else if (pm.footprint.corners !== null) v.push(`${tag}: corners while unmeasurable`);
    if (pm.contacts.length !== (bad ? 0 : o.contacts.length)) v.push(`${tag}: ${pm.contacts.length} contacts ≠ ${o.contacts.length}`);
    else pm.contacts.forEach((c, k) => {
      const x = o.contacts[k];
      if (c.wallId !== x.wallId || c.end !== x.end) v.push(`${tag}: contact ${k} wall/end`);
      if (!near(c.along[0], x.along[0].num()) || !near(c.along[1], x.along[1].num())) v.push(`${tag}: contact ${k} along [${c.along}] ≠ [${x.along.map(q => q.num())}]`);
      if (!near(c.up[0], x.up[0]) || !near(c.up[1], x.up[1])) v.push(`${tag}: contact ${k} up [${c.up}] ≠ [${x.up}]`);
      qv(v, c.area, `${tag}.contact${k}`, x.area, worst(top, shape));
    });
    // touches ceiling
    const tcs = bad || ceilingOff ? "unavailable" : worst(base, own, hgt);
    if (pm.touchesCeiling.status !== tcs) v.push(`${tag}: touchesCeiling ${pm.touchesCeiling.status} ≠ ${tcs}`);
    if (tcs !== "unavailable" && pm.touchesCeiling.value !== (o.z1 >= H - 1e-6)) v.push(`${tag}: touchesCeiling value`);
    if (tcs === "unavailable" && pm.touchesCeiling.value !== null) v.push(`${tag}: touchesCeiling valued while unavailable`);
    // junctions
    for (const [other, k] of J[i]) {
      const e = pm.junctions.find(x => x.with === other);
      if (k === null) continue;
      if (k.kind === "separated" && k.gap > 1) { if (e) v.push(`${tag}: far pair ${other} listed`); continue; }
      if (!e) { v.push(`${tag}: junction with ${other} (${k.kind}) not listed`); continue; }
      if (e.kind !== k.kind) v.push(`${tag}: junction with ${other} ${e.kind} ≠ ${k.kind}`);
      if (!near(e.overlapArea, k.overlapArea, 1e-7)) v.push(`${tag}: overlap with ${other} ${e.overlapArea} ≠ ${k.overlapArea}`);
      if (!near(e.gap, k.gap, 1e-7)) v.push(`${tag}: gap to ${other} ${e.gap} ≠ ${k.gap}`);
      if (note && i < geo.partitions.findIndex(x => x.id === other)) hit(cover.junction, k.kind);
    }
    for (const e of pm.junctions) if (!J[i].has(e.with)) v.push(`${tag}: junction with ${e.with} not expected`);
    // C3a.1: an overlap is unavailable unless its junction is resolved (approved T rule)
    const unresolved = JR.per[i].problems.size > 0;
    const status = worst(top, bottom, area, ...(bad ? [] : o.contacts.map(() => worst(top, shape))), tcs, unresolved ? "unavailable" : "exact");
    if (pm.status !== status) v.push(`${tag}: status ${pm.status} ≠ ${status}`);
    if (note) hit(cover.status, `partition/${pm.status}`);
  });
  // wall contacts: union of the oracle's rectangles; status from base, missing partitions, contacts, blind joints
  m.walls.forEach((w, wi) => {
    const wall = geo.walls[wi], rects = [], sts = [];
    O.forEach((o, i) => { if (o.problems.length) return; for (const c of o.contacts) if (c.wallId === wall.id) { rects.push({ x0: c.along[0], x1: c.along[1], y0: Q.of(c.up[0]), y1: Q.of(c.up[1]) }); const own = worst(base, cov.per.has(geo.partitions[i].id) ? "provisional" : "exact"), full = geo.partitions[i].height === undefined || geo.partitions[i].height >= H - 1e-6; sts.push(worst(own, full ? hgt : "exact", full ? tray : "exact", shape)); } });
    const blind = O.some(o => o.problems.length && o.touchWalls.includes(wall.id));
    const st = worst(base, cov.missing ? "provisional" : "exact", ...sts, blind ? "unavailable" : "exact");
    const nom = rects.reduce((s, r) => s.add(r.x1.sub(r.x0).mul(r.y1.sub(r.y0))), new Q(0n)), uni = unionArea(rects);
    qv(v, w.contacts.union, `${wall.id}.contacts.union`, uni, st);
    qv(v, w.contacts.nominal, `${wall.id}.contacts.nominal`, nom, st);
    qv(v, w.contacts.overlap, `${wall.id}.contacts.overlap`, nom.sub(uni), st);
    if (note) hit(cover.status, `wall.contacts/${st}`);
  });
  if (m.partitionsMissing.status !== worst(base === "unavailable" ? "unavailable" : "exact", cov.missing ? "provisional" : "exact") && base !== "unavailable") v.push(`partitionsMissing ${m.partitionsMissing.status}`);
  for (const [k, q] of Object.entries(m.later)) { const want = k === "partitionSurfaces" ? "planned-c3b2" : "planned-c3c"; if (q.value !== null || q.status !== "unavailable" || q.reasons[0]?.code !== want) v.push(`later ${k} not ${want}`); }
  if (jsonIssues(m).length) v.push(`JSON ${jsonIssues(m).slice(0, 3)}`);
  if (JSON.stringify(roundTrip(m)) !== JSON.stringify(m)) v.push("JSON round trip");
  if (note) for (const p of m.partitions) for (const r of p.reasons) hit(cover.reason, r.code);
  return v;
}
function clean(geo, label, ctx) {
  eq(validate(geo), [], `${label}: valid in Stage A`);
  const frozen = deepFreeze(roundTrip(geo)), m = measureRoom({ geo: frozen });
  eq(check(m, geo, ctx), [], label);
  hit(cover.rooms, "golden");
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Hand goldens (numbers worked out by hand; the oracle confirms them too).
const S2 = Math.SQRT2;
{
  // P2: perpendicular from the bottom wall, square joint
  const m = clean(room(R, [part("p", [60, 0], [60, 48])]), "P2 perpendicular");
  const p = m.partitions[0];
  eq(p.footprint.area.value, 192, "P2: 4 × 48"); eq(p.contacts[0].along, [58, 62], "P2: contact 58…62"); eq(p.contacts[0].area.value, 384, "P2: 4 × 96");
  eq(p.ends.map(e => e.kind), ["wall", "free"], "P2: ends wall / free"); eq(p.ends[0].angleDeg, 90, "P2: 90°");
  eq(m.walls[0].contacts.union.value, 384, "P2: wall w0 contact 384");
  // P6: 45°, ℓ = 40√2, t = 4 → area 160√2; chord 4√2; contact (40 ∓ 2√2)…; area of contact 4√2 × 96
  const m6 = clean(room(R, [part("p", [40, 0], [80, 40])]), "P6 45°");
  const q = m6.partitions[0];
  ok(Math.abs(q.footprint.area.value - 160 * S2) < 1e-9, "P6: area 160√2");
  ok(Math.abs(q.contacts[0].along[1] - q.contacts[0].along[0] - 4 * S2) < 1e-9 && Math.abs((q.contacts[0].along[0] + q.contacts[0].along[1]) / 2 - 40) < 1e-12, "P6: chord 4√2 centred on 40");
  ok(Math.abs(q.contacts[0].area.value - 4 * S2 * 96) < 1e-9, "P6: contact 384√2");
  ok(Math.abs(q.ends[0].angleDeg - 45) < 1e-9, "P6: 45°");
  // the mitred faces: one face starts 2 later, the other 2 earlier along the axis (s = ±(t/2)·cot 45°)
  const c = q.footprint.corners; ok(Math.abs(c[0].y) < 1e-12 && Math.abs(c[3].y) < 1e-12, "P6: both corners of end a on the wall line");
  ok(Math.abs(Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) - (40 * S2 + 2)) < 1e-9 && Math.abs(Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y) - (40 * S2 - 2)) < 1e-9, "P6: faces 40√2 ± 2 (the left face starts 2 earlier)");
  // reversed: same footprint, same contact
  const r6 = clean(room(R, [part("p", [80, 40], [40, 0])]), "P6 reversed");
  ok(Math.abs(r6.partitions[0].footprint.area.value - 160 * S2) < 1e-9 && near(r6.partitions[0].contacts[0].along[0], q.contacts[0].along[0]), "P6 reversed: same area and contact");
  eq(r6.partitions[0].contacts[0].end, "b", "P6 reversed: the contact is at end b");
  // acute 30° and obtuse 150° (mirror): chord t/sin30 = 8 for t = 4
  for (const [lab, b] of [["30°", [10 + 60 * Math.cos(Math.PI / 6), 60 * Math.sin(Math.PI / 6)]], ["150°", [110 - 60 * Math.cos(Math.PI / 6), 60 * Math.sin(Math.PI / 6)]]]) {
    const a = lab === "30°" ? [10, 0] : [110, 0];
    const mm = clean(room(R, [part("p", a, b)]), `oblique ${lab}`), cc = mm.partitions[0].contacts[0];
    ok(Math.abs(cc.along[1] - cc.along[0] - 8) < 1e-9, `${lab}: chord 8`);
    ok(Math.abs(mm.partitions[0].footprint.area.value - 240) < 1e-9, `${lab}: area 4 × 60`);
  }
  // both ends on walls, across the room
  const mb = clean(room(R, [part("p", [60, 0], [60, 96])]), "both ends on walls");
  eq(mb.partitions[0].contacts.map(c => c.wallId), ["w0", "w2"], "both ends: contacts on w0 and w2");
  eq(mb.walls[2].contacts.union.value, 384, "both ends: w2 contact 384");
  // two partitions from the same stretch of wall: the union counts the shared part once
  const two = clean(room(R, [part("p", [60, 0], [60, 40]), part("q", [61, 0], [61, 40], 2, { height: 50 })]), "two contacts on one wall");
  const w0 = two.walls[0].contacts;
  ok(Math.abs(w0.nominal.value - (4 * 96 + 2 * 50)) < 1e-9 && Math.abs(w0.union.value - 4 * 96) < 1e-9 && Math.abs(w0.overlap.value - 100) < 1e-9, "same wall: nominal 484, union 384, overlap 100");
  eq(two.partitions[0].junctions[0].kind, "volume-overlap", "same wall: the two overlap in volume");
  eq(two.partitions[0].status, "unavailable", "volume overlap → unavailable");
  // concave room (with a niche-shaped notch): a partition near the reflex corner; one leaving the room
  const L = [[0, 0], [120, 0], [120, 96], [60, 96], [60, 48], [0, 48]];
  clean(room(L, [part("p", [30, 0], [30, 40])]), "concave room: inside");
  const out = clean(room(L, [part("p", [50, 44], [70, 44], 10)]), "concave room: footprint leaves at the reflex corner");
  ok(out.partitions[0].reasons.some(r => r.code === "partition-outside") && out.partitions[0].penetration > 0, "concave: outside reported with its penetration");
  ok(out.walls[3].contacts.union.status === "unavailable" && out.walls[4].contacts.union.status === "unavailable", "concave: the walls it reaches are unavailable");
  // thickness leaving the room though the axis is inside
  const thick = clean(room(R, [part("p", [2, 10], [2, 60], 6)]), "thickness leaves the room");
  ok(thick.partitions[0].reasons.some(r => r.code === "partition-outside"), "axis inside, footprint outside → outside");
  // found while building C3a: a tolerance in AREA lets a corner poke through by √(tol). Judged by distance instead.
  // a free corner 0.005" through a diagonal wall (area outside ≈ 4e-5 sq in) → outside
  const poke = room([[0, 0], [120, 0], [120, 60], [60, 120], [0, 120]], [part("p", [100, 10], [100, 78.005], 4)]);
  { const m = clean(poke, "corner 0.005\" through a diagonal wall"); ok(m.partitions[0].reasons.some(r => r.code === "partition-outside") && m.partitions[0].depth > 1e-3, "poke: outside, depth reported"); }
  // a corner of one partition driven 0.005" into another (shared area ≈ 2.5e-5 sq in) → volume overlap, not contact
  { const g = room(R, [part("p", [30, 10], [30, 60]), { ...part("q", [40, 30], [33.9, 50], 2) }]); if (!validate(g).length) clean(g, "oblique partition near another"); }
  { const g = room(R, [part("p", [60, 10], [60, 80]), part("q", [61.995, 40], [90, 12], 2)]); const m = clean(g, "a corner 0.005\" inside another partition");
    eq(m.partitions[0].junctions[0].kind, "volume-overlap", "corner dent: volume overlap (not a contact)"); }
  // glass above a bench: horizontal contact, not a volume overlap
  const gb = clean(room(R, [part("bench", [0, 30], [50, 30], 4, { height: 18 }), part("glass", [0, 30], [50, 30], 0.5, { glass: "panel", height: 80, float: 62 })]), "glass above a bench");
  eq(gb.partitions[0].junctions[0].kind, "horizontal-contact", "glass on bench: horizontal contact");
  eq(gb.partitions[1].bottom.value, 18, "glass: bottom 18"); eq(gb.partitions[1].touchesFloor, false, "glass: not on the floor");
  eq(gb.partitions.map(p => p.status), ["exact", "exact"], "glass on bench: both exact");
  ok(Math.abs(gb.walls[3].contacts.union.value - (4 * 18 + 0.5 * 62)) < 1e-9, "glass on bench: wall contact 72 + 31");
  // a slab beside a bench, edge to edge, starting where the bench ends: they meet along a line only
  const lc = clean(room(R, [part("bench", [0, 30], [50, 30], 4, { height: 18 }), part("slab", [0, 34], [50, 34], 4, { height: 40, float: 22 })]), "line contact (edge to edge, one above the other)");
  eq(lc.partitions[0].junctions[0].kind, "line-contact", "edge to edge, vertical touch: line contact");
  // a slab floating above another partition (gap below): separated vertically
  const slab = clean(room(R, [part("low", [0, 30], [50, 30], 4, { height: 30 }), part("slab", [0, 30], [50, 30], 4, { height: 40, float: 4 })]), "slab above a partition");
  eq(slab.partitions[0].junctions[0].kind, "separated", "slab: separated (6\" above)"); ok(Math.abs(slab.partitions[0].junctions[0].verticalGap - 6) < 1e-12, "slab: vertical gap 6");
  // T: a free end butting against another partition's face → vertical contact (reported, measurable)
  const T = clean(room(R, [part("p", [60, 0], [60, 96]), part("q", [0, 48], [58, 48])]), "T junction (butting)");
  eq(T.partitions[1].junctions[0].kind, "vertical-contact", "T: vertical contact"); eq(T.partitions.map(p => p.status), ["exact", "exact"], "T: exact");
  // T drawn to the axis: the solids share 2 × 4 → volume overlap
  const Ta = clean(room(R, [part("p", [60, 0], [60, 96]), part("q", [0, 48], [60, 48])]), "T junction (to the axis)");
  ok(Ta.partitions[1].junctions[0].kind === "volume-overlap" && Math.abs(Ta.partitions[1].junctions[0].overlapArea - 8) < 1e-9, "T to axis: overlap 8");
  // L: two free ends meeting corner to corner → line contact? no: they share an edge segment of length 0 → touching at a point
  const Lj = clean(room(R, [part("p", [30, 20], [30, 60]), part("q", [32, 62], [80, 62])]), "L junction (corner to corner)");
  eq(Lj.partitions[0].junctions[0].kind, "vertical-contact", "L: corners touch → vertical contact (zero area, 0 gap)");
  // X: crossing → volume overlap 16
  const X = clean(room(R, [part("p", [60, 0], [60, 96]), part("q", [0, 48], [120, 48])]), "X junction");
  ok(X.partitions[0].junctions[0].kind === "volume-overlap" && Math.abs(X.partitions[0].junctions[0].overlapArea - 16) < 1e-9, "X: overlap 16");
  // a doorway at the end on the wall: the contact starts above the doorway
  const de = clean(room(R, [part("p", [60, 0], [60, 60], 4, { door: { offset: 0, width: 30, height: 80 } })]), "doorway at the joint");
  eq(de.partitions[0].contacts[0].up, [80, 96], "doorway at the end: contact 80…96"); eq(de.partitions[0].contacts[0].area.value, 64, "doorway at the end: 4 × 16");
  // a doorway reaching into an oblique joint → unavailable
  const dz = clean(room(R, [part("p", [40, 0], [80, 40], 4, { door: { offset: 0, width: 20, height: 80 } })]), "doorway in an oblique joint");
  ok(dz.partitions[0].reasons.some(r => r.code === "partition-door"), "doorway in a mitre zone → unavailable");
  const nz = clean(room(R, [part("p", [40, 0], [80, 40], 4, { niche: { offset: 1, width: 10, height: 20, sill: 30, side: 1 } })]), "niche in an oblique joint");
  ok(nz.partitions[0].reasons.some(r => r.code === "partition-door"), "niche in a mitre zone → unavailable");
  clean(room(R, [part("p", [40, 0], [80, 40], 4, { niche: { offset: 10, width: 10, height: 20, sill: 30, side: 1 } })]), "niche clear of the joint");
  // a doorway in a raised slab
  const ds = clean(room(R, [part("p", [20, 20], [80, 20], 4, { height: 40, float: 4, door: { offset: 10, width: 20, height: 30 } })]), "doorway in a raised slab");
  ok(ds.partitions[0].reasons.some(r => r.code === "partition-door"), "doorway from the floor in a slab → unavailable");
  // an end at a room corner
  const co = clean(room(R, [part("p", [0, 0], [50, 50])]), "end at a corner");
  ok(co.partitions[0].reasons.some(r => r.code === "partition-end-corner") && co.walls[0].contacts.union.status === "unavailable" && co.walls[3].contacts.union.status === "unavailable", "corner → unavailable; both walls blind");
  // an end 1.5e-6" from a 60° corner on its bisector: 0.75e-6" from both walls, farther than 1e-6" from the corner
  { const c = Math.cos(Math.PI / 6), sn = Math.sin(Math.PI / 6), g = room([[0, 0], [200, 0], [100, 100 * Math.sqrt(3)]], [part("p", [1.5e-6 * c, 1.5e-6 * sn], [50 * c, 50 * sn], 0.0625)]);
    const m = clean(g, "two walls in reach near a 60° corner"); eq(m.partitions[0].ends[0].kind, "corner", "within reach of two walls → corner"); }
  // a low partition, full height, and a partition with float = its height (from the floor)
  const lo = clean(room(R, [part("p", [60, 0], [60, 40], 4, { height: 42 })]), "low partition");
  eq(lo.partitions[0].touchesCeiling.value, false, "low: does not touch the ceiling"); eq(lo.partitions[0].contacts[0].area.value, 168, "low: 4 × 42");
  const fe = clean(room(R, [part("p", [20, 20], [80, 20], 4, { height: 40, float: 40 })]), "float equal to the height");
  eq(fe.partitions[0].bottom.value, 0, "float = height: from the floor");
  // diagonal room wall: a partition perpendicular to it
  const tri = [[0, 0], [160, 0], [160, 120]];
  clean(room(tri, [part("p", [80, 60], [80 + 30 * 0.6, 60 - 30 * 0.8])]), "perpendicular to a diagonal wall");
  clean(room(tri, [part("p", [80, 60], [80, 10])]), "vertical from a diagonal wall");
}

lap("2. Boundaries");
// ---------------------------------------------------------------------------------------------------------------
// 2. Boundaries (Q5): 1° and 1e-6" are the limits of supported geometry — tested below, at and above.
{
  const at = deg => { const r = deg * Math.PI / 180; return room(R, [part("p", [10, 0], [10 + 60 * Math.cos(r), 60 * Math.sin(r)], 0.0625)]); };
  for (const deg of [0.9, 1.1, 2, 89.9, 90, 178]) {
    const g = at(deg); if (validate(g).length) continue;
    const m = measureRoom({ geo: g }); eq(check(m, g), [], `angle ${deg}°`);
    const mitre = m.partitions[0].reasons.some(r => r.code === "partition-mitre");
    ok(deg < 1 ? mitre : !m.partitions[0].reasons.some(r => r.code === "partition-mitre" && /below/.test(r.text)), `angle ${deg}°: ${deg < 1 ? "below the limit" : "within"}`);
    cover.boundary.push(`angle ${deg}°`);
  }
  // distance of an end from the wall: 0.5e-6 (on), 2e-6 (free)
  for (const d of [0.5e-6, 0.999e-6, 1.001e-6, 2e-6, 1e-3]) {
    const g = room(R, [part("p", [60, d], [60, 50])]), m = measureRoom({ geo: g });
    eq(check(m, g), [], `end ${d}" from the wall`);
    eq(m.partitions[0].ends[0].kind, d <= 1e-6 ? "wall" : "free", `end ${d}": ${d <= 1e-6 ? "on the wall" : "free"}`);
    ok(Math.abs(m.partitions[0].ends[0].gap - d) < 1e-12, `end ${d}": gap reported`);
    cover.boundary.push(`end ${d}"`);
  }
  // gaps between partitions: 0.5e-6 touches, 2e-6 and 0.5" are reported gaps, 2" not listed
  for (const gp of [0.5e-6, 2e-6, 0.5, 2]) {
    const g = room(R, [part("p", [30, 20], [30, 60]), part("q", [32 + gp, 40], [80, 40])]), m = measureRoom({ geo: g });
    eq(check(m, g), [], `gap ${gp}"`);
    const j = m.partitions[0].junctions[0];
    ok(gp <= 1e-6 ? j.kind === "vertical-contact" : gp <= 1 ? j.kind === "separated" && Math.abs(j.gap - gp) < 1e-9 : !j, `gap ${gp}": ${j ? j.kind : "not listed"}`);
    cover.boundary.push(`gap ${gp}"`);
  }
  // vertical: touching (glass on bench), 0.5e-6 apart (touch), 1e-3 apart (separated), overlapping 1e-3 (volume)
  for (const dz of [0, 0.5e-6, 1e-3, -1e-3]) {
    const g = room(R, [part("b", [0, 30], [50, 30], 4, { height: 18 }), part("g", [0, 30], [50, 30], 0.5, { glass: "panel", height: 80, float: 62 - dz })]), m = measureRoom({ geo: g });
    eq(check(m, g), [], `vertical ${dz}"`);
    const k = m.partitions[0].junctions[0].kind;
    ok(Math.abs(dz) <= 1e-6 ? k === "horizontal-contact" : dz > 0 ? k === "separated" : k === "volume-overlap", `vertical ${dz}": ${k}`);
    cover.boundary.push(`vertical ${dz}"`);
  }
  // float: 0 / negative / above the height / not finite are not supported; exactly the height is
  for (const f of [0, -2, 40.5, 40, 1e-3]) {
    const g = room(R, [part("p", [20, 20], [80, 20], 4, { height: 40, float: f })]), m = measureRoom({ geo: g });
    eq(check(m, g), [], `float ${f}`);
    ok((f > 0 && f <= 40) === !m.partitions[0].reasons.some(r => r.code === "partition-float"), `float ${f}: ${f > 0 && f <= 40 ? "ok" : "unsupported"}`);
    cover.boundary.push(`float ${f}`);
  }
  // a partition whose mitred joint just fits / just runs past the end of its wall (corner of a concave room)
  const L = [[0, 0], [120, 0], [120, 96], [60, 96], [60, 48], [0, 48]];
  for (const x of [58, 59.5, 61.9, 62.1]) {
    const g = room(L, [part("p", [x, 48], [x, 20])]), m = measureRoom({ geo: g });
    if (validate(g).length) continue;
    eq(check(m, g), [], `joint at x=${x} near the reflex corner`); cover.boundary.push(`joint near corner ${x}`);
  }
  // tray ceiling and default height carry over to full-height partitions only
  const g = room(R, [part("full", [60, 0], [60, 40]), part("low", [30, 0], [30, 40], 4, { height: 40 })]);
  const m = measureRoom({ geo: g });
  eq(check(m, g), [], "plain room, full and low");
  ok(m.partitions[0].touchesCeiling.value === true && m.partitions[1].touchesCeiling.value === false, "full touches the ceiling, low does not");
}

lap("3. Statuses from the record");
// ---------------------------------------------------------------------------------------------------------------
// 3. Statuses from the record (Q3, Q6, partition coverage, and every C1/C2 rule still applies).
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
function ctxOf(rec, lr, flags = {}) {
  const eff = coverageEffects(rec, lr);
  return {
    base: flags.damaged ? "unavailable" : flags.edited || flags.stale || flags.outdated ? "provisional" : "exact",
    height: eff.height.length ? "provisional" : "exact", tray: eff.ceiling.length ? "provisional" : "exact", ceilingOff: eff.ceiling.length > 0,
    shape: eff.shape.length ? "provisional" : "exact", cov: partitionCoverage(rec, rec.geo),
  };
}
function gateCase(label, s, flags = {}, id = "r") {
  const rec = recOf(s, id), g = rec.geo, lr = s.rooms.find(r => r.id === id), m = measureRoom({ survey: deepFreeze(s), roomId: id });
  if (validate(g).length || outOfRange(g)) { ok(m.partitions.length === 0 && m.status === "unavailable", `${label}: unavailable`); return m; }
  eq(check(m, g, ctxOf(rec, lr, flags)), [], `record: ${label}`);
  hit(cover.rooms, `record ${label}`);
  return m;
}
const wall = (x1, y1, x2, y2, extra = {}) => ({ id: `iw${x1}-${y1}`, x1, y1, x2, y2, th: 4, ...extra });
{
  const s = migrated([legacy({ walls: [wall(60, 0, 60, 48)] })]);
  const m = gateCase("current, one partition", s);
  ok(m.partitions[0].status === "exact" && m.partitions[0].footprint.area.sources.length > 0, "current: exact; the partition cites its source");
  // Q3: no walls field at all → no partitions, 0 exact
  const none = gateCase("no walls field", migrated([legacy()]));
  ok(none.partitions.length === 0 && none.partitionsMissing.status === "exact" && none.walls.every(w => w.contacts.union.value === 0 && w.contacts.union.status === "exact"), "Q3: absent list → none, 0 exact");
  const empty = gateCase("empty walls list", migrated([legacy({ walls: [] })]));
  ok(empty.walls.every(w => w.contacts.union.status === "exact"), "empty list → confirmed absence");
  // unreadable list → missing, provisional
  const bad = gateCase("walls not a list", migrated([legacy({ walls: "x" })]));
  ok(bad.partitionsMissing.status === "provisional" && bad.walls.every(w => w.contacts.union.status === "provisional"), "unreadable list → provisional everywhere");
  // a skipped partition → missing
  const sk = migrated([legacy({ walls: [wall(60, 0, 60, 48), wall(10, 10, 10, 60, { h: 300 })] })], "r", q => (q.id.startsWith("partition/1") ? "skip" : q.options[0]));
  const mk = gateCase("one partition skipped by the owner", sk);
  ok(mk.partitionsMissing.status === "provisional" && mk.walls.every(w => w.contacts.union.status === "provisional"), "a skipped partition → missing; every wall's contacts provisional");
  const dmg = gateCase("one partition damaged", migrated([legacy({ walls: [wall(60, 0, 60, 48), wall("a", 10, 10, 60)] })]));
  ok(dmg.partitionsMissing.status === "provisional" && dmg.partitions.length === 1, "a damaged partition → missing");
  // glass without a thickness → the default thickness is never exact for glass (Q6)
  const gl = migrated([legacy({ walls: [wall(60, 0, 60, 48, { th: undefined, glass: "panel" })] })]);
  if (gl) { const mg = gateCase("glass with the default thickness", gl); ok(mg.partitions[0].footprint.area.status === "provisional" && mg.partitions[0].reasons.some(r => r.code === "glass-thickness-default"), "glass default thickness → provisional"); }
  const pl = migrated([legacy({ walls: [wall(60, 0, 60, 48, { th: undefined })] })]);
  if (pl) gateCase("plain partition with the default thickness", pl);
  // a part of the partition not in the model (glass top, shelves, a dropped doorway)
  const gt = gateCase("glass top kept in the old fields", migrated([legacy({ walls: [wall(60, 0, 60, 48, { glassTop: true })] })]));
  ok(gt.partitions[0].reasons.some(r => r.code === "partition-feature"), "glass top → partition-feature, provisional");
  const gd = migrated([legacy({ walls: [wall(60, 0, 60, 48, { glass: "panel", door: { at: 2, w: 24, h: 70 } })] })]);
  if (gd) gateCase("glass with a doorway (dropped)", gd);
  // default room height → full-height partitions provisional at the top; the low one is not
  const dh = migrated([legacy({ height: "", walls: [wall(60, 0, 60, 48), wall(30, 0, 30, 48, { h: 42 })] })]);
  if (dh) { const md = gateCase("default room height", dh); ok(md.partitions[0].top.status === "provisional" && md.partitions[1].top.status === "exact", "default height: full provisional, low exact"); }
  // tray ceiling: touching the ceiling is unknown
  const tr = migrated([legacy({ ceiling: { cx: 60, cy: 48, tiers: [{ w: 40, h: 30, up: 4 }] }, walls: [wall(60, 0, 60, 48)] })]);
  if (tr) { const mt = gateCase("tray ceiling", tr); ok(mt.partitions[0].touchesCeiling.status === "unavailable" && mt.partitions[0].touchesCeiling.value === null, "tray: touchesCeiling unavailable"); }
  // edited / stale records: base provisional
  const ed = migrated([legacy({ walls: [wall(60, 0, 60, 48)] })]);
  const edS = roundTrip(ed); edS.rooms[0].geo.geo.partitions[0].thickness = 5;
  gateCase("edited record", edS, { edited: true });
  const stS = roundTrip(ed); stS.rooms[0].walls[0].th = 6;
  gateCase("stale record", stS, { stale: true });
  // damaged record pieces: a partition entry without readable fields in the canonical geometry
  const dm = roundTrip(ed); dm.rooms[0].geo.geo.partitions[0].float = "2";
  const mdm = measureRoom({ survey: dm, roomId: "r" });
  ok(mdm.status === "unavailable" && mdm.partitions.length === 0, "float as text in the canonical record → damaged, nothing measured");
}

lap("4. Random canonical rooms");
// ---------------------------------------------------------------------------------------------------------------
// 4. Random canonical rooms (≥ 5000).
const rnd = rng(20261213);
const s16 = (a, b) => Math.round((a + rnd() * (b - a)) * 16) / 16;
const pick = a => a[Math.floor(rnd() * a.length)];
function randomRoom() {
  const kind = pick(["rect", "rect", "L", "trap", "hex"]);
  const Lx = s16(60, 300), Wy = s16(60, 240);
  let pts;
  if (kind === "rect") pts = [[0, 0], [Lx, 0], [Lx, Wy], [0, Wy]];
  else if (kind === "L") { const cx = s16(Lx * 0.3, Lx * 0.7), cy = s16(Wy * 0.3, Wy * 0.7); pts = [[0, 0], [Lx, 0], [Lx, Wy], [cx, Wy], [cx, cy], [0, cy]]; }
  else if (kind === "trap") pts = [[0, 0], [Lx, 0], [Lx - s16(10, Lx * 0.4), Wy], [s16(0, Lx * 0.3), Wy]];
  else { const r = s16(60, 150), rot = rnd(); pts = Array.from({ length: 6 }, (_, k) => [Math.round(r * Math.cos(rot + k * Math.PI / 3) * 16) / 16, Math.round(r * Math.sin(rot + k * Math.PI / 3) * 16) / 16]); }
  if (rnd() < 0.2) pts.reverse();                          // clockwise loops too
  const H = pick([84, 96, 96, 108, s16(80, 140)]);
  const g = room(pts, [], H);
  const area2 = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0), inward = area2 > 0 ? 1 : -1;
  const parts = [], count = 1 + Math.floor(rnd() * 4);
  for (let k = 0; k < count; k++) {
    const t = pick([0.5, 2, 3.5, 4.5, 6, s16(0.5, 8)]);
    const w = pick(g.walls), dx = w.b.x - w.a.x, dy = w.b.y - w.a.y, wl = Math.hypot(dx, dy);
    let a, b;
    const mode = pick(["anchor", "anchor", "anchor", "free", "across"]);
    if (mode === "free") { const c = pts[0]; a = [s16(-40, Lx + 40), s16(-40, Wy + 40)]; b = [a[0] + s16(-60, 60), a[1] + s16(-60, 60)]; void c; }
    else {
      const f = 0.1 + rnd() * 0.8, ang = (pick([90, 90, s16(25, 155), s16(2, 178)]) * Math.PI) / 180;
      a = [w.a.x + dx * f, w.a.y + dy * f];
      const ux = dx / wl, uy = dy / wl, nx = -uy * inward, ny = ux * inward;
      const dir = [ux * Math.cos(ang) + nx * Math.sin(ang), uy * Math.cos(ang) + ny * Math.sin(ang)];
      const len = mode === "across" ? 2000 : s16(12, 90);
      b = [a[0] + dir[0] * len, a[1] + dir[1] * len];
      if (mode === "across") {                                // to the first wall the ray meets
        let best = null;
        for (const v of g.walls) {
          if (v === w) continue;
          const ex = v.b.x - v.a.x, ey = v.b.y - v.a.y, den = (b[0] - a[0]) * ey - (b[1] - a[1]) * ex;
          if (Math.abs(den) < 1e-12) continue;
          const s = ((v.a.x - a[0]) * ey - (v.a.y - a[1]) * ex) / den, u = ((v.a.x - a[0]) * (b[1] - a[1]) - (v.a.y - a[1]) * (b[0] - a[0])) / den;
          if (s > 1e-9 && u >= 0 && u <= 1 && (!best || s < best)) best = s;
        }
        if (best) b = [a[0] + (b[0] - a[0]) * best, a[1] + (b[1] - a[1]) * best];
      }
      if (rnd() < 0.3) [a, b] = [b, a];
    }
    const p = part(`p${k}`, a, b, t);
    if (rnd() < 0.25) p.height = s16(18, H);
    if (rnd() < 0.08) { p.height = p.height ?? H; p.float = pick([s16(1, p.height), p.height, 0, -1, p.height + 1]); }
    if (rnd() < 0.15) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); p.door = { offset: pick([0, s16(0, Math.max(0, l - 24))]), width: Math.min(24, l), height: Math.min(80, p.height ?? H) }; }
    if (rnd() < 0.1) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); p.niche = { offset: s16(0, Math.max(0, l - 10)), width: Math.min(10, l), height: 12, sill: 20, side: pick([1, -1]) }; }
    if (rnd() < 0.1) p.glass = pick(["panel", "door"]);
    parts.push(p);
  }
  // partners for an existing partition: a T butting against its face, a slab / glass stacked on it, a corner end
  const base0 = parts[0], r0 = rnd();
  if (r0 < 0.15) {
    const D = [base0.b.x - base0.a.x, base0.b.y - base0.a.y], l = Math.hypot(...D), nx = -D[1] / l, ny = D[0] / l, f = 0.2 + rnd() * 0.6, sd = pick([1, -1]);
    const F = [base0.a.x + D[0] * f + nx * sd * base0.thickness / 2, base0.a.y + D[1] * f + ny * sd * base0.thickness / 2], len = s16(12, 60);
    parts.push(part("tee", F, [F[0] + nx * sd * len, F[1] + ny * sd * len], pick([2, 3.5, 4.5])));
  } else if (r0 < 0.27) {
    const h1 = s16(12, H / 2);
    base0.height = h1; delete base0.float; delete base0.door; delete base0.niche;
    const top = s16(h1 + 6, H), gap = pick([0, 0, 0, 0.5, -0.5]);
    parts.push({ ...part("stack", [base0.a.x, base0.a.y], [base0.b.x, base0.b.y], pick([0.5, base0.thickness])), height: top, float: top - h1 - gap, ...(rnd() < 0.5 ? { glass: "panel" } : {}) });
  } else if (r0 < 0.3) {
    const v = pick(g.walls).a; parts.push(part("corner", [v.x, v.y], [v.x + (pts[2][0] - v.x) * 0.3, v.y + (pts[2][1] - v.y) * 0.3], 2));
  }
  return { ...g, partitions: parts };
}
const rs = { measured: 0, invalid: 0, partitions: 0, migrated: 0, migratedPartitions: 0, unavailable: 0 };
const samples = [];
while (rs.measured < 5000) {
  const g = randomRoom();
  if (validate(g).length) { rs.invalid++; continue; }
  const m = measureRoom({ geo: deepFreeze(roundTrip(g)) });
  const v = check(m, g);
  if (v.length) assert.fail(`random room ${JSON.stringify(g)}: ${v.slice(0, 6).join(", ")}`);
  n++; rs.measured++; rs.partitions += g.partitions.length; rs.unavailable += m.partitions.filter(p => p.status === "unavailable").length;
  if (samples.length < 400) samples.push({ g, m });
}
ok(rs.partitions > 10000, `random partitions measured (${rs.partitions})`);
// metamorphic: translating the room by a dyadic vector changes no number
{
  let mm = 0;
  for (const { g, m } of samples.slice(0, 300)) {
    const dx = 1024, dy = -512, sh = p => ({ x: p.x + dx, y: p.y + dy });
    const g2 = { ...g, walls: g.walls.map(w => ({ ...w, a: sh(w.a), b: sh(w.b) })), partitions: g.partitions.map(p => ({ ...p, a: sh(p.a), b: sh(p.b) })) };
    if (validate(g2).length) continue;
    const m2 = measureRoom({ geo: g2 });
    m.partitions.forEach((p, i) => { const q = m2.partitions[i]; ok(p.status === q.status && (p.footprint.area.value === null) === (q.footprint.area.value === null) && (p.footprint.area.value === null || Math.abs(p.footprint.area.value - q.footprint.area.value) <= 1e-6), `translation: partition ${p.id}`); });
    m.walls.forEach((w, i) => ok(w.contacts.union.status === m2.walls[i].contacts.union.status && (w.contacts.union.value === null || Math.abs(w.contacts.union.value - m2.walls[i].contacts.union.value) <= 1e-6), "translation: wall contacts"));
    mm++;
  }
  ok(mm > 200, `translation relations (${mm})`);
}

lap("5. Every ready migrated");
// ---------------------------------------------------------------------------------------------------------------
// 5. Every ready migrated room of the Stage B generator that has partitions.
{
  const G = generator(20261214);
  let seen = 0;
  while (rs.migratedPartitions < 1500 && seen < 60000) {
    const s0 = G.survey();
    for (const r of s0.rooms) {
      seen++;
      if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1 || !r.walls) continue;
      const s = migrated(s0.rooms, r.id);
      if (!s) continue;
      const rec = recOf(s, r.id), g = rec.geo, lr = s.rooms.find(x => x.id === r.id), m = measureRoom({ survey: s, roomId: r.id });
      if (validate(g).length || outOfRange(g)) { ok(m.status === "unavailable", "migrated invalid → unavailable"); continue; }
      const v = check(m, g, ctxOf(rec, lr));
      if (v.length) assert.fail(`migrated room ${r.id}: ${v.slice(0, 6).join(", ")}`);
      n++; rs.migrated++; rs.migratedPartitions += g.partitions.length; hit(cover.rooms, `migrated partitions:${g.partitions.length} missing:${m.partitionsMissing.status}`);
    }
  }
  ok(rs.migratedPartitions >= 1000, `migrated partitions measured (${rs.migratedPartitions})`);
}

lap("6. Fuzz");
// ---------------------------------------------------------------------------------------------------------------
// 6. Fuzz: damaged partitions never crash, never leak non-finite numbers, never come out exact.
{
  const bads = [
    p => { p.thickness = NaN; }, p => { p.thickness = "4"; }, p => { p.a = null; }, p => { p.float = "2"; }, p => { p.float = Infinity; },
    p => { p.height = "x"; }, p => { p.glass = "frosted"; }, p => { p.door = { offset: "a" }; }, p => { p.niche = { offset: 1, width: 2, height: 3, sill: 4 }; },
    p => { p.b = { x: 1e308, y: 0 }; }, p => { delete p.id; }, p => { p.door = null; }, p => { p.niche = { offset: 1, width: 2, height: 3, sill: 4, side: 2 }; },
  ];
  let fz = 0;
  for (const { g } of samples.slice(0, 200)) for (const mut of bads) {
    const g2 = roundTrip(g); if (!g2.partitions.length) continue;
    mut(g2.partitions[0]);
    let m; try { m = measureRoom({ geo: g2 }); } catch (e) { assert.fail(`fuzz crashed: ${e.message}`); }
    ok(!jsonIssues(m).length, "fuzz: JSON clean");
    ok(m.status === "unavailable" || m.partitions.every(p => p.status !== "exact" || validate(g2).length === 0), "fuzz: never exact on damaged data");
    fz++;
  }
  // holes in the partitions list
  const h = roundTrip(samples[0].g); h.partitions = [h.partitions[0], , h.partitions[0]];
  ok(measureRoom({ geo: h }).status === "unavailable", "fuzz: a hole in the list → unavailable");
  ok(fz > 1000, `fuzz cases (${fz})`);
  ok(Object.getPrototypeOf({}) === Object.prototype && !Object.prototype.polluted, "no prototype pollution");
}

lap("7. Mutants");
// ---------------------------------------------------------------------------------------------------------------
// 7. Mutants: every one must be caught by check().
{
  const oblique = samples.filter(s => s.m.partitions.some(p => p.status !== "unavailable" && p.ends.some(e => e.kind === "wall" && Math.abs(e.angleDeg - 90) > 5)));
  const overlapping = samples.filter(s => s.m.walls.some(w => w.contacts.overlap.value > 1e-3));
  const goldens = [
    { g: room(R, [part("b", [0, 30], [50, 30], 4, { height: 18 }), part("g", [0, 30], [50, 30], 0.5, { glass: "panel", height: 80, float: 62 })]) },
    { g: room(R, [part("p", [60, 0], [60, 60], 4, { door: { offset: 0, width: 30, height: 80 } })]) },
    { g: room(R, [part("p", [60, 0], [60, 40]), part("q", [61, 0], [61, 40], 2, { height: 50 })]) },
  ].map(x => ({ ...x, m: measureRoom({ geo: x.g }) }));
  const trayS = migrated([legacy({ ceiling: { cx: 60, cy: 48, tiers: [{ w: 40, h: 30, up: 4 }] }, walls: [wall(60, 0, 60, 48)] })]);
  const missS = migrated([legacy({ walls: "x" })]);
  const recPool = [trayS, missS].filter(Boolean).map(s => ({ g: recOf(s).geo, m: measureRoom({ survey: s, roomId: "r" }), ctx: ctxOf(recOf(s), s.rooms[0]) }));
  const firstOk = m => m.partitions.find(p => p.status !== "unavailable" && p.contacts.length);
  const mutants = {
    "square ends instead of the mitre": [oblique, m => { const p = m.partitions.find(p => p.status !== "unavailable" && p.ends.some(e => e.kind === "wall" && Math.abs(e.angleDeg - 90) > 5)); const c = p.footprint.corners; c[0] = { ...c[3], x: c[3].x + 0.5 }; }],
    "chord t instead of t / sin θ": [oblique, m => { const p = m.partitions.find(p => p.status !== "unavailable" && p.contacts.length && p.ends.some(e => e.kind === "wall" && Math.abs(e.angleDeg - 90) > 5)); const c = p.contacts[0]; const mid = (c.along[0] + c.along[1]) / 2; c.along = [mid - 0.5, mid + 0.5]; }],
    "contacts summed, not united": [overlapping.concat(goldens.slice(2)), m => { const w = m.walls.find(w => w.contacts.overlap.value > 1e-3); w.contacts.union.value = w.contacts.nominal.value; }],
    "volume overlap called horizontal contact": [goldens.slice(2), m => { m.partitions[0].junctions[0].kind = "horizontal-contact"; m.partitions[0].status = "exact"; m.partitions[0].reasons = []; }],
    "glass on bench called a volume overlap": [goldens.slice(0, 1), m => { m.partitions[0].junctions[0].kind = "volume-overlap"; }],
    "doorway at the joint ignored": [goldens.slice(1, 2), m => { const c = m.partitions[0].contacts[0]; c.up = [0, 96]; c.area.value = 384; }],
    "a corner end measured": [[{ g: room(R, [part("p", [0, 0], [50, 50])]) }].map(x => ({ ...x, m: measureRoom({ geo: x.g }) })), m => { m.partitions[0].footprint.area = { value: 200, unit: "sqin", status: "exact", reasons: [], sources: [] }; }],
    "touchesCeiling exact under a tray": [recPool.filter(x => x.m.partitions.length), m => { m.partitions[0].touchesCeiling = { value: true, status: "exact", reasons: [] }; }],
    "missing partitions ignored": [recPool.filter(x => x.m.partitionsMissing.status === "provisional"), m => { const q = m.walls[0].contacts.union; q.status = "exact"; q.reasons = []; }],
    "0 exact for a C3c quantity": [samples.slice(0, 50), m => { m.later.wallsExposed = { ...m.later.wallsExposed, value: 0, status: "exact", reasons: [] }; }],
    "contact on the wrong wall": [samples.filter(s => s.m.walls.length > 1 && firstOk(s.m)), m => { const p = firstOk(m); const w = m.walls.find(w => w.id !== p.contacts[0].wallId); p.contacts[0].wallId = w.id; }],
    "end kind lost": [samples.filter(s => firstOk(s.m)), m => { firstOk(m).ends.find(e => e.kind === "wall").kind = "free"; }],
    "footprint area rounded to 0.1 sq ft": [samples.filter(s => firstOk(s.m)), m => { const a = firstOk(m).footprint.area, r = Math.round(a.value / 14.4) * 14.4; if (Math.abs(r - a.value) < 1e-3) return false; a.value = r; }],
  };
  for (const [name, [pool, mut]] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    for (const smp of pool) {
      const m = roundTrip(smp.m);
      if (mut(m) === false) continue;
      tried++;
      if (check(m, smp.g, smp.ctx, false).length) caught++;
    }
    cover.mutants[name] = `${caught}/${tried}`;
    ok(tried > 0 && caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

lap("8. Report");
// ---------------------------------------------------------------------------------------------------------------
// 8. Report.
const fmt = o => Object.entries(o).sort().map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`geo stage C3a: ${rs.measured} random canonical rooms (${rs.partitions} partitions, ${rs.unavailable} unavailable; ${rs.invalid} generated invalid skipped); ${rs.migrated} migrated rooms (${rs.migratedPartitions} partitions)`);
console.log(`geo stage C3a: statuses — ${fmt(cover.status)}`);
console.log(`geo stage C3a: ends — ${fmt(cover.ends)}; problems — ${fmt(cover.problem)}`);
console.log(`geo stage C3a: junctions — ${fmt(cover.junction)}`);
console.log(`geo stage C3a: reasons — ${fmt(cover.reason)}`);
console.log(`geo stage C3a: boundaries — ${cover.boundary.length}: ${cover.boundary.join("; ")}`);
console.log(`geo stage C3a: rooms — ${fmt(cover.rooms)}`);
console.log(`geo stage C3a: mutants — ${fmt(cover.mutants)}`);
console.log(`geo stage C3a: ${n} checks passed`);
