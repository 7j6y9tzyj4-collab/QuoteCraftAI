// QuoteMaister Geometry Engine v2 — Stage B tests: migration of old rooms (owner, 12 December 2026; plan: issue #32).
// The oracle (tests/unit/geo/sketchOracle.mjs) is a port of how the current app draws an old room and imports nothing
// from lib/; sizes come from the generator's own numbers, never from the engine's parser. Sections:
//   1. the 12 recorded contradictions of the current app (and #13, the sketch drawing the rectangle for an outline);
//   2. findings C-2, H-1, H-4, M-2, M-3, L-6; limits and damaged data;
//   3. record life: idempotency, rollback, stale / outdated / edited, tokens;
//   4. multi-room plans: order of migration, dependency on the rooms before;
//   5. seeded random surveys (≥ 5 000 rooms): physical equality with the oracle for every migrated element;
//   6. mutants: broken migrations the checks must catch.
import assert from "node:assert/strict";
import { migrateRoom, rollbackRoom, surveyStatus } from "../../lib/geo/migrate/migrate.ts";
import { readRoom } from "../../lib/geo/migrate/read.ts";
import { stable, MIGRATOR } from "../../lib/geo/migrate/record.ts";
import { LIMITS } from "../../lib/geo/migrate/legacy.ts";
import { validate } from "../../lib/geo/check.ts";
import { apply } from "../../lib/geo/ops.ts";
import { generator } from "./geo/legacyGen.mjs";
import { sketch, floorPlan, simplify, sameLoop, keys } from "./geo/sketchOracle.mjs";
import { geoFootprint } from "./geo/oracle.mjs";

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const deepFreeze = o => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };
const NOW = "2026-12-12T20:00:00Z";
const num = x => (typeof x === "number" ? (Number.isFinite(x) && x > 0 ? x : null) : typeof x === "string" && /^\d+(\.\d+)?$/.test(x) && Number(x) > 0 ? Number(x) : null);
const TOL = 1e-6, near = (a, b) => Math.abs(a - b) <= TOL;
const order = (p, q) => (p[0] < q[0] - TOL || (Math.abs(p[0] - q[0]) <= TOL && p[1] <= q[1]) ? [p, q] : [q, p]);
const drawnFromFloor = name => /двер|door|проріз|opening|арк/i.test(name ?? "");
const room0 = (extra = {}) => ({ id: "r", name: "Room", length: "120", width: "96", height: "96", openings: [], photos: [], notes: "", ...extra });
const survey0 = (...rooms) => ({ id: "s", rooms });

/** Answer every question with the given chooser until the room is ready (or cannot be migrated). */
function drive(survey, id, choose, start = {}) {
  const decisions = { ...start };
  for (let i = 0; i < 40; i++) {
    const r = migrateRoom(survey, id, { decisions });
    if (r.status !== "needs-decision") return { r, decisions };
    for (const q of r.questions) decisions[q.id] = choose(q);
  }
  throw new Error("questions never end");
}
const first = q => q.options[0];
const ready = (survey, id, start) => { const { r, decisions } = drive(survey, id, first, start); assert.equal(r.status, "ready", JSON.stringify(r)); return { r, decisions }; };
const confirm = (survey, id, decisions, token) => migrateRoom(survey, id, { decisions, confirm: token, now: NOW });

// ---------------------------------------------------------------------------------------------------------------
// The independent check of one migration: everything the oracle can see must be where the app draws it.
function verify(survey, idx, dec, rec, val) {
  const v = [], room = survey.rooms[idx], sk = sketch(room, val, dec);
  const fl = floorPlan(survey.rooms, val)[idx];
  if (!near(fl.x, rec.floor.x) || !near(fl.y, rec.floor.y)) v.push("floor");
  const corners = rec.geo.walls.map(w => w.a);
  rec.geo.walls.forEach((w, i) => { const nx = rec.geo.walls[(i + 1) % rec.geo.walls.length]; if (!near(w.b.x, nx.a.x) || !near(w.b.y, nx.a.y)) v.push("loop"); });
  if (rec.shape === "rectangle") { if (!sameLoop(simplify(sk.loop), corners)) v.push("walls"); }
  else if (!sameLoop(room.outline.pts.map(([x, y]) => ({ x, y })), corners)) v.push("walls");
  const nm = new Set(rec.coverage.notMigrated.map(x => `${x.what}:${x.id}`));
  const fp = geoFootprint(rec.geo);
  for (const [i, key] of sk.openingKeys.entries()) {
    const inMap = Object.hasOwn(rec.idMap, key), left = nm.has(`opening:${key}`);
    if (inMap === left) { v.push(`opening-accounted:${key}`); continue; }
    if (!inMap) continue;
    const ids = rec.idMap[key], drawn = sk.segs.get(key) ?? [];
    const want = dec[`opening:${key}:count`] === "one" ? 1 : drawn.length;
    if (ids.length !== want) { v.push(`copies:${key}`); continue; }
    // every drawn copy is migrated or listed (one entry above the limit, where the oracle stops at 51)
    const copyNotes = rec.coverage.notMigrated.filter(x => x.what === "opening" && x.id.startsWith(`${key}#`));
    const listed = copyNotes.reduce((s, x) => { const m = x.id.slice(key.length + 1).match(/^(\d+)(?:-(\d+))?$/); return s + (m ? (m[2] ? Number(m[2]) - Number(m[1]) + 1 : 1) : 0); }, 0);
    const drawnTotal = drawn.length > 50 ? Math.ceil(Number(room.openings[i]?.count || 1)) : drawn.length;
    if (ids.length + listed !== drawnTotal) v.push(`copies-accounted:${key}`);
    ids.forEach((id, c) => {
      const f = fp.get(id), d = drawn[c];
      if (!f || !d) { v.push(`missing:${id}`); return; }
      const [s, e] = order(d.p, d.q);
      if (!near(f.sx, s[0]) || !near(f.sy, s[1]) || !near(f.ex, e[0]) || !near(f.ey, e[1])) v.push(`moved:${id}`);
      const z0 = f.kind === "window" ? d.z0 : 0, z1 = f.kind === "window" ? d.z1 : d.z1 - d.z0;
      if (!near(f.z0, z0) || !near(f.z1, z1)) v.push(`band:${id}`);
      const o = room.openings[i];
      if (!(`opening:${key}:kind` in dec) && (f.kind === "window") === drawnFromFloor(o?.name)) v.push(`kind:${id}`);
    });
  }
  const pk = keys(room.walls, "partition", "@", sk.openingKeys);
  for (const [i, key] of pk.entries()) {
    const inMap = Object.hasOwn(rec.idMap, key), left = nm.has(`partition:${key}`);
    if (inMap === left) { v.push(`partition-accounted:${key}`); continue; }
    if (!inMap) continue;
    const g = rec.geo.partitions.find(p => p.id === rec.idMap[key][0]), l = room.walls[i];
    if (!g) { v.push(`partition-missing:${key}`); continue; }
    if (dec[`partition:${key}:fit`] === "fit") {
      const onLine = p => Math.abs((l.x2 - l.x1) * (p.y - l.y1) - (l.y2 - l.y1) * (p.x - l.x1)) <= 1e-6 * Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
      // fitted: a stretch of the stored segment whose ends are its own ends or on a wall of the room (cut where it leaves)
      const within = p => (p.x - l.x1) * (p.x - l.x2) <= 1e-9 && (p.y - l.y1) * (p.y - l.y2) <= 1e-9;
      const dSeg = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t); };
      const endOk = p => (near(p.x, l.x1) && near(p.y, l.y1)) || (near(p.x, l.x2) && near(p.y, l.y2)) || rec.geo.walls.some(w => dSeg(p, w.a, w.b) <= 1e-6);
      if (!onLine(g.a) || !onLine(g.b) || !within(g.a) || !within(g.b) || !endOk(g.a) || !endOk(g.b)) v.push(`partition-fit:${key}`);
    } else if (!near(g.a.x, l.x1) || !near(g.a.y, l.y1) || !near(g.b.x, l.x2) || !near(g.b.y, l.y2)) v.push(`partition-moved:${key}`);
  }
  for (const key of sk.partsKeys) {
    const left = nm.has(`part:${key}`);
    if (rec.shape === "rectangle" ? left === sk.drawnParts.has(key) : !left) v.push(`part-accounted:${key}`);
  }
  if (validate(rec.geo).length) v.push("invalid");
  // unsupported items are always listed; complete exactly when nothing is listed and the height was stored
  if ((room.fixtures?.length ?? 0) > 0 && !nm.has("fixtures:fixtures")) v.push("fixtures-accounted");
  if (room.ceiling && typeof room.ceiling === "object" && !nm.has("ceiling:ceiling")) v.push("ceiling-accounted");
  if (rec.coverage.complete !== (rec.coverage.notMigrated.length === 0 && val(room.height) !== null)) v.push("complete");
  return v;
}

