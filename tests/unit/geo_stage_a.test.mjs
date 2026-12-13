// QuoteMaister Geometry Engine v2 — Stage A tests (owner, 12 December 2026; plan: issue #30).
// What matters here is not the number of checks but which properties are checked, with an oracle that is
// independent of the engine (tests/unit/geo/oracle.mjs) and a harness that is proven to catch deliberately broken
// engines (section 7):
//   1. the three critical audit cases (C-1, C-2, C-3) on the new engine: nothing moves unless listed;
//   2. wall identity: re-entry from every corner and in both directions, reversal, split, merge, removal,
//      ambiguity — one old ID never on two walls, ambiguous matches never decided silently;
//   3. physical positions: projections onto a moved wall are moves (listed, confirmed), not "kept";
//   4. validity: closed loop, self-intersection, zero walls, duplicate IDs, explicit kinds, 2-D overlap;
//   5. confirmation: the confirmed result is exactly the preview; a token for an older state is refused; refusals
//      change nothing; no-op returns the same object; undo / redo are exact (lib/geometry/history.ts unchanged);
//   6. seeded random rooms and operations, every change of every element checked after every operation;
//   7. mutants: broken engines that the harness must catch;
//   8. metamorphic: translation and rotation of the room give the same changes and the transformed result.
import assert from "node:assert/strict";
import { apply, applyAll } from "../../lib/geo/ops.ts";
import { polygon, rectangle } from "../../lib/geo/build.ts";
import { validate } from "../../lib/geo/check.ts";
import { matchWalls } from "../../lib/geo/match.ts";
import * as H from "../../lib/geometry/history.ts";
import { geoFootprint, moved, unlisted } from "./geo/oracle.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(20261212);
const int = (lo, hi) => lo + Math.floor(R() * (hi - lo + 1));
const pick = a => a[Math.floor(R() * a.length)];
const s16 = (lo, hi) => int(lo * 16, hi * 16) / 16;
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const len = w => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
const win = (id, wallId, offset, width = 30, height = 36, sill = 40, extra = {}) => ({ id, kind: "window", wallId, offset, width, height, sill, ...extra });
const door = (id, wallId, offset, width = 32, height = 80, extra = {}) => ({ id, kind: "door", wallId, offset, width, height, sill: 0, ...extra });
const confirmed = (geo, op) => { const r = apply(geo, op); return r.ok ? r : r.reason === "needs-confirm" ? apply(geo, op, { confirm: r.token }) : r; };

// ---------------------------------------------------------------------------------------------------------------
// The harness: everything that must hold for any operation. Returns the violations (empty = fine), so the mutants
// in section 7 can prove that it catches broken engines. Its own checks of the room's validity are independent of
// the engine's validate().
// ---------------------------------------------------------------------------------------------------------------
function ownValidity(geo) {
  const v = [], ws = geo.walls, ids = [...ws, ...geo.openings, ...geo.partitions].map(x => x.id);
  if (new Set(ids).size !== ids.length) v.push("duplicate ids");
  for (let i = 0; i < ws.length; i++) { const p = ws[i].b, q = ws[(i + 1) % ws.length].a; if (Math.hypot(p.x - q.x, p.y - q.y) > 1e-6) v.push("loop not closed"); if (len(ws[i]) <= 1e-6) v.push("zero wall"); }
  for (const o of geo.openings) { const w = ws.find(x => x.id === o.wallId); if (!w || o.offset < -1e-6 || o.offset + o.width > len(w) + 1e-6) v.push(`opening ${o.id} off its wall`); if (o.sill + o.height > geo.height + 1e-6) v.push(`opening ${o.id} above the ceiling`); if (!["door", "window", "passage"].includes(o.kind)) v.push(`opening ${o.id} without a kind`); }
  return v;
}
function harness(before, op, applyFn = apply) {
  const v = [], snap = JSON.stringify(before);
  const res = applyFn(before, op);
  if (JSON.stringify(before) !== snap) v.push("input mutated");
  if (!res.ok && res.reason === "invalid") return { v, res };
  const after = res.ok ? res.geo : res.preview;
  const listed = res.changes.map(c => c.id);
  if (res.ok && !res.changes.length && after !== before) v.push("no change but a new object");
  if (validate(after).length) v.push(`engine says invalid: ${validate(after)[0]}`);
  v.push(...ownValidity(after));
  const u = unlisted(geoFootprint(before), geoFootprint(after), [...listed, "room"].filter(id => id !== "room" || listed.includes("room")));
  if (u.length) v.push(`unlisted movement: ${u.join(",")}`);
  for (const c of res.changes) if (c.type === "opening" && c.action !== "added" && c.action !== "edited" && !c.confirm) v.push(`opening ${c.id} changed (${c.action}) without confirmation`);
  if (!res.ok) {
    const yes = applyFn(before, op, { confirm: res.token });
    if (!yes.ok) v.push(`confirming the preview failed: ${yes.error ?? yes.reason}`);
    else if (JSON.stringify(yes.geo) !== JSON.stringify(res.preview)) v.push("confirmed result differs from the preview");
    const stale = applyFn(before, op, { confirm: res.token.replace(/./, c => (c === "0" ? "1" : "0")) });
    if (stale.ok) v.push("a wrong token was accepted");
  }
  return { v, res };
}
const clean = (before, op, m) => { const { v, res } = harness(deepFreeze(before), op); eq(v, [], m); return res; };

