// QuoteMaister Geometry Engine — a room's shape (owner, 12 December 2026).
// A room is length × width (walls A top, B right, C bottom, D left) or, when the owner drew it, an outline: corners in
// inches, (0,0) at the top-left, any number of walls. The outline counts only while its box still matches length ×
// width — the rule roomAreas and the floor plan have always used, kept so saved projects read the same.
// Walls have stable IDs: A–D on a rectangle, the outline's own ids on a drawn shape (ensureIds gives old outlines
// ids once). Pure: no storage, no network, no rounding.
import type { Room } from "../survey";
import { EPS, parseLength, same } from "./units";
import { wallIds } from "./model";

export type P = [number, number];
export type Side = "A" | "B" | "C" | "D";
export type Lock = "" | "H" | "V";
export type Wall = { id: string; index: number; a: P; b: P; side: Side | ""; length: number };
/** pts / walls: the room's walls (the outline, or the length × width rectangle with sides A–D).
 *  boundary: the floor the room really has — the outline, or the rectangle without its cut corners and with its niche
 *  bays, built exactly as the room sketch draws it. Partitions are checked and clipped against the boundary. */
export type Shape = { pts: P[]; locks: Lock[]; drawn: boolean; walls: Wall[]; box: { x0: number; y0: number; x1: number; y1: number }; boundary: P[] };

/** The tolerance (inches) within which a drawn outline still matches the room's length × width (as before). */
export const OUTLINE_MATCH = 0.2;

/** A wall is locked horizontal / vertical only when it really is (within 1/1000"): a wall drawn or scanned slightly
 *  off the axis stays free, so the engine never assumes a constraint the outline does not keep (Codex, PR #29). */
export const autoLock = (a: P, b: P): Lock => (same(a[1], b[1]) ? "H" : same(a[0], b[0]) ? "V" : "");
/** A stored lock the outline does not actually keep is not a constraint (it is treated as free). */
const lockHolds = (l: Lock, a: P, b: P) => !l || (l === "H" ? same(a[1], b[1]) : same(a[0], b[0]));
const boxOf = (pts: P[]) => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

/** Does the room's outline still describe it (4+ corners, box matching length × width)? */
export function outlineCounts(r: Room): boolean {
  const L = parseLength(r.length), W = parseLength(r.width), o = r.outline?.pts;
  if (!L || !W || !o || o.length < 4) return false;
  const b = boxOf(o as P[]);
  return Math.abs(b.x1 - b.x0 - L) < OUTLINE_MATCH && Math.abs(b.y1 - b.y0 - W) < OUTLINE_MATCH;
}

/** Which side of the box an edge lies on (its own position, whatever the drawing order); "" for an inner edge. */
export function sideOf(box: Shape["box"], p: P, q: P): Side | "" {
  if (same(p[1], q[1])) return same(p[1], box.y0) ? "A" : same(p[1], box.y1) ? "C" : "";
  if (same(p[0], q[0])) return same(p[0], box.x1) ? "B" : same(p[0], box.x0) ? "D" : "";
  return "";
}

