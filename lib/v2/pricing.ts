// QuoteMaister 2.0 — price calculation used by the preview calculator.
//
// DEMO STATUS: the formulas below follow docs/QM2-PRICING-ENGINE-SPEC.md, but every number in SAMPLE_BOOK is an
// invented sample. There is NO regional data here: one sample region is used for every address, and the result says
// so (region.resolved === false). Nothing in this file is a market price.
//
// Rules that hold for the real engine too:
//  - money is integer cents inside the engine; every component is rounded once (half up) and the total is the SUM of
//    the rounded components, so the breakdown always adds up to the total exactly;
//  - inputs are validated before any arithmetic; an invalid input returns errors, never a number;
//  - a result carries the price-book version it was computed with; saved estimates keep their own numbers.
import { L } from "./i18n";

export const STATES: [string, string][] = [["AL","Alabama"],["AK","Alaska"],["AZ","Arizona"],["AR","Arkansas"],["CA","California"],["CO","Colorado"],["CT","Connecticut"],["DE","Delaware"],["FL","Florida"],["GA","Georgia"],["HI","Hawaii"],["ID","Idaho"],["IL","Illinois"],["IN","Indiana"],["IA","Iowa"],["KS","Kansas"],["KY","Kentucky"],["LA","Louisiana"],["ME","Maine"],["MD","Maryland"],["MA","Massachusetts"],["MI","Michigan"],["MN","Minnesota"],["MS","Mississippi"],["MO","Missouri"],["MT","Montana"],["NE","Nebraska"],["NV","Nevada"],["NH","New Hampshire"],["NJ","New Jersey"],["NM","New Mexico"],["NY","New York"],["NC","North Carolina"],["ND","North Dakota"],["OH","Ohio"],["OK","Oklahoma"],["OR","Oregon"],["PA","Pennsylvania"],["RI","Rhode Island"],["SC","South Carolina"],["SD","South Dakota"],["TN","Tennessee"],["TX","Texas"],["UT","Utah"],["VT","Vermont"],["VA","Virginia"],["WA","Washington"],["WV","West Virginia"],["WI","Wisconsin"],["WY","Wyoming"]];

export type Unit = "sqft" | "lnft" | "hour" | "unit" | "fixed";
export const unitLabel: Record<Unit, string> = { sqft: L("Square Foot"), lnft: L("Linear Foot"), hour: L("Hour"), unit: L("Per Unit"), fixed: L("Fixed Price") };
export const unitShort: Record<Unit, string> = { sqft: "sq ft", lnft: "ln ft", hour: "h", unit: "unit", fixed: "job" };

// A work item norm: labor hours and direct costs per one unit of work.
export type Category = { id: string; name: string; unit: Unit; laborHours: number; materialCost: number; equipmentCost: number; qty: number };
export type PriceBook = {
  id: string; version: string; effective: string; sample: boolean; source: string; dataType: string;
  // regional assumptions of this book (one sample region in the demo)
  region: { id: string; laborRate: number; materialIndex: number; overheadPct: number; marginPct: number; lowFactor: number; highFactor: number };
  categories: Category[];
};
export const SAMPLE_BOOK: PriceBook = {
  id: "demo-sample", version: "demo-2026.12.1", effective: "2026-12-10", sample: true,
  source: L("Demo dataset (illustrative)"), dataType: L("Sample values — not market data"),
  region: { id: "sample-region", laborRate: 60, materialIndex: 1, overheadPct: 10, marginPct: 15, lowFactor: 0.85, highFactor: 1.25 },
  categories: [
    { id: "bath", name: L("Bathroom Remodeling"), unit: "fixed", laborHours: 130, materialCost: 5800, equipmentCost: 700, qty: 1 },
    { id: "kitchen", name: L("Kitchen Remodeling"), unit: "fixed", laborHours: 210, materialCost: 14000, equipmentCost: 1400, qty: 1 },
    { id: "tile", name: L("Tile Installation"), unit: "sqft", laborHours: 0.15, materialCost: 4.2, equipmentCost: 0.7, qty: 120 },
    { id: "floor", name: L("Flooring"), unit: "sqft", laborHours: 0.055, materialCost: 3.75, equipmentCost: 0.35, qty: 400 },
    { id: "paint", name: L("Painting"), unit: "sqft", laborHours: 0.043, materialCost: 0.55, equipmentCost: 0.1, qty: 800 },
    { id: "drywall", name: L("Drywall"), unit: "sqft", laborHours: 0.034, materialCost: 0.75, equipmentCost: 0.1, qty: 300 },
    { id: "plumb", name: L("Plumbing"), unit: "hour", laborHours: 1, materialCost: 6, equipmentCost: 6, qty: 6 },
    { id: "elec", name: L("Electrical"), unit: "hour", laborHours: 1, materialCost: 5, equipmentCost: 5, qty: 6 },
    { id: "carp", name: L("Carpentry"), unit: "lnft", laborHours: 0.11, materialCost: 4, equipmentCost: 0.45, qty: 80 },
    { id: "demo", name: L("Demolition"), unit: "sqft", laborHours: 0.052, materialCost: 0, equipmentCost: 1.05, qty: 200 },
    { id: "handy", name: L("Handyman Services"), unit: "hour", laborHours: 1, materialCost: 4, equipmentCost: 2.5, qty: 4 },
    { id: "clean", name: L("Cleaning"), unit: "hour", laborHours: 1, materialCost: 4, equipmentCost: 1, qty: 5 },
    { id: "other", name: L("Other (price list)"), unit: "unit", laborHours: 1.5, materialCost: 52, equipmentCost: 7.5, qty: 2 },
  ],
};
export const categories = SAMPLE_BOOK.categories;