// ---------------------------------------------------------------------------------------------------------------
// 1. The critical audit cases on the new engine
// ---------------------------------------------------------------------------------------------------------------
{ // C-1: the same rectangle re-entered from every corner, in both directions — every door stays on its wall
  const g = { ...rectangle(120, 96, 96), openings: [door("d", "A", 10), win("w", "B", 20), door("e", "C", 40)] };
  const pts = g.walls.map(w => w.a);
  for (const rev of [false, true]) for (let k = 0; k < 4; k++) {
    let p = rev ? [...pts].reverse() : pts; p = [...p.slice(k), ...p.slice(0, k)];
    const res = clean(g, { type: "replaceOutline", points: p }, `C-1: re-entry (start ${k}, ${rev ? "reversed" : "same direction"}) is clean`);
    ok(res.ok && res.changes.every(c => c.type === "wall" && !c.confirm), "C-1: only walls listed (reversed), nothing to confirm");
    ok(res.geo.openings.every((o, i) => o.wallId === g.openings[i].wallId), "C-1: every opening keeps its wall ID");
    eq(moved(geoFootprint(g), geoFootprint(res.geo)).filter(id => !g.walls.some(w => w.id === id)), [], "C-1: no opening moved");
  } }
{ // C-2: a height change moves no door; a window above the new ceiling is lowered — listed and confirmed
  const g = { ...rectangle(120, 96, 96), openings: [door("d", "A", 10, 32, 70), win("w", "A", 50, 32, 12, 80)] };
  const up = clean(g, { type: "setHeight", height: 120 }, "C-2: raising the ceiling");
  ok(up.ok && up.changes.length === 1 && up.changes[0].id === "room", "C-2: raising moves nothing");
  const down = clean(g, { type: "setHeight", height: 85 }, "C-2: lowering the ceiling");
  ok(!down.ok && down.changes.some(c => c.id === "w" && c.action === "lowered" && c.confirm) && !down.changes.some(c => c.id === "d"), "C-2: the window is lowered (confirmed), the door untouched"); }
{ // C-3: a longer room keeps every door on walls A, C and D where it is; the door on the moving wall B moves with it
  const g = { ...rectangle(120, 96, 96), openings: [door("a", "A", 20), door("c", "C", 20), door("dd", "D", 30), win("b", "B", 30)] };
  const res = clean(g, { type: "setBox", length: 150 }, "C-3: setBox length");
  ok(!res.ok && res.changes.some(c => c.id === "b" && c.action === "moved" && c.confirm), "C-3: the window on the moving wall is listed as moved");
  const yes = apply(g, { type: "setBox", length: 150 }, { confirm: res.token }).geo;
  eq(unlisted(geoFootprint(g), geoFootprint(yes), ["A", "B", "C", "b"]), [], "C-3: doors on A, C, D did not move");
  // the slanted-wall case: changing the slanted wall keeps the door on the left wall where it is
  const s = { ...polygon([{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 60 }, { x: 84, y: 96 }, { x: 0, y: 96 }], 96, ["n", "e", "diag", "s", "w"]), openings: [door("dw", "w", 10, 30)] };
  const sr = clean(s, { type: "setWallLength", wallId: "diag", length: 40 }, "C-3: slanted wall");
  ok(!sr.ok && sr.changes.some(c => c.id === "s" && c.action === "follows" && c.confirm) && !sr.changes.some(c => c.id === "dw"), "C-3 / M-5: the wall that follows is listed for confirmation; the door is not moved"); }

