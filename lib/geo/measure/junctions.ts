// Stage C3a.1: junction resolution (owner, 13 December 2026; plan: issue #36, decisions 1–4). Pure; float64, inches.
// How two partitions that meet are measured, WITHOUT changing the stored geometry and never by element order or ID:
//   - T (one partition's end inside the other, approved rule): the butting partition is measured up to the actual
//     FACE of the main partition (its face lines cut at the main's face line, like a mitre on a room wall); the
//     shared block stays with the main partition only; a strip of the main's face is hidden.
//   - a butting T drawn to the face (vertical contact): the same strip, nothing to trim.
//   - L (both ends inside each other) and X (neither): rules approved for Stage C3a.2 — here only classified, and every
//     dependent quantity stays unavailable with its reason.
// Nothing counted twice: for a resolved T, area(main) + area(butting, trimmed) = area of the union of the two drawn
// footprints, and in 3D likewise (the butting partition's height lies within the main's).
import type { P, Partition } from "../types";
import { boundaryDist, clipConvex, GEO_TOL, inPoly, MIN_JOINT_DEG, minWidth, polyArea, type PartitionGeometry } from "./partitions";

const SIN_MIN = Math.sin((MIN_JOINT_DEG * Math.PI) / 180);
const sub = (p: P, q: P): P => ({ x: p.x - q.x, y: p.y - q.y });
const add = (p: P, q: P): P => ({ x: p.x + q.x, y: p.y + q.y });
const mul = (p: P, k: number): P => ({ x: p.x * k, y: p.y * k });
const dot = (p: P, q: P) => p.x * q.x + p.y * q.y;
const cross = (p: P, q: P) => p.x * q.y - p.y * q.x;
const len = (p: P) => Math.hypot(p.x, p.y);

export type JunctionCode =
  | "junction-t-main-end" | "junction-t-through" | "junction-t-contained" | "junction-t-angle" | "junction-t-height"
  | "junction-t-glass" | "junction-t-door" | "junction-t-length" | "junction-l-pending" | "junction-x-pending"
  | "junction-x-tie" | "junction-multiple" | "junction-contact-face" | "junction-t-two-mains" | "junction-strip-overlap" | "junction-butt-door" | "junction-strip-outside";
export type Resolution = {
  kind: "t" | "butt" | "l" | "x" | "multiple" | "edge" | "face" | "none";
  rule: "snapped-t" | "butt-t" | null;
  main: string | null; butting: string | null;          // T / butt: who is who (decided by geometry)
  through: string | null;                               // X: who would run through under the approved C3a.2 rule (null: tie)
  ok: boolean; code: JunctionCode | null; text: string;
};
export type Strip = { face: 1 | -1; along: [number, number]; up: [number, number]; by: string };
export type Cap = { kind: "free" | "wall" | "corner" | "butt" | "trimmed"; by: string | null; hidden: [number, number] | null };
export type Resolved = {
  pairs: Map<string, Resolution>;                       // key: `${i}|${j}` with i < j
  per: {
    problems: { code: JunctionCode; text: string }[];   // unresolved junctions of this partition (→ unavailable)
    hiddenUnknown: { code: JunctionCode; text: string }[];
    effective: P[] | null;                              // the footprint measured (trimmed for a butting partition)
    trimmedBy: string[];                                // mains this partition was cut at
    strips: Strip[];                                    // hidden strips on this partition's faces
    caps: { a: Cap; b: Cap };
  }[];
};
type Axis = { u: P; n: P; L: number };
const axisOf = (p: Partition): Axis => { const d = sub(p.b, p.a), L = len(d), u = mul(d, 1 / L); return { u, n: { x: -u.y, y: u.x }, L }; };
const endCorners = (c: P[], e: "a" | "b"): [P, P] => (e === "a" ? [c[0]!, c[3]!] : [c[1]!, c[2]!]);   // [σ=+1, σ=−1]
const inside = (poly: P[], q: P) => inPoly(poly, q) || boundaryDist(poly, q) <= GEO_TOL;

