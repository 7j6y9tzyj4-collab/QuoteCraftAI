// QuoteMaister Geometry Engine v2 — building canonical rooms (Stage A). Pure.
// For tests and, later, for the Stage B migration. Walls get IDs that do not depend on anything but the call:
// a rectangle's walls are A (top), B (right), C (bottom), D (left); a polygon's are given or w1, w2 …
import type { Lock, P, RoomGeo, Wall } from "./types";
import { GEO_VERSION } from "./types";
import { lockOf } from "./walls";

export function polygon(points: P[], height: number, ids?: string[], locks?: (Lock | null)[]): RoomGeo {
  const n = points.length;
  const walls: Wall[] = points.map((a, i) => {
    const b = points[(i + 1) % n]!, lock = locks && locks.length === n ? (locks[i] ?? undefined) : lockOf(a, b);
    const w: Wall = { id: ids && ids.length === n ? ids[i]! : `w${i + 1}`, a: { ...a }, b: { ...b } };
    return lock ? { ...w, lock } : w;
  });
  return { version: GEO_VERSION, height, walls, openings: [], partitions: [] };
}
export const rectangle = (length: number, width: number, height: number): RoomGeo =>
  polygon([{ x: 0, y: 0 }, { x: length, y: 0 }, { x: length, y: width }, { x: 0, y: width }], height, ["A", "B", "C", "D"]);
