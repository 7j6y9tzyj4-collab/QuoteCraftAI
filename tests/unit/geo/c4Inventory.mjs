// Stage C4 — inventory of the formulas in use that depend on geometry, and of every place that calls them
// (owner, 14 December 2026; requirement 1: issue #36). The test scans lib/, app/ and components/ (the engine itself,
// lib/geo/, excluded) and fails when a call is not listed here or a listed one is gone, so the list cannot go stale.
// Line numbers are read from the code when the report is generated. Test code only.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("../../../", import.meta.url).pathname;

export const FORMULAS = [
  { id: "F1", name: "measureRoom / measureRooms (the legacy engine)", file: "lib/geometry/measure.ts", def: /export function measureRoom\(/,
    computes: "floor / ceiling = L × W ± niches and cut corners, or the outline's shoelace; perimeter; walls gross = perimeter × H + the partitions' faces, free ends and low tops (inner walls); walls net = gross − Σ openings (≥ 0); volume = floor × H; walls A–D of the L × W rectangle",
    engine: "grossFloor / grossCeiling / perimeter (C1); totals.wallsGross and walls[] (C2); partitionSurfaces (C3b.2); exposed.* and volume.* (C3c)" },
  { id: "F2", name: "roomAreas, surveyToPrompt", file: "lib/survey.ts", def: /export function roomAreas\(/,
    computes: "F1 rounded to 0.1 sq ft (parse to 1/10 000\"); surveyToPrompt writes F2's floor, walls (net, with partitions), ceiling and perimeter into the calculator / AI text",
    engine: "the same quantities, with status" },
  { id: "F3", name: "areasOf and the v2 survey summaries", file: "lib/v2/survey.ts", def: /export const areasOf/, computes: "F2 for the v2 screens", engine: "as F2" },
  { id: "F4", name: "room plan → AI", file: "app/api/room-plan/route.ts", def: /wallsByWall/, computes: "sends F2's areas (floor, walls, ceiling, perimeter, wallsByWall) to the model, which derives task quantities from them", engine: "status-aware quantities (contract in docs/QM2-GEO-C4-REPORT.md)" },
  { id: "F5", name: "calculateBathroomAreas / applyBathroomMeasurements", file: "lib/bathroomGeometry.ts", def: /export function calculateBathroomAreas\(/,
    computes: "from free text: shower walls = (side + 2 × depth) × H (two walls: side + depth), pan, floor total and outside the pan, paint = 2(L + W)H − shower walls − 20 + ceiling; depth 30\" when not said; every output rounded to 0.01",
    engine: "floor / ceiling / walls gross; no shower zone (fixtures not modelled)" },
  { id: "F6", name: "calculateRoomAreas / applyCalcMeasurements (calculator)", file: "app/api/parse-calculator-estimate/route.ts", def: /function calculateRoomAreas\(/,
    computes: "from free text: walls net = 2(L + W)H − (first door group) − (first window group), ceiling = L × W; sets paint_walls_sqft / paint_ceiling_sqft",
    engine: "exposed.wallsTotal, grossCeiling" },
  { id: "F7", name: "calculateRoomAreas / applyVerifiedMeasurements (estimates)", file: "app/api/parse-estimate/route.ts", def: /function calculateRoomAreas\(/,
    computes: "as F6, with two height patterns instead of three", engine: "as F6" },
  { id: "F8", name: "recipePacks / recipeCost / buildShoppingList; paint_room_floor_sqft", file: "lib/materials.ts", def: /export function recipePacks\(/,
    computes: "packs per task unit (sq ft / lin ft / each) with waste in the recipe (paint: sq ft × coats / coverage × 1.1; tile × 1.1–1.12); the shopping list rounds every product up to whole packs; paint_room_floor_sqft assumes walls = floor × 384 / 144",
    engine: "none: consumes quantities (in sq ft) — never geometry itself" },
  { id: "F9", name: "plan, fit and sketch tools", file: "lib/v2/roomPlan.ts", def: /roomAreas/, computes: "outline, parts and partitions edited on screen; they feed F1 / F2", engine: "the canonical room (Stage A / B)" },
];

// every call (code, comments stripped) of a geometry formula outside the engine
export const SYMBOLS = ["roomAreas", "areasOf", "surveyToPrompt", "measureRooms", "measureRoom", "calculateBathroomAreas", "applyBathroomMeasurements", "calculateRoomAreas", "applyCalcMeasurements", "applyVerifiedMeasurements", "recipePacks", "recipeCost", "buildShoppingList", "paint_room_floor_sqft", "wallsByWall"];
export const CALL_SITES = [
  { file: "lib/geometry/measure.ts", symbols: ["measureRoom", "measureRooms", "wallsByWall"], formula: "F1", role: "definition" },
  { file: "lib/survey.ts", symbols: ["measureRoom", "roomAreas", "surveyToPrompt", "wallsByWall"], formula: "F2", role: "definition; surveyToPrompt → calculator and AI text" },
  { file: "lib/v2/survey.ts", symbols: ["roomAreas", "areasOf"], formula: "F3", role: "v2 survey summaries" },
  { file: "app/api/room-plan/route.ts", symbols: ["wallsByWall"], formula: "F4", role: "AI prompt: per-wall areas" },
  { file: "components/SurveyEditor.tsx", symbols: ["roomAreas"], formula: "F2 / F4", role: "survey screen; sends roomAreas to /api/room-plan" },
  { file: "components/RoomSketch.tsx", symbols: ["roomAreas"], formula: "F2", role: "sketch: areas shown" },
  { file: "components/FloorDraft.tsx", symbols: ["roomAreas"], formula: "F2", role: "floor plan: areas of the selected room" },
  { file: "app/v2/(owner)/tools/plan/page.tsx", symbols: ["roomAreas"], formula: "F2", role: "v2 plan: areas and survey total floor" },
  { file: "app/v2/(owner)/tools/survey/page.tsx", symbols: ["areasOf"], formula: "F3", role: "v2 survey screen" },
  { file: "app/v2/(owner)/estimates/new/page.tsx", symbols: ["surveyToPrompt"], formula: "F2", role: "v2 estimate from the survey text" },
  { file: "components/QuoteCraftApp.tsx", symbols: ["surveyToPrompt", "buildShoppingList"], formula: "F2 / F8", role: "survey → calculator text; shopping list" },
  { file: "lib/bathroomGeometry.ts", symbols: ["calculateBathroomAreas", "applyBathroomMeasurements"], formula: "F5", role: "definition" },
  { file: "app/api/parse-calculator-estimate/route.ts", symbols: ["calculateBathroomAreas", "applyBathroomMeasurements", "calculateRoomAreas", "applyCalcMeasurements", "paint_room_floor_sqft"], formula: "F5 / F6", role: "calculator route: bathroom and room paint quantities" },
  { file: "app/api/parse-estimate/route.ts", symbols: ["applyBathroomMeasurements", "calculateRoomAreas", "applyVerifiedMeasurements"], formula: "F5 / F7", role: "estimates route" },
  { file: "lib/materials.ts", symbols: ["recipePacks", "recipeCost", "paint_room_floor_sqft"], formula: "F8", role: "definition" },
  { file: "lib/shoppingList.ts", symbols: ["recipePacks", "buildShoppingList"], formula: "F8", role: "shopping list (pack rounding)" },
  { file: "lib/catalog.ts", symbols: ["recipeCost", "paint_room_floor_sqft"], formula: "F8", role: "catalog: material cost per unit" },
];

const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, p) => p + " ".repeat(m.length - p.length));
function* files(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e), s = statSync(p);
    if (s.isDirectory()) { if (!["node_modules", ".next", "geo"].includes(e) || (e === "geo" && !p.endsWith("lib/geo"))) yield* files(p); }
    else if (/\.(ts|tsx)$/.test(e)) yield p;
  }
}
/** Every occurrence of a geometry formula symbol in code (not comments), outside lib/geo. */
export function scan() {
  const out = [];
  for (const top of ["lib", "app", "components"]) for (const f of files(join(ROOT, top))) {
    const rel = relative(ROOT, f);
    if (rel.startsWith("lib/geo/")) continue;
    const lines = stripComments(readFileSync(f, "utf8")).split("\n");
    lines.forEach((ln, i) => { for (const s of SYMBOLS) if (new RegExp(`\\b${s}\\b`).test(ln)) out.push({ file: rel, line: i + 1, symbol: s }); });
  }
  return out;
}
/** Listed vs found: calls not listed, and listed calls no longer in the code. */
export function inventoryGaps(found = scan()) {
  const listed = new Set(CALL_SITES.flatMap(c => c.symbols.map(s => `${c.file}|${s}`)));
  const seen = new Set(found.map(o => `${o.file}|${o.symbol}`));
  return { unlisted: [...seen].filter(k => !listed.has(k)), stale: [...listed].filter(k => !seen.has(k)) };
}
export function definitionLine(F) {
  const lines = readFileSync(join(ROOT, F.file), "utf8").split("\n");
  const i = lines.findIndex(l => F.def.test(l));
  return i < 0 ? null : i + 1;
}
