// Stage C3c: what the partitions leave of the room (owner, 14 December 2026; plan and decisions Q1–Q4: issue #36).
// Pure; float64, inches. Built only on the approved results of C1–C3b.2 — no second formula for the same geometry:
//   floor     the room polygon (C1) minus ONE union of the material standing on the floor: each partition's measured
//             pieces (C3a.1 / C3a.2) without its doorway slab (a doorway starts at the bottom: the floor shows through);
//   ceiling   the room polygon minus ONE union of the material reaching the ceiling (the doorway slab only when the
//             doorway reaches the top — the C3b.2 rule);
//   walls     per wall, in its plane, ONE union of its openings (C2), the partitions' end contacts (C3a, the doorway cut
//             included) and the stretches where a partition's face lies along the wall (C3b.1's detection, Q3);
//   volume    per partition Σ piece area × interval − its doorway box; a niche (unknown depth) leaves it unknown.
// Nothing is clamped here: a result below 0 by more than 1e-6 is reported as such (the caller makes it unavailable).
import type { P, Partition } from "../types";
import { GEO_TOL, polyArea } from "./partitions";
import { areaOf, unionArea, type Rect } from "./openings";
import { inSlab, unionConvex } from "./surfaces";

const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
const dot = (p: P, q: P) => p.x * q.x + p.y * q.y;
const cross = (p: P, q: P) => p.x * q.y - p.y * q.x;
const len = (p: P) => Math.hypot(p.x, p.y);
const area = (q: P[]) => (q.length >= 3 ? polyArea(q) : 0);

