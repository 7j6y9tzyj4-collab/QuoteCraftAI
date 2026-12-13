// QuoteMaister Geometry Engine — keeping a room's parts inside its shape (owner, 12 December 2026).
// One check, run by the engine after a committed change to a room's size or shape (never while a size is being
// typed): every partition, door, window, niche and cut corner is compared with the room's new shape.
//   partition   cut to the stretch still inside the room; removed when less than 6" is left;
//   door/window (openings.ts) one that was correctly placed before the change and is not any more is put back on its
//               wall — slid along it, narrowed or lowered — or, when that is impossible, marked for the owner to check;
//               old openings that were already doubtful are left exactly as they are (marked for checking);
//   niche       shortened to the free part of its wall; cut corner shortened to 1" less than its walls (as the sketch
//               draws them). Partitions are checked against the room's real floor: cut corners out, niche bays in.
// Every adjustment is returned as a change, and every change needs the owner's confirmation (moving a door included);
// Undo puts the whole room back. Exact: no rounding.
import type { InnerWall, Opening, Part, Room } from "../survey";
import { clipSegment, partWall, rectParts, shapeOf, type Shape } from "./shape";
import { isDoor, placeAt, readOpenings, usable, type Spot } from "./openings";
import { parseLength, storeLength, same } from "./units";

export type ChangeKind = "partition" | "opening" | "niche" | "cut" | "outline";
export type ChangeAction = "clipped" | "removed" | "narrowed" | "shortened" | "moved" | "corrected" | "converted" | "split" | "needs-review";
export type Change = { kind: ChangeKind; id: string; action: ChangeAction; before: unknown; after?: unknown };
/** Every change to what the owner placed needs their confirmation — removing, resizing, moving, splitting, or marking
 *  for review. Only rewriting an old opening in the new model at exactly the same place ("converted") does not. */
export const isDestructive = (c: Change) => c.action !== "converted";

export const MIN_PARTITION = 6;   // a partition shorter than 6" is not kept

/** A door or niche of a partition (measured from the partition's start) after the start moved by `shift` and the
 *  partition is `len` long: same place in the room when it fits; slid back when it sticks out; narrowed when wider. */
function fitAlong<E extends { at: number; w: number }>(e: E, shift: number, len: number): { e: E; action?: ChangeAction } {
  let at = e.at - shift, w = e.w, action: ChangeAction | undefined;
  if (w > len) { w = len; action = "narrowed"; }
  if (at < 0) { at = 0; action = action ?? "moved"; }
  if (at + w > len) { at = len - w; action = action ?? "moved"; }
  if (same(at, e.at, 1e-12) && same(w, e.w, 1e-12)) return { e };
  return { e: { ...e, at, w }, action };
}