/** The preview shows the old place of everything the app draws today — migrated or left out — and why. */
function previewCheck(room, preview, val) {
  const v = [], sk0 = sketch(room, val, {}), has = (what, key) => preview.items.find(i => i.what === what && i.legacyId === key && i.old);
  // the one exception: after a count above the limit the app's spread is not followed, so that place is not computed
  const ops = room.openings ?? [], sideOf = (o, i) => (o && o.wall) || "ABCD"[i % 4];
  const unreadable = key => { const i = sk0.openingKeys.indexOf(key), o = ops[i]; return typeof o?.t !== "number" && ops.slice(0, i).some((p, j) => sideOf(p, j) === sideOf(o, i) && Number(p?.count || 1) > 50); };
  for (const key of sk0.openingKeys) if ((sk0.segs.get(key) ?? []).length && !has("opening", key) && !unreadable(key)) v.push(`preview-opening:${key}`);
  for (const [i, key] of keys(room.walls, "partition", "@", sk0.openingKeys).entries()) { const w = room.walls[i]; if (w && [w.x1, w.y1, w.x2, w.y2].every(Number.isFinite) && !has("partition", key)) v.push(`preview-partition:${key}`); }
  for (const key of sk0.drawnParts) if (!has("part", key)) v.push(`preview-part:${key}`);
  for (const n of preview.coverage.notMigrated) if (!preview.items.some(i => i.legacyId === n.id && i.notes.includes(n.note))) v.push(`preview-reason:${n.id}`);
  return v;
}

