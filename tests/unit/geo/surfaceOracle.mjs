// QuoteMaister Geometry Engine v2 — independent 3D oracle for Stage C3b.2 (the whole boundary of partitions). No lib/
// imports, no engine categories. Different derivation from the engine on purpose:
//   - every measured piece is a SOLID (polygon × [z0, z1]) minus its doorway BOX; its boundary is enumerated face by
//     face: each polygon edge × the interval (minus the box's trace on it, minus a niche opening), the box's own new
//     faces (two jamb planes, the head), the top and bottom polygons (minus the box where it reaches them);
//   - what covers a face is found geometrically, not from junction kinds: the floor (z = 0), the ceiling (z = H), a
//     room wall on the same line, and EVERY other solid's boundary face lying in the same plane (vertical: same line;
//     horizontal: same height) — so T / butt / L / X contacts, stacked partitions and doorways taking a contact all
//     come out of the same test;
//   - vertical planes by exact cell decomposition (all breakpoints of all rectangles, each cell's midpoint tested
//     against every region), horizontal planes by exact convex clipping in rationals (inclusion–exclusion);
//   - categories from the geometry: an edge parallel to the axis is a face (its side by orientation), any other edge
//     is an end (the lowest / highest along the axis: end a / b; between pieces: an X cut), the box faces are jambs
//     and the head, horizontal faces at z1 / z0 the top / bottom.
// Input: the C3a / C3a.1 / C3a.2 oracles' results. Lengths with square roots are taken to 2^-120.
import { Q } from "./measureOracle.mjs";
import { qa } from "./partitionOracle.mjs";

const { P, sub, cross, dot, norm, rq, Z } = qa;
const T = Q.of(1e-6), T2 = T.mul(T);
const minQ = (a, b) => (a.cmp(b) <= 0 ? a : b), maxQ = (a, b) => (a.cmp(b) >= 0 ? a : b);
const key = q => `${q.n}/${q.d}`;
const uniqSorted = xs => [...new Map(xs.map(q => [key(q), q])).values()].sort((a, b) => a.cmp(b));
const HALFQ = new Q(1n, 2n);

// ---- planar convex polygons in rationals --------------------------------------------------------------------------
const sarea = poly => { let s = Z; for (let i = 0; i < poly.length; i++) s = s.add(cross(poly[i], poly[(i + 1) % poly.length])); return s.mul(HALFQ); };
const parea = poly => (poly.length < 3 ? Z : sarea(poly).abs());
/** Clip `poly` to the half-plane {q : f(q) ≥ 0}, f affine (exact). */
function clipHalf(poly, f) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], fp = f(p), fq = f(q), ip = fp.cmp(Z) >= 0, iq = fq.cmp(Z) >= 0;
    if (ip) out.push(p);
    if (ip !== iq) { const t = fp.div(fp.sub(fq)); out.push({ x: rq(p.x.add(q.x.sub(p.x).mul(t))), y: rq(p.y.add(q.y.sub(p.y).mul(t))) }); }
  }
  return out;
}
function clipConvexQ(subject, clip) {
  const ccw = sarea(clip).cmp(Z) > 0 ? 1 : -1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) { const a = clip[i], b = clip[(i + 1) % clip.length]; out = clipHalf(out, q => { const c = cross(sub(b, a), sub(q, a)); return ccw > 0 ? c : Z.sub(c); }); }
  return out;
}
function unionQ(polys) {
  const ps = polys.filter(q => parea(q).cmp(Z) > 0);
  let total = Z;
  const walk = (start, cur, k) => { for (let i = start; i < ps.length; i++) { const nx = cur ? clipConvexQ(cur, ps[i]) : ps[i], a = parea(nx); if (a.cmp(Q.of(1e-12)) <= 0) continue; total = k % 2 ? total.sub(a) : total.add(a); walk(i + 1, nx, k + 1); } };
  walk(0, null, 0);
  return total;
}

