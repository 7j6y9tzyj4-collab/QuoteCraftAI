// QuoteMaister 2.0 — builds what each portal may render. Runs on the SERVER side of the page only
// (imported by the portal layouts, which are Server Components): the owner data in ./demo never reaches the
// Worker or Client JavaScript, only the DTOs returned here do.
// tests/unit/v2_isolation.test.mjs checks that no Worker/Client component imports ./demo, ./demo2 or this file.
import { DEMO_TENANT, projects, today } from "./demo";
import { ME, activeShift, portal, portalDocs, portalPhotos, shifts, workerActivity, workerById, workerReceipts, workerTasks, workerTotals } from "./demo2";
import { portalEstimates } from "./demoEstimate";
import { shopItems } from "./shopDemo";
import { canClientSeeEstimate, toClientProject, toWorkerProject, toWorkerShopLists, type AccessCtx, type ClientDocDTO, type ClientEstimateChoiceDTO, type ClientPortalData, type SourceEstimate, type WorkerPortalData, type WorkerProjectDTO } from "./dto";
import { computeCalcLine, computeCalcTotals } from "../calcEngine";
import { inTier, tierSummary, type Tiers } from "../tiers";
import type { CalcItem } from "../calcTypes";

// Demo sessions. In the real app these come from the verified worker link / client link, never from the page.
export const DEMO_WORKER_CTX: AccessCtx = { role: "worker", tenantId: DEMO_TENANT, workerId: ME };
export const DEMO_CLIENT_CTX: AccessCtx = { role: "client", tenantId: DEMO_TENANT, clientId: portal.clientId };

export function getWorkerPortalData(ctx: AccessCtx): WorkerPortalData | null {
  if (ctx.role !== "worker") return null;
  const me = workerById(ctx.workerId);
  // the worker must exist AND belong to the tenant of the session; otherwise nothing at all is returned
  if (!me || !ctx.tenantId || me.tenantId !== ctx.tenantId) return null;
  const jobs = projects
    .filter(p => p.status !== "completed")
    .map(p => toWorkerProject(ctx, p, { todayTime: today.jobs.find(j => j.projectId === p.id)?.time ?? null, tasks: workerTasks[p.id] }))
    .filter((x): x is WorkerProjectDTO => x !== null);
  // titles only for projects this worker is assigned to (completed ones included, for the hours history)
  const title = (id: string) => { const p = projects.find(x => x.id === id); return p && toWorkerProject(ctx, p) ? p.title : ""; };
  const tot = workerTotals(ctx.workerId);
  // every collection below is scoped to this worker: shifts, receipts, activity and the running shift
  const act = activeShift.workerId === ctx.workerId ? jobs.find(j => j.id === activeShift.projectId) : undefined;
  return {
    company: { name: portal.company.name, phone: portal.company.phone, contactFirstName: portal.company.person.split(" ")[0] || "" },
    me: { id: me.id, name: me.name, role: me.role },
    totals: { week: tot.week, month: tot.month, owed: tot.owed },
    activeShift: act ? { projectId: act.id, projectTitle: act.title, address: act.address, city: act.city, startedAt: activeShift.startedAt, startedMinutesAgo: activeShift.startedMinutesAgo, gps: activeShift.gps } : null,
    jobs,
    shifts: shifts.filter(s => s.workerId === ctx.workerId).map(s => ({ id: s.id, date: s.date, start: s.start, end: s.end, hours: s.hours, gps: s.gps, status: s.status, projectTitle: title(s.projectId) })),
    receipts: workerReceipts.filter(r => r.workerId === ctx.workerId).map(r => ({ id: r.id, date: r.date, vendor: r.vendor, amount: r.amount, status: r.status, projectTitle: title(r.projectId) })),
    activity: workerActivity.filter(a => a.workerId === ctx.workerId).map(a => ({ id: a.id, date: a.date, text: a.text, detail: a.detail, status: a.status })),
    // shopping lists: the jobs above are already limited to this helper's projects; office fields are not copied
    shopping: toWorkerShopLists(ctx, jobs, shopItems),
  };
}

function docLines(d: (typeof portalDocs)[number]): ClientDocDTO["lines"] {
  if (d.kind === "change") return [{ name: "Move outlet to vanity wall", amount: 320 }, { name: "Niche LED light, wiring", amount: 160 }];
  if (d.kind === "invoice" || d.kind === "receipt") return [{ name: d.title, amount: d.amount }];
  const a = Math.round(d.amount * 0.08), b = Math.round(d.amount * 0.17), c = Math.round(d.amount * 0.45);
  return [{ name: "Demolition & haul-away", amount: a }, { name: "Plumbing rough-in", amount: b }, { name: "Waterproofing & tile", amount: c }, { name: "Fixtures, glass, finish", amount: d.amount - a - b - c }];
}

