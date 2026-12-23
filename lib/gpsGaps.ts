// PR 2 (22.12.2026): breaks between visits and the active GPS project at an address.
// Pure rules first (tested in tests/unit/gps_gaps.test.mjs), then the small database glue they need.
// Rounding of credited time is the existing one (a quarter hour, at least 0.25 h for a counted break) — not changed here.
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {decideFor} from "@/lib/gpsPick";

export const REJOIN_MIN = 20;          // a break shorter than this is the same shift (unchanged rule)
export const MAX_GAP_MIN = 6 * 60;     // a longer absence is not a break (unchanged rule)
const MIN = 60_000;

export type Span = { start: number; end: number | null };
const day = (t: number) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "America/Chicago" });

/** The break between leaving this site (prevEnd) and coming back (at), minus every moment the SAME person was on another
 *  shift (another site). The break starts after the last such shift ended: travel to the other site belongs to that visit,
 *  never to this break, so no minute is counted twice. null — no break to ask about. */
export function gapWindow(prevEnd: number, at: number, others: Span[]): { from: number; to: number } | null {
  if (!(at > prevEnd) || day(prevEnd) !== day(at)) return null;
  let from = prevEnd;
  for (const s of others) {
    if (s.start > at) continue;                                   // after the return — irrelevant
    if (s.end == null || s.end >= at) return null;                // still on another shift at the return → not a break here
    if (s.end > from) from = s.end;
  }
  const min = (at - from) / MIN;
  if (min < REJOIN_MIN || (at - prevEnd) / MIN > MAX_GAP_MIN) return null;
  return { from, to: at };
}

/** Minutes of [from, to] not covered by any other shift of the person (checked again when the break is answered:
 *  a late event may have recorded a shift inside the break after it was created). */
export function freeMinutes(from: number, to: number, others: Span[]): number {
  const cut = others.map(s => [Math.max(from, s.start), Math.min(to, s.end ?? to)] as [number, number]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let covered = 0, cur = from;
  for (const [a, b] of cut) { const s = Math.max(a, cur); if (b > s) { covered += b - s; cur = b; } }
  return Math.max(0, Math.round((to - from - covered) / MIN));
}
/** The existing rounding for a counted break (unchanged): quarter hours, at least 0.25 h. */
export const gapHours = (min: number) => (min > 0 ? Math.max(0.25, Math.round(min / 15) / 4) : 0);

// ---------- the active GPS project at an address ----------
/** A project's choices as "active for GPS at its address": ISO times when the owner chose it (history kept). */
export type Picks = Record<string, string[] | undefined>;
/** The project chosen for this address at moment t: the most recent choice not later than t among the address's projects.
 *  A late event uses the choice that was in force at ITS moment. null — no choice yet at that moment. */
export function activeAt(sids: string[], picks: Picks, t: number): string | null {
  let best: string | null = null, bestAt = -Infinity;
  for (const sid of sids) for (const x of picks[sid] || []) {
    const a = Date.parse(x);
    if (Number.isFinite(a) && a <= t && a > bestAt) { best = sid; bestAt = a; }
  }
  return best;
}
/** Other shifts of this person around a window (any site but these projects). */
export async function otherShifts(token: string, sids: string[], fromIso: string, toIso: string): Promise<Span[]> {
  const { data, error } = await supabaseAdmin.from("worker_shifts").select("sid,start_at,end_at").eq("token", token).lte("start_at", toIso).order("start_at", { ascending: false }).limit(50);
  if (error) throw error;
  return ((data || []) as { sid: string; start_at: string; end_at: string | null }[])
    .filter(s => !sids.includes(s.sid) && (s.end_at == null || s.end_at >= fromIso))
    .map(s => ({ start: Date.parse(s.start_at), end: s.end_at ? Date.parse(s.end_at) : null }));
}

/** The owner's "count travel between visits automatically" setting (geo_settings.owner_travel).
 *  Fails SAFE: no column yet (migration not applied) or a read error → off. */
export async function ownerTravelOn(userId: string): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin.from("geo_settings").select("owner_travel,person,domain").eq("user_id", userId);
    if (error) return false;
    return ((data || []) as { owner_travel?: unknown; person?: unknown; domain?: unknown }[]).some(r => r.domain === "renovation" && (r.person == null || r.person === "") && r.owner_travel === true);
  } catch { return false; }
}

const tmz = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" });
type Gap = { id: string; token: string; user_id: string; sid: string; worker: string | null; from_at: string; to_at: string; answer: string | null };
export type GapResult = { ok: true; ignored?: true; hours?: number; applied?: true } | { ok: false; error: string };

/** Answer a break once. Everything is READ and decided first (project, free minutes): a read error writes nothing. Then the
 *  answer and its hours are written together by answer_gap() — one database transaction. While that function is not in the
 *  database (supabase/proposed/20261222_gps_gaps.sql is not applied) the previous way is used: compare-and-set on the
 *  answer, then the hours, undone if they fail. A double tap or a repeated request never writes hours twice (payload.gap). */
