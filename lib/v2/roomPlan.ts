// QuoteMaister 2.0 — room plan (inventory C06), demo. All geometry is the current app's own:
//   lib/outline.ts  — a finger stroke becomes walls at 90°, typed lengths are solved (RoomDraw);
//   lib/floorGeo.ts — rooms as polygons with H / V locks, wall lengths, the floor canvas (FloorDraft, moved there
//                     unchanged); lib/survey.ts — doors, windows, partitions, niches and the exact areas.
// This file only joins those pieces for the 2.0 screen, and plays "edit the plan in words" (api/plan-edit in the app,
// one paid AI request) with a small fixed demo parser: no AI, no network.
import { outlineStats, outlineToRect, solve, verts, type Edge } from "../outline";
import { r16, roomGeo, setEdgeLen, toPatch, type Geo, type P } from "../floorGeo";
import { DOOR, WINDOW, parseInches, type InnerWall, type Opening, type Part, type Room } from "../survey";
import { featureById } from "./aiUsage";
import { L } from "./i18n";

export const EDIT_FEATURE = featureById("plan-edit")!;
const num = (n: number) => String(Math.round(n * 1000) / 1000);     // as RoomDraw stores sizes
let seq = 0;
const uid = (p: string) => `${p}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Finger drawing → room patch, exactly as RoomDraw saves it (no 45° corners in the demo): solve the typed lengths,
 *  walk the walls, take the main rectangle and the cut corners. patch is null until the lengths close the shape. */
export function outlineFromDrawing(edges: Edge[], entered: (number | null)[]): { patch: Partial<Room> | null; errors: string[] } {
  const sol = solve(edges, entered);
  // not closed yet: either the walls do not meet (solve's own message) or some lengths are still missing
  if (!sol.ok) return { patch: null, errors: sol.errors.length ? sol.errors : ["incomplete"] };
  const lens = sol.lens as number[];
  const pts = verts(lens, edges);
  const { L: Ln, W, cuts, norm } = outlineToRect(pts, pts);
  const parts: Part[] = cuts.map(c => ({ id: uid("cut"), name: L("Cut-out from the drawing"), kind: "cut", length: num(r16(c.a)), depth: num(r16(c.d)), wall: c.wall }));
  return { patch: { length: num(r16(Ln)), width: num(r16(W)), parts, outline: { pts: norm.map(p => [r16(p[0]), r16(p[1])] as [number, number]) } }, errors: [] };
}
export const drawingStats = (edges: Edge[], lens: number[]) => outlineStats(verts(lens, edges));

/** The room's shape on the plan (outline if it matches length × width, else the rectangle), as the floor plan reads it. */
export const geoOf = (r: Room, pos: P = [0, 0]): Geo => roomGeo(r, pos);

/** Set wall i to a new length and return the room patch (outline, locks, length, width, floor position). */
/** Is the room's shape a plain axis-aligned rectangle (4 corners)? Then length × width says everything about it. */
export function isRectShape(g: Geo): boolean {
  if (g.pts.length !== 4) return false;
  return g.pts.every((p, i) => { const q = g.pts[(i + 1) % 4]!; return Math.abs(p[0] - q[0]) < 0.01 || Math.abs(p[1] - q[1]) < 0.01; });
}
/** Set wall i to a new length and return the room patch.
 *  A rectangle only changes length (walls A, C) or width (B, D) and drops any rectangular outline, so niches and
 *  cut-outs in `parts` keep counting in roomAreas (a matching outline would override them — Codex, PR #28).
 *  A drawn shape (more than 4 corners) uses the floor plan's setEdgeLen / toPatch, as FloorDraft does. */
export function wallLength(r: Room, i: number, inches: number): Partial<Room> {
  const g = roomGeo(r, r.floorPos ? [r.floorPos.x, r.floorPos.y] : [0, 0]);
  // a rectangle's wall i is a length wall when it runs along x, a width wall when it runs along y — decided by the
  // wall's own direction, never by its index, so an outline that starts with a vertical wall or runs counter-clockwise
  // changes the right size (Codex, PR #28 round 4)
  if (isRectShape(g)) return { ...(edgeSide(g, i) === "A" || edgeSide(g, i) === "C" ? { length: num(r16(inches)) } : { width: num(r16(inches)) }), outline: undefined, locks: undefined };
  return toPatch(setEdgeLen(g, i, inches));
}
/** Which side of the room wall i is on: A top, B right, C bottom, D left (the wall's own position, any drawing order).
 *  A wall that is not on the outer box (the inner walls of an L) gets "" . */
export function edgeSide(g: Geo, i: number): "A" | "B" | "C" | "D" | "" {
  const p = g.pts[i]!, q = g.pts[(i + 1) % g.pts.length]!;
  const xs = g.pts.map(v => v[0]), ys = g.pts.map(v => v[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), eq = (a: number, b: number) => Math.abs(a - b) < 0.01;
  if (eq(p[1], q[1])) return eq(p[1], y0) ? "A" : eq(p[1], y1) ? "C" : "";
  if (eq(p[0], q[0])) return eq(p[0], x1) ? "B" : eq(p[0], x0) ? "D" : "";
  return "";
}
/** Adding a niche: allowed on a rectangle (its rectangular outline, if any, is dropped so the niche counts); on a
 *  drawn shape the bay belongs in the outline itself, so the demo says so instead of adding a niche it would ignore. */
export function addNiche(r: Room, wall: string): { patch: Partial<Room> | null; said: string; vars?: Record<string, string> } {
  if (!isRectShape(roomGeo(r, [0, 0]))) return { patch: null, said: L("On a drawn shape, draw the niche as part of the outline.") };
  return { patch: { parts: [...(r.parts ?? []), niche(wall)], outline: undefined, locks: undefined }, said: L("Niche added on wall {wall}."), vars: { wall } };
}
/** Where wall A–D is on a room's shape: the longest edge lying on that side of the room's bounding box (top, right,
 *  bottom, left) — for a rectangle simply the wall; for a drawn shape the part of the outline on that side. */
export function sideSegment(g: Geo, wall: string): [number, number, number, number] {
  const xs = g.pts.map(p => p[0]), ys = g.pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const on = (p: P, q: P) => wall === "A" ? Math.abs(p[1] - y0) < 0.01 && Math.abs(q[1] - y0) < 0.01 : wall === "C" ? Math.abs(p[1] - y1) < 0.01 && Math.abs(q[1] - y1) < 0.01
    : wall === "B" ? Math.abs(p[0] - x1) < 0.01 && Math.abs(q[0] - x1) < 0.01 : Math.abs(p[0] - x0) < 0.01 && Math.abs(q[0] - x0) < 0.01;
  let best: [number, number, number, number] | null = null, bl = -1;
  g.pts.forEach((p, i) => { const q = g.pts[(i + 1) % g.pts.length]!; if (!on(p, q)) return; const l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > bl) { bl = l; best = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; } });
  if (best) return best;
  return wall === "A" ? [x0, y0, x1, y0] : wall === "C" ? [x0, y1, x1, y1] : wall === "B" ? [x1, y0, x1, y1] : [x0, y0, x0, y1];
}

/** Rooms without a place on the floor canvas are put in a row, 36" apart — as FloorDraft does. */
export function floorLayout(rooms: Room[]): Map<string, Geo> {
  let x = 0; const m = new Map<string, Geo>();
  for (const r of rooms) {
    const g = roomGeo(r, [x, 0]); m.set(r.id, g);
    const w = Math.max(...g.pts.map(p => p[0]));
    x = r.floorPos ? Math.max(x, r.floorPos.x + w + 36) : x + w + 36;
  }
  return m;
}
export const movedTo = (pos: P): Partial<Room> => ({ floorPos: { x: r16(pos[0]), y: r16(pos[1]) } });
/** Moving one room on the floor plan: the first move also fixes every other room's current place (rooms without a
 *  saved place are laid out in a row from the rooms before them), so moving one room never moves another (Codex,
 *  PR #28 round 5). Returns the patches for all rooms that change. */
export function moveOnFloor(rooms: Room[], id: string, pos: P): { id: string; patch: Partial<Room> }[] {
  const lay = floorLayout(rooms);
  const fix = rooms.filter(r => !r.floorPos && r.id !== id).map(r => ({ id: r.id, patch: movedTo(lay.get(r.id)!.pos) }));
  return [...fix, { id, patch: movedTo(pos) }];
}

export function door(wall: string): Opening { return { id: uid("op"), name: L("Door"), w: DOOR.w, h: DOOR.h, count: 1, wall, t: 0.5, swing: "in" }; }
export function windowOn(wall: string): Opening { return { id: uid("op"), name: L("Window"), w: WINDOW.w, h: WINDOW.h, count: 1, wall, t: 0.5 }; }
/** A partition at mid-length, 4½" thick (the current default thickness), running from a wall 60 % of the way across.
 *  It must lie inside the room: on a drawn shape the vertical line at mid-length is cut by the outline and the
 *  partition starts at the top of the longest inside stretch; if there is none, no partition (Codex, PR #28). */
export function partition(r: Room): InnerWall | null {
  const Ln = parseInches(r.length), W = parseInches(r.width);
  if (!Ln || !W) return null;
  const g = roomGeo(r, [0, 0]), xs = g.pts.map(p => p[0]);
  const x = r16((Math.min(...xs) + Math.max(...xs)) / 2);
  const span = insideAt(g.pts, x);
  if (!span) return null;
  return { id: uid("wall"), x1: x, y1: r16(span[0]), x2: x, y2: r16(span[0] + (span[1] - span[0]) * 0.6), th: 4.5 };
}
/** The longest stretch of the vertical line x that lies inside the polygon (even-odd rule), or null. */
export function insideAt(pts: P[], x: number): [number, number] | null {
  const ys: number[] = [];
  pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]!; const lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]);
    if (x > lo && x < hi) ys.push(a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])); });
  ys.sort((p, q) => p - q);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < ys.length; i += 2) { const s0 = ys[i]!, s1 = ys[i + 1]!; if (s1 - s0 > 1 && (!best || s1 - s0 > best[1] - best[0])) best = [s0, s1]; }
  return best;
}
/** A niche (an added bay) on a wall, 24" wide and 12" deep. */
export function niche(wall: string): Part { return { id: uid("niche"), name: L("Niche"), kind: "add", length: "24", depth: "12", wall, pos: "middle" }; }

// ---- edit in words (demo) ----
export type WordsResult = { patch: Partial<Room> | null; said: string; vars?: Record<string, string> };
const KW = {
  length: ["length", "long", "довжин", "długość", "dlugosc", "largo"],
  width: ["width", "wide", "ширин", "szerokość", "szerokosc", "ancho"],
  window: ["window", "вікн", "вікно", "okno", "okna", "ventana"],
  door: ["door", "двер", "drzwi", "puerta"],
  partition: ["partition", "перегород", "ściank", "scianka", "tabique"],
  niche: ["niche", "ніш", "nisz", "nicho"],
};
const has = (s: string, k: keyof typeof KW) => KW[k].some(w => s.includes(w));
/** A size in the text: 10', 10 ft, 9 feet 6, 114", 114 in, or a bare number of feet (≤ 40) / inches. */
const FT = String.raw`'|ft|feet|foot|фут\p{L}*|stóp|stopy|stopa|pies`;
const IN = String.raw`"|in|inch\p{L}*|дюйм\p{L}*|cal\p{L}*|pulgadas?`;
// a number, then a unit for it (feet or inches), then optionally a second number with its own unit
const SIZE = new RegExp(String.raw`(\d+(?:[.,]\d+)?)\s*(${FT}|${IN})?(?![\p{L}])\s*(?:(\d+(?:[.,]\d+)?)\s*(?:${IN})?(?![\p{L}]))?`, "u");
/** A size: 10', 10 ft, 9 feet 6, 9' 6", 114", 114 in, or a bare number — feet up to 40, inches above. The unit typed
 *  after a number decides; the 40 rule applies only when no unit was typed (Codex, PR #28: "width 24 in" is 24"). */
