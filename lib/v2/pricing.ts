// QuoteMaister 2.0 — price calculation used by the preview calculator.
//
// NO MARKET PRICES LIVE HERE. There is no regional price book, no state or ZIP coefficient and no "typical price":
// MARKET_SOURCE is null, and without a verified source the regional and hybrid modes return `unavailable` — never a
// number, never zero, never the company price under another name.
//
// DEMO STATUS of company mode: DEMO_COMPANY_LIST is a synthetic price list of an invented company, so the preview
// has something to calculate with. It is not market data and not anyone's saved prices; in the application this is
// the contractor's own price list. The calculator lets every value be overridden by hand; nothing is saved.
//
// Rules that hold for the real engine too (docs/QM2-PRICING-ENGINE-SPEC.md):
//  - money is integer cents inside the engine; every component is rounded once (half up) and the total is the SUM of
//    the rounded components, so the breakdown always adds up to the total exactly;
//  - inputs are validated before any arithmetic; an invalid input returns errors, never a number;
//  - a result says which price list it was computed with; saved estimates keep their own numbers.
import { L } from "./i18n";

export const STATES: [string, string][] = [["AL","Alabama"],["AK","Alaska"],["AZ","Arizona"],["AR","Arkansas"],["CA","California"],["CO","Colorado"],["CT","Connecticut"],["DE","Delaware"],["FL","Florida"],["GA","Georgia"],["HI","Hawaii"],["ID","Idaho"],["IL","Illinois"],["IN","Indiana"],["IA","Iowa"],["KS","Kansas"],["KY","Kentucky"],["LA","Louisiana"],["ME","Maine"],["MD","Maryland"],["MA","Massachusetts"],["MI","Michigan"],["MN","Minnesota"],["MS","Mississippi"],["MO","Missouri"],["MT","Montana"],["NE","Nebraska"],["NV","Nevada"],["NH","New Hampshire"],["NJ","New Jersey"],["NM","New Mexico"],["NY","New York"],["NC","North Carolina"],["ND","North Dakota"],["OH","Ohio"],["OK","Oklahoma"],["OR","Oregon"],["PA","Pennsylvania"],["RI","Rhode Island"],["SC","South Carolina"],["SD","South Dakota"],["TN","Tennessee"],["TX","Texas"],["UT","Utah"],["VT","Vermont"],["VA","Virginia"],["WA","Washington"],["WV","West Virginia"],["WI","Wisconsin"],["WY","Wyoming"]];

export type Unit = "sqft" | "lnft" | "hour" | "unit" | "fixed";
export const unitLabel: Record<Unit, string> = { sqft: L("Square Foot"), lnft: L("Linear Foot"), hour: L("Hour"), unit: L("Per Unit"), fixed: L("Fixed Price") };
export const unitShort: Record<Unit, string> = { sqft: "sq ft", lnft: "ln ft", hour: "h", unit: "unit", fixed: "job" };

