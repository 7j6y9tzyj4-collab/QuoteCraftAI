// Stage C3b.1: the vertical faces of partitions (owner, 13 December 2026; plan: issue #36). Pure; float64, inches.
// Each face is built from the partition's measured pieces (C3a.1 / C3a.2: trimmed at T mains, mitred at L corners, split
// by X crossings), so its length is the actual edge — never a 90° formula. In the face plane (s along the stored axis
// from a, z up) the doorway (both faces), the niche opening (its own face) and the hidden strips (C3a.1 / C3a.2) are
// subtracted as ONE union: nothing is subtracted twice. Nominal areas, what lies in the face, the union and the overlap
// are all reported. An opening outside its face by more than 1e-6" is physically wrong and is never clipped silently.
import type { P, Partition, Wall } from "../types";
import { areaOf, unionArea, type Rect } from "./openings";
import { GEO_TOL } from "./partitions";
import type { Strip } from "./junctions";

const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: P, q: P) => p.x * q.x + p.y * q.y;
const cross = (p: P, q: P) => p.x * q.y - p.y * q.x;
const len = (p: P) => Math.hypot(p.x, p.y);

export type FaceItem = { kind: "doorway" | "niche" | "strip"; by: string | null; nominal: number; inFace: number };
export type FaceNumbers = {
  face: 1 | -1;
  spans: [number, number][];                 // the face's stretches along the axis, one per piece
  gross: number; items: FaceItem[]; union: number; overlap: number; net: number;
  outside: string | null;                    // an opening outside the face beyond 1e-6" (physically wrong)
  contact: { code: "partition-wall-face" | "face-contact-unmodelled"; text: string } | null;   // an unresolved contact on this face
};
// measured: its pieces (or its footprint); not measured (its own geometry failed): the drawn rectangle with square ends
// — any touch then counts, since the outline the model would need is unknown
export type Neighbour = { id: string; polygons: P[][]; z0: number; z1: number; measured: boolean };