function sizeIn(s: string): number | null {
  const m = SIZE.exec(s.replace(/\s+x\s+/g, " "));
  if (!m) return null;
  const a = Number(m[1]!.replace(",", ".")), u = (m[2] || "").toLowerCase(), b = m[3] ? Number(m[3].replace(",", ".")) : 0;
  const isIn = u !== "" && new RegExp(`^(?:${IN})$`, "u").test(u), isFt = u !== "" && !isIn;
  const v = isIn ? a : isFt || m[3] ? a * 12 + b : a <= 40 ? a * 12 : a;
  return v > 0 && v < 1200 ? r16(v) : null;
}
// "\b" does not work next to Cyrillic or Polish letters without the u flag, so words are matched with \p{L}
const wallIn = (s: string) => (/(?:^|[^\p{L}])(?:wall|стін\p{L}*|ścian\p{L}*|pared)\s*([abcd])(?![\p{L}\d])/iu.exec(s)?.[1]?.toUpperCase()) || "A";

/** The demo's "edit in words": length, width, a door, a window, a partition, a niche. Anything else is not understood. */
/** One instruction: length, width, a door, a window, a partition, a niche. */
function oneEdit(r: Room, s: string): WordsResult {
  if (has(s, "window")) { const w = wallIn(s); return { patch: { openings: [...(r.openings ?? []), windowOn(w)] }, said: L("Window added on wall {wall}."), vars: { wall: w } }; }
  if (has(s, "door")) { const w = wallIn(s); return { patch: { openings: [...(r.openings ?? []), door(w)] }, said: L("Door added on wall {wall}."), vars: { wall: w } }; }
  if (has(s, "partition")) { const p = partition(r); return p ? { patch: { walls: [...(r.walls ?? []), p] }, said: L("Partition added.") } : { patch: null, said: parseInches(r.length) && parseInches(r.width) ? L("No place for a partition across the middle of this shape.") : L("Enter the length and width first.") }; }
  if (has(s, "niche")) return addNiche(r, wallIn(s));
  const key = has(s, "length") ? "length" : has(s, "width") ? "width" : null;
  if (key) {
    const v = sizeIn(s.replace(/^[^\d]*/, ""));
    if (v === null) return { patch: null, said: L("Say the size too, e.g. \"length 10 ft\".") };
    return { patch: { [key]: num(v), outline: undefined, locks: undefined }, said: key === "length" ? L("Length changed.") : L("Width changed.") };
  }
  return { patch: null, said: L("Not understood in the demo. Try length, width, door, window, partition or niche.") };
}
/** The demo's "edit in words". Several instructions may be joined with commas, ";" or "and" (in the four languages):
 *  all of them are applied together, in order — or, if one is not understood, none, and the text stays (Codex, PR #28). */
