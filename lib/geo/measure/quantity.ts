// QuoteMaister Geometry Engine v2 — Stage C: validated measurements (owner, 13 December 2026; plan: issue #36).
// A measured quantity always says how far it can be trusted (Q8):
//   exact        correct for the given canonical model within the stated numeric tolerance (docs/QM2-GEO-MEASURE.md);
//                it does not promise that the room was measured correctly on site;
//   provisional  computable, but rests on something unconfirmed (a default height, a record changed since migration…);
//                never to be used automatically in a final estimate;
//   unavailable  cannot be measured reliably from the model; no value.
// Pure types and helpers: no UI, storage, network or AI.
import type { SourceRef } from "../migrate/sources";

export type Status = "exact" | "provisional" | "unavailable";
export type Unit = "in" | "sqin" | "cuin";
export type MeasureCode =
  | "invalid-geometry" | "out-of-range" | "no-room" | "no-record" | "record-damaged" | "record-edited" | "record-stale" | "record-outdated" | "record-conflict"
  | "shape-incomplete" | "height-default" | "tray-ceiling" | "tray-wall-height" | "opening-missing" | "opening-partial"
  | "sill-from-default-height" | "partition-partial" | "partition-feature" | "glass-thickness-default" | "partition-height"
  | "partition-missing" | "partition-end-corner" | "partition-mitre" | "partition-outside" | "partition-float" | "partition-door"
  | "partition-junction" | "junction-t-main-end" | "junction-t-through" | "junction-t-contained" | "junction-t-angle"
  | "junction-t-height" | "junction-t-glass" | "junction-t-door" | "junction-t-length" | "junction-l-pending"
  | "junction-x-pending" | "junction-x-tie" | "junction-multiple" | "junction-contact-face" | "junction-t-two-mains" | "junction-strip-overlap" | "junction-butt-door" | "junction-strip-outside"
  | "junction-l-angle" | "junction-l-height" | "junction-l-glass" | "junction-l-door" | "junction-l-length" | "junction-l-fill"
  | "junction-l-uncertain" | "junction-l-corner" | "junction-x-height" | "junction-x-end" | "junction-x-angle" | "junction-x-glass"
  | "junction-x-door" | "junction-x-length" | "junction-x-zones" | "junction-x-uncertain"
  | "partition-wall-face" | "face-contact-unmodelled" | "face-opening-outside" | "niche-depth-unknown" | "planned-c3b2"
  | "junction-t-uncertain" | "contact-horizontal-unresolved" | "known-incomplete" | "junction-partner-unresolved" | "upper-bound" | "planned-c2" | "planned-c3" | "planned-c3b" | "planned-c3c"
  | "runtime-check" | "runtime-error";                // G2: a runtime invariant failed / the measurement threw (a possible engine defect)
export type MeasureReason = { code: MeasureCode; text: string };
export type Quantity = { value: number | null; unit: Unit; status: Status; reasons: MeasureReason[]; sources: SourceRef[] };

const RANK: Status[] = ["exact", "provisional", "unavailable"];
export const worst = (...s: Status[]): Status => RANK[Math.max(0, ...s.map(x => RANK.indexOf(x)))]!;

/** A quantity whose status and reasons come from its dependencies; an unavailable one carries no value. */
export function quantity(value: number, unit: Unit, deps: { status: Status; reasons: MeasureReason[] }[], sources: SourceRef[] = []): Quantity {
  let status = worst(...deps.map(d => d.status));
  const reasons = dedupe(deps.flatMap(d => d.reasons));
  // last guard: a value JSON cannot carry, or beyond the safe integers, is never returned (the gate keeps inputs in range)
  if (status !== "unavailable" && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)) { status = "unavailable"; reasons.push({ code: "out-of-range", text: "the result is beyond the numbers the engine can represent" }); }
  return { value: status === "unavailable" ? null : value, unit, status, reasons, sources };
}
/** A quantity of a later stage: never zero, never exact (owner, C1). */
export const planned = (unit: Unit, stage: "c2" | "c3" | "c3b" | "c3b2" | "c3c"): Quantity =>
  ({ value: null, unit, status: "unavailable", reasons: [{ code: `planned-${stage}` as MeasureCode, text: `measured in Stage ${stage.toUpperCase()}` }], sources: [] });

function dedupe(r: MeasureReason[]): MeasureReason[] {
  const seen = new Set<string>(), out: MeasureReason[] = [];
  for (const x of r) { const k = `${x.code}|${x.text}`; if (!seen.has(k)) { seen.add(k); out.push(x); } }
  return out;
}
