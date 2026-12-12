// tsx tests/unit/v2_room_plan.test.mjs — QuoteMaister 2.0 room plan (C06), demo: the current app's geometry (finger
// drawing from lib/outline.ts, the floor plan from lib/floorGeo.ts — moved out of FloorDraft unchanged), doors,
// windows, partitions, niches, one survey shared by the survey, plan and estimate, and "edit in words" without AI.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");
const O = await import("../../lib/outline.ts");
const F = await import("../../lib/floorGeo.ts");
const S = await import("../../lib/survey.ts");
const R = await import("../../lib/v2/roomPlan.ts");
const V2S = await import("../../lib/v2/survey.ts");
const { surveyStore } = await import("../../lib/v2/surveyStore.ts");

// ---- FloorDraft's geometry moved to lib/floorGeo.ts, not copied ----
const fd = read("components/FloorDraft.tsx"), fg = read("lib/floorGeo.ts");
t(fd.includes('from "@/lib/floorGeo"') && fd.includes("export {roomGeo,setEdgeLen};"), "FloorDraft uses lib/floorGeo and still exports roomGeo / setEdgeLen");
for (const f of ["function fwd(", "function bwd(", "function setEdgeLen(", "function moveVertex(", "function toPatch(", "function roomGeo(", "const area=", "function inStr("]) t(!fd.includes(f) && fg.includes(f), `${f.replace(/[(=]/g, "")} lives only in lib/floorGeo.ts`);
t(!/react|createPortal|document\.|window\./.test(code(fg)), "lib/floorGeo.ts is pure");
t(!read("lib/outline.ts").includes("v2"), "lib/outline.ts is not changed for the preview");

// ---- finger drawing → the room patch RoomDraw saves ----
const rect = [{ dir: "R", sketch: 100 }, { dir: "D", sketch: 60 }, { dir: "L", sketch: 100 }, { dir: "U", sketch: 60 }];
const r1 = R.outlineFromDrawing(rect, [120, 96, null, null]);
t(r1.errors.length === 0 && r1.patch.length === "120" && r1.patch.width === "96" && r1.patch.outline.pts.length === 4 && r1.patch.parts.length === 0, "a rectangle: 120 × 96, four corners, no cut-outs");
t(JSON.stringify(O.solve(rect, [120, 96, null, null]).lens) === JSON.stringify([120, 96, 120, 96]), "the missing walls are solved by the current lib/outline");
const Lsh = [{ dir: "R", sketch: 100 }, { dir: "D", sketch: 40 }, { dir: "L", sketch: 40 }, { dir: "D", sketch: 40 }, { dir: "L", sketch: 60 }, { dir: "U", sketch: 80 }];
const r2 = R.outlineFromDrawing(Lsh, [120, 48, 48, 48, null, null]);
t(r2.errors.length === 0 && r2.patch.length === "120" && r2.patch.width === "96" && r2.patch.parts.length === 1 && r2.patch.parts[0].kind === "cut", "an L-shape: the main rectangle and one cut-out, as RoomDraw saves it");
const lArea = S.roomAreas({ ...S.newRoom("x"), ...r2.patch });
t(lArea.floorSqft === 64, "the L-shape (120 × 96 less a 48 × 48 corner) is 64 sq ft from the outline (current roomAreas)");
{ const half = R.outlineFromDrawing(rect, [120, null, null, null]); t(half.patch === null && half.errors.length > 0, "not enough lengths: no shape to save yet (never an empty shape)"); }
{ const bad = R.outlineFromDrawing(rect, [120, 96, 100, 96]); t(bad.patch === null && bad.errors.length === 1, "walls that do not meet: no shape, the current solver's message"); }

