// QuoteMaister Geometry Engine (lib/geometry) — PR A: the core and its tests (owner, 12 December 2026).
// What is checked here:
//   1. units: exact fractional inches, decimal commas, ft / in, display rounding only;
//   2. compatibility: the engine-backed parseInches / fmtInches / roomAreas equal the frozen pre-engine copies on
//      thousands of rooms (saved projects read exactly as before), old data without IDs loads and gets stable IDs;
//   3. independent reference maths: areas of drawn rooms by a scan-line count (not the shoelace formula the engine
//      uses), rectangles + niches − cuts by hand, perimeter, walls, volume;
//   4. ≥ 10 000 reproducible random scenarios (seeded): every operation is atomic, never mutates its input, keeps every
//      part inside the room, never removes or resizes anything without confirmation, keeps IDs stable, and Undo / Redo
//      restore every state exactly;
//   5. the Codex findings of PR #27 and PR #28 (14), each as a regression test on the engine;
//   6. performance on a large floor plan.
import assert from "node:assert/strict";
import { parseLength, storeLength, fmtLength, round1, validLength } from "../../lib/geometry/units.ts";
import { shapeOf, outlineCounts, validOutline, isRect, inside, polyArea } from "../../lib/geometry/shape.ts";
import { readOpenings, openingsToReview, usable } from "../../lib/geometry/openings.ts";
import { measureRoom, measureRooms } from "../../lib/geometry/measure.ts";
import { fitRoom } from "../../lib/geometry/fit.ts";
import { ensureIds, ensureSurveyIds, repeatedIds, wallIds } from "../../lib/geometry/model.ts";
import { apply, applyAll, applyToSurvey, consistent } from "../../lib/geometry/ops.ts";
import * as H from "../../lib/geometry/history.ts";
import { begin, edit, commitDraft } from "../../lib/geometry/draft.ts";
import { layout, moveRoom } from "../../lib/geometry/floor.ts";
import { parseInches, fmtInches, roomAreas } from "../../lib/survey.ts";
import * as legacy from "./geometry/legacySurvey.ts";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- seeded random numbers (mulberry32): every run sees the same scenarios ----
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(20261212);
const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
const pick = a => a[Math.floor(R() * a.length)];
const sixteenth = (lo, hi) => int(lo * 16, hi * 16) / 16;
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

// =====================================================================================================================
// 1. Units
// =====================================================================================================================
eq(parseLength("7 3/4"), 7.75); eq(parseLength("7-3/4"), 7.75); eq(parseLength("70,5"), 70.5); eq(parseLength("70.5"), 70.5);
eq(parseLength("5' 3 1/2\""), 63.5); eq(parseLength("10 ft"), 120); eq(parseLength("120 in"), 120); eq(parseLength("120\""), 120);
eq(parseLength("10 1/3"), 10 + 1 / 3, "thirds are kept exactly, not cut to 4 decimals");
eq(parseLength(""), null); eq(parseLength("abc"), null); eq(parseLength("0"), null); eq(parseLength("-5"), null);
eq(fmtLength(63.5), "5' 3 1/2\""); eq(fmtLength(7.75), "7 3/4\""); eq(fmtLength(null), "");
ok(!validLength(NaN) && !validLength(-1) && !validLength(0) && !validLength(12001) && !validLength("12") && validLength(0.0625), "validLength");
// sixteenths are binary fractions: adding 1/16 a thousand times is exact (no drift)
{ let x = 120; for (let i = 0; i < 1000; i++) x = parseLength(storeLength(x + 1 / 16)); eq(x, 120 + 1000 / 16, "1/16 steps never drift"); }
// any stored length reads back exactly
for (let i = 0; i < 2000; i++) { const x = R() * 5000 + 0.001; eq(parseLength(storeLength(x)), x, "storeLength round-trips " + x); }
// parseInches (lib/survey) = the engine's exact value rounded as before; fmtInches unchanged
const forms = () => { const w = int(0, 400), a = int(1, 15), b = pick([2, 4, 8, 16, 3]), f = int(0, 30);
  return pick([`${w}`, `${w} ${a}/${b}`, `${w}-${a}/${b}`, `${w}.${int(0, 9999)}`, `${w},${int(0, 99)}`, `${f}' ${w % 12} ${a}/${b}"`, `${f} ft`, `${w} in`, `${w}"`, `${f}'`, ` ${w} `, `${a}/${b}`, "x", ""]); };
for (let i = 0; i < 3000; i++) { const t = forms(); eq(parseInches(t), legacy.parseInches(t), `parseInches unchanged for "${t}"`); }
for (let i = 0; i < 2000; i++) { const x = R() < 0.1 ? null : R() * 2000; eq(fmtInches(x), legacy.fmtInches(x), "fmtInches unchanged"); eq(fmtLength(x), legacy.fmtInches(x), "fmtLength = the app's display"); }

// =====================================================================================================================
// Random rooms
// =====================================================================================================================
let uidN = 0; const uid = p => `${p}${++uidN}`;
/** A random rectilinear room outline on the 1/16" grid: a rectangle with 0–4 corner notches and maybe a notch in the
 *  middle of a side (L, T, U, plus shapes), starting at any corner and running in either direction. */
function randomOutline() {
  const L = sixteenth(48, 360), W = sixteenth(48, 300);
  const pts = [];
  const nA = R() < 0.5 ? null : [sixteenth(6, L / 3), sixteenth(6, W / 3)];   // top-left
  const nB = R() < 0.5 ? null : [sixteenth(6, L / 3), sixteenth(6, W / 3)];   // top-right
  const nC = R() < 0.5 ? null : [sixteenth(6, L / 3), sixteenth(6, W / 3)];   // bottom-right
  const nD = R() < 0.5 ? null : [sixteenth(6, L / 3), sixteenth(6, W / 3)];   // bottom-left
  const mid = R() < 0.3 ? [sixteenth(L * 0.4, L * 0.45), sixteenth(L * 0.55, L * 0.6), sixteenth(6, W / 4)] : null; // U notch on the top
  if (nA) pts.push([nA[0], 0]); else pts.push([0, 0]);
  if (mid) { pts.push([mid[0], 0], [mid[0], mid[2]], [mid[1], mid[2]], [mid[1], 0]); }
  if (nB) pts.push([L - nB[0], 0], [L - nB[0], nB[1]], [L, nB[1]]); else pts.push([L, 0]);
  if (nC) pts.push([L, W - nC[1]], [L - nC[0], W - nC[1]], [L - nC[0], W]); else pts.push([L, W]);
  if (nD) pts.push([nD[0], W], [nD[0], W - nD[1]], [0, W - nD[1]]); else pts.push([0, W]);
  if (nA) pts.push([0, nA[1]], [nA[0], nA[1]]);
  // the box must still be L × W (a notch on every corner keeps it); rotate the start and maybe reverse the direction
  let out = pts;
  if (R() < 0.5) out = [...out].reverse();
  const k = int(0, out.length - 1); out = [...out.slice(k), ...out.slice(0, k)];
  return { pts: out, L, W };
}
function randomRoom(drawn = R() < 0.5) {
  const id = uid("r");
  const H = sixteenth(84, 144);
  if (drawn) {
    const o = randomOutline();
    return { id, name: "Room " + id, length: storeLength(o.L), width: storeLength(o.W), height: storeLength(H), outline: { pts: o.pts }, openings: [], photos: [], notes: "typed by the owner" };
  }
  const L = sixteenth(48, 360), W = sixteenth(48, 300);
  const parts = [];
  if (R() < 0.4) { const wall = pick(["A", "B", "C", "D"]); parts.push({ id: uid("n"), name: "Niche", kind: "add", length: storeLength(sixteenth(6, Math.min(48, (wall === "A" || wall === "C" ? L : W) / 3))), depth: storeLength(sixteenth(4, 24)), wall, pos: pick(["start", "middle", "end", undefined]) }); }
  if (R() < 0.3) { const k = int(0, 3), la = k % 2 === 0 ? L : W, ld = k % 2 === 0 ? W : L; parts.push({ id: uid("c"), name: "Cut", kind: "cut", length: storeLength(sixteenth(6, la / 3)), depth: storeLength(sixteenth(6, ld / 3)), wall: ["AB", "BC", "CD", "DA"][k] }); }
  return { id, name: "Room " + id, length: storeLength(L), width: storeLength(W), height: storeLength(H), openings: [], parts, photos: [], notes: "typed by the owner" };
}
/** Fill a room with doors, windows and partitions through the engine itself (refused ones are simply not added). */
function furnish(room) {
  let r = room; const s = shapeOf(r);
  for (let i = 0; i < int(0, 4); i++) {
    const wall = pick(["A", "B", "C", "D"]);
    const res = apply(r, { type: "addOpening", opening: { id: uid("o"), name: pick(["Door", "Window"]), w: storeLength(sixteenth(18, 48)), h: storeLength(sixteenth(24, 84)), count: 1, wall, t: R() } });
    if (res.ok) r = res.room;
  }
  for (let i = 0; i < int(0, 3); i++) {
    const x = s.box.x0 + R() * (s.box.x1 - s.box.x0), y0 = s.box.y0 + R() * (s.box.y1 - s.box.y0), len = sixteenth(12, 120);
    const vertical = R() < 0.5;
    const w = vertical ? { id: uid("p"), x1: x, y1: y0, x2: x, y2: y0 + len, th: 4.5 } : { id: uid("p"), x1: y0 % (s.box.x1 || 1), y1: x % (s.box.y1 || 1), x2: y0 % (s.box.x1 || 1) + len, y2: x % (s.box.y1 || 1), th: 4.5 };
    const plen = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    if (R() < 0.3 && plen > 30) w.door = { at: sixteenth(0, plen - 26), w: 24, h: 80 };
    if (R() < 0.2 && plen > 20) w.niche = { at: sixteenth(0, plen - 14), w: 12, h: 30, y: 30, side: 1 };
    const res = apply(r, { type: "addPartition", partition: w });
    if (res.ok) r = res.room;
  }
  return r;
}

// ---- independent reference maths ----
/** Area of a rectilinear polygon by horizontal strips: in each strip between two corner heights, the vertical walls
 *  that cross it are sorted and paired (inside between 1st–2nd, 3rd–4th …). No shoelace formula involved. */
function scanArea(pts) {
  const ys = [...new Set(pts.map(p => p[1]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i + 1 < ys.length; i++) {
    const y0 = ys[i], y1 = ys[i + 1], ym = (y0 + y1) / 2, xs = [];
    for (let k = 0; k < pts.length; k++) { const a = pts[k], b = pts[(k + 1) % pts.length]; if (a[0] === b[0] && Math.min(a[1], b[1]) < ym && Math.max(a[1], b[1]) > ym) xs.push(a[0]); }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) area += (xs[k + 1] - xs[k]) * (y1 - y0);
  }
  return area;
}
const manhattan = pts => pts.reduce((s, a, k) => { const b = pts[(k + 1) % pts.length]; return s + Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]); }, 0);
/** Reference floor area (sq in) of a room the engine has produced. */
function refFloorIn2(r) {
  const s = shapeOf(r); if (!s) return null;
  if (s.drawn) return scanArea(s.pts);
  const L = parseLength(r.length), W = parseLength(r.width);
  let a = L * W;
  for (const p of r.parts ?? []) { const x = parseLength(p.length), d = parseLength(p.depth); if (x && d) a = p.kind === "add" ? a + x * d : Math.max(0, a - x * d); }
  return a;
}
function refPerimeterIn(r) {
  const s = shapeOf(r); if (!s) return null;
  if (s.drawn) return manhattan(s.pts);
  let p = 2 * (parseLength(r.length) + parseLength(r.width));
  for (const x of r.parts ?? []) if (x.kind === "add" && parseLength(x.length) && parseLength(x.depth)) p += 2 * parseLength(x.depth);
  return p;
}

