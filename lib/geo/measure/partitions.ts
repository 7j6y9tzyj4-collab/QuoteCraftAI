// Stage C3a: partition geometry (owner, 13 December 2026; plan: issue #36, decisions Q1–Q8). Pure; float64, inches.
// For each partition: its vertical extent, its ends (free / on a room wall / at a corner), the actual footprint
// polygon — a partition meeting a wall is cut along the wall line (mitred), found by intersecting each face line with
// the wall line — its containment in the room (the polygon, not the axis), its contacts on room walls, and how it
// meets every other partition in 3D (footprint AND vertical interval). Surfaces (C3b) and room totals (C3c) build on it.
import type { Partition, P, RoomGeo, Wall } from "../types";

export const GEO_TOL = 1e-6;                         // inches: on a wall, at a corner, touching, at the ceiling (Q5)
export const MIN_JOINT_DEG = 1;                      // smallest supported angle between a partition and a wall (Q5)
const SIN_MIN = Math.sin((MIN_JOINT_DEG * Math.PI) / 180);

const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
const add = (p: P, q: P): P => ({ x: p.x + q.x, y: p.y + q.y });
const mul = (p: P, k: number): P => ({ x: p.x * k, y: p.y * k });
const dot = (p: P, q: P) => p.x * q.x + p.y * q.y;
const cross = (p: P, q: P) => p.x * q.y - p.y * q.x;
const len = (p: P) => Math.hypot(p.x, p.y);

/** Distance from a point to a segment. */
function segDist(p: P, a: P, b: P): number {
  const ab = sub(b, a), l2 = dot(ab, ab), t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2)) : 0;
  return len(sub(p, add(a, mul(ab, t))));
}
/** Shoelace area (absolute). */
export function polyArea(pts: P[]): number {
  let s = 0; const o = pts[0]!;
  for (let i = 0; i < pts.length; i++) { const a = sub(pts[i]!, o), b = sub(pts[(i + 1) % pts.length]!, o); s += cross(a, b); }
  return Math.abs(s) / 2;
}
/** Sutherland–Hodgman: `subject` (any simple polygon) clipped to the convex polygon `clip` (either winding). */
export function clipConvex(subject: P[], clip: P[]): P[] {
  const ccw = signedArea(clip) > 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i]!, b = clip[(i + 1) % clip.length]!, inp = out; out = [];
    const ins = (p: P) => ccw * cross(sub(b, a), sub(p, a)) >= 0;
    for (let j = 0; j < inp.length; j++) {
      const p = inp[j]!, q = inp[(j + 1) % inp.length]!, pi = ins(p), qi = ins(q);
      if (pi) out.push(p);
      if (pi !== qi) { const d = sub(q, p), e = sub(b, a), den = cross(d, e); if (den !== 0) out.push(add(p, mul(d, cross(sub(a, p), e) / den))); }
    }
  }
  return out;
}
/** Even–odd point in polygon (a point on the boundary may go either way; callers add the distance test). */
function inPoly(pts: P[], p: P): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!, b = pts[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}
const boundaryDist = (pts: P[], p: P) => Math.min(...pts.map((a, i) => segDist(p, a, pts[(i + 1) % pts.length]!)));
function signedArea(pts: P[]) { let s = 0; for (let i = 0; i < pts.length; i++) s += cross(pts[i]!, pts[(i + 1) % pts.length]!); return s / 2; }
/** Smallest distance between two polygons' boundaries (0 when they cross); callers handle containment via area. */
function polyGap(A: P[], B: P[]): number {
  let g = Infinity;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
    const a0 = A[i]!, a1 = A[(i + 1) % A.length]!, b0 = B[j]!, b1 = B[(j + 1) % B.length]!;
    if (segCross(a0, a1, b0, b1)) return 0;
    g = Math.min(g, segDist(a0, b0, b1), segDist(a1, b0, b1), segDist(b0, a0, a1), segDist(b1, a0, a1));
  }
  return g;
}
function segCross(a: P, b: P, c: P, d: P): boolean {
  const o1 = cross(sub(b, a), sub(c, a)), o2 = cross(sub(b, a), sub(d, a)), o3 = cross(sub(d, c), sub(a, c)), o4 = cross(sub(d, c), sub(b, c));
  return o1 * o2 < 0 && o3 * o4 < 0;
}

