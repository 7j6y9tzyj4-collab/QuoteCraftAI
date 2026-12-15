// QuoteMaister Geometry Engine v2 — independent oracle for Stage C3a (partition geometry). No lib/ imports.
// Different derivations from the engine on purpose:
//   - the engine intersects each face line with the wall line; the oracle WALKS ALONG THE WALL from the end point to
//     the point whose signed distance from the axis is ±t/2 (μ = σ(t/2)|D||d| / (D × d)), in exact rationals;
//   - the chord on the wall is checked against t/|sin θ| and the footprint area against t·ℓ (both ends mitred or
//     square, the mitres cancel);
//   - containment by exact orientation tests (corners inside, no proper edge crossings, no room corner inside the
//     footprint) instead of the engine's clipped-area deficit;
//   - partition overlap by the convex hull of the intersection points (vertices inside the other + edge crossings)
//     instead of the engine's Sutherland–Hodgman clipping;
//   - its own reading of the migration record for partition coverage.
// Lengths with a square root (|D|, |d|) are taken to 2^-200 (sqrtQ), far below every tolerance.
import { Q, sqrtQ } from "./measureOracle.mjs";

const RB = 120n, RONE = 1n << RB;
/** A rational rounded down to 2^-120: keeps denominators small where a division would make them grow. */
const rqf = q => { const t = q.n * RONE, r = t / q.d; return new Q(t % q.d !== 0n && t < 0n ? r - 1n : r, RONE); };
const Z = new Q(0n), TOL = Q.of(1e-6), TOL2 = TOL.mul(TOL), HALF = new Q(1n, 2n);
const P = p => ({ x: Q.of(p.x), y: Q.of(p.y) });
const sub = (a, b) => ({ x: a.x.sub(b.x), y: a.y.sub(b.y) });
const addp = (a, b) => ({ x: a.x.add(b.x), y: a.y.add(b.y) });
const scale = (a, k) => ({ x: a.x.mul(k), y: a.y.mul(k) });
const cross = (a, b) => a.x.mul(b.y).sub(a.y.mul(b.x));
const dot = (a, b) => a.x.mul(b.x).add(a.y.mul(b.y));
const norm = a => sqrtQ(dot(a, a));
const sgn = q => q.cmp(Z);
const minQ = (a, b) => (a.cmp(b) <= 0 ? a : b), maxQ = (a, b) => (a.cmp(b) >= 0 ? a : b);
/** Squared distance from p to segment ab, exactly. */
function segDist2(p, a, b) {
  const ab = sub(b, a), l2 = dot(ab, ab);
  let t = l2.cmp(Z) > 0 ? rqf(dot(sub(p, a), ab).div(l2)) : Z;
  t = maxQ(Z, minQ(new Q(1n), t));
  const d = sub(p, addp(a, scale(ab, t)));
  return dot(d, d);
}
const num = q => q.num();
// irrational lengths keep growing denominators through products: every value carrying a square root is rounded to
// 2^-120 (≈ 7.5e-37), still 30 orders below every tolerance, so the oracle stays exact for all practical purposes
const BITS = 120n, ONE = 1n << BITS;
const rq = q => { const t = q.n * ONE, r = t / q.d; return new Q(t % q.d !== 0n && (t < 0n) ? r - 1n : r, ONE); };
const rp = p => ({ x: rq(p.x), y: rq(p.y) });

/** Point strictly inside / on boundary (within TOL) / outside a simple polygon (exact ray crossing + distances). */
export function where(pt, poly) {
  for (let i = 0; i < poly.length; i++) if (segDist2(pt, poly[i], poly[(i + 1) % poly.length]).cmp(TOL2) <= 0) return "on";
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y.cmp(pt.y) > 0) !== (b.y.cmp(pt.y) > 0)) {
      // pt.x < x of the edge at pt.y, without dividing: (pt.x − a.x)(b.y − a.y) vs (b.x − a.x)(pt.y − a.y)
      const l = pt.x.sub(a.x).mul(b.y.sub(a.y)), r = b.x.sub(a.x).mul(pt.y.sub(a.y));
      if (sgn(b.y.sub(a.y)) > 0 ? l.cmp(r) < 0 : l.cmp(r) > 0) c = !c;
    }
  }
  return c ? "in" : "out";
}
/** Two segments cross properly, every endpoint farther than TOL from the other segment's line. */
function properCross(a, b, c, d) {
  const o1 = cross(sub(b, a), sub(c, a)), o2 = cross(sub(b, a), sub(d, a)), o3 = cross(sub(d, c), sub(a, c)), o4 = cross(sub(d, c), sub(b, c));
  if (!(sgn(o1) * sgn(o2) < 0 && sgn(o3) * sgn(o4) < 0)) return false;
  return [segDist2(c, a, b), segDist2(d, a, b), segDist2(a, c, d), segDist2(b, c, d)].every(x => x.cmp(TOL2) > 0);
}

