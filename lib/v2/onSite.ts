// QuoteMaister 2.0 — "On site" card (inventory W15), owner-only, on sample GPS data.
// In the current application the iPhone app notices arrival and departure through geofences and passes them to the
// page (components/OnSiteCard.tsx); the preview does not touch that code, the geofences, background tracking or iOS
// permissions. It shows sample sessions with the same rules as the current card:
//   - a session is shown while someone is on site, or after they left if they stayed at least 20 minutes;
//   - the suggested hours are the time on site rounded to a quarter hour, at least 0.25 h;
//   - the owner may change the hours (quarter steps) before recording them.
// Recording goes through hoursCalendar.addHours, so the calendar, Team, pay and the project's figures agree.
import { normDate } from "../receiptBatch";
import { projectById, today } from "./demo";
import { workers } from "./demo2";
import { OWNER_SELF, addHours, calendarEntries, duplicateHours } from "./hoursCalendar";
import type { GpsState } from "./labels";
import type { Projects } from "./moneyStore";

export type Session = { id: string; who: string; projectId: string; first: string; out: string | null; gps: GpsState };
/** The preview's clock: the sample day at 1:10 PM (the sample data is fixed in time). */
export const DEMO_NOW = `${today.date}T13:10:00`;
export const SESSIONS: Session[] = [
  { id: "os1", who: OWNER_SELF.id, projectId: "p-kitchen", first: `${today.date}T08:02:00`, out: `${today.date}T11:41:00`, gps: "verified" },
  { id: "os2", who: "w-mark", projectId: "p-kitchen", first: `${today.date}T07:58:00`, out: null, gps: "verified" },
  { id: "os3", who: OWNER_SELF.id, projectId: "p-master", first: `${today.date}T12:20:00`, out: null, gps: "unverified" },
  { id: "os4", who: OWNER_SELF.id, projectId: "p-stairs", first: `${today.date}T07:15:00`, out: `${today.date}T07:29:00`, gps: "verified" },
];

const ms = (iso: string) => new Date(iso).getTime();
/** The current card's rule: quarter hours, at least 0.25. */
export const suggestedHours = (spanMs: number) => Math.max(0.25, Math.round(spanMs / 3600000 * 4) / 4);
/** The current card's rule for an edited value: rounded to a quarter; 0 or less is not recorded. The preview adds the
 *  current input's own limit (16 h) as a check. */
export function editedHours(text: string): number | null {
  const n = Number(String(text).trim().replace(",", "."));
  if (!Number.isFinite(n) || String(text).trim() === "") return null;
  const h = Math.round(n * 4) / 4;
  return h > 0 && h <= 16 ? h : null;
}
export const nameOf = (who: string) => (who === OWNER_SELF.id ? OWNER_SELF.name : workers.find(w => w.id === who)?.name || "");

export type SessionView = Session & { here: boolean; minutes: number; hours: number; date: string; title: string; name: string };
/** Sessions to show now, newest first and people on site first (the current card's order); logged ones are gone. */
export function visibleSessions(sessions: Session[], now: string, logged: ReadonlySet<string>): SessionView[] {
  const n = ms(now);
  return sessions
    .filter(s => !logged.has(s.id))
    .filter(s => !s.out || ms(s.out) - ms(s.first) >= 20 * 60000)
    .map(s => {
      const end = s.out ? ms(s.out) : n, span = Math.max(0, end - ms(s.first));
      return { ...s, here: !s.out, minutes: Math.round(span / 60000), hours: suggestedHours(span), date: normDate(s.first.slice(0, 10)), title: projectById(s.projectId)?.title || "", name: nameOf(s.who) };
    })
    .sort((a, b) => Number(b.here) - Number(a.here) || ms(b.first) - ms(a.first));
}

/** Records a session's hours (after the owner confirmed). Refused when the session was already recorded; a possible
 *  duplicate (same person, day, project and hours already in the calendar) is reported so the screen can ask again. */
export function recordSession(all: Projects, s: Session, hours: number, logged: ReadonlySet<string>, confirmDuplicate = false):
  { list: Projects; status: "ok" } | { status: "already" | "invalid" | "duplicate" } {
  if (logged.has(s.id)) return { status: "already" };
  const day = normDate(s.first.slice(0, 10));
  if (!(hours > 0) || hours > 16) return { status: "invalid" };
  if (!confirmDuplicate && duplicateHours(calendarEntries(all), s.projectId, s.who, day, hours)) return { status: "duplicate" };
  const next = addHours(all, s.projectId, s.who, day, hours, "site");
  return next ? { list: next, status: "ok" } : { status: "invalid" };
}

// ---------- which sessions were recorded in this visit ----------
let logged = new Set<string>();
const subs = new Set<() => void>();
export const onSiteStore = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  version: () => logged,
  /** marks a session recorded (or hidden); returns false if it already was */
  mark(id: string) { if (logged.has(id)) return false; logged = new Set(logged).add(id); subs.forEach(f => f()); return true; },
  reset() { logged = new Set(); },
};
