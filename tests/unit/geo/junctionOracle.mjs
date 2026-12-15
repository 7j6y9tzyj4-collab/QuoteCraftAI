// QuoteMaister Geometry Engine v2 — independent oracle for Stage C3a.1 (junction resolution). No lib/ imports.
// Different derivations from the engine on purpose:
//   - the butting partition's new end corners: WALK ALONG THE MAIN'S FACE LINE to the points whose signed distance from
//     the butting axis is ±t/2 (the engine intersects each butting face line with the main face line);
//   - no double counting checked as an identity: area(butting, trimmed) = area(butting) − Σ area(shared block), with the
//     shared block from the exact convex hull of the intersection points;
//   - classification from exact point-in-polygon of the axis ends;
//   - L (C3a.2): O and I by walking along each partition's face line to the partner's face offset; outer / inner faces
//     from the side of the partner's far end; the fill measured as what of the cut footprints lies outside both drawn
//     footprints (exact convex intersections), never as "sum − union" alone;
//   - X (C3a.2): the through choice from interval arithmetic and the certainty flags; the split cut by the same walk at
//     both faces; pieces in axis order.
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
export function resolveOracle(geo, O, pairsIn, cert) {
  const parts = geo.partitions, ax = parts.map(axis);
  const C = cert ?? { top: parts.map(() => false), bottom: parts.map(() => false), thick: parts.map(() => false) };
  const mitres = [], crosses = [];
  const per = parts.map((p, i) => ({ problems: new Set(), effective: O[i].problems.length ? null : [...O[i].corners], pieces: null, strips: [], caps: { a: capKind(O[i], "a"), b: capKind(O[i], "b") }, hiddenUnknown: false, unknownCodes: new Set(), trims: [], cuts: [] }));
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
    if (inI.length && inJ.length) {
      if (inI.length !== 1 || inJ.length !== 1) { fail(i, j, "l", "junction-l-corner"); continue; }
      const l = lOracle(parts, O, ax, C, i, j, inI[0], inJ[0]);
      if (l.code) { fail(i, j, "l", l.code); continue; }
      pairs.set(`${i}|${j}`, { kind: "l", code: null });
      joins.push({ key: `${i}|${j}`, b: i, e: inI[0], m: j, strip: null, cap: "mitre", trim: { e: inI[0], corners: l.ci, kind: "l" } });
      joins.push({ key: `${i}|${j}`, b: j, e: inJ[0], m: i, strip: null, cap: "mitre", trim: { e: inJ[0], corners: l.cj, kind: "l" } });
      mitres.push({ i, j, ei: inI[0], ej: inJ[0], ci: l.ci, cj: l.cj });
      continue;
    }
    if (!inI.length && !inJ.length) {
      const x = xOracle(parts, O, ax, C, i, j, S);
      if (x.code) { fail(i, j, "x", x.code); pairs.get(`${i}|${j}`).through = x.through; continue; }
      pairs.set(`${i}|${j}`, { kind: "x", code: null, through: parts[x.t].id, main: parts[x.t].id, butting: parts[x.s].id });
      crosses.push({ ...x, key: `${i}|${j}` });
      continue;
    }
    const [m, b, ends] = inJ.length ? [i, j, inJ] : [j, i, inI];
    if (ends.length === 2) { fail(i, j, "t", "junction-t-contained"); continue; }
    const e = ends[0], t = tee(parts, O, ax, m, b, e, S);
    if (t.code) { fail(i, j, "t", t.code); continue; }
    pairs.set(`${i}|${j}`, { kind: "t", code: null, main: parts[m].id, butting: parts[b].id });
    joins.push({ key: `${i}|${j}`, b, e, m, strip: t.strip, cap: "trimmed", trim: { e, corners: t.corners, kind: "t", S: num(convexOverlap(O[m].corners, O[b].corners).area) } });
  }
  for (const { i, j, kind } of pairsIn) {
    if (kind !== "vertical-contact") continue;
    const bt = buttOf(parts, O, ax, i, j) ?? buttOf(parts, O, ax, j, i);
    if (bt?.fail) { pairs.set(`${i}|${j}`, { kind: "butt", code: "junction-butt-door" }); for (const k of [i, j]) { per[k].hiddenUnknown = true; per[k].unknownCodes.add("junction-butt-door"); } continue; }
    if (bt && !bt.strip) { pairs.set(`${i}|${j}`, { kind: "edge", code: null }); continue; }
    if (bt) { pairs.set(`${i}|${j}`, { kind: "butt", code: null, main: parts[bt.m].id, butting: parts[bt.b].id }); joins.push({ key: `${i}|${j}`, b: bt.b, e: bt.e, m: bt.m, strip: bt.strip, cap: "butt" }); continue; }
    if (sharedLen(O[i].corners, O[j].corners) <= T) { pairs.set(`${i}|${j}`, { kind: "edge", code: null }); continue; }
    pairs.set(`${i}|${j}`, { kind: "face", code: "junction-contact-face" }); for (const k of [i, j]) { per[k].hiddenUnknown = true; per[k].unknownCodes.add("junction-contact-face"); }
  }
  // an end meeting two partitions: never choose — that end is unmeasurable, the mains' hidden area unknown
  const twice = new Set();
  for (const x of joins) if (joins.filter(y => y.b === x.b && y.e === x.e).length > 1) twice.add(`${x.b}/${x.e}`);
  for (const x of joins) if (x.cap === "mitre" && twice.has(`${x.b}/${x.e}`)) for (const y of joins) if (y.key === x.key) twice.add(`${y.b}/${y.e}`);
  for (const x of joins) {
    if (twice.has(`${x.b}/${x.e}`)) { per[x.b].problems.add("junction-t-two-mains"); per[x.m].hiddenUnknown = true; per[x.m].unknownCodes.add("junction-t-two-mains"); pairs.set(x.key, { ...pairs.get(x.key), code: "junction-t-two-mains" }); continue; }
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
  // X: pieces of each split partition, cuts sorted along its axis; zones independent; pieces with length
  const bySplit = new Map();
  for (const c of crosses) bySplit.set(c.s, [...(bySplit.get(c.s) ?? []), c]);
  const xfail = (c, code) => { pairs.set(c.key, { ...pairs.get(c.key), code }); per[c.s].problems.add(code); per[c.t].hiddenUnknown = true; per[c.t].unknownCodes.add(code); };
  for (const [sx, cs] of bySplit) {
    const srt = [...cs].sort((p, q) => p.zone[0] - q.zone[0]), f = per[sx].effective;
    const A = ax[sx].A, D = ax[sx].D, L = num(ax[sx].L), sOf = q => num(dot(sub(q, A), D)) / L;
    let bad = null;
    for (let k = 0; k + 1 < srt.length; k++) if (srt[k].zone[1] >= srt[k + 1].zone[0] - T) bad = "junction-x-zones";
    if (f && !bad) { const lo = Math.max(sOf(f[0]), sOf(f[3])), hi = Math.min(sOf(f[1]), sOf(f[2])); if (srt[0].zone[0] <= lo + T || srt[srt.length - 1].zone[1] >= hi - T) bad = "junction-x-zones"; }
    if (bad) { for (const c of srt) xfail(c, bad); continue; }
    if (!f) continue;
    const pcs = []; let st = [f[0], f[3]];
    for (const c of srt) { pcs.push([st[0], c.near[0], c.near[1], st[1]]); st = c.far; }
    pcs.push([st[0], f[1], f[2], st[1]]);
    const u = ax[sx].u;
    if (pcs.some(pc => num(dot(sub(pc[1], pc[0]), u)) <= T || num(dot(sub(pc[2], pc[3]), u)) <= T)) { for (const c of srt) xfail(c, "junction-x-length"); continue; }
    per[sx].pieces = pcs; per[sx].cuts = srt;
    for (const c of srt) per[c.t].strips.push(...c.strips);
  }
  // strips on a partition that was itself cut back must still lie on its trimmed faces
  for (const x of joins) {
    if (twice.has(`${x.b}/${x.e}`)) continue;
    const host = per[x.m], f = host.effective;
    if (!f || !(host.trims.length || host.cuts.length) || !x.strip) continue;
    const A = ax[x.m].A, D = ax[x.m].D, L = num(ax[x.m].L), sOf = q => num(dot(sub(q, A), D)) / L;
    const on = (host.pieces ?? [f]).some(pc => { const [p0, p1] = x.strip.face === 1 ? [pc[0], pc[1]] : [pc[3], pc[2]]; const lo = Math.min(sOf(p0), sOf(p1)), hi = Math.max(sOf(p0), sOf(p1)); return x.strip.along[0] >= lo - T && x.strip.along[1] <= hi + T; });
    if (on) continue;
    host.strips = host.strips.filter(st => st !== x.strip);
    for (const k of [x.m, x.b]) { per[k].hiddenUnknown = true; per[k].unknownCodes.add("junction-strip-outside"); }
    per[x.b].caps[x.e] = capKind(O[x.b], x.e);
    pairs.set(x.key, { ...pairs.get(x.key), code: "junction-strip-outside" });
  }
  per.forEach((x, i) => {
    if (!x.effective || x.pieces) return;
    if (x.trims.length) {
      const u = ax[i].u, f = x.effective;
      if (num(dot(sub(f[1], f[0]), u)) <= T || num(dot(sub(f[2], f[3]), u)) <= T || !convexQ(f)) x.problems.add("junction-t-length");
      else if (x.trims.every(tr => tr.kind === "t")) {
        // no double counting: the trimmed footprint is the drawn one minus each shared block (exact)
        const want = num(O[i].area) - x.trims.reduce((t, tr) => t + tr.S, 0), got = num(shoelace(f));
        if (Math.abs(got - want) > 1e-7 * Math.max(1, want)) throw new Error(`oracle: trimmed area ${got} ≠ drawn − shared ${want} (${parts[i].id})`);
      }
    }
  });
  // L: judged on its own corner only — the partitions with only this end mitred, the corner zone (hull of both drawn
  // ends and O, I), the room, third partitions as measured, and no drawn area left with neither
  const room = geo.walls.map(w => P(w.a));
  for (const { i, j, ei, ej, ci, cj } of mitres) {
    const key = `${i}|${j}`, r = pairs.get(key);
    if (r.code) continue;
    const local = (k, e, cs) => { const c = [...O[k].corners]; if (e === "a") { c[0] = cs[0]; c[3] = cs[1]; } else { c[1] = cs[0]; c[2] = cs[1]; } return c; };
    const li = local(i, ei, ci), lj = local(j, ej, cj), di = O[i].corners, dj = O[j].corners;
    const zone = hullQ([...endCorners(di, ei), ...endCorners(dj, ej), ...ci, ...cj]);
    const outside = zone.some(q => where(q, room) === "out") || room.some(q => where(q, zone) === "in");
    const third = O.some((Cg, k) => k !== i && k !== j && !Cg.problems.length && (per[k].pieces ?? [per[k].effective ?? Cg.corners]).some(q => convexOverlap(zone, q).width > T));
    const inD = poly => { const a = convexOverlap(poly, di), b = convexOverlap(poly, dj), ab = a.hull.length >= 3 ? convexOverlap(a.hull, dj).area : Z; return num(a.area) + num(b.area) - num(ab); };
    const unionD = num(O[i].area) + num(O[j].area) - num(convexOverlap(di, dj).area);
    const lost = unionD - inD(li) - inD(lj);
    if (!convexQ(li) || !convexQ(lj) || outside || third || lost > 1e-9 * Math.max(1, unionD)) {
      pairs.set(key, { ...r, code: "junction-l-fill" });
      for (const [k, e] of [[i, ei], [j, ej]]) { per[k].problems.add("junction-l-fill"); if (per[k].caps[e] === "mitre") per[k].caps[e] = capKind(O[k], e); }
      continue;
    }
    // the fill: what of the two cut footprints lies outside both drawn footprints (exact intersections)
    pairs.set(key, { ...r, fill: num(shoelace(li)) - inD(li) + num(shoelace(lj)) - inD(lj) });
  }
  per.forEach(x => { if (x.problems.size) { x.effective = null; x.pieces = null; } else if (x.effective && !x.pieces) x.pieces = [x.effective]; });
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
function hullQ(pts) {
  const srt = [...pts].sort((p, q) => p.x.cmp(q.x) || p.y.cmp(q.y));
  const half = arr => { const h = []; for (const p of arr) { while (h.length >= 2 && num(cross(sub(h[h.length - 1], h[h.length - 2]), sub(p, h[h.length - 2]))) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
  return [...half(srt), ...half([...srt].reverse())];
}
function convexQ(q) { let pos = false, neg = false; for (let k = 0; k < q.length; k++) { const c = num(cross(sub(q[(k + 1) % q.length], q[k]), sub(q[(k + 2) % q.length], q[(k + 1) % q.length]))); if (c > 1e-12) pos = true; if (c < -1e-12) neg = true; } return !(pos && neg); }
/** Walk along the line F0 + μ·u to the point whose signed distance from axis (A, D, |D|) is d. */
const walk = (F0, u, a, d) => rp(addp(F0, scale(u, rq(d.mul(a.L).sub(cross(a.D, sub(F0, a.A))).div(cross(a.D, u))))));
const faceAt = (p, a, sg) => rp(addp(a.A, scale(a.n, Q.of(p.thickness).mul(HALF).mul(Q.int(sg)))));
const same = (O, C, i, j) => {
  if (Math.abs(O[i].z0 - O[j].z0) > T || Math.abs(O[i].z1 - O[j].z1) > T) return "different";
  if (C.top[i] !== C.top[j] || C.bottom[i] !== C.bottom[j]) return "uncertain";
  return "same";
};
function lOracle(parts, O, ax, C, i, j, ei, ej) {
  const pi = parts[i], pj = parts[j], ai = ax[i], aj = ax[j];
  const sinPhi = Math.abs(num(cross(ai.D, aj.D))) / (num(ai.L) * num(aj.L));
  if (sinPhi < SIN1) return { code: "junction-l-angle" };
  // the axes meet (walk along i's axis to distance 0 from j's axis) inside both footprints
  const X = walk(ai.A, ai.u, aj, Z);
  if (!inside(X, O[i].corners) || !inside(X, O[j].corners)) return { code: "junction-l-corner" };
  const sm = same(O, C, i, j);
  if (sm === "different") return { code: "junction-l-height" };
  if (sm === "uncertain") return { code: "junction-l-uncertain" };
  if (O[i].glass || O[j].glass) return { code: "junction-l-glass" };
  // the partner's body side: where its far end lies; outer = the other side
  const farJ = P(pj[ej === "a" ? "b" : "a"]), farI = P(pi[ei === "a" ? "b" : "a"]);
  const inI = num(cross(ai.D, sub(farJ, ai.A))) >= 0 ? 1 : -1, inJ = num(cross(aj.D, sub(farI, aj.A))) >= 0 ? 1 : -1;
  const hj = Q.of(pj.thickness).mul(HALF);
  // O on i's outer face line at j's outer offset; I on i's inner face line at j's inner offset
  const Opt = walk(faceAt(pi, ai, -inI), ai.u, aj, -inJ === 1 ? hj : Z.sub(hj)), Ipt = walk(faceAt(pi, ai, inI), ai.u, aj, inJ === 1 ? hj : Z.sub(hj));
  // the same points found from j's side must agree (independent check of O and I)
  const hi2 = Q.of(pi.thickness).mul(HALF);
  const O2 = walk(faceAt(pj, aj, -inJ), aj.u, ai, -inI === 1 ? hi2 : Z.sub(hi2)), I2 = walk(faceAt(pj, aj, inJ), aj.u, ai, inI === 1 ? hi2 : Z.sub(hi2));
  if (Math.hypot(num(Opt.x.sub(O2.x)), num(Opt.y.sub(O2.y))) > 1e-9 || Math.hypot(num(Ipt.x.sub(I2.x)), num(Ipt.y.sub(I2.y))) > 1e-9) throw new Error("oracle: O / I disagree from the two sides");
  const ci = [1, -1].map(sg => (sg === inI ? Ipt : Opt)), cj = [1, -1].map(sg => (sg === inJ ? Ipt : Opt));
  const zs = [[pi, ai, ei, ci], [pj, aj, ej, cj]].map(([p, a, e, cs]) => { const ss = cs.map(q => num(dot(sub(q, a.A), a.D)) / num(a.L)); return { p, a, e, z0: Math.min(...ss), z1: Math.max(...ss) }; });
  if (zs.some(({ p, e, z0, z1 }) => feats(p).some(([f0, f1]) => (e === "b" ? f1 > z0 - T : f0 < z1 + T)))) return { code: "junction-l-door" };
  if (zs.some(({ a, e, z0, z1 }) => (e === "b" ? z0 <= T : z1 >= num(a.L) - T))) return { code: "junction-l-length" };
  return { ci, cj };
}
function xOracle(parts, O, ax, C, i, j, S) {
  const A = O[i], B = O[j];
  const aHas = A.z0 <= B.z0 + T && A.z1 >= B.z1 - T, bHas = B.z0 <= A.z0 + T && B.z1 >= A.z1 - T;
  if (!aHas && !bHas) return { code: "junction-x-height", through: null };
  let t = aHas && !bHas ? i : bHas && !aHas ? j : null, unsure = false;
  const topSame = Math.abs(A.z1 - B.z1) <= T, botSame = Math.abs(A.z0 - B.z0) <= T;
  if ((C.top[i] || C.top[j]) && (!topSame || C.top[i] !== C.top[j])) unsure = true;
  if ((C.bottom[i] || C.bottom[j]) && (!botSame || C.bottom[i] !== C.bottom[j])) unsure = true;
  if (t === null) {
    const d = parts[i].thickness - parts[j].thickness;
    if (Math.abs(d) <= T) return { code: "junction-x-tie", through: null };
    t = d > 0 ? i : j;
    if (C.thick[i] || C.thick[j]) unsure = true;
  }
  if (unsure) return { code: "junction-x-uncertain", through: parts[t].id };
  const s = t === i ? j : i, pt = parts[t], ps = parts[s], at = ax[t], as = ax[s];
  for (const k of [t, s]) { const [lo, hi] = straightOf(O[k]), pr = S.map(q => num(dot(sub(q, ax[k].A), ax[k].D)) / num(ax[k].L)); if (Math.min(...pr) < lo || Math.max(...pr) > hi) return { code: "junction-x-end", through: pt.id }; }
  const sinPhi = Math.abs(num(cross(as.D, at.D))) / (num(as.L) * num(at.L));
  if (sinPhi < SIN1) return { code: "junction-x-angle", through: pt.id };
  if (O[t].glass || O[s].glass) return { code: "junction-x-glass", through: pt.id };
  const sideA = num(cross(at.D, sub(as.A, at.A))) >= 0 ? 1 : -1, hs = Q.of(ps.thickness).mul(HALF);
  const cutAt = side => [1, -1].map(sg => walk(faceAt(pt, at, side), at.u, as, sg === 1 ? hs : Z.sub(hs)));
  const near = cutAt(sideA), far = cutAt(-sideA);
  const sOf = q => num(dot(sub(q, as.A), as.D)) / num(as.L), zs = [...near, ...far].map(sOf), zone = [Math.min(...zs), Math.max(...zs)];
  const strip = (cs, side) => { const al = cs.map(q => num(dot(sub(q, at.A), at.u))); return { face: side, along: [Math.min(...al), Math.max(...al)], up: [O[s].z0, O[s].z1], by: ps.id }; };
  const strips = [strip(near, sideA), strip(far, -sideA)];
  for (const st of strips) if (Math.abs((st.along[1] - st.along[0]) - ps.thickness / sinPhi) > 1e-9 * Math.max(1, st.along[1] - st.along[0])) throw new Error("oracle: X strip width identity failed");
  if (feats(pt).some(([f0, f1]) => strips.some(st => Math.min(f1, st.along[1]) - Math.max(f0, st.along[0]) > T))) return { code: "junction-x-door", through: pt.id };
  if (feats(ps).some(([f0, f1]) => Math.min(f1, zone[1]) - Math.max(f0, zone[0]) > -T)) return { code: "junction-x-door", through: pt.id };
  return { t, s, near, far, zone, strips };
}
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

/** The certainty flags the engine uses (C3a.2): from the expected dependency statuses of a test case. */
export function certOf(geo, ctx = {}) {
  const unsure = (ctx.height ?? "exact") !== "exact" || (ctx.tray ?? "exact") !== "exact" || !!ctx.ceilingOff;
  const top = geo.partitions.map(p => p.height === undefined && unsure);   // a stored height is a confirmed value
  return { top, bottom: geo.partitions.map((p, i) => p.float !== undefined && top[i]), thick: geo.partitions.map(p => !!ctx.cov?.thicknessDefault?.has(p.id)) };
}
