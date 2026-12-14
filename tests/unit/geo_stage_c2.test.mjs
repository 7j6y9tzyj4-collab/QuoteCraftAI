// QuoteMaister Geometry Engine v2 — Stage C2 tests: walls and openings (owner, 13 December 2026; plan: issue #36).
// Every expected number and status comes from the independent oracle (tests/unit/geo/measureOracle.mjs: exact
// rationals, exact rectangle unions, high-precision lengths, its own reading of the record) or is worked out by hand.
//   1. hand goldens      2. tolerance band (overlaps / protrusions)   3. invalid openings   4. metamorphic
//   5. statuses from the record (Q2–Q5, all C1 rules)   6. random canonical rooms   7. every ready migrated room
//   8. special IDs, links, many openings   9. fuzzed records   10. mutants   11. report
import assert from "node:assert/strict";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { validate } from "../../lib/geo/check.ts";
import { migrateRoom } from "../../lib/geo/migrate/migrate.ts";
import { generator, rng } from "./geo/legacyGen.mjs";
import { Q, ABS, close, KINDS, wallsAndOpenings, openingCoverage, expectedC2, coverageEffects, outOfRange } from "./geo/measureOracle.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const NOW = "2026-12-13T15:00:00Z";
const cover = { status: {}, reason: {}, rooms: {}, mutants: {}, band: {} };
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };
const roundTrip = x => JSON.parse(JSON.stringify(x));
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
function jsonIssues(x, path = "$", out = []) {
  if (typeof x === "number") { if (!Number.isFinite(x)) out.push(`${path}=${x}`); }
  else if (Array.isArray(x)) x.forEach((v, i) => (v === undefined ? out.push(`${path}[${i}]`) : jsonIssues(v, `${path}[${i}]`, out)));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (v !== undefined) jsonIssues(v, `${path}.${k}`, out);
  return out;
}
const room = (pts, height = 96, openings = []) => ({ version: 2, height, walls: pts.map((a, i) => ({ id: `w${i}`, a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })), openings, partitions: [] });
const rect = (L, W, H = 96, openings = []) => room([[0, 0], [L, 0], [L, W], [0, W]], H, openings);
const op = (id, kind, wallId, offset, width, height, sill = kind === "window" ? 30 : 0) => ({ id, kind, wallId, offset, width, height, sill });

// ---- the full C2 check ------------------------------------------------------------------------------------------
const qv = (v, q, label, x, exact) => {
  if (q.status !== exact) v.push(`${label}: status ${q.status} ≠ ${exact}`);
  if (q.status === "unavailable" ? q.value !== null : typeof q.value !== "number") v.push(`${label}: value with status ${q.status}`);
  if (q.status !== "exact" && !q.reasons.length) v.push(`${label}: no reason`);
  if (q.status === "exact" && q.reasons.length) v.push(`${label}: exact with reasons`);
  if (q.value !== null && x && !close(q.value, x, ABS.area)) v.push(`${label}: ${q.value} ≠ ${x.num()}`);
  if (q.value !== null && q.value < 0) v.push(`${label}: negative`);
};
function check(m, geo, exp, note = true) {
  const v = [];
  if (exp.unavailable) {
    for (const w of m.walls) if (w.gross.value !== null || w.netOfOpenings.value !== null) v.push("walls valued while unavailable");
    if (m.openings.some(o => o.area.value !== null) || m.totals.wallsNetOfOpenings.value !== null || m.totals.openings.union.value !== null) v.push("valued while unavailable");
    if (m.totals.wallsGross.status !== "unavailable") v.push("totals not unavailable");
    return v;
  }
  const x = wallsAndOpenings(geo);
  if (m.walls.length !== geo.walls.length || m.walls.some((w, i) => w.id !== geo.walls[i].id)) return ["walls: ids / order"];
  m.walls.forEach((w, i) => {
    const e = x.walls[i], s = exp.walls[w.id];
    qv(v, w.gross, `${w.id}.gross`, e.gross, s.gross);
    for (const k of ["nominal", "inWall", "union", "protrusion", "overlap"]) qv(v, w.openings[k], `${w.id}.openings.${k}`, e[k], s.openings);
    for (const k of KINDS) for (const f of ["nominal", "union"]) qv(v, w.byKind[k][f], `${w.id}.${k}.${f}`, e.byKind[k][f], s.openings);
    qv(v, w.crossKind, `${w.id}.crossKind`, e.crossKind, s.openings);
    qv(v, w.netOfOpenings, `${w.id}.net`, e.net.cmp(Q.int(0)) < 0 ? Q.int(0) : e.net, s.net);
    if (JSON.stringify(w.openingIds) !== JSON.stringify(e.ids)) v.push(`${w.id}: opening ids ${w.openingIds} ≠ ${e.ids}`);
    if (note) { hit(cover.status, `wall.gross/${w.gross.status}`); hit(cover.status, `wall.openings/${w.openings.union.status}`); hit(cover.status, `wall.net/${w.netOfOpenings.status}`); }
  });
  if (m.openings.length !== geo.openings.length) v.push("openings: count");
  m.openings.forEach((o, j) => {
    const g = geo.openings[j], e = x.openings[j];
    if (o.id !== g.id || o.kind !== g.kind || o.wallId !== g.wallId || o.width !== g.width || o.height !== g.height || o.sill !== g.sill) v.push(`opening ${g.id}: identity / link`);
    qv(v, o.area, `opening ${g.id}`, e.area, exp.opening[g.id]);
    if (note) hit(cover.status, `opening/${o.area.status}`);
  });
  const t = m.totals, et = x.totals, st = exp.totals;
  qv(v, t.wallsGross, "totals.gross", et.gross, st.gross);
  for (const k of ["nominal", "inWall", "union", "protrusion", "overlap"]) qv(v, t.openings[k], `totals.openings.${k}`, et[k], st.openings);
  for (const k of KINDS) for (const f of ["nominal", "union"]) qv(v, t.byKind[k][f], `totals.${k}.${f}`, et.byKind[k][f], st.openings);
  qv(v, t.crossKind, "totals.crossKind", et.crossKind, st.openings);
  qv(v, t.wallsNetOfOpenings, "totals.net", et.net, st.net);
  for (const [k, q] of Object.entries(m.later)) if (q.value !== null || q.status !== "unavailable" || !/^planned-c3(b2|c)$/.test(q.reasons[0]?.code ?? "")) v.push(`later ${k} not planned-c3b/c3c`);
  if (jsonIssues(m).length) v.push(`JSON ${jsonIssues(m).slice(0, 3)}`);
  if (JSON.stringify(roundTrip(m)) !== JSON.stringify(m)) v.push("JSON round trip");
  if (note) for (const q of [t.wallsGross, t.openings.union, t.wallsNetOfOpenings]) for (const r of q.reasons) hit(cover.reason, r.code);
  return v;
}
const EXP = geo => expectedC2({ geo });
const clean = (geo, label) => { deepFreeze(geo); const m = measureRoom({ geo }); eq(check(m, geo, EXP(geo)), [], label); return m; };

