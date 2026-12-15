// Stage C1: the room loop's own measurements — floor area (shoelace), perimeter, wall lengths. Inches, float64,
// no rounding. Coordinates are taken relative to the first corner so large offsets (up to ±12 000") do not cancel.
import type { RoomGeo } from "../types";

/** ½·|Σ (x_i·y_{i+1} − x_{i+1}·y_i)| over the loop corners, in square inches (orientation-free). */
export function loopArea(geo: RoomGeo): number {
  const pts = geo.walls.map(w => w.a), o = pts[0]!;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    s += (a.x - o.x) * (b.y - o.y) - (b.x - o.x) * (a.y - o.y);
  }
  return Math.abs(s) / 2;
}
export const wallLengthOf = (w: { a: { x: number; y: number }; b: { x: number; y: number } }) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
/** Σ of the wall lengths, in inches. */
export const loopPerimeter = (geo: RoomGeo) => geo.walls.reduce((s, w) => s + wallLengthOf(w), 0);
