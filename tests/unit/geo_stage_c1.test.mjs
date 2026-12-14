// QuoteMaister Geometry Engine v2 — Stage C1 tests: validated measurements of the room loop (owner, 13 December 2026;
// plan: issue #36). Every expected number comes from the independent oracle (tests/unit/geo/measureOracle.mjs: exact
// rationals, high-precision square roots, exact unit definitions) or is worked out by hand below.
//   1. hand-worked goldens            2. metamorphic relations          3. the gate (validity, record state, coverage)
//   4. seeded random canonical rooms  5. every ready migrated room       6. display rounding at the boundaries
//   7. units                          8. size-parser goldens (findings are reported, never fixed here)
//   9. mutants of every formula       10. JSON round trip and the coverage report
import assert from "node:assert/strict";
import { measureRoom } from "../../lib/geo/measure/index.ts";
import { show, roundTo } from "../../lib/geo/measure/display.ts";
import { toSqFt, toSqM, toCuFt, toCuM, toM, toFt, CUM_PER_CUIN, SQM_PER_SQIN } from "../../lib/geo/measure/units.ts";
import { validate } from "../../lib/geo/check.ts";
import { parseLength } from "../../lib/geometry/units.ts";
import { migrateRoom } from "../../lib/geo/migrate/migrate.ts";
import { generator, rng } from "./geo/legacyGen.mjs";
import { Q, ABS, close, floorArea, floorAreaTrapezoids, wallLength, perimeter, sqrtQ, U, displayed, coverageEffects, expectedStatus, outOfRange } from "./geo/measureOracle.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const NOW = "2026-12-13T12:00:00Z";
const cover = { quantity: {}, status: {}, reason: {}, mutants: {}, rooms: {} };
const hit = (bag, k, by = 1) => { bag[k] = (bag[k] ?? 0) + by; };
const roundTrip = x => JSON.parse(JSON.stringify(x));
function jsonIssues(x, path = "$", out = []) {
  if (typeof x === "number") { if (!Number.isFinite(x)) out.push(`${path}=${x}`); }
  else if (Array.isArray(x)) x.forEach((v, i) => (v === undefined ? out.push(`${path}[${i}]`) : jsonIssues(v, `${path}[${i}]`, out)));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (v !== undefined) jsonIssues(v, `${path}.${k}`, out);
  return out;
}

// ---- building canonical rooms (plain data) ------------------------------------------------------------------------
const room = (pts, height = 96, extra = {}) => ({ version: 2, height, walls: pts.map((a, i) => ({ id: `w${i}`, a: { x: a[0], y: a[1] }, b: { x: pts[(i + 1) % pts.length][0], y: pts[(i + 1) % pts.length][1] } })), openings: [], partitions: [], ...extra });
const rect = (L, W, H = 96) => room([[0, 0], [L, 0], [L, W], [0, W]], H);

// ---- the full check of one measurement against the oracle -----------------------------------------------------------
const C1 = ["height", "perimeter", "grossFloor", "grossCeiling", "grossVolume"];
const LATER = ["wallsExposed", "exposedFloor", "exposedCeiling", "occupiedVolume", "netAirVolume"];   // C2 quantities are measured since C2, partition surfaces since C3b.2
function check(m, geo, exp, note = true) {
  const v = [];
  for (const k of C1) {
    const q = m[k];
    if (q.status !== exp[k]) v.push(`${k}: status ${q.status} ≠ ${exp[k]}`);
    if (q.status === "unavailable" ? q.value !== null : typeof q.value !== "number") v.push(`${k}: value ${q.value} with status ${q.status}`);
    if (q.status !== "exact" && !q.reasons.length) v.push(`${k}: no reason`);
    if (q.status === "exact" && q.reasons.length) v.push(`${k}: exact with reasons`);
    if (note) { hit(cover.quantity, `${k}/${q.status}`); for (const r of q.reasons) hit(cover.reason, r.code); }
  }
  if (exp.grossFloor !== "unavailable") {
    const A = floorArea(geo), H = Q.of(geo.height);
    if (m.grossFloor.value !== null && !close(m.grossFloor.value, A, ABS.area)) v.push(`floor ${m.grossFloor.value} ≠ ${A.num()}`);
    if (m.grossCeiling.value !== null && !close(m.grossCeiling.value, A, ABS.area)) v.push("ceiling");
    if (m.grossVolume.value !== null && !close(m.grossVolume.value, A.mul(H), ABS.volume)) v.push("volume");
    if (m.height.value !== null && Q.of(m.height.value).cmp(H) !== 0) v.push("height");
    if (m.perimeter.value !== null && !close(m.perimeter.value, perimeter(geo), ABS.length)) v.push(`perimeter ${m.perimeter.value} ≠ ${perimeter(geo).num()}`);
    if (m.walls.length !== geo.walls.length || m.walls.some((w, i) => w.id !== geo.walls[i].id)) v.push("walls: ids / order");
    else m.walls.forEach((w, i) => { if (w.length.status !== exp.walls) v.push(`wall ${w.id}: status`); if (w.length.value !== null && !close(w.length.value, wallLength(geo.walls[i]), ABS.length)) v.push(`wall ${w.id}: length`); });
  } else if (m.walls.length && m.walls.some(w => w.length.value !== null)) v.push("walls valued while unavailable");
  for (const k of LATER) { const q = m.later[k]; if (q.value !== null || q.status !== "unavailable" || !/^planned-c(2|3|3b|3b2|3c)$/.test(q.reasons[0]?.code ?? "")) v.push(`later ${k} is not 'planned'`); }
  if (jsonIssues(m).length) v.push(`JSON: ${jsonIssues(m)}`);
  if (JSON.stringify(roundTrip(m)) !== JSON.stringify(m)) v.push("JSON round trip");
  const worst = [...C1.map(k => m[k].status), ...m.walls.map(w => w.length.status)];
  const st = worst.includes("unavailable") ? "unavailable" : worst.includes("provisional") ? "provisional" : "exact";
  const rank = x => ["exact", "provisional", "unavailable"].indexOf(x);
  if (rank(m.status) < rank(st)) v.push(`room status ${m.status} better than its C1 quantities (${st})`);   // since C2 it also covers walls / openings
  return v;
}
const EXACT = expectedStatus({});
const clean = (geo, m) => { const v = check(m ?? measureRoom({ geo }), geo, EXACT); eq(v, [], m ? "checked" : "canonical room"); return m ?? measureRoom({ geo }); };