// ---------------------------------------------------------------------------------------------------------------
// 1. The recorded contradictions.
{
  // 1 — opening without a wall: the sketch draws it by list place, the survey / areas assume A
  const s = survey0(room0({ openings: [{ id: "a", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }, { id: "b", name: "Window", w: "30", h: "40", count: 1 }] }));
  const r = migrateRoom(s, "r");
  ok(r.status === "needs-decision" && r.questions.some(q => q.id === "opening:b:wall" && q.options.join() === "sketch,wall-A,skip"), "1 question with both walls");
  const sk = ready(s, "r", { "opening:b:wall": "sketch" });
  eq(verify(s, 0, sk.decisions, sk.r.record, num), [], "1 sketch place");
  ok(sk.r.record.geo.openings.find(o => o.id === "b").wallId === "B", "1 on B as drawn");
  const wa = ready(s, "r", { "opening:b:wall": "wall-A" });
  eq(verify(s, 0, wa.decisions, wa.r.record, num), [], "1 wall-A: where the sketch would draw it on A, door a unchanged");
  const a0 = sk.r.record.geo.openings.find(o => o.id === "a"), a1 = wa.r.record.geo.openings.find(o => o.id === "a");
  eq([a1.wallId, a1.offset], [a0.wallId, a0.offset], "1 the other opening on A never moves");
}
{
  // 2 — niche without a wall at list place 1: sketch B, survey A
  const s = survey0(room0({ parts: [{ id: "c", name: "cut", kind: "cut", length: "10", depth: "10", wall: "CD" }, { id: "n", name: "niche", kind: "add", length: "20", depth: "10" }] }));
  ok(migrateRoom(s, "r").questions.some(q => q.id === "part:n:wall"), "2 question");
  for (const a of ["sketch", "survey"]) {
    const x = ready(s, "r", { "part:n:wall": a });
    eq(verify(s, 0, x.decisions, x.r.record, num), [], `2 ${a}`);
    ok(x.r.record.geo.walls.some(w => w.id === "n:b"), `2 ${a} niche drawn`);
  }
}
{
  // 3 — a door the sketch places into a cut corner is not on any wall of the room
  const s = survey0(room0({ parts: [{ id: "c", name: "cut", kind: "cut", length: "30", depth: "30", wall: "AB" }], openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 1 }] }));
  const r = migrateRoom(s, "r");
  ok(r.status === "needs-decision" && r.questions.some(q => q.id === "opening:d:place" && q.options.join() === "skip"), "3 into the cut: asked");
  const x = ready(s, "r", { "opening:d:place": "skip" });
  ok(!x.r.record.coverage.complete && x.r.record.coverage.notMigrated.some(m => m.id === "d"), "3 left out, room not complete");
}
{
  // 4 — overlapping openings are never both migrated silently
  const s = survey0(room0({ openings: [{ id: "a", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }, { id: "b", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.55 }] }));
  const r = migrateRoom(s, "r");
  ok(r.status === "needs-decision" && r.questions.filter(q => q.topic === "opening-overlap").length === 2, "4 both asked");
  const x = ready(s, "r", { "opening:a:overlap": "skip" });
  ok(x.r.record.geo.openings.length === 1 && x.r.record.geo.openings[0].id === "b", "4 leaving one out settles it");
  eq(verify(s, 0, x.decisions, x.r.record, num), [], "4 verify");
}
{
  // 5 — a second cut on one corner: not drawn, the areas subtract it
  const s = survey0(room0({ parts: [{ id: "c1", name: "cut", kind: "cut", length: "10", depth: "10", wall: "AB" }, { id: "c2", name: "cut", kind: "cut", length: "20", depth: "20", wall: "AB" }] }));
  ok(migrateRoom(s, "r").questions.some(q => q.id === "part:c2:undrawn"), "5 asked");
  const x = ready(s, "r");
  eq(verify(s, 0, x.decisions, x.r.record, num), [], "5 verify");
}
{
  // 6 — a niche longer than its wall is drawn clamped
  const s = survey0(room0({ parts: [{ id: "n", name: "niche", kind: "add", length: "200", depth: "10", wall: "A" }] }));
  ok(migrateRoom(s, "r").questions.some(q => q.id === "part:n:size" && q.options.join() === "as-drawn,skip"), "6 asked");
  const a = ready(s, "r", { "part:n:size": "as-drawn" }), b = ready(s, "r", { "part:n:size": "skip" });
  eq(verify(s, 0, a.decisions, a.r.record, num), [], "6 as drawn");
  eq(verify(s, 0, b.decisions, b.r.record, num), [], "6 left out");
  ok(b.r.record.geo.walls.length === 4 && !b.r.record.coverage.complete, "6 without the niche: plain rectangle, not complete");
}
{
  // 7 — partitions outside the floor / door longer than the partition
  const s = survey0(room0({ walls: [{ id: "p", x1: 60, y1: -20, x2: 60, y2: 50 }, { id: "q", x1: 10, y1: 60, x2: 50, y2: 60, door: { at: 0, w: 80, h: 70 } }] }));
  const r = migrateRoom(s, "r");
  ok(r.questions.some(q => q.id === "partition:p:fit" && q.options.includes("fit")) && r.questions.some(q => q.id === "partition:q:fit"), "7 asked");
  const x = ready(s, "r", { "partition:p:fit": "fit", "partition:q:fit": "fit" });
  eq(verify(s, 0, x.decisions, x.r.record, num), [], "7 fitted on its own line");
}
{
  // 8 — odd counts; the limit
  for (const [count, opts] of [[0, "one,skip"], [-1, "skip"], [2.5, "drawn,one,skip"], [1000, "one,skip"], ["2", "drawn,one,skip"], [NaN, "one,skip"]]) {
    const s = survey0(room0({ openings: [{ id: "o", name: "Window", w: "10", h: "20", count, wall: "A" }] }));
    const q = migrateRoom(s, "r").questions?.find(x => x.id === "opening:o:count");
    ok(q && q.options.join() === opts, `8 count ${String(count)}: ${q?.options.join()}`);
  }
  const s = survey0(room0({ openings: [{ id: "o", name: "Window", w: "10", h: "20", count: 1000, wall: "A" }, { id: "p", name: "Window", w: "10", h: "20", count: 1, wall: "A" }] }));
  const t0 = Date.now(), x = ready(s, "r", { "opening:o:count": "one", "opening:p:place": "skip" });
  ok(Date.now() - t0 < 2000 && x.r.record.geo.openings.length === 1, "8 count 1000: no expansion, later spread not guessed");
  const y = ready(survey0(room0({ openings: [{ id: "o", name: "Window", w: "10", h: "20", count: 2, wall: "A" }] })), "r");
  eq(y.r.record.idMap.o, ["o", "o#1"], "8 count 2: two openings where the sketch draws them");
}
{
  // 9 — a door taller than the room: drawn at the ceiling
  const s = survey0(room0({ height: "80", openings: [{ id: "d", name: "Door", w: "32", h: "90", count: 1, wall: "A" }] }));
  ok(migrateRoom(s, "r").questions.some(q => q.id === "opening:d:height"), "9 asked");
  const x = ready(s, "r");
  ok(x.r.record.geo.openings[0].height === 80, "9 as drawn: room height");
  eq(verify(s, 0, x.decisions, x.r.record, num), [], "9 verify");
}
{
  // 10 — a saved lock the outline does not keep (the floor plan's 0.5" tolerance) is dropped, and listed
  const s = survey0(room0({ outline: { pts: [[0, 0], [120, 0.3], [120, 96], [0, 96]] }, locks: ["H", "V", "H", "V"], width: "96" }));
  const x = ready(s, "r");
  ok(!x.r.record.geo.walls[0].lock && x.r.record.coverage.inferred.some(m => m.what === "lock"), "10 lock dropped, listed");
}
{
  // 11 — a drawn L: walls have their real lengths (not length / width)
  const pts = [[0, 0], [120, 0], [120, 50], [70, 50], [70, 96], [0, 96]];
  const x = ready(survey0(room0({ outline: { pts } })), "r");
  const per = x.r.record.geo.walls.reduce((s, w) => s + Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y), 0);
  ok(near(per, 120 + 50 + 50 + 46 + 70 + 96) && x.r.record.shape === "outline", "11 real wall lengths");
}
{
  // 12 / C-2 — a share of the wall becomes inches once: a later wall change does not move the opening
  const s = survey0(room0({ openings: [{ id: "w", name: "Window", w: "30", h: "40", count: 1, wall: "A", t: 0.25, sill: 30 }] }));
  const x = ready(s, "r"), g = x.r.record.geo, before = geoFootprint(g).get("w");
  ok(near(g.openings[0].offset, 0.25 * 90), "12 offset in inches");
  for (const H of [80, 110]) { const r = apply(g, { type: "setHeight", height: H }); const gg = r.ok ? r.geo : r.preview; eq([geoFootprint(gg).get("w").sx, geoFootprint(gg).get("w").z0], [before.sx, before.z0], `12 height ${H}: not moved`); }
  const r = apply(g, { type: "setWallLength", wallId: "B", length: 120, anchor: "a" }), gg = r.ok ? r.geo : r.preview;
  eq([geoFootprint(gg).get("w").sx, geoFootprint(gg).get("w").sy], [before.sx, before.sy], "12 wall change: not moved");
}
{
  // 13 — an outline with niches: the floor plan / areas use the outline, the sketch draws the rectangle with niches
  const s = survey0(room0({ outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] }, parts: [{ id: "n", name: "niche", kind: "add", length: "20", depth: "10", wall: "A" }] }));
  const q = migrateRoom(s, "r").questions.find(x => x.id === "room:shape");
  ok(q && q.options.join() === "rectangle,outline", "13 asked");
  const o = ready(s, "r", { "room:shape": "outline" });
  ok(o.r.record.coverage.notMigrated.some(m => m.id === "n") && !o.r.record.coverage.complete, "13 outline: niche listed, not complete");
  eq(verify(s, 0, o.decisions, o.r.record, num), [], "13 verify outline");
}

