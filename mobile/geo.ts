import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";
import * as BackgroundTask from "expo-background-task";
import * as Battery from "expo-battery";
import Constants from "expo-constants";
import {
  backoffMs, classify, dwellDue, eventBody, fixBody, MAX_AGE_MS, noteFix, parseConfig, parseRegions, sendable, siteOf, toSample,
  type Region, type Sample, type ServerConfig,
} from "./geoProtocol";
import { ack, addDwell, allRows, dropDwell, dwells, enqueue, health, kvGet, kvSet, pruneQuarantine, quarantine, reschedule, updateHealth } from "./geoStore";

// 📍 Геозони об'єктів помічника (GPS-1): телефон помічає «зайшов / вийшов», СПЕРШУ зберігає подію в черзі (SQLite),
// одразу надсилає, окремо бере позицію й надсилає її відстанню до об'єкта. Координати телефона не зберігаються й не надсилаються.
// Контракт: docs/GPS-1-delivery.md. Чиста логіка — ./geoProtocol.ts (покрита тестами).
export const BASE = "https://quotecraftai-app.vercel.app";
export const GEO_TASK = "qc-geofence";
export const GEO_RETRY_TASK = "qc-geo-retry";
const TOKEN_KEY = "qc_worker_token";
const LEGACY_QUEUE_KEY = "qc_geo_queue";      // the old app's queue (with coordinates) — sent once in the old format, then deleted
const STARTED_KEY = "qc_geo_started";
const SIG_KEY = "qc_geo_sig";
// після (пере)запуску зон iOS одразу «визначає стан» кожної зони і може прислати хибний «вийшов» — ці секунди ігноруємо
const SETTLE_MS = 90 * 1000;
const FIX_TIMEOUT_MS = 20_000;               // iOS gives ~30 s in the background after a region event
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
export const APP_VERSION = `${Constants.expoConfig?.version || "0"}-gps1`;

export const getToken = () => SecureStore.getItemAsync(TOKEN_KEY, OPTS);
export const setToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t, OPTS);
export const clearToken = () => SecureStore.deleteItemAsync(TOKEN_KEY, OPTS);

const DEVICE_KEY = "qc_device_id";
const rnd = () => Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
/** постійний id цього телефона (сервер приймає події годин лише з прив'язаного телефона) */
export async function deviceId(): Promise<string> {
  let d = await SecureStore.getItemAsync(DEVICE_KEY, OPTS);
  if (!d) { d = rnd(); await SecureStore.setItemAsync(DEVICE_KEY, d, OPTS); }
  return d;
}

const CFG_KEY = "cfg", REGIONS_KEY = "regions";
const config = () => kvGet<ServerConfig>(CFG_KEY, parseConfig(null));
const regions = () => kvGet<Region[]>(REGIONS_KEY, []);

/** current position (fresh, with a timeout). Returned only to be turned into a distance — never stored. */
async function position(): Promise<Location.LocationObject | null> {
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>(res => setTimeout(() => res(null), FIX_TIMEOUT_MS)),
    ]);
  } catch { return null; }
}
const sampleFor = (p: Location.LocationObject | null, site: Region | null): Sample | null =>
  p ? toSample({ latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy, timestamp: p.timestamp }, site) : null;

// ---------- sending ----------
let flushing: Promise<void> | null = null;
/** Send everything that is due, oldest first; a position never before its own event is acknowledged. One flush at a time. */
export function flushEvents(): Promise<void> {
  if (!flushing) flushing = doFlush().finally(() => { flushing = null; });
  return flushing;
}
async function doFlush() {
  const token = await getToken();
  if (!token) return;
  const device = await deviceId();
  await sendLegacyQueue(token, device);
  // a position becomes sendable only after its own event is acknowledged → a few passes in one flush
  let offline = false;
  for (let pass = 0; pass < 3 && !offline; pass++) {
    const now = Date.now();
    const list = sendable(await allRows(), now);
    if (!list.length) break;
    let acked = false;
    for (const row of list) {
      if (now - row.createdAt > MAX_AGE_MS) { await quarantine(row.rowid!, "too old"); await updateHealth(h => ({ ...h, quarantined: h.quarantined + 1 })); continue; }
      let status: number | null = null, body: unknown = null;
      try {
        const r = await fetch(`${BASE}/api/worker-geo`, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, device, ...row.body, attempts: row.attempts }) });
        status = r.status; body = await r.json().catch(() => null);
      } catch (e) { body = { error: e instanceof Error ? e.message : "network" }; }
      const v = classify(status, body);
      const note = `${status ?? "net"} ${String((body as { code?: string; error?: string } | null)?.code || (body as { error?: string } | null)?.error || "")}`;
      if (v === "ack") { acked = true; await ack(row.rowid!); await updateHealth(h => ({ ...h, sent: h.sent + 1, lastSentAt: Date.now() })); continue; }
      if (v === "quarantine") { await quarantine(row.rowid!, note); await updateHealth(h => ({ ...h, quarantined: h.quarantined + 1, lastError: note })); continue; }
      // retry / wait_primary: keep it, try later; on a network error stop (the rest would fail too)
      await reschedule(row.rowid!, row.attempts + 1, Date.now() + backoffMs(row.attempts), note);
      await updateHealth(h => ({ ...h, retries: h.retries + 1, lastError: note }));
      if (status == null) { offline = true; break; }
    }
    if (!acked) break;
  }
  await pruneQuarantine();
}

