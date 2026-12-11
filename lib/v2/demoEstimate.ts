// QuoteMaister 2.0 preview — sample data for the estimate screens.
//
// DATA ONLY. Every amount on the estimate screens is computed by the application's own functions
// (lib/calcEngine.ts, lib/tiers.ts), imported unchanged; this file holds no formula.
// The lines are synthetic prices of an invented company — not market prices and not anyone's saved prices.
import type { CalcItem } from "../calcTypes";
import type { Unit } from "../types";

const base = { category: "Flooring", difficulty: "standard" as const, suppliesPct: 0, suppliesFixed: 0, minPrice: 0, difficultyMultipliers: { basic: 0.9, standard: 1, difficult: 1.25 }, lowMult: 0.85, highMult: 1.25, notes: "" };
const line = (id: string, name: string, unit: Unit, quantity: number, laborRate: number, materialRate: number, extra: Partial<CalcItem> = {}): CalcItem =>
  ({ ...base, id, taskId: "demo-" + id, name, unit, quantity, laborRate, materialRate, ...extra });

/** Sample result of the AI estimate (the real AI pipeline is not called from the preview). */
export function demoEstimateLines(includeMaterials: boolean): CalcItem[] {
  const all = [
    line("i1", "Demolition & haul-away", "each", 1, 850, 0),
    line("i2", "Subfloor repair (¾″ plywood)", "sqft", 24, 13, 2.1),
    line("i3", "Uncoupling membrane install", "sqft", 280, 2.5, 3.2),
    line("i4", "Tile install 12×24 porcelain", "sqft", 280, 9, 0.45, { finishRate: 4.5, suppliesPct: 0.03 }),
    line("i5", "Grout & seal", "sqft", 280, 1.75, 0.38),
    line("i6", "Heated floor mat with thermostat", "sqft", 120, 4, 11, { optional: true }),
  ];
  return includeMaterials ? all : all.map(laborOnly);
}
/** "Include materials" switched off: the same line with labor only. Used for generated lines and for suggestions alike. */
export const laborOnly = (l: CalcItem): CalcItem => ({ ...l, materialRate: 0, finishRate: 0, suppliesPct: 0, suppliesFixed: 0 });
/** The smallest material multiplier of an option — the same limit as the current app (components/TiersPanel.tsx). */
export const MIN_TIER_MULT = 0.1;
export const blankLine = (id: string, name: string): CalcItem => line(id, name, "each", 1, 0, 0);

export const UNIT_SHORT: Record<Unit, string> = { each: "ea", sqft: "sq ft", hour: "h", linear_ft: "ln ft", room: "room" };

/** "Check estimate": fixed sample suggestions. In the app they come from the AI review on the server. */
export const demoCheckSuggestions: { id: string; why: string; item: CalcItem }[] = [
  { id: "s1", why: "Rooms next to the work area are not protected in this estimate.", item: line("s1", "Floor protection & dust control", "each", 1, 180, 45) },
  { id: "s2", why: "New tile is higher than the old vinyl: the doorways need transitions.", item: line("s2", "Transition strips at doorways", "each", 3, 45, 28) },
  { id: "s3", why: "Baseboards have to come off for the membrane and go back on.", item: line("s3", "Baseboard remove & reinstall", "linear_ft", 68, 3.5, 0.4) },
];

/** "What the app remembers": sample rules. In the app they are learned from the owner's own edits. */
export const demoRememberedRules: { id: string; text: string; on: boolean }[] = [
  { id: "r1", text: "In kitchens and bathrooms always add floor protection.", on: true },
  { id: "r2", text: "Tile 24 inches or longer: add leveling clips to materials.", on: true },
  { id: "r3", text: "Always include haul-away of demolition debris.", on: true },
  { id: "r4", text: "Round labor to the nearest $50 for small jobs.", on: false },
];

/** Versions of one estimate the client has seen (sample). Totals are stored with each version, not recomputed. */
export const demoVersions: { id: string; date: string; total: number; note: string; state: "current" | "sent" | "viewed" }[] = [
  { id: "v3", date: "2026-12-10", total: 0, note: "Added subfloor repair after the site visit.", state: "current" },
  { id: "v2", date: "2026-12-08", total: 9415.4, note: "Tile changed from 12×12 to 12×24.", state: "viewed" },
  { id: "v1", date: "2026-12-06", total: 8870, note: "First version.", state: "sent" },
];

/** Old estimates kept in the archive (sample). */
export const demoArchive: { id: string; clientId: string; title: string; total: number; date: string }[] = [
  { id: "q-0981", clientId: "c-martin", title: "Powder Room Floor", total: 2140, date: "2026-06-18" },
  { id: "q-0967", clientId: "c-chen", title: "Kitchen Backsplash", total: 1960, date: "2026-05-02" },
  { id: "q-0933", clientId: "c-turner", title: "Mudroom Tile", total: 3420, date: "2026-03-11" },
];

/** Deposit instructions and the minimum job price are company settings (sample values of the invented company). */
export const demoDepositSettings = { zelleTo: "office@example.com", zelleName: "Lakeview Home Renovation", minimumJob: 250, defaultPct: 25 };