/** The room's shape, or null when it has no usable length and width. Never changes the room. */
export function shapeOf(r: Room): Shape | null {
  const L = parseLength(r.length), W = parseLength(r.width);
  if (!L || !W) return null;
  const drawn = outlineCounts(r);
  const pts: P[] = drawn ? r.outline!.pts.map(p => [p[0], p[1]] as P) : [[0, 0], [L, 0], [L, W], [0, W]];
  const n = pts.length;
  const locks: Lock[] = drawn && r.locks && r.locks.length === n
    ? r.locks.map((x, i) => { const l = (x || "") as Lock; return lockHolds(l, pts[i]!, pts[(i + 1) % n]!) ? l : ""; })
    : pts.map((p, i) => autoLock(p, pts[(i + 1) % n]!));
  const box = boxOf(pts);
  const ids = drawn ? wallIds(r.outline!) : undefined;
  const walls: Wall[] = pts.map((a, i) => {
    const b = pts[(i + 1) % n]!, side = sideOf(box, a, b);
    const id = drawn ? ids![i]! : (side || `w${i}`);
    return { id, index: i, a, b, side, length: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
  return { pts, locks, drawn, walls, box, boundary: drawn ? pts : rectBoundary(r, L, W) };
}

const CORNER_KEYS = ["AB", "BC", "CD", "DA"], SIDE_KEYS = ["A", "B", "C", "D"];
// Where an element without a saved wall goes: the room sketch and the 3D view (RoomSketch, lib/roomGeom.ts) take it
// from the element's place in its list — doors / windows and niches A, B, C, D in turn, cut corners AB, BC, CD, DA —
// and a niche without a position sits at the end of its wall. The engine reads old data by the same rule, so what
// the plan shows is what the engine checks. (The survey's dropdowns and roomAreas' per-wall list assume wall A
// instead; that contradiction is recorded in docs/QM2-GEOMETRY-COMPAT.md and not copied here.)
export const openingWall = (o: { wall?: string }, i: number): string => o.wall || SIDE_KEYS[i % 4]!;
export const partWall = (p: { wall?: string; kind: string }, i: number): string => p.wall || (p.kind === "cut" ? CORNER_KEYS[i % 4]! : SIDE_KEYS[i % 4]!);
/** The cut corners and niche bays of a length × width room as the sketch reads them: the first cut on each corner
 *  (a along the corner's first wall, d along the second, each at most the wall less 1"), niches at start / middle /
 *  end of the free part of their wall and never longer than it. */
export function rectParts(r: Room, L: number, W: number) {
  const len = [L, W, L, W];
  const cut: ({ a: number; d: number } | undefined)[] = [undefined, undefined, undefined, undefined];
  for (const [i, p] of (r.parts ?? []).entries()) {
    if (p.kind !== "cut") continue;
    const k = CORNER_KEYS.indexOf(partWall(p, i)), a = parseLength(p.length), d = parseLength(p.depth);
    if (k < 0 || !a || !d || cut[k]) continue;
    cut[k] = { a: Math.min(a, len[k]! - 1), d: Math.min(d, len[(k + 1) % 4]! - 1) };
  }
  const free = (k: number) => { const s0 = cut[(k + 3) % 4]?.d ?? 0, e0 = cut[k]?.a ?? 0; return { s0, e0, free: len[k]! - s0 - e0 }; };
  const bays: { k: number; t: number; a: number; d: number }[] = [];
  for (const [i, p] of (r.parts ?? []).entries()) {
    if (p.kind !== "add") continue;
    const k = SIDE_KEYS.indexOf(partWall(p, i)), a0 = parseLength(p.length), d = parseLength(p.depth);
    if (k < 0 || !a0 || !d) continue;
    const f = free(k), a = Math.min(a0, f.free), pos = p.pos ?? "end";
    bays.push({ k, a, d, t: pos === "start" ? f.s0 : pos === "middle" ? f.s0 + (f.free - a) / 2 : len[k]! - f.e0 - a });
  }
  return { len, cut, bays, free };
}
function rectBoundary(r: Room, L: number, W: number): P[] {
  const { len, cut, bays, free } = rectParts(r, L, W);
  const corner: P[] = [[0, 0], [L, 0], [L, W], [0, W]], dir: P[] = [[1, 0], [0, 1], [-1, 0], [0, -1]], nrm: P[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const add = (p: P, d: P, t: number): P => [p[0] + d[0] * t, p[1] + d[1] * t];
  const pts: P[] = [];
  for (let k = 0; k < 4; k++) {
    const f = free(k);
    pts.push(add(corner[k]!, dir[k]!, f.s0));
    for (const b of bays.filter(x => x.k === k).sort((x, y) => x.t - y.t)) {
      const p1 = add(corner[k]!, dir[k]!, b.t);
      pts.push(p1, add(p1, nrm[k]!, b.d), add(add(p1, nrm[k]!, b.d), dir[k]!, b.a), add(p1, dir[k]!, b.a));
    }
    const endPt = add(corner[k]!, dir[k]!, len[k]! - f.e0); pts.push(endPt);
    const c = cut[k]; if (c) { const q = add(endPt, dir[(k + 1) % 4]!, c.d); pts.push(q, add(q, dir[k]!, c.a)); }
  }
  return simplify(pts);
}
/** Drop repeated corners and corners in the middle of a straight wall (a niche at a corner, a cut flush with a bay). */
export function simplify(pts: P[]): P[] {
  let out = pts.filter((p, i) => { const q = pts[(i + 1) % pts.length]!; return !(same(p[0], q[0], 1e-9) && same(p[1], q[1], 1e-9)); });
  for (let changed = true; changed && out.length > 3;) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length]!, b = out[i]!, c = out[(i + 1) % out.length]!;
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (Math.abs(cross) < 1e-9 && dot > 0) { out = out.filter((_, k) => k !== i); changed = true; break; }
    }
  }
  return out;
}

/** Is the shape a plain rectangle with sides along the axes (so length × width says everything about it)? */
export const isRect = (s: Shape) => s.pts.length === 4 && s.walls.every(w => w.side !== "");

/** Signed area (square inches), shoelace formula. Positive for clockwise corners in screen coordinates. */
export function signedArea(pts: P[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const u = pts[i]!, v = pts[(i + 1) % pts.length]!; s += u[0] * v[1] - v[0] * u[1]; }
  return s / 2;
}
export const polyArea = (pts: P[]) => Math.abs(signedArea(pts));
export function polyPerimeter(pts: P[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) { const u = pts[i]!, v = pts[(i + 1) % pts.length]!; s += Math.hypot(v[0] - u[0], v[1] - u[1]); }
  return s;
}

/** Distance from point p to segment a–b. */
function distToSeg(p: P, a: P, b: P): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
}
/** Do two walls that are not neighbours meet anywhere — crossing, overlapping, or touching at a corner? Any contact
 *  makes the outline pinch into lobes that the area formula and the inside test would read differently (Codex, #29). */
