// QuoteMaister Geometry Engine — stable IDs and the shape of the data (owner, 12 December 2026).
// The engine works on the survey's own types (lib/survey: Room, Opening, InnerWall, Part, Fixture), so saved projects
// load as they are. What it adds is a guarantee: every room, outline wall, door / window, partition, niche / cut and
// fixture has an ID that is unique in its room and never changes while the element exists.
//
// Old or damaged projects are normalized once, deterministically, by ensureIds (Codex, PR #29):
//   1. every ID in use is reserved first; an ID used exactly once stays with its element, whatever the order;
//   2. elements without an ID, and every element of an ID used more than once (damaged data), get a new ID that is
//      never one of the reserved ones — so no element ever takes over another's ID, and a repeated ID belongs to no
//      element afterwards: an edit by it is refused as ambiguous (ops.ts) instead of changing one of them at random;
//   3. normalized data is returned as the same object (calling ensureIds again changes nothing).
// Nothing else in the room changes. Pure: no storage, no network, no randomness.
import type { Room, Survey } from "../survey";

type WithId = { id: string };
const validId = (id: unknown): id is string => typeof id === "string" && id.length > 0;

/** How many times each valid ID occurs in the lists. */
function counts(lists: (WithId[] | undefined)[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const list of lists) for (const x of list ?? []) if (validId(x?.id)) m.set(x.id, (m.get(x.id) ?? 0) + 1);
  return m;
}
/** A new ID `${prefix}-${owner}-${k}` that is neither reserved nor already given. */
function fresh(prefix: string, owner: string, k: number, taken: Set<string>): string {
  let id = `${prefix}-${owner}-${k}`;
  while (taken.has(id)) id = `${prefix}-${owner}-${++k}`;
  taken.add(id);
  return id;
}
function fixList<T extends WithId>(list: T[] | undefined, prefix: string, owner: string, count: Map<string, number>, taken: Set<string>): T[] | undefined {
  if (!list) return list;
  let changed = false;
  const out = list.map((x, i) => {
    if (validId(x.id) && count.get(x.id) === 1) return x;
    changed = true;
    return { ...x, id: fresh(prefix, owner, i, taken) };
  });
  return changed ? out : list;
}

/** The outline's wall IDs, normalized the same two-pass way: a unique saved ID is kept; a missing or repeated one
 *  becomes w0, w1 … (the first free one). shapeOf reads walls through this, so a wall's ID is the same everywhere. */
export function wallIds(outline: { pts: unknown[]; ids?: string[] }): string[] {
  const n = outline.pts.length, ids = outline.ids && outline.ids.length === n ? outline.ids : null;
  const wc = new Map<string, number>();
  for (const id of ids ?? []) if (validId(id)) wc.set(id, (wc.get(id) ?? 0) + 1);
  const taken = new Set(wc.keys());
  return outline.pts.map((_, i) => {
    const id = ids?.[i]; if (validId(id) && wc.get(id) === 1) return id;
    let k = i, w = `w${k}`; while (taken.has(w)) w = `w${++k}`; taken.add(w); return w;
  });
}

/** IDs used more than once among the room's elements (damaged data) — an edit by one of them is ambiguous. */
export function repeatedIds(r: Room): Set<string> {
  const c = counts([r.openings, r.walls, r.parts, r.fixtures]);
  return new Set([...c].filter(([, n]) => n > 1).map(([id]) => id));
}

/** The room with a unique ID on every element and every outline wall. Same object when nothing needed fixing. */
export function ensureIds(r: Room): Room {
  const lists = [r.openings, r.walls, r.parts, r.fixtures];
  const count = counts(lists);
  // 1. reserve every ID in use: the unique ones stay with their elements; a repeated one is given to no element
  const taken = new Set(count.keys());
  const openings = fixList(r.openings, "op", r.id, count, taken) ?? r.openings;    // 2. new IDs for the rest
  const walls = fixList(r.walls, "wall", r.id, count, taken);
  const parts = fixList(r.parts, "part", r.id, count, taken);
  const fixtures = fixList(r.fixtures, "fx", r.id, count, taken);
  let outline = r.outline;
  if (outline && outline.pts.length >= 3) {
    const ids = outline.ids, next = wallIds(outline);
    if (!ids || ids.length !== next.length || next.some((id, i) => id !== ids[i])) outline = { ...outline, ids: next };
  }
  if (openings === r.openings && walls === r.walls && parts === r.parts && fixtures === r.fixtures && outline === r.outline) return r;   // 3.
  const out: Room = { ...r, openings };
  if (walls !== r.walls) out.walls = walls;
  if (parts !== r.parts) out.parts = parts;
  if (fixtures !== r.fixtures) out.fixtures = fixtures;
  if (outline !== r.outline) out.outline = outline;
  return out;
}

/** Room IDs used more than once in the survey — a change addressed to one of them is ambiguous. */
export function repeatedRoomIds(s: Survey): Set<string> {
  const c = counts([s.rooms]);
  return new Set([...c].filter(([, n]) => n > 1).map(([id]) => id));
}

/** Every room of the survey with a unique ID (same two passes) and IDs inside each room. Same object when fine. */
export function ensureSurveyIds(s: Survey): Survey {
  const count = counts([s.rooms]);
  const taken = new Set(count.keys());
  let changed = false;
  const rooms = s.rooms.map((r, i) => {
    let room = r;
    if (!(validId(r.id) && count.get(r.id) === 1)) { room = { ...r, id: fresh("room", "s", i, taken) }; changed = true; }
    const fixed = ensureIds(room);
    if (fixed !== room) changed = true;
    return fixed;
  });
  return changed ? { ...s, rooms } : s;
}

/** A fresh ID for a new element: unique against everything the room already holds. */
export function nextId(r: Room, prefix: string): string {
  const taken = new Set([...(r.openings ?? []), ...(r.walls ?? []), ...(r.parts ?? []), ...(r.fixtures ?? [])].map(x => x.id).filter(validId));
  return fresh(prefix, r.id, taken.size, taken);
}