export type EndKind = "free" | "wall" | "corner";
export type End = { end: "a" | "b"; kind: EndKind; wallId: string | null; angleDeg: number | null; gap: number };
export type Contact = { wallId: string; end: "a" | "b"; along: [number, number]; up: [number, number]; area: number };
export type Problem = "end-corner" | "mitre" | "outside" | "float" | "height" | "door";
export type PartitionGeometry = {
  id: string; glass: boolean; z0: number; z1: number; touchesFloor: boolean; touchesCeiling: boolean;
  ends: End[]; corners: P[] | null; area: number | null; penetration: number; depth: number; contacts: Contact[];
  zones: { a: [number, number]; b: [number, number] } | null; problems: { code: Problem; text: string }[];
  touchWalls: string[];                                // room walls it reaches (an end on it; if unmeasurable, any within GEO_TOL)
};

function classifyEnd(pt: P, walls: Wall[]): { kind: EndKind; wall: Wall | null; gap: number } {
  let gap = Infinity, on: Wall | null = null;
  for (const w of walls) { const d = segDist(pt, w.a, w.b); if (d < gap) gap = d; if (d <= GEO_TOL && !on) on = w; }
  // at a corner: within GEO_TOL of a room corner, or of two walls at once (near an acute corner the two lines are
  // within reach farther than GEO_TOL from the corner itself — which wall it meets is then not defined either)
  const onCount = walls.filter(w => segDist(pt, w.a, w.b) <= GEO_TOL).length;
  if (onCount > 1 || walls.some(w => len(sub(pt, w.a)) <= GEO_TOL)) return { kind: "corner", wall: null, gap };
  return on ? { kind: "wall", wall: on, gap } : { kind: "free", wall: null, gap };
}