/** The oracle's partition: problems, extent, ends, corners, area, contacts, zones. */
export function partitionOracle(geo, p) {
  const problems = [], H = geo.height, hp = p.height ?? H;
  if (!(Number.isFinite(hp) && hp > 0 && hp <= H + 1e-6)) problems.push("height");
  let z0 = 0;
  if (p.float !== undefined) { if (!(typeof p.float === "number" && Number.isFinite(p.float) && p.float > 0 && p.float <= hp + 1e-6)) problems.push("float"); else z0 = Math.max(0, hp - p.float); }
  const z1 = Math.min(hp, H);
  const A = P(p.a), B = P(p.b), D = sub(B, A), L = rq(norm(D)), t = Q.of(p.thickness), ht = t.mul(HALF);
  const nrm = rp({ x: Z.sub(D.y).div(L), y: D.x.div(L) });                      // left normal, unit (to 2^-200)
  const ends = [], corner = {}, axisS = {}, contacts = [];
  for (const which of ["a", "b"]) {
    const E = which === "a" ? A : B, raw = p[which];
    let kind = "free", wall = null, gap2 = null;
    for (const w of geo.walls) { const d2 = segDist2(E, P(w.a), P(w.b)); if (gap2 === null || d2.cmp(gap2) < 0) gap2 = d2; if (d2.cmp(TOL2) <= 0 && !wall) wall = w; }
    const onWalls = geo.walls.filter(w => segDist2(E, P(w.a), P(w.b)).cmp(TOL2) <= 0).length;
    if (onWalls > 1 || geo.walls.some(w => { const v = sub(E, P(w.a)); return dot(v, v).cmp(TOL2) <= 0; })) kind = "corner"; else if (wall) kind = "wall";
    let angle = null;
    for (const s of [1, -1]) { corner[which + s] = rp(addp(E, scale(nrm, s === 1 ? ht : Z.sub(ht)))); axisS[which + s] = Z; }
    if (kind === "corner") problems.push("end-corner");
    if (kind === "wall") {
      const W0 = P(wall.a), d = sub(P(wall.b), W0), dl = rq(norm(d)), cr = cross(D, d);
      const sinT = Math.abs(num(cr)) / (num(L) * num(dl));
      angle = Math.asin(Math.min(1, sinT)) * 180 / Math.PI;
      if (sinT < Math.sin(Math.PI / 180)) problems.push("mitre");
      else {
        const rs = [];
        for (const s of [1, -1]) {
          // walk along the wall line W0 + μ·d/|d| to the point whose signed distance from the axis is σ·t/2:
          // (D × (W0 − A) + μ·(D × d)/|d|) / |D| = σ t/2  →  μ = (σ(t/2)|D| − D × (W0 − A))·|d| / (D × d)
          // (an end within 1e-6" of the wall joins the wall line itself: no sliver is left between them)
          const mu = (s === 1 ? ht : Z.sub(ht)).mul(L).sub(cross(D, sub(W0, A))).mul(dl).div(cr);
          const X = rp(addp(W0, scale(d, mu.div(dl))));
          corner[which + s] = X;
          axisS[which + s] = rq(dot(sub(X, E), D).div(L));
          rs.push(rq(dot(sub(X, W0), d).div(dl)));
        }
        // the chord on the wall: t / |sin θ| = t·|D||d| / |D × d|
        const chord = rq(t.mul(L).mul(dl).div(cr.abs())), r0 = minQ(rs[0], rs[1]), r1 = maxQ(rs[0], rs[1]);
        if (Math.abs(num(r1.sub(r0)) - num(chord)) > 1e-9 * Math.max(1, num(chord))) throw new Error("oracle: chord identity failed");
        if (r0.cmp(Z.sub(TOL)) < 0 || r1.cmp(dl.add(TOL)) > 0) problems.push("mitre");
        contacts.push({ wallId: wall.id, end: which, along: [maxQ(Z, r0), minQ(dl, r1)], up: [z0, z1] });
      }
    }
    ends.push({ end: which, kind, wallId: kind === "wall" ? wall.id : null, angleDeg: angle, gap: Math.sqrt(Math.max(0, num(gap2))) });
    void raw;
  }
  for (const s of [1, -1]) if (num(L.add(axisS["b" + s]).sub(axisS["a" + s])) <= 1e-6) problems.push("mitre");
  const zone = e => { const lo = minQ(axisS[e + "1"], axisS[e + "-1"]), hi = maxQ(axisS[e + "1"], axisS[e + "-1"]); return e === "a" ? [lo, hi] : [L.add(lo), L.add(hi)]; };
  const zones = { a: zone("a"), b: zone("b") };
  for (const f of [p.door, p.niche]) {
    if (!f) continue;
    const f0 = Q.of(f.offset), f1 = f0.add(Q.of(f.width));
    for (const z of [zones.a, zones.b]) if (num(z[1].sub(z[0])) > 1e-6 && num(f0.sub(z[1])) < -1e-6 && num(f1.sub(z[0])) > 1e-6) problems.push("door");
  }
  if (p.door && z0 > 1e-6) problems.push("door");
  for (const c of contacts) {
    const atEnd = p.door && (c.end === "a" ? p.door.offset <= 1e-6 : num(Q.of(p.door.offset).add(Q.of(p.door.width)).sub(L)) >= -1e-6);
    if (atEnd) c.up = [Math.max(z0, p.door.height), z1];
    c.area = maxQ(Z, c.along[1].sub(c.along[0])).mul(Q.of(Math.max(0, c.up[1] - c.up[0])));
  }
  const corners = [corner.a1, corner.b1, corner["b-1"], corner["a-1"]];
  const area = shoelace(corners);
  // the mitres cancel about where the axis meets the wall line: area = t × (axis between those points / free ends)
  const mid = e => axisS[e + "1"].add(axisS[e + "-1"]).mul(HALF);
  const areaTL = t.mul(L.add(mid("b")).sub(mid("a")));
  // containment, exactly: every corner inside or on the outline, no proper crossing, no room corner inside — only
  // for a defined footprint (no corner end, no unmeasurable joint)
  const room = geo.walls.map(w => P(w.a)), jointBad = problems.includes("end-corner") || problems.includes("mitre");
  const outside = !jointBad && (corners.some(c => where(c, room) === "out")
    || corners.some((c, i) => room.some((r, j) => properCross(c, corners[(i + 1) % 4], r, room[(j + 1) % room.length])))
    || room.some(r => where(r, corners) === "in"));
  if (outside) problems.push("outside");
  // walls reached: an end on it; if unmeasurable, the square-ended rectangle or the footprint within 1e-6"
  const sq = [addp(A, scale(nrm, ht)), addp(B, scale(nrm, ht)), addp(B, scale(nrm, Z.sub(ht))), addp(A, scale(nrm, Z.sub(ht)))];
  const seg = w => [P(w.a), P(w.b)];
  const touchWalls = geo.walls.filter(w => [A, B].some(E => segDist2(E, P(w.a), P(w.b)).cmp(TOL2) <= 0)
    || (problems.length > 0 && (polyGapF(sq, seg(w)) <= 1e-6 || (!jointBad && polyGapF(corners, seg(w)) <= 1e-6)))).map(w => w.id);
  return { problems: [...new Set(problems)], z0, z1, ends, corners, area, areaTL, contacts, zones, L, touchWalls, outside, glass: p.glass !== undefined };
}