// ---- Region ----
// The address form reads city / state / ZIP for the estimate header. It does NOT pick prices: until a licensed
// regional dataset is connected, every address resolves to the one sample region and `resolved` stays false.
export function regionFromAddress(addr: string): { state?: string; zip?: string; city?: string } {
  const m = addr.match(/,\s*([^,]+),\s*([A-Z]{2})(?:\s+(\d{5}))?\s*$/) || addr.match(/([^,]+),\s*([A-Z]{2})(?:\s+(\d{5}))?\s*$/);
  if (!m || !STATES.some(s => s[0] === m[2])) return {};
  return { city: m[1]!.trim(), state: m[2], zip: m[3] };
}
export type PricingRegion = { id: string; resolved: boolean; by: "zip" | "none" };
// Future: ZIP → pricing region through a licensed lookup table. Today: always the sample region, never a guess from
// the state name or code.
export function resolveRegion(input: { zip?: string; state?: string }): PricingRegion {
  void input;
  return { id: SAMPLE_BOOK.region.id, resolved: false, by: "none" };
}

// ---- Company settings ----
export type CompanySettings = { hourly: number; minCharge: number; laborAdj: number; markup: number; overhead: number; margin: number; travel: number };
export const defaultCompany: CompanySettings = { hourly: 85, minCharge: 250, laborAdj: 0, markup: 15, overhead: 10, margin: 20, travel: 45 };
export type PriceMode = "regional" | "company" | "hybrid";

export type PriceError = { field: "qty" | keyof CompanySettings; code: "not-a-number" | "negative" | "zero" | "too-large" | "margin-too-high" | "below-minus-100" };
export const LIMITS = { qty: 1_000_000, money: 1_000_000, pct: 500, marginMax: 80 };
export function validatePricing(qty: number, co: CompanySettings): PriceError[] {
  const e: PriceError[] = [];
  const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  if (!fin(qty)) e.push({ field: "qty", code: "not-a-number" }); else if (qty < 0) e.push({ field: "qty", code: "negative" }); else if (qty === 0) e.push({ field: "qty", code: "zero" }); else if (qty > LIMITS.qty) e.push({ field: "qty", code: "too-large" });
  for (const k of ["hourly", "minCharge", "travel"] as const) {
    if (!fin(co[k])) e.push({ field: k, code: "not-a-number" }); else if (co[k] < 0) e.push({ field: k, code: "negative" }); else if (co[k] > LIMITS.money) e.push({ field: k, code: "too-large" });
  }
  for (const k of ["markup", "overhead"] as const) {
    if (!fin(co[k])) e.push({ field: k, code: "not-a-number" }); else if (co[k] < 0) e.push({ field: k, code: "negative" }); else if (co[k] > LIMITS.pct) e.push({ field: k, code: "too-large" });
  }
  if (!fin(co.laborAdj)) e.push({ field: "laborAdj", code: "not-a-number" }); else if (co.laborAdj <= -100) e.push({ field: "laborAdj", code: "below-minus-100" }); else if (co.laborAdj > LIMITS.pct) e.push({ field: "laborAdj", code: "too-large" });
  if (!fin(co.margin)) e.push({ field: "margin", code: "not-a-number" }); else if (co.margin < 0) e.push({ field: "margin", code: "negative" }); else if (co.margin > LIMITS.marginMax) e.push({ field: "margin", code: "margin-too-high" });
  return e;
}

