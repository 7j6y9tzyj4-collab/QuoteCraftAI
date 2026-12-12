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
t(p.length === "120" && p.width === "60" && p.outline.pts.length === 4, "setting wall A to 120\" (current setEdgeLen + toPatch)");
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