// =====================================================================================================================
// 2 + 3. Compatibility and reference maths on random rooms
// =====================================================================================================================
for (let i = 0; i < 3000; i++) {
  const r = furnish(randomRoom());
  eq(roomAreas(r), legacy.roomAreas(r), "roomAreas is unchanged for every saved room");
  const m = measureRoom(r);
  ok(near(m.floorSqft * 144, refFloorIn2(r), 1e-9), `floor = independent scan-line area (${m.floorSqft * 144} vs ${refFloorIn2(r)})`);
  ok(near(m.perimeterIn, refPerimeterIn(r), 1e-9), "perimeter = independent reference");
  const H = parseLength(r.height);
  ok(near(m.volumeCuft, m.floorSqft * H / 12, 1e-12), "volume = floor × height");
  ok(near(m.ceilingSqft, m.floorSqft, 0), "ceiling = floor");
  ok(near(m.wallsGrossSqft - m.innerWallsSqft, m.perimeterIn * H / 144, 1e-9), "gross walls = perimeter × height + partitions");
  ok(near(m.wallsNetSqft, Math.max(0, m.wallsGrossSqft - m.openingsSqft), 1e-12), "net walls = gross − doors and windows");
  ok(m.wallsNetSqft <= m.wallsGrossSqft + 1e-12, "net ≤ gross");
}
// hand-checked rooms
{ const r = { id: "h1", name: "", length: "120", width: "96", height: "96", openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A" }], photos: [], notes: "" };
  const m = measureRoom(r);
  eq(m.floorSqft, 80); eq(m.perimeterIn, 432); eq(m.wallsGrossSqft, 288); eq(m.openingsSqft, 32 * 80 / 144); eq(m.volumeCuft, 640);
  eq(roomAreas(r).wallsSqft, 270.2); }
{ // L-shape 10' × 8' with a 4' × 3' corner cut away: 80 − 12 = 68 sq ft, perimeter 36'
  const r = { id: "h2", name: "", length: "120", width: "96", height: "96", outline: { pts: [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]] }, openings: [], photos: [], notes: "" };
  eq(measureRoom(r).floorSqft, 68); eq(measureRoom(r).perimeterIn, 432); }
{ // niche 24" × 12" on a 10' × 8' room: 80 + 2 = 82 sq ft, perimeter + 24"
  const r = { id: "h3", name: "", length: "120", width: "96", height: "96", parts: [{ id: "n", name: "Niche", kind: "add", length: "24", depth: "12", wall: "A" }], openings: [], photos: [], notes: "" };
  eq(measureRoom(r).floorSqft, 82); eq(measureRoom(r).perimeterIn, 456); }
{ // exact thirds: a 10 1/3' wide room is held exactly, the display alone rounds
  const r = { id: "h4", name: "", length: "124", width: "10' 1/3", height: "96", openings: [], photos: [], notes: "" };
  eq(measureRoom(r).widthIn, 120 + 1 / 3); eq(measureRoom(r).floorSqft, 124 * (120 + 1 / 3) / 144); eq(round1(measureRoom(r).floorSqft), 103.6); }
{ // totals over a survey
  const rooms = [randomRoom(false), randomRoom(true)], t = measureRooms(rooms);
  ok(near(t.floorSqft, rooms.reduce((s, r) => s + measureRoom(r).floorSqft, 0), 1e-12) && t.rooms === 2, "measureRooms sums the rooms"); }

// old projects: no IDs, repeated IDs, missing arrays, outlines that no longer match, outline without locks
{ const old = deepFreeze({ id: "", name: "Bath", length: "5' 3 1/2\"", width: "60", height: "8 ft", openings: [{ name: "Door", w: "30", h: "80", count: 1 }, { id: "x", name: "Win", w: "24", h: "36", count: 2, wall: "C" }, { id: "x", name: "Win2", w: "24", h: "36", count: 1, wall: "B" }], walls: [{ id: "x", x1: 20, y1: 0, x2: 20, y2: 30 }], parts: [{ name: "Niche", kind: "add", length: "12", depth: "4", wall: "A" }], photos: [], notes: "" });
  const fixed = ensureIds(old);
  const ids = [...fixed.openings, ...fixed.walls, ...fixed.parts].map(x => x.id);
  eq(new Set(ids).size, ids.length, "ensureIds makes every element's ID unique");
  ok(!ids.includes("x"), "an ID that occurs three times (damaged data) belongs to none of them afterwards");
  eq(ensureIds(fixed), fixed, "ensureIds is idempotent (same object when nothing is missing)");
  eq({ ...fixed, openings: fixed.openings.map(({ id: _id, ...o }) => o), walls: fixed.walls.map(({ id: _id, ...o }) => o), parts: fixed.parts.map(({ id: _id, ...o }) => o) },
    { ...old, openings: old.openings.map(({ id: _id, ...o }) => o), walls: old.walls.map(({ id: _id, ...o }) => o), parts: old.parts.map(({ id: _id, ...o }) => o) }, "ensureIds changes nothing but IDs");
  eq(roomAreas(fixed), legacy.roomAreas(old), "an old room measures as before");
  const res = apply(old, { type: "setSize", dim: "height", value: 100 }, { confirm: true });   // its counted window is split: confirmed
  ok(res.ok && res.room.height === "100", "an old room without IDs can be edited"); }
{ const stale = { id: "s", name: "", length: "130", width: "96", height: "96", outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] }, openings: [], photos: [], notes: "" };
  ok(!outlineCounts(stale) && !shapeOf(stale).drawn && shapeOf(stale).box.x1 === 130, "an outline that no longer matches length × width is ignored, as before"); }
{ const noLocks = { id: "nl", name: "", length: "120", width: "96", height: "96", outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] }, openings: [], photos: [], notes: "" };
  eq(shapeOf(noLocks).locks, ["H", "V", "H", "V"], "missing locks are derived from the walls (H / V)"); }
{ const sv = ensureSurveyIds({ id: "sv", date: "", title: "", rooms: [{ id: "a", name: "", length: "", width: "", height: "", openings: [], photos: [], notes: "" }, { id: "a", name: "", length: "", width: "", height: "", openings: [], photos: [], notes: "" }, { id: "", name: "", length: "", width: "", height: "", openings: [], photos: [], notes: "" }], notes: "", createdAt: "", updatedAt: "" });
  eq(new Set(sv.rooms.map(r => r.id)).size, 3, "rooms with repeated or missing IDs get unique ones"); ok(!sv.rooms.some(r => r.id === "a"), "a repeated room ID belongs to no room afterwards"); }

// =====================================================================================================================
// 4. ≥ 10 000 random scenarios: atomic, no mutation, parts inside, confirmation, stable IDs, exact undo / redo
// =====================================================================================================================
/** The opening rules after an operation: an opening that was fine before is fine after (or its change says it needs
 *  the owner's check); every opening that is fine sits on a real wall's existing part, under the ceiling, and no two
 *  overlap (along the wall and in height); so no wall loses more area than it has. */
