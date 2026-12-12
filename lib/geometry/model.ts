// QuoteMaister Geometry Engine — stable IDs and the shape of the data (owner, 12 December 2026).
// The engine works on the survey's own types (lib/survey: Room, Opening, InnerWall, Part, Fixture), so saved projects
// load as they are. What it adds is a guarantee: every room, outline wall, door / window, partition, niche / cut and
// fixture has an ID that is unique in its room and never changes while the element exists. Old projects that lack IDs
// (or hold the same ID twice) get them once, deterministically, from ensureIds — nothing else in the room changes.
// Pure: no storage, no network, no randomness.
import type { Room, Survey } from "../survey";

type WithId = { id: string };

function fixList<T extends WithId>(list: T[] | undefined, prefix: string, roomId: string, taken: Set<string>): T[] | undefined {
  if (!list) return list;
  let changed = false;
  const out = list.map((x, i) => {
    const id = typeof x.id === "string" && x.id && !taken.has(x.id) ? x.id : null;
    if (id) { taken.add(id); return x; }
    let k = i, next = `${prefix}-${roomId}-${k}`;
    while (taken.has(next)) next = `${prefix}-${roomId}-${++k}`;
    taken.add(next); changed = true;
    return { ...x, id: next };
  });
  return changed ? out : list;
}

/** The room with an ID on every element (unique within the room). Returns the same object when nothing was missing. */
export function ensureIds(r: Room): Room {
  const taken = new Set<string>();
  const openings = fixList(r.openings, "op", r.id, taken) ?? r.openings;
  const walls = fixList(r.walls, "wall", r.id, taken);
  const parts = fixList(r.parts, "part", r.id, taken);
  const fixtures = fixList(r.fixtures, "fx", r.id, taken);
  let outline = r.outline;
  if (outline && outline.pts.length >= 3) {
    const ids = outline.ids;
    const okIds = ids && ids.length === outline.pts.length && new Set(ids).size === ids.length && ids.every(x => typeof x === "string" && x);
    if (!okIds) outline = { ...outline, ids: outline.pts.map((_, i) => `w${i}`) };
  }
  if (openings === r.openings && walls === r.walls && parts === r.parts && fixtures === r.fixtures && outline === r.outline) return r;
  const out: Room = { ...r, openings };
  if (walls !== r.walls) out.walls = walls;
  if (parts !== r.parts) out.parts = parts;
  if (fixtures !== r.fixtures) out.fixtures = fixtures;
  if (outline !== r.outline) out.outline = outline;
  return out;
}

/** Every room of the survey with IDs (rooms without an ID, or with a repeated one, get one too). */
export function ensureSurveyIds(s: Survey): Survey {
  const seen = new Set<string>();
  let changed = false;
  const rooms = s.rooms.map((r, i) => {
    let room = r;
    if (!r.id || seen.has(r.id)) { let k = i, id = `room-${k}`; while (seen.has(id)) id = `room-${++k}`; room = { ...r, id }; changed = true; }
    seen.add(room.id);
    const fixed = ensureIds(room);
    if (fixed !== room) changed = true;
    return fixed;
  });
  return changed ? { ...s, rooms } : s;
}

/** Fresh IDs for new elements: deterministic within a run (a counter), unique against what the room already holds. */
export function nextId(r: Room, prefix: string): string {
  const taken = new Set<string>([...(r.openings ?? []), ...(r.walls ?? []), ...(r.parts ?? []), ...(r.fixtures ?? [])].map(x => x.id));
  let k = taken.size, id = `${prefix}-${r.id}-${k}`;
  while (taken.has(id)) id = `${prefix}-${r.id}-${++k}`;
  return id;
}