// ---------------------------------------------------------------------------------------------------------------
// 1. Hand goldens.
{
  const g = rect(120, 144, 96, [op("d", "door", "w0", 10, 32, 80), op("win", "window", "w1", 20, 36, 48, 36)]);
  const m = clean(g, "120×144×96, door + window");
  eq([m.walls[0].gross.value, m.walls[0].openings.union.value, m.walls[0].netOfOpenings.value], [11520, 2560, 8960], "wall A: 11 520 − 2 560 = 8 960");
  eq([m.walls[1].gross.value, m.walls[1].openings.union.value, m.walls[1].netOfOpenings.value], [13824, 1728, 12096], "wall B: 13 824 − 1 728 = 12 096");
  eq([m.totals.wallsGross.value, m.totals.openings.union.value, m.totals.wallsNetOfOpenings.value], [50688, 4288, 46400], "totals: 50 688 − 4 288 = 46 400 sq in (322.22 sq ft)");
  eq([m.totals.byKind.door.union.value, m.totals.byKind.window.union.value, m.totals.byKind.passage.union.value], [2560, 1728, 0], "by kind");
  eq([m.walls[2].openings.union.value, m.walls[2].openings.union.status], [0, "exact"], "a wall with no openings: 0, exact (none missing)");
  eq([m.totals.openings.overlap.value, m.totals.openings.protrusion.value, m.totals.crossKind.value], [0, 0, 0], "no corrections");
  const p = clean(rect(120, 96, 96, [op("p", "passage", "w0", 40, 36, 84)]), "passage");
  eq(p.totals.byKind.passage.union.value, 3024, "passage 36×84 = 3 024");
  const diag = clean(room([[0, 0], [72, 0], [120, 36], [120, 96], [0, 96]], 96, [op("d", "door", "w1", 10, 32, 80)]), "door on a 60\" diagonal");
  eq([diag.walls[1].gross.value, diag.walls[1].netOfOpenings.value], [5760, 3200], "diagonal: 60×96 = 5 760, net 3 200");
  const niche = clean(room([[0, 0], [50, 0], [50, -10], [70, -10], [70, 0], [120, 0], [120, 96], [0, 96]], 96, [op("w", "window", "w2", 4, 12, 30, 30)]), "window on a niche wall");
  eq([niche.walls[2].gross.value, niche.walls[2].netOfOpenings.value], [1920, 1560], "niche back wall 20×96 = 1 920 − 360");
  const edge = clean(rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 40), op("b", "window", "w0", 40, 30, 40)]), "edge to edge");
  eq([edge.walls[0].openings.union.value, edge.walls[0].openings.overlap.value], [2400, 0], "edge to edge: union = sum, no overlap");
  const ends = clean(rect(120, 96, 96, [op("a", "door", "w0", 0, 30, 80), op("b", "door", "w0", 90, 30, 80)]), "openings at both wall ends");
  eq(ends.walls[0].openings.protrusion.value, 0, "both ends: no protrusion");
  clean(rect(120, 96, 96, [op("t", "window", "w0", 10, 30, 46, 50)]), "window up to the ceiling");
  const full = clean(rect(120, 96, 96, [op("f", "passage", "w0", 0, 120, 96)]), "a passage over the whole wall");
  eq(full.walls[0].netOfOpenings.value, 0, "whole wall open: net 0, never negative");
  const mixed = clean(rect(240, 96, 96, [op("d1", "door", "w0", 10, 32, 80), op("win1", "window", "w0", 60, 40, 30, 40), op("d2", "door", "w0", 110, 30, 80), op("p1", "passage", "w0", 150, 48, 84)]), "four openings, three kinds on one wall");
  eq(mixed.walls[0].openingIds, ["d1", "win1", "d2", "p1"], "opening ids in offset order");
}