/** The previous app version queued events WITH coordinates in SecureStore. Send them once in that old format
 *  (the server turns them into a distance in memory), then delete the old queue so no coordinates stay on the phone. */
async function sendLegacyQueue(token: string, device: string) {
  let q: Record<string, unknown>[] = [];
  try { q = JSON.parse((await SecureStore.getItemAsync(LEGACY_QUEUE_KEY, OPTS)) || "[]"); } catch { q = []; }
  if (!q.length) { await SecureStore.deleteItemAsync(LEGACY_QUEUE_KEY, OPTS).catch(() => {}); return; }
  const left: Record<string, unknown>[] = [];
  for (let i = 0; i < q.length; i++) {
    let status: number | null = null;
    try { status = (await fetch(`${BASE}/api/worker-geo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, device, ...q[i], eid: q[i].eid || rnd() }) })).status; } catch {}
    if (status == null || status === 429 || status >= 500) { left.push(...q.slice(i)); break; }
  }
  if (left.length) await SecureStore.setItemAsync(LEGACY_QUEUE_KEY, JSON.stringify(left), OPTS);
  else await SecureStore.deleteItemAsync(LEGACY_QUEUE_KEY, OPTS);
}

// ---------- a geofence wake ----------
async function onWake(id: string, event: "enter" | "exit", live: boolean) {
  const firedAt = Date.now();
  const cfg = await config();
  const site = siteOf(await regions(), id);
  const eid = rnd();
  await updateHealth(h => ({ ...h, events: h.events + 1 }));
  if (cfg.delivery === "two_step") {
    // 1) persist the bare event and send it right away — nothing waits for GPS
    await enqueue(eid, "event", eventBody({ id, event, eid, firedAt, live, appVersion: APP_VERSION }), firedAt);
    const sending = flushEvents();
    // 2) a position right after the wake, as a distance, with the same eid
    const s = sampleFor(await position(), site);
    await updateHealth(h => noteFix(h, firedAt, s));
    if (s) await enqueue(eid, "fix", fixBody({ id, event, eid, appVersion: APP_VERSION, sample: s }));
    // 3) arrival: an independent second measurement later (newer fixAt), taken at the next opportunity
    if (event === "enter") await addDwell({ eid, id, firstFixAt: s && s.fixAt >= firedAt ? s.fixAt : null, firedAt });
    await sending;
  } else {
    // with_fix (server says "off", or an old/unknown server): one complete request
    const s = sampleFor(await position(), site);
    await updateHealth(h => noteFix(h, firedAt, s));
    await enqueue(eid, "event", eventBody({ id, event, eid, firedAt, live, appVersion: APP_VERSION, sample: s }), firedAt);
  }
  await flushEvents();
}

/** Second measurements that are due (app opened, another wake, background retry). */
async function takeDueDwells() {
  const cfg = await config();
  if (cfg.delivery !== "two_step") return;
  const list = await dwells();
  if (!list.length) return;
  const now = Date.now();
  const due = list.filter(d => dwellDue(d, now, cfg) === "now");
  for (const d of list) if (dwellDue(d, now, cfg) === "expired") await dropDwell(d.eid);
  if (!due.length) return;
  const p = await position();
  const all = await regions();
  for (const d of due) {
    const s = sampleFor(p, siteOf(all, d.id));
    if (s && (d.firstFixAt == null || s.fixAt > d.firstFixAt)) await enqueue(d.eid, "fix", fixBody({ id: d.id, event: "enter", eid: d.eid, appVersion: APP_VERSION, sample: s }));
    await dropDwell(d.eid);
  }
}

TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(GEO_TASK, async ({ data, error }) => {
  if (error || !data?.region?.identifier) return;
  const event = data.eventType === Location.GeofencingEventType.Enter ? "enter" : data.eventType === Location.GeofencingEventType.Exit ? "exit" : null;
  if (!event) return;
  const started = Number((await SecureStore.getItemAsync(STARTED_KEY, OPTS)) || 0);
  const settling = Date.now() - started < SETTLE_MS;
  if (settling && event === "exit") return;
  try { await onWake(data.region.identifier, event, !settling); } catch { /* the event is in the queue if enqueue succeeded; retried later */ }
  try { await takeDueDwells(); await flushEvents(); } catch {}
});

// background retry (iOS decides when; ≥ 15 min): resend the queue and take due second measurements
TaskManager.defineTask(GEO_RETRY_TASK, async () => {
  try { await takeDueDwells(); await flushEvents(); await noteBattery(); return BackgroundTask.BackgroundTaskResult.Success; }
  catch { return BackgroundTask.BackgroundTaskResult.Failed; }
});
async function ensureRetryTask() {
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (!(await TaskManager.isTaskRegisteredAsync(GEO_RETRY_TASK))) await BackgroundTask.registerTaskAsync(GEO_RETRY_TASK, { minimumInterval: 15 });
  } catch {}
}
async function noteBattery() {
  try { const b = Math.round((await Battery.getBatteryLevelAsync()) * 100); if (b >= 0) await updateHealth(h => ({ ...h, batteryStart: h.batteryStart ?? b, batteryNow: b })); } catch {}
}

export type GeoStatus = "on" | "no-permission" | "no-sites" | "error";

/** Оновити список зон і налаштування з сервера та ввімкнути стеження за входом/виходом. */
export async function syncGeofences(): Promise<GeoStatus> {
  try {
    const token = await getToken();
    if (!token) return "error";
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== "granted") return "no-permission";
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== "granted") return "no-permission";
    await ensureRetryTask();
    await noteBattery();
    void flushEvents();                                                     // anything waiting goes out first
    const r = await fetch(`${BASE}/api/worker-geo?token=${encodeURIComponent(token)}&appVersion=${encodeURIComponent(APP_VERSION)}`);
    if (!r.ok) return "error";
    const j = await r.json();
    const cfg = parseConfig(j);
    const list = parseRegions(j, 20);
    await kvSet(CFG_KEY, cfg);
    await kvSet(REGIONS_KEY, list);
    const geo = list.map(x => ({ identifier: x.id, latitude: x.lat, longitude: x.lng, radius: x.radius, notifyOnEnter: true, notifyOnExit: true }));
    if (!geo.length) {
      if (await Location.hasStartedGeofencingAsync(GEO_TASK)) await Location.stopGeofencingAsync(GEO_TASK);
      return "no-sites";
    }
    // ті самі зони вже стоять — не перезапускаємо (перезапуск = хибні «вийшов» і скинутий стан)
    const sig = JSON.stringify(geo.map(g => [g.identifier, Math.round(g.latitude * 1e5), Math.round(g.longitude * 1e5), g.radius]));
    const running = await Location.hasStartedGeofencingAsync(GEO_TASK);
    if (!running || (await SecureStore.getItemAsync(SIG_KEY, OPTS)) !== sig) {
      await SecureStore.setItemAsync(STARTED_KEY, String(Date.now()), OPTS);
      await Location.startGeofencingAsync(GEO_TASK, geo);
      await SecureStore.setItemAsync(SIG_KEY, sig, OPTS);
    }
    // уже стоїть на об'єкті — входу в зону не буде, тож повідомити зараз (одним повним запитом: позиція вже є)
    await enterIfInside(list, cfg);
    await takeDueDwells();
    await flushEvents();
    return "on";
  } catch { return "error"; }
}

/** Phone inside a zone right now (app opened on site): one complete "enter" with the distance (no coordinates). */
async function enterIfInside(list: Region[], cfg: ServerConfig) {
  const p = await position();
  if (!p) return;
  const at = Date.now();
  for (const g of list) {
    const s = sampleFor(p, g);
    // same acceptance as the previous app (fresh, accuracy ≤ 150 m, inside the zone); the server judges the rest
    if (!s || Math.abs(at - s.fixAt) > cfg.freshSec * 1000 || s.acc > 150 || s.dist > g.radius) continue;
    const eid = rnd();
    await enqueue(eid, "event", eventBody({ id: g.id, event: "enter", eid, firedAt: at, live: false, appVersion: APP_VERSION, sample: s }), at);
    break;
  }
}

export async function stopGeofences() {
  try { if (await Location.hasStartedGeofencingAsync(GEO_TASK)) await Location.stopGeofencingAsync(GEO_TASK); } catch {}
  try { if (await TaskManager.isTaskRegisteredAsync(GEO_RETRY_TASK)) await BackgroundTask.unregisterTaskAsync(GEO_RETRY_TASK); } catch {}
}

/** Повідомити сервер, чи працює автоматичний облік (+ денний звіт «Стан GPS»; сервер поки зберігає лише статус). */
export async function reportGeoStatus(status: GeoStatus) {
  try {
    const token = await getToken();
    if (!token) return;
    const h = await health();
    const rows = await allRows();
    const gpsHealth = { ...h, queued: rows.filter(r => r.state === "pending").length, quarantine: rows.filter(r => r.state === "quarantine").length, appVersion: APP_VERSION };
    await fetch(`${BASE}/api/worker`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action: "geo_status", status, health: gpsHealth }) });
  } catch {}
}
