// QuoteMaister Geometry Engine v2 — matching the walls of a new outline to the room's walls (Stage A).
// A redrawn or rescanned outline must not re-number the walls: a wall is identified by where it is, not by its place
// in the list. Rules (deterministic, independent of the start corner and the drawing direction):
//   same      — same two corners (either direction): the wall keeps its ID ("reversed" when the direction flipped);
//   resized   — one old wall and one new wall on the same line that overlap, with nothing else involved: same ID;
//   split     — one old wall now covered by several new walls: none of them inherits the ID (which piece "is" the old
//               wall is ambiguous); all get new IDs;
//   merged    — several old walls now one new wall: a new ID;
//   ambiguous — several old and several new walls overlapping each other: new IDs;
//   removed   — an old wall with nothing new on its line.
// One old ID is never given to two new walls. What happens to the openings on split, merged, ambiguous or removed
// walls is decided by the operation (and always confirmed by the owner). Pure.
import type { Lock, P, Wall } from "./types";
import { TOL, cross, dot, lockOf, samePoint, sub, unit, wallLength } from "./walls";

export type WallFate = { kind: "same" | "reversed" | "resized" | "split" | "merged" | "ambiguous" | "removed"; newIds: string[] };

/** Do two segments lie on one line and overlap by more than a point? */
function overlapOnLine(a: { a: P; b: P }, b: { a: P; b: P }): boolean {
  const u = unit(a), la = wallLength(a);
  if (Math.abs(cross(u, sub(b.a, a.a))) > TOL || Math.abs(cross(u, sub(b.b, a.a))) > TOL) return false;
  const t0 = dot(sub(b.a, a.a), u), t1 = dot(sub(b.b, a.a), u);
  return Math.min(la, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)) > TOL;
}

export function matchWalls(old: Wall[], points: P[], locks: (Lock | null | undefined)[] | undefined, taken: Set<string>):
  { walls: Wall[]; fates: Map<string, WallFate> } {
  const n = points.length;
  const edges = points.map((a, j) => ({ a: { ...a }, b: { ...points[(j + 1) % n]! } }));
  const ids: (string | null)[] = edges.map(() => null);
  const fates = new Map<string, WallFate>();
  const usedOld = new Set<string>();
  // 1. same two corners
  edges.forEach((e, j) => {
    const w = old.find(o => !usedOld.has(o.id) && ((samePoint(o.a, e.a) && samePoint(o.b, e.b)) || (samePoint(o.a, e.b) && samePoint(o.b, e.a))));
    if (!w) return;
    ids[j] = w.id; usedOld.add(w.id);
    fates.set(w.id, { kind: samePoint(w.a, e.a) ? "same" : "reversed", newIds: [w.id] });
  });
  // 2. walls on the same line that overlap: components of the overlap relation decide
  const restOld = old.filter(o => !usedOld.has(o.id)), restNew = edges.map((_, j) => j).filter(j => ids[j] === null);
  const links = restOld.map(o => restNew.filter(j => overlapOnLine(o, edges[j]!)));
  const seenOld = new Set<number>(), seenNew = new Set<number>();
  const fresh = () => { let k = taken.size, id = `w-${k}`; while (taken.has(id)) id = `w-${++k}`; taken.add(id); return id; };
  restOld.forEach((_, i0) => {
    if (seenOld.has(i0) || !links[i0]!.length) return;
    // the connected component of old wall i0
    const co = new Set<number>([i0]), cn = new Set<number>(), stack = [i0];
    while (stack.length) {
      const i = stack.pop()!;
      for (const j of links[i]!) if (!cn.has(j)) { cn.add(j); restOld.forEach((_, k) => { if (!co.has(k) && links[k]!.includes(j)) { co.add(k); stack.push(k); } }); }
    }
    co.forEach(k => seenOld.add(k)); cn.forEach(j => seenNew.add(j));
    if (co.size === 1 && cn.size === 1) {
      const o = restOld[i0]!, j = [...cn][0]!;
      ids[j] = o.id; fates.set(o.id, { kind: "resized", newIds: [o.id] });
      return;
    }
    const newIds = [...cn].sort((x, y) => x - y).map(j => (ids[j] = fresh()));
    const kind = co.size === 1 ? "split" : cn.size === 1 ? "merged" : "ambiguous";
    co.forEach(k => fates.set(restOld[k]!.id, { kind, newIds }));
  });
  restOld.forEach(o => { if (!fates.has(o.id)) fates.set(o.id, { kind: "removed", newIds: [] }); });
  edges.forEach((_, j) => { if (ids[j] === null) ids[j] = fresh(); });
  const walls: Wall[] = edges.map((e, j) => {
    const lock = locks && locks.length === n ? (locks[j] ?? undefined) : lockOf(e.a, e.b);
    return lock ? { id: ids[j]!, a: e.a, b: e.b, lock } : { id: ids[j]!, a: e.a, b: e.b };
  });
  return { walls, fates };
}