// ---------------------------------------------------------------------------------------------------------------
// 2. Findings, limits, damaged data.
{
  // H-4 — outline that does not match length × width
  const s = survey0(room0({ outline: { pts: [[0, 0], [125, 0], [125, 96], [0, 96]] } }));
  eq(migrateRoom(s, "r").questions.map(q => q.id + ":" + q.options.join()), ["room:shape:rectangle,outline"], "H-4 asked, never silent");
  // H-1 — kinds from names in four languages; unknown / mixed asked
  const names = { "Двері": "door", "Door": "door", "Drzwi": "door", "Puerta": "door", "Вікно": "window", "Window": "window", "Okno": "window", "Ventana": "window", "Проріз": "passage", "Opening": "passage", "Арка": "passage" };
  for (const [name, kind] of Object.entries(names)) {
    const x = ready(survey0(room0({ openings: [{ id: "o", name, w: "30", h: kind === "window" ? "40" : "80", count: 1, wall: "A" }] })), "r");
    ok(x.r.record.geo.openings[0].kind === kind, `H-1 ${name} → ${kind}`);
  }
  for (const name of ["Shower glass", "", "Window door", "Przejście", "Двері-арка", "Arch"]) {   // "Arch" is drawn as a window by the app
    const q = migrateRoom(survey0(room0({ openings: [{ id: "o", name, w: "30", h: "40", count: 1, wall: "A", sill: 0 }] })), "r").questions?.find(x => x.topic === "opening-kind");
    ok(q && q.options.join() === "door,window,passage", `H-1 "${name}" asked`);
  }
  // a label never changes the kind later: the kind is data
  // M-2 — an opening on a wall the app does not have is asked, never dropped
  ok(migrateRoom(survey0(room0({ openings: [{ id: "o", name: "Door", w: "30", h: "80", count: 1, wall: "Z" }] })), "r").questions.some(q => q.id === "opening:o:place"), "M-2 asked");
  // L-6 — floor place of a room without floorPos: the floor plan's row
  const two = survey0(room0({ id: "r1", floorPos: { x: 10, y: 20 } }), room0({ id: "r2", outline: { pts: [[30, 0], [150, 0], [150, 96], [30, 96]] } }), room0({ id: "r3" }));
  const fl = floorPlan(two.rooms, num);
  ok(near(ready(two, "r3").r.record.floor.x, fl[2].x) && near(fl[2].x, 10 + 120 + 36 + 150 + 36), "L-6 row after the widest point of the rooms before");
  // limits and damaged data
  const many = n => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, name: "Window", w: "1", h: "1", count: 1, wall: "A" }));
  eq(migrateRoom(survey0(room0({ openings: many(LIMITS.openings + 1) })), "r"), { status: "incomplete", reasons: ["too-many-openings"] }, "limit: openings");
  eq(migrateRoom(survey0(room0({ outline: { pts: Array.from({ length: LIMITS.outlinePoints + 1 }, (_, i) => [i, i % 2]) } })), "r").status, "incomplete", "limit: outline corners");
  for (const bad of [{ length: "abc" }, { width: NaN }, { length: Infinity }, { length: "1e9" }, { length: -5 }]) eq(migrateRoom(survey0(room0(bad)), "r").status, "incomplete", `damaged ${JSON.stringify(bad)}`);
  eq(migrateRoom({ rooms: ["x", null] }, "r").status, "invalid", "no such room");
  eq(migrateRoom(survey0(room0(), room0()), "r"), { status: "invalid", error: "ambiguous-room" }, "repeated room IDs");
  eq(readRoom(null).status, "incomplete", "not a room");
  const weird = room0({ openings: [null, 5, "x", { id: "o", name: "Door", w: "30", h: "80", t: NaN, wall: "A" }], walls: [null, { id: "p", x1: "a" }], parts: [null, { kind: "cut", length: Infinity }] });
  const wr = drive(survey0(weird), "r", q => q.options[q.options.length - 1]).r;
  ok(["ready", "incomplete"].includes(wr.status), "damaged elements: questions, never a crash");
  // duplicate element IDs keep separate elements
  const dup = ready(survey0(room0({ openings: [{ id: "x", name: "Door", w: "30", h: "80", count: 1, wall: "A" }, { id: "x", name: "Door", w: "30", h: "80", count: 1, wall: "C" }] })), "r");
  ok(dup.r.record.geo.openings.length === 2 && new Set(dup.r.record.geo.openings.map(o => o.id)).size === 2 && dup.r.record.idMap["x@1"], "duplicate IDs: two openings, two IDs");
  // fixtures / tray ceiling: kept, listed, not complete
  const fx = ready(survey0(room0({ fixtures: [{ id: "f", type: "toilet", wall: "A", t: 0.5, w: 20, d: 28 }], ceiling: { cx: 60, cy: 48, tiers: [] } })), "r");
  ok(!fx.r.record.coverage.complete && fx.r.record.coverage.notMigrated.length === 2, "unsupported: listed, not complete");
  // missing height: 96 as shown, never complete
  const nh = ready(survey0(room0({ height: "" })), "r");
  ok(nh.r.record.geo.height === 96 && !nh.r.record.coverage.complete, "no height: 96, not complete");
}