function touches(a: P, b: P, c: P, d: P): boolean {
  const o = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return distToSeg(a, c, d) <= EPS || distToSeg(b, c, d) <= EPS || distToSeg(c, a, b) <= EPS || distToSeg(d, a, b) <= EPS;
}
/** A usable outline: 4+ corners (a room has at least four walls; the area formulas and the floor plan read an outline
 *  only from four corners — Codex, PR #29), finite, no zero-length wall, no wall crossing another, a real area. */
export const MIN_CORNERS = 4;
export function validOutline(pts: P[]): string | null {
  if (pts.length < MIN_CORNERS) return "too-few-corners";
  if (pts.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return "not-a-number";
  const n = pts.length;
  for (let i = 0; i < n; i++) { const a = pts[i]!, b = pts[(i + 1) % n]!; if (Math.hypot(b[0] - a[0], b[1] - a[1]) < EPS) return "zero-wall"; }
  // a wall that doubles back along the previous one (a spike with no area)
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 1 + n) % n]!, b = pts[i]!, c = pts[(i + 1) % n]!;
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    if (Math.abs(ux * vy - uy * vx) <= EPS * Math.hypot(ux, uy) && ux * vx + uy * vy < 0) return "walls-cross";
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;   // neighbours share a corner
    if (touches(pts[i]!, pts[(i + 1) % n]!, pts[j]!, pts[(j + 1) % n]!)) return "walls-cross";
  }
  if (polyArea(pts) < 1) return "no-area";
  return null;
}

/** Is the point inside the polygon (even-odd)? Points on an edge count as inside. */
export function inside(pts: P[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
    if (Math.abs((xj - xi) * (y - yi) - (yj - yi) * (x - xi)) < 1e-6 && x >= Math.min(xi, xj) - 1e-6 && x <= Math.max(xi, xj) + 1e-6 && y >= Math.min(yi, yj) - 1e-6 && y <= Math.max(yi, yj) + 1e-6) return true;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The part of segment a→b inside the polygon: the inside stretch that holds the segment's middle, else the longest.
 *  Exact (no rounding). null when no part is inside. */
export function clipSegment(pts: P[], a: P, b: P): [P, P] | null {
  const ts = [0, 1], dx = b[0] - a[0], dy = b[1] - a[1];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!, ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) return;
    const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den, u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / den;
    if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  });
  ts.sort((x, y) => x - y);
  const runs: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i]!, t1 = ts[i + 1]!; if (t1 - t0 < 1e-12) continue;
    const m = (t0 + t1) / 2;
    if (inside(pts, a[0] + dx * m, a[1] + dy * m)) { const last = runs[runs.length - 1]; if (last && Math.abs(last[1] - t0) < 1e-12) last[1] = t1; else runs.push([t0, t1]); }
  }
  if (!runs.length) return null;
  const mid = runs.find(r => r[0] <= 0.5 && r[1] >= 0.5) ?? runs.reduce((x, y) => (y[1] - y[0] > x[1] - x[0] ? y : x));
  const at = (t: number): P => (t === 0 ? [a[0], a[1]] : t === 1 ? [b[0], b[1]] : [a[0] + dx * t, a[1] + dy * t]);
  return [at(mid[0]), at(mid[1])];
}

/** The longest stretch of the vertical line x inside the polygon (even-odd), or null. */
export function insideAt(pts: P[], x: number): [number, number] | null {
  const ys: number[] = [];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!, lo = Math.min(a[0], b[0]), hi = Math.max(a[0], b[0]);
    if (x > lo && x < hi) ys.push(a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]));
  });
  ys.sort((p, q) => p - q);
  let best: [number, number] | null = null;
  for (let i = 0; i + 1 < ys.length; i += 2) { const s0 = ys[i]!, s1 = ys[i + 1]!; if (s1 - s0 > 1 && (!best || s1 - s0 > best[1] - best[0])) best = [s0, s1]; }
  return best;
}