/** The two faces of one partition from its measured pieces. */
export function partitionFaces(p: Partition, pieces: P[][], z0: number, z1: number, strips: Strip[], walls: Wall[], neighbours: Neighbour[]): FaceNumbers[] {
  const d = sub(p.b, p.a), L = len(d), u: P = { x: d.x / L, y: d.y / L }, sOf = (q: P) => dot(sub(q, p.a), u);
  return ([1, -1] as const).map(face => {
    const edges = pieces.map(pc => (face === 1 ? [pc[0]!, pc[1]!] : [pc[3]!, pc[2]!]) as [P, P]);
    const spans = edges.map(([e0, e1]) => { const a = sOf(e0), b = sOf(e1); return [Math.min(a, b), Math.max(a, b)] as [number, number]; });
    const rects: Rect[] = spans.map(([s0, s1]) => ({ x0: s0, x1: s1, y0: z0, y1: z1 }));
    const gross = rects.reduce((t, r) => t + areaOf(r), 0);
    // what is subtracted on this face, in face coordinates
    const raw: { kind: FaceItem["kind"]; by: string | null; r: Rect }[] = [];
    if (p.door) raw.push({ kind: "doorway", by: null, r: { x0: p.door.offset, x1: p.door.offset + p.door.width, y0: z0, y1: Math.min(p.door.height, z1) } });
    if (p.niche && p.niche.side === face) raw.push({ kind: "niche", by: null, r: { x0: p.niche.offset, x1: p.niche.offset + p.niche.width, y0: p.niche.sill, y1: p.niche.sill + p.niche.height } });
    for (const st of strips) if (st.face === face) raw.push({ kind: "strip", by: st.by, r: { x0: st.along[0], x1: st.along[1], y0: st.up[0], y1: st.up[1] } });
    // an opening must lie within one stretch of the face (within 1e-6"), else the drawing is wrong — reported, not clipped
    let outside: string | null = null;
    for (const it of raw) {
      if (it.kind === "strip") continue;
      const fits = spans.some(([s0, s1]) => it.r.x0 >= s0 - GEO_TOL && it.r.x1 <= s1 + GEO_TOL) && it.r.y0 >= z0 - GEO_TOL && it.r.y1 <= z1 + GEO_TOL;
      if (!fits) outside = `the ${it.kind} [${it.r.x0}, ${it.r.x1}] × [${it.r.y0}, ${it.r.y1}] lies outside face ${face > 0 ? "+" : "−"}`;
    }
    const items: FaceItem[] = raw.map(it => ({ kind: it.kind, by: it.by, nominal: areaOf(it.r), inFace: rects.reduce((t, r) => t + areaOf(clipTo(it.r, r)), 0) }));
    const union = rects.reduce((t, r) => t + unionArea(raw.map(it => clipTo(it.r, r))), 0);
    const overlap = Math.max(0, items.reduce((t, it) => t + it.inFace, 0) - union);
    // contacts on this face the model does not resolve: along a room wall, or against another partition's face (a
    // strip author on this face is resolved already; partitions apart in height do not touch)
    let contact: FaceNumbers["contact"] = null;
    for (const [e0, e1] of edges) {
      const wl = walls.find(w => collinearOverlap(e0, e1, w.a, w.b) > GEO_TOL);
      if (wl) { contact = { code: "partition-wall-face", text: `face ${face > 0 ? "+" : "−"} of ${p.id} lies along room wall ${wl.id}` }; break; }
      const authors = new Set(strips.filter(st => st.face === face).map(st => st.by));
      const nb = neighbours.find(n => !authors.has(n.id) && Math.min(n.z1, z1) - Math.max(n.z0, z0) > GEO_TOL && n.polygons.some(pg => (n.measured ? pg.some((q, k) => collinearOverlap(e0, e1, q, pg[(k + 1) % pg.length]!) > GEO_TOL) : touches(e0, e1, pg))));
      if (nb) { contact = { code: "face-contact-unmodelled", text: nb.measured ? `face ${face > 0 ? "+" : "−"} of ${p.id} touches ${nb.id} along its length: not modelled` : `face ${face > 0 ? "+" : "−"} of ${p.id} touches ${nb.id}, whose own footprint is not measured` }; break; }
    }
    return { face, spans, gross, items, union, overlap, net: gross - union, outside, contact };
  });
}
const clipTo = (r: Rect, f: Rect): Rect => ({ x0: Math.max(r.x0, f.x0), x1: Math.min(r.x1, f.x1), y0: Math.max(r.y0, f.y0), y1: Math.min(r.y1, f.y1) });
/** Length along which segment c–d lies on segment a–b (both endpoints of c–d within 1e-6" of a–b's line). */
function collinearOverlap(a: P, b: P, c: P, d: P): number {
  const ab = sub(b, a), l = len(ab);
  if (l <= GEO_TOL) return 0;
  if (Math.abs(cross(ab, sub(c, a))) / l > GEO_TOL || Math.abs(cross(ab, sub(d, a))) / l > GEO_TOL) return 0;
  const t0 = dot(sub(c, a), ab) / l, t1 = dot(sub(d, a), ab) / l;
  return Math.max(0, Math.min(l, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)));
}
/** Segment e0–e1 touches polygon pg (within 1e-6"): an end inside, or within the tolerance of an edge, or crossing one. */
function touches(e0: P, e1: P, pg: P[]): boolean {
  const inside = (q: P) => { let c = false; for (let i = 0, j = pg.length - 1; i < pg.length; j = i++) { const a = pg[i]!, b = pg[j]!; if ((a.y > q.y) !== (b.y > q.y) && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
  if (inside(e0) || inside(e1)) return true;
  return pg.some((a, k) => segDist(e0, e1, a, pg[(k + 1) % pg.length]!) <= GEO_TOL);
}
function segDist(a: P, b: P, c: P, d: P): number {
  const o = (p: P, q: P, r: P) => cross(sub(q, p), sub(r, p));
  if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return 0;
  const pt = (q: P, s0: P, s1: P) => { const v = sub(s1, s0), l2 = dot(v, v), t = l2 > 0 ? Math.max(0, Math.min(1, dot(sub(q, s0), v) / l2)) : 0; return len(sub(q, { x: s0.x + v.x * t, y: s0.y + v.y * t })); };
  return Math.min(pt(a, c, d), pt(b, c, d), pt(c, a, b), pt(d, a, b));
}