// ---------------------------------------------------------------------------------------------------------------
// 2. Wall identity
// ---------------------------------------------------------------------------------------------------------------
{ const g = { ...rectangle(120, 96, 96), openings: [door("d1", "A", 10), door("d2", "A", 70, 30)] };
  // split: a corner added in the middle of wall A (same line) — no piece inherits the ID; openings that lie wholly on
  // one piece are re-bound there; one across the new corner cannot be kept — all of it confirmed
  const split = clean(g, { type: "replaceOutline", points: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }] }, "split");
  ok(!split.ok && split.changes.some(c => c.id === "A" && c.action === "split" && c.confirm), "a split wall is shown, not decided");
  ok(!split.preview.walls.some(w => w.id === "A"), "no piece inherits the old ID");
  ok(split.changes.some(c => c.id === "d1" && c.action === "rebound") && split.changes.some(c => c.id === "d2" && c.action === "rebound"), "doors wholly on one piece are re-bound (same place)");
  eq(moved(geoFootprint(g), geoFootprint(split.preview)).filter(id => id === "d1" || id === "d2"), [], "re-bound doors are physically where they were (independent oracle)");
  const across = { ...rectangle(120, 96, 96), openings: [door("x", "A", 50, 20)] };
  const sx = clean(across, { type: "replaceOutline", points: [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }] }, "split under a door");
  ok(!sx.ok && sx.changes.some(c => c.id === "x" && c.action === "removed-with-wall" && c.confirm), "a door across the new corner is proposed for removal, only with confirmation");
  // merge: the split room back — the two pieces become one new wall
  const two = polygon([{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }], 96, ["p", "q", "B", "C", "D"]);
  const mg = clean({ ...two, openings: [door("m", "p", 5)] }, { type: "replaceOutline", points: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }] }, "merge");
  ok(!mg.ok && mg.changes.filter(c => c.action === "merged").length === 2 && mg.changes.some(c => c.id === "m" && c.action === "rebound"), "a merge is shown; the door is re-bound in place");
  // removal: an L-shape becomes a rectangle — the doors on the walls that are gone are proposed for removal
  const L = { ...polygon([{ x: 0, y: 0 }, { x: 72, y: 0 }, { x: 72, y: 36 }, { x: 120, y: 36 }, { x: 120, y: 96 }, { x: 0, y: 96 }], 96, ["n", "i1", "i2", "e", "s", "w"]), openings: [door("in", "i1", 2, 30), door("out", "s", 10)] };
  const rm = clean(L, { type: "replaceOutline", points: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }] }, "removal");
  ok(!rm.ok && rm.changes.some(c => c.id === "in" && c.action === "removed-with-wall") && !rm.changes.some(c => c.id === "out"), "the door on a removed wall is proposed for removal; the door on the kept wall untouched");
  // reversal of one wall's direction keeps the ID and the door's place
  const m = matchWalls(g.walls, [...g.walls.map(w => w.a)].reverse(), undefined, new Set());
  ok([...m.fates.values()].every(f => f.kind === "reversed"), "a reversed outline: every wall reversed, same IDs");
  const ids = m.walls.map(w => w.id); eq(new Set(ids).size, ids.length, "one old ID never on two walls");
  // ambiguity: two old walls and two new walls on one line overlapping crosswise — new IDs, shown
  const amb = polygon([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }], 96, ["a1", "a2", "B", "C", "D"]);
  const ar = apply(amb, { type: "replaceOutline", points: [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }, { x: 0, y: 96 }] });
  ok(!ar.ok && ar.changes.filter(c => c.action === "ambiguous" && c.confirm).length === 2 && !ar.preview.walls.some(w => w.id === "a1" || w.id === "a2"), "an ambiguous match is not decided: new IDs, confirmation"); }

// ---------------------------------------------------------------------------------------------------------------
// 3. Physical positions — a projection onto a moved wall is a move
// ---------------------------------------------------------------------------------------------------------------
{ const g = { ...rectangle(120, 96, 96), openings: [door("c", "C", 20), win("b", "B", 30)] };
  const w = clean(g, { type: "setBox", width: 120 }, "width grows (wall C moves down)");
  ok(!w.ok && w.changes.some(c => c.id === "c" && c.action === "moved" && c.confirm), "the door on the moved wall C is listed as moved — not kept by projection");
  ok(!w.changes.some(c => c.id === "b"), "the window on B (B only got longer) is not moved");
  const short = clean(g, { type: "setBox", length: 60 }, "length shrinks below the door on C");
  ok(!short.ok && short.changes.some(c => c.id === "c" && c.confirm), "a door left past the end of its shortened wall is listed");
  const tiny = clean({ ...rectangle(120, 96, 96), openings: [door("x", "A", 10, 40)] }, { type: "setWallLength", wallId: "A", length: 30, anchor: "a" }, "a wall shorter than the door");
  ok(!tiny.ok && tiny.changes.some(c => c.id === "x" && c.action === "narrowed"), "a wall shorter than the door narrows it — confirmed"); }