export function editInWords(r: Room, text: string): WordsResult & { msgs: { said: string; vars?: Record<string, string> }[] } {
  const s = text.toLowerCase().trim();
  if (!s) { const said = L("Type what to change, e.g. \"length 10 ft\" or \"add a window on wall B\"."); return { patch: null, said, msgs: [{ said }] }; }
  // a comma between digits is a decimal comma (2,5 ft — uk / pl / es), not a break between instructions (round 4)
  const parts = s.split(/\s*;\s*|(?<!\d)\s*,\s*|\s*,\s*(?!\d)|\s+(?:and|then|і|та|й|oraz|i|y|luego)\s+/u).map(x => x.trim()).filter(Boolean);
  let cur: Room = r, patch: Partial<Room> = {};
  const msgs: { said: string; vars?: Record<string, string> }[] = [];
  for (const part of parts) {
    const one = oneEdit(cur, part);
    if (!one.patch) return { patch: null, said: one.said, vars: one.vars, msgs: [{ said: one.said, vars: one.vars }] };
    patch = { ...patch, ...one.patch }; cur = { ...cur, ...one.patch };
    msgs.push({ said: one.said, vars: one.vars });
  }
  return { patch, said: msgs[0]!.said, vars: msgs[0]!.vars, msgs };
}
