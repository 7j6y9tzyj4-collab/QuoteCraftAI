// Stage C3b.2: the rest of each partition's boundary (owner, 13 December 2026; plan and decisions Q1–Q4: issue #36).
// Pure; float64, inches. Built on the measured pieces (C3a.1 trims, C3a.2 mitres and X splits) and on C3b.1's faces:
//   ends (caps)   the piece's actual end edge × its interval; hidden parts (a room wall, a main's face, a butt contact)
//                 and the doorway's cut through the end (the actual stretch of the edge inside the doorway) subtracted as
//                 ONE union in the end plane; an L joint and an X cut are internal (never exposed);
//   top / bottom  the piece polygons; the doorway footprint (bottom always — a doorway starts at the bottom; top only
//                 when the doorway reaches it) and the material of partitions resting on / carrying it subtracted as
//                 ONE union of convex polygons (inclusion–exclusion), so their overlap is never subtracted twice;
//   reveals       a jamb at each doorway side only where the piece has material (the chord across the piece there),
//                 a head only when material is above the doorway;
//   boundary      the measured solid's boundary before openings, what the openings remove, what they add, and the
//                 split of the result into exposed / hidden (floor, ceiling, wall, another partition) — the identity
//                 B_solid − removed + added = exposed + hidden holds per partition (niche insides excluded: unknown).
import type { P, Partition } from "../types";
import { GEO_TOL, clipConvex, polyArea } from "./partitions";
import { areaOf, unionArea, type Rect } from "./openings";
import type { Cap } from "./junctions";
import { touches, type FaceNumbers } from "./faces";

const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: P, q: P) => p.x * q.x + p.y * q.y;
const len = (p: P) => Math.hypot(p.x, p.y);

export type EndNumbers = {
  end: "a" | "b"; kind: Cap["kind"]; internal: boolean;   // internal: an L joint (no surface of the union)
  edge: number; gross: number;                              // |end edge| × (z1 − z0)
  hiddenBy: "wall" | "partition" | null; hidden: number;    // what covers it (outside the doorway cut)
  doorCut: number;                                          // the doorway's cut through this end
  exposed: number;
};
export type HorizontalNumbers = {
  gross: number;            // Σ piece polygon areas
  doorCut: number;          // the doorway footprint removed from this surface (0 when the doorway does not reach it)
  contactNominal: number;   // the overlap with partitions touching it, before any doorway cut
  contact: number;          // the overlap of material actually present on both sides (after both doorway cuts)
  removed: number;          // area(doorway ∪ contact) — one union
  exposed: number;
  by: string[];             // partitions in contact
};
/** A partition with no measured outline (its own junctions failed): its drawn footprint and interval. */
export type Unmeasured = { id: string; poly: P[]; z0: number; z1: number };
export type SurfaceNumbers = {
  near: { a: string[]; b: string[]; top: string[]; bottom: string[]; jambs: string[]; head: string[] };   // unmeasured partitions touching each part
  niche: { a: boolean; b: boolean; top: boolean; bottom: boolean; jambs: boolean; head: boolean };          // parts the niche (unknown depth) opens into
  ends: { a: EndNumbers; b: EndNumbers };
  cuts: number;                               // X cut ends (internal: on the through partition's faces)
  top: HorizontalNumbers | null;              // null: none (at the ceiling)
  bottom: HorizontalNumbers | null;           // null: none (on the floor)
  jambs: { at: number; chord: number; height: number; area: number }[];
  head: number | null;                        // null: no material above the doorway
  boundary: { solid: number; removed: number; added: number; after: number; exposed: number; hidden: { floor: number; ceiling: number; wall: number; partition: number } };
};
/** A partition in horizontal contact: its measured pieces and its doorway (if any) in its own axis. */
export type Stacked = { id: string; pieces: P[][]; door: { a: P; u: P; s0: number; s1: number; reachesTop: boolean } | null };