// ---------------------------------------------------------------------------------------------------------------
// 4. Validity and explicit kinds
// ---------------------------------------------------------------------------------------------------------------
{ const g = rectangle(120, 96, 96);
  eq(validate(g), [], "a rectangle is valid");
  ok(validate({ ...g, walls: g.walls.map((w, i) => (i === 1 ? { ...w, b: { x: 121, y: 96 } } : w)) }).includes("loop-not-closed"), "an open loop is refused");
  ok(validate(polygon([{ x: 0, y: 0 }, { x: 120, y: 96 }, { x: 120, y: 0 }, { x: 0, y: 96 }], 96)).includes("self-intersection"), "a bow-tie is refused");
  ok(validate(polygon([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 96 }], 96)).includes("zero-length-wall"), "a zero-length wall is refused");
  ok(validate({ ...g, openings: [door("A", "A", 10)] }).includes("duplicate-id"), "an opening with a wall's ID is refused");
  ok(validate({ ...g, openings: [{ ...door("d", "A", 10), kind: "Двері" }] }).some(e => e.endsWith("unknown-kind")), "the kind must be one of door / window / passage");
  ok(validate({ ...g, openings: [{ ...door("d", "A", 10), sill: 5 }] }).some(e => e.endsWith("door-off-the-floor")), "a door stands on the floor");
  for (const label of ["Двері", "Drzwi", "Puerta", "Porte", "Вікно", "Okno", "Ventana", "Arch / арка"]) {
    const r = apply(g, { type: "addOpening", opening: win("o", "A", 10, 30, 36, 40, { label }) });
    ok(r.ok && r.geo.openings[0].kind === "window" && r.geo.openings[0].sill === 40, `the label "${label}" changes nothing about the kind`);
  }
  // overlap is checked along the wall and in height
  const w1 = { ...g, openings: [win("w1", "A", 10, 30, 36, 50)] };
  ok(apply(w1, { type: "addOpening", opening: win("w2", "A", 20, 30, 20, 10) }).ok, "a low window under another one is fine");
  ok(apply(w1, { type: "addOpening", opening: win("w3", "A", 20, 30, 36, 60) }).error === "openings-overlap", "overlapping along the wall and in height is refused");
  ok(apply(w1, { type: "addOpening", opening: door("d", "A", 0) }).error === "openings-overlap", "a door under the window overlaps it");
  ok(apply(g, { type: "addOpening", opening: door("d", "A", 100) }).error === "outside-the-wall", "past the end of the wall is refused");
  ok(apply(g, { type: "addOpening", opening: door("d", "Z", 0) }).error === "no-such-wall", "a wall that does not exist is refused");
  ok(apply(g, { type: "addOpening", opening: win("w", "A", 0, 30, 60, 50) }).error === "taller-than-room", "above the ceiling is refused");
  ok(apply(g, { type: "addPartition", partition: { id: "p", a: { x: 60, y: -5 }, b: { x: 60, y: 50 }, thickness: 4 } }).error === "outside-the-room", "a partition outside the room is refused");
  ok(apply(g, { type: "addPartition", partition: { id: "p", a: { x: 60, y: 10 }, b: { x: 60, y: 50 }, thickness: 4, door: { offset: 20, width: 30, height: 80 } } }).error === "door-longer-than-partition", "a doorway longer than its partition is refused");
  ok(apply({ ...g, walls: [] }, { type: "setHeight", height: 90 }).error.startsWith("invalid-room"), "an invalid room is not operated on");
  ok(apply(g, { type: "addPartition", partition: { id: "p", a: { x: 60, y: 10 }, b: { x: 60, y: 70 }, thickness: 4, height: 120 } }).error === "taller-than-room", "a partition taller than the room is refused");
  const low = { ...g, partitions: [{ id: "p", a: { x: 60, y: 10 }, b: { x: 60, y: 70 }, thickness: 4, height: 90, door: { offset: 10, width: 30, height: 80 } }] };
  const lowered = apply(low, { type: "setHeight", height: 84 });
  ok(!lowered.ok && lowered.changes.some(c => c.id === "p" && c.action === "lowered" && c.confirm) && lowered.preview.partitions[0].height === 84 && lowered.preview.partitions[0].door.height === 80, "a lower ceiling lowers a taller partition — confirmed");
  ok(apply(g, { type: "setWallLength", wallId: "A", length: -3 }).error === "not-a-length" && apply(g, { type: "setWallLength", wallId: "A", length: NaN }).error === "not-a-length", "lengths must be usable");
  ok(apply(g, { type: "moveCorner", wallId: "B", to: { x: 0, y: 96 } }).ok === false, "a corner move that breaks the room is refused"); }

