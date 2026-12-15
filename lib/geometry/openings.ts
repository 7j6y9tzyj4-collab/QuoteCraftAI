// QuoteMaister Geometry Engine — doors and windows (owner, 12 December 2026, PR #29 round 7).
//
// One model for every opening: it belongs to one physical wall of the room, by that wall's stable ID, and has an
// exact place on it — `at` inches from the wall's start (the wall runs from its first corner to the next, in the
// room's own order; straight or diagonal), its width `w`, height `h` and, for a window, `sill` (bottom above the
// floor). Nothing is invented: a wall that is not there has no length, and an opening must lie on the part of a real
// wall that is there (on a length × width room, between the cut corners and outside the mouth of a niche). Two
// openings on one wall may not overlap — checked in both directions, along the wall and in height.
//
// Old projects keep their data. An old opening (a wall letter and maybe a share `t`, no wallId) is read exactly as the
// room sketch and the 3D view draw it: its wall by letter, or by its place in the list when it has none; its place
// from `t` or spread with the others; a door from the floor, a window at its `sill` or 12" under the ceiling. When
// that reading is unambiguous and valid, the opening counts as placed. When it is not — no single wall on a drawn
// room's side, outside the real wall, overlapping, taller than the room — it is marked for the owner to check
// ("review"): it is never moved, narrowed or removed for that, and opening a project changes nothing. The data is
// rewritten in the new model only when an edit needs it, and every such change is listed for confirmation.
// Pure: no storage, no network, no rounding.
import type { Opening, Room } from "../survey";
import { openingWall, rectParts, type Shape, type Wall } from "./shape";
import { parseLength } from "./units";

const EPS = 1e-6;
export type Segment = [number, number];
export type Spot = { id: string; index: number; copy: number; wallId: string; start: number; end: number; z0: number; z1: number };
export type OpeningState = { status: "placed" | "legacy" | "review"; reason?: string; spots: Spot[] };

/** Doors, passages and arches stand on the floor; everything else is a window (the 3D view's own rule). */
export const isDoor = (o: { name: string }) => /двер|door|проріз|opening|арк/i.test(o.name ?? "");
/** Is the opening in the new model (a wall by ID and an exact place)? */
export const isPlaced = (o: Opening) => typeof o.wallId === "string" && typeof o.at === "number";

/** The parts of a wall that exist and can hold doors and windows, as stretches from the wall's start. */
export function usable(s: Shape, r: Room, wall: Wall): Segment[] {
  if (s.drawn) return [[0, wall.length]];
  const k = ["A", "B", "C", "D"].indexOf(wall.side);
  if (k < 0) return [[0, wall.length]];
  const { free, bays } = rectParts(r, s.box.x1 - s.box.x0, s.box.y1 - s.box.y0);
  const f = free(k);
  let segs: Segment[] = [[f.s0, wall.length - f.e0]];
  for (const b of bays.filter(x => x.k === k)) {               // the mouth of a niche is open: no wall there
    segs = segs.flatMap(([a, z]): Segment[] => (b.t >= z || b.t + b.a <= a ? [[a, z]] : [[a, Math.min(z, b.t)], [Math.max(a, b.t + b.a), z]]));
  }
  return segs.filter(([a, z]) => z - a > EPS);
}
const within = (segs: Segment[], a: number, z: number) => segs.some(([s0, s1]) => a >= s0 - EPS && z <= s1 + EPS);

