// tsx tests/unit/v2_site_survey.test.mjs — QuoteMaister 2.0 site survey (C05), demo: the current app's survey shape and
// exact areas (lib/survey.ts, unchanged), the same photo limits as api/room-plan, a sample plan in the RoomPlan shape
// with quantities from those areas, and no AI call, upload or network.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");
const S = await import("../../lib/survey.ts");
const V = await import("../../lib/v2/survey.ts");

// ---- the current app's measurements, reused ----
const sv = V.sampleSurvey(), bath = sv.rooms[0], hall = sv.rooms[1];
t(JSON.stringify(V.areasOf(bath)) === JSON.stringify(S.roomAreas(bath)) && JSON.stringify(V.areasOf(hall)) === JSON.stringify(S.roomAreas(hall)), "areas come from the current roomAreas");
const a = V.areasOf(bath);
t(a.floorSqft === 42.5 && a.perimeterFt === 27, "8'6\" × 5': floor 42.5 sq ft, perimeter 27 ft");
t(a.wallsSqft === 193.3 && a.openingsSqft === 22.7, "walls 216 sq ft less the 30×80 door and the 24×36 window = 193.3");
t(V.areasOf(hall).floorSqft === 42 && V.areasOf(hall).perimeterFt === 31, "hallway 12' × 3'6\"");
t(S.parseInches("8'6\"") === 102 && S.parseInches("102") === 102 && S.parseInches("5' 3 1/2") === 63.5 && S.parseInches("abc") === null, "sizes in feet, inches and fractions (current parser)");
const e = V.emptyRoom("X"); const ref = S.newRoom("X");
t(e.height === ref.height && JSON.stringify(e.openings) === JSON.stringify(ref.openings) && JSON.stringify(e.photos) === JSON.stringify(ref.photos) && e.notes === ref.notes && e.id !== ref.id, "a new room is the current app's newRoom");
const d = V.opening("door", "B"), w = V.opening("window", "D");
t(d.w === S.DOOR.w && d.h === S.DOOR.h && d.wall === "B" && d.count === 1 && w.w === S.WINDOW.w && w.h === S.WINDOW.h && w.wall === "D", "doors and windows start with the current default sizes");
t(V.WALLS.join() === "A,B,C,D", "walls A–D as in the current survey");

// ---- the same limits as api/room-plan ----
const route = read("app/api/room-plan/route.ts");
t(route.includes("b.photos.slice(0,24)") && V.MAX_PHOTOS === 24, "up to 24 photos, as the server");
t(route.includes("data:image\\/(jpeg|png|webp)") && V.PHOTO_TYPES.join() === "image/jpeg,image/png,image/webp", "JPEG, PNG or WebP, as the server");
t(route.includes('aiGuard(req,"room-plan"') && V.PLAN_FEATURE.id === "room-plan" && V.PLAN_FEATURE.credits === 1, "the real plan is one metered AI request (credits shown)");

// ---- the sample plan ----
const p = V.samplePlan(bath, 2, "2026-12-12T15:00:00.000Z");
const q = Object.fromEntries(p.tasks.map(x => [x.name, x]));
t(q["Install floor tile"].qty === a.floorSqft && q["Install floor tile"].unit === "sq ft" && q["Paint walls"].qty === a.wallsSqft && q["Paint ceiling"].qty === a.ceilingSqft && q["Install baseboard"].qty === a.perimeterFt && q["Install baseboard"].unit === "lin ft", "quantities are the exact areas");
t(["summary", "condition", "tasks", "questions", "createdAt"].every(k => k in p) && p.tasks.every(x => typeof x.basis === "string" && x.basis), "the same RoomPlan shape as api/room-plan, each task says what it is based on");
t(!/price|\$|cost/i.test(JSON.stringify(p)), "no prices in the plan (as the server: \"No prices\")");
t(V.samplePlan({ ...bath, length: "" }, 2, "x") === null && V.missing({ ...bath, length: "" }).length === 1, "no floor area: no plan, the missing size is named");
const bare = V.samplePlan({ ...bath, notes: "", height: "" }, 0, "x");
t(bare.questions.length === 3 && !bare.tasks.some(x => x.name === "Paint walls"), "missing height, photos and notes become questions; no wall task without a height");

// ---- the page: nothing uploaded, nothing sent ----
const page = read("app/v2/(owner)/tools/survey/page.tsx");
t(!/fetch\(|supabase|\/api\/|XMLHttpRequest|sendBeacon|FormData|localStorage|sessionStorage/.test(code(page)) && !/fetch\(|supabase|\/api\//.test(code(read("lib/v2/survey.ts"))), "no upload, no AI call, no storage");
t(page.includes("URL.createObjectURL(f)") && (page.match(/URL\.revokeObjectURL/g) || []).length >= 3, "photos are local previews, released when removed or when the page closes");
t(page.includes('accept={PHOTO_TYPES.join(",")}') && page.includes("PHOTO_TYPES.includes(f.type)") && page.includes("MAX_PHOTOS - pics.length"), "the photo picker keeps the server's types and limit");
t(page.includes("const notes = surveyStore.patchRoom(room.id, patch);") && read("lib/v2/surveyStore.ts").includes('export const GEOMETRY = ["length", "width", "height", "openings", "outline", "locks", "parts", "walls"] as const;') && read("lib/v2/surveyStore.ts").includes('...(stale && !("plan" in patch) ? { plan: undefined } : {})'), "changing sizes, the outline, doors / windows, niches or partitions drops the old plan (in the shared survey)");
t(page.includes("const plan = room.plan;") && page.includes("surveyStore.patchRoom(rid, { plan: p })"), "the plan is kept on the room in the shared survey (the estimate reads it)");
t(page.includes('data-confirm="delete" onClick={removeRoom}') && page.includes("survey.rooms.length > 1 &&"), "a room is deleted only after a confirmation, and the last room stays");
// Codex, PR #27: a pending plan is cancelled by any change; typed names and notes are never translated
t((page.match(/cancelPending\(\)/g) || []).length >= 6 && page.includes("const cancelPending = () => { if (timer.current) { window.clearTimeout(timer.current); timer.current = null; setBusy(false); } };") && /const setRoom = \(patch: Partial<Room>\) => \{\s+cancelPending\(\);/.test(page), "any change cancels a plan that is still being made");
t(page.includes('const shown = (r: Room, f: "name" | "notes") => surveyStore.shown(r, f, t);') && page.includes("surveyStore.markTyped(r.id, f);") && page.includes('value={shown(room, "name")} onChange={e => typeIn(room, "name", e.target.value)}') && page.includes('value={shown(room, "notes")} onChange={e => typeIn(room, "notes", e.target.value)}') && !page.includes("value={t(room."), "what the user types is shown as typed, never translated (kept in the shared survey)");
t(read("app/v2/(owner)/more/page.tsx").includes('href="/v2/tools/scans"') && read("app/v2/(owner)/tools/scans/page.tsx").includes('href="/v2/tools/survey"'), "More › 3D Scans & Room Plans › Site survey");
t(!/href=/.test(read("app/v2/(owner)/tools/scans/page.tsx").split("Coming next")[1]), "the tools still to come are not links");
t(!read("lib/survey.ts").includes("v2"), "lib/survey.ts is not changed for the preview");

console.log(`v2 site survey: ${n} checks passed (current areas and limits, sample plan from exact areas, local photos only)`);
