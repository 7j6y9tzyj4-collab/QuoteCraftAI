// QuoteMaister 2.0 — what the Worker and Client portals are allowed to receive.
//
// The portals never get a project record. They get a DTO built field by field from an allow-list, after an access
// check, on the server side of the page (the portal layout is a Server Component). Hiding a field in the interface
// is NOT the protection: a field that is not in the DTO is not in the page, its HTML or its JavaScript at all.
//
// When real data is connected, the same two steps move to the server unchanged:
//   1. AccessCtx comes from the verified session / portal link (never from the request body or the URL alone);
//   2. the query is filtered by tenantId AND by assignment (worker) / ownership (client) in SQL + RLS, and the row is
//      still passed through these mappers, so a query mistake cannot leak a column.
import type { DocKind, DocState, GpsState, ReceiptStatus, ShiftStatus, Status } from "./labels";
import type { CalcItem } from "../calcTypes";
import type { Tiers } from "../tiers";

export type AccessCtx =
  | { role: "worker"; tenantId: string; workerId: string }
  | { role: "client"; tenantId: string; clientId: string };

// Shape of the source records the mappers read (the demo data satisfies it; a database row will too).
export type SourceProject = {
  id: string; tenantId: string; clientId: string; workerIds: string[]; title: string; status: Status; address: string; city: string;
  contract: number; start: string; end?: string; tasks?: { done: number; total: number };
  payments: { id: string; date: string; amount: number; method: string; note?: string }[];
  expenses?: unknown; hours?: unknown;
};

export const canWorkerSeeProject = (ctx: AccessCtx, p: Pick<SourceProject, "tenantId" | "workerIds">) =>
  ctx.role === "worker" && !!ctx.tenantId && p.tenantId === ctx.tenantId && !!ctx.workerId && p.workerIds.includes(ctx.workerId);
export const canClientSeeProject = (ctx: AccessCtx, p: Pick<SourceProject, "tenantId" | "clientId">) =>
  ctx.role === "client" && !!ctx.tenantId && p.tenantId === ctx.tenantId && !!ctx.clientId && p.clientId === ctx.clientId;

// ---- Worker: where to go and what to do. No contract value, payments, expenses, profit, client contacts. ----
export type WorkerProjectDTO = { id: string; title: string; status: Status; address: string; city: string; start: string; todayTime: string | null; tasks: string[] };
export const WORKER_PROJECT_FIELDS = ["id", "title", "status", "address", "city", "start", "todayTime", "tasks"] as const;
export function toWorkerProject(ctx: AccessCtx, p: SourceProject, extra: { todayTime?: string | null; tasks?: string[] } = {}): WorkerProjectDTO | null {
  if (!canWorkerSeeProject(ctx, p)) return null;
  return { id: p.id, title: p.title, status: p.status, address: p.address, city: p.city, start: p.start, todayTime: extra.todayTime ?? null, tasks: [...(extra.tasks || [])] };
}

// ---- Client: their own project, what they agreed to pay and what they paid. No costs, wages, hours, margin. ----
export type ClientPaymentDTO = { id: string; date: string; amount: number; method: string };
export type ClientProjectDTO = {
  id: string; title: string; status: Status; progress: { done: number; total: number } | null;
  contractTotal: number; paidToDate: number; balance: number; payments: ClientPaymentDTO[];
};
export const CLIENT_PROJECT_FIELDS = ["id", "title", "status", "progress", "contractTotal", "paidToDate", "balance", "payments"] as const;
export const CLIENT_PAYMENT_FIELDS = ["id", "date", "amount", "method"] as const;
const cents = (n: number) => Math.round(n * 100);
export function toClientProject(ctx: AccessCtx, p: SourceProject): ClientProjectDTO | null {
  if (!canClientSeeProject(ctx, p)) return null;
  const paid = p.payments.reduce((a, x) => a + cents(x.amount), 0), total = cents(p.contract);
  return {
    id: p.id, title: p.title, status: p.status, progress: p.tasks ? { done: p.tasks.done, total: p.tasks.total } : null,
    contractTotal: total / 100, paidToDate: paid / 100, balance: Math.max(0, total - paid) / 100,
    payments: p.payments.map(x => ({ id: x.id, date: x.date, amount: x.amount, method: x.method })),
  };
}

