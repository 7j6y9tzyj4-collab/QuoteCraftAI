// QuoteMaister 2.0 — hours calendar (inventory W13), owner-only, sample data plus what the visit recorded.
// The current application's calendar (components/HoursCalendar.tsx) lists every work-log entry by day, sums hours and
// cost per person (cost = hours × rate; the owner's own hours cost nothing), and records hours and payouts into the
// project's statement. The preview does the same over the sample GPS shifts and the visit's statements, so a day's
// hours, the Team section, the project's labor cost and the finance views always show the same numbers.
import type { Payout, WorkEntry } from "../statement";
import { normDate } from "../receiptBatch";
import { projects, today } from "./demo";
import { payouts as samplePayouts, shifts, workers } from "./demo2";
import type { Projects } from "./moneyStore";
import { L } from "./i18n";

export type CalEntry =
  | { kind: "shift"; id: string; date: string; workerId: string; projectId: string; hours: number; status: string; gps: string }
  | { kind: "logged"; id: string; date: string; workerId: string; projectId: string; hours: number }
  | { kind: "payout"; id: string; date: string; workerId: string; projectId?: string; amount: number; method?: string }
  | { kind: "job"; id: string; date: string; projectId: string; title: string; time?: string };

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
/** The owner himself, as he appears in a project's crew: his own hours count, but cost nothing (self, as in the
 *  current application's crewSummary). */
export const OWNER_SELF = { id: "me", name: "Alex", rate: 0 } as const;
/** Everyone whose hours the calendar can hold: the helpers and the owner. */
export const personOf = (id: string) => (id === OWNER_SELF.id ? OWNER_SELF : workers.find(w => w.id === id) || null);
const rateOf = (workerId: string) => personOf(workerId)?.rate || 0;

/** Every entry of the company's calendar for this visit. */
export function calendarEntries(all: Projects): CalEntry[] {
  const out: CalEntry[] = [];
  for (const s of shifts) out.push({ kind: "shift", id: s.id, date: s.date, workerId: s.workerId, projectId: s.projectId, hours: s.hours, status: s.status, gps: s.gps });
  for (const st of Object.values(all)) {
    for (const w of st.workLog || []) out.push({ kind: "logged", id: w.id, date: normDate(w.date) || w.date, workerId: w.workerId, projectId: st.id, hours: Number(w.hours) || 0 });
    for (const p of st.payouts || []) out.push({ kind: "payout", id: p.id, date: normDate(p.date) || p.date, workerId: p.workerId, projectId: st.id, amount: Number(p.amount) || 0, method: p.method });
  }
  for (const p of samplePayouts) out.push({ kind: "payout", id: p.id, date: p.date, workerId: p.workerId, amount: p.amount, method: p.method });
  // planned jobs: today's schedule and the start of upcoming projects (in the app: Google Calendar)
  for (const j of today.jobs) out.push({ kind: "job", id: j.id, date: today.date, projectId: j.projectId, title: j.what, time: j.time });
  for (const p of projects.filter(x => x.status === "upcoming")) out.push({ kind: "job", id: "start-" + p.id, date: p.start, projectId: p.id, title: p.title });
  return out;
}

/** Totals for a set of days, per person and together — the current calendar's rule. */
export function periodTotals(entries: CalEntry[], days: string[], workerId = "") {
  const set = new Set(days);
  const inP = entries.filter(e => set.has(e.date) && (!workerId || ("workerId" in e && e.workerId === workerId)));
  const people = new Map<string, { hours: number; cost: number; paid: number }>();
  for (const e of inP) {
    if (e.kind === "job") continue;
    const cur = people.get(e.workerId) || { hours: 0, cost: 0, paid: 0 };
    if (e.kind === "payout") cur.paid = r2(cur.paid + e.amount);
    else { cur.hours = r2(cur.hours + e.hours); cur.cost = r2(cur.cost + e.hours * rateOf(e.workerId)); }
    people.set(e.workerId, cur);
  }
  const rows = [...people.entries()].map(([id, v]) => ({ workerId: id, ...v }));
  return { rows, hours: r2(rows.reduce((a, x) => a + x.hours, 0)), cost: r2(rows.reduce((a, x) => a + x.cost, 0)), paid: r2(rows.reduce((a, x) => a + x.paid, 0)) };
}

