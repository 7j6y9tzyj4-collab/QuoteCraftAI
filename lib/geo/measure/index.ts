// QuoteMaister Geometry Engine v2 — Stage C: validated measurements (owner, 13 December 2026; plan: issue #36; spec:
// docs/QM2-GEO-MEASURE.md). C1: the room loop; C2: walls and openings. The single source of room measurements for
// future drawings, 3D, LiDAR imports, the material calculator and AI Estimate; existing screens and estimate formulas
// do not read it yet. Pure: no UI, storage, network or AI. Inches inside; no rounding (display.ts rounds for showing).
// Measuring never changes the geometry it reads.
import { loopArea, loopPerimeter, wallLengthOf } from "./area";
import { gate, type Dep, type MeasureInput } from "./gate";
import { planned, quantity, worst, type MeasureReason, type Quantity, type Status } from "./quantity";
import { nominal } from "./openings";
import { KINDS, wallNumbers } from "./walls";
import type { OpeningKind } from "../types";
import type { SourceRef } from "../migrate/sources";

type Corrections = { nominal: Quantity; inWall: Quantity; union: Quantity; protrusion: Quantity; overlap: Quantity };
type ByKind = Record<OpeningKind, { nominal: Quantity; union: Quantity }>;
export type WallMeasurement = {
  id: string; length: Quantity;
  gross: Quantity;                       // length × room height
  openings: Corrections;                 // union = the area deducted; protrusion / overlap within Stage A's tolerance
  byKind: ByKind;                        // the kinds' unions may add up to more than the wall's union: see crossKind
  crossKind: Quantity;
  netOfOpenings: Quantity;               // gross − openings.union; NOT the exposed area (partition contacts: C3)
  openingIds: string[];                  // the openings on this wall, by offset
};
export type OpeningMeasurement = { id: string; kind: OpeningKind; wallId: string; width: number; height: number; sill: number; area: Quantity };
export type RoomMeasurement = {
  status: Status;                                   // the worst status of every quantity (consumers read each one's own)
  reasons: MeasureReason[];
  height: Quantity; perimeter: Quantity; walls: WallMeasurement[];
  grossFloor: Quantity; grossCeiling: Quantity; grossVolume: Quantity;
  openings: OpeningMeasurement[];
  totals: { wallsGross: Quantity; openings: Corrections; byKind: ByKind; crossKind: Quantity; wallsNetOfOpenings: Quantity };
  later: Record<"wallsExposed" | "exposedFloor" | "exposedCeiling" | "occupiedVolume" | "netAirVolume" | "partitionSurfaces", Quantity>;
};

const NEG_TOL = 1e-6;                      // sq in: a net area below 0 by no more than this is float rounding → 0
const corr = (q: (k: keyof Omit<Corrections, never>) => Quantity): Corrections => ({ nominal: q("nominal"), inWall: q("inWall"), union: q("union"), protrusion: q("protrusion"), overlap: q("overlap") });