/** One measured partition as C3c sees it. */
export type Solid = { id: string; glass: boolean; p: Partition; pieces: P[][]; z0: number; z1: number };
const axis = (p: Partition) => { const d = sub(p.b, p.a), l = len(d); return { a: p.a, u: { x: d.x / l, y: d.y / l } }; };
const slabOf = (s: Solid) => (s.p.door ? { ...axis(s.p), s0: s.p.door.offset, s1: s.p.door.offset + s.p.door.width } : null);
/** The pieces without the doorway slab: two convex parts per piece (or the piece itself). */
function material(s: Solid, cut: boolean): P[][] {
  const sl = slabOf(s);
  if (!cut || !sl) return s.pieces;
  const half = (poly: P[], c: number, keep: 1 | -1) => {
    const f = (q: P) => keep * (dot(sub(q, sl.a), sl.u) - c), out: P[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!, q = poly[(i + 1) % poly.length]!, fp = f(p), fq = f(q);
      if (fp >= 0) out.push(p);
      if ((fp >= 0) !== (fq >= 0)) { const t = fp / (fp - fq); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
    }
    return out;
  };
  return s.pieces.flatMap(pc => [half(pc, sl.s0, -1), half(pc, sl.s1, 1)]).filter(q => area(q) > 0);
}

export type CoverNumbers = { covered: number; finish: number; glass: number; by: string[] };
/** The floor (z = 0) or ceiling (z = H) material of the solids touching it, as one union (finish and glass apart too). */
export function coverOf(solids: Solid[], side: "floor" | "ceiling", H: number): CoverNumbers {
  const on = solids.filter(s => (side === "floor" ? s.z0 <= GEO_TOL : s.z1 >= H - GEO_TOL));
  const mat = (ss: Solid[]) => ss.flatMap(s => material(s, side === "floor" || (!!s.p.door && s.p.door.height >= s.z1 - GEO_TOL)));
  return { covered: unionConvex(mat(on)), finish: unionConvex(mat(on.filter(s => !s.glass))), glass: unionConvex(mat(on.filter(s => s.glass))), by: on.map(s => s.id) };
}

export type WallStretch = { id: string; along: [number, number]; up: [number, number]; holes: Rect[] };
/** Stretches where a solid's face (an edge parallel to its axis) lies along wall a–b: the overlap along the wall ×
 *  the solid's interval, with its doorway (and a niche on that side) as holes in the wall plane. */
export function faceStretches(s: Solid, wa: P, wb: P): WallStretch[] {
  const W = sub(wb, wa), wl = len(W);
  if (!(wl > GEO_TOL)) return [];
  const wu = { x: W.x / wl, y: W.y / wl }, ax = axis(s.p), out: WallStretch[] = [];
  for (const pc of s.pieces) for (let e = 0; e < pc.length; e++) {
    const q0 = pc[e]!, q1 = pc[(e + 1) % pc.length]!, E = sub(q1, q0), el = len(E);
    if (el <= GEO_TOL || Math.abs(cross(ax.u, E)) > GEO_TOL * el) continue;              // a face edge only
    if (Math.abs(cross(wu, sub(q0, wa))) > GEO_TOL || Math.abs(cross(wu, sub(q1, wa))) > GEO_TOL) continue;
    const t0 = dot(sub(q0, wa), wu), t1 = dot(sub(q1, wa), wu), lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(wl, Math.max(t0, t1));
    if (hi - lo <= GEO_TOL) continue;
    // the solid's own s along its axis maps to the wall's t linearly along this edge
    const s0 = dot(sub(q0, ax.a), ax.u), s1 = dot(sub(q1, ax.a), ax.u), tOf = (sv: number) => t0 + ((sv - s0) / (s1 - s0)) * (t1 - t0);
    const holes: Rect[] = [];
    if (s.p.door) { const a = tOf(s.p.door.offset), b = tOf(s.p.door.offset + s.p.door.width); holes.push({ x0: Math.min(a, b), x1: Math.max(a, b), y0: s.z0, y1: Math.min(s.p.door.height, s.z1) }); }
    out.push({ id: s.id, along: [lo, hi], up: [s.z0, s.z1], holes });
  }
  return out;
}
/** The side (+1 left of a → b, −1 right) of the solid that a stretch on wall a–b belongs to. */
export function stretchSide(s: Solid, wa: P, wb: P): 1 | -1 {
  const ax = axis(s.p), mid = { x: (wa.x + wb.x) / 2, y: (wa.y + wb.y) / 2 };
  return cross(ax.u, sub(mid, ax.a)) > 0 ? 1 : -1;
}

/** The area of one wall covered by openings, end contacts and face stretches — one union in the wall plane. A hole of
 *  a face stretch (its doorway) uncovers the wall there unless something else covers it. */
export function wallCover(L: number, H: number, openings: Rect[], ends: Rect[], stretches: WallStretch[]): { union: number; contacts: number } {
  const clip = (r: Rect): Rect => ({ x0: Math.max(0, r.x0), x1: Math.min(L, r.x1), y0: Math.max(0, r.y0), y1: Math.min(H, r.y1) });
  // a stretch with holes = the stretch rectangle cut into the parts outside its holes (vertical slabs)
  const pieces: Rect[] = [];
  for (const st of stretches) {
    const R: Rect = { x0: st.along[0], x1: st.along[1], y0: st.up[0], y1: st.up[1] };
    const xs = [...new Set([R.x0, R.x1, ...st.holes.flatMap(h => [h.x0, h.x1])].filter(x => x >= R.x0 && x <= R.x1))].sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i++) {
      const xa = xs[i]!, xb = xs[i + 1]!, m = (xa + xb) / 2;
      const hs = st.holes.filter(h => h.x0 <= m && h.x1 >= m).map(h => [Math.max(R.y0, h.y0), Math.min(R.y1, h.y1)] as const).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
      let y = R.y0;
      for (const [a, b] of hs) { if (a > y) pieces.push({ x0: xa, x1: xb, y0: y, y1: a }); y = Math.max(y, b); }
      if (y < R.y1) pieces.push({ x0: xa, x1: xb, y0: y, y1: R.y1 });
    }
  }
  const contactRects = [...ends, ...pieces].map(clip).filter(r => areaOf(r) > 0);
  return { union: unionArea([...openings.map(clip), ...contactRects]), contacts: unionArea(contactRects) };
}

/** A solid's volume: Σ piece area × interval − its doorway box (slab ∩ piece × doorway height). */
export function volumeOf(s: Solid): number {
  const h = s.z1 - s.z0, sl = slabOf(s);
  const full = s.pieces.reduce((t, pc) => t + area(pc) * h, 0);
  if (!sl || !s.p.door) return full;
  const dh = Math.min(s.p.door.height, s.z1) - s.z0;
  return full - s.pieces.reduce((t, pc) => t + area(inSlab(pc, sl)) * dh, 0);
}
