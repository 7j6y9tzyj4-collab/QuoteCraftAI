// QuoteMaister Geometry Engine v2 — independent oracle for Stage C3a.1 (junction resolution). No lib/ imports.
// Different derivations from the engine on purpose:
//   - the butting partition's new end corners: WALK ALONG THE MAIN'S FACE LINE to the points whose signed distance from
//     the butting axis is ±t/2 (the engine intersects each butting face line with the main face line);
//   - no double counting checked as an identity: area(butting, trimmed) = area(butting) − Σ area(shared block), with the
//     shared block from the exact convex hull of the intersection points;
//   - classification from exact point-in-polygon of the axis ends;
//   - the expected L / X numbers (for Stage C3a.2) from t·ℓ to the axis crossing.
import { Q } from "./measureOracle.mjs";
import { convexOverlap, qa, shoelace, where } from "./partitionOracle.mjs";

const { P, sub, addp, scale, cross, dot, norm, rq, rp, num, Z, HALF } = qa;
const SIN1 = Math.sin(Math.PI / 180), T = 1e-6;
const inside = (pt, poly) => where(pt, poly) !== "out";
const endCorners = (c, e) => (e === "a" ? [c[0], c[3]] : [c[1], c[2]]);

function axis(p) { const A = P(p.a), B = P(p.b), D = sub(B, A), L = rq(norm(D)); return { A, B, D, L, u: rp({ x: D.x.div(L), y: D.y.div(L) }), n: rp({ x: Z.sub(D.y).div(L), y: D.x.div(L) }) }; }
const vOver = (X, Y) => Math.min(X.z1, Y.z1) - Math.max(X.z0, Y.z0) > T;

/** geo, O (partitionOracle per partition), J (junction table from the C3a oracle: Map per partition id → kind) →
 *  per-partition { problems:Set<code>, effective (Q corners) | null, strips:[…], caps:{a,b}, hiddenUnknown } and pair results. */
