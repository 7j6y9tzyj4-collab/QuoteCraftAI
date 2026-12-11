// QuoteMaister 2.0 demo — sample data for Team, Worker Portal, Client Portal and the Regional Price Calculator.
// Everything is fictional. The price figures are ILLUSTRATIVE DEMO NUMBERS, not market rates.
import { L } from "./i18n";
import { projects, sum } from "./demo";

// ---------- Team / Worker Portal ----------
export type GpsState = "verified" | "unverified" | "manual";
export type ShiftStatus = "pending" | "approved" | "paid";
export type DemoWorker = { id: string; name: string; role: string; rate: number; phone: string };
export type DemoShift = { id: string; workerId: string; projectId: string; date: string; start: string; end: string; hours: number; gps: GpsState; status: ShiftStatus };
export const workers: DemoWorker[] = [
  { id: "w-mark", name: "Mark Nowak", role: L("Helper"), rate: 30, phone: "+13125550111" },
  { id: "w-luis", name: "Luis Ortega", role: L("Tile setter"), rate: 34, phone: "+13125550112" },
];
export const shifts: DemoShift[] = [
  { id: "s1", workerId: "w-mark", projectId: "p-master", date: "2026-12-01", start: "8:02 AM", end: "4:35 PM", hours: 8.5, gps: "verified", status: "paid" },
  { id: "s2", workerId: "w-mark", projectId: "p-master", date: "2026-12-03", start: "7:55 AM", end: "5:25 PM", hours: 9.5, gps: "verified", status: "paid" },
  { id: "s3", workerId: "w-luis", projectId: "p-master", date: "2026-12-04", start: "8:10 AM", end: "4:10 PM", hours: 8, gps: "verified", status: "approved" },
  { id: "s4", workerId: "w-mark", projectId: "p-kitchen", date: "2026-12-07", start: "8:00 AM", end: "6:00 PM", hours: 10, gps: "manual", status: "approved" },
  { id: "s5", workerId: "w-mark", projectId: "p-kitchen", date: "2026-12-08", start: "7:58 AM", end: "6:28 PM", hours: 10.5, gps: "verified", status: "approved" },
  { id: "s6", workerId: "w-luis", projectId: "p-kitchen", date: "2026-12-08", start: "9:00 AM", end: "3:00 PM", hours: 6, gps: "unverified", status: "pending" },
  { id: "s7", workerId: "w-mark", projectId: "p-master", date: "2026-12-09", start: "8:05 AM", end: "5:35 PM", hours: 9.5, gps: "verified", status: "pending" },
];
export const payouts = [
  { id: "po1", workerId: "w-mark", date: "2026-12-04", amount: 540, method: "Zelle" },
];
export const gpsLabel: Record<GpsState, { label: string; tone: "green" | "orange" | "gray" }> = {
  verified: { label: L("GPS verified"), tone: "green" }, unverified: { label: L("GPS not confirmed"), tone: "orange" }, manual: { label: L("Entered manually"), tone: "gray" },
};
export const shiftLabel: Record<ShiftStatus, { label: string; tone: "orange" | "blue" | "green" }> = {
  pending: { label: L("Waiting for approval"), tone: "orange" }, approved: { label: L("Approved"), tone: "blue" }, paid: { label: L("Paid"), tone: "green" },
};
export const workerById = (id: string) => workers.find(w => w.id === id) || null;
export function workerTotals(workerId: string) {
  const w = workerById(workerId)!;
  const mine = shifts.filter(s => s.workerId === workerId);
  const hours = sum(mine.map(s => s.hours));
  const week = sum(mine.filter(s => s.date >= "2026-12-07").map(s => s.hours));
  const accrued = sum(mine.map(s => s.hours * w.rate));
  const paid = sum(mine.filter(s => s.status === "paid").map(s => s.hours * w.rate));
  return { hours, week, month: hours, accrued, paid, owed: Math.round((accrued - paid) * 100) / 100, shifts: mine };
}
// The worker using the demo Worker Portal
export const ME = "w-mark";
export const activeShift = { projectId: "p-kitchen", startedAt: "7:58 AM", startedMinutesAgo: 312, gps: "verified" as GpsState };
export type ReceiptStatus = "processing" | "accepted" | "review";
export const workerReceipts: { id: string; date: string; vendor: string; amount: number; projectId: string; status: ReceiptStatus }[] = [
  { id: "wr1", date: "2026-12-09", vendor: "Home Depot", amount: 64.18, projectId: "p-master", status: "processing" },
  { id: "wr2", date: "2026-12-07", vendor: "Menards", amount: 23.4, projectId: "p-kitchen", status: "accepted" },
  { id: "wr3", date: "2026-12-03", vendor: "Home Depot", amount: 112.75, projectId: "p-master", status: "accepted" },
  { id: "wr4", date: "2026-12-01", vendor: "Ace Hardware", amount: 18.9, projectId: "p-master", status: "review" },
];
export const receiptLabel: Record<ReceiptStatus, { label: string; tone: "blue" | "green" | "orange" }> = {
  processing: { label: L("Processing"), tone: "blue" }, accepted: { label: L("Accepted"), tone: "green" }, review: { label: L("Needs review"), tone: "orange" },
};
export const workerActivity = [
  { id: "wa1", date: "2026-12-09", text: L("Hours sent"), detail: "9.5 h · Master Bathroom Remodel", status: "pending" as ShiftStatus },
  { id: "wa2", date: "2026-12-09", text: L("Receipt sent"), detail: "Home Depot · $64.18", status: "pending" as ShiftStatus },
  { id: "wa3", date: "2026-12-08", text: L("Hours sent"), detail: "10.5 h · Kitchen Floor Tile", status: "approved" as ShiftStatus },
];
export const workerTasks: Record<string, string[]> = {
  "p-kitchen": ["Set tile — east side", "Cut around floor vents", "Clean up, haul boxes"],
  "p-master": ["Frame shower niche", "Waterproof bench", "Move outlet (with electrician)"],
};
// what a worker may see about a job: address, schedule, tasks, site contact — no contract, profit or payments
export const workerJobs = projects.filter(p => p.status !== "completed" && ["p-kitchen", "p-master", "p-stairs"].includes(p.id));