/** Where every door and window is, and whether each is placed, read from old data, or needs the owner's check. */
export function readOpenings(s: Shape, r: Room): Map<string, OpeningState> {
  const H = parseLength(r.height);
  const out = new Map<string, OpeningState>();
  const list = r.openings ?? [];
  const legacyBySide = new Map<string, { o: Opening; index: number }[]>();
  list.forEach((o, index) => {
    const w = parseLength(o.w) ?? 0, h = parseLength(o.h) ?? 0;
    if (isPlaced(o)) {
      const wall = s.walls.find(x => x.id === o.wallId);
      const z0 = isDoor(o) ? 0 : typeof o.sill === "number" ? o.sill : (H ?? h) - h - 12;
      if (!wall) { out.set(o.id, { status: "review", reason: "no-such-wall", spots: [] }); return; }
      const spot: Spot = { id: o.id, index, copy: 0, wallId: wall.id, start: o.at!, end: o.at! + w, z0, z1: z0 + h };
      // an old doubtful opening rewritten at the place it was drawn keeps its mark until the owner edits it
      const bad = o.review ? o.review : !(w > 0 && h > 0) ? "not-a-length" : (o.count ?? 1) !== 1 ? "not-a-count" : !within(usable(s, r, wall), spot.start, spot.end) ? "outside-the-wall"
        : z0 < -EPS || (H !== null && spot.z1 > H + EPS) ? "taller-than-room" : undefined;
      out.set(o.id, { status: bad ? "review" : "placed", reason: bad, spots: [spot] });
      return;
    }
    const side = openingWall(o, index);
    (legacyBySide.get(side) ?? legacyBySide.set(side, []).get(side)!).push({ o, index });
  });
  // old openings: the sketch's own layout on the wall of that side
  for (const [side, items] of legacyBySide) {
    const walls = s.walls.filter(x => x.side === side);
    if (walls.length !== 1) { for (const { o } of items) out.set(o.id, { status: "review", reason: walls.length ? "ambiguous-wall" : "no-such-wall", spots: [] }); continue; }
    const wall = walls[0]!, len = wall.length, segs = usable(s, r, wall);
    const widths = items.map(({ o }) => parseLength(o.w) ?? 0), counts = items.map(({ o }) => (Number.isInteger(o.count) && o.count >= 1 ? o.count : 1));
    const total = widths.reduce((a, w, i) => a + w * counts[i]!, 0), gap = Math.max(0, (len - total) / (items.length + 1));
    let cur = gap;
    items.forEach(({ o, index }, i) => {
      const w = widths[i]!, h = parseLength(o.h) ?? 0, spots: Spot[] = [];
      const z0 = isDoor(o) ? 0 : typeof o.sill === "number" ? Math.max(0, Math.min((H ?? h) - h, o.sill)) : Math.max(0, Math.min((H ?? h) - h, (H ?? h) - h - 12));
      for (let c = 0; c < counts[i]!; c++) {
        const start = typeof o.t === "number" && c === 0 ? Math.max(0, Math.min(len - w, o.t * (len - w))) : cur;
        spots.push({ id: o.id, index, copy: c, wallId: wall.id, start, end: start + w, z0, z1: z0 + Math.min(h, H ?? h) });
        cur = start + w + gap;
      }
      const bad = !(w > 0 && h > 0) ? "not-a-length" : !spots.every(p => within(segs, p.start, p.end)) ? "outside-the-wall" : H !== null && h > H + EPS ? "taller-than-room" : undefined;
      out.set(o.id, { status: bad ? "review" : "legacy", reason: bad, spots });
    });
  }
  // two openings on one wall may not overlap, along the wall and in height (copies of one opening included); an
  // opening already doubtful for another reason (off its wall, say) does not make the others doubtful
  const all = [...out.values()].filter(v => v.status !== "review").flatMap(v => v.spots);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i]!, b = all[j]!;
    if (a.wallId !== b.wallId) continue;
    if (a.start < b.end - EPS && b.start < a.end - EPS && a.z0 < b.z1 - EPS && b.z0 < a.z1 - EPS) {
      for (const id of new Set([a.id, b.id])) { const st = out.get(id)!; if (st.status !== "review") out.set(id, { ...st, status: "review", reason: "openings-overlap" }); }
    }
  }
  return out;
}

/** The openings the owner should check (old data that cannot be read without doubt), with the reason. */
export function openingsToReview(s: Shape, r: Room): { id: string; reason: string }[] {
  return [...readOpenings(s, r)].filter(([, v]) => v.status === "review").map(([id, v]) => ({ id, reason: v.reason ?? "review" }));
}

/** The opening written in the new model at the place given (keeps the old wall letter and share in step, so the
 *  current app still draws it where it is). */
export function placeAt(o: Opening, wall: Wall, at: number, w: number, z0: number | null): Opening {
  const next: Opening = { ...o, wallId: wall.id, at, w: String(w), count: 1 };
  if (wall.side) { next.wall = wall.side; next.t = wall.length - w > 0 ? Math.min(1, Math.max(0, at / (wall.length - w))) : 0; }
  else { delete next.wall; delete next.t; }   // a wall off the box sides (an inner or slanted wall) has no letter
  if (z0 !== null && !isDoor(o)) next.sill = z0;
  return next;
}