export function resolveOracle(geo, O, pairsIn) {
  const parts = geo.partitions, ax = parts.map(axis);
  const per = parts.map((p, i) => ({ problems: new Set(), effective: O[i].problems.length ? null : [...O[i].corners], strips: [], caps: { a: capKind(O[i], "a"), b: capKind(O[i], "b") }, hiddenUnknown: false, unknownCodes: new Set(), trims: [] }));
  const pairs = new Map();
  const joins = [];
  const fail = (i, j, kind, code) => { pairs.set(`${i}|${j}`, { kind, code }); per[i].problems.add(code); per[j].problems.add(code); };
  for (const { i, j, kind } of pairsIn) {
    if (kind !== "volume-overlap") continue;
    const S = convexOverlap(O[i].corners, O[j].corners).hull;
    const third = O.some((C, k) => k !== i && k !== j && !C.problems.length && vOver(C, O[i]) && vOver(C, O[j]) && S.length >= 3 && convexOverlap(S, C.corners).width > T);
    if (third) { fail(i, j, "multiple", "junction-multiple"); continue; }
    const endsIn = (x, y) => ["a", "b"].filter(e => inside(P(parts[x][e]), O[y].corners));
    const inI = endsIn(i, j), inJ = endsIn(j, i);
    if (inI.length && inJ.length) { fail(i, j, "l", "junction-l-pending"); continue; }
    if (!inI.length && !inJ.length) { fail(i, j, "x", throughOf(parts, O, i, j) === null ? "junction-x-tie" : "junction-x-pending"); continue; }
    const [m, b, ends] = inJ.length ? [i, j, inJ] : [j, i, inI];
    if (ends.length === 2) { fail(i, j, "t", "junction-t-contained"); continue; }
    const e = ends[0], t = tee(parts, O, ax, m, b, e, S);
    if (t.code) { fail(i, j, "t", t.code); continue; }
    pairs.set(`${i}|${j}`, { kind: "t", code: null, main: parts[m].id, butting: parts[b].id });
    joins.push({ key: `${i}|${j}`, b, e, m, strip: t.strip, cap: "trimmed", trim: { e, corners: t.corners, S: num(convexOverlap(O[m].corners, O[b].corners).area) } });
  }
  for (const { i, j, kind } of pairsIn) {
    if (kind !== "vertical-contact") continue;
    const bt = buttOf(parts, O, ax, i, j) ?? buttOf(parts, O, ax, j, i);
    if (bt?.fail) { pairs.set(`${i}|${j}`, { kind: "butt", code: "junction-butt-door" }); for (const k of [i, j]) { per[k].hiddenUnknown = true; per[k].unknownCodes.add("junction-butt-door"); } continue; }
    if (bt && !bt.strip) { pairs.set(`${i}|${j}`, { kind: "edge", code: null }); continue; }
    if (bt) { pairs.set(`${i}|${j}`, { kind: "butt", code: null }); joins.push({ key: `${i}|${j}`, b: bt.b, e: bt.e, m: bt.m, strip: bt.strip, cap: "butt" }); continue; }
    if (sharedLen(O[i].corners, O[j].corners) <= T) { pairs.set(`${i}|${j}`, { kind: "edge", code: null }); continue; }
    pairs.set(`${i}|${j}`, { kind: "face", code: "junction-contact-face" }); for (const k of [i, j]) { per[k].hiddenUnknown = true; per[k].unknownCodes.add("junction-contact-face"); }
  }
  // an end meeting two partitions: never choose — that end is unmeasurable, the mains' hidden area unknown
  for (const x of joins) {
    const same = joins.filter(y => y.b === x.b && y.e === x.e);
    if (same.length > 1) { per[x.b].problems.add("junction-t-two-mains"); per[x.m].hiddenUnknown = true; per[x.m].unknownCodes.add("junction-t-two-mains"); pairs.set(x.key, { ...pairs.get(x.key), code: "junction-t-two-mains" }); continue; }
    if (x.strip) per[x.m].strips.push(x.strip); per[x.b].caps[x.e] = x.cap; if (x.trim) per[x.b].trims.push(x.trim);
  }
  // overlapping strips on one face would be subtracted twice
  per.forEach(x => {
    for (let a = 0; a < x.strips.length; a++) for (let c = a + 1; c < x.strips.length; c++) {
      const p = x.strips[a], q = x.strips[c];
      if (p.face === q.face && Math.min(p.along[1], q.along[1]) - Math.max(p.along[0], q.along[0]) > T && Math.min(p.up[1], q.up[1]) - Math.max(p.up[0], q.up[0]) > T) { x.hiddenUnknown = true; x.unknownCodes.add("junction-strip-overlap"); }
    }
  });
  per.forEach(x => { if (!x.effective) return; for (const tr of x.trims) { if (tr.e === "a") { x.effective[0] = tr.corners[0]; x.effective[3] = tr.corners[1]; } else { x.effective[1] = tr.corners[0]; x.effective[2] = tr.corners[1]; } } });
  // strips on a partition that was itself cut back must still lie on its trimmed faces
  for (const x of joins) {
    if (joins.filter(y => y.b === x.b && y.e === x.e).length > 1) continue;
    const host = per[x.m], f = host.effective;
    if (!f || !host.trims.length || !x.strip) continue;
    const A = ax[x.m].A, D = ax[x.m].D, L = num(ax[x.m].L), sOf = q => num(dot(sub(q, A), D)) / L;
    const [p0, p1] = x.strip.face === 1 ? [f[0], f[1]] : [f[3], f[2]];
    const lo = Math.min(sOf(p0), sOf(p1)), hi = Math.max(sOf(p0), sOf(p1));
    if (x.strip.along[0] >= lo - T && x.strip.along[1] <= hi + T) continue;
    host.strips = host.strips.filter(st => st !== x.strip);
    for (const k of [x.m, x.b]) { per[k].hiddenUnknown = true; per[k].unknownCodes.add("junction-strip-outside"); }
    per[x.b].caps[x.e] = capKind(O[x.b], x.e);
    pairs.set(x.key, { ...pairs.get(x.key), code: "junction-strip-outside" });
  }
  per.forEach((x, i) => {
    if (!x.effective) return;
    const shared = x.trims.reduce((t, tr) => t.add(Q.of(tr.S)), Z);
    if (x.trims.length) {
      const u = ax[i].u, f = x.effective;
      if (num(dot(sub(f[1], f[0]), u)) <= T || num(dot(sub(f[2], f[3]), u)) <= T) x.problems.add("junction-t-length");
      // no double counting: the trimmed footprint is the drawn one minus each shared block (exact)
      else { const want = num(O[i].area) - num(shared), got = num(shoelace(f)); if (Math.abs(got - want) > 1e-7 * Math.max(1, want)) throw new Error(`oracle: trimmed area ${got} ≠ drawn − shared ${want} (${parts[i].id})`); }
    }
    if (x.problems.size) x.effective = null;
  });
  return { per, pairs };
}
const capKind = (o, e) => { const k = o.ends.find(x => x.end === e)?.kind; return k === "wall" ? "wall" : k === "corner" ? "corner" : "free"; };