// ---------- Client Portal ----------
export const portal = {
  company: { name: "K&V House Renovation", person: "Vasyl Koiat", phone: "+13125550100", email: "office@example.com", city: "Chicago area, IL" },
  clientId: "c-reyes", projectId: "p-master", greetingName: "Ethan & Sofia",
};
export type DocKind = "estimate" | "approved" | "invoice" | "change" | "receipt";
export const portalDocs: { id: string; kind: DocKind; title: string; date: string; amount: number; state: "open" | "approved" | "paid" | "awaiting" }[] = [
  { id: "d1", kind: "approved", title: "Master Bathroom Remodel — Estimate #1031", date: "2026-11-20", amount: 24800, state: "approved" },
  { id: "d2", kind: "estimate", title: "Kids Bathroom — Option B, Estimate #1048", date: "2026-12-10", amount: 11320, state: "open" },
  { id: "d3", kind: "invoice", title: "Invoice #2 — progress payment", date: "2026-12-05", amount: 6200, state: "paid" },
  { id: "d4", kind: "invoice", title: "Invoice #3 — tile stage", date: "2026-12-10", amount: 6200, state: "open" },
  { id: "d5", kind: "change", title: "Change Order #1 — move outlet, add niche light", date: "2026-12-09", amount: 480, state: "awaiting" },
  { id: "d6", kind: "receipt", title: "Payment receipt — Nov 27", date: "2026-11-27", amount: 6200, state: "paid" },
  { id: "d7", kind: "receipt", title: "Payment receipt — Dec 5", date: "2026-12-05", amount: 6200, state: "paid" },
];
export const docKind: Record<DocKind, string> = {
  estimate: L("Estimates"), approved: L("Approved Estimates"), invoice: L("Invoices"), change: L("Change Orders"), receipt: L("Payment Receipts"),
};
export const docState = {
  open: { label: L("Open"), tone: "blue" }, approved: { label: L("Approved"), tone: "green" }, paid: { label: L("Paid"), tone: "green" }, awaiting: { label: L("Needs your approval"), tone: "orange" },
} as const;
export const portalPhotos = [
  { stage: "before" as const, label: L("Before"), count: 6, hue: 28 },
  { stage: "progress" as const, label: L("In progress"), count: 9, hue: 211 },
  { stage: "after" as const, label: L("Completed"), count: 0, hue: 152 },
];

