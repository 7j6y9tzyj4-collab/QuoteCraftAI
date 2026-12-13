// Stage C2: each wall's gross area, the openings on it (nominal, inside the wall, union, corrections, by kind) and
// its area net of openings. "Net of openings" is NOT the exposed wall area: partition contacts are subtracted in C3.
// No material rules (paint, tile, drywall, waste) here.
import type { Opening, OpeningKind, RoomGeo } from "../types";
import { wallLengthOf } from "./area";
import { areaOf, clip, correction, nominal, rectOf, unionArea } from "./openings";

export const KINDS: readonly OpeningKind[] = ["door", "window", "passage"];
export type WallNumbers = {
  id: string; length: number; gross: number;
  nominal: number; inWall: number; union: number; protrusion: number; overlap: number;
  byKind: Record<OpeningKind, { nominal: number; union: number }>; crossKind: number;
  net: number; openingIds: string[]; openings: Opening[];
};

/** The numbers of one wall (float64, unrounded). `net` may come out a hair below 0 only by float rounding. */
export function wallNumbers(geo: RoomGeo, w: RoomGeo["walls"][number]): WallNumbers {
  const L = wallLengthOf(w), H = geo.height;
  const mine = geo.openings.filter(o => o.wallId === w.id);
  const rects = mine.map(o => clip(rectOf(o), L, H));
  const nom = mine.reduce((s, o) => s + nominal(o), 0), inWall = rects.reduce((s, r) => s + areaOf(r), 0), union = unionArea(rects);
  const byKind = Object.fromEntries(KINDS.map(k => {
    const ks = mine.filter(o => o.kind === k);
    return [k, { nominal: ks.reduce((s, o) => s + nominal(o), 0), union: unionArea(ks.map(o => clip(rectOf(o), L, H))) }];
  })) as WallNumbers["byKind"];
  const kindsUnion = KINDS.reduce((s, k) => s + byKind[k].union, 0), gross = L * H;
  const order = [...mine].sort((a, b) => a.offset - b.offset || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { id: w.id, length: L, gross, nominal: nom, inWall, union, protrusion: correction(nom - inWall), overlap: correction(inWall - union), byKind, crossKind: correction(kindsUnion - union), net: gross - union, openingIds: order.map(o => o.id), openings: mine };
}
