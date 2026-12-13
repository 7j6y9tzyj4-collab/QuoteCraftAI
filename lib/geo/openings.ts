// QuoteMaister Geometry Engine v2 — doors, windows and passages (Stage A). Pure.
// An opening is a segment of one wall: from `offset` to `offset + width` along the wall, from `sill` to
// `sill + height` above the floor. Its physical position is that world segment plus its height band. After a change
// of walls an opening keeps its position only if that exact segment still lies on its wall; otherwise the engine
// proposes where it should go and asks (ops.ts). A projection onto a moved wall is a move, never "kept".
import type { Opening, P, RoomGeo } from "./types";
import { OPENING_KINDS } from "./types";
import { TOL, at, cross, dot, sub, unit, wallLength } from "./walls";

export type Seg = [P, P];
export const segOf = (o: Pick<Opening, "offset" | "width">, w: { a: P; b: P }): Seg => [at(w, o.offset), at(w, o.offset + o.width)];
export const band = (o: Pick<Opening, "sill" | "height">): [number, number] => [o.sill, o.sill + o.height];

/** Where the segment lies on the wall: its offset, if both ends are on the wall (within TOL), else null. */
export function placeOnWall(seg: Seg, w: { a: P; b: P }): number | null {
  const u = unit(w), len = wallLength(w);
  const t = seg.map(p => dot(sub(p, w.a), u)), off = seg.map(p => Math.abs(cross(u, sub(p, w.a))));
  if (off.some(d => d > TOL) || Math.min(...t) < -TOL || Math.max(...t) > len + TOL) return null;
  return Math.max(0, Math.min(...t));
}
/** The nearest place on the wall for a segment that no longer fits there: projected, slid inside, narrowed if wider. */
export function nearestOnWall(seg: Seg, width: number, w: { a: P; b: P }): { offset: number; width: number } {
  const u = unit(w), len = wallLength(w), t = Math.min(...seg.map(p => dot(sub(p, w.a), u)));
  const wd = Math.min(width, len);
  return { offset: Math.max(0, Math.min(len - wd, t)), width: wd };
}

const pos = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0;
/** Everything wrong with one opening in this room (empty when it is valid). Doors and passages stand on the floor. */
export function openingErrors(o: Opening, geo: RoomGeo): string[] {
  const errs: string[] = [];
  if (!(OPENING_KINDS as readonly string[]).includes(o.kind)) errs.push("unknown-kind");
  if (!pos(o.width) || !pos(o.height)) errs.push("not-a-length");
  if (!(typeof o.sill === "number" && Number.isFinite(o.sill) && o.sill >= 0)) errs.push("not-a-height");
  if (o.kind !== "window" && o.sill !== 0) errs.push("door-off-the-floor");
  const w = geo.walls.find(x => x.id === o.wallId);
  if (!w) errs.push("no-such-wall");
  else if (!(typeof o.offset === "number" && Number.isFinite(o.offset)) || o.offset < -TOL || o.offset + o.width > wallLength(w) + TOL) errs.push("outside-the-wall");
  if (o.sill + o.height > geo.height + TOL) errs.push("taller-than-room");
  return errs;
}
/** Do two openings overlap (same wall, along it and in height)? */
export function overlap(a: Opening, b: Opening): boolean {
  if (a.wallId !== b.wallId) return false;
  const [a0, a1] = band(a), [b0, b1] = band(b);
  return a.offset < b.offset + b.width - TOL && b.offset < a.offset + a.width - TOL && a0 < b1 - TOL && b0 < a1 - TOL;
}
/** IDs of openings that overlap another. */
export function overlapping(list: Opening[]): Set<string> {
  const out = new Set<string>();
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (overlap(list[i]!, list[j]!)) { out.add(list[i]!.id); out.add(list[j]!.id); }
  return out;
}
/** The opening fitted under a new ceiling: a window is lowered first, then anything is shortened. Null when it fits. */
export function underCeiling(o: Opening, H: number): Opening | null {
  if (o.sill + o.height <= H + TOL) return null;
  const sill = o.kind === "window" ? Math.max(0, H - o.height) : o.sill;
  return { ...o, sill, height: Math.min(o.height, H - sill) };
}
