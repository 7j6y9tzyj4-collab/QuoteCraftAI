// 📍 GPS 2.0 core — pure, framework-free and business-agnostic.
// No imports on purpose: the same file is meant to be shared by QuoteMaister (renovation) and,
// later, a separate K&V Cleaning app. It knows nothing about estimates, projects or payroll —
// only people, assignments (where + when), distances, accuracy and time.
// It never receives or returns raw coordinates: the phone (new app) or the server request
// (old app, in memory only) turns a position into a distance before anything reaches here.

export type GeoDomain = "renovation" | "cleaning";
/** off — new logic fully off · shadow — runs next to the old one, diagnostics only · live — makes real decisions (needs the owner's go-ahead) */
export type GeoMode = "off" | "shadow" | "live";
export const GEO_DOMAINS: GeoDomain[] = ["renovation", "cleaning"];
export const GEO_MODES: GeoMode[] = ["off", "shadow", "live"];

export type GeoParams = {
  /** working radius R, m: inside when distance + accuracy ≤ R */ radius: number;
  /** outer edge = R + 50 m: outside when distance − accuracy > outer; also the iOS region radius of the new app */ outer: number;
  /** presence before an arrival is confirmed (anti drive-by), s */ dwellMinSec: number; dwellMaxSec: number;
  /** a position older than this (vs. the event) is not a reliable signal, ms */ freshMs: number;
  /** a position less accurate than this is not a reliable signal, m */ maxAccM: number;
  /** zones the server hands to one phone (iOS allows 20 per app, all tasks together) */ maxZones: number;
};
export const OUTER_MARGIN_M = 50;
export const RADIUS_MIN_M = 60, RADIUS_MAX_M = 300;
export const IOS_REGION_LIMIT = 20;

const BASE: Omit<GeoParams, "outer"> = { radius: 100, dwellMinSec: 180, dwellMaxSec: 300, freshMs: 120_000, maxAccM: 65, maxZones: 18 };
/** per-domain defaults; cleaning gets its own block so it can be tuned without touching renovation */
export const DOMAIN_DEFAULTS: Record<GeoDomain, Omit<GeoParams, "outer">> = {
  renovation: { ...BASE },
  cleaning: { ...BASE },
};

const num = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));
export const clampRadius = (r: unknown, fallback: number) => {
  const n = num(r);
  return Number.isFinite(n) ? Math.min(RADIUS_MAX_M, Math.max(RADIUS_MIN_M, Math.round(n))) : fallback;
};

/** parameters for a domain (+ optional per-object radius). The outer edge always follows R: outer = R + 50. */
export function paramsFor(domain: GeoDomain, over?: { radius?: unknown } | null): GeoParams {
  const d = DOMAIN_DEFAULTS[domain] || DOMAIN_DEFAULTS.renovation;
  const radius = clampRadius(over?.radius, d.radius);
  return { ...d, radius, outer: radius + OUTER_MARGIN_M, maxZones: Math.min(d.maxZones, IOS_REGION_LIMIT - 2) };
}

export const isMode = (m: unknown): m is GeoMode => typeof m === "string" && (GEO_MODES as string[]).includes(m);
export const isDomain = (d: unknown): d is GeoDomain => typeof d === "string" && (GEO_DOMAINS as string[]).includes(d);

export type ModeRow = { domain?: unknown; person?: unknown; gps_mode?: unknown };
/** Mode for one person in one domain.
 *  Order: emergency override (server env) → the person's row → the domain row → default.
 *  Default is "shadow" (test mode). Anything unreadable falls back to "off" so a broken setting never turns logic on. */
export function resolveMode(p: { rows?: ModeRow[] | null; domain: GeoDomain; person?: string | null; envOverride?: unknown; fallback?: GeoMode }): GeoMode {
  const env = typeof p.envOverride === "string" ? p.envOverride.trim().toLowerCase() : "";
  if (env === "off") return "off";                        // kill switch wins over everything
  if (env && isMode(env) && env !== "live") return env;   // a global switch can force shadow, never live
  const rows = Array.isArray(p.rows) ? p.rows : [];
  const mine = rows.filter(r => r && r.domain === p.domain);
  const person = p.person ? mine.find(r => r.person === p.person) : undefined;
  const dom = mine.find(r => r.person == null || r.person === "");
  const pick = person ?? dom;
  if (pick) return isMode(pick.gps_mode) ? pick.gps_mode : "off";
  return p.fallback ?? "shadow";
}