export function resolveJunctions(parts: Partition[], pgs: PartitionGeometry[], pairs: { i: number; j: number; kind: string }[]): Resolved {
  const ax = parts.map(axisOf);
  const per: Resolved["per"] = parts.map((_, i) => ({
    problems: [], hiddenUnknown: [], effective: pgs[i]!.corners ? [...pgs[i]!.corners!] : null, trimmedBy: [], strips: [],
    caps: { a: capOf(pgs[i]!, "a"), b: capOf(pgs[i]!, "b") },
  }));
  const out = new Map<string, Resolution>();
  const shared = (i: number, j: number) => clipConvex(pgs[i]!.corners!, pgs[j]!.corners!);
  const vOver = (i: number, j: number) => Math.min(pgs[i]!.z1, pgs[j]!.z1) - Math.max(pgs[i]!.z0, pgs[j]!.z0) > GEO_TOL;
  const overlapPairs = pairs.filter(x => x.kind === "volume-overlap");
  const res = (r: Partial<Resolution> & Pick<Resolution, "kind">): Resolution => ({ rule: null, main: null, butting: null, through: null, ok: true, code: null, text: "", ...r });
  const trims: { i: number; e: "a" | "b"; corners: [P, P]; main: number }[] = [];
  const joins: { b: number; e: "a" | "b"; m: number; strip: Strip | null; cap: Cap; key: string }[] = [];    // every end that met a main

  for (const { i, j } of overlapPairs) {
    const A = pgs[i]!, B = pgs[j]!, key = `${i}|${j}`, S = shared(i, j);
    // a third partition in the same block → not a two-partition junction
    const third = pgs.findIndex((C, k) => k !== i && k !== j && !!C.corners && S.length >= 3 && vOver(k, i) && vOver(k, j) && (() => { const s3 = clipConvex(S, C.corners!); return s3.length >= 3 && minWidth(s3) > GEO_TOL; })());
    if (third >= 0) { fail(key, i, j, res({ kind: "multiple", ok: false, code: "junction-multiple", text: `${A.id}, ${B.id} and ${pgs[third]!.id} share one block` })); continue; }
    const endsIn = (x: number, y: number) => (["a", "b"] as const).filter(e => inside(pgs[y]!.corners!, parts[x]![e]));
    const inA = endsIn(i, j), inB = endsIn(j, i);         // ends of A inside B, ends of B inside A
    if (inA.length && inB.length) { fail(key, i, j, res({ kind: "l", ok: false, code: "junction-l-pending", text: `${A.id} and ${B.id} meet at a corner (L): rule approved for Stage C3a.2` })); continue; }
    if (!inA.length && !inB.length) {
      const through = xThrough(parts, pgs, i, j);
      fail(key, i, j, res({ kind: "x", ok: false, through: through === null ? null : pgs[through]!.id, code: through === null ? "junction-x-tie" : "junction-x-pending",
        text: through === null ? `${A.id} and ${B.id} cross with equal heights and thicknesses: which runs through is not recorded` : `${A.id} and ${B.id} cross (X): rule approved for Stage C3a.2` }));
      continue;
    }
    const [m, b] = inB.length ? [i, j] : [j, i];          // m = main (no end inside the other), b = butting
    const ends = inB.length ? inB : inA;
    if (ends.length === 2) { fail(key, i, j, res({ kind: "t", ok: false, main: pgs[m]!.id, butting: pgs[b]!.id, code: "junction-t-contained", text: `${pgs[b]!.id} lies inside ${pgs[m]!.id}` })); continue; }
    const t = tee(parts, pgs, ax, m, b, ends[0]!, S);
    if (!t.ok) { fail(key, i, j, res({ kind: "t", ok: false, main: pgs[m]!.id, butting: pgs[b]!.id, code: t.code, text: t.text })); continue; }
    out.set(key, res({ kind: "t", rule: "snapped-t", main: pgs[m]!.id, butting: pgs[b]!.id, text: `${pgs[b]!.id} measured to the face of ${pgs[m]!.id}` }));
    trims.push({ i: b, e: ends[0]!, corners: t.corners, main: m });
    joins.push({ b, e: ends[0]!, m, strip: t.strip, cap: { kind: "trimmed", by: pgs[m]!.id, hidden: t.strip ? t.strip.up : null }, key });
  }
  // vertical contacts: a butting end flush with a face hides a strip; a contact along a line hides nothing; any other
  // contact with length (faces side by side, an end against part of a face) is not modelled yet
  for (const { i, j } of pairs.filter(x => x.kind === "vertical-contact")) {
    const key = `${i}|${j}`, len2 = sharedLength(pgs[i]!.corners!, pgs[j]!.corners!);
    if (len2 <= GEO_TOL) { out.set(key, res({ kind: "edge", text: "they touch along a vertical line: nothing hidden" })); continue; }
    const bt = butt(parts, pgs, ax, i, j) ?? butt(parts, pgs, ax, j, i);
    if (bt?.fail) {
      const r = res({ kind: "butt", ok: false, main: pgs[bt.m]!.id, butting: pgs[bt.b]!.id, code: "junction-butt-door", text: bt.fail });
      out.set(key, r);
      for (const k of [i, j]) per[k]!.hiddenUnknown.push({ code: "junction-butt-door", text: bt.fail });
      continue;
    }
    if (bt && !bt.strip) { out.set(key, res({ kind: "edge", text: "the doorway takes the whole contact: nothing hidden" })); continue; }
    if (bt && bt.strip) {
      out.set(key, res({ kind: "butt", rule: "butt-t", main: pgs[bt.m]!.id, butting: pgs[bt.b]!.id, text: `${pgs[bt.b]!.id} butts against the face of ${pgs[bt.m]!.id}` }));
      joins.push({ b: bt.b, e: bt.e, m: bt.m, strip: bt.strip, cap: { kind: "butt", by: pgs[bt.m]!.id, hidden: bt.strip.up }, key });
      continue;
    }
    const r = res({ kind: "face", ok: false, code: "junction-contact-face", text: `${pgs[i]!.id} and ${pgs[j]!.id} touch along ${len2.toPrecision(4)}": the hidden surface is not modelled yet` });
    out.set(key, r);
    for (const k of [i, j]) per[k]!.hiddenUnknown.push({ code: "junction-contact-face", text: r.text });
  }
  for (const { i, j } of pairs) { const key = `${i}|${j}`; if (!out.has(key)) out.set(key, res({ kind: "none", text: "" })); }
  // one end meeting two partitions: never pick one — the end is unmeasurable, and so is what it hides on each
  const twice = new Set<string>();
  for (const x of joins) if (joins.filter(y => y.b === x.b && y.e === x.e).length > 1) twice.add(`${x.b}/${x.e}`);
  for (const x of joins) {
    if (twice.has(`${x.b}/${x.e}`)) {
      const names = joins.filter(y => y.b === x.b && y.e === x.e).map(y => pgs[y.m]!.id).join(" and ");
      const text = `end ${x.e} of ${pgs[x.b]!.id} meets ${names}: which one it ends at is not defined`;
      if (!per[x.b]!.problems.some(q => q.text === text)) per[x.b]!.problems.push({ code: "junction-t-two-mains", text });
      per[x.m]!.hiddenUnknown.push({ code: "junction-t-two-mains", text });
      out.set(x.key, { ...out.get(x.key)!, ok: false, code: "junction-t-two-mains", text });   // the pair is not resolved either
      continue;
    }
    if (x.strip) per[x.m]!.strips.push(x.strip);
    per[x.b]!.caps[x.e] = x.cap;
  }
  for (let k = trims.length - 1; k >= 0; k--) if (twice.has(`${trims[k]!.i}/${trims[k]!.e}`)) trims.splice(k, 1);
  // strips on one face that overlap would be subtracted twice: the hidden area of that face is not defined
  per.forEach(x => {
    for (let a = 0; a < x.strips.length; a++) for (let c = a + 1; c < x.strips.length; c++) {
      const p = x.strips[a]!, q = x.strips[c]!;
      if (p.face === q.face && Math.min(p.along[1], q.along[1]) - Math.max(p.along[0], q.along[0]) > GEO_TOL && Math.min(p.up[1], q.up[1]) - Math.max(p.up[0], q.up[0]) > GEO_TOL)
        x.hiddenUnknown.push({ code: "junction-strip-overlap", text: `the strips hidden by ${p.by} and ${q.by} overlap on one face` });
    }
  });
  // effective footprints: the butting partitions cut at their mains (both ends, when both butt)
  for (const tr of trims) {
    const eff = per[tr.i]!.effective;
    if (!eff) continue;
    if (tr.e === "a") { eff[0] = tr.corners[0]; eff[3] = tr.corners[1]; } else { eff[1] = tr.corners[0]; eff[2] = tr.corners[1]; }
    per[tr.i]!.trimmedBy.push(pgs[tr.main]!.id);
  }
  // a partition cut at its own main keeps only the strips that still lie on its trimmed faces (Codex C3a.1-3)
  for (const x of joins) {
    if (twice.has(`${x.b}/${x.e}`)) continue;
    const host = per[x.m]!, eff = host.effective;
    if (!eff || !host.trimmedBy.length || !x.strip) continue;
    const st0 = x.strip, u = ax[x.m]!.u, A0 = parts[x.m]!.a, sOf = (q: P) => dot(sub(q, A0), u);
    const [f0, f1] = st0.face === 1 ? [eff[0]!, eff[1]!] : [eff[3]!, eff[2]!];
    const lo = Math.min(sOf(f0), sOf(f1)), hi = Math.max(sOf(f0), sOf(f1));
    if (st0.along[0] >= lo - GEO_TOL && st0.along[1] <= hi + GEO_TOL) continue;
    const text = `${pgs[x.b]!.id} meets ${pgs[x.m]!.id} where ${pgs[x.m]!.id} has been cut back: that contact is not defined`;
    host.strips = host.strips.filter(st => st !== st0);
    host.hiddenUnknown.push({ code: "junction-strip-outside", text });
    per[x.b]!.hiddenUnknown.push({ code: "junction-strip-outside", text });
    per[x.b]!.caps[x.e] = capOf(pgs[x.b]!, x.e);
    out.set(x.key, { ...out.get(x.key)!, ok: false, code: "junction-strip-outside", text });
  }
  per.forEach((x, i) => {
    if (!x.effective || !x.trimmedBy.length) return;
    const u = ax[i]!.u, e = x.effective;
    if (dot(sub(e[1]!, e[0]!), u) <= GEO_TOL || dot(sub(e[2]!, e[3]!), u) <= GEO_TOL) x.problems.push({ code: "junction-t-length", text: "a face has no length after the cuts" });
  });
  per.forEach(x => { if (x.problems.length) x.effective = null; });
  return { pairs: out, per };

  function fail(key: string, i: number, j: number, r: Resolution) {
    out.set(key, r);
    for (const k of [i, j]) per[k]!.problems.push({ code: r.code!, text: r.text });
  }
}