export function throughOf(parts, O, i, j) {
  const A = O[i], B = O[j];
  const aHas = A.z0 <= B.z0 + T && A.z1 >= B.z1 - T, bHas = B.z0 <= A.z0 + T && B.z1 >= A.z1 - T;
  if (aHas && !bHas) return i; if (bHas && !aHas) return j; if (!aHas || !bHas) return null;
  const d = parts[i].thickness - parts[j].thickness;
  return Math.abs(d) <= T ? null : d > 0 ? i : j;
}
const straightOf = (o) => [num(o.zones.a[1]) + T, num(o.zones.b[0]) - T];
const feats = p => [p.door, p.niche].filter(Boolean).map(f => [f.offset, f.offset + f.width]);

function tee(parts, O, ax, m, b, e, S) {
  const pm = parts[m], pb = parts[b], M = O[m], B = O[b], am = ax[m], ab = ax[b];
  const [lo, hi] = straightOf(M), proj = S.map(q => num(dot(sub(q, am.A), am.D)) / num(am.L));
  if (Math.min(...proj) < lo || Math.max(...proj) > hi) return { code: "junction-t-main-end" };
  if (!endCorners(B.corners, e).every(q => inside(q, M.corners))) return { code: "junction-t-through" };
  const crD = cross(ab.D, am.D), sinPhi = Math.abs(num(crD)) / (num(ab.L) * num(am.L));
  if (sinPhi < SIN1) return { code: "junction-t-angle" };
  if (B.z0 < M.z0 - T || B.z1 > M.z1 + T) return { code: "junction-t-height" };
  if (M.glass) return { code: "junction-t-glass" };
  // the near face: the side of the butting partition's other end
  const other = P(pb[e === "a" ? "b" : "a"]), side = num(cross(am.D, sub(other, am.A))) >= 0 ? 1 : -1;
  const tm = Q.of(pm.thickness).mul(HALF), tb = Q.of(pb.thickness).mul(HALF);
  const F0 = rp(addp(am.A, scale(am.n, side === 1 ? tm : Z.sub(tm))));      // a point of the main's near face line
  // walk along that line: μ such that the signed distance from the butting axis is σ·t_b/2
  //   (D_b × (F0 + μ·u_m − A_b)) / |D_b| = σ t_b / 2   →   μ = (σ t_b/2 · |D_b| − D_b × (F0 − A_b)) / (D_b × u_m)
  const dbu = cross(ab.D, am.u);
  const corners = [1, -1].map(sg => { const mu = (sg === 1 ? tb : Z.sub(tb)).mul(ab.L).sub(cross(ab.D, sub(F0, ab.A))).div(dbu); return rp(addp(F0, scale(am.u, rq(mu)))); });
  const along = corners.map(q => num(dot(sub(q, am.A), am.u))), s0 = Math.min(...along), s1 = Math.max(...along);
  // the strip's width is t_b / |sin φ| (identity)
  if (Math.abs((s1 - s0) - pb.thickness / sinPhi) > 1e-9 * Math.max(1, s1 - s0)) throw new Error("oracle: strip width identity failed");
  if (feats(pm).some(([f0, f1]) => Math.min(f1, s1) - Math.max(f0, s0) > T)) return { code: "junction-t-door" };
  const sb = corners.map(q => num(dot(sub(q, ab.A), ab.u)));
  const keepTo = e === "b" ? Math.min(...sb) : Math.max(...sb);
  if (feats(pb).some(([f0, f1]) => (e === "b" ? f1 > keepTo + T : f0 < keepTo - T))) return { code: "junction-t-door" };
  // a doorway ending exactly at a square cut: only the material above its head meets the main; oblique / niche: unknown
  const zwide = (Math.max(...sb) - Math.min(...sb)) / 2 > T;
  const touch = f => Math.abs((e === "b" ? f.offset + f.width : f.offset) - keepTo) <= T;
  if ((pb.niche && touch(pb.niche)) || (pb.door && touch(pb.door) && zwide)) return { code: "junction-t-door" };
  const z0 = pb.door && touch(pb.door) ? Math.max(B.z0, pb.door.height) : B.z0;
  return { corners, strip: B.z1 - z0 > T ? { face: side, along: [s0, s1], up: [z0, B.z1], by: pb.id } : null };
}

