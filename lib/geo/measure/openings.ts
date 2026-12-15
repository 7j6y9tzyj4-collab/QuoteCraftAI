// Stage C2: openings in their wall's own plane — along [0, ℓ], up [0, H]. Pure; float64, no rounding.
// The area deducted from a wall is the UNION of its openings' rectangles inside the wall, so an opening is never
// subtracted twice and nothing outside the wall is subtracted, even where Stage A's tolerance (1e-6") lets openings
// touch, overlap or protrude by a hair. Nominal areas and both corrections are reported, never hidden.
import type { Opening } from "../types";

export type Rect = { x0: number; x1: number; y0: number; y1: number };
export const rectOf = (o: Opening): Rect => ({ x0: o.offset, x1: o.offset + o.width, y0: o.sill, y1: o.sill + o.height });
export const clip = (r: Rect, L: number, H: number): Rect => ({ x0: Math.max(r.x0, 0), x1: Math.min(r.x1, L), y0: Math.max(r.y0, 0), y1: Math.min(r.y1, H) });
export const areaOf = (r: Rect) => (r.x1 > r.x0 && r.y1 > r.y0 ? (r.x1 - r.x0) * (r.y1 - r.y0) : 0);
export const nominal = (o: Opening) => o.width * o.height;

/** Area of the union of rectangles: vertical slabs between the distinct x edges, merged y intervals in each slab. */
export function unionArea(rects: Rect[]): number {
  const rs = rects;
  if (rs.length <= 1) return rs.length ? areaOf(rs[0]!) : 0;   // areaOf is 0 for an empty rectangle
  // no two interiors meet: the union IS the sum (summed in the same order as the caller's, so no float difference)
  let meet = false;
  for (let i = 0; i < rs.length && !meet; i++) for (let j = i + 1; j < rs.length; j++) { const p = rs[i]!, q = rs[j]!; if (p.x0 < q.x1 && q.x0 < p.x1 && p.y0 < q.y1 && q.y0 < p.y1) { meet = true; break; } }
  if (!meet) return rs.reduce((s, r) => s + areaOf(r), 0);
  const ne = rs.filter(r => r.x1 > r.x0 && r.y1 > r.y0);
  const xs = [...new Set(ne.flatMap(r => [r.x0, r.x1]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i]!, b = xs[i + 1]!;
    const iv = ne.filter(r => r.x0 <= a && r.x1 >= b).map(r => [r.y0, r.y1] as const).sort((p, q) => p[0] - q[0]);
    let len = 0, lo = NaN, hi = NaN;
    for (const [y0, y1] of iv) {
      if (Number.isNaN(lo) || y0 > hi) { if (!Number.isNaN(lo)) len += hi - lo; lo = y0; hi = y1; }
      else hi = Math.max(hi, y1);
    }
    if (!Number.isNaN(lo)) len += hi - lo;
    area += (b - a) * len;
  }
  return area;
}

/** A correction (a difference of areas that is ≥ 0 mathematically): float noise of ≤ 1e-9 sq in below 0 reads as 0. */
export const correction = (x: number) => (x < 0 && x >= -1e-9 ? 0 : x);