// ---------------------------------------------------------------------------------------------------------------
// 5. Confirmation, refusals, no-op, Undo / Redo
// ---------------------------------------------------------------------------------------------------------------
{ const g = deepFreeze({ ...rectangle(120, 96, 96), openings: [door("c", "C", 20)] });
  const pv = apply(g, { type: "setBox", width: 110 });
  ok(!pv.ok && pv.reason === "needs-confirm" && typeof pv.token === "string", "a move of the door needs confirmation");
  const yes = apply(g, { type: "setBox", width: 110 }, { confirm: pv.token });
  eq(yes.geo, pv.preview, "the confirmed result is exactly the preview");
  const changed = apply(g, { type: "setHeight", height: 100 }).geo;          // the room changed after the preview
  ok(apply(changed, { type: "setBox", width: 110 }, { confirm: pv.token }).error === "stale-confirmation", "a confirmation for an older state is refused");
  ok(apply(g, { type: "setBox", length: 140 }, { confirm: pv.token }).error === "stale-confirmation", "a confirmation for another operation is refused");
  const no = apply(g, { type: "setHeight", height: 96 });
  ok(no.ok && no.geo === g && no.changes.length === 0, "no change → the same object");
  ok(apply(g, { type: "updateOpening", id: "c", patch: { width: 32 } }).geo === g, "an edit to what it already is → the same object");
  let h = H.start(g); const ref = apply(g, { type: "removeOpening", id: "nope" });
  if (ref.ok) h = H.commit(h, ref.geo);
  ok(!ref.ok && h.present === g && !H.canUndo(h), "a refusal changes neither the room nor the history");
  h = H.commit(h, yes.geo); h = H.undo(h); ok(h.present === g, "undo restores the room exactly"); h = H.redo(h); eq(h.present, yes.geo, "redo too");
  // several operations as one: one confirmation for all, or nothing
  const all = applyAll(g, [{ type: "setBox", width: 110 }, { type: "addOpening", opening: win("w", "A", 10) }]);
  ok(!all.ok && all.reason === "needs-confirm" && applyAll(g, [{ type: "setBox", width: 110 }, { type: "addOpening", opening: win("w", "A", 10) }], { confirm: all.token }).ok, "applyAll: one confirmation for the list");
  ok(applyAll(g, [{ type: "setHeight", height: 100 }, { type: "addOpening", opening: door("bad", "Z", 0) }]).ok === false, "applyAll: one impossible step, nothing applied"); }