function checkOpeningsAfter(before, after, s, changes) {
  const sb = shapeOf(before), was = sb ? readOpenings(sb, before) : new Map(), now = readOpenings(s, after), Hh = parseLength(after.height);
  for (const o of after.openings ?? []) {
    const a = now.get(o.id), b = was.get(o.id);
    if (a.status === "review") ok(!b || b.status === "review" || changes.some(c => (c.id === o.id && c.action === "needs-review") || (Array.isArray(c.after) && c.after.some(x => x.id === o.id))) || !(before.openings ?? []).some(x => x.id === o.id), "an opening that was fine is never silently made doubtful");
    if (a.status === "review") continue;
    for (const p of a.spots) {
      const wall = s.walls.find(w => w.id === p.wallId);
      ok(wall && usable(s, after, wall).some(([g0, g1]) => p.start >= g0 - 1e-6 && p.end <= g1 + 1e-6), "an opening sits on a part of a real wall that exists");
      ok(Hh === null || p.z1 <= Hh + 1e-6, "under the ceiling");
    }
  }
  const spots = [...now.values()].filter(v => v.status !== "review").flatMap(v => v.spots);
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
    const a = spots[i], b = spots[j];
    ok(a.wallId !== b.wallId || !(a.start < b.end - 1e-6 && b.start < a.end - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6), "no two openings overlap");
  }
}
const elementIds = r => new Map([...(r.openings ?? []).map(x => [x.id, "opening"]), ...(r.walls ?? []).map(x => [x.id, "partition"]), ...(r.parts ?? []).map(x => [x.id, x.kind === "cut" ? "cut" : "niche"])]);
function randomOp(r) {
  const s = shapeOf(r);
  const someId = list => (list?.length ? pick(list).id : "missing");
  const len = () => (R() < 0.85 ? pick([sixteenth(12, 400), R() * 300 + 6, sixteenth(1, 60)]) : pick([-5, 0, NaN, 1e7]));
  switch (int(0, 13)) {
    case 0: return { type: "setSize", dim: pick(["length", "width", "height"]), value: len() };
    case 1: case 2: return { type: "setWall", wall: s ? pick(s.walls).id : "A", value: len() };
    case 3: return { type: "moveCorner", index: int(-1, (s?.pts.length ?? 4)), to: s ? [s.pts[0][0] + sixteenth(-24, 24), s.pts[0][1] + sixteenth(-24, 24)] : [0, 0] };
    case 4: { const o = randomOutline(); return { type: "setOutline", pts: R() < 0.05 ? [[0, 0], [10, 10], [10, 0], [0, 10]] : o.pts }; }
    case 5: {
      if (R() < 0.5 && s) { const wall = pick(s.walls); return { type: "addOpening", opening: { id: uid("o"), name: pick(["Door", "Window"]), w: storeLength(sixteenth(12, 48)), h: storeLength(sixteenth(12, 84)), count: 1, wallId: wall.id, at: R() * wall.length, ...(R() < 0.5 ? { sill: sixteenth(0, 60) } : {}) } }; }
      return { type: "addOpening", opening: { id: uid("o"), name: "Door", w: storeLength(len()), h: "80", count: 1, wall: pick(["A", "B", "C", "D", "E"]), t: R() } };
    }
    case 6: return { type: "updateOpening", id: someId(r.openings), patch: { w: storeLength(len()) } };
    case 7: return { type: "removeOpening", id: someId(r.openings) };
    case 8: { const x = s ? s.box.x1 * R() : 10, y = s ? s.box.y1 * R() : 10; return { type: "addPartition", partition: { id: uid("p"), x1: x, y1: y, x2: x, y2: y + sixteenth(-60, 120), th: 4.5 } }; }
    case 9: return { type: "updatePartition", id: someId(r.walls), patch: { y2: (r.walls?.[0]?.y2 ?? 0) + sixteenth(-40, 40) } };
    case 10: return { type: "removePartition", id: someId(r.walls) };
    case 11: return { type: "addPart", part: { id: uid("n"), name: "Niche", kind: pick(["add", "cut"]), length: storeLength(sixteenth(4, 60)), depth: storeLength(sixteenth(4, 30)), wall: pick(["A", "B", "C", "D", "AB", "BC", "CD", "DA"]) } };
    case 12: return { type: "updatePart", id: someId(r.parts), patch: { length: storeLength(len()) } };
    default: return { type: "removePart", id: someId(r.parts) };
  }
}
let scenarios = 0, refused = 0, confirmed = 0, plain = 0, noops = 0;
for (let seq = 0; seq < 2500; seq++) {
  let room = ensureIds(furnish(randomRoom()));
  // mixed formats: some rooms also carry old-style openings saved by the current app (wall letter / share / count,
  // or nothing at all), added raw — the engine must read them without changing them unless an edit needs it
  if (R() < 0.4) room = { ...room, openings: [...room.openings, ...Array.from({ length: int(1, 3) }, () => ({ id: uid("old"), name: pick(["Door", "Window", "Вікно"]), w: storeLength(sixteenth(12, 40)), h: storeLength(sixteenth(20, 80)), count: pick([1, 1, 2]), ...(R() < 0.7 ? { wall: pick(["A", "B", "C", "D"]) } : {}), ...(R() < 0.5 ? { t: R() } : {}) }))] };
  const states = [room];
  for (let k = 0; k < 5; k++) {
    const before = deepFreeze(room), snapshot = JSON.stringify(before), op = randomOp(before);
    const res = apply(before, op);
    scenarios++;
    eq(JSON.stringify(before), snapshot, "the input room is never changed");
    if (!res.ok && res.reason === "invalid") { refused++; ok(typeof res.error === "string", "a refusal says why"); continue; }
    let after;
    if (!res.ok) {
      confirmed++;
      ok(res.changes.length > 0, "a confirmation lists what would change");
      const yes = apply(before, op, { confirm: true });
      ok(yes.ok, "confirming applies the same operation");
      eq(yes.room, res.preview, "what is confirmed is exactly what was previewed");
      after = yes.room;
    } else { plain++; after = res.room; }
    ok(consistent(after), "after every operation all parts are inside the room and the outline is usable");
    const s = shapeOf(after);
    if (s) {
      ok(!validOutline(s.pts), "outline valid");
      ok(!validOutline(s.boundary), "the real floor (cut corners, niche bays) is a usable outline");
      for (const w of after.walls ?? []) ok(inside(s.boundary, (w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2) && inside(s.boundary, w.x1, w.y1) && inside(s.boundary, w.x2, w.y2), "partition inside the room's real floor");
      ok(near(measureRoom(after).floorSqft * 144, refFloorIn2(after), 1e-9), "area = independent reference after the change");
      ok(near(scanArea(s.boundary), refFloorIn2(after), 1e-9), "the floor drawn (boundary) has exactly the measured area");
      checkOpeningsAfter(before, after, s, res.ok ? res.changes : res.changes);
    }
    // IDs: unique, unchanged for what stays, and nothing disappears without being listed as a removal
    const B = elementIds(before), A = elementIds(after);
    const all = [...(after.openings ?? []), ...(after.walls ?? []), ...(after.parts ?? [])].map(x => x.id);
    eq(new Set(all).size, all.length, "IDs stay unique");
    for (const [id, kind] of A) if (B.has(id)) eq(B.get(id), kind, "an ID keeps meaning the same element");
    const gone = [...B.keys()].filter(id => !A.has(id)).sort();
    const listed = (res.ok ? res.changes : res.changes).filter(c => c.action === "removed" && c.kind !== "outline").map(c => c.id).sort();
    eq(gone, listed, "every removal is listed (nothing is removed silently)");
    if (s?.drawn && shapeOf(before)?.drawn && s.pts.length === shapeOf(before).pts.length && op.type !== "setOutline") eq(s.walls.map(w => w.id), shapeOf(ensureIds(before)).walls.map(w => w.id), "outline walls keep their IDs");
    eq(after.name, before.name, "typed names are never touched"); eq(after.notes, before.notes, "typed notes are never touched");
    // an operation that changes nothing returns the same room, so it adds no Undo step
    if (after !== room) { room = after; states.push(room); } else noops++;
  }
  // undo all the way back, then redo all the way forward: every state exactly as it was
  let h = H.start(states[0]); for (const st of states.slice(1)) h = H.commit(h, st);
  for (let k = states.length - 1; k >= 0; k--) { eq(h.present, states[k], "undo restores the full previous state"); h = H.undo(h); }
  for (let k = 0; k < states.length; k++) { eq(h.present, states[k], "redo restores the full state"); if (k < states.length - 1) h = H.redo(h); }
}
ok(scenarios >= 10000, `at least 10 000 random scenarios (${scenarios})`);
ok(refused > 1000 && confirmed > 1000 && plain > 3000, `scenarios cover refusals (${refused}), confirmations (${confirmed}) and plain changes (${plain})`);

// many changes in a row, each confirmed: still consistent, still matching the reference, undo back to the start
for (let i = 0; i < 300; i++) {
  let r = ensureIds(furnish(randomRoom())); const first = r; let h = H.start(r);
  for (let k = 0; k < 20; k++) { const res = apply(r, randomOp(r), { confirm: true }); if (res.ok) { r = res.room; h = H.commit(h, r); } }
  ok(consistent(r), "consistent after 20 changes");
  while (H.canUndo(h)) h = H.undo(h);
  eq(h.present, first, "20 undos bring back the starting room exactly");
}

// =====================================================================================================================
// Walls changed from any starting corner and in either drawing direction
// =====================================================================================================================
for (const reverse of [false, true]) for (let k = 0; k < 4; k++) {
  let pts = [[0, 0], [120, 0], [120, 96], [0, 96]]; if (reverse) pts = [...pts].reverse(); pts = [...pts.slice(k), ...pts.slice(0, k)];
  const r = { id: "o" + k + reverse, name: "", length: "120", width: "96", height: "96", outline: { pts }, openings: [], photos: [], notes: "" };
  const s = shapeOf(r);
  for (const w of s.walls) {
    const res = apply(r, { type: "setWall", wall: w.id, value: 150 });
    ok(res.ok, "setWall works from any start");
    const horizontal = w.side === "A" || w.side === "C";
    eq([parseLength(res.room.length), parseLength(res.room.width)], horizontal ? [150, 96] : [120, 150], `wall ${w.side} (start ${k}, ${reverse ? "counter-clockwise" : "clockwise"}) changes the right size`);
    eq(measureRoom(res.room).floorSqft * 144, horizontal ? 150 * 96 : 120 * 150, "area follows");
  }
}
// L-shapes: every wall, every start, both directions — the wall gets the new length, the shape stays closed and
// rectilinear, and the area equals the scan-line reference
for (const reverse of [false, true]) for (let k = 0; k < 6; k++) {
  let pts = [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]]; if (reverse) pts = [...pts].reverse(); pts = [...pts.slice(k), ...pts.slice(0, k)];
  const r = { id: "L" + k + reverse, name: "", length: "120", width: "96", height: "96", outline: { pts }, openings: [], photos: [], notes: "" };
  for (const w of shapeOf(r).walls) {
    const res = apply(r, { type: "setWall", wall: w.id, value: w.length + 12 }, { confirm: true });
    ok(res.ok, `L-shape wall ${w.id} (start ${k}, ${reverse ? "counter-clockwise" : "clockwise"}) can be changed`);
    const s2 = shapeOf(res.room), w2 = s2.walls.find(x => x.id === w.id);
    ok(near(w2.length, w.length + 12, 1e-9), `L-shape wall ${w.id} (start ${k}) gets its new length`);
    ok(s2.pts.every((p, i) => { const q = s2.pts[(i + 1) % s2.pts.length]; return p[0] === q[0] || p[1] === q[1]; }), "walls stay at 90°");
    ok(near(measureRoom(res.room).floorSqft * 144, scanArea(s2.pts), 1e-9), "area = reference");
  }
}

