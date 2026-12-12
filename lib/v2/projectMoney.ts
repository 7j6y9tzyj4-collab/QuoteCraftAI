// QuoteMaister 2.0 — project money on sample data (inventory P06, P07, P12, P14).
//
// Every amount is computed by the current application's own functions in lib/statement.ts — statementTotals,
// dueNowOf, payerFor, crewSummary — unchanged (owner approval, 11 December 2026). This file only shapes sample data
// into the application's `Statement` and reads the answers back. Two small rules are copied because in the current
// application they live inside a screen component, not in a library:
//   - scheduleStatus (components/PaymentSchedule.tsx): payments close the stages in order;
//   - the "estimate → receipts" view of materials (components/MaterialsCompare.tsx).
// tests/unit/v2_project_money.test.mjs compares both copies with the originals. Moving them into lib/ is listed in
// ROADMAP.md, "Technical debt".
//
// Owner-only. Helpers and clients never receive these figures: getProjectMoney() returns null for any other role or
// another company.
import type { CrewMember, Decision, Receipt, ScheduleStep, Statement } from "../statement";
import { crewSummary, dueNowOf, payerFor, recAmt, statementTotals } from "../statement";
import { normDate } from "../receiptBatch";
import { parseDraft } from "./numDraft";
import type { AccessCtx } from "./dto";
import { DEMO_TENANT, clientById, projects, type DemoProject } from "./demo";
import { workers, workerTotals } from "./demo2";

export type OwnerCtx = { role: "owner"; tenantId: string };
export const DEMO_OWNER_CTX: OwnerCtx = { role: "owner", tenantId: DEMO_TENANT };

/** Last four digits of the sample company's business cards (More › Company Profile › Business cards). */
export const BUSINESS_CARDS = ["4417"];

type SampleReceipt = { card?: string; by?: string; receiptNo: string; items: string; codes?: string; full?: string };
type Sample = { matPlan?: number; schedule?: ScheduleStep[]; dueNow?: Statement["dueNow"]; receipts?: Record<string, SampleReceipt>; decisions?: Decision[] };
const SAMPLE: Record<string, Sample> = {
  "p-master": {
    matPlan: 3200,
    schedule: [
      { id: "sc1", label: "Deposit", amount: 6200, due: "2026-11-27" },
      { id: "sc2", label: "Progress payment", amount: 6200, due: "2026-12-05" },
      { id: "sc3", label: "Tile complete", amount: 6200, due: "2026-12-18" },
      { id: "sc4", label: "Final payment", amount: 6200, due: "2027-01-08" },
    ],
    dueNow: { amount: 6200, base: 12400, at: "2026-12-10" },
    receipts: {
      e1: { card: "4417", receiptNo: "HD-0612-4471", items: "Thinset, cement board, screws", codes: "202536721 100318454 204825381", full: "VersaBond thinset 50 lb x6; Durock cement board 3x5 x12; Rock-On screws 1-1/4 in" },
      e2: { card: "0932", by: "Luis Ortega", receiptNo: "FD-118270", items: "Porcelain tile 12x24, bullnose trim", codes: "101147299 100988411", full: "Porcelain tile 12x24 Slate Grey 186 sq ft; Bullnose trim Slate Grey x14" },
    },
    decisions: [
      { id: "d1", question: "Niche tile", answer: "Same as the wall, vertical", date: "2026-12-04", history: [{ answer: "Accent mosaic", date: "2026-11-29" }] },
      { id: "d2", question: "Vanity light height", answer: "", date: "" },
      { id: "d3", question: "Grout colour", answer: "Warm grey", date: "2026-12-02" },
    ],
  },
  "p-kitchen": {
    matPlan: 900,
    schedule: [
      { id: "sc1", label: "Deposit", amount: 1600, due: "2026-12-07" },
      { id: "sc2", label: "Final payment", amount: 4800, due: "2026-12-12" },
    ],
    receipts: { e4: { card: "7781", receiptNo: "HD-0731-0083", items: "Floor tile, thinset, grout", codes: "315998421 202536721 100404312", full: "Porcelain floor tile 12x24 x24 boxes; VersaBond thinset 50 lb x8; Polyblend grout Delorean Gray" } },
  },
  "p-shower": {
    schedule: [
      { id: "sc1", label: "Deposit", amount: 2350, due: "2026-12-03" },
      { id: "sc2", label: "Progress payment", amount: 3525 },
      { id: "sc3", label: "Final payment", amount: 3525 },
    ],
  },
  "p-fire": {
    matPlan: 1300,
    schedule: [
      { id: "sc1", label: "Deposit", amount: 1400, due: "2026-10-12" },
      { id: "sc2", label: "Final payment", amount: 4200, due: "2026-10-30" },
    ],
    receipts: { e6: { card: "4417", receiptNo: "LW-55120", items: "Shiplap boards, adhesive, finish nails" } },
  },
  "p-pantry": {
    matPlan: 450,
    schedule: [{ id: "sc1", label: "Paid in full", amount: 2900, due: "2026-11-06" }],
    receipts: { e8: { card: "4417", receiptNo: "HD-0412-7790", items: "Birch plywood, hinges, stain" } },
  },
};

