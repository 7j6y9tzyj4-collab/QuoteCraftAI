// QuoteMaister Geometry Engine — rooms on the floor plan (owner, 12 December 2026).
// Each room has a place on the shared floor canvas (room.floorPos, inches). Rooms without a saved place are laid out in
// a row, 36" apart, as the floor plan always did. Moving one room fixes every other room's current place in the same
// step, so moving a room never moves another (Codex, PR #28 round 5). Exact: no rounding. Pure.
import type { Room, Survey } from "../survey";
import { outlineCounts, type P } from "./shape";
import { parseLength } from "./units";

export const GAP = 36;

/** Where each room is on the floor canvas (its saved place, or the next place in the row). */
export function layout(rooms: Room[]): Map<string, P> {
  let x = 0; const m = new Map<string, P>();
  for (const r of rooms) {
    // a room still being measured keeps what is known: its length, else 120" (as the floor plan always did — Codex, #29)
    const w = outlineCounts(r) ? Math.max(...r.outline!.pts.map(p => p[0])) : (parseLength(r.length) ?? 120);
    const pos: P = r.floorPos ? [r.floorPos.x, r.floorPos.y] : [x, 0];
    m.set(r.id, pos);
    x = r.floorPos ? Math.max(x, r.floorPos.x + w + GAP) : x + w + GAP;
  }
  return m;
}

/** Move one room to a new place; every room without a saved place gets its current one. Input is not changed. */
export function moveRoom(s: Survey, id: string, to: P, now?: string): { ok: true; survey: Survey } | { ok: false; error: string } {
  if (!s.rooms.some(r => r.id === id)) return { ok: false, error: "no-such-room" };
  if (s.rooms.filter(r => r.id === id).length > 1) return { ok: false, error: "ambiguous-room" };   // damaged data
  if (!Array.isArray(to) || to.length !== 2 || !to.every(v => typeof v === "number" && Number.isFinite(v))) return { ok: false, error: "not-a-number" };
  const lay = layout(s.rooms);
  const rooms = s.rooms.map(r => {
    if (r.id === id) return { ...r, floorPos: { x: to[0], y: to[1] } };
    if (r.floorPos) return r;
    const p = lay.get(r.id)!;
    return { ...r, floorPos: { x: p[0], y: p[1] } };
  });
  return { ok: true, survey: { ...s, ...(now ? { updatedAt: now } : {}), rooms } };
}