// =====================================================================================================================
// 5. Codex findings of PR #27 and PR #28 — one regression each
// =====================================================================================================================
const base = () => ({ id: "c", name: "Кухня Олі", length: "120", width: "96", height: "96", openings: [{ id: "door", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }], walls: [{ id: "p1", x1: 60, y1: 0, x2: 60, y2: 60, th: 4.5 }], parts: [{ id: "n1", name: "Niche", kind: "add", length: "24", depth: "12", wall: "C" }], photos: [], notes: "Записано як є", plan: { summary: "old", condition: "", tasks: [], questions: [], createdAt: "" } });
const survey = rooms => ({ id: "sv", date: "", title: "", rooms, notes: "", createdAt: "", updatedAt: "" });
{ // #27-1 a changed measurement makes the room's work plan out of date
  const res = applyToSurvey(survey([base()]), "c", { type: "setSize", dim: "height", value: 100 });
  ok(res.ok && res.survey.rooms[0].plan === undefined, "#27: a plan computed for the old sizes is cleared"); }
{ // #27-2 / #28-9 text the owner typed is never translated or rewritten by the engine
  const res = applyAll(base(), [{ type: "setSize", dim: "length", value: 130 }, { type: "setWall", wall: "B", value: 100 }]);
  ok(res.ok && res.room.name === "Кухня Олі" && res.room.notes === "Записано як є", "#27 / #28: typed names and notes are kept exactly"); }
{ // #28-1 a niche keeps counting after a wall length change
  const res = apply(base(), { type: "setWall", wall: "A", value: 132 });
  ok(res.ok && res.room.parts.length === 1 && measureRoom(res.room).floorSqft === (132 * 96 + 24 * 12) / 144, "#28: niche area kept after editing a wall"); }
{ // #28-2 doors and windows have a place on a drawn (non-rectangular) room
  const r = { ...base(), walls: [], parts: [], outline: { pts: [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]] } };
  const s = shapeOf(r);
  ok(s.drawn && !isRect(s), "drawn L-shape");
  const res = apply(r, { type: "addOpening", opening: { id: "w2", name: "Window", w: "30", h: "40", count: 1, wall: "B", t: 0.5 } });
  ok(res.ok, "#28: an opening can be placed on a drawn room's wall"); }
{ // #28-3 the room chosen in one tool is the room the next tool changes
  const a = base(), b = { ...base(), id: "other", name: "Other" };
  const res = applyToSurvey(survey([a, b]), "other", { type: "setSize", dim: "length", value: 144 });
  ok(res.ok && res.survey.rooms[0] === a && parseLength(res.survey.rooms[1].length) === 144, "#28: only the chosen room changes; the others are the same objects"); }
{ // #28-4 explicit units on a single number
  eq([parseLength("10 ft"), parseLength("120 in"), parseLength("120\""), parseLength("10'")], [120, 120, 120, 120], "#28: ft / in / ' / \" on one number"); }
{ // #28-5 a partition added to a drawn room stays inside it
  const r = { ...base(), walls: [], parts: [], outline: { pts: [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]] } };
  const res = apply(r, { type: "addPartition", partition: { id: "pX", x1: 100, y1: 0, x2: 100, y2: 30 } });
  ok(!res.ok && res.error === "outside-the-room", "#28: a partition outside the drawn room is refused");
  const res2 = apply(r, { type: "addPartition", partition: { id: "pY", x1: 100, y1: 40, x2: 100, y2: 90 } });
  ok(res2.ok, "a partition inside is accepted"); }
{ // #28-6 / #28-8 two edits in one instruction: both applied, or neither
  const both = applyAll(base(), [{ type: "setWall", wall: "A", value: 144 }, { type: "addOpening", opening: { id: "w9", name: "Window", w: "36", h: "48", count: 1, wall: "B" } }]);
  ok(both.ok && parseLength(both.room.length) === 144 && both.room.openings.length === 2, "#28: both edits applied");
  const r0 = deepFreeze(base());
  const none = applyAll(r0, [{ type: "setWall", wall: "A", value: 144 }, { type: "addOpening", opening: { id: "w9", name: "Window", w: "500", h: "48", count: 1, wall: "B" } }]);
  ok(!none.ok && none.reason === "invalid" && none.error === "no-free-wall", "#28: if one edit is impossible, none is kept"); }
{ // #28-7 decimal commas
  eq([parseLength("10,5"), parseLength("120,25"), parseLength("7,75 in")], [10.5, 120.25, 7.75], "#28: decimal comma read as a point"); }
{ // #28-10 the resized size follows the wall's own direction (covered for every start above)
  const r = { ...base(), outline: { pts: [[0, 96], [0, 0], [120, 0], [120, 96]] } };
  const res = apply(r, { type: "setWall", wall: shapeOf(r).walls.find(w => w.side === "D").id, value: 108 }, { confirm: true });
  ok(res.ok && parseLength(res.room.width) === 108 && parseLength(res.room.length) === 120, "#28: a vertical first wall changes the width"); }
{ // #28-11 moving one room on the floor never moves another
  const rooms = [base(), { ...base(), id: "b" }, { ...base(), id: "c2" }], sv = survey(rooms), before = layout(rooms);
  const res = moveRoom(sv, "b", [500, 300]);
  const after = layout(res.survey.rooms);
  ok(res.ok && after.get("c")[0] === before.get("c")[0] && after.get("c2")[0] === before.get("c2")[0] && after.get("b")[0] === 500, "#28: the other rooms stay where they were"); }
{ // #28-12 partitions are checked again when the room shrinks — and nothing is cut without confirmation
  const r0 = deepFreeze(base());
  const res = apply(r0, { type: "setSize", dim: "width", value: 40 });
  ok(!res.ok && res.reason === "needs-confirm" && res.changes.some(c => c.id === "p1" && c.action === "clipped"), "#28: shrinking asks before cutting the partition");
  const yes = apply(r0, { type: "setSize", dim: "width", value: 40 }, { confirm: true });
  ok(yes.ok && yes.room.walls[0].y2 === 40 && consistent(yes.room), "#28: confirmed — the partition ends at the new wall"); }
{ // #28-13 no fitting while a size is being typed: only the committed value changes the room
  const sv0 = deepFreeze(survey([base()]));
  let d = begin("c", { dim: "width" });
  for (const t of ["4", "40", "4", "", "9", "96", "96 1/2"]) d = edit(d, t);           // typing: the survey is not touched
  eq(sv0.rooms[0].walls[0].y2, 60, "typing changes nothing");
  const half = commitDraft(sv0, edit(d, "4"));
  ok(!half.ok && half.reason === "needs-confirm", "#28: committing a value that would cut a partition asks first");
  const done = commitDraft(sv0, d);
  ok(done.ok && parseLength(done.survey.rooms[0].width) === 96.5 && done.survey.rooms[0].walls[0].y2 === 60, "#28: the committed size is applied; nothing was cut on the way");
  const junk = commitDraft(sv0, edit(d, "abc"));
  ok(!junk.ok && junk.error === "not-a-length", "a draft that is not a length is refused at commit"); }
{ // #28-14 (round 5, partitions) a drawn room that is resized by its length becomes a rectangle only after confirmation
  const r = deepFreeze({ ...base(), walls: [], parts: [], outline: { pts: [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]] } });
  const res = apply(r, { type: "setSize", dim: "length", value: 130 });
  ok(!res.ok && res.reason === "needs-confirm" && res.changes.some(c => c.kind === "outline" && c.action === "removed"), "a drawn outline is not dropped without asking");
  const rect = { ...r, outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] } };
  const res2 = apply(rect, { type: "setSize", dim: "length", value: 130 });
  ok(res2.ok && parseLength(res2.room.length) === 130 && !res2.room.outline, "a drawn plain rectangle just takes the new length (nothing is lost)"); }

// ---- Codex findings on PR #29 (round 1) ----
{ // three-corner outlines are refused (the area formulas and the plan read outlines from four corners)
  const r = deepFreeze(base());
  const res = apply(r, { type: "setOutline", pts: [[0, 0], [120, 0], [0, 96]] });
  ok(!res.ok && res.error === "too-few-corners", "#29: a triangle outline is refused, not measured as a rectangle"); }
{ // moving the outline's origin keeps partitions in place (they move with the normalization)
  const r = { ...base(), parts: [], walls: [{ id: "px", x1: 110, y1: 10, x2: 110, y2: 80, th: 4.5 }], floorPos: { x: 500, y: 200 }, outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] } };
  const res = apply(r, { type: "moveCorner", index: 0, to: [24, 0] }, { confirm: true });
  ok(res.ok, "moving corner 0 inward works");
  const w = res.room.walls.find(x => x.id === "px");
  ok(w && res.room.floorPos.x + w.x1 === 500 + 110, "#29: the partition keeps its place on the floor after the origin moves (not removed)");
  const out = apply(r, { type: "moveCorner", index: 0, to: [-24, 0] }, { confirm: true });
  ok(out.ok && out.room.floorPos.x + out.room.walls[0].x1 === 610, "#29: expanding to the left does not move existing partitions on the floor"); }
{ // a new element cannot take an ID used by another kind of element
  const r = deepFreeze(base());
  const res = apply(r, { type: "addOpening", opening: { id: "p1", name: "Window", w: "24", h: "36", count: 1, wall: "B" } });
  ok(!res.ok && res.error === "id-taken", "#29: an opening with a partition's ID is refused");
  ok(!apply(r, { type: "addPart", part: { id: "door", name: "Niche", kind: "add", length: "12", depth: "6", wall: "A" } }).ok, "#29: a niche with a door's ID is refused");
  ok(!apply(r, { type: "addPartition", partition: { id: "n1", x1: 20, y1: 10, x2: 20, y2: 50 } }).ok, "#29: a partition with a niche's ID is refused");
  const upd = apply(r, { type: "updatePartition", id: "p1", patch: { y2: 50 } });
  ok(upd.ok && upd.room.walls[0].id === "p1", "the existing partition keeps its ID and can still be edited"); }
{ // outlines a little off the axis load: inferred locks only where a wall really is horizontal / vertical
  const r = deepFreeze(base());
  const res = apply(r, { type: "setOutline", pts: [[0, 0], [120, 0.25], [120, 96], [0, 96]] }, { confirm: true });
  ok(res.ok, "#29: a closed outline with a wall 1/4\" off the axis is accepted");
  eq(res.room.locks, ["", "V", "H", "V"], "the slightly angled wall stays free");
  const stale = { ...res.room, locks: ["H", "V", "H", "V"] };
  eq(shapeOf(stale).locks, ["", "V", "H", "V"], "a stored lock the outline does not keep is not treated as a constraint");
  ok(apply(stale, { type: "setWall", wall: shapeOf(stale).walls[2].id, value: 110 }, { confirm: true }).ok, "and its other walls can still be changed"); }
{ // a door or niche in a clipped partition is fitted to what is left of the partition, and listed
  const r = deepFreeze({ ...base(), parts: [], walls: [{ id: "pd", x1: 60, y1: 0, x2: 60, y2: 60, th: 4.5, door: { at: 20, w: 32, h: 80 }, niche: { at: 4, w: 12, h: 30, y: 30, side: 1 } }] });
  const res = apply(r, { type: "setSize", dim: "width", value: 24 });
  ok(!res.ok && res.reason === "needs-confirm" && res.changes.some(c => c.id === "pd:door" && c.action === "narrowed"), "#29: the partition's door is part of what is confirmed");
  const yes = apply(r, { type: "setSize", dim: "width", value: 24 }, { confirm: true });
  const w = yes.room.walls[0];
  ok(yes.ok && w.y2 === 24 && w.door.at === 0 && w.door.w === 24 && w.niche.at === 4 && w.niche.w === 12, "#29: the door is narrowed to the 24\" left, the niche that fits stays");
  ok(consistent(yes.room), "consistent");
  ok(Math.abs(measureRoom(yes.room).innerWallsSqft - Math.max(0, 2 * 24 * 96 - 2 * 24 * 80 - 4.5 * 96 * 2) / 144) < 1e-9 && measureRoom({ ...yes.room, walls: [{ ...w, door: { ...w.door, w: 12 } }] }).innerWallsSqft === (2 * 24 * 96 - 2 * 12 * 80 - 4.5 * 96 * 2) / 144, "the measured door is the fitted one");
  // a clipped start: the door keeps its place in the room
  const r2 = { ...base(), parts: [], outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] }, walls: [{ id: "pe", x1: 60, y1: 0, x2: 60, y2: 90, th: 4.5, door: { at: 40, w: 30, h: 80 } }] };
  const moved = apply(r2, { type: "moveCorner", index: 0, to: [0, 20] }, { confirm: true });
  ok(moved.ok, "moving the top wall down works");
  const pe = moved.room.walls.find(x => x.id === "pe");
  ok(pe && pe.y1 === 0 && pe.y2 === 70 && pe.door.at === 20 && pe.door.w === 30 && consistent(moved.room), "#29: the cut start moves the door's offset so the door stays where it was in the room");
  const door = apply({ ...base(), parts: [], walls: [{ id: "pf", x1: 60, y1: 10, x2: 60, y2: 50, door: { at: 30, w: 30, h: 80 } }] }, { type: "setSize", dim: "height", value: 97 });
  ok(!door.ok || door.room.walls[0].door.at + door.room.walls[0].door.w <= 40 + 1e-9, "an old door sticking out of its partition is put back inside");
  ok(!apply(base(), { type: "addPartition", partition: { id: "pg", x1: 30, y1: 10, x2: 30, y2: 40, door: { at: 20, w: 32, h: 80 } } }).ok, "a new partition with a door longer than itself is refused"); }