// ---------------------------------------------------------------------------------------------------------------
// 1. Hand-worked goldens (numbers written by hand, then also checked against the oracle).
{
  const m = clean(rect(120, 144));
  eq([m.grossFloor.value, m.perimeter.value, m.grossVolume.value], [17280, 528, 1658880], "120×144×96: 17 280 sq in, 528 in, 1 658 880 cu in");
  eq([toSqFt(m.grossFloor.value), toCuFt(m.grossVolume.value)], [120, 960], "= 120 sq ft, 960 cu ft");
  ok(close(toCuM(m.grossVolume.value), Q.dec("27.18417272832"), Q.dec("0.000000001")), "= 27.18417272832 m³ (0.000016387064 m³ per cu in)");
  eq(m.walls.map(w => w.length.value), [120, 144, 120, 144], "wall lengths");
  ok(m.grossCeiling.value === 17280 && m.status === "exact", "flat ceiling = floor, exact");
  const L = clean(room([[0, 0], [70, 0], [70, 50], [120, 50], [120, 96], [0, 96]]));
  eq([L.grossFloor.value, L.perimeter.value], [11520 - 2500, 432], "L-shape 120×96 minus 50×50: 9 020 sq in, 432 in");
  const niche = clean(room([[0, 0], [50, 0], [50, -10], [70, -10], [70, 0], [120, 0], [120, 96], [0, 96]]));
  eq([niche.grossFloor.value, niche.perimeter.value], [11720, 452], "niche 20×10 on 120×96: 11 720 sq in, 452 in");
  const cut = clean(room([[0, 0], [72, 0], [120, 36], [120, 96], [0, 96]]));
  eq([cut.walls[1].length.value, cut.grossFloor.value], [60, 11520 - 0.5 * 48 * 36], "36-48-60 cut corner: diagonal 60 in, 10 656 sq in");
  const d45 = clean(room([[0, 0], [96, 0], [120, 24], [120, 96], [0, 96]]));
  ok(close(d45.walls[1].length.value, sqrtQ(Q.int(1152)), ABS.length) && d45.grossFloor.value === 11520 - 288, "45° wall: 24√2 in (high-precision root), 11 232 sq in");
  const tiny = clean(rect(12.0625, 6.0625, 1 / 16));
  eq([tiny.grossFloor.value, tiny.grossVolume.value], [193 * 97 / 256, 193 * 97 / 4096], "12 1/16 × 6 1/16 × 1/16: exact binary fractions");
  const tooSmall = measureRoom({ geo: rect(1 / 16, 1 / 16) });
  ok(tooSmall.status === "unavailable" && tooSmall.reasons[0].code === "invalid-geometry", "a room the model rejects (no area) is not measured");
  const huge = clean(rect(12000, 12000, 12000));
  eq([huge.grossFloor.value, huge.grossVolume.value], [144e6, 1.728e12], "12 000\" room: no overflow");
  const off = clean(room([[11000, -11000], [11120, -11000], [11120, -10904], [11000, -10904]]));
  eq(off.grossFloor.value, 11520, "a room far from the origin: no cancellation");
  for (const g of [room([[0, 0], [70, 0], [70, 50], [120, 50], [120, 96], [0, 96]]), room([[0, 0], [72, 0], [120, 36], [120, 96], [0, 96]])]) ok(floorArea(g).cmp(floorAreaTrapezoids(g)) === 0, "oracle: shoelace = trapezoids (two independent methods)");
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Metamorphic relations (on a 1/16" grid every transform is exact, so results are compared exactly).
const R = rng(20261213);
const int = (a, b) => a + Math.floor(R() * (b - a + 1));
const s16 = (a, b) => int(a * 16, b * 16) / 16;
const pick = a => a[Math.floor(R() * a.length)];
function randomPts() {
  const kind = pick(["rect", "notched", "star", "star", "slanted"]);
  if (kind === "rect") { const L = s16(24, 600), W = s16(24, 480); return [[0, 0], [L, 0], [L, W], [0, W]]; }
  if (kind === "slanted") { const L = s16(90, 400), W = s16(80, 300), c = s16(6, Math.min(L, W) / 2); return [[0, 0], [L, 0], [L, W - c], [L - c, W], [0, W]]; }
  if (kind === "notched") {
    const L = s16(120, 600), W = s16(100, 480), a = s16(12, L / 3), b = s16(12, W / 3), c = s16(12, L / 3), d = s16(12, W / 3);
    return [[0, 0], [L - a, 0], [L - a, b], [L, b], [L, W - d], [L - c, W - d], [L - c, W], [0, W]];
  }
  const k = int(3, 12), cx = s16(-50, 50), cy = s16(-50, 50), angs = Array.from({ length: k }, (_, i) => (i + 0.2 + 0.6 * R()) * 2 * Math.PI / k);
  return angs.map(t => { const r = s16(40, 300); return [Math.round((cx + r * Math.cos(t)) * 16) / 16, Math.round((cy + r * Math.sin(t)) * 16) / 16]; });
}
const transforms = {
  translate: (pts, d) => pts.map(([x, y]) => [x + d[0], y + d[1]]),
  rotate90: pts => pts.map(([x, y]) => [-y, x]),
  mirror: pts => pts.map(([x, y]) => [-x, y]),
  startWall: (pts, k) => [...pts.slice(k), ...pts.slice(0, k)],
  reverse: pts => [...pts].reverse(),
  split: (pts, i) => { const a = pts[i], b = pts[(i + 1) % pts.length]; return [...pts.slice(0, i + 1), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ...pts.slice(i + 1)]; },
};
let metamorphic = 0;
for (let t = 0; t < 400; t++) {
  const pts = randomPts(), H = s16(60, 144), g = room(pts, H);
  if (validate(g).length) continue;
  const m = measureRoom({ geo: g });
  if (m.status !== "exact") continue;
  const same = (p, label) => { const g2 = room(p, H); if (validate(g2).length) return; const m2 = measureRoom({ geo: g2 });
    eq([m2.grossFloor.value, m2.grossVolume.value], [m.grossFloor.value, m.grossVolume.value], `metamorphic ${label}: area and volume exactly`);
    ok(Math.abs(m2.perimeter.value - m.perimeter.value) <= 1e-9, `metamorphic ${label}: perimeter (a float sum in another order) within 1e-9"`); metamorphic++; };
  same(transforms.translate(pts, [int(-5000, 5000), int(-5000, 5000)]), "translation");
  same(transforms.rotate90(pts), "90° rotation");
  same(transforms.mirror(pts), "mirror");
  same(transforms.startWall(pts, int(1, pts.length - 1)), "another start wall");
  same(transforms.reverse(pts), "reversed loop");
  same(transforms.split(pts, int(0, pts.length - 1)), "a wall split into two collinear pieces");
  const k = int(1, 3), g4 = room(pts.map(([x, y]) => [x * 2 ** k, y * 2 ** k]), H * 2 ** k);
  if (!validate(g4).length) { const m4 = measureRoom({ geo: g4 }); eq([m4.grossFloor.value, m4.perimeter.value, m4.grossVolume.value], [m.grossFloor.value * 4 ** k, m.perimeter.value * 2 ** k, m.grossVolume.value * 8 ** k], "scaling by 2^k: ×4^k, ×2^k, ×8^k (exact in binary)"); metamorphic++; }
}
ok(metamorphic > 1500, `metamorphic relations checked (${metamorphic})`);

// ---------------------------------------------------------------------------------------------------------------
// 3. The gate: invalid canonical rooms are never measured or repaired; record state; coverage affects only dependents.
{
  const bad = {
    "self-intersection": room([[0, 0], [100, 100], [100, 0], [0, 100]]),
    "opening outside its wall": { ...rect(120, 96), openings: [{ id: "o", kind: "door", wallId: "w0", offset: 110, width: 32, height: 80, sill: 0 }] },
    "opening taller than the room": { ...rect(120, 96), openings: [{ id: "o", kind: "window", wallId: "w0", offset: 10, width: 30, height: 90, sill: 20 }] },
    "no height": rect(120, 96, 0),
    "reserved ID": { ...rect(120, 96), walls: rect(120, 96).walls.map((w, i) => (i ? w : { ...w, id: "room" })) },
  };
  for (const [label, g] of Object.entries(bad)) {
    const m = measureRoom({ geo: g });
    eq(check(m, g, expectedStatus({ invalid: true })), [], `invalid: ${label}`);
    ok(m.reasons.some(r => r.code === "invalid-geometry") && m.grossFloor.value === null && m.walls.length === 0, `invalid: ${label} — nothing measured, nothing clipped`);
    hit(cover.rooms, "invalid canonical");
  }
}
// migrated rooms (Stage B, test setup only)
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
function gateCase(label, s, flags, id = "r") {
  const rec = recOf(s, id), m = measureRoom({ survey: s, roomId: id }), g = rec.geo;
  const exp = expectedStatus({ invalid: validate(g).length > 0, outOfRange: outOfRange(g), flags, effects: coverageEffects(rec, s.rooms.find(r => r.id === id)) });
  eq(check(m, g, exp), [], `gate: ${label}`);
  hit(cover.rooms, `record ${label}`);
  return m;
}
{
  const s = migrated([legacy()]);
  const cur = gateCase("current", s, {});
  ok(cur.status === "exact" && cur.grossFloor.sources.length > 0 && cur.height.sources[0]?.kind === "height", "current: exact, with sources from the record");
  const editGeo = { ...s, rooms: [{ ...s.rooms[0], geo: { ...recOf(s), geo: { ...recOf(s).geo, height: 100 } } }] };
  const ed = gateCase("edited", editGeo, { edited: true });
  ok(ed.reasons.some(r => r.code === "record-edited") && ed.grossVolume.value === 11520 * 100, "edited: provisional, measured from the canonical geometry");
  const staleS = { ...s, rooms: [{ ...s.rooms[0], length: "130" }] };
  ok(gateCase("stale", staleS, { stale: true }).reasons.some(r => r.code === "record-stale"), "stale: provisional with the reason");
  const both = { ...editGeo, rooms: [{ ...editGeo.rooms[0], length: "130" }] };
  const bm = gateCase("stale + edited", both, { stale: true, edited: true });
  ok(["record-edited", "record-stale", "record-conflict"].every(c => bm.reasons.some(r => r.code === c)), "stale + edited: the conflict is reported, not hidden");
  const old = { ...s, rooms: [{ ...s.rooms[0], geo: { ...recOf(s), migrator: 0 } }] };
  ok(gateCase("outdated", old, { outdated: true }).reasons.some(r => r.code === "record-outdated"), "outdated: provisional");
  const moved = { ...s, rooms: [legacy({ id: "z", length: "200" }), ...s.rooms] };
  gateCase("floor place changed", moved, { stale: true });
  for (const [label, geoRec, code] of [["damaged record", { ...recOf(s), produced: undefined }, "record-damaged"], ["no record", undefined, "no-record"]]) {
    const ds = { ...s, rooms: [{ ...s.rooms[0], geo: geoRec }] };
    const m = measureRoom({ survey: ds, roomId: "r" });
    ok(m.status === "unavailable" && m.reasons[0].code === code && m.grossFloor.value === null, `${label}: unavailable`);
    hit(cover.rooms, label);
  }
  eq(measureRoom({ survey: { rooms: [legacy(), legacy()] }, roomId: "r" }).reasons[0].code, "no-room", "repeated room ID: unavailable");
  const editedInvalid = { ...s, rooms: [{ ...s.rooms[0], geo: { ...recOf(s), geo: { ...recOf(s).geo, height: -1 } } }] };
  ok(measureRoom({ survey: editedInvalid, roomId: "r" }).reasons.some(r => r.code === "invalid-geometry"), "edited into an invalid model: invalid wins");
  // coverage: only the dependent quantities
  const tray = migrated([legacy({ ceiling: { tiers: [{ inset: 6, drop: 4 }] } })]);
  const tm = gateCase("tray ceiling", tray, {});
  ok(tm.grossCeiling.status === "unavailable" && tm.grossVolume.status === "unavailable" && tm.grossFloor.status === "exact" && tm.perimeter.status === "exact", "tray ceiling: ceiling and volume unavailable, floor and perimeter exact");
  const noH = migrated([legacy({ height: "" })]);
  const hm = gateCase("default height", noH, {});
  ok(hm.height.status === "provisional" && hm.grossVolume.status === "provisional" && hm.grossFloor.status === "exact", "default height: height and volume provisional only");
  const skippedNiche = migrated([legacy({ parts: [{ id: "n", kind: "add", length: "200", depth: "10", wall: "A" }] })], "r", q => q.options[q.options.length - 1]);
  const sm = gateCase("skipped part", skippedNiche, {});
  ok(sm.grossFloor.status === "provisional" && sm.height.status === "exact", "skipped part: loop quantities provisional, height exact");
  const skippedDoor = migrated([legacy({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "Z" }], walls: [{ id: "p", x1: 10, y1: 50, x2: 13, y2: 50 }] })], "r", q => q.options[q.options.length - 1]);
  { const sm2 = gateCase("skipped opening / partition", skippedDoor, {}); ok([sm2.height, sm2.perimeter, sm2.grossFloor, sm2.grossCeiling, sm2.grossVolume].every(q => q.status === "exact"), "skipped opening / partition: nothing in C1 depends on them"); }
  const fixtures = migrated([legacy({ fixtures: [{ id: "f" }] })]);
  ok(gateCase("fixtures", fixtures, {}).status === "exact", "fixtures: nothing in C1 depends on them");
  // Codex C1-1: coverage / provenance that cannot be read or does not add up never passes for complete
  const withRec = (base, f) => ({ ...base, rooms: [{ ...base.rooms[0], geo: f(structuredClone(recOf(base))) }] });
  const damagedCases = {
    "sources removed": r => { delete r.sources; return r; },
    "sources not a list": r => { r.sources = { a: 1 }; return r; },
    "a source without a ref": r => { r.sources[0] = { disposition: "migrated" }; return r; },
    "an unknown disposition": r => { r.sources[0].disposition = "fine"; return r; },
    "provenance removed": r => { delete r.provenance; return r; },
    "provenance spans not a list": r => { r.provenance[0].spans = "x"; return r; },
    "coverage removed": r => { delete r.coverage; return r; },
    "the height entry removed": r => { r.sources = r.sources.filter(e => e.ref.kind !== "height"); return r; },
    "the shape entry removed": r => { r.sources = r.sources.filter(e => e.ref.kind !== "shape"); return r; },
    "the default-height entry dropped, complete left false": r => { r.sources = r.sources.map(e => (e.ref.kind === "height" ? { ...e, disposition: "migrated", reasons: [] } : e)); return r; },
  };
  for (const [label, f] of Object.entries(damagedCases)) {
    const base = label.includes("default-height") ? noH : s;
    const m = measureRoom({ survey: withRec(base, f), roomId: "r" });
    ok(m.status === "unavailable" && m.reasons[0]?.code === "record-damaged" && m.grossVolume.value === null, `record ${label}: record-damaged, never exact (${m.reasons[0]?.code})`);
    hit(cover.rooms, "damaged record");
  }
  const trayStripped = withRec(tray, r => { r.sources = r.sources.filter(e => e.ref.kind !== "ceiling"); r.coverage.complete = r.sources.every(e => e.disposition === "migrated" || e.disposition === "adjusted"); return r; });
  const ts = measureRoom({ survey: trayStripped, roomId: "r" });
  ok(ts.status === "unavailable" && ts.reasons[0].code === "record-damaged", "tray ceiling stripped from a current record: record-damaged");
  const trayStale = { ...trayStripped, rooms: [{ ...trayStripped.rooms[0], length: "130" }] };
  const tst = measureRoom({ survey: trayStale, roomId: "r" });
  ok(tst.grossCeiling.status === "unavailable" && tst.grossVolume.status === "unavailable" && tst.grossFloor.status === "provisional", "a ceiling in the old fields is never measured as flat, even when the record is stale");
  // Codex C1-2: inputs beyond the supported range are not measured; nothing non-finite is returned as exact
  for (const [label, g] of [["height 1e308", rect(120, 96, 1e308)], ["height 12000.5", rect(120, 96, 12000.5)], ["corner at 12000.5", room([[0, 0], [12000.5, 0], [12000.5, 96], [0, 96]])], ["corner at -1e300", room([[-1e300, 0], [120, 0], [120, 96], [-1e300, 96]])]]) {
    const m = measureRoom({ geo: g });
    if (validate(g).length) { ok(m.reasons[0].code === "invalid-geometry", `${label}: invalid`); continue; }
    eq(check(m, g, expectedStatus({ outOfRange: true })), [], `${label}: out of range`);
    ok(m.reasons[0].code === "out-of-range" && jsonIssues(m).length === 0, `${label}: out-of-range, JSON-safe`);
    hit(cover.rooms, "out of range");
  }
  eq(measureRoom({ geo: rect(12000, 12000, 12000) }).status, "exact", "exactly 12 000\": in range");
  // Codex C1-3: a saved geometry Stage A cannot even read is unavailable, never a crash — for both entry points
  const geoCases = {
    "openings removed": g => { delete g.openings; }, "walls not a list": g => { g.walls = { a: 1 }; }, "partitions null": g => { g.partitions = null; },
    "a wall without a": g => { delete g.walls[0].a; }, "a wall with a text coordinate": g => { g.walls[1].b.x = "120"; }, "an opening as text": g => { g.openings = ["door"]; },
    "an opening without a width": g => { g.openings = [{ id: "o", kind: "door", wallId: "w0", offset: 4, height: 80, sill: 0 }]; }, "a partition without points": g => { g.partitions = [{ id: "p", thickness: 4 }]; },
    "a partition doorway as text": g => { g.partitions = [{ id: "p", a: { x: 20, y: 40 }, b: { x: 60, y: 40 }, thickness: 4, door: "x" }]; }, "height as text": g => { g.height = "96"; },
    "geometry as a list": g => { for (const k of Object.keys(g)) delete g[k]; g.length = 0; }, "a wall id missing": g => { delete g.walls[2].id; },
  };
  for (const [label, f] of Object.entries(geoCases)) {
    const r = structuredClone(recOf(s)); f(r.geo);
    let m1, m2;
    try { m1 = measureRoom({ survey: { ...s, rooms: [{ ...s.rooms[0], geo: { ...r, geo: label === "geometry as a list" ? [] : r.geo } }] }, roomId: "r" }); } catch (e) { assert.fail(`record ${label}: threw ${e.message}`); }
    try { m2 = measureRoom({ geo: label === "geometry as a list" ? [] : r.geo }); } catch (e) { assert.fail(`canonical ${label}: threw ${e.message}`); }
    ok(m1.status === "unavailable" && ["record-damaged", "invalid-geometry"].includes(m1.reasons[0]?.code) && jsonIssues(m1).length === 0, `record geometry ${label}: unavailable (${m1.reasons[0]?.code})`);
    ok(m2.status === "unavailable" && m2.reasons[0]?.code === "invalid-geometry", `canonical geometry ${label}: unavailable`);
    hit(cover.rooms, "unreadable geometry");
  }
  // fuzz: random damage anywhere in a saved record never throws; anything not unavailable rests on a valid model
  const JUNK = [undefined, null, "x", 0, -1, NaN, Infinity, [], {}, true, 1e308];
  const paths = (o, p = []) => (o && typeof o === "object" ? Object.keys(o).flatMap(k => [[...p, k], ...paths(o[k], [...p, k])]) : []);
  const fz = rng(37);
  let fuzzed = 0;
  for (let t = 0; t < 3000; t++) {
    const base = [s, tray, noH][t % 3], r = structuredClone(recOf(base)), all = paths(r);
    for (let k = 0; k < 1 + Math.floor(fz() * 3); k++) {
      const path = all[Math.floor(fz() * all.length)], v = JUNK[Math.floor(fz() * JUNK.length)];
      let o = r; for (const key of path.slice(0, -1)) { if (!o || typeof o !== "object") { o = null; break; } o = o[key]; }
      if (o && typeof o === "object") { if (v === undefined) delete o[path.at(-1)]; else o[path.at(-1)] = v; }
    }
    let m;
    try { m = measureRoom({ survey: { ...base, rooms: [{ ...base.rooms[0], geo: r }] }, roomId: "r" }); } catch (e) { assert.fail(`fuzz ${t}: threw ${e.stack.split("\n").slice(0, 4).join(" / ")}`); }
    if (jsonIssues(m).length) assert.fail(`fuzz ${t}: not JSON-safe ${jsonIssues(m).slice(0, 5)} ${m.status}`);
    if (m.status !== "unavailable" || m.grossFloor.value !== null) { let errs; try { errs = validate(r.geo); } catch { errs = ["threw"]; } if (errs.length) assert.fail(`fuzz ${t}: measured an invalid model`); }
    fuzzed++; hit(cover.rooms, `fuzzed ${m.status}`);
  }
  ok(fuzzed === 3000, "fuzzed records: none threw, none measured an invalid model");
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Seeded random canonical rooms (several shapes, binary-fraction and arbitrary coordinates, far offsets).
const rs = { generated: 0, invalid: 0, measured: 0, migratedReady: 0, migratedChecked: 0 };
const samples = [];
while (rs.measured < 5000) {
  rs.generated++;
  let pts = randomPts();
  if (R() < 0.3) pts = pts.map(([x, y]) => [x + R() * 0.37, y - R() * 0.21]);              // arbitrary floats
  if (R() < 0.2) { const dx = int(-11000, 11000), dy = int(-11000, 11000); pts = pts.map(([x, y]) => [x + dx, y + dy]).filter(() => true); if (pts.some(([x, y]) => Math.abs(x) > 11900 || Math.abs(y) > 11900)) continue; }
  if (R() < 0.5) pts = pts.reverse();
  const g = room(pts, R() < 0.5 ? s16(60, 144) : 60 + R() * 84);
  if (R() < 0.4) {                                          // a valid opening on a long enough wall
    const w = g.walls.find(w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) > 40);
    if (w) { const kind = pick(["door", "window", "passage"]), height = kind === "window" ? 30 : Math.min(80, g.height); g.openings.push({ id: "o1", kind, wallId: w.id, offset: 4, width: 30, height, sill: kind === "window" ? Math.min(20, g.height - 30) : 0 }); }
  }
  if (validate(g).length) { rs.invalid++; continue; }
  const m = measureRoom({ geo: g });
  const v = check(m, g, EXACT);
  if (v.length) assert.fail(`random room: ${v.join(", ")}\n${JSON.stringify(g)}`);
  n++; rs.measured++; hit(cover.rooms, "random canonical");
  if (samples.length < 300) samples.push({ g, m });
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Every ready migrated room of the Stage B generator (same seed), confirmed, then measured through the gate.
{
  const G = generator(20261213);
  let seen = 0;
  while (seen < 5000) {
    const s0 = G.survey();
    for (const r of s0.rooms) {
      seen++;
      if (!r || typeof r.id !== "string" || !r.id || s0.rooms.filter(x => x?.id === r.id).length > 1) continue;
      const s = migrated(s0.rooms, r.id, q => q.options[0]);
      if (!s) continue;
      rs.migratedReady++;
      const rec = recOf(s, r.id), m = measureRoom({ survey: s, roomId: r.id });
      const exp = expectedStatus({ invalid: validate(rec.geo).length > 0, outOfRange: outOfRange(rec.geo), effects: coverageEffects(rec, s.rooms.find(x => x.id === r.id)) });
      const v = check(m, rec.geo, exp);
      if (v.length) assert.fail(`migrated room ${r.id}: ${v.join(", ")}`);
      n++; rs.migratedChecked++; hit(cover.rooms, `migrated ${m.status}`);
      // the record's provenance is what the walls cite
      ok(m.walls.every(w => w.length.sources.length > 0), "every migrated wall cites its sources");
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Display rounding: half away from zero, exactly at, just below and just above every boundary; float64 artefacts.
{
  const steps = [[1 / 16, undefined, Q.dec("0.0625")], [0.1, 1, Q.dec("0.1")], [0.01, 2, Q.dec("0.01")], [0.001, 3, Q.dec("0.001")]];
  let cases = 0;
  for (const [step, dec, stepQ] of steps) for (let k = 0; k < 400; k++) {
    const base = k * step;
    for (const x of [base + step / 2, base + step / 2 - step * 1e-6, base + step / 2 + step * 1e-6, base + step / 2 - step * 1e-12, base + step / 2 + step * 1e-12, base, base + step * 0.4999, base + step * 0.5001, -(base + step / 2)]) {
      const got = roundTo(x, step, dec), want = displayed(x, stepQ);
      if (!close(got, want, Q.dec("0.000000000001"))) assert.fail(`rounding ${x} to ${step}: ${got} ≠ ${want.num()}`);
      cases++;
    }
  }
  n += cases; hit(cover.quantity, "display rounding cases", cases);
  eq([roundTo(0.15, 0.1, 1), roundTo(0.25, 0.1, 1), roundTo(2.675, 0.01, 2), roundTo(1.0005, 0.001, 3)], [0.2, 0.3, 2.68, 1.001], "float64 ties (0.15, 0.25, 2.675, 1.0005) round away from zero");
  eq([roundTo(-0.15, 0.1, 1), roundTo(1 / 32, 1 / 16), roundTo(3 / 32, 1 / 16), roundTo(1 / 32 - 1e-7, 1 / 16)], [-0.2, 1 / 16, 1 / 8, 0], "negative tie, 1/32\" ties, just below a tie");
  const m = measureRoom({ geo: rect(120, 144) });
  eq(show(m.grossFloor, "imperial"), { value: 120, unit: "sqft", status: "exact" }, "show: 120 sq ft");
  eq(show(m.grossFloor, "metric"), { value: 11.15, unit: "sqm", status: "exact" }, "show: 11.15 m² (11.148364…)");
  eq(show(m.grossVolume, "metric"), { value: 27.184, unit: "cum", status: "exact" }, "show: 27.184 m³");
  eq(show(m.perimeter, "metric"), { value: 13.411, unit: "m", status: "exact" }, "show: 13.411 m (528 in = 13.4112 m)");
  const t = measureRoom({ geo: rect(120.03125, 96) });
  eq(show(t.walls[0].length, "imperial").value, 120.0625, "show: 120 1/32\" rounds away to 120 1/16\"");
  eq(show(measureRoom({ geo: rect(120, 96, 0) }).grossFloor, "imperial"), { value: null, unit: "sqft", status: "unavailable" }, "show: unavailable stays empty");
  // a total is rounded once from its exact value, not summed from rounded parts
  const parts = [0.04, 0.04, 0.04].map(x => roundTo(x, 0.1, 1)), total = roundTo(0.12, 0.1, 1);
  ok(parts.reduce((a, b) => a + b, 0) === 0 && total === 0.1, "rounded parts may not add up: the total is rounded from its exact value");
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Units: exact definitions.
{
  for (const x of [1, 144, 1728, 17280, 1658880, 0.0625, 12000]) {
    ok(close(toSqFt(x), Q.of(x).mul(U.sqftPerSqin), Q.dec("0.000000000001")) && close(toCuFt(x), Q.of(x).mul(U.cuftPerCuin), Q.dec("0.000000000001")), `imperial factors (${x})`);
    ok(close(toSqM(x), Q.of(x).mul(U.sqmPerSqin), Q.dec("0.000000000001")) && close(toCuM(x), Q.of(x).mul(U.cumPerCuin), Q.dec("0.000000000001")) && close(toM(x), Q.of(x).mul(U.mPerIn), Q.dec("0.000000000001")) && close(toFt(x), Q.of(x).mul(U.ftPerIn), Q.dec("0.000000000001")), `metric factors (${x})`);
  }
  eq([CUM_PER_CUIN, SQM_PER_SQIN], [0.000016387064, 0.00064516], "factors as defined (2.54³ cm³, 2.54² cm²)");
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Size-parser goldens: answers worked out by hand. Disagreements are findings for the owner — the parser is not
//    changed here; a listed finding fails the test only if it silently changes (fixed or different).
const PARSER = [
  ["10'", 120], ["10' 6\"", 126], ["10'6\"", 126], ["10' 6", 126], ["10 ft", 120], ["10ft", 120], ["5 ft 3 in", 63], ["8ft 4in", 100],
  ["96\"", 96], ["96 in", 96], ["96", 96], ["  42  ", 42], ["42.0625", 42.0625], ["67.5", 67.5], ["62,5", 62.5], ["62.5\"", 62.5],
  ["67 1/2", 67.5], ["7 3/4", 7.75], ["7-3/4", 7.75], ["1 1/16", 1.0625], ["7/16\"", 0.4375], ["1/2", 0.5], ["3/4\"", 0.75],
  ["0' 3/4\"", 0.75], ["5' 7 1/2\"", 67.5], ["5'7.5\"", 67.5], ["5' 7-1/2\"", 67.5], ["10' 6 1/2\"", 126.5], ["12'0\"", 144], ["12' 0\"", 144],
  ["5 1/2'", 66], ["2.5'", 30], ["1000'", 12000], ["12000", 12000], ["0.0625", 0.0625], ["1 ft", 12], ["3' 0 1/16\"", 36.0625],
  ["abc", null], ["", null], ["-5", null], ["1e309", null], ["0", null], ["12001", null], ["1001'", null], ["5' abc", null], ["1/0", null],
  ["10′ 6″", 126], ["5'' ", null],
];
const parserFindings = [];
for (const [s, want] of PARSER) {
  const got = parseLength(s);
  const agree = want === null ? got === null : got !== null && Math.abs(got - want) <= 1e-9;
  if (!agree) parserFindings.push(`${JSON.stringify(s)}: expected ${want}, parser gives ${got}`);
  n++;
}
// findings found on the first run of these goldens (reported to the owner, not fixed — round C1):
const KNOWN_PARSER_FINDINGS = [
  `"5 1/2'": expected 66, parser gives null`,               // P-1: a fraction of a foot is not read
  '"12001": expected null, parser gives 12001',             // P-2: the 12 000" limit is not the parser's — callers apply it
  `"1001'": expected null, parser gives 12012`,             //      (Stage A / the migration do); recorded for the owner
];
eq(parserFindings, KNOWN_PARSER_FINDINGS, "size parser: findings are exactly the reported ones");

// ---------------------------------------------------------------------------------------------------------------
// 9. Mutants: wrong formulas must fail the oracle check.
{
  const mutants = {
    "area without abs": (m, g) => { const p = g.walls.map(w => w.a); let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; } if (s > 0) return false; m.grossFloor.value = s / 2; },   // differs only for the other winding
    "area not halved": m => { m.grossFloor.value *= 2; },
    "perimeter skips a wall": (m, g) => { m.perimeter.value -= Math.hypot(g.walls[0].b.x - g.walls[0].a.x, g.walls[0].b.y - g.walls[0].a.y); },
    "manhattan wall length": (m, g) => { const w = g.walls.find(w => w.a.x !== w.b.x && w.a.y !== w.b.y); if (!w) return false; const i = g.walls.indexOf(w); m.walls[i].length.value = Math.abs(w.b.x - w.a.x) + Math.abs(w.b.y - w.a.y); },
    "volume with a rounded area": m => { const r = Math.round(m.grossFloor.value / 144 * 10) / 10 * 144; if (Math.abs(r - m.grossFloor.value) < 1e-3) return false; m.grossVolume.value = r * m.height.value; },
    "rounding inside (area to 0.1 sq ft)": m => { const r = Math.round(m.grossFloor.value / 14.4) * 14.4; if (Math.abs(r - m.grossFloor.value) < 1e-3) return false; m.grossFloor.value = r; },
    "wrong metric factor 0.0000163871": m => { const bad = m.grossVolume.value * 0.0000163871, good = m.grossVolume.value * CUM_PER_CUIN; if (Math.abs(bad - good) < 1e-9) return false; m.grossVolume.value = bad / CUM_PER_CUIN; },
    "status not propagated": m => { m.grossVolume.status = "exact"; m.grossVolume.reasons = []; return true; },
    "ceiling exact despite a tray": m => { m.grossCeiling.status = "exact"; m.grossCeiling.reasons = []; m.grossCeiling.value = m.grossFloor.value; },
    "later quantity returned as zero": m => { m.later.wallsExposed = { ...m.later.wallsExposed, value: 0, status: "exact", reasons: [] }; },
    "walls reordered": m => { if (m.walls.length < 2) return false; m.walls = [...m.walls.slice(1), m.walls[0]]; },
  };
  const trayRec = migrated([legacy({ ceiling: { tiers: [{}] } })]);
  for (const [name, mut] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    const pool = name === "ceiling exact despite a tray" ? [{ s: trayRec }] : name === "status not propagated" ? [{ s: migrated([legacy({ height: "" })]) }] : samples;
    for (const smp of pool) {
      let g, m, exp;
      if (smp.s) { const rec = recOf(smp.s); g = rec.geo; m = roundTrip(measureRoom({ survey: smp.s, roomId: "r" })); exp = expectedStatus({ effects: coverageEffects(rec, smp.s.rooms[0]) }); }
      else { g = smp.g; m = roundTrip(smp.m); exp = EXACT; }
      if (mut(m, g) === false) continue;
      tried++;
      if (check(m, g, exp, false).length) caught++;
    }
    cover.mutants[name] = `${caught}/${tried}`;
    ok(tried > 0 && caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 10. Report.
const fmt = o => Object.entries(o).sort().map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`geo stage C1: ${rs.measured} random canonical rooms measured (${rs.generated} generated, ${rs.invalid} invalid skipped); ${rs.migratedChecked} ready migrated rooms checked; ${metamorphic} metamorphic relations`);
console.log(`geo stage C1: quantities — ${fmt(cover.quantity)}`);
console.log(`geo stage C1: reasons — ${fmt(cover.reason)}`);
console.log(`geo stage C1: rooms — ${fmt(cover.rooms)}`);
console.log(`geo stage C1: mutants — ${fmt(cover.mutants)}`);
console.log(`geo stage C1: size parser — ${PARSER.length} hand-worked strings, ${parserFindings.length} findings${parserFindings.length ? ":\n  " + parserFindings.join("\n  ") : ""}`);
console.log(`geo stage C1: ${n} checks passed`);
