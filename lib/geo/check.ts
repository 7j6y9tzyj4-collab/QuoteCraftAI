// QuoteMaister Geometry Engine v2 — validity of a whole room and the before / after comparison (Stage A). Pure.
//
// validate(geo): the room is a valid closed loop, every ID is unique (walls, openings, partitions together), every
// opening and partition is valid, no two openings overlap.
//
// diff(before, after): the one change detector. Every element is reduced to its physical footprint — walls: corners
// and lock; openings: world segment, height band, kind, swing, hinge, label and wall; partitions: world segment,
// thickness, height, doorway / recess, glass, label; the room: its height — and every element whose footprint
// differs (or that appeared or disappeared) is listed with the properties that changed. Coordinates are compared in
// the room frame, so a projection onto a moved wall shows up as a move.
import type { Opening, Partition, RoomGeo, Wall } from "./types";
import { GEO_VERSION } from "./types";
import { loopErrors, at } from "./walls";
import { openingErrors, overlapping } from "./openings";
import { partitionErrors } from "./partitions";

const NUM_TOL = 1e-6;
export const ROOM_ID = "room";

export function validate(geo: RoomGeo): string[] {
  if (!geo || geo.version !== GEO_VERSION) return ["unknown-version"];
  if (!(typeof geo.height === "number" && Number.isFinite(geo.height) && geo.height > 0)) return ["not-a-height"];
  const errs = [...loopErrors(geo.walls ?? [])];
  const ids = [...geo.walls, ...geo.openings, ...geo.partitions].map(x => x.id);
  if (ids.some(id => typeof id !== "string" || !id)) errs.push("missing-id");
  if (new Set(ids).size !== ids.length) errs.push("duplicate-id");
  if (ids.includes(ROOM_ID)) errs.push("reserved-id");   // "room" is the key of the room's own footprint
  if (errs.length) return errs;
  for (const o of geo.openings) for (const e of openingErrors(o, geo)) errs.push(`${o.id}:${e}`);
  for (const id of overlapping(geo.openings)) errs.push(`${id}:openings-overlap`);
  for (const p of geo.partitions) for (const e of partitionErrors(p, geo)) errs.push(`${p.id}:${e}`);
  return errs;
}

export type Footprint = Record<string, unknown>;
const r = (n: number) => n;   // numbers are compared with a tolerance in `same`, never rounded

function wallFp(w: Wall): Footprint { return { type: "wall", ax: r(w.a.x), ay: r(w.a.y), bx: r(w.b.x), by: r(w.b.y), lock: w.lock ?? null }; }
function openingFp(o: Opening, geo: RoomGeo): Footprint {
  const w = geo.walls.find(x => x.id === o.wallId);
  const q0 = w ? at(w, o.offset) : { x: NaN, y: NaN }, q1 = w ? at(w, o.offset + o.width) : { x: NaN, y: NaN };
  // the segment as an unordered pair: a wall drawn the other way round does not move the opening
  const [p0, p1] = q0.x < q1.x - NUM_TOL || (Math.abs(q0.x - q1.x) <= NUM_TOL && q0.y <= q1.y) ? [q0, q1] : [q1, q0];
  return { type: "opening", wallId: o.wallId, x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, sill: o.sill, top: o.sill + o.height, kind: o.kind,
    swing: o.swing ?? null, hinge: o.hinge ?? null, label: o.label ?? null };
}
function featureFp(p: Partition, f: { offset: number; width: number; height: number } | undefined) {
  if (!f) return null;
  const len = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y), u = len ? { x: (p.b.x - p.a.x) / len, y: (p.b.y - p.a.y) / len } : { x: 0, y: 0 };
  return [p.a.x + u.x * f.offset, p.a.y + u.y * f.offset, p.a.x + u.x * (f.offset + f.width), p.a.y + u.y * (f.offset + f.width), f.height];
}
/** The height a partition really has: a missing height means full room height. */
export const partitionHeight = (p: Partition, roomHeight: number) => Math.min(p.height ?? roomHeight, roomHeight);
function partitionFp(p: Partition, H: number): Footprint {
  return { type: "partition", ax: p.a.x, ay: p.a.y, bx: p.b.x, by: p.b.y, thickness: p.thickness, height: partitionHeight(p, H), fullHeight: p.height === undefined,
    door: featureFp(p, p.door), niche: featureFp(p, p.niche), nicheSill: p.niche?.sill ?? null, nicheSide: p.niche?.side ?? null,
    glass: p.glass ?? null, float: p.float ?? null, label: p.label ?? null };
}
export function footprints(geo: RoomGeo): Map<string, Footprint> {
  const m = new Map<string, Footprint>();
  m.set(ROOM_ID, { type: "room", height: geo.height });
  for (const w of geo.walls) m.set(w.id, wallFp(w));
  for (const o of geo.openings) m.set(o.id, openingFp(o, geo));
  for (const p of geo.partitions) m.set(p.id, partitionFp(p, geo.height));
  return m;
}
function same(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return (Number.isNaN(a) && Number.isNaN(b)) || Math.abs(a - b) <= NUM_TOL;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  return a === b;
}
export type Difference = { id: string; type: string; fields: string[] };
export function diff(before: RoomGeo, after: RoomGeo): Difference[] {
  const A = footprints(before), B = footprints(after), out: Difference[] = [];
  for (const id of new Set([...A.keys(), ...B.keys()])) {
    const a = A.get(id), b = B.get(id);
    if (!a || !b) { out.push({ id, type: String((a ?? b)!.type), fields: [a ? "removed" : "added"] }); continue; }
    const fields = Object.keys({ ...a, ...b }).filter(k => !same(a[k], b[k]));
    if (fields.length) out.push({ id, type: String(a.type), fields });
  }
  return out;
}
