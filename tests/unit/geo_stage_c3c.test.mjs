// QuoteMaister Geometry Engine v2 — Stage C3c tests: exposed floor, ceiling and walls, occupied volume, net air volume
// (owner, 14 December 2026; plan and decisions Q1–Q4: issue #36).
// Every expected number comes from the independent room oracle (tests/unit/geo/roomOracle.mjs: sums of touching
// material with the pairwise overlap of all solids asserted 0, walls covered by every solid face on their line, net air
// by horizontal slices — exact rationals), or is worked out by hand.
//   1. hand goldens   2. boundaries   3. order / ID independence   4. random rooms (≥ 5000)   5. migrated rooms
//   6. statuses from the record   7. mutants   8. report
import assert from "node:assert/strict";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { validate } from "../../lib/geo/check.ts";
import { migrateRoom } from "../../lib/geo/migrate/migrate.ts";
import { generator } from "./geo/legacyGen.mjs";
import { coverageEffects, outOfRange } from "./geo/measureOracle.mjs";
import { partitionOracle, junctionOracle, partitionCoverage } from "./geo/partitionOracle.mjs";
import { resolveOracle, certOf } from "./geo/junctionOracle.mjs";
import { roomOracle } from "./geo/roomOracle.mjs";
import { junctionRooms } from "./geo/junctionGen.mjs";
import { tUnsureOf } from "./geo/tUnsure.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const NOW = "2026-12-14T19:00:00Z";
const cover = { kind: {}, code: {}, status: {}, mutants: {}, boundary: [] };
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };
const roundTrip = x => JSON.parse(JSON.stringify(x));
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const room = (pts, parts = [], H = 96, openings = []) => ({ version: 2, height: H, walls: pts.map((a, i) => ({ id: `w${i}`, a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })), openings, partitions: parts });
const R = [[0, 0], [120, 0], [120, 96], [0, 96]];
const part = (id, a, b, thickness = 4, extra = {}) => ({ id, a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness, ...extra });
const worst = (...s) => (s.includes("unavailable") ? "unavailable" : s.includes("provisional") ? "provisional" : "exact");
const near = (a, b, tol = 1e-7) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const codes = q => q.reasons.map(r => r.code);

function oracleOf(geo, ctx = {}) {
  const O = geo.partitions.map(p => partitionOracle(geo, p)), pairs = [], amb = new Set();
  for (let i = 0; i < O.length; i++) for (let j = i + 1; j < O.length; j++) {
    if (O[i].problems.length || O[j].problems.length) continue;
    const k = junctionOracle(O[i], O[j]);
    if (k.ambiguous) { amb.add(i).add(j); continue; }
    if (k.kind !== "separated") pairs.push({ i, j, kind: k.kind });
  }
  const cert = certOf(geo, ctx), X = resolveOracle(geo, O, pairs, cert);
  return { O, amb, X, cert, tU: tUnsureOf(X, cert), RO: roomOracle(geo, O, X) };
}
const qv = (v, q, label, x, st) => {
  if (q.status !== st) v.push(`${label}: status ${q.status} ≠ ${st} (${codes(q)})`);
  if (q.status === "unavailable" ? q.value !== null : typeof q.value !== "number") v.push(`${label}: value with status ${q.status}`);
  if (q.status !== "exact" && !q.reasons.length) v.push(`${label}: no reason`);
  if (q.status === "exact" && q.reasons.length) v.push(`${label}: exact with reasons`);
  if (q.value !== null && q.value < 0) v.push(`${label}: negative ${q.value}`);
  if (q.value !== null && x !== null && x !== undefined && !near(q.value, x)) v.push(`${label}: ${q.value} ≠ ${x}`);
};

/** The full C3c check. ctx as in the C3a tests: { base, height, tray, cov }. C1–C3b.2 quantities the statuses rest on
 *  (gross floor / ceiling / walls, effective footprints, touchesCeiling, face statuses) are checked by their suites. */