// ---- Codex findings on PR #29 (round 2) and the self-check that followed ----
{ // partitions are checked against the real floor: a new cut corner over a partition is previewed and confirmed
  const r = deepFreeze({ ...base(), parts: [], walls: [{ id: "pc", x1: 108, y1: 0, x2: 108, y2: 50, th: 4.5 }] });
  const res = apply(r, { type: "addPart", part: { id: "cAB", name: "Cut", kind: "cut", length: "24", depth: "24", wall: "AB" } });
  ok(!res.ok && res.reason === "needs-confirm" && res.changes.some(c => c.id === "pc" && c.action === "clipped"), "#29: a cut corner over a partition asks first");
  const yes = apply(r, { type: "addPart", part: { id: "cAB", name: "Cut", kind: "cut", length: "24", depth: "24", wall: "AB" } }, { confirm: true });
  ok(yes.ok && yes.room.walls[0].y1 === 24 && consistent(yes.room), "#29: confirmed — the partition starts below the cut corner");
  ok(!consistent({ ...r, parts: [{ id: "cAB", name: "Cut", kind: "cut", length: "24", depth: "24", wall: "AB" }] }), "#29: consistent() sees a partition in a cut corner");
  ok(!apply(yes.room, { type: "addPartition", partition: { id: "pz", x1: 110, y1: 2, x2: 110, y2: 20 } }).ok, "a new partition in the cut corner is refused");
  const bay = { ...base(), walls: [], parts: [{ id: "nb", name: "Niche", kind: "add", length: "24", depth: "12", wall: "A", pos: "middle" }] };
  ok(apply(bay, { type: "addPartition", partition: { id: "pq", x1: 60, y1: -10, x2: 60, y2: 40 } }).ok, "a partition may reach into a niche bay"); }
{ // committing the value a room already has does not drop its drawing
  const r = deepFreeze({ ...base(), walls: [], parts: [], outline: { pts: [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]] } });
  const res = apply(r, { type: "setSize", dim: "length", value: 120 });
  ok(res.ok && res.changes.length === 0 && res.room.outline && measureRoom(res.room).floorSqft === 68, "#29: an unchanged length keeps the L-shape (68 sq ft)");
  const d = commitDraft(survey([r]), begin("c", { dim: "length" }, "120"));
  ok(d.ok && d.survey.rooms[0].outline, "#29: committing the same value from a draft keeps the drawing too"); }
{ // a door / window count is a whole number from 1
  const r = deepFreeze(base());
  for (const count of [-1, 0, 1.5, Infinity, NaN, 1000]) ok(!apply(r, { type: "addOpening", opening: { id: "o" + count, name: "Door", w: "32", h: "80", count, wall: "B" } }).ok, `#29: count ${count} is refused`);
  ok(!apply(r, { type: "updateOpening", id: "door", patch: { count: -2 } }).ok, "#29: an update cannot make the count negative");
  let rw = r; for (let k = 0; k < 4; k++) { const res = apply(rw, { type: "addOpening", opening: { id: "ow" + k, name: "Window", w: "24", h: "36", count: 1, wall: "B" } }); ok(res.ok, `window ${k + 1} of 24\" fits the 96\" wall`); rw = res.room; }
  ok(apply(rw, { type: "addOpening", opening: { id: "ow5", name: "Window", w: "24", h: "36", count: 1, wall: "B" } }).error === "no-free-wall", "a fifth does not");
  ok(!apply(r, { type: "addOpening", opening: { id: "oh", name: "Door", w: "32", h: "120", count: 1, wall: "B" } }).ok, "a door taller than the room is refused");
  const low = apply(r, { type: "setSize", dim: "height", value: 72 });
  ok(!low.ok && low.reason === "needs-confirm" && low.changes.some(c => c.id === "door" && c.action === "shortened"), "lowering the ceiling below a door asks first");
  ok(apply(r, { type: "setSize", dim: "height", value: 72 }, { confirm: true }).room.openings[0].h === "72", "confirmed — the door is as tall as the room"); }
{ // outlines whose walls touch at a corner are refused (the area and the inside test would disagree)
  eq(validOutline([[0, 0], [120, 0], [60, 48], [0, 120], [120, 120], [60, 48]]), "walls-cross", "#29: two lobes touching at one corner");
  ok(!apply(base(), { type: "setOutline", pts: [[0, 0], [120, 0], [60, 48], [0, 120], [120, 120], [60, 48]] }).ok, "#29: setOutline refuses it");
  eq(validOutline([[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]]), null, "an ordinary L-shape is fine");
  eq(validOutline([[0, 0], [120, 0], [120, 96], [60, 96], [60, 130], [60, 96.0000001], [0, 96]]) !== null, true, "a spike (a wall doubling back) is refused");
  eq(validOutline([[0, 0], [60, 0], [120, 0], [120, 96], [0, 96]]), null, "a corner in the middle of a straight wall is fine"); }
{ // one cut per corner; niches only on the free part of their wall; overlapping niches are refused
  const r = deepFreeze({ ...base(), walls: [], parts: [{ id: "c1", name: "Cut", kind: "cut", length: "30", depth: "20", wall: "AB" }] });
  ok(!apply(r, { type: "addPart", part: { id: "c2", name: "Cut", kind: "cut", length: "10", depth: "10", wall: "AB" } }).ok, "a second cut on the same corner is refused");
  ok(apply(r, { type: "updatePart", id: "c1", patch: { length: "36" } }).ok, "the existing cut can still be changed");
  ok(!apply(r, { type: "addPart", part: { id: "n9", name: "Niche", kind: "add", length: "100", depth: "10", wall: "A" } }).ok, "a niche longer than the free 90\" of wall A is refused");
  const n90 = apply(r, { type: "addPart", part: { id: "n9", name: "Niche", kind: "add", length: "90", depth: "10", wall: "A" } });
  ok(!n90.ok && n90.reason === "needs-confirm" && n90.changes.some(c => c.id === "door" && c.action === "needs-review"), "90\" fits, but its mouth takes the door's wall: the door is marked for the owner's check — confirmed first");
  ok(apply(r, { type: "addPart", part: { id: "n9", name: "Niche", kind: "add", length: "90", depth: "10", wall: "A" } }, { confirm: true }).room.openings[0].id === "door", "and the door is kept, not removed");
  const two = { ...base(), walls: [], parts: [{ id: "na", name: "Niche", kind: "add", length: "60", depth: "10", wall: "A", pos: "start" }] };
  const over = apply(two, { type: "addPart", part: { id: "nb", name: "Niche", kind: "add", length: "70", depth: "10", wall: "A", pos: "end" } });
  ok(!over.ok && over.error === "parts-overlap", "two niches that would overlap are refused");
  const shrink = apply({ ...base(), walls: [], openings: [], parts: [{ id: "nc", name: "Niche", kind: "add", length: "48", depth: "10", wall: "A" }, { id: "cc", name: "Cut", kind: "cut", length: "40", depth: "30", wall: "AB" }] }, { type: "setSize", dim: "length", value: 80 }, { confirm: true });
  ok(shrink.ok && parseLength(shrink.room.parts.find(p => p.id === "nc").length) === 40 && consistent(shrink.room), "a shorter room shortens the niche to the free part of its wall");
  ok(!apply(base(), { type: "addPartition", partition: { id: "ph", x1: 20, y1: 10, x2: 20, y2: 50, h: -5 } }).ok, "a partition with a negative height is refused"); }

{ // nothing changed → nothing cleared; old data problems are corrected with confirmation, not by refusing edits
  const sv = survey([base()]);
  const same1 = applyToSurvey(sv, "c", { type: "setSize", dim: "height", value: 96 });
  ok(same1.ok && same1.survey === sv && sv.rooms[0].plan, "committing the same height keeps the survey and the room's work plan");
  const same2 = applyToSurvey(sv, "c", { type: "setWall", wall: "A", value: 120 });
  ok(same2.ok && same2.survey === sv, "the same wall length changes nothing");
  const old = deepFreeze({ ...base(), height: "72", openings: [{ id: "od", name: "Door", w: "32", h: "80", count: -1, wall: "A", t: 1.4 }] });
  // a doubtful old door stays editable; it is not corrected behind the owner's back — it stays marked for checking
  const edit1 = apply(old, { type: "updateOpening", id: "od", patch: { w: "30" } });
  ok(edit1.ok && edit1.room.openings[0].w === "30" && edit1.room.openings[0].h === "80" && edit1.room.openings[0].count === -1, "an old door taller than the room can be edited; nothing else about it is changed");
  ok(openingsToReview(shapeOf(edit1.room), edit1.room).some(x => x.id === "od"), "it stays marked for the owner to check");
  const wide = apply(old, { type: "updateOpening", id: "od", patch: { w: "500" } });
  ok(!wide.ok && wide.reason === "invalid" && wide.error === "outside-the-wall", "a new problem the edit causes is still refused, even next to old ones"); }

// ---- Codex findings on PR #29 (round 3, fixed in the owner-approved 4th round) and the self-check ----
{ // doors and windows fit the wall left between cut corners (and outside niche mouths)
  const r = deepFreeze({ ...base(), walls: [], openings: [], parts: [{ id: "cq", name: "Cut", kind: "cut", length: "96", depth: "24", wall: "AB" }] });
  const res = apply(r, { type: "addOpening", opening: { id: "dq", name: "Door", w: "32", h: "80", count: 1, wall: "A" } });
  ok(!res.ok && res.error === "no-free-wall", "#29: a 32\" door does not fit the 24\" left of wall A");
  ok(apply(r, { type: "addOpening", opening: { id: "dq", name: "Door", w: "24", h: "80", count: 1, wall: "A" } }).ok, "a 24\" door does");
  const withDoor = deepFreeze({ ...base(), walls: [], parts: [] });
  const cut = apply(withDoor, { type: "addPart", part: { id: "cq", name: "Cut", kind: "cut", length: "100", depth: "24", wall: "AB" } });
  ok(!cut.ok && cut.reason === "needs-confirm" && cut.changes.some(c => c.id === "door" && c.action === "narrowed"), "#29: a cut that leaves less wall than the door narrows it — after confirmation");
  const cutYes = apply(withDoor, { type: "addPart", part: { id: "cq", name: "Cut", kind: "cut", length: "100", depth: "24", wall: "AB" } }, { confirm: true }).room;
  ok(consistent(cutYes) && openingsToReview(shapeOf(cutYes), cutYes).length === 0, "and the result is consistent, nothing left to check");
  const raw = { ...withDoor, parts: [{ id: "cq", name: "Cut", kind: "cut", length: "100", depth: "24", wall: "AB" }] };
  ok(openingsToReview(shapeOf(raw), raw).some(x => x.id === "door" && x.reason === "outside-the-wall"), "#29: a saved door wider than what is left of its wall is marked for checking");
  const both = { ...base(), walls: [], openings: [], parts: [{ id: "nn", name: "Niche", kind: "add", length: "48", depth: "12", wall: "A" }, { id: "cc", name: "Cut", kind: "cut", length: "20", depth: "20", wall: "DA" }] };
  const one = apply(both, { type: "addOpening", opening: { id: "d1", name: "Door", w: "32", h: "80", count: 1, wall: "A" } });
  ok(one.ok && one.room.openings[0].at === 20, "one 32\" door fits wall A between the cut corner (to 20\") and the niche mouth (from 72\")");
  ok(apply(one.room, { type: "addOpening", opening: { id: "d2", name: "Door", w: "32", h: "80", count: 1, wall: "A" } }).error === "no-free-wall", "a second does not"); }
{ // the same value again: no geometry change, the work plan stays, no extra Undo step — also for old projects
  const legacy = deepFreeze({ ...base(), walls: [], parts: [], openings: [{ name: "Door", w: "32", h: "80", count: 1, wall: "A" }], outline: { pts: [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]] } });
  for (const op of [{ type: "setSize", dim: "height", value: 96 }, { type: "setSize", dim: "length", value: 120 }, { type: "setWall", wall: "w0", value: 72 }, { type: "moveCorner", index: 1, to: [72, 0] }, { type: "setOutline", pts: [[0, 0], [72, 0], [72, 36], [120, 36], [120, 96], [0, 96]] }]) {
    const res = apply(legacy, op);
    ok(res.ok && res.room === legacy && res.changes.length === 0, `#29: ${op.type} with the value it already has returns the same room (old project, no IDs)`);
    const sv = survey([legacy]), out = applyToSurvey(sv, "c", op);
    ok(out.ok && out.survey === sv && sv.rooms[0].plan, `#29: ${op.type} again keeps the survey and the work plan`);
    let h = H.start(sv); if (out.ok) h = H.commit(h, out.survey);
    ok(!H.canUndo(h), `#29: ${op.type} again adds no Undo step`);
  }
  const sv0 = survey([base()]);
  const sameDoor = applyToSurvey(sv0, "c", { type: "updateOpening", id: "door", patch: { w: "32", h: "80" } });
  ok(sameDoor.ok && sameDoor.survey === sv0, "an edit to what the door already is changes nothing");
  const d = commitDraft(sv0, begin("c", { dim: "width" }, "8 ft"));
  ok(d.ok && d.survey === sv0, "a draft committing the same size in other units (8 ft = 96\") changes nothing");
  const real = apply(legacy, { type: "setSize", dim: "height", value: 100 });
  ok(real.ok && real.room.outline.ids && real.room.openings[0].id, "a real change to an old project gives it IDs"); }
{ // rooms still being measured keep what is known
  const part = (id, length, width) => ({ id, name: id, length, width, height: "96", openings: [], photos: [], notes: "" });
  const rooms = [part("a", "240", ""), part("b", "", "96"), part("c", "100", "80")], lay = layout(rooms);
  eq(lay.get("b"), [276, 0], "#29: the room after a 240\" room with no width yet starts at 240 + 36");
  eq(lay.get("c"), [276 + 120 + 36, 0], "a room with only a width counts as 120\" long, as the floor plan always did");
  const moved = moveRoom(survey(rooms), "c", [1000, 500]);
  eq(moved.survey.rooms.map(r => r.floorPos), [{ x: 0, y: 0 }, { x: 276, y: 0 }, { x: 1000, y: 500 }], "moving one room saves the others where they were shown");
  // saved places are stable: changing one room's size never moves another
  const grown = applyToSurvey(moved.survey, "a", { type: "setSize", dim: "width", value: 120 });
  ok(grown.ok && grown.survey.rooms[1].floorPos.x === 276 && grown.survey.rooms[2].floorPos.x === 1000, "a saved place does not move when another room changes");
  ok(applyToSurvey(survey(rooms), "a", { type: "addOpening", opening: { id: "x", name: "Door", w: "32", h: "80", count: 1, wall: "A" } }).ok, "a door can be added before the width is known");
  ok(!apply(rooms[0], { type: "addPartition", partition: { id: "y", x1: 10, y1: 10, x2: 10, y2: 50 } }).ok, "a partition waits for both sizes");
  eq(measureRoom(rooms[0]).floorSqft, null, "no floor area is invented for a room without a width"); }
{ // undo / redo across a whole survey: every room, every element, every place comes back
  let sv = ensureSurveyIds(survey([furnish(randomRoom(false)), furnish(randomRoom(true)), furnish(randomRoom(false))])), h = H.start(sv);
  const seen = [sv];
  for (let i = 0; i < 300; i++) {
    const r = pick(sv.rooms);
    const res = R() < 0.1 ? moveRoom(sv, r.id, [R() * 900, R() * 900]) : applyToSurvey(sv, r.id, randomOp(r), { confirm: true });
    if (res.ok && res.survey !== sv) { sv = res.survey; h = H.commit(h, sv); seen.push(sv); }
  }
  const last = seen.length - 1, keep = Math.min(last, H.LIMIT);
  for (let k = last; k >= last - keep; k--) { eq(h.present, seen[k], "undo brings back the whole survey"); h = H.undo(h); }
  for (let k = last - keep; k <= last; k++) { eq(h.present, seen[k], "redo brings it forward again"); h = H.redo(h); }
  ok(JSON.stringify(h.present) === JSON.stringify(seen[last]), "nothing was lost on the way"); }