// ---- the solids ---------------------------------------------------------------------------------------------------
/** A partition's solid: its pieces, interval and doorway box (s along D from A: s(q) = (q − A)·D / |D|). */
function solidOf(geo, O, X, i) {
  // a partition whose junctions were not resolved still stands there: its drawn footprint covers what touches it
  // (it is only a coverer — its own surfaces are not reported)
  const p = geo.partitions[i], pieces = X.per[i].pieces ?? (O[i].corners ? [O[i].corners] : null);
  if (!pieces) return null;
  const A = P(p.a), D = sub(P(p.b), A), L = rq(norm(D)), z0 = Q.of(O[i].z0), z1 = Q.of(O[i].z1);
  const sv = q => dot(sub(q, A), D);                        // s × |D| (exact; compared with c × |D|)
  const door = p.door ? { s0: Q.of(p.door.offset).mul(L), s1: Q.of(p.door.offset).add(Q.of(p.door.width)).mul(L), hd: minQ(Q.of(p.door.height), z1) } : null;
  return { i, id: p.id, p, pieces, A, D, L, z0, z1, sv, door, glass: p.glass !== undefined };
}
const below = (S, c) => q => c.sub(S.sv(q));                 // ≥ 0 when s ≤ c
const above = (S, c) => q => S.sv(q).sub(c);
/** The piece's material on a horizontal plane: whole, or without the doorway slab. */
const material = (S, pc, cut) => (cut && S.door ? [clipHalf(pc, below(S, S.door.s0)), clipHalf(pc, above(S, S.door.s1))] : [pc]).filter(q => parea(q).cmp(Z) > 0);