const canOwnerSee = (ctx: OwnerCtx | AccessCtx, p: Pick<DemoProject, "tenantId">) =>
  ctx.role === "owner" && !!ctx.tenantId && ctx.tenantId === p.tenantId;

/** The sample project as the current application stores it. The contract is a turnkey price, so materials start
 *  "included" — the totals then equal the contract shown on the project card. */
export function toStatement(p: DemoProject): Statement {
  const s = SAMPLE[p.id] || {};
  const crew: CrewMember[] = p.workerIds.map(id => workers.find(w => w.id === id)).filter((w): w is NonNullable<typeof w> => !!w)
    .map(w => ({ id: w.id, name: w.name, rate: w.rate }));
  const receipts: Receipt[] = p.expenses.filter(e => e.category === "Materials").map(e => {
    const r = s.receipts?.[e.id];
    // who paid: the application's own rule (business card → "biz"; a helper's own card → the helper; unknown → "")
    const paidBy = payerFor(r?.card, r?.by, BUSINESS_CARDS);
    return { id: e.id, date: e.date, store: e.vendor, items: r?.items || "", amount: e.amount, receiptNo: r?.receiptNo, card: r?.card, by: r?.by, paidBy, codes: r?.codes, full: r?.full };
  });
  return {
    id: p.id, clientId: p.clientId, client: clientById(p.clientId)?.name || "", project: p.title,
    labor: [{ id: "l1", description: "Agreed work (per estimate)", amount: p.contract }],
    receipts, payments: p.payments.map(x => ({ id: x.id, date: x.date, amount: x.amount, method: x.method })),
    notes: "", updatedAt: "2026-12-10T12:00:00Z",
    matMode: "included", matPlan: s.matPlan, schedule: s.schedule ? s.schedule.map(x => ({ ...x })) : undefined,
    dueNow: s.dueNow ? { ...s.dueNow } : undefined, crew,
    decisions: s.decisions ? s.decisions.map(d => ({ ...d, history: d.history?.map(h => ({ ...h })) })) : undefined,
  };
}

/** Owner only, same company only. */
export function getProjectMoney(ctx: OwnerCtx | AccessCtx, projectId: string): Statement | null {
  const p = projects.find(x => x.id === projectId);
  return p && canOwnerSee(ctx, p) ? toStatement(p) : null;
}

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Copy of scheduleStatus() from components/PaymentSchedule.tsx: the client's payments close the stages in order.
 *  `today` is a parameter so the preview can use its sample date; the application passes the real date. */
export function scheduleStatus(st: Statement, today = new Date().toLocaleDateString("sv-SE")) {
  const paid = statementTotals(st).paid;
  let left = paid;
  return (st.schedule || []).map(s => {
    const got = Math.max(0, Math.min(left, Number(s.amount) || 0)); left = r2(left - got);
    const done = got >= (Number(s.amount) || 0) - 0.009;
    const due = normDate(s.due || "");
    return { ...s, got: r2(got), done, overdue: !done && !!due && due < today };
  });
}

/** Copy of the figures components/MaterialsCompare.tsx shows: plan, spent, difference, percent used. */
export function materialsView(st: Statement) {
  const t = statementTotals(st);
  const plan = t.fixed ? t.matPlan : (Number(st.matPlan) || 0);
  const spent = t.receipts, diff = Math.round((spent - plan) * 100) / 100;
  const pct = plan > 0 ? Math.min(100, Math.round(spent / plan * 100)) : 100;
  return { t, plan, spent, diff, pct, over: plan > 0 && spent > plan };
}

/** The project's expenses for the card: the statement's receipts (as statementTotals counts them), the helpers'
 *  hours recorded in the statement (crewSummary's cost — e.g. hours added by voice) and the sample's other expenses,
 *  so an imported, moved or dictated entry changes the card too. */
export function projectExpenses(st: Statement, other: { amount: number }[]) {
  return r2(statementTotals(st).receipts + crewSummary(st).cost + other.reduce((a, x) => a + (Number(x.amount) || 0), 0));
}
/** The owner's projects as the finance views read them (Home, Projects, Client, Payments & Finances), rebuilt from
 *  the visit's statements: payments, receipts (as statementTotals counts them: a deposit is not an expense, a return
 *  is negative), recorded helper hours at the helper's rate, plus the sample's other expenses; the contract is the
 *  statement's total. At the start it equals the sample exactly, so nothing changes until the owner changes something. */
