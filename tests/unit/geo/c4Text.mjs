// Stage C4 — the free-text geometry formulas in use (F5 bathroom, F6 / F7 room paint) against the Geometry Engine
// (owner, 14 December 2026; decision Q3: issue #36). Test code only.
//
// Q3: a text formula is compared only where the text holds every parameter it needs. Each generated text comes from
// known numbers and says what flaw of the formula it exercises (`flaw`), so:
//   - the formula's output is first checked against its own documented formula on the known numbers — a mismatch is
//     `legacy-error` only when the text declares that flaw; an undeclared mismatch is `unexplained` (a failure). An
//     incomplete text therefore never hides a formula error under `semantics`;
//   - then the like-for-like quantities are compared with the engine on the same room drawn as a canonical room.
// F6 / F7 are private functions of two API routes: their source is read and run as is (transpiled, not edited), so
// nothing under app/ changes. If either function is renamed or moved, the extraction fails the test.
import { readFileSync } from "node:fs";
import ts from "typescript";
import { calculateBathroomAreas } from "../../../lib/bathroomGeometry.ts";
import { measureRoom as measureNew } from "../../../lib/geo/measure/index.ts";
import { TOL } from "./c4Compare.mjs";

/** The route's calculateRoomAreas, with the helpers it uses, run from the route's own source text. */
export function routeFormula(file, from = "const INCH_UNIT_RE", to = /\nfunction apply\w+Measurements\(/) {
  const src = readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8");
  const a = src.indexOf(from), b = src.search(to);
  if (a < 0 || b < 0 || b < a || !src.slice(a, b).includes("function calculateRoomAreas(")) throw new Error(`${file}: calculateRoomAreas not found where C4 expects it`);
  const js = ts.transpileModule(src.slice(a, b), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return { fn: new Function(`${js}\nreturn calculateRoomAreas;`)(), line: src.slice(0, src.indexOf("function calculateRoomAreas(")).split("\n").length };
}

// a rectangle L × W × H (inches) with its doors and windows on walls A–D, as a canonical room
export function rectGeo(L, W, H, openings = []) {
  const pts = [[0, 0], [L, 0], [L, W], [0, W]], ids = ["A", "B", "C", "D"];
  return { version: 2, height: H, walls: pts.map((p, i) => ({ id: ids[i], a: { x: p[0], y: p[1] }, b: { x: pts[(i + 1) % 4][0], y: pts[(i + 1) % 4][1] } })), openings, partitions: [] };
}
function placed(L, W, items) {
  const at = { A: 6, B: 6, C: 6, D: 6 }, out = [];
  for (const it of items) for (let c = 0; c < it.count; c++) {
    const wall = it.wall ?? "A"; out.push({ id: `${it.kind}${out.length}`, kind: it.kind, wallId: wall, offset: at[wall], width: it.w, height: it.h, sill: it.kind === "window" ? 30 : 0 });
    at[wall] += it.w + 6;
  }
  return out;
}

// ---- F6 / F7: room paint texts --------------------------------------------------------------------------------------
// numbers in the unit the text uses; `in` true when the sizes are inches
export const ROOM_TEXTS = [
  { id: "t1", text: "Paint room 12x10 ft, ceiling 8 ft, 1 door 3x7, 2 windows 3x4", u: "ft", L: 12, W: 10, H: 8, doors: { count: 1, w: 3, h: 7 }, windows: { count: 2, w: 3, h: 4 }, flaw: null },
  { id: "t2", text: "Paint bedroom 144 x 120 inches, height 96 inches, 1 door 32x80, 1 window 36x48", u: "in", L: 144, W: 120, H: 96, doors: { count: 1, w: 32, h: 80 }, windows: { count: 1, w: 36, h: 48 }, flaw: null },
  { id: "t3", text: "Покрасити кімнату 14 на 11 фут, висота 9 фут, 2 двері 3 на 7", u: "ft", L: 14, W: 11, H: 9, doors: { count: 2, w: 3, h: 7 }, windows: null, flaw: null, flawBy: { F7: "cyrillic-height" } },
  { id: "t4", text: "Paint room 12x10 ft, ceiling 8 ft, 1 door 3x7 and 1 door 2.5x7", u: "ft", L: 12, W: 10, H: 8, doors: { count: 1, w: 3, h: 7 }, doors2: { count: 1, w: 2.5, h: 7 }, windows: null, flaw: "second-group" },
  { id: "t5", text: "Paint room 12x10 ft, ceiling 8 ft, door 3x7", u: "ft", L: 12, W: 10, H: 8, doors: { count: 1, w: 3, h: 7 }, windows: null, flaw: "no-count" },
  { id: "t6", text: "Paint room 12x10 ft, ceiling 8 ft, 1 door 32x80 inches", u: "ft", L: 12, W: 10, H: 8, doors: { count: 1, w: 32 / 12, h: 80 / 12 }, windows: null, flaw: "mixed-units" },
  { id: "t7", text: "Paint room 12x10 ft, 1 door 3x7", u: "ft", L: 12, W: 10, H: null, doors: { count: 1, w: 3, h: 7 }, windows: null, flaw: "no-height" },
  { id: "t8", text: "Paint walls 12x10 ft, ceiling 8 ft, without ceiling", u: "ft", L: 12, W: 10, H: 8, doors: null, windows: null, flaw: null, excludesCeiling: true },
];
export const FLAWS = {
  "second-group": "only the first group of doors (or windows) in the text is read; a second one is left out",
  "no-count": "a door or window written without a count (\"door 3x7\") is not read",
  "mixed-units": "the text mixes ft and inches: every number is read as ft (an 32x80-inch door becomes 32 × 80 ft)",
  "no-height": "the text has no height: the formula gives nothing (no default)",
  "no-depth": "the text has no shower depth: the formula assumes 30 inches",
  "mixed-units-height": "the text mixes ft and inches: a height in inches is read as ft",
  "cyrillic-height": "a Ukrainian height word («висота 9 фут») is not read: the estimates route's two height patterns use \\w, which does not match Cyrillic letters (the calculator route has a third pattern that does) — the formula gives nothing",
};

/** The F6 / F7 records for one text. */
export function compareRoomText(name, fn, T) {
  T = { ...T, flaw: T.flawBy?.[name.slice(0, 2)] ?? T.flaw };
  const got = fn(T.text), recs = [];
  const k = T.u === "in" ? 144 : 1;                                    // sq ft per (text unit)²
  const toSqin = x => x * (T.u === "in" ? 1 : 144);
  const r = (q, o, n, unit, parts) => recs.push({ formula: name, text: T.id, q, unit, old: o, new: n, parts, cls: parts.length ? [...new Set(parts.map(p => p.cls))].join("+") : "agree" });
  if (T.flaw === "no-height") { r("all", got, null, "sqft", [{ cause: FLAWS["no-height"], cls: got === null ? "missing-parameter" : "unexplained", amount: null }]); return recs; }
  if (T.flaw === "cyrillic-height") { r("all", got, null, "sqft", [{ cause: FLAWS[T.flaw], cls: got === null ? "legacy-error" : "unexplained", amount: null }]); return recs; }
  if (!got) { r("all", null, null, "sqft", [{ cause: "formula returned nothing for a complete text", cls: "unexplained", amount: null }]); return recs; }
  // 1. its own formula on the known numbers (sq ft)
  const L = T.L / (T.u === "in" ? 12 : 1), W = T.W / (T.u === "in" ? 12 : 1), H = T.H / (T.u === "in" ? 12 : 1);
  const grp = g => (g ? g.count * (g.w / (T.u === "in" ? 12 : 1)) * (g.h / (T.u === "in" ? 12 : 1)) : 0);
  const gross = 2 * (L + W) * H, ceiling = L * W, openings = grp(T.doors) + grp(T.doors2) + grp(T.windows), net = Math.max(0, gross - openings);
  const own = [];
  const dNet = got.wallNet - net, dCeil = got.ceiling - ceiling;
  if (Math.abs(dNet) > 1e-9 * Math.max(1, net)) own.push(T.flaw && T.flaw !== "no-height" ? { cause: FLAWS[T.flaw], cls: "legacy-error", amount: dNet } : { cause: "net walls differ from the formula on the known numbers", cls: "unexplained", amount: dNet });
  if (Math.abs(dCeil) > 1e-9 * Math.max(1, ceiling)) own.push({ cause: "ceiling differs from L × W", cls: "unexplained", amount: dCeil });
  if (!!T.excludesCeiling !== got.excludesCeiling) own.push({ cause: "the 'without ceiling' flag was not read", cls: "unexplained", amount: null });
  if (T.flaw && !["no-height"].includes(T.flaw) && !own.length) own.push({ cause: `the declared flaw (${T.flaw}) did not show: the generated text is wrong`, cls: "unexplained", amount: null });
  r("net walls (own formula, known numbers)", got.wallNet, net, "sqft", own);
  // 2. against the engine on the same room (inches)
  const inch = x => x * (T.u === "in" ? 1 : 12);
  const items = [T.doors && { kind: "door", ...T.doors, w: inch(T.doors.w), h: inch(T.doors.h) }, T.doors2 && { kind: "door", ...T.doors2, w: inch(T.doors2.w), h: inch(T.doors2.h), wall: "B" }, T.windows && { kind: "window", ...T.windows, w: inch(T.windows.w), h: inch(T.windows.h), wall: "C" }].filter(Boolean);
  const m = measureNew({ geo: rectGeo(inch(T.L), inch(T.W), inch(T.H), placed(inch(T.L), inch(T.W), items)) });
  const exposedSqft = m.exposed.wallsTotal.value / 144, ceilSqft = m.grossCeiling.value / 144;
  const ep = [];
  const dE = got.wallNet - exposedSqft;
  if (Math.abs(dE) > TOL.sqin / 144) ep.push(T.flaw ? { cause: FLAWS[T.flaw], cls: "legacy-error", amount: dE } : { cause: "net walls differ from the engine's exposed walls", cls: "unexplained", amount: dE });
  r("net walls vs engine exposed walls", got.wallNet, exposedSqft, "sqft", ep);
  r("ceiling vs engine gross ceiling", got.ceiling, ceilSqft, "sqft", Math.abs(got.ceiling - ceilSqft) > TOL.sqin / 144 ? [{ cause: "ceiling differs", cls: "unexplained", amount: got.ceiling - ceilSqft }] : []);
  if (got.wallGross !== undefined) {                                   // F7 returns its gross too
    const dG = got.wallGross - m.totals.wallsGross.value / 144;
    r("gross walls vs engine walls gross", got.wallGross, m.totals.wallsGross.value / 144, "sqft", Math.abs(dG) > TOL.sqin / 144 ? [{ cause: "gross walls differ", cls: "unexplained", amount: dG }] : []);
  }
  void k; void toSqin;
  return recs;
}

// ---- F5: bathroom texts ---------------------------------------------------------------------------------------------
export const BATH_TEXTS = [
  { id: "b1", text: "Bathroom 96x60 inches, ceiling 96 inches, shower 60x30 inches, tile shower walls", u: "in", L: 96, W: 60, H: 96, sw: 60, d: 30, two: false, flaw: null },
  { id: "b2", text: "Bathroom remodel 10x8 ft, ceiling 8 ft, shower depth 3 ft", u: "ft", L: 10, W: 8, H: 8, sw: 8, d: 3, two: false, flaw: null },
  { id: "b3", text: "Bathroom 9x7 ft, height 8 ft, shower 4x3 ft, 2 shower walls with glass", u: "ft", L: 9, W: 7, H: 8, sw: 4, d: 3, two: true, flaw: null },
  { id: "b4", text: "Ванна кімната 100 на 64 дюйми, висота 94 дюйми, плитка в душі", u: "in", L: 100, W: 64, H: 94, sw: 64, d: 36, dText: null, two: false, flaw: "no-depth" },
  { id: "b5", text: "Bathroom 8x5 ft, ceiling 96 inches, shower depth 2.5 ft", u: "ft", L: 8, W: 5, H: 8, sw: 5, d: 2.5, two: false, flaw: "mixed-units-height" },
];
export function compareBathText(T) {
  const got = calculateBathroomAreas(T.text), recs = [];
  const r = (q, o, n, parts) => recs.push({ formula: "F5 calculateBathroomAreas", text: T.id, q, unit: "sqft", old: o, new: n, parts, cls: parts.length ? [...new Set(parts.map(p => p.cls))].join("+") : "agree" });
  if (!got) { r("all", null, null, [{ cause: "formula returned nothing for a complete text", cls: "unexplained", amount: null }]); return recs; }
  const f = T.u === "in" ? 12 : 1, L = T.L / f, W = T.W / f, H = T.H / f, sw = T.sw / f;
  const dUsed = T.flaw === "no-depth" ? 30 / 12 : T.d / f;              // what the formula is documented to use
  const own = {
    showerWalls: (T.two ? sw + dUsed : sw + 2 * dUsed) * H, pan: sw * dUsed, floorTotal: L * W, floorOutside: Math.max(0, L * W - sw * dUsed),
    paintArea: Math.max(0, 2 * (L + W) * H - (T.two ? sw + dUsed : sw + 2 * dUsed) * H - 20) + L * W, ceiling: L * W,
  };
  for (const [q, v] of Object.entries(own)) {
    const d = got[q] - v, parts = [];
    if (Math.abs(d) > 0.005 + 1e-9) parts.push(T.flaw === "mixed-units-height" ? { cause: FLAWS[T.flaw], cls: "legacy-error", amount: d } : { cause: `${q} differs from the formula on the known numbers`, cls: "unexplained", amount: d });
    else if (Math.abs(d) > 1e-9) parts.push({ cause: "rounded to 0.01 sq ft", cls: "numeric", amount: d });
    r(`${q} (own formula, known numbers)`, got[q], v, parts);
  }
  if (T.flaw === "mixed-units-height" && Math.abs(got.showerWalls - own.showerWalls) <= 0.01) r("declared flaw", null, null, [{ cause: "the declared flaw did not show", cls: "unexplained", amount: null }]);
  if (T.flaw === "no-depth") r("shower depth", 30, T.d, [{ cause: FLAWS["no-depth"], cls: "missing-parameter", amount: null }]);
  // the engine on the same room (true depth, one 32 × 80 door): floor, ceiling, walls gross; the paint area by its parts
  const Li = T.L * (T.u === "in" ? 1 : 12), Wi = T.W * (T.u === "in" ? 1 : 12), Hi = T.H * (T.u === "in" ? 1 : 12);
  const m = measureNew({ geo: rectGeo(Li, Wi, Hi, [{ id: "d", kind: "door", wallId: "A", offset: 6, width: 32, height: 80, sill: 0 }]) });
  const gF = m.grossFloor.value / 144, gC = m.grossCeiling.value / 144, ex = m.exposed.wallsTotal.value / 144;
  const cmp = (q, o, n, extra = []) => { const d = o - n; const p = [...extra]; const rest = d - p.reduce((t, x) => t + (x.amount ?? 0), 0); if (Math.abs(rest) > 0.015 + 1e-9) p.push(T.flaw === "mixed-units-height" ? { cause: FLAWS[T.flaw], cls: "legacy-error", amount: rest } : { cause: "differs from the engine", cls: "unexplained", amount: rest }); else if (Math.abs(rest) > 1e-9) p.push({ cause: "rounded to 0.01 sq ft (each F5 output is rounded; a sum of three may move by 0.015)", cls: "numeric", amount: rest }); r(q, o, n, p); };
  cmp("floor total vs engine gross floor", got.floorTotal, gF);
  cmp("ceiling vs engine gross ceiling", got.ceiling, gC);
  // paint: F5 = 2(L+W)H − shower walls − 20 + ceiling. The engine has no shower zone (a missing quantity): F5's own
  // shower walls are taken off the engine's exposed walls, so what is compared is the door allowance and the rounding.
  const engineSide = Math.max(0, ex - got.showerWalls) + gC;
  const doorSem = { cause: "a fixed 20 sq ft door allowance instead of the drawn doors and windows", cls: "semantics", amount: -(20 - (32 * 80) / 144) };
  cmp("paint area vs engine (exposed walls − F5 shower walls + ceiling)", got.paintArea, engineSide, [doorSem]);
  recs.push({ formula: "F5 calculateBathroomAreas", text: T.id, q: "shower walls / pan / floor outside the pan", unit: "sqft", old: got.showerWalls, new: null, cls: "no-counterpart", parts: [{ cause: "the engine has no shower zone, tub or pan: these quantities need fixtures in the model (missing quantity)", cls: "no-counterpart", amount: null }] });
  return recs;
}
