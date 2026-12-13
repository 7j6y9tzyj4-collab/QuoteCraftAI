// QuoteMaister Geometry Engine v2 — wall loop geometry (Stage A). Pure: no storage, no network, no randomness.
// Vectors, the validity of a closed loop, and the two wall edits with H / V locks: a locked wall stays horizontal or
// vertical, so moving one corner moves the following corners along until a free wall takes up the change (the floor
// plan's rule, re-implemented here on stored walls).
import type { Lock, P, Wall } from "./types";

export const TOL = 1e-6;                       // inches: two points closer than this are the same point
export const sub = (a: P, b: P): P => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: P, b: P): P => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: P, k: number): P => ({ x: a.x * k, y: a.y * k });
export const dot = (a: P, b: P) => a.x * b.x + a.y * b.y;
export const cross = (a: P, b: P) => a.x * b.y - a.y * b.x;
export const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
export const samePoint = (a: P, b: P, tol = TOL) => dist(a, b) <= tol;
export const wallLength = (w: { a: P; b: P }) => dist(w.a, w.b);
export const unit = (w: { a: P; b: P }): P => { const l = wallLength(w); return l > 0 ? mul(sub(w.b, w.a), 1 / l) : { x: 1, y: 0 }; };
export const at = (w: { a: P; b: P }, d: number): P => add(w.a, mul(unit(w), d));
/** a point of the room in the floor plan's frame */
export const toFloor = (p: P, floorPos: { x: number; y: number }): P => ({ x: p.x + floorPos.x, y: p.y + floorPos.y });
const finite = (p: P) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

/** Is the wall exactly horizontal (H) or vertical (V)? */
export const lockOf = (a: P, b: P): Lock | undefined => (Math.abs(a.y - b.y) <= TOL ? "H" : Math.abs(a.x - b.x) <= TOL ? "V" : undefined);
export const lockHolds = (w: Wall) => !w.lock || (w.lock === "H" ? Math.abs(w.a.y - w.b.y) <= TOL : Math.abs(w.a.x - w.b.x) <= TOL);

export function signedArea(pts: P[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += cross(pts[i]!, pts[(i + 1) % pts.length]!);
  return s / 2;
}
export const corners = (walls: Wall[]) => walls.map(w => w.a);

function distToSeg(p: P, a: P, b: P): number {
  const d = sub(b, a), l2 = dot(d, d), t = l2 ? Math.max(0, Math.min(1, dot(sub(p, a), d) / l2)) : 0;
  return dist(p, add(a, mul(d, t)));
}
/** Do two walls meet anywhere (cross, overlap or touch)? */
function meet(a: P, b: P, c: P, d: P): boolean {
  const o = (p: P, q: P, r: P) => cross(sub(q, p), sub(r, p));
  const d1 = o(c, d, a), d2 = o(c, d, b), d3 = o(a, b, c), d4 = o(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return distToSeg(a, c, d) <= TOL || distToSeg(b, c, d) <= TOL || distToSeg(c, a, b) <= TOL || distToSeg(d, a, b) <= TOL;
}

/** Everything wrong with a wall loop (empty when it is a valid room outline). */
export function loopErrors(walls: Wall[]): string[] {
  const n = walls.length, errs: string[] = [];
  if (n < 3) return ["too-few-walls"];
  if (!walls.every(w => finite(w.a) && finite(w.b))) return ["not-a-number"];
  for (let i = 0; i < n; i++) if (!samePoint(walls[i]!.b, walls[(i + 1) % n]!.a)) { errs.push("loop-not-closed"); break; }
  if (walls.some(w => wallLength(w) <= TOL)) errs.push("zero-length-wall");
  if (walls.some(w => !lockHolds(w))) errs.push("lock-broken");
  if (errs.length) return errs;
  for (let i = 0; i < n; i++) {                                    // a wall that doubles back on the previous one
    const u = sub(walls[i]!.b, walls[i]!.a), v = sub(walls[(i + 1) % n]!.b, walls[(i + 1) % n]!.a);
    if (Math.abs(cross(u, v)) <= TOL * Math.hypot(u.x, u.y) && dot(u, v) < 0) { errs.push("self-intersection"); break; }
  }
  outer: for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i + 1 || (i === 0 && j === n - 1)) continue;
    if (meet(walls[i]!.a, walls[i]!.b, walls[j]!.a, walls[j]!.b)) { errs.push("self-intersection"); break outer; }
  }
  if (Math.abs(signedArea(corners(walls))) < 1) errs.push("no-area");
  return errs;
}

