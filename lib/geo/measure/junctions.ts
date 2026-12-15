// Stage C3a.1: junction resolution (owner, 13 December 2026; plan: issue #36, decisions 1–4). Pure; float64, inches.
// How two partitions that meet are measured, WITHOUT changing the stored geometry and never by element order or ID:
//   - T (one partition's end inside the other, approved rule): the butting partition is measured up to the actual
//     FACE of the main partition (its face lines cut at the main's face line, like a mitre on a room wall); the
//     shared block stays with the main partition only; a strip of the main's face is hidden.
//   - a butting T drawn to the face (vertical contact): the same strip, nothing to trim.
//   - L (both ends inside each other, Stage C3a.2): a mitre corner — both partitions cut along the joint O–I (O where the
//     outer faces meet, I where the inner faces meet); each owns its side; the outer notch the drawn rectangles leave
//     (corner fill) lies inside the two cut footprints and is reported once per pair, never added again.
//   - X (neither end inside, Stage C3a.2): the taller partition (whose vertical interval contains the other's) runs
//     through, then the thicker; a tie, a partial vertical overlap or a choice resting on an unconfirmed height or
//     thickness is unavailable. The other is split into pieces, each cut at a face of the through partition (the T cut,
//     once on each side); a strip is hidden on each face of the through partition.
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
  | "junction-x-tie" | "junction-multiple" | "junction-contact-face" | "junction-t-two-mains" | "junction-strip-overlap" | "junction-butt-door" | "junction-strip-outside"
  | "junction-l-angle" | "junction-l-height" | "junction-l-glass" | "junction-l-door" | "junction-l-length" | "junction-l-fill"
  | "junction-l-uncertain" | "junction-l-corner" | "junction-x-height" | "junction-x-end" | "junction-x-angle" | "junction-x-glass"
  | "junction-x-door" | "junction-x-length" | "junction-x-zones" | "junction-x-uncertain";
export type Resolution = {
  kind: "t" | "butt" | "l" | "x" | "multiple" | "edge" | "face" | "none";
  rule: "snapped-t" | "butt-t" | "mitre-l" | "through-x" | null;
  main: string | null; butting: string | null;          // T / butt: who is who (decided by geometry)
  through: string | null;                               // X: who runs through (null: tie / not decidable)
  ok: boolean; code: JunctionCode | null; text: string;
  cornerFill: number | null;                            // L: the outer notch inside the two cut footprints (once per pair)
};
export type Strip = { face: 1 | -1; along: [number, number]; up: [number, number]; by: string };
export type Cap = { kind: "free" | "wall" | "corner" | "butt" | "trimmed" | "mitre"; by: string | null; hidden: [number, number] | null };
/** What resolution may rest on: values from defaults (room height, tray ceiling, default thickness) are unconfirmed. */
export type Certainty = { topUncertain: boolean[]; bottomUncertain: boolean[]; thicknessUncertain: boolean[] };
export type Resolved = {
  pairs: Map<string, Resolution>;                       // key: `${i}|${j}` with i < j
  per: {
    problems: { code: JunctionCode; text: string }[];   // unresolved junctions of this partition (→ unavailable)
    hiddenUnknown: { code: JunctionCode; text: string }[];
    effective: P[] | null;                              // the footprint measured (trimmed for a butting partition)
    pieces: P[][] | null;                               // the measured polygons (one, or several for a split partition)
    trimmedBy: string[];                                // mains this partition was cut at
    strips: Strip[];                                    // hidden strips on this partition's faces
    caps: { a: Cap; b: Cap };
  }[];
};
type Axis = { u: P; n: P; L: number };
const axisOf = (p: Partition): Axis => { const d = sub(p.b, p.a), L = len(d), u = mul(d, 1 / L); return { u, n: { x: -u.y, y: u.x }, L }; };
const endCorners = (c: P[], e: "a" | "b"): [P, P] => (e === "a" ? [c[0]!, c[3]!] : [c[1]!, c[2]!]);   // [σ=+1, σ=−1]
const inside = (poly: P[], q: P) => inPoly(poly, q) || boundaryDist(poly, q) <= GEO_TOL;