// One line of a company price list: the contractor's own labor time and direct costs per one unit of work.
export type Category = { id: string; name: string; unit: Unit; laborHours: number; materialCost: number; equipmentCost: number; qty: number };
export type CompanyPriceList = { id: string; version: string; demo: boolean; source: string; dataType: string; categories: Category[] };
export const DEMO_COMPANY_LIST: CompanyPriceList = {
  id: "demo-company", version: "demo-company-2026.12.2", demo: true,
  source: L("Demo company price list (invented for this preview)"), dataType: L("Synthetic demo data — not market prices, not saved"),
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
export const categories = DEMO_COMPANY_LIST.categories;

// ---- Address and market source ----
// The address form reads city / state / ZIP for the estimate header. It does NOT pick prices.
export function regionFromAddress(addr: string): { state?: string; zip?: string; city?: string } {
  const m = addr.match(/,\s*([^,]+),\s*([A-Z]{2})(?:\s+(\d{5}))?\s*$/) || addr.match(/([^,]+),\s*([A-Z]{2})(?:\s+(\d{5}))?\s*$/);
  if (!m || !STATES.some(s => s[0] === m[2])) return {};
  return { city: m[1]!.trim(), state: m[2], zip: m[3] };
}
// A market price source is something the owner has approved and licensed. It answers for one work item in one place
// or says it has nothing (null). The engine never fills a gap itself.
export type MarketPrice = { price: Breakdown; range: { low: number; high: number } | null };
export type MarketSource = {
  id: string; name: string; version: string; effective: string; verified: true;
  price(item: Category, qty: number, place: { zip?: string; state?: string }): MarketPrice | null;
};
/** No market price source is connected. Changing this needs the owner's approval and a licence. */
export const MARKET_SOURCE: MarketSource | null = null;
export type Unavailable = "no-market-source" | "no-market-price";

// ---- Company settings ----
export type CompanySettings = { hourly: number; minCharge: number; laborAdj: number; markup: number; overhead: number; margin: number; travel: number };
export const defaultCompany: CompanySettings = { hourly: 85, minCharge: 250, laborAdj: 0, markup: 15, overhead: 10, margin: 20, travel: 45 };
export type PriceMode = "regional" | "company" | "hybrid";

export type ItemField = "laborHours" | "materialCost" | "equipmentCost";
export type PriceError = { field: "qty" | ItemField | keyof CompanySettings; code: "not-a-number" | "negative" | "zero" | "too-large" | "margin-too-high" | "below-minus-100" };
export const LIMITS = { qty: 1_000_000, money: 1_000_000, pct: 500, marginMax: 80, hoursPerUnit: 10_000 };
export function validatePricing(qty: number, co: CompanySettings, item?: Pick<Category, ItemField>): PriceError[] {
  const e: PriceError[] = [];
  const fin = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  // the work item's own values can be typed by hand, so they are checked like any other input
  if (item) for (const [k, max] of [["laborHours", LIMITS.hoursPerUnit], ["materialCost", LIMITS.money], ["equipmentCost", LIMITS.money]] as const) {
    if (!fin(item[k])) e.push({ field: k, code: "not-a-number" }); else if (item[k] < 0) e.push({ field: k, code: "negative" }); else if (item[k] > max) e.push({ field: k, code: "too-large" });
  }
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
  ok: true; mode: PriceMode; listVersion: string; demo: boolean;
  price: Breakdown;                              // "company" and "hybrid": the company price; "regional": the source's price
  range: { low: number; high: number } | null;   // only when a market source supplied one
  compare: { regional: Breakdown; company: Breakdown; difference: number } | null;   // hybrid only
  market: { id: string; name: string; version: string } | null;                      // the source a market figure came from
};
// `unavailable`: the mode needs a market price and there is none. No amount is returned for the mode.
export type QuoteResult = Quote | { ok: false; errors: PriceError[]; unavailable?: undefined } | { ok: false; unavailable: Unavailable; mode: PriceMode; errors: [] };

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

// The company price: the contractor's own values for the work item and the company settings. No market input.
export function companyPrice(c: Category, qty: number, co: CompanySettings): Breakdown {
  const hours = c.laborHours * qty;
  return build(hours * co.hourly * (1 + co.laborAdj / 100), c.materialCost * qty * (1 + co.markup / 100), c.equipmentCost * qty, hours, co.overhead, co.margin, co.travel, co.minCharge);
}

const usableBreakdown = (b: Breakdown | undefined | null): b is Breakdown =>
  !!b && [b.labor, b.materials, b.equipment, b.overhead, b.profit, b.travel, b.minimumAdj, b.total].every(v => Number.isInteger(v) && v >= 0) &&
  b.total > 0 && b.labor + b.materials + b.equipment + b.overhead + b.profit + b.travel + b.minimumAdj === b.total;

// A market figure exists only if a verified source returns a usable one. Anything else is "unavailable".
function marketPrice(c: Category, qty: number, place: { zip?: string; state?: string }, source: MarketSource | null): MarketPrice | Unavailable {
  if (!source || source.verified !== true) return "no-market-source";
  let m: MarketPrice | null = null;
  try { m = source.price(c, qty, place); } catch { m = null; }
  if (!m || !usableBreakdown(m.price)) return "no-market-price";
  const r = m.range && Number.isInteger(m.range.low) && Number.isInteger(m.range.high) && m.range.low > 0 && m.range.low <= m.price.total && m.price.total <= m.range.high ? m.range : null;
  return { price: m.price, range: r };
}

// Modes:
//  - company: the company price.
//  - regional: the market source's price. Without one: unavailable.
//  - hybrid: the company price with the market price beside it; NO blending formula (see the spec, "Hybrid").
//    Without a market price: unavailable — the company price is not shown under the hybrid label.
export function quote(c: Category, qty: number, mode: PriceMode, co: CompanySettings, opts: { zip?: string; state?: string; market?: MarketSource | null; list?: CompanyPriceList } = {}): QuoteResult {
  const errors = validatePricing(qty, co, c);
  if (errors.length) return { ok: false, errors };
  const list = opts.list ?? DEMO_COMPANY_LIST;
  const base = { ok: true as const, mode, listVersion: list.version, demo: list.demo };
  if (mode === "company") return { ...base, price: companyPrice(c, qty, co), range: null, compare: null, market: null };
  const source = opts.market === undefined ? MARKET_SOURCE : opts.market;
  const m = marketPrice(c, qty, { zip: opts.zip, state: opts.state }, source);
  if (typeof m === "string") return { ok: false, unavailable: m, mode, errors: [] };
  const market = { id: source!.id, name: source!.name, version: source!.version };
  if (mode === "regional") return { ...base, price: m.price, range: m.range, compare: null, market };
  const comp = companyPrice(c, qty, co);
  return { ...base, price: comp, range: null, compare: { regional: m.price, company: comp, difference: comp.total - m.price.total }, market };
}