export function fitRoom(room: Room, s: Shape, before?: { room: Room; shape: Shape | null }): { room: Room; changes: Change[] } {
  const changes: Change[] = [];
  const L = s.box.x1 - s.box.x0, W = s.box.y1 - s.box.y0, H = parseLength(room.height);

  // 1. cut corners and niches first (rectangular rooms): the room's real floor depends on them
  const len = [L, W, L, W], cutAt: (number | undefined)[] = [];
  let parts: Part[] | undefined = room.parts;
  if (room.parts && !s.drawn) {
    const fitted = room.parts.map((p, i) => {
      if (p.kind !== "cut") return p;
      const k = ["AB", "BC", "CD", "DA"].indexOf(partWall(p, i)), a = parseLength(p.length), d = parseLength(p.depth);
      if (k < 0 || a === null || d === null || cutAt[k] !== undefined) return p;
      cutAt[k] = 1;
      const maxA = len[k]! - 1, maxD = len[(k + 1) % 4]! - 1;
      if (a <= maxA && d <= maxD) return p;
      const next = { ...p, length: storeLength(Math.max(0, Math.min(a, maxA))), depth: storeLength(Math.max(0, Math.min(d, maxD))) };
      changes.push({ kind: "cut", id: p.id, action: "shortened", before: p, after: next });
      return next;
    });
    // a niche fits the free part of its wall (between the cut corners), as the sketch draws it
    const { free } = rectParts({ ...room, parts: fitted }, L, W);
    parts = [];
    for (const [i, p] of fitted.entries()) {
      if (p.kind !== "add") { parts.push(p); continue; }
      const k = ["A", "B", "C", "D"].indexOf(partWall(p, i)), a = parseLength(p.length);
      if (k < 0 || a === null) { parts.push(p); continue; }
      const f = free(k).free;
      if (f < 1) {
        changes.push({ kind: "niche", id: p.id, action: "removed", before: p });
        // later parts without a saved wall keep the wall they had (it came from their place in the list)
        for (let j = i + 1; j < fitted.length; j++) if (!fitted[j]!.wall) fitted[j] = { ...fitted[j]!, wall: partWall(fitted[j]!, j) };
        continue;
      }
      if (a > f) { const next = { ...p, length: storeLength(f) }; changes.push({ kind: "niche", id: p.id, action: "shortened", before: p, after: next }); parts.push(next); continue; }
      parts.push(p);
    }
  }
  const fittedParts: Room = { ...room, parts };
  const boundary = s.drawn ? s.boundary : (shapeOf(fittedParts) ?? s).boundary;

  // 2. partitions against the real floor (cut corners excluded, niche bays included)
  const walls: InnerWall[] = [];
  for (const w of room.walls ?? []) {
    const c = clipSegment(boundary, [w.x1, w.y1], [w.x2, w.y2]);
    if (!c || Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) < MIN_PARTITION) { changes.push({ kind: "partition", id: w.id, action: "removed", before: w }); continue; }
    const kept = same(c[0][0], w.x1, 1e-9) && same(c[0][1], w.y1, 1e-9) && same(c[1][0], w.x2, 1e-9) && same(c[1][1], w.y2, 1e-9);
    let after: InnerWall = kept ? w : { ...w, x1: c[0][0], y1: c[0][1], x2: c[1][0], y2: c[1][1] };
    if (!kept) changes.push({ kind: "partition", id: w.id, action: "clipped", before: w, after });
    // a door or niche in the partition is measured from its start: it follows a cut start and must fit what is left
    // (Codex, PR #29)
    const shift = kept ? 0 : Math.hypot(c[0][0] - w.x1, c[0][1] - w.y1), left = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]);
    for (const key of ["door", "niche"] as const) {
      const e = w[key]; if (!e) continue;
      const fitted = fitAlong(e, shift, left);
      if (fitted.e === e) continue;
      if (fitted.action || kept) changes.push({ kind: key === "door" ? "opening" : "niche", id: `${w.id}:${key}`, action: fitted.action ?? "moved", before: e, after: fitted.e });
      after = { ...after, [key]: fitted.e };
    }
    walls.push(after);
  }

  // 3. doors and windows: only those this change made wrong are handled (put back on their wall, or marked)
  let openings: Opening[] = room.openings ?? [];
  if (before?.shape && openings.length) {
    const was = readOpenings(before.shape, before.room);
    // a doubtful opening stays doubtful until the owner looks at it: a change elsewhere (a longer wall, say) never
    // quietly makes it count again, where it could collide with openings that are fine (Codex, PR #29)
    openings = openings.map(o => { const b = was.get(o.id); return b && b.status === "review" && !o.review && b.spots.length ? { ...o, review: b.reason ?? "review" } : o; });
    const now = readOpenings(s, { ...fittedParts, walls, openings });
    const taken: Spot[] = [...now.values()].filter(v => v.status !== "review").flatMap(v => v.spots);
    const overlaps = (sp: Spot) => taken.some(t => t.id !== sp.id && t.wallId === sp.wallId && sp.start < t.end - 1e-6 && t.start < sp.end - 1e-6 && sp.z0 < t.z1 - 1e-6 && t.z0 < sp.z1 - 1e-6);
    openings = openings.map(o => {
      const b0 = was.get(o.id), a0 = now.get(o.id);
      if (!b0 || b0.status === "review" || !a0 || a0.status !== "review") return o;
      const review = () => { changes.push({ kind: "opening", id: o.id, action: "needs-review", before: o }); return o; };
      if (b0.spots.length !== 1) return review();                       // an old counted opening: the owner decides
      const sp = b0.spots[0]!;
      // its wall: the same wall ID, else (a new drawing) the only wall on the same side
      const wall = s.walls.find(x => x.id === sp.wallId) ?? (o.wall ? (s.walls.filter(x => x.side === o.wall).length === 1 ? s.walls.find(x => x.side === o.wall) : undefined) : undefined);
      if (!wall) return review();
      const segs = usable(s, { ...fittedParts, openings }, wall);
      if (!segs.length) return review();
      const w0 = sp.end - sp.start, h0 = parseLength(o.h) ?? 0;
      const seg = segs.reduce((best, g) => (Math.abs(Math.max(g[0], Math.min(sp.start, g[1])) - sp.start) < Math.abs(Math.max(best[0], Math.min(sp.start, best[1])) - sp.start) ? g : best));
      const w = Math.min(w0, seg[1] - seg[0]), at = Math.max(seg[0], Math.min(sp.start, seg[1] - w));
      let z0 = sp.z0, h = h0; const Hn = H ?? Infinity;
      if (z0 + h > Hn) { if (!isDoor(o)) z0 = Math.max(0, Hn - h); if (z0 + h > Hn) h = Hn - z0; }
      if (!(w > 0 && h > 0)) return review();
      const spot: Spot = { ...sp, wallId: wall.id, start: at, end: at + w, z0, z1: z0 + h };
      if (overlaps(spot)) return review();
      const next = placeAt({ ...o, h: h !== h0 ? storeLength(h) : o.h }, wall, at, w, isDoor(o) ? null : z0);
      taken.push(spot);
      // the same place in the room (same wall start and direction, same offset, size and height) is only a rewrite
      const ow = before.shape!.walls.find(x => x.id === sp.wallId);
      const sameLine = !!ow && Math.abs(ow.a[0] - wall.a[0]) < 1e-6 && Math.abs(ow.a[1] - wall.a[1]) < 1e-6
        && Math.abs((ow.b[0] - ow.a[0]) / ow.length - (wall.b[0] - wall.a[0]) / wall.length) < 1e-9 && Math.abs((ow.b[1] - ow.a[1]) / ow.length - (wall.b[1] - wall.a[1]) / wall.length) < 1e-9;
      const still = sameLine && Math.abs(at - sp.start) < 1e-9 && Math.abs(w - w0) < 1e-9 && Math.abs(h - h0) < 1e-9 && Math.abs(z0 - sp.z0) < 1e-9;
      changes.push({ kind: "opening", id: o.id, action: still ? "converted" : w < w0 - 1e-9 ? "narrowed" : h < h0 - 1e-9 ? "shortened" : "moved", before: o, after: next });
      return next;
    });
  }

  if (!changes.length) return { room, changes };
  const out: Room = { ...room, openings };
  if (room.walls) out.walls = walls;
  if (room.parts) out.parts = parts;
  return { room: out, changes };
}

/** Is every part of the room inside its shape? (The property the tests hold the engine to after every operation.) */
export function fits(room: Room, s: Shape): boolean {
  return fitRoom(room, s).changes.length === 0;
}