function capOf(pg: PartitionGeometry, e: "a" | "b"): Cap {
  const end = pg.ends.find(x => x.end === e);
  return { kind: end?.kind === "wall" ? "wall" : end?.kind === "corner" ? "corner" : "free", by: end?.wallId ?? null, hidden: null };
}

/** Which partition would run through an X (approved C3a.2 rule): the taller — whose vertical interval contains the
 *  other's and is larger — then the thicker; null on a tie or when neither interval contains the other. */
function xThrough(parts: Partition[], pgs: PartitionGeometry[], i: number, j: number): number | null {
  const A = pgs[i]!, B = pgs[j]!;
  const aHasB = A.z0 <= B.z0 + GEO_TOL && A.z1 >= B.z1 - GEO_TOL, bHasA = B.z0 <= A.z0 + GEO_TOL && B.z1 >= A.z1 - GEO_TOL;
  if (aHasB && !bHasA) return i;
  if (bHasA && !aHasB) return j;
  if (!aHasB || !bHasA) return null;
  const ta = parts[i]!.thickness, tb = parts[j]!.thickness;
  return Math.abs(ta - tb) <= GEO_TOL ? null : ta > tb ? i : j;
}

/** The straight part of a partition's axis (between its mitre zones), shrunk by GEO_TOL. */
const straight = (pg: PartitionGeometry, L: number): [number, number] => [(pg.zones?.a[1] ?? 0) + GEO_TOL, (pg.zones?.b[0] ?? L) - GEO_TOL];
function featuresOf(p: Partition): [number, number][] { return [p.door, p.niche].filter((f): f is NonNullable<typeof f> => !!f).map(f => [f.offset, f.offset + f.width]); }

