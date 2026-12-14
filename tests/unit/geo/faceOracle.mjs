// QuoteMaister Geometry Engine v2 — independent oracle for Stage C3b.1 (vertical faces of partitions). No lib/ imports.
// Different derivations from the engine on purpose:
//   - the face length is the Euclidean length of each piece's face edge (|e1 − e0|, exact to 2^-120), never the
//     difference of axis projections the engine uses;
//   - the subtracted area is the union by INCLUSION–EXCLUSION over every subset of the clipped rectangles (exact
//     rationals), not a sweep; the per-face overlap is Σ in-face − union;
//   - an opening is "outside" when no single piece's face stretch contains it within 1e-6", decided in exact rationals;
//   - a contact along a room wall or another partition: the face edge's END POINTS are tested against the other
//     segment's LINE (the engine tests the other segment's end points against the face line), overlap measured on the
//     other segment.
// Input: the C3a / C3a.1 / C3a.2 oracles' results (partitionOracle per partition, resolveOracle's per entry).
import { Q } from "./measureOracle.mjs";
import { qa, where } from "./partitionOracle.mjs";

const { P, sub, cross, dot, norm, rq, segDist2, Z } = qa;
const T = Q.of(1e-6), T2 = T.mul(T);
const maxQ = (a, b) => (a.cmp(b) >= 0 ? a : b), minQ = (a, b) => (a.cmp(b) <= 0 ? a : b);
const area = r => (r.x1.cmp(r.x0) > 0 && r.y1.cmp(r.y0) > 0 ? r.x1.sub(r.x0).mul(r.y1.sub(r.y0)) : Z);
const meet = (a, b) => ({ x0: maxQ(a.x0, b.x0), x1: minQ(a.x1, b.x1), y0: maxQ(a.y0, b.y0), y1: minQ(a.y1, b.y1) });

/** Union area of rectangles by inclusion–exclusion (subsets with an empty intersection are pruned). */
export function unionIE(rects) {
  const rs = rects.filter(r => area(r).cmp(Z) > 0);
  let total = Z;
  const walk = (start, cur, k) => {
    for (let i = start; i < rs.length; i++) {
      const nx = cur ? meet(cur, rs[i]) : rs[i], a = area(nx);
      if (a.cmp(Z) <= 0) continue;
      total = k % 2 ? total.sub(a) : total.add(a);
      walk(i + 1, nx, k + 1);
    }
  };
  walk(0, null, 0);
  return total;
}
/** Length of face edge a–b lying on segment c–d: the stretch of a–b between c and d's projections, whose two end points
 *  are within 1e-6" of the SEGMENT c–d (exact squared distances). Symmetric in extent: far ends never matter. */
function along(a, b, c, d) {
  const ab = sub(b, a), l2 = dot(ab, ab);
  if (l2.cmp(T2) <= 0) return 0;
  const tc = dot(sub(c, a), ab).div(l2), td = dot(sub(d, a), ab).div(l2);
  const lo = maxQ(Z, minQ(tc, td)), hi = minQ(new Q(1n), maxQ(tc, td));
  if (hi.cmp(lo) <= 0) return 0;
  const len = hi.sub(lo).num() * Math.sqrt(l2.num());
  if (len <= 1e-6) return 0;
  const pt = t => ({ x: a.x.add(ab.x.mul(t)), y: a.y.add(ab.y.mul(t)) });
  return segDist2(pt(lo), c, d).cmp(T2) <= 0 && segDist2(pt(hi), c, d).cmp(T2) <= 0 ? len : 0;
}
/** The drawn rectangle of a partition (square ends), exact up to the unit normal (2^-120). */
function drawn(p) {
  const A = P(p.a), B = P(p.b), D = sub(B, A);
  if (!(Number.isFinite(p.thickness) && p.thickness > 0) || dot(D, D).cmp(T2) <= 0) return null;
  const L = rq(norm(D)), k = Q.of(p.thickness).div(new Q(2n)), nx = rq(Z.sub(D.y).mul(k).div(L)), ny = rq(D.x.mul(k).div(L));
  const at = (q, s) => ({ x: s > 0 ? q.x.add(nx) : q.x.sub(nx), y: s > 0 ? q.y.add(ny) : q.y.sub(ny) });
  return [at(A, 1), at(B, 1), at(B, -1), at(A, -1)];
}
/** Segment e0–e1 meets polygon r within 1e-6": by exact point-in-polygon and squared segment distances (qa.segDist2). */
function touch(e0, e1, r) {
  if ([e0, e1].some(q => where(q, r) !== "out")) return true;
  const sg = q => q.cmp(Z);
  for (let j = 0; j < r.length; j++) {
    const c = r[j], d = r[(j + 1) % r.length];
    const o1 = sg(cross(sub(e1, e0), sub(c, e0))), o2 = sg(cross(sub(e1, e0), sub(d, e0))), o3 = sg(cross(sub(d, c), sub(e0, c))), o4 = sg(cross(sub(d, c), sub(e1, c)));
    if (o1 * o2 < 0 && o3 * o4 < 0) return true;
    if ([segDist2(c, e0, e1), segDist2(d, e0, e1), segDist2(e0, c, d), segDist2(e1, c, d)].some(x => x.cmp(T2) <= 0)) return true;
  }
  return false;
}

