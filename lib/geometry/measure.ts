// QuoteMaister Geometry Engine — the one set of area formulas (owner, 12 December 2026).
// Floor, ceiling, perimeter, gross and net walls, openings, inner walls (partitions), volume and each side wall A–D.
// These are the formulas of lib/survey's roomAreas, moved here unchanged and without its rounding: roomAreas is now
// this result rounded to 1/10 sq ft for display, so every screen that used roomAreas shows exactly what it showed
// before (a test compares the two on thousands of rooms). Pure: no storage, no network, no rounding.
//
// What the formulas count (unchanged):
//   floor / ceiling  length × width, plus each niche (add), minus each cut corner (cut); a drawn outline that still
//                    matches length × width replaces that with its own exact area (shoelace) and perimeter;
//   perimeter        2 × (length + width) + 2 × niche depth, or the outline's own perimeter;
//   walls (gross)    perimeter × height + both faces, free ends and low tops of the partitions;
//   walls (net)      gross minus doors and windows (never below 0);
//   volume           floor × height (new: the 3D view and future heating / paint estimates read it).
import type { Room } from "../survey";
import { parseLength, type Inches } from "./units";

export type WallMeasure = { lengthIn: number; grossSqft: number; openingsSqft: number; netSqft: number; openings: string[]; fixtures: string[] };
export type RoomMeasure = {
  lengthIn: Inches | null; widthIn: Inches | null; heightIn: Inches | null;
  floorSqft: number | null; ceilingSqft: number | null; perimeterIn: Inches | null;
  wallsGrossSqft: number | null; wallsNetSqft: number | null; openingsSqft: number; innerWallsSqft: number;
  volumeCuft: number | null; wallsByWall: Record<string, WallMeasure>;
};

/** Exact measurements of one room. `parse` reads the size fields: exact by default; lib/survey's roomAreas passes its
 *  own parseInches (1/10 000" precision, as it always had) so its numbers do not move by a hair. */
export function measureRoom(r: Room, parse: (s: string) => number | null = parseLength): RoomMeasure {
  const L = parse(r.length), W = parse(r.width), H = parse(r.height);
  const ok = (x: number | null): x is number => x !== null && x > 0;
  let floor = ok(L) && ok(W) ? L * W / 144 : null;
  let perimIn = ok(L) && ok(W) ? 2 * (L + W) : null;
  for (const p of r.parts || []) {
    const a = parse(p.length), d = parse(p.depth);
    if (!ok(a) || !ok(d) || floor === null || perimIn === null) continue;
    if (p.kind === "add") { floor += a * d / 144; perimIn += 2 * d; } else { floor = Math.max(0, floor - a * d / 144); }
  }
  const o = r.outline?.pts;
  if (o && o.length >= 4 && ok(L) && ok(W)) {
    const xs = o.map(p => p[0]), ys = o.map(p => p[1]);
    if (Math.abs(Math.max(...xs) - Math.min(...xs) - L) < 0.2 && Math.abs(Math.max(...ys) - Math.min(...ys) - W) < 0.2) {
      let ar = 0, pe = 0;
      for (let i = 0; i < o.length; i++) { const u = o[i]!, v = o[(i + 1) % o.length]!; ar += u[0] * v[1] - v[0] * u[1]; pe += Math.hypot(v[0] - u[0], v[1] - u[1]); }
      floor = Math.abs(ar) / 2 / 144; perimIn = pe;
    }
  }
  let openings = 0;
  for (const op of r.openings || []) { const w = parse(op.w), h = parse(op.h); if (ok(w) && ok(h)) openings += w * h / 144 * (Number(op.count) || 1); }
  let inner = 0;
  if (ok(H)) {
    const xs = o && o.length >= 4 ? o.map(p => p[0]) : [0, L || 0], ys = o && o.length >= 4 ? o.map(p => p[1]) : [0, W || 0];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    for (const w of r.walls || []) {
      if (w.glass || w.float) continue;
      const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1); if (len < 1) continue;
      const th = w.th || 4.5, hh = Math.min(H, w.h && w.h > 0 ? w.h : H);
      let a = 2 * len * hh;
      if (hh < H) a += len * th;
      for (const [px, py] of [[w.x1, w.y1], [w.x2, w.y2]] as [number, number][]) {
        const touch = Math.abs(px - x0) <= th || Math.abs(px - x1) <= th || Math.abs(py - y0) <= th || Math.abs(py - y1) <= th;
        a += touch ? -th * hh : th * hh;
      }
      if (w.door && w.door.w > 0 && w.door.h > 0) a -= 2 * w.door.w * Math.min(w.door.h, hh);
      inner += Math.max(0, a) / 144;
    }
  }
  const wallsGross = perimIn !== null && ok(H) ? perimIn * H / 144 + inner : null;
  const walls = wallsGross !== null ? Math.max(0, wallsGross - openings) : null;
  const wallsByWall: Record<string, WallMeasure> = {};
  if (ok(L) && ok(W) && ok(H)) {
    for (const k of ["A", "B", "C", "D"]) {
      const len = k === "A" || k === "C" ? L : W; let op = 0; const names: string[] = [];
      for (const x of r.openings || []) { if ((x.wall || "A") !== k) continue; const w = parse(x.w), h = parse(x.h); if (ok(w) && ok(h)) { op += w * h / 144 * (Number(x.count) || 1); names.push(`${x.name} ${x.w}×${x.h}`); } }
      const fx = (r.fixtures || []).filter(f => f.wall === k && !f.off).map(f => f.label || f.type);
      wallsByWall[k] = { lengthIn: len, grossSqft: len * H / 144, openingsSqft: op, netSqft: Math.max(0, len * H / 144 - op), openings: names, fixtures: fx };
    }
  }
  return {
    lengthIn: ok(L) ? L : null, widthIn: ok(W) ? W : null, heightIn: ok(H) ? H : null,
    floorSqft: floor, ceilingSqft: floor, perimeterIn: perimIn,
    wallsGrossSqft: wallsGross, wallsNetSqft: walls, openingsSqft: openings, innerWallsSqft: inner,
    volumeCuft: floor !== null && ok(H) ? floor * H / 12 : null, wallsByWall,
  };
}

/** Totals for a whole survey (sum of the rooms' exact values; rooms without sizes add nothing). */
export function measureRooms(rooms: Room[], parse?: (s: string) => number | null) {
  const t = { floorSqft: 0, ceilingSqft: 0, wallsNetSqft: 0, wallsGrossSqft: 0, perimeterIn: 0, volumeCuft: 0, rooms: 0 };
  for (const r of rooms) {
    const m = measureRoom(r, parse);
    if (m.floorSqft === null) continue;
    t.rooms++; t.floorSqft += m.floorSqft; t.ceilingSqft += m.ceilingSqft ?? 0; t.wallsNetSqft += m.wallsNetSqft ?? 0;
    t.wallsGrossSqft += m.wallsGrossSqft ?? 0; t.perimeterIn += m.perimeterIn ?? 0; t.volumeCuft += m.volumeCuft ?? 0;
  }
  return t;
}