// ---------------------------------------------------------------------------------------------------------------
// 2. The tolerance band: Stage A accepts overlaps / protrusions up to 1e-6"; C2 deducts the union, shows corrections.
const band = {
  "horizontal overlap 1e-6, two kinds": () => rect(120, 96, 96, [op("d", "door", "w0", 10, 30, 80), op("w", "window", "w0", 40 - 1e-6, 30, 40, 20)]),
  "horizontal overlap 0.5e-6, same kind": () => rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 40), op("b", "window", "w0", 40 - 0.5e-6, 30, 40)]),
  "vertical overlap 1e-6": () => rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 30, 10), op("b", "window", "w0", 10, 30, 30, 40 - 1e-6)]),
  "triple overlap": () => rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 30, 10), op("b", "window", "w0", 40 - 1e-6, 30, 30, 10), op("c", "window", "w0", 10, 60, 30, 40 - 1e-6)]),
  "past the wall start": () => rect(120, 96, 96, [op("a", "door", "w0", -1e-6, 30, 80)]),
  "past the wall end": () => rect(120, 96, 96, [op("a", "door", "w0", 90 + 1e-6, 30, 80)]),
  "past the ceiling": () => rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 46 + 1e-6, 50)]),
  "past the end and overlapping": () => rect(120, 96, 96, [op("a", "door", "w0", 60, 30 + 1e-6, 80), op("b", "passage", "w0", 90, 30 + 1e-6, 84)]),
  "on a diagonal, overlapping": () => room([[0, 0], [72, 0], [120, 36], [120, 96], [0, 96]], 96, [op("a", "door", "w1", 0, 30, 80), op("b", "window", "w1", 30 - 1e-6, 30 + 1e-6, 40, 30)]),
};
for (const [label, mk] of Object.entries(band)) {
  const g = mk();
  const errs = validate(g);
  if (errs.length) assert.fail(`band case "${label}" is refused by Stage A: ${errs}`);
  const m = clean(g, `band: ${label}`);
  const x = wallsAndOpenings(g);
  const corr = m.totals.openings.overlap.value + m.totals.openings.protrusion.value + Math.abs(m.totals.crossKind.value);
  ok(corr > 0 || x.totals.overlap.n === 0n, `band: ${label} — a correction is shown`);
  ok(m.totals.openings.union.value <= m.totals.openings.nominal.value, `band: ${label} — union ≤ nominal (nothing twice)`);
  hit(cover.band, label);
}
{
  // corrections depend on sizes and counts: 40 windows 200" tall, each overlapping the next by 0.5e-6", give an overlap
  // correction of 39 × 0.5e-6 × 200 = 3.9e-3 sq in — far above any fixed "1e-4" bound
  const many = [];
  for (let k = 0; k < 40; k++) many.push(op(`o${k}`, "window", "w0", k * (30 - 0.5e-6), 30, 200, 10));
  const gMany = rect(1300, 96, 240, many);
  eq(validate(gMany), [], "40 overlapping in the band: accepted by Stage A");
  const mMany = clean(gMany, "40 overlapping in the band");
  ok(Math.abs(mMany.totals.openings.overlap.value - 39 * 0.5e-6 * 200) < 1e-6 && mMany.totals.openings.overlap.value > 1e-4, `overlap correction as computed: ${mMany.totals.openings.overlap.value} sq in`);
  hit(cover.band, "40 in the band");
  // just outside the band: refused by Stage A, not measured, nothing clipped
  for (const [label, g] of [["overlap 1.5e-6", rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 40), op("b", "window", "w0", 40 - 1.5e-6, 30, 40)])], ["past the end 1.5e-6", rect(120, 96, 96, [op("a", "door", "w0", 90 + 1.5e-6, 30, 80)])], ["past the ceiling 1.5e-6", rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 46 + 1.5e-6, 50)])]]) {
    const m = measureRoom({ geo: deepFreeze(g) });
    eq(check(m, g, { unavailable: true }), [], `outside the band: ${label}`);
    ok(m.reasons.some(r => r.code === "invalid-geometry"), `outside the band: ${label} — invalid, nothing clipped`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Invalid openings: never measured, never clipped, never 0.
for (const [label, g] of Object.entries({
  "overlap 1/16": rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 40), op("b", "window", "w0", 40 - 1 / 16, 30, 40)]),
  "1/16 past the wall": rect(120, 96, 96, [op("a", "door", "w0", 90 + 1 / 16, 30, 80)]),
  "taller than the room": rect(120, 96, 96, [op("a", "window", "w0", 10, 30, 70, 30)]),
  "door off the floor": rect(120, 96, 96, [op("a", "door", "w0", 10, 30, 80, 5)]),
  "unknown wall": rect(120, 96, 96, [op("a", "door", "wX", 10, 30, 80)]),
  "unknown kind": rect(120, 96, 96, [{ ...op("a", "door", "w0", 10, 30, 80), kind: "hatch" }]),
  "zero width": rect(120, 96, 96, [op("a", "window", "w0", 10, 0, 40)]),
})) {
  const m = measureRoom({ geo: deepFreeze(g) });
  eq(check(m, g, { unavailable: true }), [], `invalid: ${label}`);
  hit(cover.rooms, "invalid opening");
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Metamorphic relations.
const R = rng(20261214);
const int = (a, b) => a + Math.floor(R() * (b - a + 1));
const s16 = (a, b) => int(a * 16, b * 16) / 16;
const pick = a => a[Math.floor(R() * a.length)];
function randomPts() {
  const kind = pick(["rect", "notched", "star", "slanted", "niche"]);
  if (kind === "rect") { const L = s16(60, 600), W = s16(60, 480); return [[0, 0], [L, 0], [L, W], [0, W]]; }
  if (kind === "slanted") { const L = s16(90, 400), W = s16(80, 300), c = s16(12, Math.min(L, W) / 2); return [[0, 0], [L, 0], [L, W - c], [L - c, W], [0, W]]; }
  if (kind === "niche") { const L = s16(120, 400), W = s16(96, 300), a = s16(10, L / 3), w = s16(24, L / 3), d = s16(6, 30); return [[0, 0], [a, 0], [a, -d], [a + w, -d], [a + w, 0], [L, 0], [L, W], [0, W]]; }
  if (kind === "notched") { const L = s16(120, 600), W = s16(100, 480), a = s16(12, L / 3), b = s16(12, W / 3); return [[0, 0], [L - a, 0], [L - a, b], [L, b], [L, W], [0, W]]; }
  const k = int(4, 10), angs = Array.from({ length: k }, (_, i) => (i + 0.2 + 0.6 * R()) * 2 * Math.PI / k);
  return angs.map(t => { const r = s16(80, 300); return [Math.round(r * Math.cos(t) * 16) / 16, Math.round(r * Math.sin(t) * 16) / 16]; });
}
/** Openings valid by construction: per wall, left to right with gaps (sometimes touching), sizes under the ceiling. */
function furnish(g, max = 8, uid = "o") {
  const out = [];
  let c = 0;
  for (const w of g.walls) {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    let at = R() < 0.3 ? 0 : s16(0, 12);
    while (out.length < max && R() < 0.6) {
      const width = s16(12, 48);
      if (at + width > L) break;
      const kind = pick(KINDS), height = kind === "window" ? s16(12, Math.min(60, g.height - 1)) : s16(60, Math.min(84, g.height)), sill = kind === "window" ? s16(0, g.height - height) : 0;
      out.push(op(`${uid}${c++}`, kind, w.id, at, width, height, sill));
      at += width + (R() < 0.3 ? 0 : s16(1, 30));
    }
  }
  return { ...g, openings: out };
}
let metamorphic = 0;
for (let t = 0; t < 300; t++) {
  const pts = randomPts(), H = s16(72, 120), g = furnish(room(pts, H));
  if (validate(g).length || !g.openings.length) continue;
  const m = measureRoom({ geo: g });
  const sameAreas = (g2, label) => {
    if (validate(g2).length) return;
    const m2 = measureRoom({ geo: g2 });
    eq([m2.totals.openings.union.value, m2.totals.openings.nominal.value], [m.totals.openings.union.value, m.totals.openings.nominal.value], `metamorphic ${label}: openings exactly`);
    ok(Math.abs(m2.totals.wallsNetOfOpenings.value - m.totals.wallsNetOfOpenings.value) <= 1e-6, `metamorphic ${label}: net`);
    metamorphic++;
  };
  sameAreas({ ...g, walls: g.walls.map(w => ({ ...w, a: { x: w.a.x + 1000, y: w.a.y - 500 }, b: { x: w.b.x + 1000, y: w.b.y - 500 } })) }, "translation");
  sameAreas({ ...g, walls: g.walls.map(w => ({ ...w, a: { x: -w.a.y, y: w.a.x }, b: { x: -w.b.y, y: w.b.x } })) }, "90° rotation");
  sameAreas({ ...g, walls: [...g.walls.slice(1), g.walls[0]] }, "another start wall");
  // moving an opening along its wall (still valid) changes nothing
  const o0 = g.openings[0], L0 = (w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y))(g.walls.find(w => w.id === o0.wallId));
  const moved = { ...g, openings: g.openings.map(o => (o === o0 ? { ...o, offset: Math.max(0, Math.min(L0 - o.width, o.offset + s16(-6, 6))) } : o)) };
  sameAreas(moved, "an opening moved along its wall");
  // a kind change moves the area between categories only
  if (o0.kind !== "window" && o0.sill === 0) {
    const nk = o0.kind === "door" ? "passage" : "door", g2 = { ...g, openings: g.openings.map(o => (o === o0 ? { ...o, kind: nk } : o)) };
    if (!validate(g2).length) { const m2 = measureRoom({ geo: g2 }); eq(m2.totals.openings.union.value, m.totals.openings.union.value, "kind change: union unchanged"); ok(Math.abs(m2.totals.byKind[nk].nominal.value - m.totals.byKind[nk].nominal.value - o0.width * o0.height) <= 1e-6, "kind change: the area moves to the new kind"); metamorphic++; }
  }
  // removing an opening raises its wall's net by exactly its area
  const g3 = { ...g, openings: g.openings.slice(1) }, m3 = measureRoom({ geo: g3 }), wi = g.walls.findIndex(w => w.id === o0.wallId);
  ok(Math.abs(m3.walls[wi].netOfOpenings.value - m.walls[wi].netOfOpenings.value - o0.width * o0.height) <= 1e-6, "removing an opening raises its wall's net by its area"); metamorphic++;
  // scaling by 2: areas ×4
  const k2 = { ...g, height: g.height * 2, walls: g.walls.map(w => ({ ...w, a: { x: w.a.x * 2, y: w.a.y * 2 }, b: { x: w.b.x * 2, y: w.b.y * 2 } })), openings: g.openings.map(o => ({ ...o, offset: o.offset * 2, width: o.width * 2, height: o.height * 2, sill: o.sill * 2 })) };
  if (!validate(k2).length) { const m4 = measureRoom({ geo: k2 }); eq(m4.totals.openings.union.value, m.totals.openings.union.value * 4, "scaling by 2: openings ×4"); metamorphic++; }
}
ok(metamorphic > 800, `metamorphic relations (${metamorphic})`);