// ---- Client estimate with a choice ----
// Built on the server from the contractor's estimate by the application's own functions (lib/tiers.ts,
// lib/calcEngine.ts), imported unchanged, into the same figures the current application stores for its client link
// (lib/sharedQuote.ts `buildQuoteSnapshot`): each option's lines and total, every optional item's price, the deposit.
// tests/unit/v2_client_estimate.test.mjs compares the result with that function. The work is linear: one summary per
// option and one price per line — whatever the number of optional items. With real data the source will be the
// stored snapshot itself, mapped field by field.
const toCents2 = (n: number) => Math.round(n * 100) / 100;          // amounts leave as dollars with cents
/** The identity of a work for the "no duplicate optional item" rule: its name without case, spacing or punctuation. */
export function workKey(name: string): string {
  return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function toClientEstimateChoice(ctx: AccessCtx, src: SourceEstimate): ClientEstimateChoiceDTO | null {
  // 1. access: the estimate must belong to this company AND to this client; otherwise nothing at all
  if (!canClientSeeEstimate(ctx, src)) return null;
  const loc = src.locationMultiplier, fin = src.includeFinish;
  const amount = (l: CalcItem) => toCents2(computeCalcLine(l, loc, fin).lineTotal);
  const line = (l: CalcItem) => ({ name: l.name, amount: amount(l) });
  // 2. every optional item the contractor offered, with one price each and an id of the client's own (not the internal
  //    line id). The price is the item's own line total, as in the current application's client link.
  const optional = src.items.filter(l => l.optional);
  const addOns = optional.map((l, k) => ({ id: "a" + (k + 1), name: l.name, amount: amount(l) }));
  // 2b. an optional item is never offered on top of an option that already includes the same work (same name, ignoring
  //     case, spacing and punctuation), and the same work is offered once even if the contractor listed it twice.
  //     Prices are untouched: an item is either offered at its own price or not offered at all.
  const offeredIn = (base: CalcItem[], inOption: (k: number) => boolean) => {
    const seen = new Set(base.map(b => workKey(b.name)).filter(Boolean));
    return addOns.filter((_, k) => {
      if (!inOption(k)) return false;
      const key = workKey(optional[k]!.name);
      if (!key) return true;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  let options: ClientEstimateChoiceDTO["options"];
  if (src.tiers?.enabled) {
    // 3a. Good / Better / Best: the option as the engine sees it — its own (scaled) lines, its total and its deposit.
    //     An optional item limited to some options is offered only in those.
    const tiers: Tiers = src.tiers;
    options = [0, 1, 2].map(i => {
      const s = tierSummary(src.items, tiers, i, { loc, includeFinish: fin, depositPct: src.depositPct });
      const base = s.items.filter(l => !l.optional);
      return { name: tiers.names[i]!, lines: base.map(line), addOns: offeredIn(base, k => inTier(optional[k]!, i)), total: s.total, deposit: s.deposit };
    });
  } else {
    // 3b. no options: the whole estimate, summed by the engine; the deposit is the estimate's percentage of the total
    const tot = computeCalcTotals(src.items, loc, fin);
    const base = src.items.filter(l => !l.optional);
    options = [{ name: "", lines: base.map(line), addOns: offeredIn(base, () => true), total: toCents2(tot.lineTotal), deposit: toCents2(tot.lineTotal * src.depositPct / 100) }];
  }
  const totals = options.map(o => o.total);
  return {
    options, range: { low: Math.min(...totals), high: Math.max(...totals) }, depositPct: src.depositPct,
    payTo: src.payTo ? { method: src.payTo.method, name: src.payTo.name, to: src.payTo.to } : null,
  };
}

export function getClientPortalData(ctx: AccessCtx): ClientPortalData | null {
  if (ctx.role !== "client") return null;
  const src = projects.find(p => p.id === portal.projectId);
  const project = src ? toClientProject(ctx, src) : null;
  if (!project) return null;
  return {
    company: { ...portal.company },
    greetingName: portal.greetingName,
    project,
    docs: portalDocs.map(d => {
      // an estimate with a choice: looked up by document AND by the access check, so another client's or another
      // company's estimate with the same document id is never attached
      const src = d.kind === "estimate" ? portalEstimates.find(e => e.docId === d.id && canClientSeeEstimate(ctx, e)) : undefined;
      const choice = src ? toClientEstimateChoice(ctx, src) : null;
      return { id: d.id, kind: d.kind, title: d.title, date: d.date, amount: choice ? choice.range.low : d.amount, state: d.state, lines: choice ? choice.options[0]!.lines : docLines(d), choice };
    }),
    photos: portalPhotos.map(p => ({ stage: p.stage, label: p.label, count: p.count, hue: p.hue })),
  };
}