export async function answerGap(o: { token: string; gapId: string; count: boolean; why?: string; by: "helper" | "owner" | "auto"; from?: string | null }): Promise<GapResult & { gap?: Gap }> {
  const value = o.count ? "count" : "skip", from = o.from ?? null;
  try {
    const { data: row, error } = await supabaseAdmin.from("worker_gaps").select("*").eq("id", o.gapId).eq("token", o.token).maybeSingle();
    if (error) throw error;
    const g = row as Gap | null;
    if (!g || (g.answer ?? null) !== from) return { ok: true, ignored: true };
    const mine = await gapEntries(g);
    const entry = o.count && !mine.length ? await gapEntry(g, o) : null;
    const hours = mine.length ? Number(mine[0].payload?.hours) || 0 : entry ? entry.payload.hours : 0;
    const { data: won, error: re } = await supabaseAdmin.rpc("answer_gap", { p_gap: g.id, p_token: g.token, p_from: from, p_to: value, p_sid: entry?.sid ?? null, p_inbox: entry?.payload ?? null });
    if (re && !noSuchFunction(re)) throw re;   // the transaction was rolled back: the same answer can be sent again
    if (re) { if (!(await answerInSteps(g, from, value, entry, mine))) return { ok: true, ignored: true }; }
    else if (won !== true) return { ok: true, ignored: true };
    if (o.count) return { ok: true, gap: g, hours };
    // hours already added to the project stay (the owner fixes them there)
    return { ok: true, gap: g, ...(mine.some(e => e.applied_at) ? { applied: true as const } : {}) };
  } catch { return { ok: false, error: "not saved" }; }
}
/** the function is not in the database: 42883 from Postgres, PGRST202 from the API's schema cache */
const noSuchFunction = (e: { code?: string }) => e.code === "42883" || e.code === "PGRST202";
type Entry = { sid: string; payload: { hours: number } & Record<string, unknown> };
/** The hours entry of a counted break (null = nothing to add). Reads only. */
async function gapEntry(g: Gap, o: { by: "helper" | "owner" | "auto"; why?: string }): Promise<Entry | null> {
  const { data: link, error: le } = await supabaseAdmin.from("worker_links").select("self,worker,projects").eq("token", g.token).maybeSingle();
  if (le) throw le;
  const l = (link || {}) as { self?: boolean; worker?: string; projects?: unknown };
  // the SAME project rule as the shift's close (lib/gpsPick.ts): several projects and no choice → the hours wait (pick)
  const dec = await decideFor({ userId: g.user_id, worker: l.self ? null : String(l.worker || g.worker || ""), sid: g.sid, t: Date.parse(g.from_at),
    allowed: l.self ? null : Array.isArray(l.projects) ? (l.projects as unknown[]).map(String) : null });
  const hours = gapHours(freeMinutes(Date.parse(g.from_at), Date.parse(g.to_at), await otherShifts(g.token, dec.pick || [dec.sid], g.from_at, g.to_at)));
  if (hours <= 0) return null;
  const date = new Date(g.from_at).toLocaleDateString("sv-SE", { timeZone: "America/Chicago" });
  const note = `🛒 Поза об'єктом ${tmz(g.from_at)}–${tmz(g.to_at)}${o.by === "auto" ? " · робоча поїздка (авто)" : o.by === "owner" ? " · зараховано власником" : o.why ? ` · ${o.why}` : " · за матеріалом / по роботі"}`;
  return { sid: dec.sid, payload: { ...(l.self ? { self: true } : {}), ...(dec.pick ? { pick: dec.pick } : {}), date, hours, note, gap: g.id } };
}
/** Without the database function: claim the answer, then write the hours; undo the claim on an error. false = someone was first. */
async function answerInSteps(g: Gap, from: string | null, value: string, entry: Entry | null, mine: { id: string; applied_at: string | null }[]): Promise<boolean> {
  const q = supabaseAdmin.from("worker_gaps").update({ answer: value }).eq("id", g.id).eq("token", g.token);
  const { data: won, error } = await (from == null ? q.is("answer", null) : q.eq("answer", from)).select("*");
  if (error) throw error;
  if (!(won || []).length) return false;
  try {
    if (value === "skip") for (const e of mine) {
      if (e.applied_at) continue;
      const { error: de } = await supabaseAdmin.from("worker_inbox").delete().eq("id", e.id).is("applied_at", null);
      if (de) throw de;
    }
    if (entry) {
      const { error: ie } = await supabaseAdmin.from("worker_inbox").insert({ token: g.token, user_id: g.user_id, worker: g.worker, sid: entry.sid, kind: "hours", payload: entry.payload });
      if (ie) throw ie;
    }
    return true;
  } catch (e) {
    try { await supabaseAdmin.from("worker_gaps").update({ answer: from }).eq("id", g.id).eq("answer", value); } catch { /* the review shows it */ }
    throw e;
  }
}
async function gapEntries(g: Gap): Promise<{ id: string; applied_at: string | null; payload: { gap?: string; hours?: number } | null }[]> {
  const { data, error } = await supabaseAdmin.from("worker_inbox").select("id,applied_at,payload,kind").eq("token", g.token).eq("kind", "hours").gte("created_at", new Date(Date.parse(g.from_at) - 864e5).toISOString()).limit(500);
  if (error) throw error;
  return ((data || []) as { id: string; applied_at: string | null; payload: { gap?: string; hours?: number } | null }[]).filter(r => r.payload?.gap === g.id);
}