/** Is the point inside the loop (even-odd; on a wall counts as inside)? */
export function inside(pts: P[], p: P): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!, b = pts[j]!;
    if (distToSeg(p, a, b) <= TOL) return true;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
/** Is the whole segment inside the loop? Every place where it meets the boundary (crossings, wall corners it
 *  touches, ends of walls it runs along) splits it into stretches, and every stretch must be inside — so a partition
 *  that leaves a concave room through a corner and comes back through another is caught. */
export function segmentInside(pts: P[], a: P, b: P): boolean {
  if (!inside(pts, a) || !inside(pts, b)) return false;
  const d = sub(b, a), cut = boundaryCuts(pts, a, b);
  for (let i = 0; i + 1 < cut.length; i++) {
    const t0 = cut[i]!, t1 = cut[i + 1]!;
    if (t1 - t0 < 1e-9) continue;
    if (!inside(pts, add(a, mul(d, (t0 + t1) / 2)))) return false;
  }
  return true;
}
/** Where segment a→b meets the loop, as sorted parameters in [0, 1] (0 and 1 included): crossings, corners it
 *  touches and the ends of walls it runs along. */
export function boundaryCuts(pts: P[], a: P, b: P): number[] {
  const d = sub(b, a), dd = dot(d, d);
  if (dd < 1e-12) return [0, 1];
  const ts = [0, 1];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!, q = pts[(i + 1) % pts.length]!, e = sub(q, p), den = cross(d, e);
    if (Math.abs(den) < 1e-12) {
      // parallel: when on the same line, the wall's ends split the segment
      if (Math.abs(cross(sub(p, a), d)) / Math.sqrt(dd) <= TOL) for (const c of [p, q]) ts.push(dot(sub(c, a), d) / dd);
      continue;
    }
    const t = cross(sub(p, a), e) / den, u = cross(sub(p, a), d) / den;
    if (u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  }
  return ts.filter(t => t >= 0 && t <= 1).sort((x, y) => x - y);
}

/** Rebuild the walls from corners, keeping every wall's ID and lock. */
export const withCorners = (walls: Wall[], pts: P[]): Wall[] => walls.map((w, i) => ({ ...w, a: pts[i]!, b: pts[(i + 1) % walls.length]! }));

/** After corner k moved: walk forward, keeping each locked wall's lock by moving its far corner, until a free wall
 *  (or a lock already kept) ends the walk; stop before the corner `stop`. */
function forward(walls: Wall[], pts: P[], k: number, stop: number) {
  const n = pts.length;
  for (let s = 0, j = k; s < n; s++) {
    const nb = (j + 1) % n; if (nb === stop) return;
    const lock = walls[j]!.lock; if (!lock) return;
    const next: P = lock === "H" ? { x: pts[nb]!.x, y: pts[j]!.y } : { x: pts[j]!.x, y: pts[nb]!.y };
    if (samePoint(next, pts[nb]!, 1e-12)) return;
    pts[nb] = next; j = nb;
  }
}
function backward(walls: Wall[], pts: P[], k: number, stop: number) {
  const n = pts.length;
  for (let s = 0, j = k; s < n; s++) {
    const pv = (j - 1 + n) % n; if (pv === stop) return;
    const lock = walls[pv]!.lock; if (!lock) return;
    const next: P = lock === "H" ? { x: pts[pv]!.x, y: pts[j]!.y } : { x: pts[j]!.x, y: pts[pv]!.y };
    if (samePoint(next, pts[pv]!, 1e-12)) return;
    pts[pv] = next; j = pv;
  }
}

/** Wall i gets a new length, keeping the corner `anchor` ("a" its start, "b" its end) where it is. */
export function setLength(walls: Wall[], i: number, length: number, anchor: "a" | "b"): Wall[] {
  const n = walls.length, pts = corners(walls).map(p => ({ ...p })), w = walls[i]!, u = unit(w);
  if (anchor === "a") { const k = (i + 1) % n; pts[k] = add(w.a, mul(u, length)); forward(walls, pts, k, i); }
  else { pts[i] = sub(w.b, mul(u, length)); backward(walls, pts, i, (i + 1) % n); }
  return withCorners(walls, pts);
}
/** Corner k (the start of wall k) moves to `to`; locked neighbours follow both ways. */
export function moveCorner(walls: Wall[], k: number, to: P): Wall[] {
  const pts = corners(walls).map(p => ({ ...p }));
  pts[k] = { ...to }; forward(walls, pts, k, k); backward(walls, pts, k, k);
  return withCorners(walls, pts);
}
export const box = (walls: Wall[]) => {
  const xs = walls.map(w => w.a.x), ys = walls.map(w => w.a.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};