function buttOf(parts, O, ax, m, b) {
  const pm = parts[m], M = O[m], am = ax[m], [lo, hi] = straightOf(M);
  for (const e of ["a", "b"]) {
    const cs = endCorners(O[b].corners, e);
    // signed distances of both end corners from the main's axis, = σ·t_m/2 within 1e-6"
    const ds = cs.map(q => num(cross(am.D, sub(q, am.A))) / num(am.L));
    for (const side of [1, -1]) {
      if (!ds.every(d => Math.abs(d - side * pm.thickness / 2) <= T)) continue;
      const other = P(parts[b][e === "a" ? "b" : "a"]);
      if ((num(cross(am.D, sub(other, am.A))) >= 0 ? 1 : -1) !== side) continue;
      const along = cs.map(q => num(dot(sub(q, am.A), am.u))), s0 = Math.min(...along), s1 = Math.max(...along);
      if (s0 < lo || s1 > hi) continue;
      let z0 = Math.max(M.z0, O[b].z0);
      const z1 = Math.min(M.z1, O[b].z1);
      if (z1 - z0 <= T) continue;
      if (feats(pm).some(([f0, f1]) => Math.min(f1, s1) - Math.max(f0, s0) > T)) return { m, b, e, fail: true };
      const pb = parts[b], Lb = num(ax[b].L), reach = f => (e === "a" ? f.offset <= T : f.offset + f.width >= Lb - T);
      if (pb.niche && reach(pb.niche)) return { m, b, e, fail: true };
      if (pb.door && reach(pb.door)) z0 = Math.max(z0, pb.door.height);
      if (z1 - z0 <= T) return { m, b, e, strip: null };
      return { m, b, e, strip: { face: side, along: [s0, s1], up: [z0, z1], by: parts[b].id } };
    }
  }
  return null;
}
/** Length along which two polygons' edges coincide (floats): collinear edges, overlap of their projections. */
function sharedLen(A, B) {
  const f = c => c.map(p => ({ x: num(p.x), y: num(p.y) })), a = f(A), b = f(B);
  let s = 0;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    const p0 = a[i], p1 = a[(i + 1) % a.length], q0 = b[j], q1 = b[(j + 1) % b.length];
    const dx = p1.x - p0.x, dy = p1.y - p0.y, l = Math.hypot(dx, dy); if (l <= T) continue;
    const dist = q => Math.abs(dx * (q.y - p0.y) - dy * (q.x - p0.x)) / l;
    if (dist(q0) > T || dist(q1) > T) continue;
    const t0 = ((q0.x - p0.x) * dx + (q0.y - p0.y) * dy) / l, t1 = ((q1.x - p0.x) * dx + (q1.y - p0.y) * dy) / l;
    const o = Math.min(l, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)); if (o > 0) s += o;
  }
  return s;
}
