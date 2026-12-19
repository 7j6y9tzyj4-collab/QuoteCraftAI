import * as SQLite from "expo-sqlite";
import { assertNoCoords, emptyHealth, type Dwell, type Health, type OutboxKind, type OutboxRow } from "./geoProtocol";

// 📦 GPS-1 durable queue on the phone (SQLite). Survives app kills and reboots.
// Holds ONLY distances, accuracy, times and ids — never the phone's coordinates (assertNoCoords on every write).
// Site coordinates (job addresses from the server, not the person) are kept in `kv` for distance calculation.

let dbp: Promise<SQLite.SQLiteDatabase> | null = null;
function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbp) dbp = (async () => {
    const d = await SQLite.openDatabaseAsync("qc_geo.db");
    await d.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS outbox (rowid INTEGER PRIMARY KEY AUTOINCREMENT, eid TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'pending', created_at INTEGER NOT NULL, note TEXT);
      CREATE UNIQUE INDEX IF NOT EXISTS outbox_one ON outbox (eid, kind, created_at);
      CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS dwell (eid TEXT PRIMARY KEY, id TEXT NOT NULL, first_fix_at INTEGER, fired_at INTEGER NOT NULL);`);
    return d;
  })().catch(e => { dbp = null; throw e; });
  return dbp;
}

export async function enqueue(eid: string, kind: OutboxKind, body: Record<string, unknown>, now = Date.now()): Promise<void> {
  assertNoCoords(body);
  const d = await db();
  await d.runAsync("INSERT OR IGNORE INTO outbox (eid, kind, body, attempts, next_at, state, created_at) VALUES (?, ?, ?, 0, ?, 'pending', ?)", eid, kind, JSON.stringify(body), now, now);
}
type Raw = { rowid: number; eid: string; kind: string; body: string; attempts: number; next_at: number; state: string; created_at: number; note: string | null };
export async function allRows(): Promise<OutboxRow[]> {
  const d = await db();
  const rows = await d.getAllAsync<Raw>("SELECT rowid, eid, kind, body, attempts, next_at, state, created_at, note FROM outbox ORDER BY created_at, rowid");
  return rows.map(r => ({ rowid: r.rowid, eid: r.eid, kind: r.kind === "fix" ? "fix" : "event", body: JSON.parse(r.body), attempts: r.attempts, nextAt: r.next_at, state: r.state === "quarantine" ? "quarantine" : "pending", createdAt: r.created_at, note: r.note || undefined }));
}
export async function ack(rowid: number) { const d = await db(); await d.runAsync("DELETE FROM outbox WHERE rowid = ?", rowid); }
export async function reschedule(rowid: number, attempts: number, nextAt: number, note: string) {
  const d = await db(); await d.runAsync("UPDATE outbox SET attempts = ?, next_at = ?, note = ? WHERE rowid = ?", attempts, nextAt, note.slice(0, 200), rowid);
}
export async function quarantine(rowid: number, note: string) {
  const d = await db(); await d.runAsync("UPDATE outbox SET state = 'quarantine', note = ? WHERE rowid = ?", note.slice(0, 200), rowid);
}
/** quarantined rows are kept a week for the health report, then removed */
export async function pruneQuarantine(now = Date.now()) {
  const d = await db(); await d.runAsync("DELETE FROM outbox WHERE state = 'quarantine' AND created_at < ?", now - 7 * 864e5);
}

export async function kvGet<T>(k: string, empty: T): Promise<T> {
  try { const d = await db(); const r = await d.getFirstAsync<{ v: string }>("SELECT v FROM kv WHERE k = ?", k); return r ? (JSON.parse(r.v) as T) : empty; } catch { return empty; }
}
export async function kvSet(k: string, v: unknown) { const d = await db(); await d.runAsync("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", k, JSON.stringify(v)); }

export async function addDwell(x: Dwell) { const d = await db(); await d.runAsync("INSERT OR REPLACE INTO dwell (eid, id, first_fix_at, fired_at) VALUES (?, ?, ?, ?)", x.eid, x.id, x.firstFixAt, x.firedAt); }
export async function dwells(): Promise<Dwell[]> {
  const d = await db();
  return (await d.getAllAsync<{ eid: string; id: string; first_fix_at: number | null; fired_at: number }>("SELECT eid, id, first_fix_at, fired_at FROM dwell"))
    .map(r => ({ eid: r.eid, id: r.id, firstFixAt: r.first_fix_at, firedAt: r.fired_at }));
}
export async function dropDwell(eid: string) { const d = await db(); await d.runAsync("DELETE FROM dwell WHERE eid = ?", eid); }

const HEALTH = "health";
const today = () => new Date().toISOString().slice(0, 10);
export async function health(): Promise<Health> {
  const h = await kvGet<Health | null>(HEALTH, null);
  return h && h.day === today() ? h : emptyHealth(today());   // a fresh report each day
}
export async function updateHealth(f: (h: Health) => Health) { try { await kvSet(HEALTH, f(await health())); } catch { /* health is best effort */ } }