// ---- Money ----
// Half-up rounding that survives binary floating point: 19.125 * 100 is 1912.4999999999998 in a double, so the value
// is first snapped to 12 significant digits (far finer than a cent for any amount the validator allows), then rounded.
export const roundHalfUp = (x: number) => Math.round(Number(x.toPrecision(12)));
export const toCents = (dollars: number) => roundHalfUp(dollars * 100);   // once per component
export const fromCents = (c: number) => c / 100;

// All amounts in integer cents. total === labor + materials + equipment + overhead + profit + travel + minimumAdj.
export type Breakdown = { labor: number; materials: number; equipment: number; overhead: number; profit: number; travel: number; minimumAdj: number; total: number; directCost: number; laborHours: number };
export type Quote = {
  ok: true; mode: PriceMode; bookVersion: string; sample: boolean; region: PricingRegion;
  price: Breakdown;                              // the price for this mode (for "hybrid": the company price)
  range: { low: number; high: number } | null;   // regional spread; null for a company quote
  compare: { regional: Breakdown; company: Breakdown; difference: number } | null;   // hybrid only
};
export type QuoteResult = Quote | { ok: false; errors: PriceError[] };

function build(directLabor: number, directMat: number, directEq: number, hours: number, overheadPct: number, marginPct: number, travel: number, minCharge: number): Breakdown {
  const labor = toCents(directLabor), materials = toCents(directMat), equipment = toCents(directEq);
  const directCost = labor + materials + equipment;
  const overhead = roundHalfUp(directCost * overheadPct / 100);
  const cost = directCost + overhead;
  // margin is a share of the PRICE (not a markup on cost): price = cost / (1 - margin)
  const priced = roundHalfUp(cost / (1 - marginPct / 100));
  const profit = priced - cost;
  const travelC = toCents(travel);
  const before = priced + travelC;
  const minimumAdj = Math.max(0, toCents(minCharge) - before);
  return { labor, materials, equipment, overhead, profit, travel: travelC, minimumAdj, total: before + minimumAdj, directCost, laborHours: Math.round(hours * 100) / 100 };
}

export function regionalPrice(c: Category, qty: number, book: PriceBook = SAMPLE_BOOK): Breakdown {
  const r = book.region, hours = c.laborHours * qty;
  return build(hours * r.laborRate, c.materialCost * qty * r.materialIndex, c.equipmentCost * qty, hours, r.overheadPct, r.marginPct, 0, 0);
}
export function companyPrice(c: Category, qty: number, co: CompanySettings, book: PriceBook = SAMPLE_BOOK): Breakdown {
  const hours = c.laborHours * qty;
  return build(hours * co.hourly * (1 + co.laborAdj / 100), c.materialCost * qty * book.region.materialIndex * (1 + co.markup / 100), c.equipmentCost * qty, hours, co.overhead, co.margin, co.travel, co.minCharge);
}

// Hybrid: NO blending formula is applied. Until the owner approves a business rule (see the spec, "Hybrid"),
// hybrid mode returns the company price and puts the regional price next to it for comparison.
export function quote(c: Category, qty: number, mode: PriceMode, co: CompanySettings, zip?: string, book: PriceBook = SAMPLE_BOOK): QuoteResult {
  const errors = validatePricing(qty, co);
  if (errors.length) return { ok: false, errors };
  const region = resolveRegion({ zip });
  const base = { ok: true as const, mode, bookVersion: book.version, sample: book.sample, region };
  const reg = regionalPrice(c, qty, book);
  if (mode === "regional") return { ...base, price: reg, range: { low: roundHalfUp(reg.total * book.region.lowFactor), high: roundHalfUp(reg.total * book.region.highFactor) }, compare: null };
  const comp = companyPrice(c, qty, co, book);
  if (mode === "company") return { ...base, price: comp, range: null, compare: null };
  return { ...base, price: comp, range: null, compare: { regional: reg, company: comp, difference: comp.total - reg.total } };
}
