// 📍 GPS-1 delivery protocol — pure logic, no Expo / React Native imports (unit-tested from the repo: tests/unit/gps1_mobile.test.mjs).
// The phone never stores or sends its own coordinates: a position becomes a distance to the site right away.
// Contract: docs/GPS-1-delivery.md.

export type Delivery = "two_step" | "with_fix";
export type ServerConfig = {
  mode: "off" | "shadow" | "live" | "unknown";
  delivery: Delivery;
  freshSec: number;      // a position older than this (vs. the event) is not a usable sample
  maxAccM: number;       // a position less accurate than this is not a usable sample
  dwellMinSec: number;   // second measurement after an arrival, not before
  dwellMaxSec: number;
};
/** GET /api/worker-geo?appVersion=… answer → config. Anything missing (old server) → safe defaults: one complete request. */
export function parseConfig(j: unknown): ServerConfig {
  const o = (j && typeof j === "object" ? j : {}) as Record<string, unknown>;
  const p = (o.params && typeof o.params === "object" ? o.params : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number, lo: number, hi: number) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
  const mode = o.mode === "off" || o.mode === "shadow" || o.mode === "live" ? o.mode : "unknown";
  // two-step only when the server says so explicitly; an old or unknown server gets one complete request
  const delivery: Delivery = o.delivery === "two_step" && mode !== "off" && mode !== "unknown" ? "two_step" : "with_fix";
  return {
    mode, delivery,
    freshSec: num(p.freshSec, 120, 10, 600),
    maxAccM: num(p.maxAccM, 65, 10, 500),
    dwellMinSec: num(p.dwellMinSec, 180, 60, 900),
    dwellMaxSec: num(p.dwellMaxSec, 300, 60, 1800),
  };
}

export type Region = { id: string; lat: number; lng: number; radius: number };
/** site coordinates come from the server (the address of the job, not the person) */
export function parseRegions(j: unknown, max = 20): Region[] {
  const arr = Array.isArray((j as { regions?: unknown })?.regions) ? (j as { regions: unknown[] }).regions : [];
  const out: Region[] = [];
  for (const r of arr) {
    const x = r as Record<string, unknown>;
    const lat = Number(x?.lat), lng = Number(x?.lng), radius = Number(x?.radius);
    if (typeof x?.id === "string" && x.id && Number.isFinite(lat) && Number.isFinite(lng) && Number.isFinite(radius) && radius > 0) out.push({ id: x.id, lat, lng, radius });
  }
  return out.slice(0, max);
}

export function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A raw position → a distance sample for ONE site. The coordinates are not returned and must not be kept by the caller. */
export type Sample = { dist: number; acc: number; fixAt: number };
export function toSample(pos: { latitude: number; longitude: number; accuracy: number | null | undefined; timestamp: number } | null | undefined, site: { lat: number; lng: number } | null | undefined): Sample | null {
  if (!pos || !site || !Number.isFinite(pos.latitude) || !Number.isFinite(pos.longitude) || !Number.isFinite(pos.timestamp)) return null;
  const acc = Number.isFinite(pos.accuracy as number) ? Math.round(pos.accuracy as number) : NaN;
  if (!Number.isFinite(acc) || acc < 0 || acc > 1500) return null;
  return { dist: Math.round(distM({ lat: pos.latitude, lng: pos.longitude }, site)), acc, fixAt: Math.round(pos.timestamp) };
}
/** For a zone id that covers several projects at one address the site is the zone itself. */
export const siteOf = (regions: Region[], id: string) => regions.find(r => r.id === id) || null;

/** A sample is usable for the event when it was measured at most freshSec from the event and is accurate enough.
 *  A cached position from before the wake does not count as "after the wake" (latency metric), but may still be sent. */
export function usable(s: Sample | null, at: number, now: number, cfg: ServerConfig): s is Sample {
  return !!s && Math.abs(at - s.fixAt) <= cfg.freshSec * 1000 && s.acc <= cfg.maxAccM && s.fixAt <= now + 60_000;
}

// ---------- outbox ----------
/** One row of the phone queue. `body` never contains coordinates (checked by assertNoCoords). */
export type OutboxKind = "event" | "fix";
export type OutboxRow = { rowid?: number; eid: string; kind: OutboxKind; body: Record<string, unknown>; attempts: number; nextAt: number; state: "pending" | "quarantine"; createdAt: number; note?: string };

const COORD_KEYS = /^(lat|lng|lon|latitude|longitude|coords?)$/i;
export function assertNoCoords(body: Record<string, unknown>): void {
  for (const k of Object.keys(body)) if (COORD_KEYS.test(k)) throw new Error(`coordinates must not be queued: ${k}`);
}