/** The doorway as a slab across the piece: {q : s0 ≤ (q − a)·u ≤ s1}. */
type Slab = { a: P; u: P; s0: number; s1: number };
/** `poly` clipped to the half-plane {q : keep · ((q − a)·u − s) ≥ 0} (Sutherland–Hodgman against one line). */
const half = (poly: P[], a: P, u: P, s: number, keep: 1 | -1): P[] => {
  const f = (q: P) => keep * (dot(sub(q, a), u) - s), out: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
  }
  return out;
};
export const inSlab = (poly: P[], sl: Slab) => half(half(poly, sl.a, sl.u, sl.s0, 1), sl.a, sl.u, sl.s1, -1);
const outSlab = (poly: P[], sl: Slab | null): P[][] => (sl ? [half(poly, sl.a, sl.u, sl.s0, -1), half(poly, sl.a, sl.u, sl.s1, 1)] : [poly]).filter(q => q.length >= 3 && polyArea(q) > 0);
const area = (q: P[]) => (q.length >= 3 ? polyArea(q) : 0);
/** Area of a union of convex polygons by inclusion–exclusion (empty intersections pruned). */
export function unionConvex(polys: P[][]): number {
  const ps = polys.filter(q => area(q) > 0);
  let total = 0;
  const walk = (start: number, cur: P[] | null, k: number) => {
    for (let i = start; i < ps.length; i++) {
      const nx = cur ? clipConvex(cur, ps[i]!) : ps[i]!, a = area(nx);
      if (a <= 1e-12) continue;
      total += k % 2 ? -a : a;
      walk(i + 1, nx, k + 1);
    }
  };
  walk(0, null, 0);
  return total;
}
/** The chord of convex polygon `poly` on the line {(q − a)·u = s}: its two end points (null when none). */
function chordPts(poly: P[], a: P, u: P, s: number): [P, P] | null {
  const pts: P[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, sp = dot(sub(p, a), u) - s, sq = dot(sub(q, a), u) - s;
    if (Math.abs(sp) <= 1e-12) pts.push(p);
    if ((sp < -1e-12 && sq > 1e-12) || (sp > 1e-12 && sq < -1e-12)) { const t = sp / (sp - sq); pts.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
  }
  if (pts.length < 2) return null;
  let best: [P, P] = [pts[0]!, pts[0]!], m = -1;
  for (const p of pts) for (const q of pts) { const d = len(sub(p, q)); if (d > m) { m = d; best = [p, q]; } }
  return best;
}
const chord = (poly: P[], a: P, u: P, s: number) => { const c = chordPts(poly, a, u, s); return c ? len(sub(c[1], c[0])) : 0; };

/** The C3b.2 numbers of one partition with measured pieces. */
export function surfaceNumbers(p: Partition, pieces: P[][], z0: number, z1: number, H: number, caps: { a: Cap; b: Cap }, faces: FaceNumbers[], above: Stacked[], below: Stacked[], unmeasured: Unmeasured[] = []): SurfaceNumbers {
  const d = sub(p.b, p.a), L = len(d), u: P = { x: d.x / L, y: d.y / L }, h = z1 - z0;
  const hd = p.door ? Math.min(p.door.height, z1) : 0, dh = p.door ? hd - z0 : 0;
  const slab: Slab | null = p.door ? { a: p.a, u, s0: p.door.offset, s1: p.door.offset + p.door.width } : null;
  const reachesTop = !!p.door && p.door.height >= z1 - GEO_TOL;
  // ---- ends: the first piece's a end (c3–c0), the last piece's b end (c1–c2); X cut ends in between
  const endOf = (e: "a" | "b"): EndNumbers => {
    const pc = e === "a" ? pieces[0]! : pieces[pieces.length - 1]!, [p0, p1] = e === "a" ? [pc[3]!, pc[0]!] : [pc[1]!, pc[2]!];
    const edge = len(sub(p1, p0)), cap = caps[e];
    // in the end plane: t along the edge (0 … edge), z up; the doorway cuts the stretch of the edge inside its slab
    const rects: Rect[] = [];
    let doorRect: Rect | null = null;
    if (slab && dh > GEO_TOL) {
      const s0 = dot(sub(p0, p.a), u), s1 = dot(sub(p1, p.a), u);
      if (Math.abs(s1 - s0) <= 1e-12) { if (s0 >= slab.s0 - GEO_TOL && s0 <= slab.s1 + GEO_TOL) doorRect = { x0: 0, x1: edge, y0: z0, y1: hd }; }
      else {
        const t0 = (slab.s0 - s0) / (s1 - s0), t1 = (slab.s1 - s0) / (s1 - s0), lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(1, Math.max(t0, t1));
        if (hi > lo) doorRect = { x0: lo * edge, x1: hi * edge, y0: z0, y1: hd };
      }
    }
    let hiddenRect: Rect | null = null, hiddenBy: EndNumbers["hiddenBy"] = null;
    if (cap.kind === "wall") { hiddenRect = { x0: 0, x1: edge, y0: z0, y1: z1 }; hiddenBy = "wall"; }
    else if (cap.kind === "trimmed") { hiddenRect = { x0: 0, x1: edge, y0: z0, y1: z1 }; hiddenBy = "partition"; }
    else if (cap.kind === "butt" && cap.hidden) { hiddenRect = { x0: 0, x1: edge, y0: Math.max(z0, cap.hidden[0]), y1: Math.min(z1, cap.hidden[1]) }; hiddenBy = "partition"; }
    if (hiddenRect) rects.push(hiddenRect);
    if (doorRect) rects.push(doorRect);
    const internal = cap.kind === "mitre", gross = edge * h, doorCut = doorRect ? areaOf(doorRect) : 0;
    const removed = internal ? gross : unionArea(rects);
    return { end: e, kind: cap.kind, internal, edge, gross, hiddenBy: internal ? "partition" : hiddenBy, hidden: internal ? gross - doorCut : removed - doorCut, doorCut, exposed: Math.max(0, gross - removed) };
  };
  const ends = { a: endOf("a"), b: endOf("b") };
  let cuts = 0;
  for (let k = 0; k < pieces.length; k++) {
    if (k > 0) cuts += len(sub(pieces[k]![0]!, pieces[k]![3]!)) * h;
    if (k < pieces.length - 1) cuts += len(sub(pieces[k]![2]!, pieces[k]![1]!)) * h;
  }
  // ---- top and bottom: material of this partition and of the partitions touching it, one union per surface
  const horizontal = (side: "top" | "bottom", others: Stacked[]): HorizontalNumbers => {
    const gross = pieces.reduce((t, pc) => t + area(pc), 0);
    const cut = slab && (side === "bottom" || reachesTop);
    const doorPolys = cut ? pieces.map(pc => inSlab(pc, slab!)).filter(q => q.length >= 3) : [];
    const doorCut = doorPolys.reduce((t, q) => t + area(q), 0);
    const mine = pieces.flatMap(pc => outSlab(pc, cut ? slab : null));
    const theirsNominal: P[][] = [], theirs: P[][] = [];
    for (const o of others) for (const q of o.pieces) {
      theirsNominal.push(q);
      // their material on the touching surface: a resting partition's bottom always loses its doorway; a carrying
      // partition's top only when its doorway reaches it
      const cutO = o.door && (side === "top" || o.door.reachesTop);
      theirs.push(...outSlab(q, cutO ? o.door : null));
    }
    const contactNominal = pieces.reduce((t, pc) => t + unionConvex(theirsNominal.map(q => clipConvex(q, pc))), 0);
    const contact = unionConvex(mine.flatMap(m => theirs.map(q => clipConvex(q, m))));
    // removed = doorway ∪ contact: the doorway part and the contact on remaining material are disjoint
    const removed = doorCut + contact;
    return { gross, doorCut, contactNominal, contact, removed, exposed: Math.max(0, gross - removed), by: others.map(o => o.id) };
  };
  const top = z1 < H - GEO_TOL ? horizontal("top", above) : null;
  const bottom = z0 > GEO_TOL ? horizontal("bottom", below) : null;
  // ---- reveals: jambs where the piece has material, a head where material is above the doorway
  const jambs: SurfaceNumbers["jambs"] = [];
  let head: number | null = null;
  if (slab && dh > GEO_TOL) {
    // a jamb only where material lies beyond that side of the doorway (a doorway reaching an end has none there)
    for (const [s, keep] of [[slab.s0, -1], [slab.s1, 1]] as const) {
      const c = pieces.reduce((t, pc) => t + (Math.max(...pc.map(q => keep * (dot(sub(q, p.a), u) - s))) > GEO_TOL ? chord(pc, p.a, u, s) : 0), 0);   // material beyond by more than 1e-6 (else the doorway reaches the end); convex: the piece's chord there borders the far part
      if (c > GEO_TOL) jambs.push({ at: s, chord: c, height: dh, area: c * dh });
    }
    if (p.door!.height < z1 - GEO_TOL) head = pieces.reduce((t, pc) => t + area(inSlab(pc, slab)), 0);
  }
  // ---- boundary of the measured solid: before openings, removed, added, and where the result goes
  const fg = faces.reduce((t, f) => t + f.gross, 0), ends2 = ends.a.gross + ends.b.gross + cuts;
  const poly = pieces.reduce((t, pc) => t + area(pc), 0);
  const solid = fg + ends2 + 2 * poly;
  const removed = faces.reduce((t, f) => t + f.openings, 0) + ends.a.doorCut + ends.b.doorCut
    + (slab ? pieces.reduce((t, pc) => t + area(inSlab(pc, slab)), 0) * (reachesTop ? 2 : 1) : 0);
  const added = jambs.reduce((t, j) => t + j.area, 0) + (head ?? 0);
  const after = solid - removed + added;
  const facesExposed = faces.reduce((t, f) => t + f.net, 0), facesHidden = faces.reduce((t, f) => t + f.union - f.openings, 0);
  const topHidden = top ? top.contact : poly - (reachesTop && slab ? pieces.reduce((t, pc) => t + area(inSlab(pc, slab)), 0) : 0);
  const botHidden = bottom ? bottom.contact : poly - (slab ? pieces.reduce((t, pc) => t + area(inSlab(pc, slab)), 0) : 0);
  const hidden = {
    floor: bottom ? 0 : botHidden, ceiling: top ? 0 : topHidden,
    wall: [ends.a, ends.b].filter(e => e.hiddenBy === "wall").reduce((t, e) => t + e.hidden, 0),
    partition: facesHidden + cuts + [ends.a, ends.b].filter(e => e.hiddenBy === "partition").reduce((t, e) => t + e.hidden, 0) + (top ? top.contact : 0) + (bottom ? bottom.contact : 0),
  };
  const exposed = facesExposed + ends.a.exposed + ends.b.exposed + (top?.exposed ?? 0) + (bottom?.exposed ?? 0) + added;
  // ---- unmeasured partitions touching a part (in plan, with their interval meeting the part's): that part is unknown
  const zMeet = (u: Unmeasured, lo: number, hi: number) => Math.min(u.z1, hi) - Math.max(u.z0, lo) >= -GEO_TOL;
  const overlapsPoly = (u: Unmeasured, q: P[]) => { const sh = clipConvex(q, u.poly); return sh.length >= 3 && polyArea(sh) > GEO_TOL; };
  const edgeOf = (e: "a" | "b"): [P, P] => { const pc = e === "a" ? pieces[0]! : pieces[pieces.length - 1]!; return e === "a" ? [pc[3]!, pc[0]!] : [pc[1]!, pc[2]!]; };
  const near: SurfaceNumbers["near"] = { a: [], b: [], top: [], bottom: [], jambs: [], head: [] };
  for (const um of unmeasured) {
    for (const e of ["a", "b"] as const) { const [q0, q1] = edgeOf(e); if (zMeet(um, z0, z1) && touches(q0, q1, um.poly)) near[e].push(um.id); }
    if (top && zMeet(um, z1, z1) && pieces.some(pc => overlapsPoly(um, pc))) near.top.push(um.id);
    if (bottom && zMeet(um, z0, z0) && pieces.some(pc => overlapsPoly(um, pc))) near.bottom.push(um.id);
    if (slab && dh > GEO_TOL) {
      for (const [s0, keep] of [[slab.s0, -1], [slab.s1, 1]] as const) for (const pc of pieces) {
        if (!(Math.max(...pc.map(q => keep * (dot(sub(q, p.a), u) - s0))) > GEO_TOL)) continue;
        const c = chordPts(pc, p.a, u, s0);
        if (c && zMeet(um, z0, hd) && touches(c[0], c[1], um.poly) && !near.jambs.includes(um.id)) near.jambs.push(um.id);
      }
      if (head !== null && zMeet(um, hd, hd) && pieces.some(pc => overlapsPoly(um, inSlab(pc, slab)))) near.head.push(um.id);
      // a drawn outline reaching into the doorway's opening touches its jambs / head too
      if (zMeet(um, z0, hd) && pieces.some(pc => overlapsPoly(um, inSlab(pc, slab)))) { if (jambs.length && !near.jambs.includes(um.id)) near.jambs.push(um.id); if (head !== null && !near.head.includes(um.id)) near.head.push(um.id); }
    }
  }
  // ---- a niche reaching another surface opens into it by its unknown depth: that surface is not known (Codex C3b.2-2)
  const niche: SurfaceNumbers["niche"] = { a: false, b: false, top: false, bottom: false, jambs: false, head: false };
  const nc = p.niche;
  if (nc) {
    const n0 = nc.offset, n1 = nc.offset + nc.width, m0 = nc.sill, m1 = nc.sill + nc.height, T = GEO_TOL;
    for (const e of ["a", "b"] as const) { const [q0, q1] = edgeOf(e), s0 = dot(sub(q0, p.a), u), s1 = dot(sub(q1, p.a), u); niche[e] = Math.min(n1, Math.max(s0, s1)) - Math.max(n0, Math.min(s0, s1)) >= -T; }
    niche.top = !!top && Math.abs(m1 - z1) <= T;
    niche.bottom = !!bottom && Math.abs(m0 - z0) <= T;
    if (slab && dh > T) {
      const zOver = Math.min(m1, hd) - Math.max(m0, z0) >= -T;
      niche.jambs = jambs.length > 0 && zOver && [slab.s0, slab.s1].some(x => x >= n0 - T && x <= n1 + T);
      niche.head = head !== null && hd >= m0 - T && hd <= m1 + T && Math.min(n1, slab.s1) - Math.max(n0, slab.s0) >= -T;
    }
  }
  return { near, niche, ends, cuts, top, bottom, jambs, head, boundary: { solid, removed, added, after, exposed, hidden } };
}