export function resolveJunctions(parts: Partition[], pgs: PartitionGeometry[], pairs: { i: number; j: number; kind: string }[], room: P[] = [], cert?: Certainty): Resolved {
  const C: Certainty = cert ?? { topUncertain: parts.map(() => false), bottomUncertain: parts.map(() => false), thicknessUncertain: parts.map(() => false) };
  const ax = parts.map(axisOf);
  const per: Resolved["per"] = parts.map((_, i) => ({
    problems: [], hiddenUnknown: [], effective: pgs[i]!.corners ? [...pgs[i]!.corners!] : null, pieces: null, trimmedBy: [], strips: [],
    caps: { a: capOf(pgs[i]!, "a"), b: capOf(pgs[i]!, "b") },
  }));
  const out = new Map<string, Resolution>();
  const shared = (i: number, j: number) => clipConvex(pgs[i]!.corners!, pgs[j]!.corners!);
  const vOver = (i: number, j: number) => Math.min(pgs[i]!.z1, pgs[j]!.z1) - Math.max(pgs[i]!.z0, pgs[j]!.z0) > GEO_TOL;
  const overlapPairs = pairs.filter(x => x.kind === "volume-overlap");
  const res = (r: Partial<Resolution> & Pick<Resolution, "kind">): Resolution => ({ rule: null, main: null, butting: null, through: null, ok: true, code: null, text: "", cornerFill: null, ...r });
  const crosses: { s: number; t: number; key: string; near: [P, P]; far: [P, P]; zone: [number, number]; strips: [Strip, Strip] }[] = [];
  const mitres: { i: number; j: number; key: string; ei: "a" | "b"; ej: "a" | "b"; ci: [P, P]; cj: [P, P] }[] = [];
  const trims: { i: number; e: "a" | "b"; corners: [P, P]; main: number }[] = [];
  const joins: { b: number; e: "a" | "b"; m: number; strip: Strip | null; cap: Cap; key: string }[] = [];    // every end that met a main

  for (const { i, j } of overlapPairs) {
    const A = pgs[i]!, B = pgs[j]!, key = `${i}|${j}`, S = shared(i, j);
    // a third partition in the same block → not a two-partition junction
    const third = pgs.findIndex((C, k) => k !== i && k !== j && !!C.corners && S.length >= 3 && vOver(k, i) && vOver(k, j) && (() => { const s3 = clipConvex(S, C.corners!); return s3.length >= 3 && minWidth(s3) > GEO_TOL; })());
    if (third >= 0) { fail(key, i, j, res({ kind: "multiple", ok: false, code: "junction-multiple", text: `${A.id}, ${B.id} and ${pgs[third]!.id} share one block` })); continue; }
    const endsIn = (x: number, y: number) => (["a", "b"] as const).filter(e => inside(pgs[y]!.corners!, parts[x]![e]));
    const inA = endsIn(i, j), inB = endsIn(j, i);         // ends of A inside B, ends of B inside A
    if (inA.length && inB.length) {
      if (inA.length !== 1 || inB.length !== 1) { fail(key, i, j, res({ kind: "l", ok: false, code: "junction-l-corner", text: `${A.id} and ${B.id} overlap at more than one end` })); continue; }
      const l = mitre(parts, pgs, ax, C, i, j, inA[0]!, inB[0]!);
      if (!l.ok) { fail(key, i, j, res({ kind: "l", ok: false, code: l.code, text: l.text })); continue; }
      out.set(key, res({ kind: "l", rule: "mitre-l", text: `${A.id} and ${B.id} meet in a mitre corner` }));
      trims.push({ i, e: inA[0]!, corners: l.ci, main: j }, { i: j, e: inB[0]!, corners: l.cj, main: i });
      joins.push({ b: i, e: inA[0]!, m: j, strip: null, cap: { kind: "mitre", by: B.id, hidden: null }, key }, { b: j, e: inB[0]!, m: i, strip: null, cap: { kind: "mitre", by: A.id, hidden: null }, key });
      mitres.push({ i, j, key, ei: inA[0]!, ej: inB[0]!, ci: l.ci, cj: l.cj });
      continue;
    }
    if (!inA.length && !inB.length) {
      const x = crossing(parts, pgs, ax, C, i, j, S);
      if (!x.ok) { fail(key, i, j, res({ kind: "x", ok: false, through: x.through === null ? null : pgs[x.through]!.id, code: x.code, text: x.text })); continue; }
      out.set(key, res({ kind: "x", rule: "through-x", through: pgs[x.t]!.id, main: pgs[x.t]!.id, butting: pgs[x.s]!.id, text: `${pgs[x.t]!.id} runs through ${pgs[x.s]!.id}` }));
      crosses.push({ s: x.s, t: x.t, key, near: x.near, far: x.far, zone: x.zone, strips: x.strips });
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
  // an L is one joint of two ends: if either end also meets something else, the whole corner is undefined
  for (const x of joins) if (x.cap.kind === "mitre" && twice.has(`${x.b}/${x.e}`)) for (const y of joins) if (y.key === x.key && y !== x) twice.add(`${y.b}/${y.e}`);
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
  // X: the split partitions' pieces, cut in axis order; zones must be independent (never cut twice, any order)
  const bySplit = new Map<number, typeof crosses>();
  for (const c of crosses) bySplit.set(c.s, [...(bySplit.get(c.s) ?? []), c]);
  const xFail = (c: (typeof crosses)[number], code: JunctionCode, text: string) => {
    out.set(c.key, { ...out.get(c.key)!, ok: false, code, text });
    per[c.s]!.problems.push({ code, text });
    per[c.t]!.hiddenUnknown.push({ code, text });
  };
  for (const [sIdx, cs] of bySplit) {
    const sorted = [...cs].sort((p, q) => p.zone[0] - q.zone[0]);
    const eff = per[sIdx]!.effective, u = ax[sIdx]!.u, A0 = parts[sIdx]!.a, sOf = (q: P) => dot(sub(q, A0), u);
    let bad: string | null = null;
    for (let k = 0; k + 1 < sorted.length; k++) if (sorted[k]!.zone[1] >= sorted[k + 1]!.zone[0] - GEO_TOL) bad = `${pgs[sorted[k]!.t]!.id} and ${pgs[sorted[k + 1]!.t]!.id} cross ${pgs[sIdx]!.id} in overlapping zones`;
    if (eff && !bad) {
      // the zones must lie between the (possibly trimmed) ends of the split partition
      const ends = [Math.max(sOf(eff[0]!), sOf(eff[3]!)), Math.min(sOf(eff[1]!), sOf(eff[2]!))];
      if (sorted[0]!.zone[0] <= ends[0]! + GEO_TOL || sorted[sorted.length - 1]!.zone[1] >= ends[1]! - GEO_TOL) bad = `a crossing reaches an end of ${pgs[sIdx]!.id}`;
    }
    if (bad) { for (const c of sorted) xFail(c, "junction-x-zones", bad); continue; }
    if (!eff) continue;
    const pieces: P[][] = [];
    let start: [P, P] = [eff[0]!, eff[3]!];
    for (const c of sorted) { pieces.push([start[0], c.near[0], c.near[1], start[1]]); start = c.far; }
    pieces.push([start[0], eff[1]!, eff[2]!, start[1]]);
    if (pieces.some(pc => dot(sub(pc[1]!, pc[0]!), u) <= GEO_TOL || dot(sub(pc[2]!, pc[3]!), u) <= GEO_TOL)) { for (const c of sorted) xFail(c, "junction-x-length", `a piece of ${pgs[sIdx]!.id} has no length`); continue; }
    per[sIdx]!.pieces = pieces;
    per[sIdx]!.trimmedBy.push(...sorted.map(c => pgs[c.t]!.id));
    for (const c of sorted) per[c.t]!.strips.push(...c.strips);
  }
  // a partition cut at its own main keeps only the strips that still lie on its trimmed faces (Codex C3a.1-3)
  for (const x of joins) {
    if (twice.has(`${x.b}/${x.e}`)) continue;
    const host = per[x.m]!, eff = host.effective;
    if (!eff || !host.trimmedBy.length || !x.strip) continue;
    const st0 = x.strip, u = ax[x.m]!.u, A0 = parts[x.m]!.a, sOf = (q: P) => dot(sub(q, A0), u);
    const onSome = (host.pieces ?? [eff]).some(pc => {
      const [f0, f1] = st0.face === 1 ? [pc[0]!, pc[1]!] : [pc[3]!, pc[2]!];
      const lo = Math.min(sOf(f0), sOf(f1)), hi = Math.max(sOf(f0), sOf(f1));
      return st0.along[0] >= lo - GEO_TOL && st0.along[1] <= hi + GEO_TOL;
    });
    if (onSome) continue;
    const text = `${pgs[x.b]!.id} meets ${pgs[x.m]!.id} where ${pgs[x.m]!.id} has been cut back: that contact is not defined`;
    host.strips = host.strips.filter(st => st !== st0);
    host.hiddenUnknown.push({ code: "junction-strip-outside", text });
    per[x.b]!.hiddenUnknown.push({ code: "junction-strip-outside", text });
    per[x.b]!.caps[x.e] = capOf(pgs[x.b]!, x.e);
    out.set(x.key, { ...out.get(x.key)!, ok: false, code: "junction-strip-outside", text });
  }
  per.forEach((x, i) => {
    if (!x.effective || !x.trimmedBy.length || x.pieces) return;
    const u = ax[i]!.u, e = x.effective;
    if (dot(sub(e[1]!, e[0]!), u) <= GEO_TOL || dot(sub(e[2]!, e[3]!), u) <= GEO_TOL || !convex(e)) x.problems.push({ code: "junction-t-length", text: "a face has no length after the cuts" });
  });
  // L: judged on its own corner only (so the result never depends on other junctions or their order): each partition
  // with only this end mitred must be convex; the corner zone (the hull of both drawn ends and O, I — the corner block
  // and the fill) must stay inside the room and clear of every third partition as measured; and every drawn square
  // inch of the two must stay with one of them
  for (const { i, j, key, ei, ej, ci, cj } of mitres) {
    const r = out.get(key)!;
    if (!r.ok) continue;
    const local = (k: number, e: "a" | "b", cs: [P, P]) => { const c = [...pgs[k]!.corners!]; if (e === "a") { c[0] = cs[0]; c[3] = cs[1]; } else { c[1] = cs[0]; c[2] = cs[1]; } return c; };
    const li = local(i, ei, ci), lj = local(j, ej, cj), di = pgs[i]!.corners!, dj = pgs[j]!.corners!;
    const zone = hull([...endCorners(di, ei), ...endCorners(dj, ej), ...ci, ...cj]);
    // the whole zone inside the room: no zone corner outside, and no room corner (a notch of a concave room) inside the
    // zone — the zone is convex, so these two cover every way it can leave the room (Codex C3a.2-1)
    const outside = room.length >= 3 && (zone.some(q => !inPoly(room, q) && boundaryDist(room, q) > GEO_TOL) || room.some(q => inPoly(zone, q) && boundaryDist(zone, q) > GEO_TOL));
    const third = pgs.some((Cg, k) => k !== i && k !== j && !!Cg.corners && (per[k]!.pieces ?? [per[k]!.effective ?? Cg.corners!]).some(q => { const sh = clipConvex(zone, q); return sh.length >= 3 && minWidth(sh) > GEO_TOL; }));
    const area0 = (q: P[]) => (q.length >= 3 ? polyArea(q) : 0);
    const inDrawn = (e: P[]) => { const a = clipConvex(e, di), b = clipConvex(e, dj); return area0(a) + area0(b) - area0(a.length >= 3 ? clipConvex(a, dj) : []); };
    const unionD = polyArea(di) + polyArea(dj) - area0(clipConvex(di, dj));
    const lost = unionD - inDrawn(li) - inDrawn(lj);
    const why = !convex(li) || !convex(lj) ? "a mitred footprint is not convex" : outside ? "the mitred corner leaves the room" : third ? "the mitred corner overlaps another partition"
      : lost > 1e-9 * Math.max(1, unionD) ? `the mitre would leave ${lost.toPrecision(4)} sq in of the drawn partitions with neither` : null;
    if (why) {
      const text = `${pgs[i]!.id} and ${pgs[j]!.id}: ${why}`;
      out.set(key, { ...r, ok: false, code: "junction-l-fill", text });
      for (const k of [i, j]) {
        per[k]!.problems.push({ code: "junction-l-fill", text });
        for (const e of ["a", "b"] as const) if (per[k]!.caps[e].kind === "mitre" && per[k]!.caps[e].by === pgs[k === i ? j : i]!.id) per[k]!.caps[e] = capOf(pgs[k]!, e);
      }
      continue;
    }
    out.set(key, { ...r, cornerFill: Math.max(0, polyArea(li) + polyArea(lj) - unionD) });
  }
  per.forEach(x => { if (x.problems.length) { x.effective = null; x.pieces = null; } else if (x.effective && !x.pieces) x.pieces = [x.effective]; });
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

/** Convex hull (monotone chain). */
function hull(pts: P[]): P[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y), half = (arr: P[]) => { const h: P[] = []; for (const q of arr) { while (h.length >= 2 && cross(sub(h[h.length - 1]!, h[h.length - 2]!), sub(q, h[h.length - 2]!)) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half([...p].reverse())];
}
/** Convex quadrilateral (either winding), no self-intersection. */
function convex(q: P[]): boolean {
  let pos = false, neg = false;
  for (let k = 0; k < q.length; k++) { const c = cross(sub(q[(k + 1) % q.length]!, q[k]!), sub(q[(k + 2) % q.length]!, q[(k + 1) % q.length]!)); if (c > 1e-12) pos = true; if (c < -1e-12) neg = true; }
  return !(pos && neg);
}
const lineHit = (p: P, u: P, q: P, v: P): P | null => { const d = cross(u, v); if (Math.abs(d) < 1e-15) return null; return add(p, mul(u, cross(sub(q, p), v) / d)); };
/** Equal vertical intervals that do not rest on one unconfirmed bound against a confirmed one. */
function sameInterval(pgs: PartitionGeometry[], C: Certainty, i: number, j: number): "same" | "different" | "uncertain" {
  const A = pgs[i]!, B = pgs[j]!;
  if (Math.abs(A.z0 - B.z0) > GEO_TOL || Math.abs(A.z1 - B.z1) > GEO_TOL) return "different";
  if (C.topUncertain[i] !== C.topUncertain[j] || C.bottomUncertain[i] !== C.bottomUncertain[j]) return "uncertain";
  return "same";
}

type Mitre = { ok: true; ci: [P, P]; cj: [P, P] } | { ok: false; code: JunctionCode; text: string };
/** The approved L rule: a mitre along O–I (outer face lines meet at O, inner at I), general angles and thicknesses. */
function mitre(parts: Partition[], pgs: PartitionGeometry[], ax: Axis[], C: Certainty, i: number, j: number, ei: "a" | "b", ej: "a" | "b"): Mitre {
  const pi = parts[i]!, pj = parts[j]!, ai = ax[i]!, aj = ax[j]!, name = `${pgs[i]!.id} and ${pgs[j]!.id}`;
  const cr = cross(ai.u, aj.u);
  if (Math.abs(cr) < SIN_MIN) return { ok: false, code: "junction-l-angle", text: `${name}: the corner angle is outside 1°…179°` };
  // the axes must meet inside both footprints (a corner, not a mere overlap)
  const X = lineHit(pi.a, ai.u, pj.a, aj.u)!;
  if (!inside(pgs[i]!.corners!, X) || !inside(pgs[j]!.corners!, X)) return { ok: false, code: "junction-l-corner", text: `${name}: the axes do not meet inside both partitions` };
  const sh = sameInterval(pgs, C, i, j);
  if (sh === "different") return { ok: false, code: "junction-l-height", text: `${name}: different heights (a stepped corner)` };
  if (sh === "uncertain") return { ok: false, code: "junction-l-uncertain", text: `${name}: equal heights only by an assumed room height` };
  if (pgs[i]!.glass || pgs[j]!.glass) return { ok: false, code: "junction-l-glass", text: `${name}: glass corner` };
  // outer face of each: away from the partner's body (the side of the partner's far end)
  const farJ = pj[ej === "a" ? "b" : "a"], farI = pi[ei === "a" ? "b" : "a"];
  const inI: 1 | -1 = cross(ai.u, sub(farJ, pi.a)) >= 0 ? 1 : -1, inJ: 1 | -1 = cross(aj.u, sub(farI, pj.a)) >= 0 ? 1 : -1;
  const face = (p: Partition, a: Axis, sg: number) => add(p.a, mul(a.n, (sg * p.thickness) / 2));
  const O = lineHit(face(pi, ai, -inI), ai.u, face(pj, aj, -inJ), aj.u)!, I = lineHit(face(pi, ai, inI), ai.u, face(pj, aj, inJ), aj.u)!;
  const ci = ([1, -1] as const).map(sg => (sg === inI ? I : O)) as [P, P], cj = ([1, -1] as const).map(sg => (sg === inJ ? I : O)) as [P, P];
  // doorways / niches: none reaching the joint zone on either partition
  // checked for both partitions before choosing the reason, so the reason never depends on their order
  const zones = ([[pi, ai, ei, ci], [pj, aj, ej, cj]] as const).map(([p, a, e, cs]) => { const ss = cs.map(q => dot(sub(q, p.a), a.u)); return { p, a, e, z0: Math.min(...ss), z1: Math.max(...ss) }; });
  if (zones.some(({ p, e, z0, z1 }) => featuresOf(p).some(([f0, f1]) => (e === "b" ? f1 > z0 - GEO_TOL : f0 < z1 + GEO_TOL)))) return { ok: false, code: "junction-l-door", text: `${name}: a doorway or niche reaches the corner` };
  if (zones.some(({ a, e, z0, z1 }) => (e === "b" ? z0 <= GEO_TOL : z1 >= a.L - GEO_TOL))) return { ok: false, code: "junction-l-length", text: `${name}: the corner reaches the far end` };
  return { ok: true, ci, cj };
}

type Cross = { ok: true; t: number; s: number; near: [P, P]; far: [P, P]; zone: [number, number]; strips: [Strip, Strip] } | { ok: false; code: JunctionCode; text: string; through: number | null };
/** The approved X rule: the taller runs through, then the thicker; the other is cut at both of its faces. */
function crossing(parts: Partition[], pgs: PartitionGeometry[], ax: Axis[], C: Certainty, i: number, j: number, S: P[]): Cross {
  const A = pgs[i]!, B = pgs[j]!, name = `${A.id} and ${B.id}`;
  const aHasB = A.z0 <= B.z0 + GEO_TOL && A.z1 >= B.z1 - GEO_TOL, bHasA = B.z0 <= A.z0 + GEO_TOL && B.z1 >= A.z1 - GEO_TOL;
  let t: number | null = null, uncertain = false;
  if (aHasB && !bHasA) t = i; else if (bHasA && !aHasB) t = j;
  if (!aHasB && !bHasA) return { ok: false, code: "junction-x-height", text: `${name}: the vertical intervals overlap only in part`, through: null };
  // the containment must not rest on one unconfirmed bound compared with a confirmed one
  const topSame = Math.abs(A.z1 - B.z1) <= GEO_TOL, botSame = Math.abs(A.z0 - B.z0) <= GEO_TOL;
  if ((!topSame || C.topUncertain[i] !== C.topUncertain[j]) && (C.topUncertain[i] || C.topUncertain[j])) uncertain = true;
  if ((!botSame || C.bottomUncertain[i] !== C.bottomUncertain[j]) && (C.bottomUncertain[i] || C.bottomUncertain[j])) uncertain = true;
  if (t === null) {
    const ta = parts[i]!.thickness, tb = parts[j]!.thickness;
    if (Math.abs(ta - tb) <= GEO_TOL) return { ok: false, code: "junction-x-tie", text: `${name} cross with equal heights and thicknesses: which runs through is not recorded`, through: null };
    t = ta > tb ? i : j;
    if (C.thicknessUncertain[i] || C.thicknessUncertain[j]) uncertain = true;
  }
  if (uncertain) return { ok: false, code: "junction-x-uncertain", text: `${name}: which runs through rests on an assumed height or thickness`, through: t };
  const s = t === i ? j : i, pt = parts[t]!, ps = parts[s]!, T = pgs[t]!, Sg = pgs[s]!, at = ax[t]!, as = ax[s]!;
  for (const [g, a] of [[T, at], [Sg, as]] as const) {
    const [lo, hi] = straight(g, a.L), pr = S.map(q => dot(sub(q, parts[pgs.indexOf(g)]!.a), a.u));
    if (Math.min(...pr) < lo || Math.max(...pr) > hi) return { ok: false, code: "junction-x-end", text: `${name}: the crossing is not on the straight part of ${g.id}`, through: t };
  }
  const cr = cross(as.u, at.u);
  if (Math.abs(cr) < SIN_MIN) return { ok: false, code: "junction-x-angle", text: `${name}: below ${MIN_JOINT_DEG}°`, through: t };
  if (T.glass || Sg.glass) return { ok: false, code: "junction-x-glass", text: `${name}: glass crossing`, through: t };
  // the split partition cut at both faces of the through one: the face toward its start a first
  const sideA: 1 | -1 = cross(at.u, sub(ps.a, pt.a)) >= 0 ? 1 : -1;
  const cutAt = (side: number) => {
    const Q = add(pt.a, mul(at.n, (side * pt.thickness) / 2));
    return ([1, -1] as const).map(sg => { const base = add(ps.a, mul(as.n, (sg * ps.thickness) / 2)); return add(base, mul(as.u, cross(sub(Q, base), at.u) / cr)); }) as [P, P];
  };
  const near = cutAt(sideA), far = cutAt(-sideA);
  const sOf = (q: P) => dot(sub(q, ps.a), as.u), zs = [...near, ...far].map(sOf), zone: [number, number] = [Math.min(...zs), Math.max(...zs)];
  const strip = (cs: [P, P], side: 1 | -1): Strip => { const al = cs.map(q => dot(sub(q, pt.a), at.u)); return { face: side, along: [Math.min(...al), Math.max(...al)], up: [Sg.z0, Sg.z1], by: Sg.id }; };
  const strips: [Strip, Strip] = [strip(near, sideA), strip(far, (-sideA) as 1 | -1)];
  // doorways / niches: none of the through partition over either strip; none of the split one at the crossing
  if (featuresOf(pt).some(([f0, f1]) => strips.some(st => Math.min(f1, st.along[1]) - Math.max(f0, st.along[0]) > GEO_TOL))) return { ok: false, code: "junction-x-door", text: `${name}: a doorway or niche of ${T.id} is at the crossing`, through: t };
  if (featuresOf(ps).some(([f0, f1]) => Math.min(f1, zone[1]) - Math.max(f0, zone[0]) > -GEO_TOL)) return { ok: false, code: "junction-x-door", text: `${name}: a doorway or niche of ${Sg.id} reaches the crossing`, through: t };
  return { ok: true, t, s, near, far, zone, strips };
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