/** iOS region radius handed to the NEW app.
 *  While the new logic is not live, real hours are still decided by the old rules, so the default keeps the
 *  old radius (nothing about real hours can change). A larger shadow radius (R + 50) is an explicit opt-in. */
export function systemRadius(p: { mode: GeoMode; params: GeoParams; legacyRadius: number; shadowOuter?: boolean }): number {
  if (p.mode === "live") return p.params.outer;
  if (p.mode === "shadow" && p.shadowOuter) return p.params.outer;
  return p.legacyRadius;
}

// ---------- signals ----------
/** a position as distance only (no coordinates) */
export type DistFix = { dist: number; acc: number; fixAt: number | null };
export type Zone = "in" | "uncertain" | "out" | "unknown";

/** distance/accuracy from the phone — real numbers in range, or null */
export function parseDistFix(b: { dist?: unknown; acc?: unknown; fixAt?: unknown } | null | undefined): DistFix | null {
  if (!b) return null;
  const dist = num(b.dist), acc = num(b.acc);
  if (!Number.isFinite(dist) || !Number.isFinite(acc) || dist < 0 || dist > 5_000_000 || acc < 0 || acc > 1500) return null;
  const t = typeof b.fixAt === "number" ? b.fixAt : Date.parse(String(b.fixAt ?? ""));
  return { dist: Math.round(dist), acc: Math.round(acc), fixAt: Number.isFinite(t) ? t : null };
}

/** fresh (measured within freshMs of the event) and accurate enough */
export function isReliable(f: DistFix | null, at: number, prm: GeoParams): f is DistFix {
  return !!f && f.fixAt != null && Math.abs(at - f.fixAt) <= prm.freshMs && f.acc <= prm.maxAccM;
}

/** inside: dist + acc ≤ R · outside: dist − acc > R + 50 · otherwise uncertain · unreliable → unknown */
export function zoneOf(f: DistFix | null, at: number, prm: GeoParams): Zone {
  if (!isReliable(f, at, prm)) return "unknown";
  if (f.dist + f.acc <= prm.radius) return "in";
  if (f.dist - f.acc > prm.outer) return "out";
  return "uncertain";
}

export type V2Decision =
  | "arrival_candidate" | "possible_arrival" | "ignore_outside" | "arrival_unverified"
  | "departure_candidate" | "stay_inside" | "uncertain_exit" | "exit_unverified";
export type V2 = { zone: Zone; decision: V2Decision; reason: string; firstSignalAt: number | null };

/** What the NEW logic would do with one event (test mode: written to diagnostics only).
 *  - arrival needs a second, newer reliable position after the dwell time (confirmV2);
 *  - an exit is only a candidate when the phone is reliably outside R + 50 — silence never closes anything. */
export function decideV2(event: "enter" | "exit", f: DistFix | null, at: number, prm: GeoParams): V2 {
  const zone = zoneOf(f, at, prm);
  const first = zone === "unknown" ? null : f!.fixAt;
  if (event === "enter") {
    if (zone === "in") return { zone, decision: "arrival_candidate", reason: `inside R=${prm.radius}; confirm after ${prm.dwellMinSec / 60}-${prm.dwellMaxSec / 60} min`, firstSignalAt: first };
    if (zone === "uncertain") return { zone, decision: "possible_arrival", reason: `between R=${prm.radius} and ${prm.outer} m; needs a closer position or manual confirmation`, firstSignalAt: first };
    if (zone === "out") return { zone, decision: "ignore_outside", reason: `farther than ${prm.outer} m`, firstSignalAt: first };
    return { zone, decision: "arrival_unverified", reason: f ? "stale or inaccurate position" : "no position", firstSignalAt: null };
  }
  if (zone === "out") return { zone, decision: "departure_candidate", reason: `outside ${prm.outer} m`, firstSignalAt: first };
  if (zone === "in") return { zone, decision: "stay_inside", reason: "phone inside the working radius — drift", firstSignalAt: first };
  if (zone === "uncertain") return { zone, decision: "uncertain_exit", reason: `between R=${prm.radius} and ${prm.outer} m — shift stays open`, firstSignalAt: first };
  return { zone, decision: "exit_unverified", reason: f ? "stale or inaccurate position — shift stays open" : "no position — shift stays open", firstSignalAt: null };
}