export function shoelace(pts) { let s = Z; for (let i = 0; i < pts.length; i++) s = s.add(cross(pts[i], pts[(i + 1) % pts.length])); return s.abs().mul(HALF); }

/** Area of the intersection of two convex polygons: the hull of all candidate points, exactly. */
export function convexOverlap(A, B) {
  const insideC = (p, poly) => {                                      // inside or on a convex polygon (either winding)
    let pos = false, neg = false;
    for (let i = 0; i < poly.length; i++) { const s = sgn(cross(sub(poly[(i + 1) % poly.length], poly[i]), sub(p, poly[i]))); if (s > 0) pos = true; if (s < 0) neg = true; }
    return !(pos && neg);
  };
  const pts = [...A.filter(p => insideC(p, B)), ...B.filter(p => insideC(p, A))];
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
    const a = A[i], b = A[(i + 1) % A.length], c = B[j], d = B[(j + 1) % B.length];
    const r = sub(b, a), s = sub(d, c), den = cross(r, s);
    if (sgn(den) === 0) continue;
    const tt = rqf(cross(sub(c, a), s).div(den)), uu = rqf(cross(sub(c, a), r).div(den));
    if (tt.cmp(Z) >= 0 && tt.cmp(new Q(1n)) <= 0 && uu.cmp(Z) >= 0 && uu.cmp(new Q(1n)) <= 0) pts.push(addp(a, scale(r, tt)));
  }
  if (pts.length < 3) return { area: Z, width: 0, hull: [] };
  const srt = [...pts].sort((p, q) => p.x.cmp(q.x) || p.y.cmp(q.y));
  const half = arr => { const h = []; for (const p of arr) { while (h.length >= 2 && sgn(cross(sub(h[h.length - 1], h[h.length - 2]), sub(p, h[h.length - 2]))) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  const hull = [...half(srt), ...half([...srt].reverse())];
  if (hull.length < 3) return { area: Z, width: 0, hull: [] };
  // smallest width: for each hull edge, the farthest hull point from its line (exact cross / float length)
  let width = Infinity;
  for (let i = 0; i < hull.length; i++) { const a = hull[i], e = sub(hull[(i + 1) % hull.length], a), l = Math.sqrt(num(dot(e, e))); if (l <= 1e-12) continue; width = Math.min(width, Math.max(...hull.map(q => Math.abs(num(cross(e, sub(q, a)))) / l))); }
  return { area: shoelace(hull), width: Number.isFinite(width) ? width : 0, hull };
}
/** Smallest distance between two polygons' edges (floats; 0 when edges cross). */
export function polyGapF(A, B) {
  const f = p => ({ x: num(p.x), y: num(p.y) });
  const a = A.map(f), b = B.map(f);
  const sd = (p, u, v) => { const dx = v.x - u.x, dy = v.y - u.y, l2 = dx * dx + dy * dy, t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - u.x) * dx + (p.y - u.y) * dy) / l2)) : 0; return Math.hypot(p.x - u.x - t * dx, p.y - u.y - t * dy); };
  let g = Infinity;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    const p0 = a[i], p1 = a[(i + 1) % a.length], q0 = b[j], q1 = b[(j + 1) % b.length];
    const o = (u, v, w) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
    if (o(p0, p1, q0) * o(p0, p1, q1) < 0 && o(q0, q1, p0) * o(q0, q1, p1) < 0) return 0;
    g = Math.min(g, sd(p0, q0, q1), sd(p1, q0, q1), sd(q0, p0, p1), sd(q1, p0, p1));
  }
  return g;
}
/** Junction kind from the decision Q4 table: footprint overlap / touch / gap × vertical overlap / touch / gap. */
export function junctionOracle(X, Y) {
  const sh = convexOverlap(X.corners, Y.corners), ov = num(sh.area), over = sh.width > 1e-6;
  const gap = over ? 0 : polyGapF(X.corners, Y.corners);
  const v = Math.min(X.z1, Y.z1) - Math.max(X.z0, Y.z0);
  const vo = v > 1e-6, vt = Math.abs(v) <= 1e-6;
  const kind = over ? (vo ? "volume-overlap" : vt ? "horizontal-contact" : "separated") : gap <= 1e-6 ? (vo ? "vertical-contact" : vt ? "line-contact" : "separated") : "separated";
  const amb = x => x > 1e-7 && x < 1e-5;
  return { kind, overlapArea: over ? ov : 0, gap, ambiguous: amb(sh.width) || amb(gap) || amb(Math.abs(v)) };
}
/** The record's partition coverage, read from its data. */
export function partitionCoverage(record, geo) {
  const ok = new Set(["migrated", "adjusted"]), per = new Map(), owner = new Map(), thicknessDefault = new Set();
  let missing = false;
  const glassIds = new Set((geo?.partitions ?? []).filter(p => p.glass !== undefined).map(p => p.id));
  for (const e of record?.sources ?? []) if (e.ref.kind === "partition" && e.ref.sub === undefined) for (const t of e.targets ?? []) if (t.kind === "partition") owner.set(e.ref.occurrence, t.id);
  const mark = (id, why) => per.set(id, [...(per.get(id) ?? []), why]);
  for (const e of record?.sources ?? []) {
    if (e.ref.kind === "collection" && e.ref.sub === "walls") { missing = true; continue; }
    if (e.ref.kind !== "partition") continue;
    const id = owner.get(e.ref.occurrence);
    if (e.ref.sub === undefined) {
      if (id === undefined) { missing = true; continue; }
      if (e.disposition === "partial") mark(id, "partial");
      if ((e.reasons ?? []).some(r => r.code === "thickness-default")) thicknessDefault.add(id);
      if (glassIds.has(id) && (e.reasons ?? []).some(r => r.code === "thickness-default")) mark(id, "glass-thickness");
    } else if (!ok.has(e.disposition)) { if (id === undefined) missing = true; else mark(id, `feature:${e.ref.sub}`); }
  }
  return { per, missing, thicknessDefault };
}

export const qa = { P, sub, addp, scale, cross, dot, norm, rq, rp, segDist2, num, Z, HALF, TOL };