// ---- IDs on old and damaged data (Codex, PR #29 round 4; fixed in the owner-approved 5th round) ----
{ // an engine-format ID that already exists is reserved before new IDs are given, whatever the order
  const op = (id, name) => ({ ...(id === undefined ? {} : { id }), name, w: "24", h: "36", count: 1, wall: "B" });
  const r = deepFreeze({ ...base(), walls: [], parts: [], openings: [op(undefined, "legacy"), op("op-c-0", "known")] });
  const f = ensureIds(r);
  eq(f.openings[1].id, "op-c-0", "#29: the element that holds op-c-0 keeps it");
  ok(f.openings[0].id !== "op-c-0" && f.openings[0].id, "the element without an ID gets a different one");
  const upd = apply(r, { type: "updateOpening", id: "op-c-0", patch: { name: "edited" } });
  ok(upd.ok && upd.room.openings.find(o => o.id === "op-c-0").name === "edited" && upd.room.openings.find(o => o.id !== "op-c-0").name === "legacy", "#29: an edit by op-c-0 changes the right element");
  const rev = ensureIds({ ...r, openings: [...r.openings].reverse() });
  eq(rev.openings.find(o => o.name === "known").id, "op-c-0", "the same in the other order"); }
{ // damaged data: a repeated ID belongs to no element afterwards, and an edit by it is refused as ambiguous
  const r = deepFreeze({ ...base(), openings: [{ id: "dup", name: "A", w: "24", h: "36", count: 1, wall: "B" }, { id: "dup", name: "B", w: "24", h: "36", count: 1, wall: "D" }], walls: [{ id: "solo", x1: 30, y1: 10, x2: 30, y2: 50 }] });
  eq([...repeatedIds(r)], ["dup"], "repeated IDs are found");
  for (const op of [{ type: "updateOpening", id: "dup", patch: { w: "20" } }, { type: "removeOpening", id: "dup" }]) {
    const res = apply(r, op, { confirm: true }); ok(!res.ok && res.error === "ambiguous-id", `#29: ${op.type} by a repeated ID is refused`); }
  const f = ensureIds(r);
  ok(f.openings.every(o => o.id !== "dup") && f.openings[0].id !== f.openings[1].id && f.walls[0].id === "solo", "both get new, different IDs; the unique one stays");
  ok(apply(r, { type: "updatePartition", id: "solo", patch: { y2: 60 } }).ok, "other elements stay editable");
  const cross = { ...base(), openings: [{ id: "p1", name: "Clash", w: "24", h: "36", count: 1, wall: "B" }] };   // same ID as the partition
  ok(!apply(cross, { type: "updatePartition", id: "p1", patch: { y2: 50 } }).ok && apply(cross, { type: "updatePartition", id: "p1", patch: { y2: 50 } }).error === "ambiguous-id", "an ID shared by a door and a partition is ambiguous too");
  const dupWalls = { ...base(), walls: [], parts: [], outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]], ids: ["x", "x", "C", "D"] } };
  ok(apply(dupWalls, { type: "setWall", wall: "x", value: 100 }).error === "ambiguous-id", "a repeated outline wall ID is ambiguous");
  ok(apply(dupWalls, { type: "setWall", wall: "C", value: 130 }, { confirm: true }).ok, "a unique outline wall ID still works");
  const wi = wallIds({ pts: [0, 1, 2, 3], ids: ["w1", undefined, "w1", "w0"] });
  ok(wi[3] === "w0" && new Set(wi).size === 4 && !wi.slice(0, 3).includes("w0") && !wi.includes("w1"), "outline wall IDs: the unique one kept, the repeated one given to no wall, the rest new");
  eq(wallIds({ pts: [0, 1, 2, 3], ids: ["w1", undefined, "w1", "w0"] }), wi, "wallIds is deterministic");
  const sv = survey([{ ...base(), id: "same" }, { ...base(), id: "same" }]);
  ok(applyToSurvey(sv, "same", { type: "setSize", dim: "height", value: 100 }).error === "ambiguous-room", "a change to a repeated room ID is refused");
  ok(!moveRoom(sv, "same", [1, 1]).ok, "and so is moving it"); }
{ // ensureIds is idempotent; add / remove / edit by ID and undo / redo keep every element's identity
  for (let i = 0; i < 1500; i++) {
    // random old and new formats: missing IDs, random IDs, engine-format IDs (some colliding with what would be
    // generated), repeated IDs inside and across lists, in random order
    const room = furnish(randomRoom());
    const pool = () => pick([undefined, "", uid("rand"), `op-${room.id}-${int(0, 4)}`, `wall-${room.id}-${int(0, 4)}`, `part-${room.id}-${int(0, 3)}`, "dup", "dup2"]);
    const scramble = list => (list ?? []).map(x => { const id = R() < 0.5 ? pool() : x.id; const y = { ...x }; if (id === undefined) delete y.id; else y.id = id; return y; }).sort(() => R() - 0.5);
    const raw = deepFreeze({ ...room, openings: scramble(room.openings), walls: room.walls ? scramble(room.walls) : undefined, parts: room.parts ? scramble(room.parts) : undefined });
    const counts = new Map(); for (const x of [...raw.openings, ...(raw.walls ?? []), ...(raw.parts ?? [])]) if (x.id) counts.set(x.id, (counts.get(x.id) ?? 0) + 1);
    const f = ensureIds(raw);
    const all = [...f.openings, ...(f.walls ?? []), ...(f.parts ?? [])];
    eq(new Set(all.map(x => x.id)).size, all.length, "every element ends with a unique ID");
    ["openings", "walls", "parts"].forEach(k => (raw[k] ?? []).forEach((x, j) => {
      if (x.id && counts.get(x.id) === 1) eq(f[k][j].id, x.id, "an element with a valid unique ID keeps it");
      if (x.id && counts.get(x.id) > 1) ok(f[k][j].id !== x.id, "an element with a repeated ID gets a new one");
      eq({ ...f[k][j], id: 0 }, { ...x, id: 0 }, "nothing but the ID changes");
    }));
    eq(ensureIds(f), f, "ensureIds again changes nothing (same object)");
    // edits by ID through the engine on the normalized room: the right element, identity kept through undo / redo
    let cur = f, h = H.start(cur); const hist = [cur];
    for (let k = 0; k < 4; k++) {
      const pickEl = pick([...cur.openings.map(x => ["opening", x]), ...(cur.walls ?? []).map(x => ["partition", x]), ...(cur.parts ?? []).map(x => ["part", x])].concat([["none", null]]));
      let op;
      if (pickEl[0] === "opening") op = R() < 0.5 ? { type: "updateOpening", id: pickEl[1].id, patch: { name: "edited " + k } } : { type: "removeOpening", id: pickEl[1].id };
      else if (pickEl[0] === "partition") op = R() < 0.5 ? { type: "updatePartition", id: pickEl[1].id, patch: { label: "edited " + k } } : { type: "removePartition", id: pickEl[1].id };
      else if (pickEl[0] === "part") op = R() < 0.5 ? { type: "updatePart", id: pickEl[1].id, patch: { name: "edited " + k } } : { type: "removePart", id: pickEl[1].id };
      else op = { type: "addOpening", opening: { id: uid("new"), name: "added", w: "12", h: "12", count: 1, wall: "A" } };
      const res = apply(cur, op, { confirm: true });
      if (!res.ok) continue;
      const before = new Map([...cur.openings, ...(cur.walls ?? []), ...(cur.parts ?? [])].map(x => [x.id, x]));
      for (const x of [...res.room.openings, ...(res.room.walls ?? []), ...(res.room.parts ?? [])]) {
        if (!before.has(x.id)) continue;
        if ("id" in op && op.id === x.id) { if (op.type.startsWith("update")) ok(JSON.stringify(x).includes("edited " + k), "the edit went to the element with that ID"); }
        else if (!res.changes.some(c => c.id === x.id)) eq(x, before.get(x.id), "other elements are untouched");
      }
      if (op.type.startsWith("remove")) ok(![...res.room.openings, ...(res.room.walls ?? []), ...(res.room.parts ?? [])].some(x => x.id === op.id), "the removed element is gone, nothing else");
      cur = res.room; h = H.commit(h, cur); hist.push(cur);
    }
    for (let k = hist.length - 1; k >= 0; k--) { eq(h.present, hist[k], "undo restores each element with its ID"); h = H.undo(h); }
    for (let k = 0; k < hist.length; k++) { eq(h.present, hist[k], "redo too"); if (k < hist.length - 1) h = H.redo(h); }
  }
  // the same for rooms in a survey
  for (let i = 0; i < 300; i++) {
    const rooms = Array.from({ length: int(1, 5) }, () => ({ ...randomRoom(), id: pick([uid("room"), "room-s-0", "room-s-1", "twin", ""]) }));
    const c = new Map(); rooms.forEach(r => c.set(r.id, (c.get(r.id) ?? 0) + 1));
    const sv = ensureSurveyIds(survey(rooms));
    eq(new Set(sv.rooms.map(r => r.id)).size, rooms.length, "every room ends with a unique ID");
    rooms.forEach((r, j) => { if (r.id && c.get(r.id) === 1) eq(sv.rooms[j].id, r.id, "a room with a unique ID keeps it"); });
    eq(ensureSurveyIds(sv), sv, "ensureSurveyIds again changes nothing");
  } }