type Tee = { ok: true; corners: [P, P]; strip: Strip | null } | { ok: false; code: JunctionCode; text: string };
/** The approved T rule: butting partition b (its end e inside main m) cut at m's near face. */
function tee(parts: Partition[], pgs: PartitionGeometry[], ax: Axis[], m: number, b: number, e: "a" | "b", S: P[]): Tee {
  const pm = parts[m]!, pb = parts[b]!, M = pgs[m]!, B = pgs[b]!, am = ax[m]!, ab = ax[b]!;
  const name = `${B.id} into ${M.id}`;
  // 1. the main passes through: the shared block on its straight part
  const [lo, hi] = straight(M, am.L), proj = S.map(q => dot(sub(q, pm.a), am.u));
  if (Math.min(...proj) < lo || Math.max(...proj) > hi) return { ok: false, code: "junction-t-main-end", text: `${name}: the joint is not on the straight part of ${M.id}` };
  // 2. the butting end stays inside the main (does not poke out of its far face)
  if (!endCorners(B.corners!, e).every(q => inside(M.corners!, q))) return { ok: false, code: "junction-t-through", text: `${name}: the end runs out of the far face` };
  // 3. angle
  const cr = cross(ab.u, am.u);
  if (Math.abs(cr) < SIN_MIN) return { ok: false, code: "junction-t-angle", text: `${name}: below ${MIN_JOINT_DEG}°` };
  // 4. heights: the butting partition within the main's interval
  if (B.z0 < M.z0 - GEO_TOL || B.z1 > M.z1 + GEO_TOL) return { ok: false, code: "junction-t-height", text: `${name}: ${B.id} reaches above or below ${M.id} (a stepped end)` };
  // 5. glass main
  if (M.glass) return { ok: false, code: "junction-t-glass", text: `${name}: ${M.id} is glass` };
  // geometry: the near face of the main, on the side of the butting partition's other end
  const other = pb[e === "a" ? "b" : "a"], side: 1 | -1 = cross(am.u, sub(other, pm.a)) >= 0 ? 1 : -1;
  const Q = add(pm.a, mul(am.n, (side * pm.thickness) / 2));
  const cut = (base: P) => cross(sub(Q, base), am.u) / cr;           // axis parameter (from base, along ab.u) on the face line
  const corners = ([1, -1] as const).map(sg => { const base = add(pb.a, mul(ab.n, (sg * pb.thickness) / 2)); return add(base, mul(ab.u, cut(base))); }) as [P, P];
  const sc = cut(pb.a), zw = Math.abs(((pb.thickness / 2) * dot(ab.u, am.u)) / cr);   // the new end's mitre zone half-width
  const along = corners.map(q => dot(sub(q, pm.a), am.u)), s0 = Math.min(...along), s1 = Math.max(...along);
  // 6. doorways / niches: none of the main's over the hidden strip; none of the butting one's in its cut-off part
  if (featuresOf(pm).some(([f0, f1]) => Math.min(f1, s1) - Math.max(f0, s0) > GEO_TOL)) return { ok: false, code: "junction-t-door", text: `${name}: a doorway or niche of ${M.id} is at the joint` };
  const keepTo = e === "b" ? sc - (zw > GEO_TOL ? zw : 0) : sc + (zw > GEO_TOL ? zw : 0);
  if (featuresOf(pb).some(([f0, f1]) => (e === "b" ? f1 > keepTo + GEO_TOL : f0 < keepTo - GEO_TOL))) return { ok: false, code: "junction-t-door", text: `${name}: a doorway or niche of ${B.id} reaches the joint` };
  // a doorway ending exactly at a square cut (Codex C3a.1-4): only the material above its head meets the main; at an
  // oblique cut, or for a niche, what meets the main there is not modelled
  let z0 = B.z0;
  const touches = (f: { offset: number; width: number }) => Math.abs((e === "b" ? f.offset + f.width : f.offset) - keepTo) <= GEO_TOL;
  if ((pb.niche && touches(pb.niche)) || (pb.door && touches(pb.door) && zw > GEO_TOL)) return { ok: false, code: "junction-t-door", text: `${name}: a doorway or niche of ${B.id} ends at the joint` };
  if (pb.door && touches(pb.door)) z0 = Math.max(z0, pb.door.height);
  return { ok: true, corners, strip: B.z1 - z0 > GEO_TOL ? { face: side, along: [s0, s1], up: [z0, B.z1], by: B.id } : null };
}