/** The geometry of one partition (no surfaces). `problems` non-empty → its geometry is not measurable. */
export function partitionGeometry(geo: RoomGeo, p: Partition): PartitionGeometry {
  const problems: PartitionGeometry["problems"] = [];
  const H = geo.height, hp = p.height ?? H;
  if (!(Number.isFinite(hp) && hp > 0 && hp <= H + GEO_TOL)) problems.push({ code: "height", text: `height ${String(p.height)} is not within (0, ${H}]` });
  let z0 = 0;
  if (p.float !== undefined) {
    if (!(typeof p.float === "number" && Number.isFinite(p.float) && p.float > 0 && p.float <= hp + GEO_TOL)) problems.push({ code: "float", text: `float ${String(p.float)} is not within (0, ${hp}]` });
    else z0 = Math.max(0, hp - p.float);
  }
  const z1 = Math.min(hp, H);
  const L = len(sub(p.b, p.a)), u = mul(sub(p.b, p.a), 1 / L), n: P = { x: -u.y, y: u.x }, half = p.thickness / 2;
  const ends: End[] = [], X: Record<"a" | "b", Record<"1" | "-1", P>> = { a: { "1": p.a, "-1": p.a }, b: { "1": p.b, "-1": p.b } };
  const s: Record<"a" | "b", Record<"1" | "-1", number>> = { a: { "1": 0, "-1": 0 }, b: { "1": 0, "-1": 0 } };
  const contacts: Contact[] = [];
  for (const which of ["a", "b"] as const) {
    const E = p[which], c = classifyEnd(E, geo.walls);
    let angleDeg: number | null = null;
    for (const sg of [1, -1] as const) X[which][String(sg) as "1" | "-1"] = add(E, mul(n, sg * half));
    if (c.kind === "corner") problems.push({ code: "end-corner", text: `end ${which} is at a room corner: the contact is not defined by the model` });
    if (c.kind === "wall" && c.wall) {
      const w = c.wall, d = sub(w.b, w.a), dl = len(d), den = cross(u, d);
      const sinT = Math.abs(den) / dl;
      angleDeg = (Math.asin(Math.min(1, sinT)) * 180) / Math.PI;
      if (sinT < SIN_MIN) problems.push({ code: "mitre", text: `end ${which} meets wall ${w.id} at ${angleDeg.toFixed(3)}° (below ${MIN_JOINT_DEG}°)` });
      else {
        const rs: number[] = [];
        for (const sg of [1, -1] as const) {
          // face line F + s·u meets the wall line w.a + r·d:  s = ((w.a − F) × d) / (u × d)
          const F = add(E, mul(n, sg * half)), sv = cross(sub(w.a, F), d) / den, Xp = add(F, mul(u, sv));
          s[which][String(sg) as "1" | "-1"] = sv; X[which][String(sg) as "1" | "-1"] = Xp;
          rs.push(dot(sub(Xp, w.a), d) / dl);
        }
        const r0 = Math.min(...rs), r1 = Math.max(...rs);
        if (r0 < -GEO_TOL || r1 > dl + GEO_TOL) problems.push({ code: "mitre", text: `the joint of end ${which} runs past the end of wall ${w.id}` });
        contacts.push({ wallId: w.id, end: which, along: [Math.max(0, r0), Math.min(dl, r1)], up: [z0, z1], area: 0 });
      }
    }
    ends.push({ end: which, kind: c.kind, wallId: c.wall?.id ?? null, angleDeg, gap: c.gap });
  }
  // faces keep a positive length: face σ spans the axis from s_a,σ to L + s_b,σ
  for (const sg of ["1", "-1"] as const) if (L + s.b[sg] - s.a[sg] <= GEO_TOL) problems.push({ code: "mitre", text: "a face of the partition has no length after the joints" });
  const zones = { a: [Math.min(s.a["1"], s.a["-1"]), Math.max(s.a["1"], s.a["-1"])] as [number, number], b: [L + Math.min(s.b["1"], s.b["-1"]), L + Math.max(s.b["1"], s.b["-1"])] as [number, number] };
  // doorways and niches: not inside a mitre zone; a doorway from the floor needs the partition on the floor
  for (const [k, f] of [["door", p.door], ["niche", p.niche]] as const) {
    if (!f) continue;
    const f0 = f.offset, f1 = f.offset + f.width;
    for (const z of [zones.a, zones.b]) if (z[1] - z[0] > GEO_TOL && f0 < z[1] - GEO_TOL && f1 > z[0] + GEO_TOL) problems.push({ code: "door", text: `the ${k} reaches into an oblique joint: its geometry there is not defined` });
    if (k === "door" && z0 > GEO_TOL) problems.push({ code: "door", text: "a doorway from the floor in a raised slab" });
  }
  // contacts: a doorway starting exactly at a perpendicular end removes its height from that contact
  for (const c of contacts) {
    const atEnd = p.door && (c.end === "a" ? p.door.offset <= GEO_TOL : p.door.offset + p.door.width >= L - GEO_TOL);
    if (atEnd && p.door) c.up = [Math.max(z0, p.door.height), z1];
    c.area = Math.max(0, c.along[1] - c.along[0]) * Math.max(0, c.up[1] - c.up[0]);
  }
  const corners = [X.a["1"], X.b["1"], X.b["-1"], X.a["-1"]];
  const area = polyArea(corners);
  // containment: the footprint polygon inside the room (concave outlines included) — the part outside, as an area.
  // Only for a defined footprint: an unmeasurable joint (corner, below 1°, past the wall's end, a face without length)
  // leaves no polygon to judge.
  const jointBad = problems.some(x => x.code === "end-corner" || x.code === "mitre");
  const room = geo.walls.map(w => w.a);
  // Judged by DISTANCE, not by the area outside (an area tolerance would let a corner poke through by √(tol) inches):
  // the outside part of a convex footprint always has a footprint corner outside the room or a room corner inside the
  // footprint (two straight edges cross once), so the deepest such point is how far it leaves the room.
  const penetration = jointBad ? 0 : Math.max(0, area - polyArea(clipConvex(room, corners)));
  const depth = jointBad ? 0 : Math.max(0, ...corners.map(c => (inPoly(room, c) ? 0 : boundaryDist(room, c))), ...room.map(r => (inPoly(corners, r) ? boundaryDist(corners, r) : 0)));
  if (depth > GEO_TOL) problems.push({ code: "outside", text: `the partition's footprint leaves the room by ${depth.toPrecision(4)}" (${penetration.toExponential(3)} sq in outside)` });
  // the room walls this partition reaches: an end on the wall; and, when it is not measurable, every wall its square-
  // ended rectangle or its footprint comes within GEO_TOL of (their contacts are unknown)
  const square = [add(p.a, mul(n, half)), add(p.b, mul(n, half)), add(p.b, mul(n, -half)), add(p.a, mul(n, -half))];
  const touchWalls = geo.walls.filter(w => segDist(p.a, w.a, w.b) <= GEO_TOL || segDist(p.b, w.a, w.b) <= GEO_TOL
    || (problems.length > 0 && (polyGap(square, [w.a, w.b]) <= GEO_TOL || (!jointBad && polyGap(corners, [w.a, w.b]) <= GEO_TOL)))).map(w => w.id);
  const bad = problems.length > 0;
  return {
    id: p.id, glass: p.glass !== undefined, z0, z1, touchesFloor: z0 <= GEO_TOL, touchesCeiling: z1 >= H - GEO_TOL,
    ends, corners: bad ? null : corners, area: bad ? null : area, penetration, depth, contacts: bad ? [] : contacts, zones: bad ? null : zones, problems, touchWalls,
  };
}