// ---------- Regional Price Calculator (illustrative demo figures) ----------
export const STATES: [string, string][] = [["AL","Alabama"],["AK","Alaska"],["AZ","Arizona"],["AR","Arkansas"],["CA","California"],["CO","Colorado"],["CT","Connecticut"],["DE","Delaware"],["FL","Florida"],["GA","Georgia"],["HI","Hawaii"],["ID","Idaho"],["IL","Illinois"],["IN","Indiana"],["IA","Iowa"],["KS","Kansas"],["KY","Kentucky"],["LA","Louisiana"],["ME","Maine"],["MD","Maryland"],["MA","Massachusetts"],["MI","Michigan"],["MN","Minnesota"],["MS","Mississippi"],["MO","Missouri"],["MT","Montana"],["NE","Nebraska"],["NV","Nevada"],["NH","New Hampshire"],["NJ","New Jersey"],["NM","New Mexico"],["NY","New York"],["NC","North Carolina"],["ND","North Dakota"],["OH","Ohio"],["OK","Oklahoma"],["OR","Oregon"],["PA","Pennsylvania"],["RI","Rhode Island"],["SC","South Carolina"],["SD","South Dakota"],["TN","Tennessee"],["TX","Texas"],["UT","Utah"],["VT","Vermont"],["VA","Virginia"],["WA","Washington"],["WV","West Virginia"],["WI","Wisconsin"],["WY","Wyoming"]];
// Demo regional index: a placeholder number derived from the state code so the UI can show the mechanism.
// It is NOT a cost-of-construction index. Real indexes must come from a licensed / permitted source.
export function demoIndex(state: string): number {
  const h = [...state].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) % 41;   // 0..40
  return Math.round((0.85 + h / 100) * 100) / 100;                          // 0.85..1.25
}
export type Unit = "sqft" | "lnft" | "hour" | "unit" | "fixed";
export const unitLabel: Record<Unit, string> = { sqft: L("Square Foot"), lnft: L("Linear Foot"), hour: L("Hour"), unit: L("Per Unit"), fixed: L("Fixed Price") };
export const unitShort: Record<Unit, string> = { sqft: "sq ft", lnft: "ln ft", hour: "h", unit: "unit", fixed: "job" };
// base = typical price per unit at index 1.00; split = share of labor / materials / equipment
export type Category = { id: string; name: string; unit: Unit; base: number; labor: number; materials: number; equipment: number; qty: number };
export const categories: Category[] = [
  { id: "bath", name: L("Bathroom Remodeling"), unit: "fixed", base: 14500, labor: 0.55, materials: 0.4, equipment: 0.05, qty: 1 },
  { id: "kitchen", name: L("Kitchen Remodeling"), unit: "fixed", base: 28000, labor: 0.45, materials: 0.5, equipment: 0.05, qty: 1 },
  { id: "tile", name: L("Tile Installation"), unit: "sqft", base: 14, labor: 0.65, materials: 0.3, equipment: 0.05, qty: 120 },
  { id: "floor", name: L("Flooring"), unit: "sqft", base: 7.5, labor: 0.45, materials: 0.5, equipment: 0.05, qty: 400 },
  { id: "paint", name: L("Painting"), unit: "sqft", base: 3.2, labor: 0.8, materials: 0.17, equipment: 0.03, qty: 800 },
  { id: "drywall", name: L("Drywall"), unit: "sqft", base: 2.9, labor: 0.7, materials: 0.26, equipment: 0.04, qty: 300 },
  { id: "plumb", name: L("Plumbing"), unit: "hour", base: 115, labor: 0.9, materials: 0.05, equipment: 0.05, qty: 6 },
  { id: "elec", name: L("Electrical"), unit: "hour", base: 105, labor: 0.9, materials: 0.05, equipment: 0.05, qty: 6 },
  { id: "carp", name: L("Carpentry"), unit: "lnft", base: 11, labor: 0.6, materials: 0.36, equipment: 0.04, qty: 80 },
  { id: "demo", name: L("Demolition"), unit: "sqft", base: 4.2, labor: 0.75, materials: 0.0, equipment: 0.25, qty: 200 },
  { id: "handy", name: L("Handyman Services"), unit: "hour", base: 85, labor: 0.92, materials: 0.05, equipment: 0.03, qty: 4 },
  { id: "clean", name: L("Cleaning"), unit: "hour", base: 48, labor: 0.9, materials: 0.08, equipment: 0.02, qty: 5 },
  { id: "other", name: L("Other (price list)"), unit: "unit", base: 150, labor: 0.6, materials: 0.35, equipment: 0.05, qty: 2 },
];
export const PRICE_SOURCE = { source: L("Demo dataset (illustrative)"), updated: "2026-12-10", type: L("Sample values — not market data") };
export type PriceMode = "regional" | "company" | "hybrid";
export type CompanySettings = { hourly: number; minCharge: number; laborAdj: number; markup: number; overhead: number; margin: number; travel: number };
export const defaultCompany: CompanySettings = { hourly: 85, minCharge: 250, laborAdj: 0, markup: 15, overhead: 10, margin: 20, travel: 45 };

