// QuoteMaister 2.0 — keeping a room's parts inside its shape after a size change (C05 / C06, owner 12 Dec 2026).
// After every change to the length, width, height or outline, each partition, door, window and niche is checked
// against the new shape: a partition is cut to the part that is still inside (or removed when nothing is left), a door
// or window wider than its wall is narrowed to the wall, a niche longer than its wall is shortened. Every adjustment is
// reported, so the screens can say what changed and undo it. The areas are then the current roomAreas of the fitted
// room, so no wrong quantity reaches the survey or the estimate. Pure: no storage, no network.
import { roomGeo, r16, type P } from "../floorGeo";
import { parseInches, type InnerWall, type Room } from "../survey";
import { sideSegment } from "./roomPlan";
import { L } from "./i18n";

export type FitNote = { said: string; vars?: Record<string, string | number> };
const SIZE_KEYS = ["length", "width", "height", "outline", "locks"] as const;
const MIN_WALL = 6;             // a partition shorter than 6" is not kept

const num = (n: number) => String(Math.round(n * 1000) / 1000);

/** Is the point inside the polygon (even-odd)? Points on the edge count as inside. */
export function inside(pts: P[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!, [xj, yj] = pts[j]!;
    if (Math.abs((xj - xi) * (y - yi) - (yj - yi) * (x - xi)) < 1e-6 && x >= Math.min(xi, xj) - 1e-6 && x <= Math.max(xi, xj) + 1e-6 && y >= Math.min(yi, yj) - 1e-6 && y <= Math.max(yi, yj) + 1e-6) return true;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** The part of segment a→b inside the polygon that contains the segment's middle (or the longest inside part). */
export function clipSegment(pts: P[], a: P, b: P): [P, P] | null {
  const ts = [0, 1];
  const dx = b[0] - a[0], dy = b[1] - a[1];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!, ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) return;
    const t = ((p[0] - a[0]) * ey - (p[1] - a[1]) * ex) / den, u = ((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / den;
    if (t > 0 && t < 1 && u >= -1e-9 && u <= 1 + 1e-9) ts.push(t);
  });
  ts.sort((x, y) => x - y);
  const runs: [number, number][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i]!, t1 = ts[i + 1]!; if (t1 - t0 < 1e-9) continue;
    const m = (t0 + t1) / 2;
    if (inside(pts, a[0] + dx * m, a[1] + dy * m)) { const last = runs[runs.length - 1]; if (last && Math.abs(last[1] - t0) < 1e-9) last[1] = t1; else runs.push([t0, t1]); }
  }
  if (!runs.length) return null;
  const mid = runs.find(r => r[0] <= 0.5 && r[1] >= 0.5) ?? runs.reduce((x, y) => (y[1] - y[0] > x[1] - x[0] ? y : x));
  const at = (t: number): P => [r16(a[0] + dx * t), r16(a[1] + dy * t)];
  return [at(mid[0]), at(mid[1])];
}

/** Fit the room's partitions, doors, windows and niches to its current shape. Returns the fitted room and notes. */
export function fitRoom(room: Room): { room: Room; notes: FitNote[] } {
  const Ln = parseInches(room.length), W = parseInches(room.width);
  if (!Ln || !W) return { room, notes: [] };
  const g = roomGeo(room, [0, 0]);
  const notes: FitNote[] = [];
  let cut = 0, removed = 0;
  const walls: InnerWall[] = [];
  for (const w of room.walls ?? []) {
    const c = clipSegment(g.pts, [w.x1, w.y1], [w.x2, w.y2]);
    if (!c || Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) < MIN_WALL) { removed++; continue; }
    const same = Math.abs(c[0][0] - w.x1) < 0.01 && Math.abs(c[0][1] - w.y1) < 0.01 && Math.abs(c[1][0] - w.x2) < 0.01 && Math.abs(c[1][1] - w.y2) < 0.01;
    if (!same) cut++;
    walls.push(same ? w : { ...w, x1: c[0][0], y1: c[0][1], x2: c[1][0], y2: c[1][1] });
  }
  if (cut) notes.push({ said: L("Partitions shortened to stay inside the room: {count}."), vars: { count: cut } });
  if (removed) notes.push({ said: L("Partitions removed because they no longer fit inside the room: {count}."), vars: { count: removed } });
  let narrowed = 0;
  const openings = (room.openings ?? []).map(o => {
    const [x1, y1, x2, y2] = sideSegment(g, o.wall ?? "A"), span = Math.hypot(x2 - x1, y2 - y1), w = parseInches(o.w);
    if (w !== null && w > span + 0.01) { narrowed++; return { ...o, w: num(r16(span)) }; }
    return o;
  });
  if (narrowed) notes.push({ said: L("Doors or windows narrowed to fit their wall: {count}."), vars: { count: narrowed } });
  let shortened = 0;
  const parts = (room.parts ?? []).map(p => {
    if (p.kind !== "add") return p;
    const wallLen = p.wall === "B" || p.wall === "D" ? W : Ln, len = parseInches(p.length);
    if (len !== null && len > wallLen + 0.01) { shortened++; return { ...p, length: num(r16(wallLen)) }; }
    return p;
  });
  if (shortened) notes.push({ said: L("Niches shortened to fit their wall: {count}."), vars: { count: shortened } });
  if (!notes.length) return { room, notes };
  return { room: { ...room, walls, openings, parts }, notes };
}

/** Does this patch change the room's size or shape (so its parts must be checked again)? */
export const changesSize = (patch: Partial<Room>) => SIZE_KEYS.some(k => k in patch);