// ---------------------------------------------------------------------------------------------------------------
// 3. Record life.
{
  const original = room0({ openings: [{ id: "d", name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }] });
  const s = deepFreeze(survey0(original, room0({ id: "r2" })));
  const before = stable(s);
  const { r, decisions } = ready(s, "r");
  ok(stable(s) === before, "ready changes nothing");
  eq(migrateRoom(s, "r", { decisions, confirm: "0000000000000000", now: NOW }), { status: "invalid", error: "stale-confirmation" }, "wrong token");
  eq(migrateRoom(s, "r", { decisions, confirm: r.token }), { status: "invalid", error: "no-time" }, "time required");
  const done = confirm(s, "r", decisions, r.token);
  ok(done.status === "ok" && done.survey.rooms[1] === s.rooms[1], "ok: other rooms untouched");
  eq(stable({ ...done.record, migratedAt: "" }), stable(r.record), "confirmed = preview");
  const again = migrateRoom(done.survey, "r");
  ok(again.status === "unchanged" && again.survey === done.survey, "repeat: same object, no new IDs");
  ok(migrateRoom(done.survey, "r", { decisions: done.record.decisions }).status === "unchanged", "repeat with the same answers");
  const rb = rollbackRoom(done.survey, "r");
  ok(rb.status === "ok" && stable(rb.survey) === before && JSON.stringify(rb.survey) === JSON.stringify(s), "rollback: exactly the original");
  // stale: old geometry changed in the current app
  const edited = { ...done.survey, rooms: [{ ...done.survey.rooms[0], length: "130" }, done.survey.rooms[1]] };
  eq(surveyStatus(edited).map(x => x.status), ["stale", "none"], "stale after a legacy edit");
  const re = migrateRoom(edited, "r");
  ok(re.status === "ready" && re.replaces === "stale", "stale: a new preview, never refreshed silently");
  eq(migrateRoom(edited, "r", { confirm: r.token, now: NOW }).status, "invalid", "old token refused after the change");
  // a non-geometry edit keeps the record current
  eq(surveyStatus({ ...done.survey, rooms: [{ ...done.survey.rooms[0], name: "New name", notes: "x" }, done.survey.rooms[1]] })[0].status, "current", "text edits do not matter");
  // edited canonical room: never replaced, never removed
  const g = done.survey.rooms[0].geo;
  const changedGeo = { ...done.survey, rooms: [{ ...done.survey.rooms[0], geo: { ...g, geo: { ...g.geo, height: 100 } } }, done.survey.rooms[1]] };
  eq(migrateRoom(changedGeo, "r"), { status: "invalid", error: "edited-after-migration" }, "edited: no re-migration");
  eq(rollbackRoom(changedGeo, "r"), { status: "invalid", error: "edited-after-migration" }, "edited: no rollback (the new work would be lost)");
  // outdated / damaged records
  const old = { ...done.survey, rooms: [{ ...done.survey.rooms[0], geo: { ...g, migrator: MIGRATOR - 1 } }, done.survey.rooms[1]] };
  eq(surveyStatus(old)[0].status, "outdated", "outdated");
  ok(migrateRoom(old, "r").status === "ready", "outdated: new preview");
  eq(migrateRoom({ ...done.survey, rooms: [{ ...done.survey.rooms[0], geo: "junk" }] }, "r").error, "damaged-record", "damaged record: refused");
  eq(rollbackRoom(survey0(original), "r").status, "unchanged", "rollback without a record");
  // other answers → another token
  const s2 = survey0(room0({ openings: [{ id: "b", name: "Window", w: "30", h: "40", count: 1 }, { id: "c", name: "Window", w: "30", h: "40", count: 1 }] }));
  const t1 = ready(s2, "r", { "opening:c:wall": "sketch" }).r.token, t2 = ready(s2, "r", { "opening:c:wall": "wall-A" }).r.token;
  ok(t1 !== t2, "token depends on the answers");
  eq(migrateRoom(s2, "r", { decisions: { "opening:c:wall": "wall-A" }, confirm: t1, now: NOW }).error, "stale-confirmation", "the token of another preview is refused");
}

