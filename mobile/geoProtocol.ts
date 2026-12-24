// 📍 GPS-1 delivery protocol — pure logic, no Expo / React Native imports (unit-tested from the repo: tests/unit/gps1_mobile.test.mjs).
// The phone never stores or sends its own coordinates: a position becomes a distance to the site right away.
// Contract: docs/GPS-1-delivery.md.

export type Delivery = "two_step" | "with_fix";
export type ServerConfig = {
  mode: "off" | "shadow" | "live" | "unknown";
  /** the server speaks the GPS-1 protocol (mode + delivery in its zone answer). Until then nothing in the new format is sent. */
  supported: boolean;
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
    mode, delivery, supported: mode !== "unknown" && (o.delivery === "two_step" || o.delivery === "with_fix"),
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
/** One row of the phone queue. `body` never contains coordinates (checked by assertNoCoords).
 *  `who` = hash of the worker link token: rows of one person are never sent under another person's token.
 *  `seq` orders the timeline: an event and its FIRST position share the event's place (event seq, fix seq + 0.5),
 *  so a later event is never delivered before an earlier event's first position. */
export type OutboxKind = "event" | "fix";
export type FixState = "acquiring" | "queued" | "none";
export type OutboxRow = {
  rowid?: number; who: string; eid: string; kind: OutboxKind; seq: number; body: Record<string, unknown>;
  attempts: number; nextAt: number; state: "pending" | "sent" | "quarantine"; createdAt: number; firedAt: number;
  /** events only: is the first position still being measured / queued / not available */ fixState: FixState | null;
  /** events only: with_fix — do not send before the position is attached (or the wait timed out) */ hold: boolean;
  note?: string;
  /** how many times the server answered primary_missing for this row (only those count towards MAX_PRIMARY_WAITS) */ misses?: number;
};

const COORD_KEYS = /^(lat|lng|lon|latitude|longitude|coords?)$/i;
export function assertNoCoords(body: Record<string, unknown>): void {
  for (const k of Object.keys(body)) if (COORD_KEYS.test(k)) throw new Error(`coordinates must not be queued: ${k}`);
}

export type EventInput = { id: string; event: "enter" | "exit"; eid: string; firedAt: number; live: boolean; appVersion: string; sample?: Sample | null };
/** primary event. with_fix → carries the sample (attached when measured); two_step → bare (the sample follows as a supplement) */
export function eventBody(e: EventInput): Record<string, unknown> {
  const b: Record<string, unknown> = { id: e.id, event: e.event, eid: e.eid, at: new Date(e.firedAt).toISOString(), firedAt: e.firedAt, live: e.live, appVersion: e.appVersion };
  if (e.sample) Object.assign(b, sampleFields(e.sample));
  assertNoCoords(b);
  return b;
}
export const sampleFields = (s: Sample) => ({ dist: s.dist, acc: s.acc, fixAt: s.fixAt });
/** a later position for the same event (same id, event type and eid — the server checks the identity) */
export function fixBody(e: { id: string; event: "enter" | "exit"; eid: string; appVersion: string; sample: Sample }): Record<string, unknown> {
  const b: Record<string, unknown> = { id: e.id, event: e.event, eid: e.eid, supplement: true, appVersion: e.appVersion, ...sampleFields(e.sample) };
  assertNoCoords(b);
  return b;
}

export type Verdict = "ack" | "retry" | "wait_primary" | "quarantine";
/** the 409 kind: primary_missing (the server does not know the event) vs primary_pending (still processing) */
export function primaryCode(body: unknown): "missing" | "pending" | null {
  const code = (body as { code?: unknown } | null)?.code, err = String((body as { error?: unknown } | null)?.error || "");
  if (code === "primary_missing" || /not received yet/i.test(err)) return "missing";
  if (code === "primary_pending" || /being processed/i.test(err)) return "pending";
  return null;
}
/** What to do with a queued row after the server answered (G1: 409s are told apart by `code`).
 *  Success needs an explicit confirmation: 2xx with a JSON object {ok:true}. Anything else (204, HTML, null, {ok:false},
 *  broken JSON) is NOT a confirmation — the row stays and is retried (bounded by MAX_AGE_MS). */
export function classify(status: number | null, body: unknown): Verdict {
  if (status == null) return "retry";                               // network error / timeout
  if (status >= 200 && status < 300) return body !== null && typeof body === "object" && (body as { ok?: unknown }).ok === true ? "ack" : "retry";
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
/** How long the queue waits for an event's first position (iOS ~30 s in the background). Then the event goes without it (server → review). */
export const ACQUIRE_TIMEOUT_MS = 60_000;

/** Next step for the queue of ONE person, strictly in timeline order (head-of-line):
 *  - "send": the next row to deliver;
 *  - "fix_timeout": the first position of this event did not come in time → mark it unavailable (and release a with_fix hold);
 *  - "cleanup": an acknowledged event whose first position is settled → remove;
 *  - "too_old": quarantine;
 *  - "wait": something earlier is not ready / not due → stop (a later event must never overtake it);
 *  - "idle": nothing to do. */
export type Step = { kind: "send" | "fix_timeout" | "cleanup" | "too_old" | "orphan_fix"; row: OutboxRow } | { kind: "wait"; row: OutboxRow } | { kind: "idle" };
/** A position whose event was rejected can never be accepted — it must not block the line (R2). */
export const MAX_PRIMARY_WAITS = 5;
export function nextStep(rows: OutboxRow[], who: string, now: number): Step {
  const rejected = new Set(rows.filter(r => r.who === who && r.kind === "event" && r.state === "quarantine").map(r => r.eid));
  const mine = rows.filter(r => r.who === who && r.state !== "quarantine").sort((a, b) => a.seq - b.seq || (a.kind === "event" ? -1 : 1) || a.createdAt - b.createdAt);
  for (const r of mine) {
    if (r.kind === "fix" && rejected.has(r.eid)) return { kind: "orphan_fix", row: r };
    if (now - r.createdAt > MAX_AGE_MS) return { kind: "too_old", row: r };
    if (r.kind === "event" && r.fixState === "acquiring" && now - r.firedAt > ACQUIRE_TIMEOUT_MS) return { kind: "fix_timeout", row: r };
    if (r.state === "sent") {
      if (r.fixState === "acquiring") return { kind: "wait", row: r };   // its first position is still being measured
      return { kind: "cleanup", row: r };
    }
    if (r.kind === "event" && r.hold && r.fixState === "acquiring") return { kind: "wait", row: r };
    if (r.nextAt > now) return { kind: "wait", row: r };
    return { kind: "send", row: r };
  }
  return { kind: "idle" };
}

// ---------- owner key ----------
/** SHA-256 (hex) of a string — used to bind queue rows to a person without storing the link token. */
export function sha256hex(msg: string): string {
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  const bytes: number[] = [];
  for (const ch of msg) {                               // UTF-8
    const c = ch.codePointAt(0)!;
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  const bitLen = bytes.length * 8;
  bytes.push(0x80); while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(i >= 4 ? 0 : (bitLen >>> (i * 8)) & 0xff);
  let [a0, b0, c0, d0, e0, f0, g0, h0] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const w = new Array<number>(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = (bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3];
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3), s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = a0, b = b0, c = c0, d = d0, e = e0, f = f0, g = g0, h = h0;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0; e0 = (e0 + e) | 0; f0 = (f0 + f) | 0; g0 = (g0 + g) | 0; h0 = (h0 + h) | 0;
  }
  return [a0, b0, c0, d0, e0, f0, g0, h0].map(x => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
export const ownerKey = (token: string) => sha256hex("qc-geo-owner:" + token).slice(0, 32);

// ---------- the previous app's queue (SecureStore, with coordinates) ----------
/** Read result of the old queue. A read error or broken JSON is NEVER treated as "empty" — nothing is deleted then. */
export type LegacyRead = { kind: "absent" } | { kind: "empty" } | { kind: "error" } | { kind: "corrupt" } | { kind: "items"; items: Record<string, unknown>[] };
export function parseLegacy(raw: string | null | undefined, readFailed: boolean): LegacyRead {
  if (readFailed) return { kind: "error" };
  if (raw == null) return { kind: "absent" };
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return { kind: "corrupt" };
    const items = v.filter(x => x && typeof x === "object") as Record<string, unknown>[];
    return items.length ? { kind: "items", items } : { kind: "empty" };
  } catch { return { kind: "corrupt" }; }
}
/** what to report about the old queue in GPS health */
export type LegacyStatus = "none" | "pending" | "orphan" | "other_person" | "unbound" | "unreadable";
export function legacyStatus(lr: LegacyRead, owner: string | null, who: string): LegacyStatus {
  if (lr.kind === "error" || lr.kind === "corrupt") return "unreadable";
  if (lr.kind !== "items") return "none";
  if (!owner) return "unbound";
  if (owner === "orphan") return "orphan";
  return owner === who ? "pending" : "other_person";
}
/** give every old event a stable eid before the first send (the old app drew a new one on each attempt) */
export function stableLegacy(items: Record<string, unknown>[], rnd: () => string): { items: Record<string, unknown>[]; changed: boolean } {
  let changed = false;
  const out = items.map(x => { if (typeof x.eid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(x.eid)) return x; changed = true; return { ...x, eid: rnd() }; });
  return { items: out, changed };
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
  dupDropped?: number;                                          // repeated zone reports dropped on the phone
  fixDelaySumMs: number; lastError: string; lastSentAt: number; batteryStart: number | null; batteryNow: number | null; day: string;
  legacyDropped?: number;
  /** arrivals' second measurements: sent / not obtained (→ manual confirmation) — the field test's auto-confirm rate */
  dwellSent?: number; dwellMissed?: number;
};
export const emptyHealth = (day: string): Health => ({ events: 0, sent: 0, retries: 0, quarantined: 0, fixes: 0, missingFix: 0, slowFix: 0, fixDelaySumMs: 0, lastError: "", lastSentAt: 0, batteryStart: null, batteryNow: null, day });
/** record how long the first fresh fix took after the wake (contract: target ≤ 30 s) */
export function noteFix(h: Health, firedAt: number, s: Sample | null): Health {
  if (!s || s.fixAt < firedAt) return { ...h, missingFix: h.missingFix + 1 };   // none, or a cached one from before the wake
  const delay = s.fixAt - firedAt;
  return { ...h, fixes: h.fixes + 1, fixDelaySumMs: h.fixDelaySumMs + delay, slowFix: h.slowFix + (delay > 30_000 ? 1 : 0) };
}

// ---------- zone restarts and the burst iOS reports after them ----------
/** One key for a zone however its project ids are ordered. */
export const zoneKey = (id: string) => id.split(",").map(s => s.trim()).filter(Boolean).sort().join(",");
/** Signature of the monitored zones: independent of the list order and of the order of project ids inside an id, so only a
 *  real change (a site added/removed, moved, another radius) restarts the zones. */
export function zoneSig(list: { identifier: string; latitude: number; longitude: number; radius: number }[]): string {
  return JSON.stringify(list.map(g => [zoneKey(g.identifier), Math.round(g.latitude * 1e5), Math.round(g.longitude * 1e5), g.radius])
    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0)));
}
export type ZoneLast = { event: "enter" | "exit"; at: number; startup?: boolean };
/** iOS reports every zone within this time after a (re)start, sometimes more than once. */
export const SETTLE_MS = 90 * 1000;
/** A second "arrived" at the same zone within this time with no "left" in between is the same arrival reported again. */
export const DUP_ENTER_MS = 15 * 60_000;
/** After the zones were (re)started — by the app, or because iOS restarted the app's process (expo-location then asks iOS for
 *  the state of EVERY zone again) — reports in this window may be a state check, not a crossing. */
export const INITIAL_EXIT_MS = 10 * 60_000;
/** The server's own answer that no shift of this zone is on. `at` = the wake time of the departure it answered. */
export type ZoneClosed = { at: number };
/** Do two zone ids share a project? The list of projects at one address can change (A → A,A2 → A): still the same place. */
export function sameSite(a: string, b: string): boolean {
  const x = new Set(zoneKey(a).split(",").filter(Boolean));
  return zoneKey(b).split(",").some(s => x.has(s));
}
/** Has the person arrived at this place at or after `at` — under any zone id that shares a project with it? */
export const arrivedSince = (last: Record<string, ZoneLast>, id: string, at: number): boolean =>
  Object.entries(last).some(([k, z]) => z.event === "enter" && z.at >= at && sameSite(k, id));
/** From this far a "left" of a zone is not somebody crossing its border now (border: 100–200 m; a late real one: < 1 km). */
export const FAR_M = 2000;

export type ZoneGate = "send" | "dup_enter" | "check_far";
/** Is this zone event a real change?
 *  - "arrived" again within minutes (or the start-up report of a zone it was already in) → dropped;
 *  - "left" is NEVER dropped for what the phone knows by itself: a lost or unreadable state, a changed list of projects at the
 *    address, or an earlier "left" (it may have been false or unconfirmed) prove nothing;
 *  - "check_far": in a start-up window, and the SERVER has answered that no shift of this zone is on, with no arrival since.
 *    The event is saved and held for its first position; only a reliable one FAR away makes it noise (isFarNoise). */
export function zoneGate(last: ZoneLast | undefined, event: "enter" | "exit", now: number, startedAt: number, closed?: ZoneClosed | null, processAt = 0): ZoneGate {
  const within = (t: number) => now - t >= 0 && now - t < INITIAL_EXIT_MS;
  if (event === "enter") {
    if (last?.event !== "enter") return "send";
    const recent = now - last.at >= 0 && now - last.at < DUP_ENTER_MS;
    // inside since before the restart, and this is the start-up report of that same zone
    return recent || (last.at <= startedAt && within(startedAt)) ? "dup_enter" : "send";
  }
  if (!closed || !(within(startedAt) || within(processAt))) return "send";
  if (last?.event === "enter" && last.at >= closed.at) return "send";
  return "check_far";
}
/** the held "left" is a state report of a far zone — only by a fresh, accurate position */
export function isFarNoise(s: Sample | null, firedAt: number, now: number, cfg: ServerConfig, radius: number): boolean {
  return usable(s, firedAt, now, cfg) && s.dist - s.acc > Math.max(FAR_M, radius * 5);
}
/** Does this answer to a departure prove that the server has no open shift of that zone? (Awaiting, inside the site, review,
 *  test data, duplicates and day-old events prove nothing.) */
export function provesClosed(body: unknown): boolean {
  const b = body as { ok?: unknown; hours?: unknown; closedForReview?: unknown; orphanExit?: unknown; ignored?: unknown } | null;
  if (!b || typeof b !== "object" || b.ok !== true) return false;
  return typeof b.hours === "number" || b.closedForReview === true || b.orphanExit === true ||
    b.ignored === "no open shift here" || b.ignored === "sibling exit of a closed shift" || b.ignored === "already closed";
}

// ---------- GPS-9: delivery diagnostics (times and counts only) ----------
/** Why the line stands at this row. */
export function waitReason(r: OutboxRow, now: number): string {
  if (r.fixState === "acquiring" && (r.state === "sent" || r.hold)) return r.hold && r.state !== "sent" ? "event held for its position" : "earlier event: first position";
  if (r.nextAt > now) return `backoff after ${r.note || "an error"}`.slice(0, 60);
  return "waiting";
}
/** "<version>+<build>-gps1": the server accepts at most 20 characters of [0-9A-Za-z.+-] */
export function appVersionOf(version: string, build: string): string {
  const b = /^[0-9A-Za-z.]{1,8}$/.test(build) ? `+${build}` : "";
  const v = `${version}${b}-gps1`;
  return v.length <= 20 ? v : `${version}-gps1`;
}
