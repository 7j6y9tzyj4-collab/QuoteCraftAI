// QuoteMaister 2.0 — builds what each portal may render. Runs on the SERVER side of the page only
// (imported by the portal layouts, which are Server Components): the owner data in ./demo never reaches the
// Worker or Client JavaScript, only the DTOs returned here do.
// tests/unit/v2_isolation.test.mjs checks that no Worker/Client component imports ./demo, ./demo2 or this file.
import { DEMO_TENANT, projects, today } from "./demo";
import { ME, activeShift, portal, portalDocs, portalPhotos, shifts, workerActivity, workerById, workerReceipts, workerTasks, workerTotals } from "./demo2";
import { portalEstimates } from "./demoEstimate";
import { MAX_ADDONS, canClientSeeEstimate, choiceKey, toClientProject, toWorkerProject, type AccessCtx, type ClientDocDTO, type ClientEstimateChoiceDTO, type ClientPortalData, type SourceEstimate, type WorkerPortalData, type WorkerProjectDTO } from "./dto";
import { computeCalcLine } from "../calcEngine";
import { tierSummary, type Tiers } from "../tiers";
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
// lib/calcEngine.ts), imported unchanged. The result holds names and final amounts only.
const toCents2 = (n: number) => Math.round(n * 100) / 100;          // amounts leave as dollars with cents
const subsets = <T,>(xs: T[]): T[][] => xs.reduce<T[][]>((acc, x) => [...acc, ...acc.map(s => [...s, x])], [[]]);
export function toClientEstimateChoice(ctx: AccessCtx, src: SourceEstimate): ClientEstimateChoiceDTO | null {
  // 1. access: the estimate must belong to this company AND to this client; otherwise nothing at all
  if (!canClientSeeEstimate(ctx, src)) return null;
  const withOptions = !!src.tiers?.enabled;
  const tiers: Tiers = withOptions ? src.tiers! : { enabled: false, names: ["", "", ""], mult: [1, 1, 1] };
  const items: CalcItem[] = withOptions ? src.items : src.items.map(l => ({ ...l, tiers: undefined }));
  const opts = { loc: src.locationMultiplier, includeFinish: src.includeFinish, depositPct: src.depositPct };
  const offered = items.filter(l => l.optional).slice(0, MAX_ADDONS);
  const addOnId = new Map(offered.map((l, k) => [l.id, "a" + (k + 1)]));      // ids of the client's own, not internal line ids
  const amount = (l: CalcItem) => toCents2(computeCalcLine(l, src.locationMultiplier, src.includeFinish).lineTotal);
  const options: ClientEstimateChoiceDTO["options"] = [];
  const totals: ClientEstimateChoiceDTO["totals"] = {};
  for (const i of withOptions ? [0, 1, 2] : [0]) {
    // 2. what the option contains: the option's own (scaled) lines, priced by the engine
    const own = tierSummary(items, tiers, i, opts).items;
    options.push({
      name: withOptions ? tiers.names[i] : "",
      lines: own.filter(l => !l.optional).map(l => ({ name: l.name, amount: amount(l) })),
      addOns: own.filter(l => addOnId.has(l.id)).map(l => ({ id: addOnId.get(l.id)!, name: l.name, amount: amount(l) })),
    });
    // 3. final price and deposit for every allowed choice: a chosen optional line becomes a normal line and the
    //    whole estimate is summed again by tierSummary — no arithmetic of the preview's own
    for (const chosen of subsets(offered.map(l => l.id))) {
      const s = tierSummary(items.map(l => (chosen.includes(l.id) ? { ...l, optional: false } : l)), tiers, i, opts);
      totals[choiceKey(i, chosen.map(id => addOnId.get(id)!))] = { total: s.total, deposit: s.deposit };
    }
  }
  return { options, totals, depositPct: src.depositPct, payTo: src.payTo ? { method: src.payTo.method, name: src.payTo.name, to: src.payTo.to } : null };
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
      const first = choice ? choice.totals[choiceKey(0, [])] : undefined;
      return { id: d.id, kind: d.kind, title: d.title, date: d.date, amount: choice && first ? first.total : d.amount, state: d.state, lines: choice ? choice.options[0]!.lines : docLines(d), choice };
    }),
    photos: portalPhotos.map(p => ({ stage: p.stage, label: p.label, count: p.count, hue: p.hue })),
  };
}
