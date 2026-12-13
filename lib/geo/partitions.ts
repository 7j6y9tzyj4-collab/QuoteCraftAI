// QuoteMaister Geometry Engine v2 — partitions (Stage A). Pure.
// A partition is a segment inside the room. It must lie inside the wall loop (it may run along a wall). Its doorway
// and its recess (niche) are measured from the partition's start a and must fit its length. After the room's outline
// changes, a partition that no longer fits is clipped to the stretch still inside the room, or removed when less than
// 6" is left — always as a proposal for the owner (ops.ts).
import type { P, Partition, RoomGeo } from "./types";
import { TOL, add, corners, cross, dist, inside, mul, segmentInside, sub } from "./walls";

export const MIN_PARTITION = 6;

const pos = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0;
const finite = (p: P) => Number.isFinite(p?.x) && Number.isFinite(p?.y);

export function partitionErrors(p: Partition, geo: RoomGeo): string[] {
  const errs: string[] = [];
  if (!finite(p.a) || !finite(p.b)) return ["not-a-number"];
  const len = dist(p.a, p.b);
  if (len < MIN_PARTITION) errs.push("too-short");
  if (!pos(p.thickness) || p.thickness >= 48) errs.push("not-a-thickness");
  if (p.height !== undefined && !pos(p.height)) errs.push("not-a-height");
  else if (p.height !== undefined && p.height > geo.height + TOL) errs.push("taller-than-room");
  const top = Math.min(p.height ?? geo.height, geo.height);
  for (const [k, f] of [["door", p.door], ["niche", p.niche]] as const) {
    if (!f) continue;
    if (![f.offset, f.width, f.height].every(v => typeof v === "number" && Number.isFinite(v)) || !(f.width > 0) || !(f.height > 0)) errs.push(`${k}-not-a-length`);
    else if (f.offset < -TOL || f.offset + f.width > len + TOL) errs.push(`${k}-longer-than-partition`);
    else if ((k === "niche" ? (f as { sill: number }).sill : 0) + f.height > top + TOL) errs.push(`${k}-taller-than-partition`);
  }
  if (!segmentInside(corners(geo.walls), p.a, p.b)) errs.push("outside-the-room");
  return errs;
}

/** The stretch of segment a→b inside the loop that holds its middle (else the longest), or null. */
export function clip(pts: P[], a: P, b: P): [P, P] | null {
  const d = sub(b, a), ts = [0, 1];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!, q = pts[(i + 1) % pts.length]!, e = sub(q, p), den = cross(d, e);
    if (Math.abs(den) < 1e-12) continue;
    const t = cross(sub(p, a), e) / den, u = cross(sub(p, a), d) / den;
    if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const runs: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i]!, t1 = ts[i + 1]!;
    if (t1 - t0 < 1e-12 || !inside(pts, add(a, mul(d, (t0 + t1) / 2)))) continue;
    const last = runs[runs.length - 1];
    if (last && Math.abs(last[1] - t0) < 1e-12) last[1] = t1; else runs.push([t0, t1]);
  }
  if (!runs.length) return null;
  const run = runs.find(r => r[0] <= 0.5 && r[1] >= 0.5) ?? runs.reduce((x, y) => (y[1] - y[0] > x[1] - x[0] ? y : x));
  const pt = (t: number): P => (t === 0 ? { ...a } : t === 1 ? { ...b } : add(a, mul(d, t)));
  return [pt(run[0]), pt(run[1])];
}

/** The partition fitted to a new loop: same object when it still fits; null when nothing usable is left. A doorway or
 *  recess keeps its place in the room when the start is clipped, and is slid / narrowed to what is left. */
export function fitPartition(p: Partition, geo: RoomGeo): Partition | null {
  const pts = corners(geo.walls);
  if (segmentInside(pts, p.a, p.b)) return underRoomCeiling(p, geo.height);
  const c = clip(pts, p.a, p.b);
  if (!c || dist(c[0], c[1]) < MIN_PARTITION) return null;
  const shift = dist(p.a, c[0]), len = dist(c[0], c[1]);
  const fit = <F extends { offset: number; width: number }>(f: F): F => {
    const width = Math.min(f.width, len), offset = Math.max(0, Math.min(len - width, f.offset - shift));
    return { ...f, offset, width };
  };
  return underRoomCeiling({ ...p, a: c[0], b: c[1], ...(p.door ? { door: fit(p.door) } : {}), ...(p.niche ? { niche: fit(p.niche) } : {}) }, geo.height);
}
/** A partition (and its doorway / recess) no taller than the room: same object when it already fits. */
function underRoomCeiling(p: Partition, H: number): Partition {
  const top = Math.min(p.height ?? H, H);
  const door = p.door && p.door.height > top ? { ...p.door, height: top } : p.door;
  const niche = p.niche && p.niche.sill + p.niche.height > top ? { ...p.niche, sill: Math.max(0, Math.min(p.niche.sill, top - Math.min(p.niche.height, top))), height: Math.min(p.niche.height, top) } : p.niche;
  if ((p.height === undefined || p.height <= H) && door === p.door && niche === p.niche) return p;
  return { ...p, ...(p.height !== undefined && p.height > H ? { height: H } : {}), ...(door ? { door } : {}), ...(niche ? { niche } : {}) };
}