export type V2Confirm = "arrival_confirmed" | "departure_confirmed" | "new_candidate" | "wait_dwell" | "stale_second_fix" | "not_confirmed" | "needs_manual";
/** Results after which later positions change nothing; every other result stays open for the next measurement. */
export const FINAL_CONFIRM: V2Confirm[] = ["arrival_confirmed", "departure_confirmed"];
/** A later position for the same event. It must be a NEW measurement (strictly newer fixAt) —
 *  a cached or repeated position is never a second, independent confirmation.
 *  Only a first signal that was itself plausible (inside / uncertain) can be confirmed: after a rejected or
 *  unreliable first signal a good later one is a NEW candidate, never a confirmation of the old event. */
export function confirmV2(p: { event: "enter" | "exit"; first: DistFix | null; firstZone: Zone | null; next: DistFix | null; nextAt: number; prm: GeoParams }): { result: V2Confirm; reason: string } {
  const { first, next, prm } = p;
  if (!next || next.fixAt == null) return { result: "needs_manual", reason: "no second position" };
  if (first?.fixAt != null && next.fixAt <= first.fixAt) return { result: "stale_second_fix", reason: "second position is not newer than the first" };
  if (next.fixAt > p.nextAt + 60_000) return { result: "needs_manual", reason: "second position time is in the future" };
  const z = zoneOf(next, next.fixAt, prm);   // a queued measurement is judged at its own time
  if (z === "unknown") return { result: "needs_manual", reason: "second position not reliable" };
  const plausible = p.event === "enter" ? p.firstZone === "in" || p.firstZone === "uncertain" : p.firstZone === "out" || p.firstZone === "uncertain";
  if (p.event === "enter") {
    if (z !== "in") return { result: "not_confirmed", reason: `second position ${z}` };
    if (!plausible) return { result: "new_candidate", reason: `first signal was ${p.firstZone || "missing"}; this position starts a new candidate` };
    if (first?.fixAt != null && next.fixAt - first.fixAt < prm.dwellMinSec * 1000) return { result: "wait_dwell", reason: "inside, but sooner than the dwell time" };
    return { result: "arrival_confirmed", reason: "two reliable positions inside" };
  }
  if (z !== "out") return { result: "not_confirmed", reason: `second position ${z}` };
  if (!plausible) return { result: "new_candidate", reason: `first signal was ${p.firstZone || "missing"}; this position starts a new candidate` };
  return { result: "departure_confirmed", reason: "second reliable position outside" };
}

// ---------- old-app compatibility guard ----------
/** While real hours follow the OLD rules, an arrival from the new app with a LARGER iOS region than the old one
 *  opens a real shift only on solid proof of being inside the old zone: a reliable position with distance + accuracy ≤ old radius.
 *  Anything else (no position, inaccurate, merely "possibly inside") is held. With the same region as the old app nothing changes. */
export const LEGACY_FIX_MAX_ACC_M = 65;
export function legacyEnterGate(p: { appRegionRadius: number; legacyRadius: number; fix: DistFix | null }): "proceed" | "defer" {
  if (p.appRegionRadius <= p.legacyRadius) return "proceed";   // same region as the old app → old behaviour exactly
  const f = p.fix;
  return f && f.acc <= LEGACY_FIX_MAX_ACC_M && f.dist + f.acc <= p.legacyRadius ? "proceed" : "defer";
}
/** A later position for a held event, judged by the OLD zone: inside (dist + acc ≤ R_old) · outside (dist − acc > R_old) ·
 *  unclear · or unusable (no time, inaccurate, from before the event, in the future, or after the window). */
