// PR 2 (22.12.2026): breaks between visits and the active GPS project at an address.
// Pure rules first (tested in tests/unit/gps_gaps.test.mjs), then the small database glue they need.
// Rounding of credited time is the existing one (a quarter hour, at least 0.25 h for a counted break) — not changed here.
import {supabaseAdmin} from "@/lib/supabaseAdmin";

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
export type Pick = { sid: string; ambiguous: boolean };
/** Which project a GPS shift at this address goes to:
 *  one project → it; the owner's active choice at that moment → it; today's schedule → it;
 *  otherwise the hours are NOT given to any project: the shift keeps the first project only as a technical holder and is
 *  marked ambiguous — its hours wait in the inbox until the owner picks the project. */
export function choose(sids: string[], picks: Picks, at: number, todaySids: string[], ownerOrder: string[]): Pick {
  if (sids.length === 1) return { sid: sids[0], ambiguous: false };
  const a = activeAt(sids, picks, at); if (a) return { sid: a, ambiguous: false };
  const t = todaySids.find(s => sids.includes(s)); if (t) return { sid: t, ambiguous: false };
  return { sid: ownerOrder.find(s => sids.includes(s)) || [...sids].sort()[0], ambiguous: true };
}

/** gpsPicks of the owner's projects (statement field, written by the owner's app; history only grows). */
export async function readPicks(userId: string): Promise<Picks> {
  try {
    const { data } = await supabaseAdmin.from("user_statements").select("statements").eq("user_id", userId).maybeSingle();
    const out: Picks = {};
    for (const s of ((data?.statements || []) as { id?: string; gpsPicks?: unknown }[]))
      if (s?.id && Array.isArray(s.gpsPicks)) out[s.id] = (s.gpsPicks as unknown[]).filter(x => typeof x === "string") as string[];
    return out;
  } catch { return {}; }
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

/** Answer a break once. The answer is claimed with a compare-and-set (answer is null → value), so a double tap or a repeated
 *  request never writes hours twice; the hours entry is idempotent per break (payload.gap). If writing the hours fails,
 *  the claim is undone so the same answer can be sent again (no answer without its hours). A single database function
 *  would make this one transaction — see supabase/proposed/20261222_gps_gaps.sql (not applied). */
export async function answerGap(o: { token: string; gapId: string; count: boolean; why?: string; by: "helper" | "owner" | "auto"; from?: string | null }): Promise<GapResult & { gap?: Gap }> {
  const value = o.count ? "count" : "skip";
  let q = supabaseAdmin.from("worker_gaps").update({ answer: value }).eq("id", o.gapId).eq("token", o.token);
  q = o.from === undefined ? q.is("answer", null) : o.from == null ? q.is("answer", null) : q.eq("answer", o.from);
  const { data: won, error } = await q.select("*");
  if (error) return { ok: false, error: "not saved" };
  const g = ((won || []) as Gap[])[0];
  if (!g) return { ok: true, ignored: true };
  const undo = async () => { try { const u = supabaseAdmin.from("worker_gaps").update({ answer: o.from ?? null }).eq("id", g.id).eq("answer", value); await u; } catch { /* the review shows it */ } };
  try {
    const mine = await gapEntries(g);
    if (!o.count) {
      // owner turns a counted break off: an entry not yet added to the project is removed; an added one stays (the owner fixes the hours)
      let applied = false;
      for (const e of mine) {
        if (e.applied_at) { applied = true; continue; }
        const { error: de } = await supabaseAdmin.from("worker_inbox").delete().eq("id", e.id).is("applied_at", null);
        if (de) throw de;
      }
      return { ok: true, gap: g, ...(applied ? { applied: true as const } : {}) };
    }
    if (mine.length) return { ok: true, gap: g, hours: Number(mine[0].payload?.hours) || 0 };
    const sids = [g.sid];
    const min = freeMinutes(Date.parse(g.from_at), Date.parse(g.to_at), await otherShifts(g.token, sids, g.from_at, g.to_at));
    const hours = gapHours(min);
    if (hours > 0) {
      const { data: link } = await supabaseAdmin.from("worker_links").select("self").eq("token", g.token).maybeSingle();
      const date = new Date(g.from_at).toLocaleDateString("sv-SE", { timeZone: "America/Chicago" });
      const note = `🛒 Поза об'єктом ${tmz(g.from_at)}–${tmz(g.to_at)}${o.by === "auto" ? " · робоча поїздка (авто)" : o.by === "owner" ? " · зараховано власником" : o.why ? ` · ${o.why}` : " · за матеріалом / по роботі"}`;
      const { error: ie } = await supabaseAdmin.from("worker_inbox").insert({ token: g.token, user_id: g.user_id, worker: g.worker, sid: g.sid, kind: "hours",
        payload: { ...((link as { self?: boolean } | null)?.self ? { self: true } : {}), date, hours, note, gap: g.id } });
      if (ie) throw ie;
    }
    return { ok: true, gap: g, hours };
  } catch {
    await undo();
    return { ok: false, error: "not saved" };
  }
}
async function gapEntries(g: Gap): Promise<{ id: string; applied_at: string | null; payload: { gap?: string; hours?: number } | null }[]> {
  const { data, error } = await supabaseAdmin.from("worker_inbox").select("id,applied_at,payload,kind").eq("token", g.token).eq("kind", "hours").gte("created_at", new Date(Date.parse(g.from_at) - 864e5).toISOString()).limit(500);
  if (error) throw error;
  return ((data || []) as { id: string; applied_at: string | null; payload: { gap?: string; hours?: number } | null }[]).filter(r => r.payload?.gap === g.id);
}
