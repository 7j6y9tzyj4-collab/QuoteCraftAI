// QuoteMaister 2.0 demo — sample data for Team, Worker Portal and Client Portal. Everything is fictional.
// (The price calculator lives in ./pricing.ts.)
import { L } from "./i18n";
import { sum } from "./format";
import { DEMO_TENANT } from "./demo";
import type { DocKind, DocState, GpsState, ReceiptStatus, ShiftStatus } from "./labels";
export { docKind, docState, gpsLabel, receiptLabel, shiftLabel } from "./labels";
export type { DocKind, GpsState, ReceiptStatus, ShiftStatus } from "./labels";

// ---------- Team / Worker Portal ----------
export type DemoWorker = { id: string; tenantId: string; name: string; role: string; rate: number; phone: string };
export type DemoShift = { id: string; workerId: string; projectId: string; date: string; start: string; end: string; hours: number; gps: GpsState; status: ShiftStatus };
export const workers: DemoWorker[] = [
  { id: "w-mark", tenantId: DEMO_TENANT, name: "Mark Nowak", role: L("Helper"), rate: 30, phone: "+13125550111" },
  { id: "w-luis", tenantId: DEMO_TENANT, name: "Luis Ortega", role: L("Tile setter"), rate: 34, phone: "+13125550112" },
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
export const activeShift = { workerId: "w-mark", projectId: "p-kitchen", startedAt: "7:58 AM", startedMinutesAgo: 312, gps: "verified" as GpsState };
export const workerReceipts: { id: string; workerId: string; date: string; vendor: string; amount: number; projectId: string; status: ReceiptStatus }[] = [
  { id: "wr1", workerId: "w-mark", date: "2026-12-09", vendor: "Home Depot", amount: 64.18, projectId: "p-master", status: "processing" },
  { id: "wr2", workerId: "w-mark", date: "2026-12-07", vendor: "Menards", amount: 23.4, projectId: "p-kitchen", status: "accepted" },
  { id: "wr3", workerId: "w-mark", date: "2026-12-03", vendor: "Home Depot", amount: 112.75, projectId: "p-master", status: "accepted" },
  { id: "wr4", workerId: "w-mark", date: "2026-12-01", vendor: "Ace Hardware", amount: 18.9, projectId: "p-master", status: "review" },
];
export const workerActivity = [
  { id: "wa1", workerId: "w-mark", date: "2026-12-09", text: L("Hours sent"), detail: "9.5 h · Master Bathroom Remodel", status: "pending" as ShiftStatus },
  { id: "wa2", workerId: "w-mark", date: "2026-12-09", text: L("Receipt sent"), detail: "Home Depot · $64.18", status: "pending" as ShiftStatus },
  { id: "wa3", workerId: "w-mark", date: "2026-12-08", text: L("Hours sent"), detail: "10.5 h · Kitchen Floor Tile", status: "approved" as ShiftStatus },
];
export const workerTasks: Record<string, string[]> = {
  "p-kitchen": ["Set tile — east side", "Cut around floor vents", "Clean up, haul boxes"],
  "p-master": ["Frame shower niche", "Waterproof bench", "Move outlet (with electrician)"],
};
// ---------- Client Portal ----------
export const portal = {
  // A fully fictional company: invented name, 555-01xx phone, example.com e-mail.
  company: { name: "Lakeview Home Renovation", mark: "LH", person: "Alex Morgan", phone: "+13125550100", email: "office@example.com", city: "Chicago area, IL" },
  clientId: "c-reyes", projectId: "p-master", greetingName: "Ethan & Sofia",
};
export const portalDocs: { id: string; kind: DocKind; title: string; date: string; amount: number; state: DocState }[] = [
  { id: "d1", kind: "approved", title: "Master Bathroom Remodel — Estimate #1031", date: "2026-11-20", amount: 24800, state: "approved" },
  { id: "d2", kind: "estimate", title: "Kids Bathroom — Option B, Estimate #1048", date: "2026-12-10", amount: 11320, state: "open" },
  { id: "d3", kind: "invoice", title: "Invoice #2 — progress payment", date: "2026-12-05", amount: 6200, state: "paid" },
  { id: "d4", kind: "invoice", title: "Invoice #3 — tile stage", date: "2026-12-10", amount: 6200, state: "open" },
  { id: "d5", kind: "change", title: "Change Order #1 — move outlet, add niche light", date: "2026-12-09", amount: 480, state: "awaiting" },
  { id: "d6", kind: "receipt", title: "Payment receipt — Nov 27", date: "2026-11-27", amount: 6200, state: "paid" },
  { id: "d7", kind: "receipt", title: "Payment receipt — Dec 5", date: "2026-12-05", amount: 6200, state: "paid" },
];
export const portalPhotos = [
  { stage: "before" as const, label: L("Before"), count: 6, hue: 28 },
  { stage: "progress" as const, label: L("In progress"), count: 9, hue: 211 },
  { stage: "after" as const, label: L("Completed"), count: 0, hue: 152 },
];
