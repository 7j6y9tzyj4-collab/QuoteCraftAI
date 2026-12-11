// QuoteMaister 2.0 — builds what each portal may render. Runs on the SERVER side of the page only
// (imported by the portal layouts, which are Server Components): the owner data in ./demo never reaches the
// Worker or Client JavaScript, only the DTOs returned here do.
// tests/unit/v2_isolation.test.mjs checks that no Worker/Client component imports ./demo, ./demo2 or this file.
import { DEMO_TENANT, projects, today } from "./demo";
import { ME, activeShift, portal, portalDocs, portalPhotos, shifts, workerActivity, workerById, workerReceipts, workerTasks, workerTotals } from "./demo2";
import { toClientProject, toWorkerProject, type AccessCtx, type ClientDocDTO, type ClientPortalData, type WorkerPortalData, type WorkerProjectDTO } from "./dto";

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

export function getClientPortalData(ctx: AccessCtx): ClientPortalData | null {
  if (ctx.role !== "client") return null;
  const src = projects.find(p => p.id === portal.projectId);
  const project = src ? toClientProject(ctx, src) : null;
  if (!project) return null;
  return {
    company: { ...portal.company },
    greetingName: portal.greetingName,
    project,
    docs: portalDocs.map(d => ({ id: d.id, kind: d.kind, title: d.title, date: d.date, amount: d.amount, state: d.state, lines: docLines(d) })),
    photos: portalPhotos.map(p => ({ stage: p.stage, label: p.label, count: p.count, hue: p.hue })),
  };
}
