// QuoteMaister Geometry Engine v2 — independent oracle for Stage C3c (what the partitions leave of the room). No lib/
// imports. Different derivations from the engine on purpose:
//   - floor / ceiling: the room polygon (exact shoelace) minus the SUM of the touching material polygons (the engine
//     takes one union); the sum equals the union only because solids never overlap, which is asserted separately
//     (pairwise intersection volume of all solids = 0, exact convex clipping × interval overlap);
//   - walls: each wall plane with its openings and EVERY boundary face of every solid lying on the wall line (ends,
//     faces, whatever their junction category) as coverers, by exact cell decomposition — the engine uses C3a's end
//     contacts and C3b.1's face stretches instead;
//   - net air volume: an integral over horizontal slices (all z breakpoints), room area minus the cross-section of the
//     solids at mid-slice — the engine subtracts summed volumes.
// Exact rationals throughout; square-root lengths to 2^-120.
import { Q } from "./measureOracle.mjs";
import { qa } from "./partitionOracle.mjs";
import { oracleParts } from "./surfaceOracle.mjs";

const { P, sub, cross, norm, rq, Z } = qa;
const { parea, clipConvexQ, solidOf, material, verticalRegions, verticalCover, onLine } = oracleParts;
const T = Q.of(1e-6), HALFQ = new Q(1n, 2n), ONE = new Q(1n);
const minQ = (a, b) => (a.cmp(b) <= 0 ? a : b), maxQ = (a, b) => (a.cmp(b) >= 0 ? a : b);
const roomArea = geo => { let s = Z; for (const w of geo.walls) s = s.add(cross(P(w.a), P(w.b))); return s.mul(HALFQ).abs(); };
/** Area of a piece inside its doorway slab (the piece less its material outside the slab). */
const inDoor = (S, pc) => parea(pc).sub(material(S, pc, true).reduce((t, q) => t.add(parea(q)), Z));

export function roomOracle(geo, O, X) {
  const H = Q.of(geo.height), A = roomArea(geo);
  const all = geo.partitions.map((_, i) => (O[i].problems.length ? null : solidOf(geo, O, X, i)));
  const measured = all.map((S, i) => (S && X.per[i].pieces ? S : null));
  // ---- floor and ceiling: sums of the touching material
  const sideOf = side => {
    let covered = Z, finish = Z, glass = Z;
    measured.forEach(S => {
      if (!S) return;
      const on = side === "floor" ? S.z0.abs().cmp(T) <= 0 : S.z1.sub(H).abs().cmp(T) <= 0;
      if (!on) return;
      const cut = side === "floor" ? !!S.door : !!S.door && S.door.hd.cmp(S.z1) >= 0;
      const a = S.pieces.reduce((t, pc) => t.add(cut ? parea(pc).sub(inDoor(S, pc)) : parea(pc)), Z);
      covered = covered.add(a); if (S.glass) glass = glass.add(a); else finish = finish.add(a);
    });
    return { total: A.num(), covered: covered.num(), finish: finish.num(), glass: glass.num(), exposed: A.sub(covered).num() };
  };
  // ---- walls: every solid's boundary faces on the wall line, and the openings, as coverers
  const V = all.map(S => (S ? verticalRegions(S) : []));
  const walls = geo.walls.map(w => {
    const a = P(w.a), b = P(w.b), Vw = sub(b, a), V2 = Vw.x.mul(Vw.x).add(Vw.y.mul(Vw.y)), L = rq(norm(Vw));
    const R = { a, b, V: Vw, V2, tOf: q => { const d = sub(q, a); return d.x.mul(Vw.x).add(d.y.mul(Vw.y)).div(V2); }, rect: { x0: Z, x1: ONE, y0: Z, y1: H }, holes: [] };
    const coverers = geo.openings.filter(o => o.wallId === w.id).map(o => ({ rect: { x0: maxQ(Z, Q.of(o.offset).div(L)), x1: minQ(ONE, Q.of(o.offset).add(Q.of(o.width)).div(L)), y0: maxQ(Z, Q.of(o.sill)), y1: minQ(H, Q.of(o.sill).add(Q.of(o.height))) }, holes: [], by: "opening" }));
    V.forEach((list, k) => { for (const C of list) { if (C.cat === "jamb") continue; const c = onLine(R, C.a, C.b, C.rect, C.holes, X.per[k].pieces ? "partition" : "unresolved"); if (c) coverers.push(c); } });
    const r = verticalCover(R, coverers), l = Math.sqrt(V2.num()), by = Object.fromEntries(Object.entries(r.by).map(([k, v]) => [k, v.num() * l]));
    const cov = Object.values(by).reduce((t, x) => t + x, 0);
    // which partitions lie along this wall with a face (the face side), for the statuses
    const faces = [];
    V.forEach((list, k) => { for (const C of list) if (C.cat.startsWith("face") && X.per[k].pieces && onLine(R, C.a, C.b, C.rect, C.holes, "x")) faces.push({ id: geo.partitions[k].id, side: C.cat === "face+" ? 1 : -1 }); });
    return { id: w.id, total: r.area.num() * l, exposed: r.area.num() * l - cov, by, faces };
  });
  // ---- volumes, pairwise overlaps, net air by slices
  const volume = measured.map(S => {
    if (!S) return null;
    const h = S.z1.sub(S.z0), full = S.pieces.reduce((t, pc) => t.add(parea(pc).mul(h)), Z);
    if (!S.door) return full.num();
    return full.sub(S.pieces.reduce((t, pc) => t.add(inDoor(S, pc).mul(S.door.hd.sub(S.z0))), Z)).num();
  });
  let overlap = 0;
  for (let i = 0; i < measured.length; i++) for (let j = i + 1; j < measured.length; j++) {
    const S1 = measured[i], S2 = measured[j];
    if (!S1 || !S2) continue;
    const dz = minQ(S1.z1, S2.z1).sub(maxQ(S1.z0, S2.z0));
    if (dz.cmp(Z) <= 0) continue;
    for (const p1 of S1.pieces) for (const p2 of S2.pieces) { const c = clipConvexQ(p1, p2); if (c.length >= 3) overlap += parea(c).mul(dz).num(); }
  }
  const zs = [Z, H, ...measured.flatMap(S => (S ? [S.z0, S.z1, ...(S.door ? [S.door.hd] : [])] : []))].filter(z => z.cmp(Z) >= 0 && z.cmp(H) <= 0);
  const uz = [...new Map(zs.map(z => [`${z.n}/${z.d}`, z])).values()].sort((x, y) => x.cmp(y));
  let air = Z;
  for (let k = 0; k + 1 < uz.length; k++) {
    const zm = uz[k].add(uz[k + 1]).mul(HALFQ), dz = uz[k + 1].sub(uz[k]);
    let cs = Z;
    for (const S of measured) {
      if (!S || zm.cmp(S.z0) <= 0 || zm.cmp(S.z1) >= 0) continue;
      const cut = S.door && zm.cmp(S.door.hd) < 0;
      cs = cs.add(S.pieces.reduce((t, pc) => t.add(cut ? parea(pc).sub(inDoor(S, pc)) : parea(pc)), Z));
    }
    air = air.add(A.sub(cs).mul(dz));
  }
  return { floor: sideOf("floor"), ceiling: sideOf("ceiling"), walls, volume, overlap, air: air.num(), gross: A.mul(H).num() };
}