export type JunctionKind = "volume-overlap" | "horizontal-contact" | "vertical-contact" | "line-contact" | "separated";
export type Junction = { a: string; b: string; kind: JunctionKind; overlapArea: number; gap: number; verticalGap: number };
/** How two partitions meet, in 3D: footprint overlap / touch / gap, and vertical interval overlap / touch / gap (Q4). */
export function junction(A: PartitionGeometry, B: PartitionGeometry): Junction | null {
  if (!A.corners || !B.corners) return null;
  // overlap judged by the THICKNESS of the shared region (its smallest width), not its area: an area tolerance
  // would pass a corner driven √(tol) inches into the other partition
  const shared = clipConvex(A.corners, B.corners), ov = polyArea(shared.length >= 3 ? shared : [{ x: 0, y: 0 }]);
  const thick = shared.length >= 3 ? minWidth(shared) : 0;
  const over = thick > GEO_TOL;
  const gap = over ? 0 : polyGap(A.corners, B.corners);
  const v = Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0);               // > 0 overlap, ≈ 0 touch, < 0 gap
  const vOver = v > GEO_TOL, vTouch = Math.abs(v) <= GEO_TOL;
  let kind: JunctionKind;
  if (over) kind = vOver ? "volume-overlap" : vTouch ? "horizontal-contact" : "separated";
  else if (gap <= GEO_TOL) kind = vOver ? "vertical-contact" : vTouch ? "line-contact" : "separated";
  else kind = "separated";
  return { a: A.id, b: B.id, kind, overlapArea: over ? ov : 0, gap, verticalGap: v < 0 ? -v : 0 };
}
/** Smallest width of a convex polygon: over its edges, the farthest vertex from the edge's line; the least of those. */
function minWidth(pts: P[]): number {
  let w = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, e = sub(pts[(i + 1) % pts.length]!, a), l = len(e);
    if (l <= 1e-12) continue;
    w = Math.min(w, Math.max(...pts.map(q => Math.abs(cross(e, sub(q, a))) / l)));
  }
  return Number.isFinite(w) ? w : 0;
}
export const UNSUPPORTED: ReadonlySet<JunctionKind> = new Set(["volume-overlap"]);   // the model has no joint for two solids sharing volume