// ---- the boundary of one solid, as regions ---------------------------------------------------------------------
// vertical region: a line (base point B, direction V — any non-zero vector along it), t = (q − B)·V / |V|² ∈ [0, 1] on
// the generating edge, and a list of rectangles in (t, z): one positive rectangle minus holes
function verticalRegions(S) {
  const out = [], d = S.door;
  S.pieces.forEach((pc, k) => {
    for (let e = 0; e < pc.length; e++) {
      const a = pc[e], b = pc[(e + 1) % pc.length], V = sub(b, a), V2 = dot(V, V);
      if (V2.cmp(T2) <= 0) continue;
      const tOf = q => dot(sub(q, a), V).div(V2), holes = [];
      if (d) {
        // the doorway box meets this face over the stretch of the edge with s in [s0, s1]
        const sa = S.sv(a), sb = S.sv(b);
        let lo, hi;
        if (sa.sub(sb).abs().cmp(Q.of(1e-12)) <= 0) { if (sa.cmp(d.s0.sub(T.mul(S.L))) >= 0 && sa.cmp(d.s1.add(T.mul(S.L))) <= 0) { lo = Z; hi = new Q(1n); } }
        else { const t0 = d.s0.sub(sa).div(sb.sub(sa)), t1 = d.s1.sub(sa).div(sb.sub(sa)); lo = maxQ(Z, minQ(t0, t1)); hi = minQ(new Q(1n), maxQ(t0, t1)); }
        if (lo && hi.cmp(lo) > 0 && d.hd.cmp(S.z0) > 0) holes.push({ x0: lo, x1: hi, y0: S.z0, y1: d.hd, what: "door" });
      }
      const parallel = cross(V, S.D).abs().cmp(T.mul(rq(norm(V))).mul(S.L)) <= 0;
      let cat;
      if (parallel) {
        const side = cross(S.D, sub(a, S.A)).cmp(Z) > 0 ? 1 : -1;
        cat = `face${side > 0 ? "+" : "-"}`;
        const n = S.p.niche;
        if (n && n.side === side) {
          const s0 = Q.of(n.offset).mul(S.L), s1 = Q.of(n.offset).add(Q.of(n.width)).mul(S.L), sa = S.sv(a), sb = S.sv(b);
          const t0 = s0.sub(sa).div(sb.sub(sa)), t1 = s1.sub(sa).div(sb.sub(sa)), lo = maxQ(Z, minQ(t0, t1)), hi = minQ(new Q(1n), maxQ(t0, t1));
          if (hi.cmp(lo) > 0) holes.push({ x0: lo, x1: hi, y0: Q.of(n.sill), y1: Q.of(n.sill).add(Q.of(n.height)), what: "niche" });
        }
      } else {
        // an end: which one is told by where it lies along the axis, compared with this piece's other end
        const mid = q => S.sv(q), other = pc.find((q, j) => j !== e && j !== (e + 1) % pc.length);
        const low = mid(a).add(mid(b)).cmp(mid(other).add(mid(pc[(pc.indexOf(other) + 1) % pc.length]))) < 0;
        cat = low ? (k === 0 ? "end-a" : "cut") : (k === S.pieces.length - 1 ? "end-b" : "cut");
      }
      out.push({ S, k, a, b, V, V2, tOf, rect: { x0: Z, x1: new Q(1n), y0: S.z0, y1: S.z1 }, holes, cat });
    }
    // the doorway box's own faces: a jamb plane where material lies beyond it
    if (d && d.hd.cmp(S.z0) > 0) {
      const n = { x: Z.sub(S.D.y), y: S.D.x };
      for (const [c, f] of [[d.s0, below(S, d.s0)], [d.s1, above(S, d.s1)]]) {
        const part = clipHalf(pc, f);
        // material beyond this side by more than 1e-6" (within it the doorway reaches the end: no jamb)
        if (!pc.some(q => f(q).cmp(T.mul(S.L)) > 0) || parea(part).cmp(Z) <= 0) continue;
        // the chord: points of `part` on the plane
        const on = part.filter(q => S.sv(q).sub(c).abs().cmp(Q.of(1e-9)) <= 0);
        if (on.length < 2) continue;
        let a = on[0], b = on[0];
        for (const q of on) { if (dot(sub(q, on[0]), n).cmp(dot(sub(a, on[0]), n)) < 0) a = q; if (dot(sub(q, on[0]), n).cmp(dot(sub(b, on[0]), n)) > 0) b = q; }
        const V = sub(b, a), V2 = dot(V, V);
        if (V2.cmp(T2) <= 0) continue;
        out.push({ S, k, a, b, V, V2, tOf: q => dot(sub(q, a), V).div(V2), rect: { x0: Z, x1: new Q(1n), y0: S.z0, y1: d.hd }, holes: [], cat: "jamb" });
      }
    }
  });
  return out;
}
function horizontalRegions(S) {
  const out = [], d = S.door;
  for (const pc of S.pieces) {
    out.push({ S, z: S.z1, polys: material(S, pc, d && d.hd.cmp(S.z1) >= 0), cat: "top", up: 1 });
    out.push({ S, z: S.z0, polys: material(S, pc, !!d), cat: "bottom", up: -1 });
    if (d && d.hd.cmp(S.z1) < 0) {
      const slabPoly = clipHalf(clipHalf(pc, above(S, d.s0)), below(S, d.s1));
      if (parea(slabPoly).cmp(Z) > 0) out.push({ S, z: d.hd, polys: [slabPoly], cat: "head", up: -1 });
    }
  }
  return out;
}