export type LegacyFix = "inside" | "outside" | "unclear" | "unusable" | "too_late";
export function legacyFixClass(p: { fix: DistFix | null; eventAt: number; now: number; windowMs: number; legacyRadius: number }): LegacyFix {
  const f = p.fix;
  if (!f || f.fixAt == null || f.acc > LEGACY_FIX_MAX_ACC_M) return "unusable";
  if (f.fixAt < p.eventAt - 10_000 || f.fixAt > p.now + 60_000) return "unusable";
  if (f.fixAt > p.eventAt + p.windowMs) return "too_late";
  if (f.dist + f.acc <= p.legacyRadius) return "inside";
  if (f.dist - f.acc > p.legacyRadius) return "outside";
  return "unclear";
}

// ---------- zones for a phone ----------
export type ZoneCandidate = { id: string; start?: number | null; end?: number | null; today?: boolean };
/** Pick the zones a phone should watch now, at most `max` (iOS limit): current → next today → the rest by time. */
export function pickZones<T extends ZoneCandidate>(list: T[], now: number, max: number): { zones: T[]; dropped: number } {
  const rank = (z: T) => {
    const s = z.start ?? null, e = z.end ?? null;
    if (s != null && s <= now && (e == null || e >= now)) return 0;            // going on now
    if (z.today && s != null && s > now) return 1;                             // later today
    if (z.today) return 2;
    return 3;
  };
  const sorted = [...list].sort((a, b) => rank(a) - rank(b) || (a.start ?? Infinity) - (b.start ?? Infinity));
  return { zones: sorted.slice(0, max), dropped: Math.max(0, sorted.length - max) };
}

// ---------- incoming payload ----------
export type AppInfo = { version: string | null; firedAt: number | null; supplement: boolean };
/** New app fields; an old app sends none of them (version null). */
export function appInfo(b: { appVersion?: unknown; firedAt?: unknown; supplement?: unknown } | null | undefined): AppInfo {
  const v = typeof b?.appVersion === "string" && /^[0-9A-Za-z.+-]{1,20}$/.test(b.appVersion) ? b.appVersion : null;
  const t = typeof b?.firedAt === "number" ? b.firedAt : Date.parse(String(b?.firedAt ?? ""));
  return { version: v, firedAt: Number.isFinite(t) ? t : null, supplement: b?.supplement === true };
}

/** The diagnostics row for the new logic — only distances, accuracy, zone and decisions. Never coordinates. */
export function v2Diag(v: V2 | null, extra?: { app?: AppInfo; domain?: GeoDomain; assignment?: string }): Record<string, string | number | null> {
  const o: Record<string, string | number | null> = {};
  if (v) { o.decision_v2 = v.decision; o.reason_v2 = v.reason; o.zone = v.zone; }
  if (extra?.app?.version) o.app_version = extra.app.version;
  if (extra?.app?.firedAt != null) o.phone_fired_at = new Date(extra.app.firedAt).toISOString();
  if (extra?.domain) o.domain = extra.domain;
  if (extra?.assignment) o.assignment_ref = extra.assignment;
  return o;
}

// Shared transport policy. The database claim and side effects belong to the caller.
export const HELD = ["enter_awaiting_fix", "exit_awaiting_fix", "deferred_outside_legacy"];
export const HOLD_MS = 10 * 60_000;
export const REVIEW_DECISIONS = [
  ...HELD, ...HELD.map(d => d + "_resolving"), "enter_needs_review", "exit_needs_review", "exit_superseded_by_return"
];

type Resolution = { action: "wait" | "review" | "ignore_inside" | "stale" }
  | { action: "apply"; at: number; firstAt: number; fix: DistFix };