function check(m, geo, ctx = {}, note = true) {
  const v = [];
  const hgt = ctx.height ?? "exact";
  const cov = ctx.cov ?? { per: new Map(), missing: false };
  if (m.partitions.length !== geo.partitions.length) return ["partitions: count"];
  if ("later" in m) v.push("later quantities must be gone (all measured)");
  const { O, X, amb, cert, tU, RO } = oracleOf(geo, ctx), H = geo.height, E = m.exposed, Vm = m.volume;
  if (RO.overlap > 1e-6) v.push(`solids overlap by ${RO.overlap} cu in`);
  const miss = cov.missing ? "provisional" : "exact";
  const pm = id => m.partitions.find(p => p.id === id);
  const measured = k => !!X.per[k].pieces && !O[k].problems.length;
  const trimU = id => (tU.some(t => t.kind === "t" && t.butting === id) ? "unavailable" : "exact");
  const lostZ = k => { const q = geo.partitions[k], hq = q.height ?? H; return O[k].corners ? [O[k].z0, O[k].z1] : [q.float !== undefined ? hq - q.float : 0, hq]; };
  const lost = geo.partitions.map((q, k) => (X.per[k].pieces ? null : { id: q.id, z: lostZ(k) })).filter(Boolean);
  const anyAmb = amb.size > 0;
  if (anyAmb) { if (note) hit(cover.kind, "room with an ambiguous junction (values not compared)"); }
  // ---- floor and ceiling
  for (const side of ["floor", "ceiling"]) {
    const c = E[side], o = RO[side], gross = side === "floor" ? m.grossFloor : m.grossCeiling;
    const onK = geo.partitions.map((_, k) => k).filter(k => measured(k) && (side === "floor" ? O[k].z0 <= 1e-6 : O[k].z1 >= H - 1e-6));
    const ids = onK.map(k => geo.partitions[k].id);
    if ([...c.by].sort().join() !== [...ids].sort().join()) v.push(`${side}: by ${c.by} ≠ ${ids}`);
    const niche = onK.some(k => { const nn = geo.partitions[k].niche, z = side === "floor" ? 0 : H; return nn && (Math.abs(nn.sill - z) <= 1e-6 || Math.abs(nn.sill + nn.height - z) <= 1e-6); });
    const st = worst(gross.status, miss, ...ids.map(id => pm(id).effective.area.status), ...ids.map(trimU),
      ...(side === "ceiling" ? [...ids.map(id => pm(id).touchesCeiling.status), ...m.partitions.filter(p => !ids.includes(p.id) && p.touchesCeiling.status !== "exact").map(p => p.touchesCeiling.status)] : []),
      ...(side === "floor" && cert.bottom.some(Boolean) ? [hgt] : []),
      lost.some(l => (side === "floor" ? l.z[0] <= 1e-6 : l.z[1] >= H - 1e-6)) ? "unavailable" : "exact", niche ? "unavailable" : "exact");
    qv(v, c.exposed, `${side}.exposed`, anyAmb ? null : o.exposed, st);
    if (c.exposed.status !== "unavailable" && !anyAmb) { qv(v, c.coveredFinish, `${side}.finish`, o.finish, st); qv(v, c.coveredGlass, `${side}.glass`, o.glass, st); }
    if (note) { hit(cover.status, `${side}/${c.exposed.status}`); for (const cd of new Set(codes(c.exposed))) hit(cover.code, `${side}: ${cd}`); }
  }
  // ---- walls
  E.walls.forEach((w, i) => {
    const o = RO.walls[i], wm = m.walls[i], fs = o.faces.filter(f => pm(f.id));
    const nicheFacing = fs.some(f => { const nn = geo.partitions.find(q => q.id === f.id).niche; return nn && nn.side === f.side; });
    let st = worst(wm.gross.status, wm.openings.union.status, wm.contacts.union.status, ...fs.map(f => pm(f.id).faces.find(ff => ff.face === f.side).gross.status), nicheFacing ? "unavailable" : "exact");
    // a partition with no measured outline on the wall line: where the oracle finds it covering, unavailable; where it
    // only touches, the engine may be stricter (junction-partner-unresolved)
    if ((o.by.unresolved ?? 0) > 1e-9) st = "unavailable";
    if (st !== "unavailable" && w.exposed.status === "unavailable" && codes(w.exposed).includes("junction-partner-unresolved") && lost.length) { if (note) hit(cover.kind, "wall touched by a partition without outline"); return; }
    qv(v, w.exposed, `wall ${w.id}.exposed`, anyAmb ? null : o.exposed, st);
    if (note) { hit(cover.status, `wall/${w.exposed.status}`); if (fs.length) hit(cover.kind, "wall behind a face (Q3)"); if (o.by.opening && o.by.partition) hit(cover.kind, "wall with openings and contacts"); }
  });
  const wsum = E.walls.reduce((t, w) => t + (w.exposed.value ?? 0), 0);
  qv(v, E.wallsTotal, "walls total", wsum, worst(...E.walls.map(w => w.exposed.status)));
  // ---- volumes
  const tot = { false: { sum: 0, known: 0, unk: 0, st: [] }, true: { sum: 0, known: 0, unk: 0, st: [] } };
  m.partitions.forEach((p, k) => {
    const q = geo.partitions[k], st = !X.per[k].pieces ? "unavailable" : worst(p.faces[0].gross.status, q.niche ? "unavailable" : "exact");
    qv(v, p.volume, `${p.id}.volume`, st === "unavailable" || anyAmb ? null : RO.volume[k], st);
    const T2 = tot[p.glass]; T2.st.push(p.volume.status); if (p.volume.status === "unavailable") T2.unk++; else { T2.known += p.volume.value; T2.sum += p.volume.value; }
    if (note) hit(cover.status, `volume/${p.volume.status}`);
  });
  for (const gl of [false, true]) {
    const vt = Vm.occupied[gl ? "glass" : "finish"], T2 = tot[gl];
    qv(v, vt.total, `occupied ${gl ? "glass" : "finish"}`, T2.sum, worst(m.grossFloor.status === "unavailable" ? "unavailable" : "exact", miss, ...T2.st));
    if (vt.unknown.length !== T2.unk) v.push(`occupied ${gl}: ${vt.unknown.length} unknown ≠ ${T2.unk}`);
    if (T2.unk && vt.known.status === "exact") v.push(`occupied ${gl}: a known part with unknown partitions must not be exact`);
    if (vt.known.value !== null && !near(vt.known.value, T2.known)) v.push(`occupied ${gl} known ${vt.known.value} ≠ ${T2.known}`);
  }
  const occUnknown = Vm.occupied.finish.total.status === "unavailable" || Vm.occupied.glass.total.status === "unavailable";
  const netSt = worst(m.grossVolume.status, Vm.occupied.finish.total.status, Vm.occupied.glass.total.status);
  qv(v, Vm.netAir.total, "netAir", anyAmb || lost.length ? null : RO.air, netSt);
  if (Vm.netAir.total.value !== null && !near(Vm.netAir.total.value, m.grossVolume.value - Vm.occupied.finish.total.value - Vm.occupied.glass.total.value)) v.push("netAir ≠ gross − occupied");
  if (occUnknown && m.grossVolume.status !== "unavailable") {
    if (!Vm.netAir.atMost || Vm.netAir.atMost.status !== "provisional" || !codes(Vm.netAir.atMost).includes("upper-bound")) v.push("atMost missing or not a provisional upper bound");
    else if (!near(Vm.netAir.atMost.value, m.grossVolume.value - (Vm.occupied.finish.known.value ?? 0) - (Vm.occupied.glass.known.value ?? 0))) v.push("atMost value");
    if (Vm.netAir.total.status !== "unavailable") v.push("netAir must be unavailable while occupied volume is unknown");
  } else if (Vm.netAir.atMost !== null) v.push("atMost only beside an unavailable net air volume");
  if (note) { hit(cover.status, `netAir/${Vm.netAir.total.status}`); if (Vm.netAir.atMost) hit(cover.kind, "atMost beside an unavailable net air"); }
  if (JSON.stringify(roundTrip(m)) !== JSON.stringify(m)) v.push("JSON round trip");
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// 1. Hand goldens.
{
  const gold = (label, g, ctx = {}) => { const m = measureRoom({ geo: deepFreeze(roundTrip(g)) }); eq(check(m, g, ctx), [], label); return m; };
  const vals = m => [m.exposed.floor.exposed.value, m.exposed.ceiling.exposed.value, m.exposed.walls.map(w => w.exposed.value), m.volume.occupied.finish.total.value, m.volume.occupied.glass.total.value, m.volume.netAir.total.value];
  eq(vals(gold("empty", room(R))), [11520, 11520, [11520, 9216, 11520, 9216], 0, 0, 1105920], "empty room");
  eq(vals(gold("wall to wall", room(R, [part("P", [60, 0], [60, 96])]))), [11136, 11136, [11136, 9216, 11136, 9216], 36864, 0, 1069056], "wall to wall");
  eq(vals(gold("doorway", room(R, [part("P", [60, 0], [60, 96], 4, { door: { offset: 30, width: 30, height: 80 } })]))), [11256, 11136, [11136, 9216, 11136, 9216], 27264, 0, 1078656], "doorway: floor shows through, ceiling does not");
  eq(vals(gold("full-height doorway", room(R, [part("P", [60, 0], [60, 96], 4, { door: { offset: 30, width: 30, height: 96 } })]))), [11256, 11256, [11136, 9216, 11136, 9216], 25344, 0, 1080576], "full-height doorway: floor and ceiling");
  eq(vals(gold("bench + glass", room(R, [part("B", [0, 40], [60, 40], 12, { height: 18 }), part("G", [0, 40], [60, 40], 0.5, { height: 96, float: 78, glass: "panel" })]))), [10800, 11490, [11520, 9216, 11520, 8961], 12960, 2340, 1090620], "bench + glass panel (Q2: glass covers the ceiling, volume apart)");
  eq(vals(gold("slab", room(R, [part("S", [60, 0], [60, 96], 4, { float: 20 })]))), [11520, 11136, [11440, 9216, 11440, 9216], 7680, 0, 1098240], "slab: no floor contact");
  eq(vals(gold("L", room(R, [part("A", [20, 20], [20, 80]), part("B", [20, 80], [80, 80])]))).slice(0, 4), [11040, 11040, [11520, 9216, 11520, 9216], 46080], "L: the corner once");
  eq(vals(gold("T", room(R, [part("P", [60, 0], [60, 96]), part("B", [0, 48], [60, 48])]))).slice(0, 4), [10904, 10904, [11136, 9216, 11136, 8832], 59136], "T");
  eq(vals(gold("X", room(R, [part("A", [60, 0], [60, 96]), part("B", [0, 48], [120, 48], 4, { height: 42 })]))).slice(0, 4), [10672, 11136, [11136, 9048, 11136, 9048], 56352], "X: the crossing once");
  let m = gold("face along a wall (Q3)", room(R, [part("P", [2, 10], [2, 80])]));
  ok(m.exposed.walls[3].exposed.value === 9216 - 70 * 96 && m.exposed.walls[3].exposed.status === "exact" && m.partitions[0].faces.some(f => f.net.status === "unavailable"), "Q3: the wall behind the face exact 2496, the face itself unavailable");
  eq(gold("doorway in a room wall behind a partition end", room(R, [part("P", [60, 0], [60, 48])], 96, [{ id: "o1", kind: "door", wallId: "w0", offset: 50, width: 30, height: 80, sill: 0 }])).exposed.walls[0].exposed.value, 11520 - (2400 + 384 - 320), "wall: opening ∪ contact, overlap once");
  m = gold("niche", room(R, [part("P", [60, 0], [60, 96], 4, { niche: { offset: 20, width: 10, height: 20, sill: 30, side: 1 } })]));
  ok(m.volume.occupied.finish.total.status === "unavailable" && m.volume.netAir.total.status === "unavailable" && m.volume.netAir.atMost.status === "provisional" && m.volume.netAir.atMost.value === 1105920 && m.exposed.floor.exposed.status === "exact", "Q1: niche — occupied and net air unavailable, atMost an upper bound, floor exact");
  m = gold("niche at the floor", room(R, [part("P", [60, 0], [60, 96], 4, { niche: { offset: 20, width: 10, height: 20, sill: 0, side: 1 } })]));
  ok(m.exposed.floor.exposed.status === "unavailable" && codes(m.exposed.floor.exposed).includes("niche-depth-unknown"), "a niche at the floor: floor unavailable");
  m = gold("niche facing a wall", room(R, [part("P", [2, 10], [2, 80], 4, { niche: { offset: 20, width: 10, height: 20, sill: 30, side: 1 } }), part("Q", [60, 0], [60, 40])]));
  ok(m.exposed.walls.some(w => codes(w.exposed).includes("niche-depth-unknown")) || m.partitions[0].faces.every(f => !codes(f.net).includes("partition-wall-face")), "a niche facing the wall: that wall unavailable");
  m = gold("unmeasured partition on the floor", room(R, [part("P", [60, 0], [60, 96], 4, { height: 40 }), part("B", [0, 48], [60, 48], 4, { height: 60 })]));
  ok(m.exposed.floor.exposed.status === "unavailable" && m.volume.netAir.total.status === "unavailable", "an unresolved T (branch taller): floor and net air unavailable — unknown is never 0");
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Boundaries.
{
  const b = (label, g, test) => { const m = measureRoom({ geo: g }); eq(check(m, g), [], label); ok(test(m), label); cover.boundary.push(label); };
  b("top 5e-7 below the ceiling: on the ceiling", room(R, [part("P", [60, 0], [60, 96], 4, { height: 96 - 5e-7 })]), m => m.exposed.ceiling.by.includes("P"));
  b("top 2e-6 below the ceiling: not on it", room(R, [part("P", [60, 0], [60, 96], 4, { height: 96 - 2e-6 })]), m => !m.exposed.ceiling.by.includes("P"));
  b("slab bottom 5e-7 above the floor: on the floor", room(R, [part("S", [60, 0], [60, 96], 4, { height: 50, float: 50 - 5e-7 })]), m => m.exposed.floor.by.includes("S"));
  b("slab bottom 2e-6 above the floor: not on it", room(R, [part("S", [60, 0], [60, 96], 4, { height: 50, float: 50 - 2e-6 })]), m => !m.exposed.floor.by.includes("S"));
  b("doorway at a wall end", room(R, [part("P", [60, 0], [60, 96], 4, { door: { offset: 0, width: 30, height: 80 } })]), m => m.exposed.walls[0].exposed.value === 11520 - 4 * 16);
  b("partition end at an opening's edge", room(R, [part("P", [60, 0], [60, 48])], 96, [{ id: "o1", kind: "window", wallId: "w0", offset: 62, width: 20, height: 30, sill: 30 }]), m => m.exposed.walls[0].exposed.value === 11520 - 384 - 600);
  b("polygons touching at an edge (two partitions side by side)", room(R, [part("A", [20, 20], [20, 80]), part("B", [24, 30], [24, 70])]), m => m.exposed.floor.exposed.value === 11520 - 240 - 160);
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Order / ID independence.
function permuted(g, r) {
  const ids = g.partitions.map((_, i) => `z${(i * 7 + 3) % 97}-${Math.floor(r() * 1e6)}`);
  return { ...g, partitions: g.partitions.map((p, i) => ({ ...p, id: ids[i] })).reverse() };
}
function sameRoom(m, m2) {
  const v = [], list = x => [x.exposed.floor.exposed, x.exposed.ceiling.exposed, ...x.exposed.walls.map(w => w.exposed), x.exposed.wallsTotal, x.volume.occupied.finish.total, x.volume.occupied.glass.total, x.volume.netAir.total];
  list(m).forEach((a, t) => { const c = list(m2)[t]; if (a.status !== c.status || (a.value === null) !== (c.value === null) || (a.value !== null && !near(a.value, c.value, 1e-9))) v.push(`part ${t}`); });
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Random rooms (≥ 5000), reproducible (seeded).
const G = junctionRooms(20261218);
function surfaceRoom() {
  const g = G.randomRoom(), H = g.height;
  for (const p of g.partitions) {
    const l = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), top = p.height ?? H, z0 = p.float !== undefined ? top - p.float : 0;
    if (!p.door && !p.niche && G.rnd() < 0.2 && l > 6) {
      const w = Math.min(G.s16(4, 30), l), where = G.pick(["mid", "mid", "a", "b"]), off = where === "a" ? 0 : where === "b" ? l - w : G.s16(0, l - w);
      p.door = { offset: off, width: w, height: G.pick([top, Math.max(z0 + 1, G.s16(z0 + 10, top))]) };
    }
  }
  const Lx = g.walls[1].a.x, Wy = g.walls[2].a.y;
  if (G.rnd() < 0.2) {   // a bench, sometimes with something resting on it
    const y = G.s16(20, Wy - 20), x0 = G.s16(0, Lx / 3), x1 = G.s16(Lx / 2, Lx - 5), tb = G.s16(8, 16), hb = G.s16(14, 22);
    g.partitions.push(part("bench", [x0, y], [x1, y], tb, { height: hb }));
    const k = G.pick([0, 1, 1, 2]);
    for (let q = 0; q < k; q++) {
      const a = G.s16(x0, x1 - 10), b = G.s16(a + 5, x1), th = G.pick([0.5, 2, 4]), hp = G.pick([undefined, G.s16(hb + 20, H)]), top = hp ?? H;
      const r = part(`on${q}`, [a, y + G.s16(-tb / 2 + th / 2, tb / 2 - th / 2)], [b, y], th, { height: top, float: top - hb, ...(G.rnd() < 0.4 ? { glass: "panel" } : {}) });
      if (r.a.y !== r.b.y) r.b.y = r.a.y;
      if (G.rnd() < 0.25 && b - a > 8) r.door = { offset: G.s16(0, (b - a) / 2), width: G.s16(2, (b - a) / 2), height: G.s16(top - (top - hb) + 1, top) };
      g.partitions.push(r);
    }
  }
  if (G.rnd() < 0.1) { const x = G.s16(20, Lx - 20); g.partitions.push(part("slab", [x, G.s16(0, 20)], [x, G.s16(Wy / 2, Wy)], G.s16(3, 6), { float: G.s16(10, 30) })); }
  return g;
}
const rs = { measured: 0, invalid: 0, partitions: 0, permuted: 0, migrated: 0, migratedParts: 0 };
const samples = [], msamples = [];
while (rs.measured < 5000) {
  const g = surfaceRoom();
  // an opening or two on the walls
  for (const w of g.walls) if (G.rnd() < 0.25) { const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), wd = G.s16(10, Math.min(40, L / 2)), off = G.pick([0, G.s16(0, L - wd), L - wd]), kind = G.pick(["door", "window"]); g.openings.push({ id: `o${g.openings.length}`, kind, wallId: w.id, offset: off, width: wd, height: kind === "door" ? G.s16(60, 84) : G.s16(20, 40), sill: kind === "door" ? 0 : G.s16(20, 50) }); }
  if (validate(g).length) { rs.invalid++; continue; }
  const m = measureRoom({ geo: deepFreeze(roundTrip(g)) });
  const v = check(m, g);
  if (v.length) assert.fail(`random room ${JSON.stringify(g)}: ${v.slice(0, 6).join(", ")}`);
  n++; rs.measured++; rs.partitions += g.partitions.length;
  if (rs.measured % 5 === 0) {
    const g2 = permuted(g, G.rnd);
    if (!validate(g2).length) { const d = sameRoom(m, measureRoom({ geo: g2 })); if (d.length) assert.fail(`order / ID dependence ${JSON.stringify(g)}: ${d.slice(0, 3)}`); n++; rs.permuted++; }
  }
  if (samples.length < 800) samples.push({ g, m });
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Migrated rooms and 6. statuses from the record.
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
  const LG = generator(20261218);
  let seen = 0;
  while (rs.migratedParts < 1500 && seen < 60000) {
    const s0 = LG.survey();
    for (const r of s0.rooms) {
      seen++;
      if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1 || !r.walls) continue;
      const s = migrated(s0.rooms, r.id); if (!s) continue;
      const rec = recOf(s, r.id), g = rec.geo, m = measureRoom({ survey: s, roomId: r.id });
      if (validate(g).length || outOfRange(g)) continue;
      const ctx = ctxOf(rec, s.rooms.find(x => x.id === r.id)), v = check(m, g, ctx);
      if (v.length) assert.fail(`migrated room ${r.id}: ${v.slice(0, 6).join(", ")}`);
      if (msamples.length < 400) msamples.push({ g, m, ctx });
      n++; rs.migrated++; rs.migratedParts += g.partitions.length;
    }
  }
  ok(rs.migratedParts >= 1000, `migrated partitions (${rs.migratedParts})`);
  const w = (id, x1, y1, x2, y2, x = {}) => ({ id, x1, y1, x2, y2, th: 4, ...x });
  const mig = (walls, extra = {}) => { const sx2 = migrated([legacy({ walls, ...extra })]); ok(!!sx2, "migrated"); const mx = measureRoom({ survey: sx2, roomId: "r" }); const ctx = ctxOf(recOf(sx2), sx2.rooms[0]); eq(check(mx, recOf(sx2).geo, ctx), [], "record case"); msamples.push({ g: recOf(sx2).geo, m: mx, ctx }); return mx; };
  // default room height: room volume and full-height occupied volume provisional; the floor exact
  const dh = mig([w("a", 60, 0, 60, 96)], { height: "" });
  ok(dh.volume.gross.status === "provisional" && dh.volume.netAir.total.status === "provisional" && dh.partitions[0].volume.status === "provisional" && dh.exposed.floor.exposed.status === "exact", "default height: volumes provisional, floor exact");
  // tray ceiling: ceiling, room volume and net air unavailable — never 0, no known part for them
  const tr = migrated([legacy({ ceiling: { type: "tray" }, walls: [w("a", 60, 0, 60, 96)] })]);
  if (tr) { const mt = measureRoom({ survey: tr, roomId: "r" }); eq(check(mt, recOf(tr).geo, ctxOf(recOf(tr), tr.rooms[0])), [], "tray");
    ok(mt.exposed.ceiling.exposed.status === "unavailable" && mt.exposed.ceiling.exposed.value === null && mt.volume.netAir.total.status === "unavailable" && mt.volume.netAir.atMost === null, "tray: ceiling and net air unavailable, no atMost"); msamples.push({ g: recOf(tr).geo, m: mt, ctx: ctxOf(recOf(tr), tr.rooms[0]) }); }
  // a slab measured from an assumed room height: whether it meets the floor rests on the assumption
  const sl = mig([w("a", 60, 0, 60, 96, { float: 30 })], { height: "" });
  ok(sl.exposed.floor.exposed.status === "provisional", "a slab with an assumed bottom: floor provisional");
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Mutants.
{
  const has = f => samples.filter(s => f(s.m));
  const gold = (gs, H = 96, ops = []) => { const g = room(R, gs, H, ops); return { g, m: measureRoom({ geo: g }) }; };
  const door = gold([part("P", [60, 0], [60, 96], 4, { door: { offset: 30, width: 30, height: 80 } })]);
  const full = gold([part("P", [60, 0], [60, 96])]), slab = gold([part("S", [60, 0], [60, 96], 4, { float: 20 })]);
  const glass = gold([part("B", [0, 40], [60, 40], 12, { height: 18 }), part("G", [0, 40], [60, 40], 0.5, { height: 96, float: 78, glass: "panel" }), part("F", [100, 0], [100, 96], 0.5, { glass: "panel" })]);
  const behind = gold([part("P", [60, 0], [60, 48])], 96, [{ id: "o1", kind: "door", wallId: "w0", offset: 50, width: 30, height: 80, sill: 0 }]);
  const ell = gold([part("A", [20, 20], [20, 80]), part("B", [20, 80], [80, 80])]), ex = gold([part("A", [60, 0], [60, 96]), part("B", [0, 48], [120, 48], 4, { height: 42 })]);
  const niche = gold([part("P", [60, 0], [60, 96], 4, { niche: { offset: 20, width: 10, height: 20, sill: 30, side: 1 } })]);
  const along = gold([part("P", [2, 10], [2, 80])]);
  const set = (q, v2) => { q.value = v2; };
  const mutants = {
    "doorway footprint counted as covered floor": [[door], m => { set(m.exposed.floor.exposed, 11136); }],
    "opening ∪ contact taken as a sum": [[behind], m => { set(m.exposed.walls[0].exposed, 11520 - 2400 - 384); }],
    "glass ignored on the floor": [[glass], m => { set(m.exposed.floor.exposed, m.exposed.floor.exposed.value + 48); }],
    "glass volume in finish": [[glass], m => { set(m.volume.occupied.finish.total, m.volume.occupied.finish.total.value + m.volume.occupied.glass.total.value); }],
    "slab on the floor": [[slab], m => { set(m.exposed.floor.exposed, 11136); }],
    "full-height top not on the ceiling": [[full], m => { set(m.exposed.ceiling.exposed, 11520); }],
    "occupied without the doorway box": [[door], m => { set(m.partitions[0].volume, 36864); }],
    "L corner counted twice": [[ell], m => { set(m.exposed.floor.exposed, m.exposed.floor.exposed.value - 16); }],
    "X crossing counted twice": [[ex], m => { set(m.volume.occupied.finish.total, m.volume.occupied.finish.total.value + 16 * 42); }],
    "niche volume assumed": [[niche], m => { const p = m.partitions[0]; p.volume = { ...p.volume, value: 36864 - 200 * 2, status: "exact", reasons: [] }; }],
    "known occupied shown as the total": [[niche], m => { const t = m.volume.occupied.finish; t.total = { ...t.known, status: "exact", reasons: [] }; }],
    "atMost shown as net air": [[niche], m => { m.volume.netAir.total = { ...m.volume.netAir.atMost, status: "exact", reasons: [] }; m.volume.netAir.atMost = null; }],
    "unknown replaced by zero": [[niche], m => { const p = m.partitions[0]; p.volume = { ...p.volume, value: 0, status: "exact", reasons: [] }; }],
    "tray ceiling exact": [msamples.filter(s => s.m.exposed.ceiling.exposed.status === "unavailable" && s.ctx.tray !== "exact"), m => { const c = m.exposed.ceiling.exposed; c.value = m.grossFloor.value; c.status = "exact"; c.reasons = []; }],
    "assumed height exact": [msamples.filter(s => s.m.volume.netAir.total.status === "provisional"), m => { const t = m.volume.netAir.total; t.status = "exact"; t.reasons = []; }],
    "negative exposed clamped": [[gold([part("P", [60, 0], [60, 96])])], m => { set(m.exposed.floor.exposed, 0); }],
    "wall behind a face left uncovered": [[along], m => { set(m.exposed.walls[3].exposed, 9216); }],
    "solid overlap hidden in a sum": [has(m => m.volume.occupied.finish.total.status === "exact" && m.partitions.length > 1), m => { set(m.volume.occupied.finish.total, m.volume.occupied.finish.total.value + 1); }],
  };
  for (const [name, [pool, mut]] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    for (const smp of pool.slice(0, 200)) {
      const m = roundTrip(smp.m);
      if (mut(m, smp.g) === false) continue;
      tried++;
      if (check(m, smp.g, smp.ctx ?? {}, false).length) caught++;
    }
    cover.mutants[name] = `${caught}/${tried}`;
    ok(tried > 0 && caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Report.
const fmt = o => Object.entries(o).sort().map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`geo stage C3c: ${rs.measured} random rooms (${rs.partitions} partitions; ${rs.invalid} generated invalid skipped; ${rs.permuted} re-measured reversed / renamed); ${rs.migrated} migrated rooms (${rs.migratedParts} partitions)`);
console.log(`geo stage C3c: cases — ${fmt(cover.kind)}`);
console.log(`geo stage C3c: reasons — ${fmt(cover.code)}`);
console.log(`geo stage C3c: statuses — ${fmt(cover.status)}`);
console.log(`geo stage C3c: boundaries — ${cover.boundary.length}: ${cover.boundary.join("; ")}`);
console.log(`geo stage C3c: mutants — ${fmt(cover.mutants)}`);
console.log(`geo stage C3c: ${n} checks passed`);