/** The two faces of partition i, or null when it has no measured pieces. */
export function faceOracle(geo, O, X, i) {
  const p = geo.partitions[i], o = O[i], x = X.per[i];
  if (!x.pieces) return null;
  const A = P(p.a), D = sub(P(p.b), A), L = rq(norm(D)), sOf = q => rq(dot(sub(q, A), D).div(L));
  const z0 = Q.of(o.z0), z1 = Q.of(o.z1), h = z1.sub(z0);
  return [1, -1].map(face => {
    const edges = x.pieces.map(pc => (face === 1 ? [pc[0], pc[1]] : [pc[3], pc[2]]));
    const spans = edges.map(([e0, e1]) => { const a = sOf(e0), b = sOf(e1); return { x0: minQ(a, b), x1: maxQ(a, b), y0: z0, y1: z1 }; });
    const gross = edges.reduce((t, [e0, e1]) => t.add(rq(norm(sub(e1, e0))).mul(h)), Z);
    const raw = [];
    if (p.door) raw.push({ kind: "doorway", by: null, r: { x0: Q.of(p.door.offset), x1: Q.of(p.door.offset).add(Q.of(p.door.width)), y0: z0, y1: minQ(Q.of(p.door.height), z1) } });
    if (p.niche && p.niche.side === face) raw.push({ kind: "niche", by: null, r: { x0: Q.of(p.niche.offset), x1: Q.of(p.niche.offset).add(Q.of(p.niche.width)), y0: Q.of(p.niche.sill), y1: Q.of(p.niche.sill).add(Q.of(p.niche.height)) } });
    for (const st of x.strips) if (st.face === face) raw.push({ kind: "strip", by: st.by, r: { x0: Q.of(st.along[0]), x1: Q.of(st.along[1]), y0: Q.of(st.up[0]), y1: Q.of(st.up[1]) } });
    const outside = raw.some(it => it.kind !== "strip" && !spans.some(sp => it.r.x0.cmp(sp.x0.sub(T)) >= 0 && it.r.x1.cmp(sp.x1.add(T)) <= 0 && it.r.y0.cmp(z0.sub(T)) >= 0 && it.r.y1.cmp(z1.add(T)) <= 0));
    const items = raw.map(it => ({ kind: it.kind, by: it.by, nominal: area(it.r), inFace: spans.reduce((t, sp) => t.add(area(meet(it.r, sp))), Z) }));
    const union = spans.reduce((t, sp) => t.add(unionIE(raw.map(it => meet(it.r, sp)))), Z);
    const overlap = items.reduce((t, it) => t.add(it.inFace), Z).sub(union);
    // contacts the model does not resolve, edge by edge: a room wall first, then another partition's measured outline
    // a partner whose junction with i was resolved (T / butt / L / X, with or without a strip) is not a contact here
    const resolved = k => { const w = X.pairs.get(i < k ? `${i}|${k}` : `${k}|${i}`); return !!w && !w.code && ["t", "butt", "l", "x", "edge"].includes(w.kind); };
    let contact = null;
    const touching = [];
    for (const [e0, e1] of edges) {
      if (!contact && geo.walls.some(w => along(e0, e1, P(w.a), P(w.b)) > 1e-6)) contact = "partition-wall-face";
      O.forEach((ok, k) => {
        if (k === i || resolved(k) || touching.includes(geo.partitions[k].id)) return;
        if (hits(ok, k, e0, e1)) { touching.push(geo.partitions[k].id); contact ??= "face-contact-unmodelled"; }
      });
    }
    function hits(ok, k, e0, e1) {
        if (ok.problems.length) {   // its own geometry failed: the drawn rectangle, any touch, over the room's full height
          const r = drawn(geo.partitions[k]);
          return !!r && Math.max(geo.partitions[k].height ?? geo.height, geo.height) - Math.max(0, o.z0) > 1e-6 && o.z1 > 1e-6 && touch(e0, e1, r);
        }
        if (Math.min(ok.z1, o.z1) - Math.max(ok.z0, o.z0) <= 1e-6) return false;
        return (X.per[k].pieces ?? [ok.corners]).some(pg => pg.some((q, j) => along(e0, e1, q, pg[(j + 1) % pg.length]) > 1e-6));
    }
    return { face, gross: gross.num(), items: items.map(it => ({ ...it, nominal: it.nominal.num(), inFace: it.inFace.num() })), union: union.num(), overlap: overlap.num(), net: gross.sub(union).num(), outside, contact, touching };
  });
}