// ---------------------------------------------------------------------------------------------------------------
// 4. Multi-room plans.
{
  const s = survey0(room0({ id: "a" }), room0({ id: "b", length: "150" }), room0({ id: "c", floorPos: { x: 500, y: 0 } }), room0({ id: "d" }));
  const run = ids => { let cur = s; for (const id of ids) { const { r, decisions } = ready(cur, id); cur = confirm(cur, id, decisions, r.token).survey; } return cur; };
  const ab = run(["a", "b", "c", "d"]), ba = run(["d", "c", "b", "a"]);
  for (const id of ["a", "b", "c", "d"]) eq(stable(ab.rooms.find(r => r.id === id).geo), stable(ba.rooms.find(r => r.id === id).geo), `order does not matter (${id})`);
  eq(ab.rooms.map(r => r.geo.floor.x), floorPlan(s.rooms, num).map(p => p.x), "every room where the floor plan shows it");
  // a room placed by the row depends on the rooms before it
  const wider = { ...ab, rooms: [{ ...ab.rooms[0], length: "200" }, ...ab.rooms.slice(1)] };
  eq(surveyStatus(wider).map(x => x.status), ["stale", "stale", "current", "current"], "neighbour change: rooms after it are stale; d is placed after c's saved place");
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Regressions from the Codex review of PR #33, round 1 — each fails on e55d014.
{
  // (a) an unsupported item added after a complete migration makes the record stale (coverage is recomputed)
  const s = survey0(room0());
  const { r, decisions } = ready(s, "r");
  const done = confirm(s, "r", decisions, r.token);
  ok(done.record.coverage.complete, "7a complete at first");
  const fx = { ...done.survey, rooms: [{ ...done.survey.rooms[0], fixtures: [{ id: "f", type: "toilet", wall: "A", t: 0.5, w: 20, d: 28 }] }] };
  eq(surveyStatus(fx)[0].status, "stale", "7a fixture added → stale");
  const again = ready(fx, "r");
  ok(!again.r.record.coverage.complete, "7a new preview is not complete");
  eq(surveyStatus({ ...done.survey, rooms: [{ ...done.survey.rooms[0], ceiling: { cx: 1, cy: 1, tiers: [] } }] })[0].status, "stale", "7a tray ceiling added → stale");
}
{
  // (b) the drawn outline chosen: parts the sketch does not draw are listed too, never complete by omission
  const s = survey0(room0({ outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] }, parts: [{ id: "n", name: "niche", kind: "add", length: "", depth: "10", wall: "A" }] }));
  const x = ready(s, "r", { "room:shape": "outline" });
  ok(!x.r.record.coverage.complete && x.r.record.coverage.notMigrated.some(m => m.id === "n" && m.what === "part"), "7b undrawn part listed with the outline");
  eq(verify(s, 0, x.decisions, x.r.record, num), [], "7b verify");
}
{
  // (c) a huge outline in another room neither throws nor blocks this room; in its own room it is a limit
  const huge = Array.from({ length: 200000 }, (_, i) => [i % 120, Math.floor(i / 120) % 96]);
  const s = survey0(room0({ id: "big", outline: { pts: huge } }), room0({ id: "r" }));
  const t0 = Date.now();
  ok(ready(s, "r").r.status === "ready", "7c the other room migrates");
  eq(migrateRoom(s, "big").status, "incomplete", "7c the huge room: incomplete");
  ok(rollbackRoom(s, "r").status === "unchanged" && Date.now() - t0 < 5000, "7c rollback works, quickly");
}
{
  // (d) generated keys never collide with saved IDs; leaving out overlapping openings always ends
  const doors = ["x@2", "x", "x"].map(id => ({ id, name: "Door", w: "32", h: "80", count: 1, wall: "A", t: 0.5 }));
  const s = survey0(room0({ openings: doors }));
  const q = migrateRoom(s, "r").questions.filter(x => x.topic === "opening-overlap").map(x => x.element);
  eq(new Set(q).size, 3, "7d three distinct keys");
  const x = drive(s, "r", o => o.options[o.options.length - 1]).r;
  ok(x.status === "ready" && x.record.geo.openings.length === 1 && x.record.coverage.notMigrated.length === 2, "7d migration ends: two left out settle the overlap, one stays");
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Regressions from the Codex review of PR #33, round 2 — each fails on 954428f.
{
  // (a) a partition migrated without its damaged doorway / niche is not complete, and says so
  for (const [field, val, answer] of [["door", { at: 0, w: 0, h: 20 }, "without-door"], ["niche", { at: 0, w: 0, h: 20, y: 10, side: 1 }, "without-niche"]]) {
    const s = survey0(room0({ walls: [{ id: "p", x1: 10, y1: 50, x2: 100, y2: 50, [field]: val }] }));
    const x = ready(s, "r", { [`partition:p:${field}`]: answer });
    ok(!x.r.record.coverage.complete && x.r.record.coverage.notMigrated.some(m => m.id === "p" && m.what === "attribute"), `8a ${answer}: listed, not complete`);
  }
}
{
  // (b) counts × entries are bounded: no long computation inside the limits
  const doors = Array.from({ length: 200 }, (_, i) => ({ id: `d${i}`, name: "Door", w: "1", h: "80", count: 50, wall: "A", t: 0 }));
  const s = survey0(room0({ length: "10000", openings: doors })), t0 = Date.now();
  eq(migrateRoom(s, "r"), { status: "incomplete", reasons: ["too-many-openings"] }, "8b too many openings after counts");
  ok(Date.now() - t0 < 2000, "8b quickly");
}
{
  // (c) an open part question comes before the shape is judged invalid
  const s = survey0(room0({ parts: [{ id: "n1", name: "niche", kind: "add", length: "20", depth: "10", wall: "B", pos: "middle" }, { id: "n2", name: "niche", kind: "add", length: "20", depth: "10", pos: "middle" }] }));
  const r = migrateRoom(s, "r");
  ok(r.status === "needs-decision" && r.questions.some(q => q.id === "part:n2:wall"), "8c the part question is asked");
  for (const a of ["survey", "skip"]) ok(ready(s, "r", { "part:n2:wall": a }).r.status === "ready", `8c answer ${a} → ready`);
}

// ---------------------------------------------------------------------------------------------------------------
// 9. Regressions from the Codex review of PR #33, round 3 — each fails on e5bbd1e.
{
  // (a) an opening and a partition with the same saved ID keep separate keys, mappings and notes
  const s = survey0(room0({ openings: [{ id: "same", name: "Door", w: "30", h: "80", count: 1, wall: "A", t: 0.5 }], walls: [{ id: "same", x1: 10, y1: 50, x2: 100, y2: 50, access: 1 }] }));
  const x = ready(s, "r");
  const keysOf = Object.keys(x.r.record.idMap).sort();
  ok(keysOf.length === 2 && x.r.record.idMap.same.length === 1 && x.r.record.geo.openings[0].id === x.r.record.idMap.same[0], "9a door keeps 'same', partition gets its own key");
  const door = x.r.preview.items.find(i => i.what === "opening");
  ok(door && !door.notes.some(n => /hatch/.test(n)), "9a partition notes never shown on the door");
  eq(verify(s, 0, x.decisions, x.r.record, num), [], "9a verify");
}
{
  // (b) an opening left out still shows where it is drawn today in the preview
  const s = survey0(room0({ openings: [{ id: "a", name: "Door", w: "30", h: "80", count: 1, wall: "A", t: 0.5 }, { id: "b", name: "Door", w: "30", h: "80", count: 1, wall: "A", t: 0.5 }] }));
  const x = ready(s, "r", { "opening:a:overlap": "skip" });
  const it = x.r.preview.items.find(i => i.legacyId === "a");
  ok(it && it.old && it.new === null && near(it.old.a[0] ?? it.old.a.x, 45), "9b old place shown, new: none");
}
{
  // (c) a PR #29 opening (wallId + at) is read on that engine's own walls, whatever shape is chosen
  const room = room0({ outline: { pts: [[30, 20], [150, 20], [150, 116], [30, 116]], ids: ["A", "B", "C", "D"] }, parts: [{ id: "n", name: "niche", kind: "add", length: "20", depth: "10", wall: "C" }],
    openings: [{ id: "d", name: "Door", w: "30", h: "80", count: 1, wallId: "A", at: 10 }] });
  const s = survey0(room);
  const rect = migrateRoom(s, "r", { decisions: { "room:shape": "rectangle" } });
  ok(rect.status === "needs-decision" && rect.questions.some(q => q.id === "opening:d:place"), "9c rectangle: the door is not on it → asked");
  const out = ready(s, "r", { "room:shape": "outline" }), f = geoFootprint(out.r.record.geo).get("d");
  eq([f.sx, f.sy, f.ex, f.ey], [40, 20, 70, 20], "9c outline: where PR #29 placed it");
}

// ---------------------------------------------------------------------------------------------------------------
// 10. Round 4 (owner's exception, 12 December 2026) — Codex findings on fa71d6e; each fails there.
{
  // (a) an unknown part kind is never turned into a niche or a cut; kept, asked, not complete
  for (const kind of ["unexpected", undefined, "Cut", "", 7]) {
    const room = room0({ parts: [{ id: "p", name: "?", kind, length: "20", depth: "10", wall: "A", pos: "middle" }] });
    const s = survey0(room), r = migrateRoom(s, "r");
    ok(r.status === "needs-decision" && r.questions.some(q => q.id === "part:p:undrawn" && q.options.join() === "skip"), `10a kind ${String(kind)}: asked`);
    const x = ready(s, "r");
    ok(x.r.record.geo.walls.length === 4 && !x.r.record.geo.walls.some(w => w.id.startsWith("p:")) && !x.r.record.coverage.complete, `10a kind ${String(kind)}: no niche, not complete`);
    eq(verify(s, 0, x.decisions, x.r.record, num), [], `10a kind ${String(kind)}: verify`);
    const done = confirm(s, "r", x.decisions, x.r.token);
    eq(done.survey.rooms[0].parts, room.parts, "10a original part kept as it was");
  }
}
{
  // (b) IDs that are names on Object.prototype: no lost element, no prototype change, JSON round trip intact
  const PROTO = ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty"];
  const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort().join();
  const openings = PROTO.map((id, i) => ({ id, name: "Window", w: "6", h: "20", count: 1, wall: "B", t: i / 6 }));
  const walls = PROTO.map((id, i) => ({ id, x1: 10 + i * 15, y1: 20, x2: 10 + i * 15, y2: 70 }));
  const parts = PROTO.slice(0, 2).map((id, i) => ({ id, name: "niche", kind: "add", length: "10", depth: "5", wall: "D", pos: i ? "start" : "end" }));
  const room = room0({ openings, walls, parts });
  const s = survey0(room);
  const x = ready(s, "r");
  const idMap = x.r.record.idMap;
  ok(Object.getPrototypeOf(idMap) === Object.prototype && Object.keys(idMap).length === 12, `10b 12 own keys (${Object.keys(idMap).length})`);
  ok(Object.hasOwn(idMap, "__proto__") && Array.isArray(idMap["__proto__"]) && x.r.record.geo.openings.length === 6 && x.r.record.geo.partitions.length === 6, "10b every element mapped");
  eq(verify(s, 0, x.decisions, x.r.record, num), [], "10b verify");
  eq(previewCheck(room, x.r.preview, num), [], "10b preview");
  const done = confirm(s, "r", x.decisions, x.r.token);
  const back = JSON.parse(JSON.stringify(done.survey));
  ok(Object.hasOwn(back.rooms[0].geo.idMap, "__proto__") && Object.keys(back.rooms[0].geo.idMap).length === 12, "10b JSON round trip keeps every mapping");
  eq(surveyStatus(back)[0].status, "current", "10b after JSON: current");
  ok(migrateRoom(back, "r").status === "unchanged", "10b after JSON: unchanged");
  eq(JSON.stringify(rollbackRoom(back, "r").survey), JSON.stringify(s), "10b after JSON: rollback exact");
  ok(Object.getOwnPropertyNames(Object.prototype).sort().join() === protoBefore && ({}).polluted === undefined && typeof ({}).toString === "function", "10b Object.prototype unchanged");
  // answers keyed by such IDs, and a hostile decisions object
  const d = Object.create(null); d["opening:__proto__:wall"] = "sketch";
  ok(["needs-decision", "ready"].includes(migrateRoom(s, "r", { decisions: d }).status), "10b null-prototype decisions accepted");
  ok(migrateRoom(s, "r", { decisions: JSON.parse('{"__proto__": {"room:shape": "outline"}}') }).status !== "invalid", "10b __proto__ in decisions is just a key");
}
{
  // (c) the preview shows the old place of every left-out element, with the reason
  const room = room0({ walls: [{ id: "p", x1: -10, y1: 20, x2: 60, y2: 20, th: 4.5 }], parts: [{ id: "n", name: "niche", kind: "add", length: "200", depth: "10", wall: "A" }],
    openings: [{ id: "a", name: "Door", w: "30", h: "80", count: 1, wall: "A", t: 0.5 }, { id: "b", name: "Door", w: "30", h: "80", count: 1, wall: "A", t: 0.5 }] });
  const s = survey0(room);
  const x = ready(s, "r", { "partition:p:fit": "skip", "part:n:size": "skip", "opening:a:overlap": "skip" });
  for (const [what, key] of [["partition", "p"], ["part", "n"], ["opening", "a"]]) {
    const it = x.r.preview.items.find(i => i.what === what && i.legacyId === key);
    ok(it && it.old && it.new === null && it.id === "" && it.notes.some(n => /left out by the owner/.test(n)), `10c ${what} ${key}: old place, no new one, reason`);
  }
  eq(previewCheck(room, x.r.preview, num), [], "10c preview check");
}

// ---------------------------------------------------------------------------------------------------------------
// 11. Round 5 (owner's exception, 12 December 2026) — Codex finding on f7c8501; fails there.
{
  const door = count => ({ id: "d", name: "Door", w: "20", h: "80", count, wall: "A" });
  const cov = (count, answer) => { const s = survey0(room0({ openings: [door(count)] })); const x = ready(s, "r", answer ? { "opening:d:count": answer } : {}); return { s, x, c: x.r.record.coverage }; };
  // partial: one of two drawn copies kept → the other is listed, not complete
  for (const count of ["2", 2.5]) {
    const { s, x, c } = cov(count, "one");
    ok(x.r.record.idMap.d.length === 1 && c.notMigrated.some(n => n.id === "d#1") && !c.complete, `11 count ${count} → one: copy 2 listed, not complete`);
    if (count === 2.5) ok(c.notMigrated.some(n => n.id === "d#2"), "11 count 2.5 → one: copy 3 listed too");
    eq(verify(s, 0, x.decisions, x.r.record, num), [], `11 count ${count} → one: verify`);
    ok(x.r.preview.items.some(i => i.legacyId === "d#1" && i.old && i.new === null && i.notes.length), `11 count ${count} → one: preview shows the dropped copy`);
  }
  // full: all drawn copies migrated → complete
  for (const [count, answer] of [[2, undefined], ["2", "drawn"], [1, undefined]]) {
    const { s, x, c } = cov(count, answer);
    ok(c.complete && c.notMigrated.length === 0 && x.r.record.idMap.d.length === Number(count), `11 count ${count}${answer ? ` → ${answer}` : ""}: all migrated, complete`);
    eq(verify(s, 0, x.decisions, x.r.record, num), [], `11 count ${count}: verify`);
  }
  // none: every copy left out → listed as the whole opening, not complete
  { const { s, x, c } = cov("2", "skip"); ok(!Object.hasOwn(x.r.record.idMap, "d") && c.notMigrated.some(n => n.id === "d") && !c.complete, "11 skip: whole opening listed"); eq(verify(s, 0, x.decisions, x.r.record, num), [], "11 skip: verify"); }
  // above the limit: one entry for the copies above the first
  { const { c } = cov(1000, "one"); ok(c.notMigrated.some(n => n.id === "d#1-999") && !c.complete, "11 count 1000 → one: one entry for 999 copies"); }
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Seeded random surveys.
const stats = { rooms: 0, ready: 0, incomplete: 0, confirmed: 0, openings: 0, partitions: 0, parts: 0, questions: 0, complete: 0 };
const samples = [];
{
  const G = generator(20261213);
  while (stats.rooms < 5000) {
    const s = deepFreeze(G.survey()), before = stable(s), val = G.val;
    for (const [idx, room] of s.rooms.entries()) {
      stats.rooms++;
      if (!room || typeof room.id !== "string" || !room.id || s.rooms.filter(r => r?.id === room.id).length > 1) { ok(migrateRoom(s, room?.id).status === "invalid", "no / repeated room ID refused"); continue; }
      const choose = q => (G.chance(0.7) ? q.options[0] : G.pick(q.options));
      const { r, decisions } = drive(s, room.id, choose);
      stats.questions += Object.keys(decisions).length;
      ok(stable(s) === before, "never changes its input");
      if (r.status === "incomplete") { stats.incomplete++; continue; }
      assert.equal(r.status, "ready", JSON.stringify(r).slice(0, 300));
      stats.ready++;
      const v = verify(s, idx, r.record.decisions, r.record, val);
      v.push(...previewCheck(room, r.preview, val));
      if (v.length) assert.fail(`room ${room.id}: ${v.join(", ")}\n${JSON.stringify(room)}\n${JSON.stringify(r.record.decisions)}`);
      n++;
      eq(migrateRoom(s, room.id, { decisions }).token, r.token, "deterministic");
      stats.openings += r.record.geo.openings.length; stats.partitions += r.record.geo.partitions.length;
      stats.parts += r.record.geo.walls.filter(w => w.id.includes(":")).length;
      if (r.record.coverage.complete) stats.complete++;
      if (stats.confirmed < 1500) {
        const done = confirm(s, room.id, decisions, r.token);
        ok(done.status === "ok", "confirm");
        stats.confirmed++;
        ok(done.survey.rooms.every((x, i) => i === idx || x === s.rooms[i]), "other rooms untouched");
        const again = migrateRoom(done.survey, room.id);
        ok(again.status === "unchanged" && again.survey === done.survey, "idempotent");
        const rb = rollbackRoom(done.survey, room.id);
        ok(rb.status === "ok" && stable(rb.survey) === before, "rollback exact");
        if (samples.length < 300) samples.push({ s, idx, dec: r.record.decisions, rec: r.record, val });
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Mutants: broken migrations the checks must catch.
{
  const clone = x => JSON.parse(JSON.stringify(x));
  const mutants = {
    "opening shifted 1\"": rec => { const o = rec.geo.openings[0]; if (!o) return false; o.offset += 1; return true; },
    "opening on another wall": rec => { const o = rec.geo.openings[0]; if (!o) return false; const w = rec.geo.walls.find(x => x.id !== o.wallId && Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) >= o.offset + o.width); if (!w) return false; o.wallId = w.id; return true; },
    "width off by 1/4\"": rec => { const o = rec.geo.openings[0]; if (!o) return false; o.width += 0.25; return true; },
    "niches / cuts dropped": rec => { if (rec.shape !== "rectangle" || !rec.geo.walls.some(w => w.id.includes(":")) || rec.geo.walls.length === 4) return false; /* a niche over a whole wall leaves a plain rectangle */ const xs = rec.geo.walls.flatMap(w => [w.a.x]), ys = rec.geo.walls.map(w => w.a.y); const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; const c = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]; rec.geo.walls = c.map((a, i) => ({ id: "ABCD"[i], a, b: c[(i + 1) % 4] })); rec.geo.openings = []; rec.idMap = {}; return true; },
    "count → 1 silently": rec => { const k = Object.keys(rec.idMap).find(k => rec.idMap[k].length > 1 && rec.geo.openings.some(o => o.id === rec.idMap[k][1])); if (!k) return false; const gone = rec.idMap[k].pop(); rec.geo.openings = rec.geo.openings.filter(o => o.id !== gone); return true; },
    "sill ignored": rec => { const o = rec.geo.openings.find(o => o.kind === "window"); if (!o) return false; const s0 = o.sill; o.sill = Math.max(0, rec.geo.height - o.height - 12); return o.sill !== s0; },
    "partition dropped": rec => { const p = rec.geo.partitions[0]; if (!p) return false; rec.geo.partitions = rec.geo.partitions.slice(1); for (const k of Object.keys(rec.idMap)) if (rec.idMap[k][0] === p.id) delete rec.idMap[k]; return true; },
    "partition moved": rec => { const p = rec.geo.partitions[0]; if (!p) return false; p.a = { x: p.a.x + 1, y: p.a.y }; return true; },
    "floor place off": rec => { rec.floor.x += 1; return true; },
    "complete although something was left out": rec => { if (!rec.coverage.notMigrated.length) return false; rec.coverage.complete = true; return true; },
    "two openings swapped": rec => { const [a, b] = rec.geo.openings; if (!a || !b || (a.wallId === b.wallId && near(a.offset, b.offset))) return false; [a.wallId, b.wallId] = [b.wallId, a.wallId]; [a.offset, b.offset] = [b.offset, a.offset]; return a.width !== b.width || a.sill !== b.sill || a.wallId !== b.wallId; },
  };
  for (const [name, m] of Object.entries(mutants)) {
    let tried = 0, caught = 0;
    for (const x of samples) { const rec = clone(x.rec); if (!m(rec)) continue; tried++; if (verify(x.s, x.idx, x.dec, rec, x.val).length) caught++; }
    ok(tried > 0, `mutant "${name}" applicable to some sample`);
    ok(caught === tried, `mutant "${name}" caught ${caught}/${tried}`);
  }
}

console.log(`geo stage B: ${stats.rooms} random rooms (${stats.ready} ready, ${stats.incomplete} incomplete, ${stats.complete} complete, ${stats.confirmed} confirmed + rolled back), ${stats.openings} openings, ${stats.partitions} partitions, ${stats.parts} niche / cut walls, ${stats.questions} answers; 11 mutants caught; ${n} checks passed`);