// ---- walls, floor layout ----
const room = { ...S.newRoom("Bath"), length: "102", width: "60" };
const p = R.wallLength(room, 0, 120);
t(p.length === "120" && !("width" in p) && "outline" in p && p.outline === undefined, "a rectangle: wall A to 120 in changes the length only and keeps no outline");
const g = R.geoOf(room); t(F.edgeLen(g, 1) === 60 && g.pts.length === 4, "room shape and wall length from the current geometry");
const lay = R.floorLayout([room, { ...S.newRoom("Hall"), length: "144", width: "42" }]);
const ids = [...lay.keys()]; t(lay.get(ids[0]).pos[0] === 0 && lay.get(ids[1]).pos[0] === 102 + 36, "rooms without a place are put in a row 36\" apart, as FloorDraft");
const placed = { ...room, floorPos: { x: 500, y: 20 } }; t(R.floorLayout([placed]).get(placed.id).pos.join() === "500,20" && JSON.stringify(R.movedTo([10.03, 5.5])) === JSON.stringify({ floorPos: { x: 10, y: 5.5 } }), "a moved room keeps its place (1/16\")");

// ---- doors, windows, partitions, niches ----
t(R.door("B").wall === "B" && R.door("B").w === S.DOOR.w && R.windowOn("C").w === S.WINDOW.w && R.niche("D").kind === "add" && R.niche("D").wall === "D", "door, window and niche on a chosen wall with the current defaults");
const pw = R.partition(room); t(pw.x1 === 51 && pw.x2 === 51 && pw.th === 4.5 && R.partition(S.newRoom("x")) === null, "a partition needs the room's size; 4½\" thick");
const withAll = { ...room, height: "96", openings: [R.door("A")], walls: [pw], parts: [R.niche("B")] };
const A0 = S.roomAreas(room), A1 = S.roomAreas(withAll);
t(A1.floorSqft > A0.floorSqft && A1.innerWallsSqft > 0 && A1.openingsSqft > 0, "the niche adds floor, the partition adds wall, the door takes wall away (current roomAreas)");

// ---- edit in words (demo) ----
const w = s => R.editInWords(room, s);
t(w("add a window on wall b").patch.openings.at(-1).wall === "B" && w("додай вікно").patch.openings.at(-1).wall === "A", "window, on the named wall or A");
t(w("add a door on wall C").patch.openings.at(-1).wall === "C" && w("dodaj drzwi").patch && w("agrega una puerta").patch, "door in English, Polish, Spanish");
t(w("add a partition").patch.walls.length === 1 && w("додай нішу на стіну d").patch.parts.at(-1).wall === "D", "partition and niche");
t(w("length 10 ft").patch.length === "120" && w("довжина 9 футів 6").patch.length === "114" && w("ancho 5'").patch.width === "60" && w("width 70 in").patch.width === "70", "lengths and widths in feet, feet + inches or inches");
t(w("length 10 ft").patch.outline === undefined && "outline" in w("length 10 ft").patch, "a new length replaces a drawn outline");
t(w("paint it blue").patch === null && w("").patch === null && w("length").patch === null, "anything else is not understood — nothing changes");
t(R.EDIT_FEATURE.id === "plan-edit" && read("app/api/plan-edit/route.ts").includes('"plan-edit"'), "in the app this is one metered AI request");

