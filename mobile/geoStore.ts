import * as SQLite from "expo-sqlite";
import { ACQUIRE_TIMEOUT_MS, assertNoCoords, emptyHealth, type Dwell, type FixState, type Health, type OutboxRow } from "./geoProtocol";

// 📦 GPS-1 durable queue on the phone (SQLite). Survives app kills and reboots.
// Holds ONLY distances, accuracy, times and ids — never the phone's coordinates (assertNoCoords on every write)
// and never the link token: rows, settings, dwell and health are keyed by `who` = hash of the token (ownerKey).
// Site coordinates (job addresses from the server, not the person) are kept in `kv` for distance calculation.

let dbp: Promise<SQLite.SQLiteDatabase> | null = null;
function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbp) dbp = (async () => {
    const d = await SQLite.openDatabaseAsync("qc_geo_v1.db");
    await d.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS outbox (rowid INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, eid TEXT NOT NULL, kind TEXT NOT NULL,
        seq REAL NOT NULL, body TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, fired_at INTEGER NOT NULL,
        fix_state TEXT, hold INTEGER NOT NULL DEFAULT 0, note TEXT, misses INTEGER NOT NULL DEFAULT 0);
      CREATE UNIQUE INDEX IF NOT EXISTS outbox_event ON outbox (who, eid) WHERE kind = 'event';
      CREATE INDEX IF NOT EXISTS outbox_who ON outbox (who, seq);
      CREATE TABLE IF NOT EXISTS kv (who TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (who, k));
      CREATE TABLE IF NOT EXISTS dwell (who TEXT NOT NULL, eid TEXT NOT NULL, id TEXT NOT NULL, first_fix_at INTEGER, fired_at INTEGER NOT NULL, PRIMARY KEY (who, eid));
      CREATE TABLE IF NOT EXISTS diag (who TEXT NOT NULL, eid TEXT NOT NULL, event TEXT NOT NULL, zone TEXT NOT NULL, app TEXT NOT NULL, bg TEXT,
        woke_at INTEGER NOT NULL, saved_at INTEGER, fix_at INTEGER, fix_got_at INTEGER, first_send_at INTEGER, sends INTEGER NOT NULL DEFAULT 0,
        fix_send_at INTEGER, fix_sends INTEGER NOT NULL DEFAULT 0, acked_at INTEGER, fix_acked_at INTEGER, wait TEXT, wait_at INTEGER, outcome TEXT, PRIMARY KEY (who, eid));`);
    // a queue created by an earlier GPS-1 build has no `misses` column yet (S4) — add it, keep every row
    const cols = await d.getAllAsync<{ name: string }>("PRAGMA table_info(outbox)");
    if (!cols.some(c => c.name === "misses")) await d.execAsync("ALTER TABLE outbox ADD COLUMN misses INTEGER NOT NULL DEFAULT 0");
    return d;
  })().catch(e => { dbp = null; throw e; });
  return dbp;
}

/** the event is written BEFORE any position is taken (P4) */
export async function addEvent(who: string, eid: string, body: Record<string, unknown>, o: { firedAt: number; seq: number; hold: boolean; fixState: FixState }) {
  assertNoCoords(body);
  const d = await db();
  await d.runAsync("INSERT OR IGNORE INTO outbox (who, eid, kind, seq, body, attempts, next_at, state, created_at, fired_at, fix_state, hold) VALUES (?, ?, 'event', ?, ?, 0, 0, 'pending', ?, ?, ?, ?)",
    who, eid, o.seq, JSON.stringify(body), Date.now(), o.firedAt, o.fixState, o.hold ? 1 : 0);
}
/** with_fix: put the measured distance into the not-yet-sent event (atomic; only while still pending) */
export async function attachSample(who: string, eid: string, fields: Record<string, unknown>) {
  assertNoCoords(fields);
  const d = await db();
  await d.withExclusiveTransactionAsync(async tx => {
    const r = await tx.getFirstAsync<{ rowid: number; body: string }>("SELECT rowid, body FROM outbox WHERE who = ? AND eid = ? AND kind = 'event' AND state = 'pending'", who, eid);
    if (!r) return;
    await tx.runAsync("UPDATE outbox SET body = ?, fix_state = 'queued', hold = 0 WHERE rowid = ?", JSON.stringify({ ...JSON.parse(r.body), ...fields }), r.rowid);
  });
}
/** queue a position for an event — only while that event can still be accepted (R2):
 *  first position → the event must be in the queue and not rejected; later (dwell) position → the event must not be rejected.
 *  Checked and written in one transaction. Returns whether it was queued. */
export async function addFix(who: string, eid: string, body: Record<string, unknown>, o: { seq: number; firedAt: number; first: boolean }): Promise<boolean> {
  assertNoCoords(body);
  const d = await db();
  let added = false;
  await d.withExclusiveTransactionAsync(async tx => {
    const ev = await tx.getFirstAsync<{ state: string }>("SELECT state FROM outbox WHERE who = ? AND eid = ? AND kind = 'event'", who, eid);
    if (ev?.state === "quarantine" || (o.first && !ev)) return;
    await tx.runAsync("INSERT INTO outbox (who, eid, kind, seq, body, attempts, next_at, state, created_at, fired_at) VALUES (?, ?, 'fix', ?, ?, 0, 0, 'pending', ?, ?)",
      who, eid, o.seq, JSON.stringify(body), Date.now(), o.firedAt);
    if (o.first) await tx.runAsync("UPDATE outbox SET fix_state = 'queued' WHERE who = ? AND eid = ? AND kind = 'event' AND fix_state = 'acquiring'", who, eid);
    added = true;
  });
  return added;
}
/** is this event rejected (quarantined)? */
export async function rejected(who: string, eid: string): Promise<boolean> {
  const d = await db();
  return !!(await d.getFirstAsync<{ x: number }>("SELECT 1 AS x FROM outbox WHERE who = ? AND eid = ? AND kind = 'event' AND state = 'quarantine'", who, eid));
}
/** network is back: rows that only waited because of a network error may go now (429 / 5xx keep the server's pace) */
export async function networkBack(who: string) {
  const d = await db(); await d.runAsync("UPDATE outbox SET next_at = 0 WHERE who = ? AND state = 'pending' AND note LIKE 'net%'", who);
}
/** earliest time something of this person becomes due (for the in-app retry timer): a retry time, or the end of the
 *  60-second wait for an event's first position (S5 — also after an app restart, the deadline comes from fired_at) */
export async function nextDue(who: string): Promise<number | null> {
  const d = await db();
  const r = await d.getFirstAsync<{ t: number | null; f: number | null }>(
    "SELECT (SELECT MIN(next_at) FROM outbox WHERE who = ? AND state = 'pending' AND next_at > 0) AS t, " +
    "(SELECT MIN(fired_at) FROM outbox WHERE who = ? AND kind = 'event' AND state != 'quarantine' AND fix_state = 'acquiring') AS f", who, who);
  const due = [r?.t ?? null, r?.f != null ? r.f + ACQUIRE_TIMEOUT_MS + 1 : null].filter((x): x is number => x != null);
  return due.length ? Math.min(...due) : null;
}

/** the first position did not come (none / timed out): the event may go without it, the line moves on */
export async function noFix(who: string, eid: string) {
  const d = await db(); await d.runAsync("UPDATE outbox SET fix_state = 'none', hold = 0 WHERE who = ? AND eid = ? AND kind = 'event' AND fix_state = 'acquiring'", who, eid);
}

type Raw = { rowid: number; who: string; eid: string; kind: string; seq: number; body: string; attempts: number; next_at: number; state: string; created_at: number; fired_at: number; fix_state: string | null; hold: number; note: string | null; misses: number };
export async function rows(who?: string): Promise<OutboxRow[]> {
  const d = await db();
  const raw = who
    ? await d.getAllAsync<Raw>("SELECT * FROM outbox WHERE who = ? ORDER BY seq, rowid", who)
    : await d.getAllAsync<Raw>("SELECT * FROM outbox ORDER BY seq, rowid");
  return raw.map(r => ({
    rowid: r.rowid, who: r.who, eid: r.eid, kind: r.kind === "fix" ? "fix" : "event", seq: r.seq, body: JSON.parse(r.body), attempts: r.attempts, nextAt: r.next_at,
    state: r.state === "quarantine" ? "quarantine" : r.state === "sent" ? "sent" : "pending", createdAt: r.created_at, firedAt: r.fired_at,
    fixState: (r.fix_state as FixState | null) ?? null, hold: r.hold === 1, note: r.note || undefined, misses: r.misses || 0,
  }));
}
/** acknowledged: a fix is removed; an event stays as "sent" until its first position is settled (keeps the timeline) */
export async function acked(row: OutboxRow) {
  const d = await db();
  if (row.kind === "fix" || row.fixState !== "acquiring") await d.runAsync("DELETE FROM outbox WHERE rowid = ?", row.rowid!);
  else await d.runAsync("UPDATE outbox SET state = 'sent', note = NULL WHERE rowid = ?", row.rowid!);
}
export async function remove(rowid: number) { const d = await db(); await d.runAsync("DELETE FROM outbox WHERE rowid = ?", rowid); }
/** `misses` counts only "the server does not know this event" answers (primary_missing) — network, 429, 5xx and
 *  primary_pending never use up that limit (S4) */
export async function reschedule(rowid: number, attempts: number, nextAt: number, note: string, misses?: number) {
  const d = await db();
  if (misses == null) await d.runAsync("UPDATE outbox SET attempts = ?, next_at = ?, note = ? WHERE rowid = ?", attempts, nextAt, note.slice(0, 200), rowid);
  else await d.runAsync("UPDATE outbox SET attempts = ?, next_at = ?, note = ?, misses = ? WHERE rowid = ?", attempts, nextAt, note.slice(0, 200), misses, rowid);
}
/** a quarantined event takes its positions with it (they could never be accepted) */
export async function quarantine(row: OutboxRow, note: string) {
  const d = await db();
  if (row.kind === "event") await d.runAsync("UPDATE outbox SET state = 'quarantine', note = ? WHERE who = ? AND eid = ?", note.slice(0, 200), row.who, row.eid);
  else await d.runAsync("UPDATE outbox SET state = 'quarantine', note = ? WHERE rowid = ?", note.slice(0, 200), row.rowid!);
}
/** quarantined rows are kept a week for the health report, then removed */
export async function pruneQuarantine(now = Date.now()) {
  const d = await db(); await d.runAsync("DELETE FROM outbox WHERE state = 'quarantine' AND created_at < ?", now - 7 * 864e5);
}

export async function kvGet<T>(who: string, k: string, empty: T): Promise<T> {
  try { const d = await db(); const r = await d.getFirstAsync<{ v: string }>("SELECT v FROM kv WHERE who = ? AND k = ?", who, k); return r ? (JSON.parse(r.v) as T) : empty; } catch { return empty; }
}
export async function kvSet(who: string, k: string, v: unknown) { const d = await db(); await d.runAsync("INSERT OR REPLACE INTO kv (who, k, v) VALUES (?, ?, ?)", who, k, JSON.stringify(v)); }

export async function addDwell(who: string, x: Dwell) {
  if (await rejected(who, x.eid)) return;          // a rejected event gets no second measurement
  const d = await db(); await d.runAsync("INSERT OR REPLACE INTO dwell (who, eid, id, first_fix_at, fired_at) VALUES (?, ?, ?, ?, ?)", who, x.eid, x.id, x.firstFixAt, x.firedAt);
}
export async function dwells(who: string): Promise<Dwell[]> {
  const d = await db();
  return (await d.getAllAsync<{ eid: string; id: string; first_fix_at: number | null; fired_at: number }>("SELECT eid, id, first_fix_at, fired_at FROM dwell WHERE who = ?", who))
    .map(r => ({ eid: r.eid, id: r.id, firstFixAt: r.first_fix_at, firedAt: r.fired_at }));
}
export async function dropDwell(who: string, eid: string) { const d = await db(); await d.runAsync("DELETE FROM dwell WHERE who = ? AND eid = ?", who, eid); }

const today = () => new Date().toISOString().slice(0, 10);
export async function health(who: string): Promise<Health> {
  const h = await kvGet<Health | null>(who, "health", null);
  return h && h.day === today() ? h : emptyHealth(today());   // a fresh report each day
}
export async function updateHealth(who: string, f: (h: Health) => Health) { try { await kvSet(who, "health", f(await health(who))); } catch { /* best effort */ } }

/** a held state report that turned out to be noise: gone before it was ever sent */
export async function dropHeld(who: string, eid: string): Promise<boolean> {
  const d = await db();
  const r = await d.runAsync("DELETE FROM outbox WHERE who = ? AND eid = ? AND kind = 'event' AND state = 'pending' AND hold = 1", who, eid);
  return r.changes > 0;
}

// ---------- GPS-9: delivery diagnostics ----------
// Times, counts and zone ids only — no coordinates, no distances. Apart from the queue: a failed diagnostic write never stops an
// event, and `sends` (started requests) never touches the queue's `attempts` / backoff.
export type Diag = { who: string; eid: string; event: string; zone: string; app: string; bg: string | null; woke_at: number; saved_at: number | null; fix_at: number | null; fix_got_at: number | null;
  first_send_at: number | null; sends: number; fix_send_at: number | null; fix_sends: number; acked_at: number | null; fix_acked_at: number | null; wait: string | null; wait_at: number | null; outcome: string | null };
const quiet = async (f: (d: SQLite.SQLiteDatabase) => Promise<unknown>) => { try { await f(await db()); } catch { /* best effort */ } };
export const diagWake = (who: string, eid: string, o: { event: string; zone: string; app: string; bg: string | null; wokeAt: number; savedAt: number }) =>
  quiet(d => d.runAsync("INSERT OR IGNORE INTO diag (who, eid, event, zone, app, bg, woke_at, saved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", who, eid, o.event, o.zone, o.app, o.bg, o.wokeAt, o.savedAt));
export const diagFix = (who: string, eid: string, fixAt: number | null, gotAt: number) =>
  quiet(d => d.runAsync("UPDATE diag SET fix_at = ?, fix_got_at = ? WHERE who = ? AND eid = ?", fixAt, gotAt, who, eid));
/** written BEFORE the request starts, so a request cut off by iOS is still counted */
export const diagSend = (row: OutboxRow, at: number) => quiet(d => row.kind === "fix"
  ? d.runAsync("UPDATE diag SET fix_sends = fix_sends + 1, fix_send_at = COALESCE(fix_send_at, ?) WHERE who = ? AND eid = ?", at, row.who, row.eid)
  : d.runAsync("UPDATE diag SET sends = sends + 1, first_send_at = COALESCE(first_send_at, ?) WHERE who = ? AND eid = ?", at, row.who, row.eid));
export const diagAck = (row: OutboxRow, at: number) => quiet(d =>
  d.runAsync(`UPDATE diag SET ${row.kind === "fix" ? "fix_acked_at" : "acked_at"} = ? WHERE who = ? AND eid = ?`, at, row.who, row.eid));
export const diagOutcome = (who: string, eid: string, outcome: string) => quiet(d => d.runAsync("UPDATE diag SET outcome = ? WHERE who = ? AND eid = ?", outcome, who, eid));
/** everything of this person that is still in the queue waits for the same head of the line */
export const diagWait = (who: string, reason: string, at: number) => quiet(d =>
  d.runAsync("UPDATE diag SET wait = ?, wait_at = ? WHERE who = ? AND eid IN (SELECT eid FROM outbox WHERE who = ? AND state = 'pending')", reason, at, who, who));
export const diagPrune = (now = Date.now()) => quiet(d => d.runAsync("DELETE FROM diag WHERE woke_at < ? OR rowid NOT IN (SELECT rowid FROM diag ORDER BY woke_at DESC LIMIT 400)", now - 7 * 864e5));
export async function diagList(who: string): Promise<Diag[]> { try { const d = await db(); return await d.getAllAsync<Diag>("SELECT * FROM diag WHERE who = ? ORDER BY woke_at DESC", who); } catch { return []; } }