// ---------------------------------------------------------------------------------------------------------------
// 6. Seeded random rooms and operations — every element checked after every operation
// ---------------------------------------------------------------------------------------------------------------
let uidN = 0; const uid = p => `${p}${++uidN}`;
function randomRoom() {
  const H0 = s16(84, 120), kind = pick(["rect", "notched", "slanted"]);
  if (kind === "rect") return rectangle(s16(60, 300), s16(60, 240), H0);
  const L = s16(90, 300), W = s16(80, 240);
  let pts;
  if (kind === "slanted") { const c = s16(12, Math.min(L, W) / 3); pts = [{ x: 0, y: 0 }, { x: L, y: 0 }, { x: L, y: W - c }, { x: L - c, y: W }, { x: 0, y: W }]; }
  else { const a = s16(12, L / 3), b = s16(12, W / 3); pts = [{ x: 0, y: 0 }, { x: L - a, y: 0 }, { x: L - a, y: b }, { x: L, y: b }, { x: L, y: W }, { x: 0, y: W }]; }
  if (R() < 0.5) pts = [...pts].reverse();
  const k = int(0, pts.length - 1); pts = [...pts.slice(k), ...pts.slice(0, k)];
  return polygon(pts, H0);
}
function furnish(g) {
  for (let i = 0; i < int(0, 5); i++) { const w = pick(g.walls), width = s16(18, 40), kind = pick(["door", "window", "passage"]);
    const o = { id: uid("o"), kind, wallId: w.id, offset: R() * Math.max(0, len(w) - width), width, height: kind === "window" ? s16(12, 40) : s16(70, Math.min(84, g.height)), sill: kind === "window" ? s16(0, 40) : 0 };
    const r = apply(g, { type: "addOpening", opening: o }); if (r.ok) g = r.geo; }
  for (let i = 0; i < int(0, 2); i++) { const xs = g.walls.map(w => w.a.x), ys = g.walls.map(w => w.a.y), x = Math.min(...xs) + R() * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + R() * (Math.max(...ys) - Math.min(...ys));
    const r = apply(g, { type: "addPartition", partition: { id: uid("p"), a: { x, y }, b: { x, y: y + s16(8, 60) }, thickness: 4 } }); if (r.ok) g = r.geo; }
  return g;
}
function randomOp(g) {
  const w = pick(g.walls), i = g.walls.indexOf(w), pts = g.walls.map(x => x.a);
  switch (int(0, 9)) {
    case 0: return { type: "setWallLength", wallId: w.id, length: Math.max(1, len(w) + s16(-40, 40)), anchor: pick(["a", "b"]) };
    case 1: return { type: "moveCorner", wallId: w.id, to: { x: w.a.x + s16(-20, 20), y: w.a.y + (w.lock ? 0 : s16(-20, 20)) } };
    case 2: return { type: "setBox", length: s16(60, 300), width: R() < 0.5 ? s16(60, 240) : undefined };
    case 3: { const p = R() < 0.5 ? [...pts].reverse() : pts; const k = int(0, p.length - 1); return { type: "replaceOutline", points: [...p.slice(k), ...p.slice(0, k)] }; }   // re-entry
    case 4: { const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }; return { type: "replaceOutline", points: [...pts.slice(0, i + 1), mid, ...pts.slice(i + 1)] }; }      // split
    case 5: { const p = pts.map(q => ({ ...q })); p[i] = { x: p[i].x + s16(-15, 15), y: p[i].y + s16(-15, 15) }; return { type: "replaceOutline", points: p }; }                // a corner redrawn
    case 6: return { type: "setHeight", height: s16(70, 130) };
    case 7: { const ww = pick(g.walls), width = s16(12, 40); return { type: "addOpening", opening: { id: uid("o"), kind: pick(["door", "window", "passage"]), wallId: ww.id, offset: R() * len(ww), width, height: 30, sill: 0 } }; }
    case 8: return g.openings.length ? { type: "updateOpening", id: pick(g.openings).id, patch: { offset: R() * 50, label: pick(["Puerta", "Двері", undefined]) } } : { type: "setHeight", height: 100 };
    default: return g.openings.length ? { type: "removeOpening", id: pick(g.openings).id } : g.partitions.length ? { type: "removePartition", id: pick(g.partitions).id } : { type: "setHeight", height: 110 };
  }
}
let ops = 0, refused = 0, previews = 0, plain = 0, reentries = 0; const reasons = {};
for (let s = 0; s < 800; s++) {
  let g = furnish(randomRoom()); const states = [g];
  for (let k = 0; k < 6; k++) {
    const op = randomOp(g), { v, res } = harness(deepFreeze(g), op); ops++;
    eq(v, [], `random operation ${op.type} is clean`);
    if (op.type === "replaceOutline" && op.points.length === g.walls.length && op.points.every(p => g.walls.some(w => Math.abs(w.a.x - p.x) < 1e-9 && Math.abs(w.a.y - p.y) < 1e-9))) {
      reentries++;
      ok(res.ok && res.changes.every(c => c.type === "wall" && !c.confirm), "re-entering the same outline is never a change to confirm");
      eq(moved(geoFootprint(g), geoFootprint(res.geo)).filter(id => !g.walls.some(w => w.id === id)), [], "re-entry moves no opening or partition");
    }
    if (!res.ok && res.reason === "invalid") { refused++; reasons[res.error.split(":")[0]] = (reasons[res.error.split(":")[0]] ?? 0) + 1; continue; }
    if (res.ok) plain++; else previews++;
    const next = res.ok ? res.geo : apply(g, op, { confirm: res.token }).geo;
    if (next !== g) { g = next; states.push(g); }
  }
  let h = H.start(states[0]); for (const st of states.slice(1)) h = H.commit(h, st);
  for (let k = states.length - 1; k >= 0; k--) { ok(h.present === states[k], "undo is exact"); h = H.undo(h); }
}
// the engine's own guard must never be what stops a random operation: an "unexpected-change" refusal would mean the
// engine computed a movement it did not list — a bug, even though it was caught
ok(!reasons["unexpected-change"], `no operation was stopped by the engine's own guard (${JSON.stringify(reasons)})`);
ok(refused > 300 && previews > 500 && plain > 800 && reentries > 200, `random operations cover refusals (${refused}), previews (${previews}), plain changes (${plain}) and re-entries (${reentries})`);