// ---- Whole-portal payloads (everything a portal page may render) ----
export type CompanyCard = { name: string; mark: string; person: string; phone: string; email: string; city: string };
export type WorkerShiftDTO = { id: string; date: string; start: string; end: string; hours: number; gps: GpsState; status: ShiftStatus; projectTitle: string };
export type WorkerPortalData = {
  company: Pick<CompanyCard, "name" | "phone"> & { contactFirstName: string };
  me: { id: string; name: string; role: string };
  totals: { week: number; month: number; owed: number };
  activeShift: { projectId: string; projectTitle: string; address: string; city: string; startedAt: string; startedMinutesAgo: number; gps: GpsState } | null;
  jobs: WorkerProjectDTO[];
  shifts: WorkerShiftDTO[];
  receipts: { id: string; date: string; vendor: string; amount: number; status: ReceiptStatus; projectTitle: string }[];
  activity: { id: string; date: string; text: string; detail: string; status: ShiftStatus }[];
};
// ---- Client: an estimate with a choice (Good / Better / Best, optional items) and a deposit ----
// The estimate as the contractor built it: lines with his labor and material rates, complexity, multipliers. It is
// read on the server only; none of it is a field of the DTO below.
export type SourceEstimate = {
  docId: string; tenantId: string; clientId: string;
  items: CalcItem[]; tiers: Tiers | null; depositPct: number; locationMultiplier: number; includeFinish: boolean;
  payTo: { method: string; name: string; to: string } | null;      // payment details meant for the client
  internalNote?: string;                                            // the contractor's private note — never mapped
};
export const canClientSeeEstimate = (ctx: AccessCtx, e: Pick<SourceEstimate, "tenantId" | "clientId">) =>
  ctx.role === "client" && !!ctx.tenantId && e.tenantId === ctx.tenantId && !!ctx.clientId && e.clientId === ctx.clientId;

// What the client gets: names and final amounts. Every amount is computed on the server by the application's own
// estimate functions; the page only looks amounts up, it never calculates.
//  - options: one entry per Good / Better / Best option (a single unnamed entry when the estimate has no options);
//  - lines: the work in that option with its price; addOns: optional items the client may add, with their price;
//  - totals: final price and deposit for every allowed choice, by choiceKey(option, chosen add-on ids).
// No rates, quantities, complexity, material multipliers, costs, margin, profit, wages or private notes.
export type ClientEstimateLineDTO = { name: string; amount: number };
export type ClientEstimateAddOnDTO = { id: string; name: string; amount: number };
export type ClientEstimateOptionDTO = { name: string; lines: ClientEstimateLineDTO[]; addOns: ClientEstimateAddOnDTO[] };
export type ClientEstimateChoiceDTO = {
  options: ClientEstimateOptionDTO[];
  totals: Record<string, { total: number; deposit: number }>;
  depositPct: number;
  payTo: { method: string; name: string; to: string } | null;
};
export const CLIENT_CHOICE_FIELDS = ["options", "totals", "depositPct", "payTo"] as const;
export const CLIENT_OPTION_FIELDS = ["name", "lines", "addOns"] as const;
export const CLIENT_LINE_FIELDS = ["name", "amount"] as const;
export const CLIENT_ADDON_FIELDS = ["id", "name", "amount"] as const;
export const CLIENT_TOTAL_FIELDS = ["total", "deposit"] as const;
export const CLIENT_PAYTO_FIELDS = ["method", "name", "to"] as const;
/** At most this many optional items are offered for selection (every combination is priced on the server). */
export const MAX_ADDONS = 4;
/** Key of one choice in `totals`: the option index and the chosen add-on ids, order-independent. */
export const choiceKey = (option: number, addOnIds: readonly string[]) => `${option}|${[...new Set(addOnIds)].sort().join(",")}`;

export const CLIENT_DOC_FIELDS = ["id", "kind", "title", "date", "amount", "state", "lines", "choice"] as const;
export type ClientDocDTO = { id: string; kind: DocKind; title: string; date: string; amount: number; state: DocState; lines: ClientEstimateLineDTO[]; choice: ClientEstimateChoiceDTO | null };
export type ClientPortalData = {
  company: CompanyCard;
  greetingName: string;
  project: ClientProjectDTO;
  docs: ClientDocDTO[];
  photos: { stage: "before" | "progress" | "after"; label: string; count: number; hue: number }[];
};