export function liveProjects(all: Record<string, Statement>): DemoProject[] {
  return projects.map(p => {
    const st = all[p.id];
    if (!st) return p;
    const crew = st.crew || [];
    const mats = st.receipts.filter(r => r.kind !== "deposit").map(r => ({ id: r.id, date: normDate(r.date) || r.date, amount: recAmt(r), category: "Materials" as const, vendor: r.store }));
    const labor = (st.workLog || []).map(w => { const c = crew.find(x => x.id === w.workerId); return c && !c.self ? { id: w.id, date: normDate(w.date) || w.date, amount: r2((Number(w.hours) || 0) * (Number(c.rate) || 0) + (Number(w.amount) || 0)), category: "Labor" as const, vendor: c.name } : null; })
      .filter((x): x is NonNullable<typeof x> => !!x);
    const notes = new Map(p.payments.map(x => [x.id, x.note]));
    const payments = st.payments.map(x => ({ id: x.id, date: normDate(x.date) || x.date, amount: x.amount, method: x.method as DemoProject["payments"][number]["method"], note: notes.get(x.id) || "" }));
    return { ...p, contract: statementTotals(st).total, payments, expenses: [...mats, ...labor, ...p.expenses.filter(e => e.category !== "Materials")] };
  });
}

/** A helper's totals for the owner's Team section: the sample shifts (workerTotals) plus the hours and payouts the visit recorded
 *  in any project of the company (by voice, in the preview), at the helper's rate. Recorded hours are not paid yet, so
 *  they add to what is owed. Owner-only: the helper's own portal is built on the server from the sample. */
export function liveWorkerTotals(all: Record<string, Statement>, workerId: string) {
  const base = workerTotals(workerId), w = workers.find(x => x.id === workerId);
  const entries = Object.values(all).flatMap(s => (s.workLog || []).filter(e => e.workerId === workerId).map(e => ({ ...e, projectId: s.id })));
  const hours = r2(entries.reduce((a, e) => a + (Number(e.hours) || 0), 0));
  const week = r2(entries.filter(e => (normDate(e.date) || e.date) >= "2026-12-07").reduce((a, e) => a + (Number(e.hours) || 0), 0));
  const accrued = r2(entries.reduce((a, e) => a + (Number(e.hours) || 0) * (w?.rate || 0) + (Number(e.amount) || 0), 0));
  // payouts recorded during the visit (Team › Calendar) are paid money: they lower what is owed
  const paidNow = r2(Object.values(all).flatMap(s => (s.payouts || []).filter(x => x.workerId === workerId)).reduce((a, x) => a + (Number(x.amount) || 0), 0));
  return { ...base, hours: r2(base.hours + hours), week: r2(base.week + week), month: r2(base.month + hours), accrued: r2(base.accrued + accrued), paid: r2(base.paid + paidNow), owed: r2(base.owed + accrued - paidNow), logged: entries };
}

/** Hours recorded in the statement (by voice, in the preview), per entry with the person's name. */
export function loggedHours(st: Statement) {
  const crew = st.crew || [];
  const rows = (st.workLog || []).map(w => ({ id: w.id, date: w.date, hours: Number(w.hours) || 0, name: crew.find(c => c.id === w.workerId)?.name || "" }));
  return { rows, hours: r2(rows.reduce((a, x) => a + x.hours, 0)) };
}

/** Everything the project's money screens show, from the application's functions. */
export function moneySummary(st: Statement, today: string) {
  const t = statementTotals(st);
  const due = dueNowOf(st, t);
  const stages = scheduleStatus(st, today);
  const next = stages.find(x => !x.done) || null;
  const scheduled = r2((st.schedule || []).reduce((a, x) => a + (Number(x.amount) || 0), 0));
  const reimburse = crewSummary(st).rows.filter(r => r.reimb > 0).map(r => ({ name: r.name, amount: r.reimb }));
  const toClarify = st.receipts.filter(r => r.paidBy === "");
  return { t, due, stages, next, scheduled, reimburse, toClarify };
}

/** The payment amount the field's text stands for: a positive number, rounded to the cent, or null (empty, "0",
 *  "abc", "1.2.3") — then the form cannot be saved. */
export function paymentDraft(text: string): number | null {
  const n = parseDraft(text), c = n === null ? 0 : r2(n);
  return c > 0 ? c : null;
}

/** The payment date the field's text stands for (YYYY-MM-DD), or null when it is empty or not a real date (a cleared
 *  field, 2026-02-31) — then the form cannot be saved. */
export function paymentDate(text: string): string | null {
  const iso = normDate(text);
  if (!iso) return null;
  const d = new Date(iso + "T12:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

/** New in 2.0: the same amount on the same day is treated as a possible duplicate and needs a second confirmation. */
export function findDuplicatePayment(st: Statement, p: { date: string; amount: number }) {
  const d = normDate(p.date), a = r2(p.amount);
  return st.payments.find(x => normDate(x.date) === d && r2(x.amount) === a) || null;
}

export type MatMode = "receipts" | "estimate" | "included";
/** Switching how materials are billed changes only matMode / matPlan, as in the current application. */
export function withMatMode(st: Statement, m: MatMode): Statement {
  return m === "estimate" ? { ...st, matMode: "estimate", matPlan: Number(st.matPlan) || 0 } : { ...st, matMode: m };
}