// ---------------------------------------------------------------------------------------------------------------
// 7. Mutants: deliberately broken engines that the harness must catch
// ---------------------------------------------------------------------------------------------------------------
{ const g = deepFreeze({ ...rectangle(120, 96, 96), openings: [door("a", "A", 20), door("c", "C", 20), win("w", "B", 30)] });
  const opMove = { type: "setBox", width: 110 }, opPlain = { type: "addOpening", opening: win("x", "D", 10) };
  const mutants = {
    "moves an unlisted door": (geo, op, o) => { const r = apply(geo, op, o); if (r.ok) return { ...r, geo: { ...r.geo, openings: r.geo.openings.map(x => (x.id === "a" ? { ...x, offset: x.offset + 1 } : x)) } }; return r; },
    "swaps two wall IDs": (geo, op, o) => { const r = apply(geo, op, o); if (r.ok) return { ...r, geo: { ...r.geo, walls: r.geo.walls.map(w => (w.id === "A" ? { ...w, id: "D" } : w.id === "D" ? { ...w, id: "A" } : w)) } }; return r; },
    "changes a kind": (geo, op, o) => { const r = apply(geo, op, o); if (r.ok) return { ...r, geo: { ...r.geo, openings: r.geo.openings.map(x => (x.id === "c" ? { ...x, kind: "passage" } : x)) } }; return r; },
    "changes a sill": (geo, op, o) => { const r = apply(geo, op, o); if (r.ok) return { ...r, geo: { ...r.geo, openings: r.geo.openings.map(x => (x.id === "w" ? { ...x, sill: x.sill + 2 } : x)) } }; return r; },
    "confirms something else than the preview": (geo, op, o) => { const r = apply(geo, op, o); if (r.ok && o?.confirm) return { ...r, geo: { ...r.geo, height: r.geo.height + 1 } }; return r; },
    "accepts any token": (geo, op, o) => { const r = apply(geo, op); if (!r.ok && r.reason === "needs-confirm" && o?.confirm) return { ok: true, geo: r.preview, changes: r.changes }; return r; },
    "duplicates an ID": (geo, op, o) => { const r = apply(geo, op, o); if (r.ok) return { ...r, geo: { ...r.geo, openings: [...r.geo.openings, { ...r.geo.openings[0] }] } }; return r; },
    "opens the loop": (geo, op, o) => { const r = apply(geo, op, o); if (r.ok) return { ...r, geo: { ...r.geo, walls: r.geo.walls.map((w, i) => (i === 0 ? { ...w, b: { x: w.b.x + 1, y: w.b.y } } : w)) } }; return r; },
    "moves a door without confirmation": (geo, op, o) => { const r = apply(geo, op, o); if (!r.ok && r.reason === "needs-confirm") return { ok: true, geo: r.preview, changes: r.changes.map(c => ({ ...c, confirm: false })) }; return r; },
    "mutates its input": (geo, op, o) => { const r = apply(geo, op, o); geo.height += 1; return r; },
  };
  for (const [name, fn] of Object.entries(mutants)) {
    const caught = [opMove, opPlain].some(op => harness(name === "mutates its input" ? structuredClone(g) : g, op, fn).v.length > 0);
    ok(caught, `the harness catches a broken engine that ${name}`);
  }
  // and the harness is quiet on the real engine for the same operations
  for (const op of [opMove, opPlain]) eq(harness(g, op).v, [], "the real engine passes the harness"); }

// ---------------------------------------------------------------------------------------------------------------
// 8. Metamorphic: a translated or rotated room behaves the same
// ---------------------------------------------------------------------------------------------------------------
const tf = (f, x) => (Array.isArray(x) ? x.map(y => tf(f, y)) : x && typeof x === "object" ? ("x" in x && "y" in x && Object.keys(x).length === 2 ? f(x) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, tf(f, v)]))) : x);
const fixLocks = g => ({ ...g, walls: g.walls.map(w => { const l = Math.abs(w.a.y - w.b.y) < 1e-9 ? "H" : Math.abs(w.a.x - w.b.x) < 1e-9 ? "V" : undefined; const { lock: _l, ...rest } = w; return l ? { ...rest, lock: l } : rest; }) });
const close = (a, b) => moved(a, b).length === 0;
let meta = 0;
for (let s = 0; s < 300; s++) {
  const g = furnish(randomRoom()), op = randomOp(g);
  if (op.type === "setBox") continue;                 // "left and top walls stay" is not rotation-invariant by definition
  for (const f of [p => ({ x: p.x + 37.5, y: p.y - 12.25 }), p => ({ x: -p.y, y: p.x })]) {
    const g2 = fixLocks(tf(f, g)), op2 = tf(f, op);
    const r1 = confirmed(g, op), r2 = confirmed(g2, op2);
    eq(r1.ok, r2.ok, "same outcome after translating / rotating the room");
    if (!r1.ok || !r2.ok) continue;
    eq(r1.changes.map(c => [c.id, c.action]).sort(), r2.changes.map(c => [c.id, c.action]).sort(), "same changes");
    ok(close(geoFootprint(fixLocks(tf(f, r1.geo))), geoFootprint(r2.geo)), "the result is the transformed result");
    meta++;
  }
}
ok(meta > 300, `metamorphic cases (${meta})`);