export function measureRoom(input: MeasureInput): RoomMeasurement {
  const g = gate(input);
  const later: RoomMeasurement["later"] = {
    wallsExposed: planned("sqin", "c3"), exposedFloor: planned("sqin", "c3"), exposedCeiling: planned("sqin", "c3"),
    occupiedVolume: planned("cuin", "c3"), netAirVolume: planned("cuin", "c3"), partitionSurfaces: planned("sqin", "c3"),
  };
  if (!g.geo) {
    const none = (unit: Quantity["unit"] = "sqin") => quantity(0, unit, [g.base]);
    const kinds = () => Object.fromEntries(KINDS.map(k => [k, { nominal: none(), union: none() }])) as ByKind;
    return {
      status: "unavailable", reasons: g.base.reasons, height: none("in"), perimeter: none("in"), walls: [], grossFloor: none(), grossCeiling: none(), grossVolume: none("cuin"),
      openings: [], totals: { wallsGross: none(), openings: corr(() => none()), byKind: kinds(), crossKind: none(), wallsNetOfOpenings: none() }, later,
    };
  }
  const geo = g.geo;
  const spans = new Map(g.provenance.map(p => [p.wallId, p.spans.map(s => s.ref)]));
  const loopSources = uniq(geo.walls.flatMap(w => spans.get(w.id) ?? []));
  const heightSources: SourceRef[] = g.provenance.length ? [{ kind: "height", occurrence: 0 }] : [];
  // ---- C1: the loop
  const floor = loopArea(geo);
  const height = quantity(geo.height, "in", [g.base, g.height], heightSources);
  const perimeter = quantity(loopPerimeter(geo), "in", [g.base, g.shape], loopSources);
  const grossFloor = quantity(floor, "sqin", [g.base, g.shape], loopSources);
  const grossCeiling = quantity(floor, "sqin", [g.base, g.shape, g.ceiling], loopSources);
  const grossVolume = quantity(floor * geo.height, "cuin", [g.base, g.shape, g.height, g.ceiling], uniq([...loopSources, ...heightSources]));
  // ---- C2: openings and walls
  const oc = g.openings, sillDep: Dep = { status: "provisional", reasons: [{ code: "sill-from-default-height", text: "a sill computed from the default room height: where the opening sits on the wall rests on an assumption" }] };
  const openingDep = (id: string): Dep => oc.partial.get(id) ?? { status: "exact", reasons: [] };
  const openings: OpeningMeasurement[] = geo.openings.map(o => ({ id: o.id, kind: o.kind, wallId: o.wallId, width: o.width, height: o.height, sill: o.sill, area: quantity(nominal(o), "sqin", [g.base, openingDep(o.id)], oc.sources.get(o.id) ?? []) }));
  const grossDeps = [g.base, g.shape, g.height, g.wallHeight];
  const wallDeps: Dep[][] = [];
  const raw = geo.walls.map(w => wallNumbers(geo, w));
  const walls: WallMeasurement[] = geo.walls.map((w, i) => {
    const x = raw[i]!, src = uniq(spans.get(w.id) ?? []);
    const opSrc = uniq([...src, ...x.openings.flatMap(o => oc.sources.get(o.id) ?? [])]);
    const opDeps = [g.base, oc.missing, ...x.openings.map(o => openingDep(o.id)), ...(g.height.status !== "exact" && x.openings.some(o => oc.sillDefault.has(o.id)) ? [sillDep] : [])];
    wallDeps.push(opDeps);
    const gross = quantity(x.gross, "sqin", grossDeps, src);
    const op = (v: number) => quantity(v, "sqin", opDeps, opSrc);
    const net = netQuantity(x.net, [...grossDeps, ...opDeps], opSrc);
    return {
      id: w.id, length: quantity(wallLengthOf(w), "in", [g.base, g.shape], src), gross,
      openings: corr(k => op(x[k])),
      byKind: Object.fromEntries(KINDS.map(k => [k, { nominal: op(x.byKind[k].nominal), union: op(x.byKind[k].union) }])) as ByKind,
      crossKind: op(x.crossKind), netOfOpenings: net, openingIds: x.openingIds,
    };
  });
  // ---- totals: sums of the exact per-wall values; statuses from their parts and the openings not placed
  const allOp = [g.base, oc.missing, ...wallDeps.flat()], allSrc = uniq(walls.flatMap(w => w.openings.union.sources));
  const wallsGross = quantity(raw.reduce((s, x) => s + x.gross, 0), "sqin", grossDeps, loopSources);
  const totals: RoomMeasurement["totals"] = {
    wallsGross,
    openings: corr(k => quantity(raw.reduce((s, x) => s + x[k], 0), "sqin", allOp, allSrc)),
    byKind: Object.fromEntries(KINDS.map(k => [k, { nominal: quantity(raw.reduce((s, x) => s + x.byKind[k].nominal, 0), "sqin", allOp, allSrc), union: quantity(raw.reduce((s, x) => s + x.byKind[k].union, 0), "sqin", allOp, allSrc) }])) as ByKind,
    crossKind: quantity(raw.reduce((s, x) => s + x.crossKind, 0), "sqin", allOp, allSrc),
    wallsNetOfOpenings: netQuantity(raw.reduce((s, x) => s + x.net, 0), [...grossDeps, ...allOp], uniq([...loopSources, ...allSrc])),
  };
  const all = [height, perimeter, grossFloor, grossCeiling, grossVolume, ...walls.flatMap(w => [w.length, w.gross, w.openings.union, w.netOfOpenings]), ...openings.map(o => o.area), totals.wallsGross, totals.openings.union, totals.wallsNetOfOpenings];
  return { status: worst(...all.map(q => q.status)), reasons: uniqReasons(all.flatMap(q => q.reasons)), height, perimeter, walls, grossFloor, grossCeiling, grossVolume, openings, totals, later };
}

/** A net area: never negative — a float result below 0 by at most NEG_TOL is 0; anything below that is unavailable. */
function netQuantity(v: number, deps: Dep[], sources: SourceRef[]): Quantity {
  if (v < -NEG_TOL) return quantity(0, "sqin", [...deps, { status: "unavailable", reasons: [{ code: "out-of-range", text: "the openings exceed the wall" }] }], sources);
  return quantity(v < 0 ? 0 : v, "sqin", deps, sources);
}
const key = (r: SourceRef) => `${r.kind}/${r.occurrence}/${r.copy ?? ""}/${r.sub ?? ""}`;
function uniq(refs: SourceRef[]): SourceRef[] { const m = new Map<string, SourceRef>(); for (const r of refs) if (!m.has(key(r))) m.set(key(r), r); return [...m.values()]; }
function uniqReasons(r: MeasureReason[]): MeasureReason[] { const m = new Map<string, MeasureReason>(); for (const x of r) if (!m.has(x.code + x.text)) m.set(x.code + x.text, x); return [...m.values()]; }
