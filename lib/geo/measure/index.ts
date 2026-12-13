// QuoteMaister Geometry Engine v2 — Stage C1: validated measurements of the room loop (owner, 13 December 2026;
// plan: issue #36; spec: docs/QM2-GEO-MEASURE.md). The single source of room measurements for future drawings, 3D,
// LiDAR imports, the material calculator and AI Estimate. Existing screens and estimate formulas do not read it yet.
// Pure: no UI, storage, network or AI. Inches inside; no rounding (display.ts rounds for showing only).
import { loopArea, loopPerimeter, wallLengthOf } from "./area";
import { gate, type MeasureInput } from "./gate";
import { planned, quantity, type MeasureReason, type Quantity, type Status } from "./quantity";
import type { SourceRef } from "../migrate/sources";

export type RoomMeasurement = {
  status: Status;                                   // the worst status of the C1 quantities
  reasons: MeasureReason[];                         // why the room as a whole is not exact (if so)
  height: Quantity;
  perimeter: Quantity;
  walls: { id: string; length: Quantity }[];        // every wall of the loop, in loop order
  grossFloor: Quantity;
  grossCeiling: Quantity;
  grossVolume: Quantity;
  later: Record<"wallsGross" | "openings" | "wallsNet" | "exposedFloor" | "exposedCeiling" | "occupiedVolume" | "netAirVolume" | "partitionSurfaces", Quantity>;
};

export function measureRoom(input: MeasureInput): RoomMeasurement {
  const g = gate(input);
  const later: RoomMeasurement["later"] = {
    wallsGross: planned("sqin", "c2"), openings: planned("sqin", "c2"), wallsNet: planned("sqin", "c2"),
    exposedFloor: planned("sqin", "c3"), exposedCeiling: planned("sqin", "c3"), occupiedVolume: planned("cuin", "c3"),
    netAirVolume: planned("cuin", "c3"), partitionSurfaces: planned("sqin", "c3"),
  };
  if (!g.geo) {
    const none = (unit: Quantity["unit"]) => quantity(0, unit, [g.base]);
    return { status: "unavailable", reasons: g.base.reasons, height: none("in"), perimeter: none("in"), walls: [], grossFloor: none("sqin"), grossCeiling: none("sqin"), grossVolume: none("cuin"), later };
  }
  const geo = g.geo;
  const spans = new Map(g.provenance.map(p => [p.wallId, p.spans.map(s => s.ref)]));
  const loopSources = uniq(geo.walls.flatMap(w => spans.get(w.id) ?? []));
  const heightSources: SourceRef[] = g.provenance.length ? [{ kind: "height", occurrence: 0 }] : [];
  const floor = loopArea(geo);
  const height = quantity(geo.height, "in", [g.base, g.height], heightSources);
  const perimeter = quantity(loopPerimeter(geo), "in", [g.base, g.shape], loopSources);
  const walls = geo.walls.map(w => ({ id: w.id, length: quantity(wallLengthOf(w), "in", [g.base, g.shape], uniq(spans.get(w.id) ?? [])) }));
  const grossFloor = quantity(floor, "sqin", [g.base, g.shape], loopSources);
  const grossCeiling = quantity(floor, "sqin", [g.base, g.shape, g.ceiling], loopSources);
  const grossVolume = quantity(floor * geo.height, "cuin", [g.base, g.shape, g.height, g.ceiling], uniq([...loopSources, ...heightSources]));
  const all = [height, perimeter, grossFloor, grossCeiling, grossVolume, ...walls.map(w => w.length)];
  const status = all.reduce<Status>((s, q) => (q.status === "unavailable" || s === "unavailable" ? "unavailable" : q.status === "provisional" || s === "provisional" ? "provisional" : "exact"), "exact");
  const reasons = uniqReasons(all.flatMap(q => q.reasons));
  return { status, reasons, height, perimeter, walls, grossFloor, grossCeiling, grossVolume, later };
}

const key = (r: SourceRef) => `${r.kind}/${r.occurrence}/${r.copy ?? ""}/${r.sub ?? ""}`;
function uniq(refs: SourceRef[]): SourceRef[] { const m = new Map<string, SourceRef>(); for (const r of refs) if (!m.has(key(r))) m.set(key(r), r); return [...m.values()]; }
function uniqReasons(r: MeasureReason[]): MeasureReason[] { const m = new Map<string, MeasureReason>(); for (const x of r) if (!m.has(x.code + x.text)) m.set(x.code + x.text, x); return [...m.values()]; }