export function regionFromAddress(addr: string): { state?: string; zip?: string; city?: string } {
  const m = addr.match(/,\s*([^,]+),\s*([A-Z]{2})(?:\s+(\d{5}))?\s*$/) || addr.match(/([^,]+),\s*([A-Z]{2})(?:\s+(\d{5}))?\s*$/);
  if (!m || !STATES.some(s => s[0] === m[2])) return {};
  return { city: m[1]!.trim(), state: m[2], zip: m[3] };
}
const r2 = (n: number) => Math.round(n * 100) / 100;
export function priceCalc(c: Category, qty: number, state: string, mode: PriceMode, co: CompanySettings) {
  const idx = demoIndex(state);
  const regionalTyp = c.base * idx * qty;
  // company price: for hourly work use the company hourly rate; otherwise the demo base adjusted by company settings
  const companyBase = c.unit === "hour" ? co.hourly * qty : c.base * qty;
  const laborC = companyBase * c.labor * (1 + co.laborAdj / 100), matC = companyBase * c.materials * (1 + co.markup / 100), eqC = companyBase * c.equipment;
  const companyTyp = (laborC + matC + eqC) * (1 + co.overhead / 100) / (1 - Math.min(co.margin, 90) / 100);
  const typBeforeMin = mode === "regional" ? regionalTyp : mode === "company" ? companyTyp : (regionalTyp + companyTyp) / 2;
  const additional = mode === "regional" ? 0 : co.travel;
  const typical = Math.max(typBeforeMin + additional, mode === "regional" ? 0 : co.minCharge);
  const core = typical - additional;
  return {
    idx, low: r2(typical * 0.82), typical: r2(typical), high: r2(typical * 1.28),
    labor: r2(core * c.labor), materials: r2(core * c.materials), equipment: r2(core * c.equipment), additional: r2(additional),
    minApplied: mode !== "regional" && typBeforeMin + additional < co.minCharge,
  };
}