export type EventInput = { id: string; event: "enter" | "exit"; eid: string; firedAt: number; live: boolean; appVersion: string; sample?: Sample | null; attempts?: number };
/** primary event. with_fix → carries the sample; two_step → bare (the sample follows as a supplement) */
export function eventBody(e: EventInput): Record<string, unknown> {
  const b: Record<string, unknown> = { id: e.id, event: e.event, eid: e.eid, at: new Date(e.firedAt).toISOString(), firedAt: e.firedAt, live: e.live, appVersion: e.appVersion };
  if (e.sample) { b.dist = e.sample.dist; b.acc = e.sample.acc; b.fixAt = e.sample.fixAt; }
  assertNoCoords(b);
  return b;
}
/** a later position for the same event (same id, event type and eid — the server checks the identity) */
export function fixBody(e: { id: string; event: "enter" | "exit"; eid: string; appVersion: string; sample: Sample }): Record<string, unknown> {
  const b: Record<string, unknown> = { id: e.id, event: e.event, eid: e.eid, supplement: true, appVersion: e.appVersion, dist: e.sample.dist, acc: e.sample.acc, fixAt: e.sample.fixAt };
  assertNoCoords(b);
  return b;
}

export type Verdict = "ack" | "retry" | "wait_primary" | "quarantine";
/** What to do with a queued row after the server answered (G1: 409s are told apart by `code`). */
export function classify(status: number | null, body: unknown): Verdict {
  if (status == null) return "retry";                               // network error / timeout
  if (status >= 200 && status < 300) return "ack";                  // incl. ignored / awaiting / review / duplicate — all processed
  const code = (body as { code?: unknown } | null)?.code;
  const err = String((body as { error?: unknown } | null)?.error || "");
  if (status === 409) {
    if (code === "identity_mismatch" || /identity mismatch/i.test(err)) return "quarantine";
    return "wait_primary";                                          // primary_missing / primary_pending (or an older server without codes)
  }
  if (status === 429 || status >= 500) return "retry";
  return "quarantine";                                              // 400 / 403 / 404 / 422 / 426 — a retry cannot succeed; kept for the GPS health report
}

/** Bounded backoff: 15 s, 30 s, 1, 2, 4, 8, 15, 30 min, then every 60 min. */
export function backoffMs(attempts: number): number {
  const steps = [15e3, 30e3, 60e3, 120e3, 240e3, 480e3, 900e3, 1800e3];
  return attempts < steps.length ? steps[attempts] : 3600e3;
}
/** A row older than this is given up (the server ignores events older than a day anyway) — quarantined, not deleted silently. */
export const MAX_AGE_MS = 26 * 3600e3;

/** Send order: oldest first, and a fix never before its own event has been acknowledged. */
export function sendable(rows: OutboxRow[], now: number): OutboxRow[] {
  const pendingEvents = new Set(rows.filter(r => r.kind === "event" && r.state === "pending").map(r => r.eid));
  return rows
    .filter(r => r.state === "pending" && r.nextAt <= now && !(r.kind === "fix" && pendingEvents.has(r.eid)))
    .sort((a, b) => a.createdAt - b.createdAt || (a.kind === "event" ? -1 : 1));
}

// ---------- dwell (second measurement after an arrival) ----------
export type Dwell = { eid: string; id: string; firstFixAt: number | null; firedAt: number };
/** Is it time for the independent second measurement? Not before dwellMin after the first one; not after 10 min (server window). */
export function dwellDue(d: Dwell, now: number, cfg: ServerConfig): "wait" | "now" | "expired" {
  const base = d.firstFixAt ?? d.firedAt;
  if (now - d.firedAt > 10 * 60e3) return "expired";
  return now - base >= cfg.dwellMinSec * 1000 ? "now" : "wait";
}

// ---------- GPS health ----------
export type Health = {
  events: number; sent: number; retries: number; quarantined: number;
  fixes: number; missingFix: number; slowFix: number;          // slow = first fresh fix > 30 s after the wake
  fixDelaySumMs: number; lastError: string; lastSentAt: number; batteryStart: number | null; batteryNow: number | null; day: string;
};
export const emptyHealth = (day: string): Health => ({ events: 0, sent: 0, retries: 0, quarantined: 0, fixes: 0, missingFix: 0, slowFix: 0, fixDelaySumMs: 0, lastError: "", lastSentAt: 0, batteryStart: null, batteryNow: null, day });
/** record how long the first fresh fix took after the wake (contract: target ≤ 30 s) */
export function noteFix(h: Health, firedAt: number, s: Sample | null): Health {
  if (!s || s.fixAt < firedAt) return { ...h, missingFix: h.missingFix + 1 };   // none, or a cached one from before the wake
  const delay = s.fixAt - firedAt;
  return { ...h, fixes: h.fixes + 1, fixDelaySumMs: h.fixDelaySumMs + delay, slowFix: h.slowFix + (delay > 30_000 ? 1 : 0) };
}