export function resolveHeld(p: {
  event: "enter" | "exit"; mode: GeoMode; assigned: boolean;
  firstAt: number | null; primaryFixAt: number | null; fix: DistFix | null;
  now: number; legacyRadius: number;
}): Resolution {
  const { firstAt, primaryFixAt, fix } = p;
  if (p.mode === "off" || !p.assigned || firstAt == null || !Number.isFinite(firstAt)) return { action: "review" };
  if (primaryFixAt != null && (fix?.fixAt == null || fix.fixAt <= primaryFixAt)) return { action: "stale" };
  if (!fix || fix.fixAt == null) return { action: "wait" };
  const evidence = legacyFixClass({ fix, eventAt: firstAt, now: p.now, windowMs: HOLD_MS, legacyRadius: p.legacyRadius });
  if (evidence === "too_late") return { action: "review" };
  if (p.event === "exit" && evidence === "inside") return { action: "ignore_inside" };
  if (evidence !== (p.event === "enter" ? "inside" : "outside")) return { action: "wait" };
  // A geofence wake-up alone cannot establish time on site. Network delay never moves fixAt.
  return { action: "apply", firstAt, fix, at: p.event === "enter" ? Math.max(firstAt, fix.fixAt) : firstAt };
}

// ---------------- GPS-7a: the owner's visits (test intervals) ----------------
// Pure, same rules as the helpers' shifts today: a return within REJOIN_MIN continues the visit; a visit shorter than
// MIN_VISIT_MIN is not credited; credited hours = quarter-hour rounding of the actual time, at most MAX_SHIFT_H.
// Used in GPS-7a only to SHOW test intervals (nothing is written); GPS-7c will credit from the same function.
export const REJOIN_MIN = 20;
export const MIN_VISIT_MIN = 10;
export const MAX_SHIFT_H = 16;
/** credited hours for an actual stay — the existing rule of the helpers' shifts (app/api/worker-geo finish()) */
export function creditHours(ms: number): number {
  if (!(ms > 0) || ms / 60_000 < MIN_VISIT_MIN) return 0;
  return Math.min(MAX_SHIFT_H, Math.round((ms / 3_600_000) * 4) / 4);
}
/** a later part of the same visit after the first part was already credited (e.g. synced before the return):
 *  credit only the difference, so the total equals the visit credited once — whatever the sync moment.
 *  `alreadyCredited` is the server's own credit of the first part, never the owner's edited value (edits are kept). */
export function continuationHours(visitMs: number, alreadyCredited: number): number {
  return Math.max(0, Math.round((creditHours(visitMs) - Math.max(0, alreadyCredited || 0)) * 100) / 100);
}
export type SelfEvent = { event: "enter" | "exit"; at: string; decision_v2?: string | null; confirm_v2?: string | null; fix_at?: string | null; assignment_ref?: string | null };
/** confirmed: start AND end confirmed → hours are credited. review: a possible visit — shown with its possible presence and
 *  possible hours for the owner to check, credited 0 until confirmed. */
export type SelfVisit = { ref: string; start: string; end: string | null; status: "confirmed" | "review";
  /** actual time on site (short breaks excluded) */ presenceMin: number; /** short breaks (< REJOIN_MIN) inside the visit */ breakMin: number;
  /** credited hours (confirmed visits only; the helpers' rule: short breaks count, quarter-hour rounding) */ credited: number;
  /** review visits: what would be credited if the owner confirms them */ possibleCredited: number;
  reasons: string[]; short?: boolean; open?: boolean; rejoined?: boolean; pickProject?: boolean };