// ---- Codex findings on PR #29 (round 5, fixed in the owner-approved 6th round): old defaults, openings together ----
{ // parts without a saved wall go where the sketch draws them (by their place in the list), position "end"
  const r = deepFreeze({ ...base(), openings: [], parts: [{ id: "nw", name: "Niche", kind: "add", length: "24", depth: "12" }], walls: [{ id: "pn", x1: 108, y1: -10, x2: 108, y2: 40, th: 4.5 }] });
  ok(consistent(r), "#29: a partition reaching into a wall-less niche (wall A, at the end) fits the saved room");
  const res = apply(r, { type: "setSize", dim: "height", value: 100 });
  ok(res.ok && res.changes.length === 0 && res.room.walls[0].y1 === -10, "#29: an unrelated edit does not clip it");
  const cuts = { ...base(), walls: [], openings: [], parts: [{ id: "a0", name: "x", kind: "add", length: "12", depth: "6" }, { id: "c1", name: "y", kind: "cut", length: "20", depth: "20" }] };
  const bd = shapeOf(cuts).boundary;
  ok(!bd.some(p => p[0] === 120 && p[1] === 96) && bd.some(p => p[0] === 120 && p[1] === 76) && bd.some(p => p[0] === 100 && p[1] === 96), "a wall-less cut at index 1 is corner BC (bottom-right), as the sketch draws it");
  ok(bd.some(p => p[0] === 120 && p[1] === -6) && bd.some(p => p[0] === 108 && p[1] === -6), "the wall-less niche is on wall A, at its end");
  ok(near(scanArea(bd), 120 * 96 - 20 * 20 + 12 * 6), "its floor = room − cut + the wall-less niche (on wall A)");
  const rm = apply(cuts, { type: "removePart", id: "a0" }, { confirm: true });
  ok(rm.ok && rm.room.parts[0].wall === "BC" && near(measureRoom(rm.room).floorSqft * 144, scanArea(shapeOf(rm.room).boundary)), "removing the first part keeps the cut on its corner (its wall is kept, not re-derived)"); }
{ // old doors / windows without a saved wall: read by their place in the list, as the sketch draws them
  const r = deepFreeze({ ...base(), walls: [], parts: [], openings: [{ id: "o0", name: "Door", w: "32", h: "80", count: 1 }, { id: "o1", name: "Window", w: "90", h: "40", count: 1 }] });
  const st = readOpenings(shapeOf(r), r);
  ok(st.get("o1").spots[0].wallId === "B" && st.get("o1").status === "legacy", "the second wall-less opening is read on wall B");
  ok(!apply(r, { type: "updateOpening", id: "o1", patch: { w: "100" } }).ok, "it is checked against wall B (96\"), not wall A");
  const rm = apply(r, { type: "removeOpening", id: "o0" }, { confirm: true });
  ok(rm.ok && rm.room.openings[0].wall === "B" && readOpenings(shapeOf(rm.room), rm.room).get("o1").spots[0].start === st.get("o1").spots[0].start, "removing the first opening moves the second neither to wall A nor along wall B"); }

// ---- PR #29 round 7: one model for doors and windows ----
const placed = (id, wallId, at, w, h, extra = {}) => ({ id, name: extra.name ?? "Window", w: String(w), h: String(h), count: 1, wallId, at, ...extra });
{ // the new model: a wall by ID, an exact place from the wall's start, width, height and sill
  const r = deepFreeze({ ...base(), walls: [], parts: [], openings: [] });
  const add = apply(r, { type: "addOpening", opening: placed("w1", "A", 10, 36, 40, { sill: 40 }) });
  ok(add.ok && add.room.openings[0].wallId === "A" && add.room.openings[0].at === 10 && add.room.openings[0].sill === 40, "a window is stored on wall A, 10\" from its start, 40\" above the floor");
  eq([add.room.openings[0].wall, add.room.openings[0].t], ["A", 10 / (120 - 36)], "its wall letter and share stay in step, so the current app draws it in the same place");
  // several on one wall, at different heights: a window above a low one is fine, an overlap is not
  const two = apply(add.room, { type: "addOpening", opening: placed("w2", "A", 10, 36, 20, { sill: 0, name: "Window low" }) });
  ok(two.ok, "a low window under the first one (no overlap in height) is accepted");
  const clash = apply(add.room, { type: "addOpening", opening: placed("w3", "A", 30, 36, 40, { sill: 50 }) });
  ok(!clash.ok && clash.error === "openings-overlap", "a window overlapping the first along the wall and in height is refused");
  const door = apply(add.room, { type: "addOpening", opening: placed("d1", "A", 60, 32, 80, { name: "Door" }) });
  ok(door.ok, "a door beside the window");
  const doorOver = apply(add.room, { type: "addOpening", opening: placed("d2", "A", 0, 32, 80, { name: "Door" }) });
  ok(!doorOver.ok && doorOver.error === "openings-overlap", "a door under the window (doors stand on the floor) overlaps it");
  ok(!apply(r, { type: "addOpening", opening: placed("x", "A", 100, 36, 40) }).ok, "past the end of the wall is refused");
  ok(!apply(r, { type: "addOpening", opening: placed("x", "A", -1, 36, 40) }).ok, "before its start too");
  ok(apply(r, { type: "addOpening", opening: placed("x", "Z", 0, 36, 40) }).error === "no-such-wall", "a wall that does not exist is refused");
  ok(apply(r, { type: "addOpening", opening: placed("x", "A", 0, 36, 60, { sill: 50 }) }).error === "taller-than-room", "a window reaching above the ceiling is refused");
  ok(apply(r, { type: "addOpening", opening: { id: "x", name: "Window", w: "24", h: "36", count: 2, wall: "A" } }).error === "one-opening-per-record", "one record per opening");
  const auto = apply(add.room, { type: "addOpening", opening: { id: "auto", name: "Door", w: "30", h: "80", count: 1, wall: "A" } });
  ok(auto.ok && auto.room.openings[1].at === 46 && consistent(auto.room), "a door without a place goes at the start of the first free stretch wide enough (after the window)"); }
{ // openings near corners, niches and cut corners: only on the wall that exists
  const r = deepFreeze({ ...base(), walls: [], openings: [], parts: [{ id: "nm", name: "Niche", kind: "add", length: "24", depth: "12", wall: "A", pos: "middle" }, { id: "ct", name: "Cut", kind: "cut", length: "20", depth: "20", wall: "AB" }] });
  eq(usable(shapeOf(r), r, shapeOf(r).walls[0]), [[0, 38], [62, 100]], "wall A exists from 0 to 38 and 62 to 100 (niche mouth 38–62, cut corner from 100)");
  ok(apply(r, { type: "addOpening", opening: placed("a", "A", 0, 38, 80, { name: "Door" }) }).ok, "a door filling the stretch up to the niche fits");
  ok(apply(r, { type: "addOpening", opening: placed("b", "A", 30, 36, 40) }).error === "outside-the-wall", "a window across the niche mouth is refused");
  ok(apply(r, { type: "addOpening", opening: placed("c", "A", 80, 30, 40) }).error === "outside-the-wall", "one reaching into the cut corner is refused"); }
{ // diagonal walls: an opening on a slanted wall of a drawn room
  const pts = [[0, 0], [120, 0], [120, 60], [84, 96], [0, 96]];          // a 45° wall from (120,60) to (84,96)
  const r = deepFreeze({ ...base(), walls: [], parts: [], openings: [], outline: { pts, ids: ["n", "e", "diag", "s", "w"] } });
  const diag = shapeOf(r).walls.find(w => w.id === "diag");
  ok(near(diag.length, Math.hypot(36, 36)) && diag.side === "", "the slanted wall has its own ID and its real length (≈ 50.9\")");
  ok(apply(r, { type: "addOpening", opening: placed("dw", "diag", 5, 30, 40) }).ok, "a 30\" window fits on it");
  ok(apply(r, { type: "addOpening", opening: placed("dw", "diag", 5, 50, 40) }).error === "outside-the-wall", "a 50\" window starting 5\" in does not");
  ok(apply(r, { type: "addOpening", opening: { id: "x", name: "Door", w: "30", h: "80", count: 1, wall: "B" } }).ok, "side B (one wall there) still takes a door by letter");
  const diamond = { ...base(), walls: [], parts: [], openings: [], outline: { pts: [[60, 0], [120, 48], [60, 96], [0, 48]] } };
  const dres = apply(diamond, { type: "addOpening", opening: { id: "x", name: "Door", w: "120", h: "80", count: 1, wall: "A" } });
  ok(!dres.ok && dres.error === "no-such-wall", "#29: a diamond has no wall on side A — no wall is invented");
  ok(!apply(diamond, { type: "addOpening", opening: placed("x", "w0", 0, 120, 80, { name: "Door" }) }).ok, "and a 120\" door does not fit its ≈ 77\" walls"); }
{ // changing a wall's length or direction: the openings keep their place in inches, or are put back with confirmation
  const r = deepFreeze({ ...base(), walls: [], parts: [], openings: [placed("a", "A", 70, 40, 80, { name: "Door" })] });
  const longer = apply(r, { type: "setSize", dim: "length", value: 150 });
  ok(longer.ok && longer.room.openings[0].at === 70, "a longer wall keeps the door where it is (70\" from the wall's start)");
  const shorter = apply(r, { type: "setSize", dim: "length", value: 100 });
  ok(!shorter.ok && shorter.reason === "needs-confirm" && shorter.changes.some(c => c.id === "a" && c.action === "moved"), "a wall too short for the door's place slides it back — after confirmation");
  eq(apply(r, { type: "setSize", dim: "length", value: 100 }, { confirm: true }).room.openings[0].at, 60, "to 60\", flush with the new end");
  const tiny = apply(r, { type: "setSize", dim: "length", value: 30 }, { confirm: true });
  ok(tiny.ok && parseLength(tiny.room.openings[0].w) === 30 && tiny.changes.some(c => c.action === "narrowed"), "a wall shorter than the door narrows it — confirmed");
  const pts = [[0, 0], [120, 0], [120, 96], [0, 96]];
  const d = { ...base(), walls: [], parts: [], openings: [placed("b", "w1", 20, 30, 40)], outline: { pts, ids: ["w0", "w1", "w2", "w3"] } };
  const turn = apply(d, { type: "moveCorner", index: 2, to: [100, 96] }, { confirm: true });   // wall w1 becomes slanted
  ok(turn.ok && turn.room.openings[0].wallId === "w1" && readOpenings(shapeOf(turn.room), turn.room).get("b").status === "placed", "the window stays on its wall when the wall turns diagonal"); }
{ // old data: read without change; doubtful ones marked for review and never moved, narrowed or removed for that
  const old = deepFreeze({ ...base(), walls: [], parts: [], openings: [{ id: "x1", name: "Door", w: "50", h: "80", count: 1, wall: "A", t: 0 }, { id: "x2", name: "Door", w: "50", h: "80", count: 1, wall: "A", t: 0.1 }, { id: "ok", name: "Window", w: "30", h: "40", count: 1, wall: "C" }] });
  eq(openingsToReview(shapeOf(old), old).map(x => x.id).sort(), ["x1", "x2"], "#29: two overlapping old doors are marked for the owner to check");
  ok(readOpenings(shapeOf(old), old).get("ok").status === "legacy", "an unambiguous old window is read as it is drawn");
  const edit = apply(old, { type: "setSize", dim: "height", value: 97 });
  ok(edit.ok && edit.room.openings.slice(0, 2).every((o, i) => JSON.stringify(o) === JSON.stringify(old.openings[i])), "an unrelated edit leaves them exactly as they were");
  const sh = apply(old, { type: "setSize", dim: "length", value: 130 }, { confirm: true });
  ok(sh.ok && sh.changes.filter(c => c.id === "x1" || c.id === "x2").every(c => c.action === "converted"), "a change of the room's shape only writes them down where they are drawn — not moved, narrowed or removed");
  const st0 = readOpenings(shapeOf(old), old), st1 = readOpenings(shapeOf(sh.room), sh.room);
  ok(["x1", "x2"].every(id => st1.get(id).status === "review" && st1.get(id).spots[0].start === st0.get(id).spots[0].start && st1.get(id).spots[0].end === st0.get(id).spots[0].end), "same place, still marked for the owner's check");
  const conv = apply(old, { type: "setSize", dim: "width", value: 100 }, { confirm: true });
  const okw = conv.room.openings.find(o => o.id === "ok");
  ok(conv.ok && okw.wallId === "C" && typeof okw.at === "number" && conv.changes.some(c => c.id === "ok" && c.action === "converted"), "the unambiguous old window is written in the new model at its drawn place when the shape changes");
  ok(readOpenings(shapeOf(old), old).get("ok").spots[0].start === okw.at, "exactly at the place it was drawn");
  const counted = { ...base(), walls: [], parts: [], openings: [{ id: "cw", name: "Window", w: "24", h: "36", count: 2, wall: "B" }] };
  const sp = apply(counted, { type: "setSize", dim: "width", value: 100 });
  ok(!sp.ok && sp.reason === "needs-confirm" && sp.changes.some(c => c.action === "split"), "an old counted window is split into one record per window — only with confirmation");
  const yes = apply(counted, { type: "setSize", dim: "width", value: 100 }, { confirm: true });
  ok(yes.ok && yes.room.openings.length === 2 && yes.room.openings[0].id === "cw" && new Set(yes.room.openings.map(o => o.id)).size === 2, "the first keeps the ID, the copy gets its own");
  ok(near(measureRoom(yes.room).openingsSqft, measureRoom(counted).openingsSqft), "the window area is the same after the split"); }
{ // plan, future 3D and areas agree: each placed spot is what the 3D view draws, and the area is counted once
  for (let i = 0; i < 400; i++) {
    let r = ensureIds(furnish(randomRoom()));
    for (let k = 0; k < 6; k++) { const wall = pick(shapeOf(r).walls); const w = sixteenth(12, 40), h = sixteenth(12, 80);
      const res = apply(r, { type: "addOpening", opening: placed(uid("np"), wall.id, R() * wall.length, w, h, R() < 0.5 ? { name: "Door" } : { sill: sixteenth(0, 60) }) }); if (res.ok) r = res.room; }
    const s = shapeOf(r), st = readOpenings(s, r), H = parseLength(r.height);
    let spotsArea = 0;
    for (const o of r.openings) { const v = st.get(o.id); for (const p of v.spots) spotsArea += (p.end - p.start) * (p.z1 - p.z0); if (o.wallId) ok(v.status === "placed", "every opening added through the engine is placed"); }
    const counted = r.openings.reduce((a, o) => a + (parseLength(o.w) * Math.min(parseLength(o.h), H)) * (o.count || 1), 0);
    ok(near(spotsArea, counted, 1e-9), "the drawn openings (plan / 3D) cover exactly the area the formulas subtract");
    ok(near(measureRoom(r).openingsSqft * 144, r.openings.reduce((a, o) => a + parseLength(o.w) * parseLength(o.h) * (o.count || 1), 0), 1e-9), "and the formulas subtract each opening once");
    checkOpeningsAfter(r, r, s, []);
  } }

