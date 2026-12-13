// Stage C: rounding for display only (Q6). Nothing inside the engine is rounded; a total is rounded once from its exact
// value, never summed from rounded parts. Rule: half away from zero. A value within 1e-9 of a step from a tie counts as
// the tie, so a float64 artefact (0.15 held as 0.1499999…) does not flip the result.
import type { Quantity } from "./quantity";
import { toCuFt, toCuM, toM, toSqFt, toSqM } from "./units";

const TIE = 1e-9;
/** `x` rounded to a multiple of `step`, half away from zero. `decimals` gives the step as 10^-decimals exactly. */
export function roundTo(x: number, step: number, decimals?: number): number {
  const a = Math.abs(x) / step, fl = Math.floor(a), frac = a - fl;
  const k = Math.abs(frac - 0.5) <= TIE || frac > 0.5 ? fl + 1 : fl;
  const v = decimals === undefined ? k * step : k / 10 ** decimals;      // k / 10^d is the float nearest the decimal
  return x < 0 ? -v : v;
}

export type System = "imperial" | "metric";
export const STEPS = {
  imperial: { length: { step: 1 / 16 }, area: { step: 0.1, decimals: 1 }, volume: { step: 0.1, decimals: 1 } },
  metric: { length: { step: 0.001, decimals: 3 }, area: { step: 0.01, decimals: 2 }, volume: { step: 0.001, decimals: 3 } },
} as const;
export type Shown = { value: number | null; unit: "in" | "m" | "sqft" | "sqm" | "cuft" | "cum"; status: Quantity["status"] };

/** A quantity as shown: imperial lengths in inches to 1/16", areas in sq ft to 0.1, volumes in cu ft to 0.1;
 *  metric lengths in metres to 1 mm, areas in m² to 0.01, volumes in m³ to 0.001. */
export function show(q: Quantity, system: System): Shown {
  const s = STEPS[system];
  if (q.value === null) return { value: null, unit: unitOf(q.unit, system), status: q.status };
  if (q.unit === "in") return { value: system === "imperial" ? roundTo(q.value, s.length.step) : roundTo(toM(q.value), s.length.step, STEPS.metric.length.decimals), unit: unitOf("in", system), status: q.status };
  if (q.unit === "sqin") { const v = system === "imperial" ? toSqFt(q.value) : toSqM(q.value); return { value: roundTo(v, s.area.step, s.area.decimals), unit: unitOf("sqin", system), status: q.status }; }
  const v = system === "imperial" ? toCuFt(q.value) : toCuM(q.value);
  return { value: roundTo(v, s.volume.step, s.volume.decimals), unit: unitOf("cuin", system), status: q.status };
}
const unitOf = (u: Quantity["unit"], s: System): Shown["unit"] => (u === "in" ? (s === "imperial" ? "in" : "m") : u === "sqin" ? (s === "imperial" ? "sqft" : "sqm") : s === "imperial" ? "cuft" : "cum");