// ---- Codex, PR #28 ----
{ // 1. niches keep counting after a wall change; a niche on a drawn shape is refused, not silently ignored
  const r0 = { ...S.newRoom("x"), length: "120", width: "96", height: "96" };
  const n1 = { ...r0, ...R.addNiche(r0, "B").patch };
  t(S.roomAreas(n1).floorSqft === 82, "120 × 96 with the 24 × 12 niche is 82 sq ft");
  const n2 = { ...n1, ...R.wallLength(n1, 0, 132) };
  t(S.roomAreas(n2).floorSqft === 90 && n2.length === "132" && n2.outline === undefined, "wall A to 132 in: 90 sq ft — the niche still counts");
  const n3 = { ...n1, ...R.wallLength(n1, 1, 108) }; t(n3.width === "108" && S.roomAreas(n3).floorSqft === 92, "wall B to 108 in: width changes, niche counts (92 sq ft)");
  const drawnRect = { ...r0, outline: { pts: [[0, 0], [120, 0], [120, 96], [0, 96]] } };
  const n4 = { ...drawnRect, ...R.addNiche(drawnRect, "A").patch }; t(S.roomAreas(n4).floorSqft === 82 && n4.outline === undefined, "a niche on a drawn rectangle drops the rectangular outline and counts");
  const Lroom = { ...S.newRoom("L"), ...R.outlineFromDrawing(Lsh, [120, 48, 48, 48, null, null]).patch };
  const nL = R.addNiche(Lroom, "A"); t(nL.patch === null && /outline/.test(nL.said), "a niche on a drawn L-shape is refused with the reason");
  t(R.editInWords(Lroom, "add a niche").patch === null, "the same in words");
  t(R.wallLength(Lroom, 0, 132).outline.pts.length === 6, "a drawn shape keeps its outline when a wall changes (FloorDraft's setEdgeLen)");
}
{ // 2. doors and windows sit on the outline of a drawn shape
  const Lroom = { ...S.newRoom("L"), ...R.outlineFromDrawing(Lsh, [120, 48, 48, 48, null, null]).patch };
  const gL = R.geoOf(Lroom);
  t(JSON.stringify(R.sideSegment(gL, "A")) === "[0,0,120,0]" && JSON.stringify(R.sideSegment(gL, "C")) === "[0,96,72,96]" && JSON.stringify(R.sideSegment(gL, "B")) === "[120,0,120,48]", "walls A–D on an L-shape: top, the bottom part, the right part");
  t(JSON.stringify(R.sideSegment(R.geoOf({ ...S.newRoom("r"), length: "100", width: "50" }), "D")) === "[0,0,0,50]", "on a rectangle the wall itself");
  const pg = read("app/v2/(owner)/tools/plan/page.tsx");
  t(pg.includes("{(room.openings ?? []).map(o => {") && !pg.includes("{rect && (room.openings") && pg.includes("sideSegment(geo, w)"), "openings are drawn on every shape");
}
{ // 5 (round 2). a partition stays inside a drawn shape
  const cut = { ...S.newRoom("x"), length: "120", width: "96", height: "96", outline: { pts: [[0, 0], [48, 0], [48, 72], [120, 72], [120, 96], [0, 96]] } };
  const pc = R.partition(cut);
  t(pc.x1 === 60 && pc.y1 === 72 && pc.y2 > 72 && pc.y2 <= 96, "Codex's example: the partition starts at the room's wall (y 72), not in the cut-out");
  t(S.roomAreas({ ...cut, walls: [pc] }).wallsSqft < 364.8, "the wall quantity no longer counts a partition outside the room");
  t(JSON.stringify(R.insideAt(cut.outline.pts, 60)) === "[72,96]" && JSON.stringify(R.insideAt(cut.outline.pts, 24)) === "[0,96]" && R.insideAt(cut.outline.pts, 130) === null, "inside stretches of a vertical line (even-odd)");
  const rectP = R.partition({ ...S.newRoom("r"), length: "102", width: "60" }); t(rectP.x1 === 51 && rectP.y1 === 0 && rectP.y2 === 36, "a rectangle is as before (51, 0 → 36)");
  const ring = { ...S.newRoom("u"), length: "120", width: "96", outline: { pts: [[0, 0], [50, 0], [50, 90], [70, 90], [70, 0], [120, 0], [120, 96], [0, 96]] } };
  const pr = R.partition(ring); t(pr.y1 >= 90 && pr.y2 <= 96, "a U-shape: the partition goes only where the line is inside");
  t(read("app/v2/(owner)/tools/plan/page.tsx").includes('t("No place for a partition across the middle of this shape.")'), "no inside place: refused with the reason");
}
{ // round 3: several instructions at once; typed names stay as typed in every tool
  const rr = { ...S.newRoom("x"), length: "102", width: "60" };
  const both = R.editInWords(rr, "length 10 ft, add a window on wall B");
  t(both.patch.length === "120" && both.patch.openings.at(-1).wall === "B" && both.msgs.length === 2, "the input's own example applies both edits");
  const three = R.editInWords(rr, "довжина 9 футів і додай двері на стіну c; width 70 in");
  t(three.patch.length === "108", "Ukrainian joined with і: 9 футів = 108 in");
  t(three.patch.width === "70" && three.patch.openings.at(-1).wall === "C" && three.msgs.length === 3, "three edits joined with і and ;");
  const half = R.editInWords(rr, "length 10 ft and paint it blue"); t(half.patch === null && half.msgs.length === 1, "one part not understood: nothing changes (the text is kept)");
  surveyStore.reset(); const s1 = surveyStore.get(), hall = s1.rooms[1];
  const tr = x => ({ Hallway: "Коридор" })[x] ?? x;
  t(surveyStore.shown(hall, "name", tr) === "Коридор", "a sample name is shown in the interface language");
  surveyStore.patchRoom(hall.id, { name: "Hallway" }); surveyStore.markTyped(hall.id, "name");
  t(surveyStore.shown(surveyStore.get().rooms[1], "name", tr) === "Hallway", "a name the owner typed — even \"Hallway\" — stays as typed");
  surveyStore.reset(); t(!surveyStore.isTyped(hall.id, "name"), "a new visit starts again");
  const pg = read("app/v2/(owner)/tools/plan/page.tsx");
  t(!/\bt\(r\.name\)|\bt\(room\.name\)/.test(pg) && (pg.match(/surveyStore\.shown\(/g) || []).length >= 3 && pg.includes('r.msgs.map(m => t(m.said, m.vars)).join(" ")'), "the plan shows names through the shared rule and reports every edit");
}
{ // round 4 (owner's exception): geometry never depends on the starting wall or the drawing direction
  const stroke = (poly, start, ccw) => { const P = ccw ? [...poly].reverse() : poly, n = P.length, out = [];
    for (let k = 0; k < n; k++) { const a = P[(start + k) % n], b = P[(start + k + 1) % n]; for (let i = 0; i < 25; i++) out.push([a[0] + (b[0] - a[0]) * i / 25, a[1] + (b[1] - a[1]) * i / 25]); }
    out.push([...P[start % n]]); return out; };
  const near = (v, set) => set.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b));
  const rectPx = [[0, 0], [200, 0], [200, 160], [0, 160]], Lpx = [[0, 0], [200, 0], [200, 80], [120, 80], [120, 160], [0, 160]];
  let rectOk = 0, lOk = 0, sideOk = 0;
  for (const ccw of [false, true]) for (let st = 0; st < 4; st++) {
    const ed = O.strokeToEdges(stroke(rectPx, st, ccw));
    const ent = ed.map((e, i) => (i < 2 ? (e.dir === "R" || e.dir === "L" ? 120 : 96) : null));
    const rp = R.outlineFromDrawing(ed, ent).patch, room = { ...S.newRoom("r"), height: "96", ...rp };
    if (rp.length === "120" && rp.width === "96" && S.roomAreas(room).floorSqft === 80) rectOk++;
    const g = R.geoOf(room), iB = g.pts.findIndex((_, i) => R.edgeSide(g, i) === "B"), iA = g.pts.findIndex((_, i) => R.edgeSide(g, i) === "A");
    const w2 = { ...room, ...R.wallLength(room, iB, 108) }, l2 = { ...room, ...R.wallLength(room, iA, 132) };
    if (S.roomAreas(w2).floorSqft === 90 && w2.length === "120" && S.roomAreas(l2).floorSqft === 88 && l2.width === "96") sideOk++;
  }
  for (const ccw of [false, true]) for (let st = 0; st < 6; st++) {
    const ed = O.strokeToEdges(stroke(Lpx, st, ccw));
    if (!ed || ed.length !== 6) continue;
    const ent = ed.map((e, i) => (i < 4 ? near(e.sketch * 0.6, [120, 48, 72, 96]) : null));
    const res = R.outlineFromDrawing(ed, ent);
    if (res.patch && res.patch.length === "120" && res.patch.width === "96" && S.roomAreas({ ...S.newRoom("l"), height: "96", ...res.patch }).floorSqft === 64) lOk++;
  }
  t(rectOk === 8, `a rectangle drawn from each corner, both directions: always 120 × 96, 80 sq ft (${rectOk}/8)`);
  t(sideOk === 8, `changing wall B gives 90 sq ft and wall A gives 88 sq ft, whatever the drawing order (${sideOk}/8)`);
  t(lOk === 12, `an L-shape drawn from each corner, both directions: always 120 × 96, 64 sq ft (${lOk}/12)`);
  // outlines from any source in any order (a vertical first wall, counter-clockwise) — Codex's example
  for (const pts of [[[120, 0], [120, 96], [0, 96], [0, 0]], [[0, 0], [0, 96], [120, 96], [120, 0]], [[0, 96], [120, 96], [120, 0], [0, 0]]]) {
    const rm = { ...S.newRoom("o"), length: "120", width: "96", height: "96", outline: { pts } }, g = R.geoOf(rm);
    const i0 = R.edgeSide(g, 0), p0 = R.wallLength(rm, 0, 108);
    const vert = i0 === "B" || i0 === "D", want = vert ? 90 : 72;   // 120 × 108 or 108 × 96
    t((vert ? p0.width === "108" && !("length" in p0) : p0.length === "108" && !("width" in p0)) && S.roomAreas({ ...rm, ...p0 }).floorSqft === want, `outline ${JSON.stringify(pts[0])}→${JSON.stringify(pts[1])}: wall 0 is ${i0}; 108 in changes the ${vert ? "width (90" : "length (72"} sq ft)`);
  }
  t(read("app/v2/(owner)/tools/plan/page.tsx").includes("name={(isRect && edgeSide(g, i)) || String(i + 1)}"), "walls are named by their side, not their order");
}
{ // round 4: decimal commas and points in all four languages
  const rr = { ...S.newRoom("x"), length: "102", width: "60" };
  t(R.editInWords(rr, "width 2,5 ft").patch.width === "30" && R.editInWords(rr, "width 2.5 ft").patch.width === "30", "2,5 ft and 2.5 ft are 30 in");
  const uk = R.editInWords(rr, "ширина 2,5 фута, додай вікно"); t(uk.patch.width === "30" && uk.patch.openings.length === 1, "Ukrainian: decimal comma and a second instruction after \", \"");
  t(R.editInWords(rr, "szerokość 3,5 stopy").patch.width === "42" && R.editInWords(rr, "largo 3,25 pies y una ventana").patch.length === "39", "Polish and Spanish decimal commas");
  t(R.editInWords(rr, "length 10, add a window").patch.length === "120", "a comma after a number followed by words still separates instructions");
}
{ // round 4: one source of sizes — survey (C05), plan (C06) and estimate agree after a change in the plan
  surveyStore.reset(); const s0 = surveyStore.get(), bathR = s0.rooms[0];
  surveyStore.patchRoom(bathR.id, R.wallLength(bathR, R.geoOf(bathR).pts.findIndex((_, i) => R.edgeSide(R.geoOf(bathR), i) === "B"), 72));
  const after = surveyStore.get().rooms[0], area = S.roomAreas(after).floorSqft;
  t(after.width === "72" && area === 51, "plan: wall B to 72 in → 8'6\" × 6' = 51 sq ft in the shared survey");
  t(JSON.stringify(V2S.areasOf(after)) === JSON.stringify(S.roomAreas(after)), "the survey shows the same areas (same roomAreas)");
  t(S.surveyToPrompt(surveyStore.get()).includes(`${area} sq ft`), "the estimate text carries the same floor area");
  surveyStore.reset();
}
{ // 3. the plan opens on the room chosen in the survey
  surveyStore.reset(); const hall = surveyStore.get().rooms[1].id;
  t(surveyStore.selected() === surveyStore.get().rooms[0].id, "first room by default");
  surveyStore.select(hall); t(surveyStore.selected() === hall, "the chosen room is kept between tools");
  surveyStore.select("gone"); t(surveyStore.selected() === surveyStore.get().rooms[0].id, "a deleted room falls back to the first");
  surveyStore.reset();
  t(read("app/v2/(owner)/tools/survey/page.tsx").includes("useState(() => surveyStore.selected())") && read("app/v2/(owner)/tools/plan/page.tsx").includes("useState(() => surveyStore.selected())"), "survey and plan both start from, and set, the chosen room");
}
{ // 4. a unit after a single number decides
  const rr = { ...S.newRoom("x"), length: "102", width: "60" };
  t(R.editInWords(rr, "width 24 in").patch.width === "24" && R.editInWords(rr, "length 36\"").patch.length === "36" && R.editInWords(rr, "ширина 30 дюймів").patch.width === "30", "\"24 in\", \"36\\\"\", \"30 дюймів\" are inches");
  t(R.editInWords(rr, "length 9' 6\"").patch.length === "114" && R.editInWords(rr, "width 7").patch.width === "84" && R.editInWords(rr, "length 120").patch.length === "120" && R.editInWords(rr, "largo 3 pies").patch.length === "36", "feet + inches; a bare 7 is feet, a bare 120 is inches");
}