// ---- PR #29 round 7: the floor place is fixed before an outline changes (Codex) ----
{ const rooms = [{ ...base(), id: "r1", walls: [{ id: "pp", x1: 60, y1: 10, x2: 60, y2: 50 }], parts: [], openings: [], outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] } }, { ...base(), id: "r2", walls: [], parts: [], openings: [] }];
  const sv = deepFreeze(survey(rooms)), before = layout(sv.rooms);
  const res = applyToSurvey(sv, "r1", { type: "moveCorner", index: 0, to: [-24, 0] }, { confirm: true });
  ok(res.ok, "moving corner 0 of a drawn room without a saved place");
  const r1 = res.survey.rooms[0], w = r1.walls[0];
  ok(r1.floorPos && r1.floorPos.x + w.x1 === before.get("r1")[0] + 60, "#29: the partition stays where it was on the floor (the room took its shown place first)");
  ok(res.survey.rooms[1].floorPos?.x === before.get("r2")[0] || layout(res.survey.rooms).get("r2")[0] === before.get("r2")[0], "#29: the next room does not move");
  let h = H.start(sv); h = H.commit(h, res.survey); h = H.undo(h);
  ok(h.present === sv && layout(h.present.rooms).get("r1")[0] === before.get("r1")[0], "undo brings back the shape and the places");
  h = H.redo(h); eq(h.present, res.survey, "redo brings them forward");
  const wide = applyToSurvey(sv, "r1", { type: "setSize", dim: "length", value: 200 }, { confirm: true });
  ok(wide.ok && layout(wide.survey.rooms).get("r2")[0] === before.get("r2")[0], "a wider first room does not push the next one along");
  const same = applyToSurvey(sv, "r1", { type: "setSize", dim: "height", value: 100 });
  ok(same.ok && !same.survey.rooms[0].floorPos && !same.survey.rooms[1].floorPos, "a change that does not move anything saves no places"); }

// deletions and big resizes of elements need confirmation; refused operations keep the state
{ const r0 = deepFreeze(base());
  for (const op of [{ type: "removeOpening", id: "door" }, { type: "removePartition", id: "p1" }, { type: "removePart", id: "n1" }]) {
    const res = apply(r0, op); ok(!res.ok && res.reason === "needs-confirm", `${op.type} asks first`);
    ok(apply(r0, op, { confirm: true }).ok, `${op.type} after confirmation`); }
  for (const op of [{ type: "setSize", dim: "length", value: -1 }, { type: "setSize", dim: "length", value: NaN }, { type: "setSize", dim: "length", value: 1e9 }, { type: "setWall", wall: "Z", value: 100 }, { type: "removeOpening", id: "nope" }, { type: "moveCorner", index: 0, to: [1, 1] }, { type: "setOutline", pts: [[0, 0], [10, 10], [10, 0], [0, 10]] }, { type: "nonsense" }, { type: "addOpening", opening: { id: "door", name: "x", w: "10", h: "10", count: 1 } }]) {
    const res = apply(r0, op); ok(!res.ok && res.reason === "invalid", `refused: ${JSON.stringify(op)}`); } }
// the bow-tie outline is refused as crossing walls
eq(validOutline([[0, 0], [10, 10], [10, 0], [0, 10]]), "walls-cross");
ok(polyArea([[0, 0], [4, 0], [4, 3], [0, 3]]) === 12, "polyArea");
// an old door near a corner (share t) is read where the sketch draws it; when the room gets shorter it is first written
// in inches at that place, then slid back onto the shorter wall — a move, confirmed; a wall narrower than the door
// narrows it, also confirmed
{ const r = { ...base(), walls: [], openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.99 }] };
  const f = fitRoom(r, shapeOf(r));
  ok(f.changes.length === 0, "a door near the corner is where the owner put it");
  const pre = apply(r, { type: "setSize", dim: "length", value: 40 });
  ok(!pre.ok && pre.changes.some(c => c.id === "d" && c.action === "converted") && pre.changes.some(c => c.id === "d" && c.action === "moved"), "a shorter room: written in inches, then slid back — asked first");
  const res = apply(r, { type: "setSize", dim: "length", value: 40 }, { confirm: true });
  ok(res.ok && res.room.openings[0].at === 8 && res.room.openings[0].w === "32", "confirmed: flush with the new end, same width");
  const tiny = apply(r, { type: "setSize", dim: "length", value: 24 });
  ok(!tiny.ok && tiny.reason === "needs-confirm" && tiny.changes.some(c => c.id === "d" && c.action === "narrowed"), "a door wider than the new wall is narrowed only after confirmation"); }

// =====================================================================================================================
// 6. Performance: a large floor plan
// =====================================================================================================================
{ const rooms = []; for (let i = 0; i < 200; i++) { let r = ensureIds(furnish(randomRoom())); for (let k = 0; k < 15; k++) { const res = apply(r, { type: "addPartition", partition: { id: uid("pp"), x1: 10 + k, y1: 10, x2: 10 + k, y2: 30, th: 2 } }); if (res.ok) r = res.room; } rooms.push(r); }
  let sv = survey(rooms), h = H.start(sv);
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) { const r = pick(sv.rooms); const res = applyToSurvey(sv, r.id, randomOp(r), { confirm: true }); if (res.ok) { sv = res.survey; h = H.commit(h, sv); } }
  const t1 = performance.now(); const tot = measureRooms(sv.rooms); const t2 = performance.now();
  for (let i = 0; i < 200; i++) sv = moveRoom(sv, pick(sv.rooms).id, [R() * 5000, R() * 5000]).survey;
  const t3 = performance.now();
  ok(t1 - t0 < 4000, `2 000 operations on a 200-room plan in ${Math.round(t1 - t0)} ms`);
  ok(t2 - t1 < 500, `measuring 200 rooms in ${Math.round(t2 - t1)} ms`);
  ok(t3 - t2 < 2000, `200 floor moves in ${Math.round(t3 - t2)} ms`);
  ok(h.past.length === H.LIMIT && tot.rooms === 200, "history keeps the last 100 steps");
  console.log(`  performance: 2000 ops ${Math.round(t1 - t0)} ms, measure ${Math.round(t2 - t1)} ms, 200 moves ${Math.round(t3 - t2)} ms`); }

console.log(`geometry engine: ${scenarios} random scenarios (${refused} refused, ${confirmed} confirmed, ${plain} plain, ${noops} changing nothing); ${n} checks passed`);
