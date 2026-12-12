// QuoteMaister Geometry Engine — keeping a room's parts inside its shape (owner, 12 December 2026).
// One check, run by the engine after a committed change to a room's size or shape (never while a size is being
// typed): every partition, door, window, niche and cut corner is compared with the room's new shape.
//   partition   cut to the stretch still inside the room; removed when less than 6" is left;
//   door/window narrowed so all of them (count × width) fit the wall left between cut corners, lowered to the room's height (its place `t`
//               is a share of the free length, so it always fits);
//   niche       shortened to the free part of its wall; cut corner shortened to 1" less than its walls (as the sketch
//               draws them). Partitions are checked against the room's real floor: cut corners out, niche bays in.
// Every adjustment is returned as a change, so nothing is altered silently: the engine asks for confirmation before
// it keeps a removal or a resize, and Undo puts the whole room back. Exact: no rounding.
import type { InnerWall, Opening, Part, Room } from "../survey";
import { clipSegment, openingSpan, rectParts, shapeOf, type Shape } from "./shape";
import { parseLength, storeLength, same } from "./units";

export type ChangeKind = "partition" | "opening" | "niche" | "cut" | "outline";
export type ChangeAction = "clipped" | "removed" | "narrowed" | "shortened" | "moved" | "corrected";
export type Change = { kind: ChangeKind; id: string; action: ChangeAction; before: unknown; after?: unknown };
/** Removing or resizing something the owner placed needs their confirmation; sliding a door along its wall does not. */
export const isDestructive = (c: Change) => c.action !== "moved";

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

export function fitRoom(room: Room, s: Shape): { room: Room; changes: Change[] } {
  const changes: Change[] = [];
  const L = s.box.x1 - s.box.x0, W = s.box.y1 - s.box.y0, H = parseLength(room.height);

  // 1. cut corners and niches first (rectangular rooms): the room's real floor depends on them
  const len = [L, W, L, W], cutAt: (number | undefined)[] = [];
  let parts: Part[] | undefined = room.parts;
  if (room.parts && !s.drawn) {
    const fitted = room.parts.map(p => {
      if (p.kind !== "cut") return p;
      const k = ["AB", "BC", "CD", "DA"].indexOf(p.wall ?? ""), a = parseLength(p.length), d = parseLength(p.depth);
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
    for (const p of fitted) {
      if (p.kind !== "add") { parts.push(p); continue; }
      const k = ["A", "B", "C", "D"].indexOf(p.wall ?? ""), a = parseLength(p.length);
      if (k < 0 || a === null) { parts.push(p); continue; }
      const f = free(k).free;
      if (f < 1) { changes.push({ kind: "niche", id: p.id, action: "removed", before: p }); continue; }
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

  // 3. doors and windows: all of them (count × width) fit their wall, and none is taller than the room
  const openings: Opening[] = (room.openings ?? []).map(o => {
    const span = openingSpan(s, fittedParts, o.wall ?? "A"), w = parseLength(o.w), h = parseLength(o.h);
    let next = o;
    // an old project's count that is not a whole number from 1 would add wall area: corrected to 1, with confirmation
    if (o.count !== undefined && !(Number.isInteger(o.count) && o.count >= 1 && o.count <= 99)) {
      next = { ...next, count: 1 };
      changes.push({ kind: "opening", id: o.id, action: "corrected", before: o, after: next });
    }
    // a place outside 0..1 is put back on the wall (the sketch draws it at the end anyway)
    if (typeof next.t === "number" && !(next.t >= 0 && next.t <= 1)) {
      const t = Number.isFinite(next.t) && next.t > 1 ? 1 : 0, moved = { ...next, t };
      changes.push({ kind: "opening", id: o.id, action: "moved", before: next, after: moved });
      next = moved;
    }
    const count = next.count ?? 1;
    if (w !== null && w * count > span) {
      next = { ...next, w: storeLength(span / count) };
      changes.push({ kind: "opening", id: o.id, action: "narrowed", before: o, after: next });
    }
    if (h !== null && H !== null && h > H) {
      const lower = { ...next, h: storeLength(H) };
      changes.push({ kind: "opening", id: o.id, action: "shortened", before: next, after: lower });
      next = lower;
    }
    return next;
  });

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