export type UnconfirmedEvent = { event: "enter" | "exit"; at: string; ref: string; reason: string };
export type SelfDay = {
  visits: SelfVisit[];
  confirmed: { visits: number; presenceMin: number; breakMin: number; credited: number };
  review: { visits: number; presenceMin: number; possibleCredited: number };
  unconfirmedEvents: UnconfirmedEvent[];
};
const NEGATIVE = ["not_confirmed", "needs_manual", "stale_second_fix", "new_candidate"];
/** an arrival is confirmed only by an independent second position after the dwell time (confirmV2) */
const arrivalStatus = (r: SelfEvent): "confirmed" | "possible" | "rejected" => {
  if (r.confirm_v2 === "arrival_confirmed") return "confirmed";
  if (r.decision_v2 === "ignore_outside") return "rejected";
  return "possible";   // arrival_candidate without its second position, possible_arrival, arrival_unverified, not_confirmed…
};
/** a departure is confirmed by a reliable position outside R + 50 (GPS-1 takes no second position after an exit) */
const exitStatus = (r: SelfEvent): "confirmed" | "possible" | "ignored" => {
  if (r.decision_v2 === "stay_inside") return "ignored";                        // drift inside the zone — not an exit
  if (NEGATIVE.includes(String(r.confirm_v2 || ""))) return "possible";
  if (r.confirm_v2 === "departure_confirmed" || r.decision_v2 === "departure_candidate") return "confirmed";
  return "possible";   // no position, inaccurate, between R and R + 50
};
/** The owner's day from his events (any delivery order). Time between visits is never counted.
 *  Built from INTERVALS (one arrival → its departure). Each interval keeps its own reliability: an interval is credited only when
 *  its arrival AND its departure are confirmed. A later confirmed arrival never confirms an earlier doubtful one (it starts a new
 *  interval); a doubtful return or a doubtful departure is never merged into a confirmed interval. Only fully confirmed intervals of
 *  the same site with a break under REJOIN_MIN are joined into one visit (the current short-break rule). Doubtful intervals stay on
 *  review with their possible time. Events that form no interval (a departure with nothing open, an arrival outside) are listed. */
export function selfVisits(rows: SelfEvent[]): SelfDay {
  const ev = rows.filter(r => r && (r.event === "enter" || r.event === "exit") && Number.isFinite(Date.parse(r.at)))
    .slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  type Seg = { ref: string; s: number; e: number | null; okStart: boolean; okEnd: boolean; reasons: Set<string> };
  const segs: Seg[] = []; let open: Seg | null = null; const unconfirmed: UnconfirmedEvent[] = [];
  const note = (r: SelfEvent, reason: string) => unconfirmed.push({ event: r.event, at: new Date(Date.parse(r.at)).toISOString(), ref: String(r.assignment_ref || ""), reason });
  const close = (o: Seg, at: number, ok: boolean, reason?: string) => { o.e = Math.max(o.s, at); o.okEnd = ok; if (!ok && reason) o.reasons.add(reason); };
  for (const r of ev) {
    const at = Date.parse(r.at); const ref = String(r.assignment_ref || "");
    if (r.event === "enter") {
      const st = arrivalStatus(r);
      if (!ref) { note(r, "no project"); continue; }
      if (st === "rejected") { note(r, "arrival outside the site zone"); continue; }
      const fx = r.fix_at ? Date.parse(r.fix_at) : NaN;
      const start = Number.isFinite(fx) && fx > at && fx - at < HOLD_MS ? fx : at;   // first reliable signal times the arrival
      const ok = st === "confirmed";
      if (open && open.ref === ref) {
        // already there: a further arrival changes nothing — unless the open interval is doubtful and this one is confirmed:
        // then the doubtful part ends here (stays on review) and a NEW confirmed interval starts (never confirmed retroactively)
        if (open.okStart || !ok) continue;
        close(open, start, false, "a confirmed arrival came later — this part is not confirmed");
        open = null;
      }
      if (open) { close(open, start, false, "left without a departure event (arrived elsewhere)"); open = null; }
      open = { ref, s: start, e: null, okStart: ok, okEnd: false, reasons: new Set(ok ? [] : ["arrival not confirmed"]) };
      segs.push(open);
    } else {
      const st = exitStatus(r);
      if (st === "ignored") continue;
      if (!open || (ref && !ref.split(",").some(x => open!.ref.split(",").includes(x)))) { note(r, "departure with no visit open"); continue; }
      close(open, at, st === "confirmed", "departure not confirmed");
      open = null;
    }
  }
  // join only fully confirmed intervals of the same site whose break is under REJOIN_MIN (the current short-break rule)
  type V = { ref: string; s: number; e: number | null; breaks: number; ok: boolean; reasons: Set<string>; rejoined?: boolean };
  const out: V[] = [];
  for (const g of segs) {
    const full = g.okStart && g.okEnd && g.e != null;
    const last = out[out.length - 1];
    if (full && last && last.ok && last.ref === g.ref && last.e != null && g.s >= last.e && g.s - last.e < REJOIN_MIN * 60_000) {
      last.breaks += g.s - last.e; last.e = g.e; last.rejoined = true; continue;
    }
    out.push({ ref: g.ref, s: g.s, e: g.e, breaks: 0, ok: full, reasons: new Set(g.reasons) });
  }
  const visits: SelfVisit[] = out.map(v => {
    const span = v.e == null ? 0 : v.e - v.s; const presence = Math.max(0, span - v.breaks);
    const reasons = new Set(v.reasons); if (v.e == null) reasons.add("still open (no departure)");
    const multi = v.ref.includes(",");
    if (multi) reasons.add("several projects at this address — pick one");
    const ok = v.ok && v.e != null && !multi;
    const hours = creditHours(span);
    return { ref: v.ref, start: new Date(v.s).toISOString(), end: v.e == null ? null : new Date(v.e).toISOString(), status: ok ? "confirmed" : "review",
      presenceMin: Math.round(presence / 60_000), breakMin: Math.round(v.breaks / 60_000), credited: ok ? hours : 0, possibleCredited: ok ? 0 : hours,
      reasons: [...reasons], ...(v.e != null && span / 60_000 < MIN_VISIT_MIN ? { short: true } : {}), ...(v.e == null ? { open: true } : {}),
      ...(v.rejoined ? { rejoined: true } : {}), ...(multi ? { pickProject: true } : {}) };
  });
  const c = visits.filter(v => v.status === "confirmed"), rv = visits.filter(v => v.status === "review");
  const sum = (a: SelfVisit[], k: "presenceMin" | "breakMin" | "credited" | "possibleCredited") => Math.round(a.reduce((x, v) => x + v[k], 0) * 100) / 100;
  return { visits, confirmed: { visits: c.length, presenceMin: sum(c, "presenceMin"), breakMin: sum(c, "breakMin"), credited: sum(c, "credited") },
    review: { visits: rv.length, presenceMin: sum(rv, "presenceMin"), possibleCredited: sum(rv, "possibleCredited") }, unconfirmedEvents: unconfirmed };
}