/** A butting end drawn flush with a face (vertical contact): both end corners on one face line of the main, on its
 *  straight part. The strip is the end's width × the shared vertical interval. */
type Butt = { m: number; b: number; e: "a" | "b"; strip: Strip | null; fail: string | null };
function butt(parts: Partition[], pgs: PartitionGeometry[], ax: Axis[], m: number, b: number): Butt | null {
  const pm = parts[m]!, pb = parts[b]!, M = pgs[m]!, am = ax[m]!, [lo, hi] = straight(M, am.L);
  for (const e of ["a", "b"] as const) {
    const cs = endCorners(pgs[b]!.corners!, e);
    for (const side of [1, -1] as const) {
      const Q = add(pm.a, mul(am.n, (side * pm.thickness) / 2));
      if (!cs.every(q => Math.abs(cross(am.u, sub(q, Q))) <= GEO_TOL)) continue;
      // the end must face the main: the butting partition's other end on this side
      const other = pb[e === "a" ? "b" : "a"];
      if ((cross(am.u, sub(other, pm.a)) >= 0 ? 1 : -1) !== side) continue;
      const along = cs.map(q => dot(sub(q, pm.a), am.u)), s0 = Math.min(...along), s1 = Math.max(...along);
      if (s0 < lo || s1 > hi) continue;
      let z0 = Math.max(M.z0, pgs[b]!.z0);
      const z1 = Math.min(M.z1, pgs[b]!.z1);
      if (z1 - z0 <= GEO_TOL) continue;
      // doorways / niches at the contact (Codex C3a.1-1): the main's over the strip → not modelled; the butting
      // partition's doorway reaching this end → only the material above its head touches; its niche there → not modelled
      if (featuresOf(pm).some(([f0, f1]) => Math.min(f1, s1) - Math.max(f0, s0) > GEO_TOL)) return { m, b, e, strip: null, fail: `a doorway or niche of ${M.id} is at the contact with ${pgs[b]!.id}` };
      const Lb = ax[b]!.L, reaches = (f: { offset: number; width: number }) => (e === "a" ? f.offset <= GEO_TOL : f.offset + f.width >= Lb - GEO_TOL);
      if (pb.niche && reaches(pb.niche)) return { m, b, e, strip: null, fail: `a niche of ${pgs[b]!.id} reaches its end at ${M.id}` };
      if (pb.door && reaches(pb.door)) z0 = Math.max(z0, pb.door.height);
      if (z1 - z0 <= GEO_TOL) return { m, b, e, strip: null, fail: null };      // nothing above the doorway: a line contact
      return { m, b, e, strip: { face: side, along: [s0, s1], up: [z0, z1], by: pgs[b]!.id }, fail: null };
    }
  }
  return null;
}

/** Total length along which two polygons' edges coincide (within GEO_TOL): parallel edges on one line, overlapping. */
function sharedLength(A: P[], B: P[]): number {
  let total = 0;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
    const a0 = A[i]!, a1 = A[(i + 1) % A.length]!, b0 = B[j]!, b1 = B[(j + 1) % B.length]!;
    const la = len(sub(a1, a0));
    if (la <= GEO_TOL) continue;
    if (segDistToLine(b0, a0, a1) > GEO_TOL || segDistToLine(b1, a0, a1) > GEO_TOL) continue;
    const u = mul(sub(a1, a0), 1 / la), t0 = dot(sub(b0, a0), u), t1 = dot(sub(b1, a0), u);
    const o = Math.min(la, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1));
    if (o > 0) total += o;
  }
  return total;
}
const segDistToLine = (p: P, a: P, b: P) => Math.abs(cross(sub(b, a), sub(p, a))) / len(sub(b, a));
export const footprintArea = (pts: P[] | null) => (pts ? polyArea(pts) : null);