// ---- one shared survey ----
surveyStore.reset();
const s0 = surveyStore.get(), bath = s0.rooms[0];
surveyStore.patchRoom(bath.id, { plan: { summary: "x", condition: "", tasks: [], questions: [], createdAt: "" } });
surveyStore.patchRoom(bath.id, { name: "Renamed" });
t(surveyStore.get().rooms[0].plan && surveyStore.get().rooms[0].name === "Renamed", "renaming keeps the work plan");
surveyStore.patchRoom(bath.id, { walls: [pw] });
t(surveyStore.get().rooms[0].plan === undefined, "a geometry change makes the work plan out of date");
surveyStore.reset();
t(read("app/v2/(owner)/tools/survey/page.tsx").includes("useSyncExternalStore(surveyStore.subscribe") && read("app/v2/(owner)/tools/plan/page.tsx").includes("useSyncExternalStore(surveyStore.subscribe"), "survey and plan read and write the same survey");
t(read("app/v2/(owner)/estimates/new/page.tsx").includes('sp.get("from") === "survey" ? surveyToPrompt(surveyStore.get())') && read("app/v2/(owner)/tools/survey/page.tsx").includes('href="/v2/estimates/new?from=survey"'), "the estimate starts from the survey text (current surveyToPrompt) — nothing typed again");

// ---- the page ----
const page = read("app/v2/(owner)/tools/plan/page.tsx");
t(!/fetch\(|supabase|\/api\/|localStorage|sessionStorage|XMLHttpRequest/.test(code(page)) && !/fetch\(|supabase|\/api\//.test(code(read("lib/v2/roomPlan.ts"))), "no AI call, no server, no storage");
t(page.includes("setHist(h => [...h.slice(-49), before]);") && page.includes("disabled={hist.length === 0}"), "every change can be undone (50 steps)");
t(page.includes('touchAction: "none"') && page.includes("ptrs.current.size === 2") && page.includes("onWheel=") && page.includes('aria-label={t("Zoom in")}') && page.includes('aria-label={t("Fit to screen")}'), "finger drawing, pinch, wheel and button zoom, pan");
t(page.includes('onMove={mode === "floor" ? (id, pos) => apply(id, movedTo(pos)) : undefined}'), "rooms move only on the floor plan");
t(read("app/v2/(owner)/tools/scans/page.tsx").includes('href="/v2/tools/plan"'), "reachable from 3D Scans & Room Plans");

console.log(`v2 room plan: ${n} checks passed (current geometry moved not copied, drawing, walls, floor plan, shared survey, demo words)`);