/** Where side A–D is on the shape: the longest wall lying on that side of the box. For a rectangle it is the wall
 *  itself; for a drawn shape the part of the outline on that side (the place doors and windows on that side go). */
export function sideSpan(s: Shape, side: string): { a: P; b: P; length: number; wallId: string } {
  let best: Wall | null = null;
  for (const w of s.walls) if (w.side === side && (!best || w.length > best.length)) best = w;
  if (best) return { a: best.a, b: best.b, length: best.length, wallId: best.id };
  const { x0, y0, x1, y1 } = s.box;
  const seg: [P, P] = side === "A" ? [[x0, y0], [x1, y0]] : side === "C" ? [[x0, y1], [x1, y1]] : side === "B" ? [[x1, y0], [x1, y1]] : [[x0, y0], [x0, y1]];
  return { a: seg[0], b: seg[1], length: Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]), wallId: side };
}

/** How much wall side A–D has for doors and windows: on a drawn room the outline's wall on that side; on a length ×
 *  width room the wall left between its cut corners (a cut corner takes part of the wall away — Codex, PR #29). */
export function openingSpan(s: Shape, r: Room, side: string): number {
  if (s.drawn) return sideSpan(s, side).length;
  const k = ["A", "B", "C", "D"].indexOf(side);
  if (k < 0) return sideSpan(s, side).length;
  return Math.max(0, rectParts(r, s.box.x1 - s.box.x0, s.box.y1 - s.box.y0).free(k).free);
}

/** Remove one element from a list whose elements may take their wall from their place in the list: every element
 *  after it that has no saved wall gets the wall it had, so removing one never moves another to a different wall. */
export function removeKeepingWalls<T extends { wall?: string }>(list: T[], at: number, wallOf: (x: T, i: number) => string): T[] {
  return list.filter((_, i) => i !== at).map((x, j) => (j >= at && !x.wall ? { ...x, wall: wallOf(x, j + 1) } : x));
}

export type OpeningSpot = { id: string; index: number; copy: number; start: number; end: number };
/** Where every door and window sits on its wall, placed exactly as the room sketch places them: an opening with a
 *  place t starts at t × (wall − width); the others (and further copies of a counted one) follow in order with equal
 *  gaps. The wall is the one doors and windows can use (openingSpan). Lengths along the wall from its start. */
export function openingLayout(s: Shape, r: Room): Map<string, { span: number; spots: OpeningSpot[] }> {
  const m = new Map<string, { span: number; spots: OpeningSpot[] }>();
  const list = (r.openings ?? []).map((o, index) => ({ o, index, side: openingWall(o, index), w: parseLength(o.w) ?? 0, n: Number.isInteger(o.count) && o.count >= 1 ? o.count : 1 }));
  for (const side of SIDE_KEYS) {
    const on = list.filter(x => x.side === side);
    if (!on.length) continue;
    const span = openingSpan(s, r, side), total = on.reduce((a, x) => a + x.w * x.n, 0);
    const gap = Math.max(0, (span - total) / (on.length + 1));
    let cur = gap; const spots: OpeningSpot[] = [];
    for (const x of on) for (let c = 0; c < x.n; c++) {
      const start = typeof x.o.t === "number" && c === 0 ? Math.max(0, Math.min(span - x.w, x.o.t * (span - x.w))) : cur;
      spots.push({ id: x.o.id, index: x.index, copy: c, start, end: start + x.w });
      cur = start + x.w + gap;
    }
    m.set(side, { span, spots });
  }
  return m;
}
/** The sides where two doors / windows overlap, or where they do not all fit. */
export function openingTrouble(s: Shape, r: Room): { overlap: Set<string>; tooLong: Set<string> } {
  const overlap = new Set<string>(), tooLong = new Set<string>();
  for (const [side, { span, spots }] of openingLayout(s, r)) {
    if (spots.reduce((a, x) => a + (x.end - x.start), 0) > span + 1e-9) tooLong.add(side);
    const sorted = [...spots].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) if (sorted[i]!.start < sorted[i - 1]!.end - 1e-9) { overlap.add(side); break; }
  }
  return { overlap, tooLong };
}

/** Shift the corners so the smallest x and y are 0; the shift is returned so the room's place on the floor moves with
 *  it (the floor plan's own rule). Exact. */
export function normalize(pts: P[]): { pts: P[]; dx: number; dy: number } {
  const { x0, y0 } = boxOf(pts);
  return { pts: pts.map(p => [p[0] - x0, p[1] - y0] as P), dx: x0, dy: y0 };
}
export { boxOf };
