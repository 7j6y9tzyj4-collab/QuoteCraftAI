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
export function wallLength(r: Room, i: number, inches: number): Partial<Room> {
  const g = roomGeo(r, r.floorPos ? [r.floorPos.x, r.floorPos.y] : [0, 0]);
  return toPatch(setEdgeLen(g, i, inches));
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

export function door(wall: string): Opening { return { id: uid("op"), name: L("Door"), w: DOOR.w, h: DOOR.h, count: 1, wall, t: 0.5, swing: "in" }; }
export function windowOn(wall: string): Opening { return { id: uid("op"), name: L("Window"), w: WINDOW.w, h: WINDOW.h, count: 1, wall, t: 0.5 }; }
/** A partition across the room at mid-length, 4½" thick (the current default thickness). */
export function partition(r: Room): InnerWall | null {
  const Ln = parseInches(r.length), W = parseInches(r.width);
  if (!Ln || !W) return null;
  const x = r16(Ln / 2);
  return { id: uid("wall"), x1: x, y1: 0, x2: x, y2: r16(W * 0.6), th: 4.5 };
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
function sizeIn(s: string): number | null {
  const m = /(\d+(?:[.,]\d+)?)\s*(?:'|ft|feet|фут\p{L}*|stóp|stopy|pies)?\s*(?:(\d+(?:[.,]\d+)?)\s*(?:"|in|inch\p{L}*|дюйм\p{L}*|cal\p{L}*|pulgadas?)?)?/u.exec(s.replace(/\s+x\s+/g, " "));
  if (!m) return null;
  const a = Number(m[1]!.replace(",", ".")), b = m[2] ? Number(m[2].replace(",", ".")) : 0;
  const feet = /'|ft|feet|фут|stóp|stopy|pies/.test(m[0]) || (!/"|in\b|inch|дюйм|cal|pulgad/.test(m[0]) && a <= 40);
  const v = feet ? a * 12 + b : a;
  return v > 0 && v < 1200 ? r16(v) : null;
}
// "\b" does not work next to Cyrillic or Polish letters without the u flag, so words are matched with \p{L}
const wallIn = (s: string) => (/(?:^|[^\p{L}])(?:wall|стін\p{L}*|ścian\p{L}*|pared)\s*([abcd])(?![\p{L}\d])/iu.exec(s)?.[1]?.toUpperCase()) || "A";

/** The demo's "edit in words": length, width, a door, a window, a partition, a niche. Anything else is not understood. */
export function editInWords(r: Room, text: string): WordsResult {
  const s = text.toLowerCase().trim();
  if (!s) return { patch: null, said: L("Type what to change, e.g. \"length 10 ft\" or \"add a window on wall B\".") };
  if (has(s, "window")) { const w = wallIn(s); return { patch: { openings: [...(r.openings ?? []), windowOn(w)] }, said: L("Window added on wall {wall}."), vars: { wall: w } }; }
  if (has(s, "door")) { const w = wallIn(s); return { patch: { openings: [...(r.openings ?? []), door(w)] }, said: L("Door added on wall {wall}."), vars: { wall: w } }; }
  if (has(s, "partition")) { const p = partition(r); return p ? { patch: { walls: [...(r.walls ?? []), p] }, said: L("Partition added.") } : { patch: null, said: L("Enter the length and width first.") }; }
  if (has(s, "niche")) { const w = wallIn(s); return { patch: { parts: [...(r.parts ?? []), niche(w)] }, said: L("Niche added on wall {wall}."), vars: { wall: w } }; }
  const key = has(s, "length") ? "length" : has(s, "width") ? "width" : null;
  if (key) {
    const v = sizeIn(s.replace(/^[^\d]*/, ""));
    if (v === null) return { patch: null, said: L("Say the size too, e.g. \"length 10 ft\".") };
    return { patch: { [key]: num(v), outline: undefined, locks: undefined }, said: key === "length" ? L("Length changed.") : L("Width changed.") };
  }
  return { patch: null, said: L("Not understood in the demo. Try length, width, door, window, partition or niche.") };
}