// ---------- days ----------
const isoOf = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
const at = (iso: string) => new Date(iso + "T12:00:00Z");
export const addDays = (iso: string, n: number) => { const d = at(iso); d.setUTCDate(d.getUTCDate() + n); return isoOf(d); };
/** Monday of the week that holds this day (weeks start on Monday, as in the current calendar). */
export const mondayOf = (iso: string) => addDays(iso, -((at(iso).getUTCDay() + 6) % 7));
export const weekDays = (iso: string) => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(iso), i));
/** All days of the month of this day. */
export function monthDays(iso: string) {
  const [y, m] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return Array.from({ length: last }, (_, i) => `${y}-${String(m).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`);
}
export const addMonths = (iso: string, n: number) => { const [y, m] = iso.split("-").map(Number); const d = new Date(Date.UTC(y!, m! - 1 + n, 1, 12)); return isoOf(d); };

// ---------- recording, as the current calendar does: into the project's statement ----------
/** Hours for a helper on a day in a project. Positive hours only; a person not in the project's crew joins it with the
 *  sample rate (the current calendar adds them to the crew too). */
export function addHours(all: Projects, projectId: string, workerId: string, date: string, hours: number, source: "cal" | "site" = "cal"): Projects | null {
  const st = all[projectId], w = personOf(workerId);
  const h = r2(hours), day = normDate(date);
  if (!st || !w || !(h > 0) || h > 24 || !day) return null;
  const crew = (st.crew || []).some(c => c.id === w.id) ? st.crew : [...(st.crew || []), { id: w.id, name: w.name, rate: w.rate, ...(w.id === OWNER_SELF.id ? { self: true } : {}) }];
  const entry: WorkEntry = { id: source + "-" + crypto.randomUUID(), date: day, workerId: w.id, hours: h };
  return { ...all, [projectId]: { ...st, crew, workLog: [...(st.workLog || []), entry] } };
}
/** A payout to a helper, recorded in a project (as the current calendar does). Positive amounts only. */
export function addPayout(all: Projects, projectId: string, workerId: string, date: string, amount: number, method = "Zelle"): Projects | null {
  const st = all[projectId], w = workers.find(x => x.id === workerId), a = r2(amount), day = normDate(date);
  if (!st || !w || !(a > 0) || !day) return null;
  // the project's own summary (crewSummary) counts payouts only for people in its crew, so the helper joins it
  const crew = (st.crew || []).some(c => c.id === w.id) ? st.crew : [...(st.crew || []), { id: w.id, name: w.name, rate: w.rate }];
  const p: Payout = { id: "po-" + crypto.randomUUID(), date: day, workerId, amount: a, method };
  return { ...all, [projectId]: { ...st, crew, payouts: [...(st.payouts || []), p] } };
}

/** New in 2.0: the same hours for the same person, day and project — in the sample shifts or the visit's entries — and
 *  the same payout to the same person on the same day are possible duplicates; the screen asks for a second tap. */
export function duplicateHours(entries: CalEntry[], projectId: string, workerId: string, date: string, hours: number) {
  const day = normDate(date), h = r2(hours);
  return entries.some(e => (e.kind === "shift" || e.kind === "logged") && e.projectId === projectId && e.workerId === workerId && e.date === day && r2(e.hours) === h);
}
export function duplicatePayout(entries: CalEntry[], workerId: string, date: string, amount: number) {
  const day = normDate(date), a = r2(amount);
  return entries.some(e => e.kind === "payout" && e.workerId === workerId && e.date === day && r2(e.amount) === a);
}
/** Where a recorded work entry came from, for its label. */
export const entrySource = (id: string): "voice" | "calendar" | "site" | "other" => (id.startsWith("voice-") ? "voice" : id.startsWith("cal-") ? "calendar" : id.startsWith("site-") ? "site" : "other");
/** The label of a recorded work entry (an English key, translated by the screen). */
export const sourceLabel = (id: string) => ({ voice: L("voice log"), calendar: L("Hours calendar"), site: L("On site"), other: L("Recorded") })[entrySource(id)];