// ---------------------------------------------------------------------------------------------------------------
// 5. Statuses from the record: Q2–Q5 and every C1 rule.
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
function gateCase(label, s, flags = {}, id = "r") {
  const rec = recOf(s, id), g = rec.geo, m = measureRoom({ survey: deepFreeze(s), roomId: id });
  const lr = s.rooms.find(r => r.id === id);
  const exp = (validate(g).length || outOfRange(g)) ? { unavailable: true } : expectedC2({ geo: g, flags, effects: coverageEffects(rec, lr), cov: openingCoverage(rec, lr) });
  eq(check(m, g, exp), [], `record: ${label}`);
  hit(cover.rooms, `record ${label}`);
  return m;
}
{
  const base = [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.2 }, { id: "w", name: "Window", w: "36", h: "40", count: 1, wall: "B", t: 0.5, sill: 30 }];
  const s = migrated([legacy({ openings: base })]);
  const cur = gateCase("current", s);
  ok(cur.totals.wallsNetOfOpenings.status === "exact" && cur.openings.every(o => o.area.sources.length > 0), "current: exact; every opening cites its source");
  const skip = migrated([legacy({ openings: [...base, { id: "z", name: "Door", w: "30", h: "80", count: 1, wall: "Z" }] })], "r", q => (q.id.endsWith("/place") ? "skip" : q.options[0]));
  const sm = gateCase("an opening not placed (Q2)", skip);
  ok(sm.totals.wallsGross.status === "exact" && sm.totals.openings.union.status === "provisional" && sm.walls.every(w => w.netOfOpenings.status === "provisional"), "Q2: gross exact; openings, kinds, net provisional");
  ok(sm.walls[2].openings.union.value === 0 && sm.walls[2].openings.union.status === "provisional", "Q2: a wall with no known opening is 0 provisional, not 0 exact");
  const summ = migrated([legacy({ openings: [{ id: "m", name: "Window", w: "1", h: "10", count: 60, wall: "A" }] })], "r", q => (q.id.endsWith("/count") ? "one" : q.options[0]));
  if (summ) gateCase("summarized copies (Q2)", summ);
  const part = migrated([legacy({ openings: [{ id: "p", name: "Window", w: "30", h: "70", count: 1, wall: "A", t: 0.5, sill: 40 }] })], "r", q => (q.id.endsWith("/height") ? "as-drawn" : q.options[0]));
  if (part) { const pm = gateCase("a partial opening (Q3)", part); ok(pm.openings[0].area.status === "provisional" && pm.walls[0].openings.union.status === "provisional" && pm.walls[1].openings.union.status === "exact", "Q3: the opening, its wall and the totals provisional; other walls exact"); }
  const tray = migrated([legacy({ openings: base, ceiling: { tiers: [{}] } })]);
  const tm = gateCase("tray ceiling (Q4)", tray);
  ok(tm.walls[0].gross.status === "provisional" && tm.openings.every(o => o.area.status === "exact"), "Q4: wall gross provisional (wall height not certain), opening sizes exact");
  const noH = migrated([legacy({ height: "", openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.2 }, { id: "w", name: "Window", w: "36", h: "40", count: 1, wall: "B", t: 0.5 }] })]);
  const hm = gateCase("default height (Q5)", noH);
  ok(hm.walls[0].gross.status === "provisional" && hm.openings.every(o => o.area.status === "exact") && hm.walls[1].openings.union.status === "provisional" && hm.walls[0].openings.union.status === "exact", "Q5: wall areas provisional; areas exact; a default sill (from the assumed height) makes its wall's union provisional");
  const edited = { ...s, rooms: [{ ...s.rooms[0], geo: { ...recOf(s), geo: { ...recOf(s).geo, height: 100 } } }] };
  ok(gateCase("edited", edited, { edited: true }).totals.wallsGross.status === "provisional", "edited: provisional");
  const both = { ...edited, rooms: [{ ...edited.rooms[0], length: "130" }] };
  ok(gateCase("stale + edited", both, { edited: true, stale: true }).totals.wallsGross.reasons.some(r => r.code === "record-conflict"), "conflict kept");
  const dmg = { ...s, rooms: [{ ...s.rooms[0], geo: { ...recOf(s), sources: "x" } }] };
  ok(measureRoom({ survey: dmg, roomId: "r" }).totals.wallsGross.status === "unavailable", "damaged record: unavailable");
  // Codex C2-1: an unreadable openings list (not a list) — stated directly, independent of the oracle
  for (const [label, bad] of [["an object", { d: { w: "32" } }], ["a string", "door"], ["a number", 3]]) {
    const sb = migrated([legacy({ openings: bad })]);
    const mb = measureRoom({ survey: sb, roomId: "r" });
    ok(mb.totals.wallsGross.status === "exact" && mb.totals.wallsGross.value === 41472, `openings list ${label}: gross exact (41 472)`);
    ok(mb.totals.openings.union.status === "provisional" && mb.totals.wallsNetOfOpenings.status === "provisional" && mb.walls.every(w => w.netOfOpenings.status === "provisional" && w.openings.union.status === "provisional"), `openings list ${label}: openings and net provisional, never 0 exact`);
    ok(mb.totals.byKind.door.union.status === "provisional" && mb.totals.wallsNetOfOpenings.reasons.some(r => r.code === "opening-missing" && /unreadable/.test(r.text)), `openings list ${label}: kinds provisional, reason names the unreadable list`);
    gateCase(`openings list ${label}`, sb);
  }
  // the openings list absent, unreadable or partly damaged: never 0 exact; gross stays exact (owner, after C2-1)
  const listCases = {
    "absent (undefined)": legacy({ openings: undefined }), "null": legacy({ openings: null }), "[null]": legacy({ openings: [null] }), "['x']": legacy({ openings: ["x"] }),
    "[{}]": legacy({ openings: [{}] }), "valid + null + text + {}": legacy({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A" }, null, "x", {}] }),
    "an element without a width": legacy({ openings: [{ id: "d", name: "Door", h: "80", count: 1, wall: "A" }] }), "an element with a damaged count": legacy({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: "abc", wall: "A" }] }),
  };
  for (const [label, lr] of Object.entries(listCases)) {
    const sl = migrated([lr], "r", q => q.options[q.options.length - 1]);
    if (!sl) { hit(cover.rooms, `openings list ${label}: not migrated`); continue; }
    const ml = measureRoom({ survey: sl, roomId: "r" });
    ok(ml.totals.wallsGross.status === "exact" && ml.totals.openings.union.status === "provisional" && ml.totals.wallsNetOfOpenings.status === "provisional" && ml.walls.every(w => w.openings.union.status !== "exact"), `openings list ${label}: gross exact, openings / net provisional, no wall 0 exact`);
    gateCase(`openings list ${label}`, sl);
  }
  // a canonical room's own empty list IS the model's statement: 0 exact
  eq(measureRoom({ geo: rect(120, 96) }).totals.openings.union.status, "exact", "canonical room with an empty openings list: 0 exact");
  const none = migrated([legacy()]);
  const nm = gateCase("no openings", none);
  ok(nm.totals.openings.union.value === 0 && nm.totals.openings.union.status === "exact", "confirmed absence: 0 exact");
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Seeded random canonical rooms.
const rs = { measured: 0, invalid: 0, openings: 0, migrated: 0 };
const samples = [];
while (rs.measured < 5000) {
  let g = furnish(room(randomPts(), R() < 0.5 ? s16(72, 144) : 72 + R() * 60));
  if (R() < 0.2) { const dx = int(-9000, 9000), dy = int(-9000, 9000); g = { ...g, walls: g.walls.map(w => ({ ...w, a: { x: w.a.x + dx, y: w.a.y + dy }, b: { x: w.b.x + dx, y: w.b.y + dy } })) }; }
  if (validate(g).length) { rs.invalid++; continue; }
  deepFreeze(g);
  const m = measureRoom({ geo: g });
  const v = check(m, g, EXP(g));
  if (v.length) assert.fail(`random room: ${v.slice(0, 6).join(", ")}\n${JSON.stringify(g)}`);
  n++; rs.measured++; rs.openings += g.openings.length; hit(cover.rooms, "random canonical");
  if (samples.length < 300 && g.openings.length) samples.push({ g, m });
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Every ready migrated room of the Stage B generator (openings of every disposition).
{
  const G = generator(20261213);
  let seen = 0;
  while (seen < 5000) {
    const s0 = G.survey();
    for (const r of s0.rooms) {
      seen++;
      if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1) continue;
      const s = migrated(s0.rooms, r.id);
      if (!s) continue;
      const rec = recOf(s, r.id), g = rec.geo, m = measureRoom({ survey: s, roomId: r.id });
      const exp = (validate(g).length || outOfRange(g)) ? { unavailable: true } : expectedC2({ geo: g, effects: coverageEffects(rec, s.rooms.find(x => x.id === r.id)), cov: openingCoverage(rec, s.rooms.find(x => x.id === r.id)) });
      const v = check(m, g, exp);
      if (v.length) assert.fail(`migrated room ${r.id}: ${v.slice(0, 6).join(", ")}`);
      n++; rs.migrated++; hit(cover.rooms, `migrated ${m.totals.wallsNetOfOpenings.status}`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Special IDs, links, many openings.
{
  const ids = ["__proto__", "constructor", "a b/c#1", "ключ", "toString"];
  const g = rect(400, 96, 96, ids.map((id, k) => op(id, k % 2 ? "window" : "door", "w0", 10 + k * 60, 40, k % 2 ? 30 : 80, k % 2 ? 30 : 0)));
  const m = clean(g, "special opening IDs");
  eq(m.walls[0].openingIds, ids, "special IDs kept, in order, on their wall");
  ok(Object.getPrototypeOf({}) === Object.prototype && !Object.prototype.polluted, "no prototype pollution");
  const wid = { ...rect(120, 96), walls: rect(120, 96).walls.map((w, i) => ({ ...w, id: ["__proto__", "x y", "ключ", "constructor"][i] })) };
  wid.openings = [op("d", "door", "x y", 10, 30, 80)];
  const mw = clean(wid, "special wall IDs");
  ok(mw.walls[1].openingIds[0] === "d" && mw.openings[0].wallId === "x y", "the opening is linked to its wall by ID");
  // many openings on one long wall: no drift
  const many = [];
  for (let k = 0; k < 290; k++) many.push(op(`m${k}`, pick(KINDS), "w0", k * 40 + 0.1 * (k % 7), 36 + (k % 3) / 16, 60 + (k % 5), 0));
  many.forEach(o => { if (o.kind === "window") { o.height = 30; o.sill = 20; } });
  const gm = rect(11800, 120, 96, many);
  const errs = validate(gm);
  if (errs.length) assert.fail(`many openings refused: ${errs.slice(0, 3)}`);
  const mm = clean(gm, "290 openings on one wall");
  ok(Math.abs(mm.totals.openings.union.value - mm.totals.openings.nominal.value) <= 1e-6, "290 openings: union = nominal within tolerance");
}

// ---------------------------------------------------------------------------------------------------------------
// 9. Fuzzed records: never throw, JSON-safe, never measure an invalid model.
{
  const s = migrated([legacy({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.2 }, { id: "w", name: "Window", w: "36", h: "40", count: 2, wall: "B", sill: 30 }] })]);
  const JUNK = [undefined, null, "x", 0, -1, NaN, Infinity, [], {}, true, 1e308, "__proto__"];
  const paths = (o, p = []) => (o && typeof o === "object" ? Object.keys(o).flatMap(k => [[...p, k], ...paths(o[k], [...p, k])]) : []);
  const fz = rng(38);
  for (let t = 0; t < 3000; t++) {
    const r = structuredClone(recOf(s)), all = paths(r);
    for (let k = 0; k < 1 + Math.floor(fz() * 3); k++) {
      const path = all[Math.floor(fz() * all.length)], v = JUNK[Math.floor(fz() * JUNK.length)];
      let o = r; for (const key of path.slice(0, -1)) { if (!o || typeof o !== "object") { o = null; break; } o = o[key]; }
      if (o && typeof o === "object") { if (v === undefined) delete o[path.at(-1)]; else o[path.at(-1)] = v; }
    }
    let m;
    try { m = measureRoom({ survey: { ...s, rooms: [{ ...s.rooms[0], geo: r }] }, roomId: "r" }); } catch (e) { assert.fail(`fuzz ${t}: threw ${e.stack.split("\n").slice(0, 3).join(" / ")}`); }
    if (jsonIssues(m).length) assert.fail(`fuzz ${t}: not JSON-safe ${jsonIssues(m).slice(0, 3)}`);
    if (m.totals.wallsGross.value !== null || m.openings.some(o => o.area.value !== null)) { let errs; try { errs = validate(r.geo); } catch { errs = ["threw"]; } if (errs.length) assert.fail(`fuzz ${t}: measured an invalid model`); }
    n++; hit(cover.rooms, `fuzzed ${m.totals.wallsNetOfOpenings.status}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 10. Mutants.
{
  const bandG = band["horizontal overlap 1e-6, two kinds"](), bandM = measureRoom({ geo: bandG });
  const missingS = migrated([legacy({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.2 }, { id: "z", name: "Door", w: "30", h: "80", count: 1, wall: "Z" }] })], "r", q => (q.id.endsWith("/place") ? "skip" : q.options[0]));
  const missingRec = recOf(missingS), missingM = measureRoom({ survey: missingS, roomId: "r" });
  const missingExp = expectedC2({ geo: missingRec.geo, effects: coverageEffects(missingRec, missingS.rooms[0]), cov: openingCoverage(missingRec, missingS.rooms[0]) });
  const mutants = {
    "an opening subtracted twice": m => { const w = m.walls.find(w => w.openingIds.length); if (!w) return false; w.netOfOpenings.value -= w.openings.union.value; },
    "sum instead of union in the band": (m, pool) => { if (pool !== "band") return false; const w = m.walls[0]; w.openings.union.value = w.openings.nominal.value; w.netOfOpenings.value = w.gross.value - w.openings.nominal.value; },
    "cross-kind area shared out": (m, pool) => { if (pool !== "band") return false; m.walls[0].byKind.window.union.value -= m.walls[0].crossKind.value; },
    "0 for an unavailable quantity": m => { m.later.wallsExposed = { ...m.later.wallsExposed, value: 0, status: "exact", reasons: [] }; },
    "a door counted as a window": m => { const t = m.totals.byKind; if (!t.door.nominal.value) return false; t.window.nominal.value += t.door.nominal.value; t.door.nominal.value = 0; },
    "gross of the wrong wall": m => { if (m.walls.length < 2 || m.walls[0].gross.value === m.walls[1].gross.value) return false; m.walls[0].gross.value = m.walls[1].gross.value; },
    "net exact while an opening is missing": (m, pool) => { if (pool !== "missing") return false; m.totals.wallsNetOfOpenings.status = "exact"; m.totals.wallsNetOfOpenings.reasons = []; },
    "rounding inside (to 0.1 sq ft)": m => { const v = m.totals.wallsNetOfOpenings.value, r = Math.round(v / 14.4) * 14.4; if (Math.abs(r - v) < 1e-3) return false; m.totals.wallsNetOfOpenings.value = r; },
    "an opening on the wrong wall": m => { if (m.walls.length < 2) return false; const a = m.walls.find(w => w.openingIds.length); if (!a) return false; const b = m.walls.find(w => w !== a); b.openingIds = [...b.openingIds, a.openingIds[0]]; a.openingIds = a.openingIds.slice(1); },
    "negative net clamped silently": m => { m.walls[0].netOfOpenings.value = -1; },
  };
  for (const [name, mut] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    for (const [pool, list] of [["random", samples], ["band", [{ g: bandG, m: bandM }]], ["missing", [{ g: missingRec.geo, m: missingM, exp: missingExp }]]]) for (const smp of list) {
      const m = roundTrip(smp.m);
      if (mut(m, pool) === false) continue;
      tried++;
      if (check(m, smp.g, smp.exp ?? EXP(smp.g), false).length) caught++;
    }
    cover.mutants[name] = `${caught}/${tried}`;
    ok(tried > 0 && caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 11. Report.
const fmt = o => Object.entries(o).sort().map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`geo stage C2: ${rs.measured} random canonical rooms (${rs.openings} openings, ${rs.invalid} generated invalid skipped); ${rs.migrated} ready migrated rooms; ${metamorphic} metamorphic relations`);
console.log(`geo stage C2: statuses — ${fmt(cover.status)}`);
console.log(`geo stage C2: reasons (totals) — ${fmt(cover.reason)}`);
console.log(`geo stage C2: tolerance band — ${Object.keys(cover.band).length} cases: ${Object.keys(cover.band).join("; ")}`);
console.log(`geo stage C2: rooms — ${fmt(cover.rooms)}`);
console.log(`geo stage C2: mutants — ${fmt(cover.mutants)}`);
console.log(`geo stage C2: ${n} checks passed`);