// ---------------------------------------------------------------------------------------------------------------
// 9. Regressions from the Codex review of PR #31, round 1 — each case fails on commit 437cd38.
{
  // (a) a partition that leaves a concave room through two corners and comes back is outside the room
  const notch = polygon([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 20 }, { x: 30, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], 96);
  eq(validate(notch), [], "9a room valid");
  const r = apply(notch, { type: "addPartition", partition: { id: "p1", a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, thickness: 4 } });
  ok(!r.ok && r.reason === "invalid" && /outside-the-room/.test(r.error), "9a partition through the notch refused");
  const ok2 = apply(notch, { type: "addPartition", partition: { id: "p2", a: { x: 30, y: 0 }, b: { x: 100, y: 0 }, thickness: 4 } });
  ok(ok2.ok, "9a partition along a wall still allowed");
  const cross = apply(notch, { type: "addPartition", partition: { id: "p3", a: { x: 5, y: 50 }, b: { x: 95, y: 50 }, thickness: 4 } });
  ok(cross.ok, "9a partition across the room allowed");
}
{
  // (b) removing / adding locks on walls that stay where they are is a listed change, not a refusal
  const g = rectangle(120, 96, 96), pts = g.walls.map(w => w.a);
  const r = clean(g, { type: "replaceOutline", points: pts, locks: [null, null, null, null] }, "9b unlock");
  ok(r.ok && r.geo.walls.every(w => !w.lock) && r.changes.filter(c => c.action === "lock").length === 4, "9b four lock changes listed");
  const back = clean(r.geo, { type: "replaceOutline", points: pts }, "9b re-lock by inference");
  ok(back.ok && back.geo.walls.every(w => w.lock), "9b locks inferred again");
}
{
  // (c) "room" is reserved: a wall, opening or partition with that ID makes the room invalid
  const g = polygon([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 0, y: 80 }], 96, ["room", "w2", "w3", "w4"]);
  ok(validate(g).includes("reserved-id"), "9c reserved id rejected");
  const r = apply(g, { type: "setHeight", height: 120 });
  ok(!r.ok && r.reason === "invalid", "9c no silent no-op on such a room");
}
{
  // (d) a niche must start at or above the floor, with a real number
  const g = rectangle(120, 96, 96), base = { id: "p1", a: { x: 10, y: 40 }, b: { x: 110, y: 40 }, thickness: 4 };
  for (const sill of [-30, NaN, undefined, "12"]) {
    const r = apply(g, { type: "addPartition", partition: { ...base, niche: { offset: 10, width: 20, height: 20, sill } } });
    ok(!r.ok && r.reason === "invalid" && /niche-not-a-sill/.test(r.error), `9d niche sill ${String(sill)} refused`);
  }
  ok(apply(g, { type: "addPartition", partition: { ...base, niche: { offset: 10, width: 20, height: 20, sill: 0 } } }).ok, "9d sill 0 allowed");
}
{
  // (e) a full-height partition (no stored height) follows the ceiling — shown and confirmed, never silent
  const g = rectangle(120, 96, 96);
  const withP = apply(g, { type: "addPartition", partition: { id: "p1", a: { x: 10, y: 40 }, b: { x: 110, y: 40 }, thickness: 4 } });
  ok(withP.ok, "9e partition added");
  for (const h of [72, 120]) {
    const r = apply(withP.geo, { type: "setHeight", height: h });
    ok(!r.ok && r.reason === "needs-confirm", `9e height ${h} needs confirmation`);
    const c = r.changes.find(x => x.id === "p1");
    ok(c && c.confirm && c.action === (h < 96 ? "lowered" : "raised") && c.before === 96 && c.after === h, `9e partition change listed for ${h}`);
    clean(withP.geo, { type: "setHeight", height: h }, `9e harness ${h}`);
  }
}
{
  // (f) a batch whose steps cancel out returns the original room and no changes (no Undo step)
  const g = rectangle(120, 96, 96);
  const r = applyAll(g, [{ type: "setHeight", height: 100 }, { type: "setHeight", height: 96 }]);
  ok(r.ok && r.geo === g && r.changes.length === 0, "9f no net change -> same object");
  // the caller commits only a new object: the redo stack survives
  const h = H.undo(H.commit(H.start(g), rectangle(120, 96, 90)));
  const after = r.geo === h.present ? h : H.commit(h, r.geo);
  ok(H.canRedo(after), "9f redo stack kept");
}

console.log(`geo stage A: refusals ${JSON.stringify(reasons)}`);
console.log(`geo stage A: ${ops} random operations (${refused} refused, ${previews} previews, ${plain} plain, ${reentries} re-entries), ${meta} metamorphic cases, 10 mutants caught; ${n} checks passed`);