// ---- coverage ------------------------------------------------------------------------------------------------------
const inRect = (r, x, y) => x.cmp(r.x0) > 0 && x.cmp(r.x1) < 0 && y.cmp(r.y0) > 0 && y.cmp(r.y1) < 0;
const inRegion = (rg, x, y) => inRect(rg.rect, x, y) && !rg.holes.some(h => inRect(h, x, y));
/** Area of region R, and of the part of R covered by each class of coverer (cells of an exact grid). */
function verticalCover(R, coverers) {
  const xs = uniqSorted([R.rect.x0, R.rect.x1, ...R.holes.flatMap(h => [h.x0, h.x1]), ...coverers.flatMap(c => [c.rect.x0, c.rect.x1, ...c.holes.flatMap(h => [h.x0, h.x1])])].filter(x => x.cmp(Z) >= 0 && x.cmp(new Q(1n)) <= 0));
  const ys = uniqSorted([R.rect.y0, R.rect.y1, ...R.holes.flatMap(h => [h.y0, h.y1]), ...coverers.flatMap(c => [c.rect.y0, c.rect.y1, ...c.holes.flatMap(h => [h.y0, h.y1])])].filter(y => y.cmp(R.rect.y0) >= 0 && y.cmp(R.rect.y1) <= 0));
  const res = { area: Z, by: {} };
  for (let i = 0; i + 1 < xs.length; i++) for (let j = 0; j + 1 < ys.length; j++) {
    const mx = xs[i].add(xs[i + 1]).mul(HALFQ), my = ys[j].add(ys[j + 1]).mul(HALFQ);
    if (!inRegion(R, mx, my)) continue;
    const a = xs[i + 1].sub(xs[i]).mul(ys[j + 1].sub(ys[j]));
    res.area = res.area.add(a);
    const c = coverers.find(cv => inRegion(cv, mx, my));
    if (c) res.by[c.by] = (res.by[c.by] ?? Z).add(a);
  }
  return res;   // in t-units × inches: multiply by |V|
}
/** A coverer region on R's line, mapped into R's t coordinate (null when not on the line or not overlapping). */
function onLine(R, a, b, rect, holes, by) {
  const l2 = R.V2;
  for (const q of [a, b]) { const c = cross(R.V, sub(q, R.a)); if (c.mul(c).cmp(T2.mul(l2)) > 0) return null; }
  const ta = R.tOf(a), tb = R.tOf(b), flip = ta.cmp(tb) > 0;
  const map = x => (flip ? ta.sub(x.mul(ta.sub(tb))) : ta.add(x.mul(tb.sub(ta))));   // x ∈ [0, 1] on the coverer → t on R
  const m = r => { const u0 = map(r.x0), u1 = map(r.x1); return { x0: minQ(u0, u1), x1: maxQ(u0, u1), y0: r.y0, y1: r.y1 }; };
  const mr = m(rect);
  if (minQ(mr.x1, new Q(1n)).cmp(maxQ(mr.x0, Z)) <= 0) return null;
  return { rect: mr, holes: holes.map(m), by };
}

/** The part of R's generating edge inside another solid's footprint polygon (open interior), as a coverer over that
 *  solid's interval (minus its doorway box): a face running through another solid is hidden there. */
function insideCover(R, C, pc) {
  // clip the parameter range [0, 1] of R's edge to the convex polygon pc (exact half-plane tests)
  const ccw = sarea(pc).cmp(Z) > 0 ? 1 : -1;
  let lo = Z, hi = new Q(1n);
  for (let i = 0; i < pc.length; i++) {
    const a = pc[i], b = pc[(i + 1) % pc.length], e = sub(b, a);
    const f0 = cross(e, sub(R.a, a)), f1 = cross(e, sub(R.b, a));
    const g0 = ccw > 0 ? f0 : Z.sub(f0), g1 = ccw > 0 ? f1 : Z.sub(f1);       // ≥ 0 inside
    const tol = T.mul(rq(norm(e)));
    if (g0.cmp(tol) <= 0 && g1.cmp(tol) <= 0) return null;                     // on or outside this edge's line
    if (g0.cmp(Z) < 0 || g1.cmp(Z) < 0) {
      const t = g0.div(g0.sub(g1));                                            // where the edge crosses this side's line
      if (g0.cmp(g1) < 0) lo = maxQ(lo, t); else hi = minQ(hi, t);
    }
  }
  if (hi.cmp(lo) <= 0) return null;
  const holes = [];
  if (C.door && C.door.hd.cmp(C.z0) > 0) {
    const sa = C.sv(R.a), sb = C.sv(R.b);
    if (sa.sub(sb).abs().cmp(Q.of(1e-12)) > 0) { const t0 = C.door.s0.sub(sa).div(sb.sub(sa)), t1 = C.door.s1.sub(sa).div(sb.sub(sa)); holes.push({ x0: minQ(t0, t1), x1: maxQ(t0, t1), y0: C.z0, y1: C.door.hd }); }
    else if (sa.cmp(C.door.s0) >= 0 && sa.cmp(C.door.s1) <= 0) holes.push({ x0: lo, x1: hi, y0: C.z0, y1: C.door.hd });
  }
  return { rect: { x0: lo, x1: hi, y0: C.z0, y1: C.z1 }, holes, by: "partition" };
}