// ---------- PR "GPS noise": which shift an event belongs to ----------
export type ShiftSpan = { sid: string; start_at: string; end_at?: string | null; start_verified?: boolean | null };
/** A shift of THESE projects was on at that moment (started before it, not yet ended). */
export function shiftCovers(at: number, shifts: ShiftSpan[], sids?: string[]): boolean {
  return shifts.some(s => (!sids || sids.includes(s.sid)) && Date.parse(s.start_at) <= at && (!s.end_at || Date.parse(s.end_at) >= at));
}
/** An unconfirmed ARRIVAL left for the review cron: is it already explained by the shifts at that moment?
 *  "recorded" — the same site's shift was on (the arrival is already counted);
 *  "elsewhere" — the person was on a confirmed shift at ANOTHER site that went on well after (≥ 30 min) the event, so the
 *                phone's arrival here was not a real visit;
 *  null — nothing explains it: a real missed arrival may be hiding there, so it is still reported. */
export const ELSEWHERE_HOLD_MS = 30 * 60_000;
export function enterReviewSkip(at: number, ref: string[], shifts: ShiftSpan[]): "recorded" | "elsewhere" | null {
  if (!ref.length) return null;
  if (shiftCovers(at, shifts, ref)) return "recorded";
  const other = shifts.some(s => !ref.includes(s.sid) && s.start_verified !== false && Date.parse(s.start_at) <= at
    && (!s.end_at || Date.parse(s.end_at) >= at + ELSEWHERE_HOLD_MS));
  return other ? "elsewhere" : null;
}
