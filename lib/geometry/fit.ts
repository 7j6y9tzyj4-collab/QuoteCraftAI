// QuoteMaister Geometry Engine — keeping a room's parts inside its shape (owner, 12 December 2026).
// One check, run by the engine after a committed change to a room's size or shape (never while a size is being
// typed): every partition, door, window, niche and cut corner is compared with the room's new shape.
//   partition   cut to the stretch still inside the room; removed when less than 6" is left;
//   door/window narrowed to its wall when wider; moved along the wall when it would stick out past a corner;
//   niche       shortened to its wall; cut corner shortened to 1" less than its walls (as the sketch draws it).
// Every adjustment is returned as a change, so nothing is altered silently: the engine asks for confirmation before
// it keeps a removal or a resize, and Undo puts the whole room back. Exact: no rounding.
import type { InnerWall, Opening, Part, Room } from "../survey";
import { clipSegment, sideSpan, type Shape } from "./shape";
import { parseLength, storeLength, same } from "./units";

export type ChangeKind = "partition" | "opening" | "niche" | "cut" | "outline";
export type ChangeAction = "clipped" | "removed" | "narrowed" | "shortened" | "moved";
export type Change = { kind: ChangeKind; id: string; action: ChangeAction; before: unknown; after?: unknown };
/** Removing or resizing something the owner placed needs their confirmation; sliding a door along its wall does not. */
export const isDestructive = (c: Change) => c.action !== "moved";

export const MIN_PARTITION = 6;   // a partition shorter than 6" is not kept

const sideLen = (side: string, L: number, W: number) => (side === "A" || side === "C" ? L : W);

export function fitRoom(room: Room, s: Shape): { room: Room; changes: Change[] } {
  const changes: Change[] = [];
  const L = s.box.x1 - s.box.x0, W = s.box.y1 - s.box.y0;

  const walls: InnerWall[] = [];
  for (const w of room.walls ?? []) {
    const c = clipSegment(s.pts, [w.x1, w.y1], [w.x2, w.y2]);
    if (!c || Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) < MIN_PARTITION) { changes.push({ kind: "partition", id: w.id, action: "removed", before: w }); continue; }
    const kept = same(c[0][0], w.x1, 1e-9) && same(c[0][1], w.y1, 1e-9) && same(c[1][0], w.x2, 1e-9) && same(c[1][1], w.y2, 1e-9);
    if (kept) { walls.push(w); continue; }
    const after = { ...w, x1: c[0][0], y1: c[0][1], x2: c[1][0], y2: c[1][1] };
    changes.push({ kind: "partition", id: w.id, action: "clipped", before: w, after });
    walls.push(after);
  }

  const openings: Opening[] = (room.openings ?? []).map(o => {
    const span = sideSpan(s, o.wall ?? "A").length, w = parseLength(o.w);
    let next = o;
    if (w !== null && w > span) {
      next = { ...next, w: storeLength(span) };
      changes.push({ kind: "opening", id: o.id, action: "narrowed", before: o, after: next });
    }
    const width = Math.min(w ?? 0, span);
    if (typeof next.t === "number" && span > 0 && width > 0) {
      const lo = width / 2 / span, hi = 1 - lo, t = Math.min(hi, Math.max(lo, next.t));
      if (!same(t, next.t, 1e-12)) { const moved = { ...next, t }; changes.push({ kind: "opening", id: o.id, action: "moved", before: next, after: moved }); next = moved; }
    }
    return next;
  });

  const parts: Part[] = (room.parts ?? []).map(p => {
    const a = parseLength(p.length), d = parseLength(p.depth);
    if (p.kind === "add") {
      if (!s.drawn && a !== null && p.wall && a > sideLen(p.wall, L, W)) {
        const next = { ...p, length: storeLength(sideLen(p.wall, L, W)) };
        changes.push({ kind: "niche", id: p.id, action: "shortened", before: p, after: next }); return next;
      }
      return p;
    }
    const k = ["AB", "BC", "CD", "DA"].indexOf(p.wall ?? "");
    if (k < 0 || a === null || d === null || s.drawn) return p;
    const maxA = sideLen("ABCD"[k]!, L, W) - 1, maxD = sideLen("ABCD"[(k + 1) % 4]!, L, W) - 1;
    if (a <= maxA && d <= maxD) return p;
    const next = { ...p, length: storeLength(Math.max(0, Math.min(a, maxA))), depth: storeLength(Math.max(0, Math.min(d, maxD))) };
    changes.push({ kind: "cut", id: p.id, action: "shortened", before: p, after: next });
    return next;
  });

  if (!changes.length) return { room, changes };
  return { room: { ...room, walls: room.walls ? walls : room.walls, openings, parts: room.parts ? parts : room.parts }, changes };
}

/** Is every part of the room inside its shape? (The property the tests hold the engine to after every operation.) */
export function fits(room: Room, s: Shape): boolean {
  return fitRoom(room, s).changes.length === 0;
}