/** The whole boundary of every measured partition of the room, split by category and by what covers it. */
export function surfaceOracle(geo, O, X) {
  const H = Q.of(geo.height), solids = geo.partitions.map((_, i) => (O[i].problems.length ? null : solidOf(geo, O, X, i)));
  const V = solids.map(S => (S ? verticalRegions(S) : [])), Hz = solids.map(S => (S ? horizontalRegions(S) : []));
  const walls = geo.walls.map(w => ({ a: P(w.a), b: P(w.b) }));
  return solids.map((S, i) => {
    if (!S || !X.per[i].pieces) return null;
    const cats = {}, add = (cat, total, covered) => {
      const c = (cats[cat] ??= { total: 0, exposed: 0, by: { floor: 0, ceiling: 0, wall: 0, partition: 0, unresolved: 0 } });
      c.total += total; let cov = 0;
      for (const [k, v] of Object.entries(covered)) { c.by[k] += v; cov += v; }
      c.exposed += total - cov;
    };
    for (const R of V[i]) {
      const coverers = [];
      for (const w of walls) { const c = onLine(R, w.a, w.b, { x0: Z, x1: new Q(1n), y0: Q.of(-1e9), y1: Q.of(1e9) }, [], "wall"); if (c) coverers.push(c); }
      V.forEach((list, k) => { if (k === i) return; for (const C of list) { if (Math.min(C.S.z1.num(), S.z1.num()) - Math.max(C.S.z0.num(), S.z0.num()) <= 1e-9) continue; const c = onLine(R, C.a, C.b, C.rect, C.holes, X.per[k].pieces ? "partition" : "unresolved"); if (c) coverers.push(c); } });
      solids.forEach((C, k) => { if (k === i || !C) return; for (const pc of C.pieces) { const c = insideCover(R, C, pc); if (c) { if (!X.per[k].pieces) c.by = "unresolved"; coverers.push(c); } } });
      const r = verticalCover(R, coverers), lenV = Math.sqrt(R.V2.num());
      add(R.cat, r.area.num() * lenV, Object.fromEntries(Object.entries(r.by).map(([k, v]) => [k, v.num() * lenV])));
    }
    for (const R of Hz[i]) {
      const total = R.polys.reduce((t, q) => t.add(parea(q)), Z);
      if (R.cat === "top" && R.z.sub(H).abs().cmp(T) <= 0) { add("top", total.num(), { ceiling: total.num() }); continue; }
      if (R.cat === "bottom" && R.z.abs().cmp(T) <= 0) { add("bottom", total.num(), { floor: total.num() }); continue; }
      // another solid's horizontal face at the same height, facing the other way
      const cover = res => {
        const others = Hz.flatMap((list, k) => (k === i || !!X.per[k].pieces !== res ? [] : list.filter(C => C.up === -R.up && C.z.sub(R.z).abs().cmp(T) <= 0)));
        // and the inside of another solid at that height (a surface running through it)
        const inside = solids.flatMap((C, k) => (k === i || !C || !!X.per[k].pieces !== res || R.z.cmp(C.z0.add(T)) <= 0 || R.z.cmp(C.z1.sub(T)) >= 0 ? [] : C.pieces.flatMap(pc => material(C, pc, C.door && R.z.cmp(C.door.hd) < 0))));
        return [...others.flatMap(C => C.polys), ...inside];
      };
      const mine = cover(true), theirs = cover(false);
      const covered = unionQ(R.polys.flatMap(m => mine.map(q => clipConvexQ(q, m))));
      const all = unionQ(R.polys.flatMap(m => [...mine, ...theirs].map(q => clipConvexQ(q, m))));
      add(R.cat, total.num(), { partition: covered.num(), unresolved: all.sub(covered).num() });
    }
    return { id: S.id, glass: S.glass, cats };
  });
}

// building blocks shared with the C3c room oracle (test code only; nothing from lib/)
export const oracleParts = { parea, clipHalf, clipConvexQ, solidOf, material, verticalRegions, verticalCover, onLine, insideCover, uniqSorted };
