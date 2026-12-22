import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";
import * as BackgroundTask from "expo-background-task";
import * as Battery from "expo-battery";
import NetInfo from "@react-native-community/netinfo";
import Constants from "expo-constants";
import {
  backoffMs, classify, dwellDue, primaryCode, eventBody, fixBody, legacyStatus, MAX_PRIMARY_WAITS, nextStep, noteFix, ownerKey, parseConfig, parseLegacy, parseRegions, zoneGate, zoneKey, zoneSig, type ZoneLast,
  sampleFields, siteOf, stableLegacy, toSample, type Region, type Sample, type ServerConfig, SETTLE_MS,
} from "./geoProtocol";
import * as S from "./geoStore";

// 📍 Геозони об'єктів помічника (GPS-1). При пробудженні геозони подію СПЕРШУ записано в чергу (SQLite), і лише потім
// телефон бере позицію й перетворює її на відстань до об'єкта. Черга йде строго по хронології: наступна подія не
// обганяє першу позицію попередньої. Координати телефона й токен посилання в черзі не зберігаються.
// Контракт: docs/GPS-1-delivery.md. Чиста логіка — ./geoProtocol.ts (покрита тестами).
export const BASE = "https://quotecraftai-app.vercel.app";
export const GEO_TASK = "qc-geofence";
export const GEO_RETRY_TASK = "qc-geo-retry";
/** GPS-7b: a SHORT background location session after an arrival, only to take the independent second measurement
 *  (iOS "Always" + location background mode). Stops as soon as no second measurement is pending (≤ 10 min). */
export const GEO_DWELL_TASK = "qc-geo-dwell";
const TOKEN_KEY = "qc_worker_token";
const LEGACY_QUEUE_KEY = "qc_geo_queue";        // the old app's queue (WITH coordinates), SecureStore
const LEGACY_OWNER_KEY = "qc_geo_queue_owner";  // whose it is: bound once, to the link signed in when this version first runs
const FIRST_RUN_KEY = "qc_geo_gps1_first_run";  // set once this version has run (binding decided)
const STARTED_KEY = "qc_geo_started";
const SIG_KEY = "qc_geo_sig";
const FIX_TIMEOUT_MS = 20_000;                 // iOS gives ~30 s in the background after a region event
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
export const APP_VERSION = `${Constants.expoConfig?.version || "0"}-gps1`;

export const getToken = () => SecureStore.getItemAsync(TOKEN_KEY, OPTS);
export const setToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t, OPTS);
/** sign-out: the link token goes, the queued events stay (bound to that person; sent when the same link signs in again) */
export const clearToken = () => SecureStore.deleteItemAsync(TOKEN_KEY, OPTS);
/** GPS-7b: the owner's service GPS token (from /api/owner-geo/link via the site). Kept apart from the helper token. */
const OWNER_GPS_KEY = "qc_owner_gps_token";
export const getOwnerGpsToken = () => SecureStore.getItemAsync(OWNER_GPS_KEY, OPTS);
export const setOwnerGpsToken = (t: string) => SecureStore.setItemAsync(OWNER_GPS_KEY, t, OPTS);
export const clearOwnerGpsToken = () => SecureStore.deleteItemAsync(OWNER_GPS_KEY, OPTS);
/** The token GPS works with: a helper's link in helper mode, otherwise the owner's service GPS token. Both are readable in the
 *  background (AFTER_FIRST_UNLOCK); the app never holds both (sign-out clears both, owner mode starts after sign-out). */
export async function gpsToken(): Promise<string | null> {
  const w = await getToken();
  if (w) return w;
  return await getOwnerGpsToken();
}
/** GPS-7b: one set of zones for the whole app. In owner mode the old owner reminders hook into the same geofence wakes
 *  (ownerGeo.ts registers this) instead of running a second set of zones. */
let wakeHook: ((id: string, event: "enter" | "exit") => Promise<void>) | null = null;
export function setWakeHook(fn: typeof wakeHook) { wakeHook = fn; }

const DEVICE_KEY = "qc_device_id";
const rnd = () => Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
/** постійний id цього телефона (сервер приймає події годин лише з прив'язаного телефона) */
export async function deviceId(): Promise<string> {
  let d = await SecureStore.getItemAsync(DEVICE_KEY, OPTS);
  if (!d) { d = rnd(); await SecureStore.setItemAsync(DEVICE_KEY, d, OPTS); }
  return d;
}

const config = (who: string) => S.kvGet<ServerConfig>(who, "cfg", parseConfig(null));
const regions = (who: string) => S.kvGet<Region[]>(who, "regions", []);
let seqN = 0;
/** timeline position: the wake time, unique within this process */
const seqOf = (t: number) => t + (seqN = (seqN + 1) % 1000) / 1e6;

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
let again = false;
/** Deliver the current person's queue strictly in timeline order. One flush at a time; a call during a flush runs one more pass after it. */
export function flushEvents(): Promise<void> {
  if (flushing) { again = true; return flushing; }
  flushing = (async () => {
    try { do { again = false; await doFlush(); } while (again); }
    finally { flushing = null; }
  })();
  return flushing;
}

async function post(token: string, device: string, body: Record<string, unknown>): Promise<{ status: number | null; json: unknown }> {
  try {
    const r = await fetch(`${BASE}/api/worker-geo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, device, ...body }) });
    let json: unknown = null;
    try { json = await r.json(); } catch { json = null; }
    return { status: r.status, json };
  } catch { return { status: null, json: null }; }
}

async function doFlush() {
  const token = await gpsToken();
  if (!token) return;                                    // signed out: nothing is sent, nothing is deleted
  const who = ownerKey(token);
  const device = await deviceId();
  await bindLegacyQueue();
  await sendLegacyQueue(token, device, who);
  const cfg = await config(who);
  if (!cfg.supported) return;                            // the server does not speak GPS-1 yet → keep everything queued
  for (let guard = 0; guard < 500; guard++) {
    const now = Date.now();
    const st = nextStep(await S.rows(who), who, now);
    if (st.kind === "idle" || st.kind === "wait") break;
    const row = st.row;
    if (st.kind === "too_old") { await S.quarantine(row, "too old"); await S.updateHealth(who, h => ({ ...h, quarantined: h.quarantined + 1 })); continue; }
    if (st.kind === "fix_timeout") { await S.noFix(who, row.eid); continue; }
    if (st.kind === "cleanup") { await S.remove(row.rowid!); continue; }
    if (st.kind === "orphan_fix") { await S.quarantine(row, "event rejected"); continue; }
    const { status, json } = await post(token, device, { ...row.body, attempts: row.attempts });
    const v = classify(status, json);
    const j = json as { code?: string; error?: string } | null;
    const note = `${status ?? "net"} ${String(j?.code || j?.error || (status && status < 300 ? "unconfirmed" : ""))}`;
    if (v === "ack") { await S.acked(row); await S.updateHealth(who, h => ({ ...h, sent: h.sent + 1, lastSentAt: Date.now() })); continue; }
    if (v === "quarantine") { await S.quarantine(row, note); await S.updateHealth(who, h => ({ ...h, quarantined: h.quarantined + 1, lastError: note })); continue; }
    // a position whose event the server does not know (primary_missing) — counted separately; after several such
    // answers → quarantine so the line moves on. Network / 429 / 5xx / primary_pending never use up this limit (S4).
    const missing = v === "wait_primary" && primaryCode(json) === "missing";
    const misses = (row.misses || 0) + (missing ? 1 : 0);
    if (missing && row.kind === "fix" && misses >= MAX_PRIMARY_WAITS) { await S.quarantine(row, note); continue; }
    // retry / wait_primary: the row keeps its place; nothing later may overtake it → stop this flush
    await S.reschedule(row.rowid!, row.attempts + 1, Date.now() + backoffMs(row.attempts), status == null ? "net" : note, missing ? misses : undefined);
    await S.updateHealth(who, h => ({ ...h, retries: h.retries + 1, lastError: note }));
    break;
  }
  await S.pruneQuarantine();
  await armRetryTimer(who);
}

/** While the app's JS runs, retry when the earliest waiting row becomes due (iOS may suspend this timer in the background;
 *  the background task, the next wake and the next foreground cover that). */
let retryTimer: ReturnType<typeof setTimeout> | null = null;
async function armRetryTimer(who: string) {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  const due = await S.nextDue(who);
  if (due == null) return;
  retryTimer = setTimeout(() => { retryTimer = null; void flushEvents(); }, Math.max(1000, due - Date.now()));
}

/** The previous app version kept a queue WITH coordinates in SecureStore. It belongs to the link that was signed in when this
 *  version first ran (bound once). Sent once in the old format (the server turns it into a distance in memory), then deleted.
 *  A read error or broken JSON never deletes it; it is never sent under another person's token. */
async function sendLegacyQueue(token: string, device: string, who: string) {
  let raw: string | null = null, failed = false;
  try { raw = await SecureStore.getItemAsync(LEGACY_QUEUE_KEY, OPTS); } catch { failed = true; }
  const lr = parseLegacy(raw, failed);
  if (lr.kind === "absent" || lr.kind === "error" || lr.kind === "corrupt") return;
  let owner: string | null = null;
  try { owner = await SecureStore.getItemAsync(LEGACY_OWNER_KEY, OPTS); } catch { return; }
  // not bound yet (binding runs at app start) or bound to someone else / to nobody ("orphan") → never under this token
  if (!owner || owner !== who) return;
  if (lr.kind === "empty") { await SecureStore.deleteItemAsync(LEGACY_QUEUE_KEY, OPTS); await SecureStore.deleteItemAsync(LEGACY_OWNER_KEY, OPTS); return; }
  // stable eids first (persisted), so a retry is recognised as the same event
  const st = stableLegacy(lr.items, rnd);
  if (st.changed) { try { await SecureStore.setItemAsync(LEGACY_QUEUE_KEY, JSON.stringify(st.items), OPTS); } catch { return; } }
  const left: Record<string, unknown>[] = [];
  let dropped = 0;
  for (let i = 0; i < st.items.length; i++) {
    const { status, json } = await post(token, device, st.items[i]);
    const v = classify(status, json);
    if (v === "ack") continue;                                        // explicit {ok:true}
    if (v === "quarantine") { dropped++; continue; }                  // 4xx: cannot succeed (as the old app did) — counted in health
    left.push(...st.items.slice(i)); break;                           // network / 429 / 5xx / 409 / no confirmation → keep, retry later
  }
  if (dropped) await S.updateHealth(who, h => ({ ...h, legacyDropped: (h.legacyDropped || 0) + dropped }));
  if (left.length) await SecureStore.setItemAsync(LEGACY_QUEUE_KEY, JSON.stringify(left), OPTS);
  else { await SecureStore.deleteItemAsync(LEGACY_QUEUE_KEY, OPTS); await SecureStore.deleteItemAsync(LEGACY_OWNER_KEY, OPTS); }
}

/** Bind the old queue to whoever was signed in BEFORE this version first ran. The candidate is read ONCE, at module load
 *  (before any sign-in/out in the UI); retries after a read error reuse that same candidate — never a later sign-in (R3).
 *  No link signed in then → "orphan". The first-run marker makes the decision permanent across restarts:
 *  a later start with no binding but with the marker set → "orphan", never the person signed in at that later time. */
const startupToken: Promise<string | null | undefined> = (async () => { try { return await getToken(); } catch { return undefined; } })();
let legacyBound: Promise<void> | null = null;
export function bindLegacyQueue(): Promise<void> {
  if (!legacyBound) legacyBound = (async () => {
    try {
      const owner = await SecureStore.getItemAsync(LEGACY_OWNER_KEY, OPTS);
      if (owner) return;
      const firstRunDone = await SecureStore.getItemAsync(FIRST_RUN_KEY, OPTS);
      const tok = await startupToken;
      if (tok === undefined) throw new Error("startup token unreadable");   // undecidable now → retry later with the same candidate
      const candidate = firstRunDone ? "orphan" : tok ? ownerKey(tok) : "orphan";
      await SecureStore.setItemAsync(LEGACY_OWNER_KEY, candidate, OPTS);
      await SecureStore.setItemAsync(FIRST_RUN_KEY, "1", OPTS);
    } catch { legacyBound = null; }   // nothing deleted; the old queue simply waits
  })();
  return legacyBound;
}
void bindLegacyQueue();

// ---------- a geofence wake ----------
/** @returns false when the event was not a real change of this zone (dropped before the queue) */
export async function onWake(id: string, event: "enter" | "exit", live: boolean): Promise<boolean> {
  const firedAt = Date.now();
  const token = await gpsToken();
  if (!token) return false;
  const who = ownerKey(token);
  if (!(await passGate(who, id, event, firedAt))) return false;
  const cfg = await config(who);
  const site = siteOf(await regions(who), id);
  const eid = rnd();
  const seq = seqOf(firedAt);
  const twoStep = cfg.delivery === "two_step";
  // 1) the event is persisted FIRST (no position yet) — if iOS ends the app now, it is still in the queue
  await S.addEvent(who, eid, eventBody({ id, event, eid, firedAt, live, appVersion: APP_VERSION }), { firedAt, seq, hold: !twoStep, fixState: "acquiring" });
  await S.updateHealth(who, h => ({ ...h, events: h.events + 1 }));
  const sending = twoStep ? flushEvents() : null;          // two-step: the bare event goes out at once
  // 2) position → a distance for this site
  const s = sampleFor(await position(), site);
  await S.updateHealth(who, h => noteFix(h, firedAt, s));
  if (!s) await S.noFix(who, eid);
  else if (twoStep) { if (!(await S.addFix(who, eid, fixBody({ id, event, eid, appVersion: APP_VERSION, sample: s }), { seq: seq + 0.0005, firedAt, first: true }))) await S.noFix(who, eid); }
  else await S.attachSample(who, eid, sampleFields(s));
  // 3) arrival: an independent second measurement later (newer fixAt), at the next opportunity
  if (twoStep && event === "enter") { await S.addDwell(who, { eid, id, firstFixAt: s && s.fixAt >= firedAt ? s.fixAt : null, firedAt }); await startDwellWatch(); }
  if (sending) await sending;
  await flushEvents();
  return true;
}

/** Last known state of each zone (by zoneKey). Only a change of state is sent: the same arrival reported again (app opened,
 *  zones restarted) and a "left" from a zone the phone was never in right after a restart are dropped here. */
function passGate(who: string, id: string, event: "enter" | "exit", now: number): Promise<boolean> {
  // one at a time: after a restart iOS reports all zones at once, and each report reads and writes the same map
  const run = gateQueue.then(() => checkGate(who, id, event, now));
  gateQueue = run.then(() => {}, () => {});
  return run;
}
let gateQueue: Promise<void> = Promise.resolve();
async function checkGate(who: string, id: string, event: "enter" | "exit", now: number): Promise<boolean> {
  try {
    const last = await S.kvGet<Record<string, ZoneLast>>(who, "zoneLast", {});
    const key = zoneKey(id);
    const started = Number((await SecureStore.getItemAsync(STARTED_KEY, OPTS)) || 0);
    const g = zoneGate(last[key], event, now, started);
    if (g !== "send") {
      await S.updateHealth(who, h => ({ ...h, dupDropped: (h.dupDropped || 0) + 1 }));
      // a dropped start-up "left" of an unknown zone is remembered: one start-up report per zone, any later "left" is sent
      if (g === "initial_exit") { last[key] = { event, at: now, startup: true }; await S.kvSet(who, "zoneLast", last); }
      return false;
    }
    last[key] = { event, at: now };
    await S.kvSet(who, "zoneLast", last);
  } catch { /* state unreadable → send (the server decides) */ }
  return true;
}

/** Second measurements that are due (app opened, another wake, background retry). */
export async function takeDueDwells(given?: Location.LocationObject | null) {
  const token = await gpsToken();
  if (!token) { await stopDwellWatch(); return; }
  const who = ownerKey(token);
  const cfg = await config(who);
  if (cfg.delivery !== "two_step") { await stopDwellWatch(); return; }
  const list = await S.dwells(who);
  if (!list.length) { await stopDwellWatch(); return; }
  const now = Date.now();
  for (const d of list) if (dwellDue(d, now, cfg) === "expired") {
    await S.dropDwell(who, d.eid);
    await S.updateHealth(who, h => ({ ...h, dwellMissed: (h.dwellMissed || 0) + 1 }));   // no second measurement → manual review
  }
  const due = list.filter(d => dwellDue(d, now, cfg) === "now");
  if (due.length) {
    // the background session's own position when it is fresh, else a new measurement — never weaker than before (the server judges)
    const p = given && Math.abs(now - given.timestamp) <= cfg.freshSec * 1000 ? given : await position();
    const all = await regions(who);
    for (const d of due) {
      const s = sampleFor(p, siteOf(all, d.id));
      if (s && (d.firstFixAt == null || s.fixAt > d.firstFixAt)) {
        if (await S.addFix(who, d.eid, fixBody({ id: d.id, event: "enter", eid: d.eid, appVersion: APP_VERSION, sample: s }), { seq: seqOf(s.fixAt), firedAt: d.firedAt, first: false }))
          await S.updateHealth(who, h => ({ ...h, dwellSent: (h.dwellSent || 0) + 1 }));
      } else await S.updateHealth(who, h => ({ ...h, dwellMissed: (h.dwellMissed || 0) + 1 }));
      await S.dropDwell(who, d.eid);
    }
  }
  if (!(await S.dwells(who)).length) await stopDwellWatch();
}

/** start the short session (no-op if running or not allowed; then the next wake / app open / background retry takes it) */
async function startDwellWatch() {
  try {
    if (await Location.hasStartedLocationUpdatesAsync(GEO_DWELL_TASK)) return;
    await Location.startLocationUpdatesAsync(GEO_DWELL_TASK, { accuracy: Location.Accuracy.High, timeInterval: 60_000, distanceInterval: 0,
      pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: false });
  } catch { /* iOS refused: the second measurement falls back to the next opportunity, else manual confirmation */ }
}
export async function stopDwellWatch() {
  try { if (await Location.hasStartedLocationUpdatesAsync(GEO_DWELL_TASK)) await Location.stopLocationUpdatesAsync(GEO_DWELL_TASK); } catch {}
}
TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(GEO_DWELL_TASK, async ({ data, error }) => {
  if (error) return;
  const locs = data?.locations || [];
  try { await takeDueDwells(locs.length ? locs[locs.length - 1] : null); await flushEvents(); } catch {}
});

TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(GEO_TASK, async ({ data, error }) => {
  if (error || !data?.region?.identifier) return;
  const event = data.eventType === Location.GeofencingEventType.Enter ? "enter" : data.eventType === Location.GeofencingEventType.Exit ? "exit" : null;
  if (!event) return;
  const started = Number((await SecureStore.getItemAsync(STARTED_KEY, OPTS)) || 0);
  const settling = Date.now() - started < SETTLE_MS;
  // zoneGate decides (never the clock alone): a "left" while the zones settle is dropped for zones the phone was not in,
  // and sent for the zone it was in — that is a real departure
  let real = false;
  try { real = await onWake(data.region.identifier, event, !settling); } catch { /* the event row is written first; retried later */ }
  if (settling && event === "exit" && !real) return;   // start-up noise: no owner reminder either
  // owner mode: the reminders ("you are at the client" / "you left") ride on the same wake — no second set of zones
  if (wakeHook) try { if (!(await getToken()) && (await getOwnerGpsToken())) await wakeHook(data.region.identifier, event); } catch {}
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
  try {
    const token = await gpsToken(); if (!token) return;
    const b = Math.round((await Battery.getBatteryLevelAsync()) * 100);
    if (b >= 0) await S.updateHealth(ownerKey(token), h => ({ ...h, batteryStart: h.batteryStart ?? b, batteryNow: b }));
  } catch {}
}

// network back (while iOS lets the app run) → send at once
let netSub: (() => void) | null = null;
let wasOnline = true;
export function watchNetwork() {
  if (netSub) return;
  netSub = NetInfo.addEventListener(st => {
    const online = !!st.isConnected && st.isInternetReachable !== false;
    if (online && !wasOnline) void (async () => { try { const t = await gpsToken(); if (t) await S.networkBack(ownerKey(t)); } catch {} await flushEvents(); })();
    wasOnline = online;
  });
}

export type GeoStatus = "on" | "no-permission" | "no-sites" | "error";
/** HTTP status of the last zones request (null = no answer) — the owner falls back to the old reminders on 404/426 */
export let lastZonesHttp: number | null = null;

/** Оновити список зон і налаштування з сервера та ввімкнути стеження за входом/виходом. */
export async function syncGeofences(): Promise<GeoStatus> {
  try {
    const token = await gpsToken();
    if (!token) return "error";
    const who = ownerKey(token);
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== "granted") return "no-permission";
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== "granted") return "no-permission";
    watchNetwork();
    await ensureRetryTask();
    await noteBattery();
    lastZonesHttp = null;
    const r = await fetch(`${BASE}/api/worker-geo?token=${encodeURIComponent(token)}&appVersion=${encodeURIComponent(APP_VERSION)}`);
    lastZonesHttp = r.status;
    if (!r.ok) { void flushEvents(); return "error"; }
    const j = await r.json();
    const cfg = parseConfig(j);
    const list = parseRegions(j, 20);
    await S.kvSet(who, "cfg", cfg);
    await S.kvSet(who, "regions", list);
    void flushEvents();
    const geo = list.map(x => ({ identifier: x.id, latitude: x.lat, longitude: x.lng, radius: x.radius, notifyOnEnter: true, notifyOnExit: true }));
    if (!geo.length) {
      if (await Location.hasStartedGeofencingAsync(GEO_TASK)) await Location.stopGeofencingAsync(GEO_TASK);
      return "no-sites";
    }
    // ті самі зони вже стоять — не перезапускаємо (перезапуск = хибні «вийшов» і скинутий стан)
    const sig = zoneSig(geo);
    const running = await Location.hasStartedGeofencingAsync(GEO_TASK);
    if (!running || (await SecureStore.getItemAsync(SIG_KEY, OPTS)) !== sig) {
      await SecureStore.setItemAsync(STARTED_KEY, String(Date.now()), OPTS);
      await Location.startGeofencingAsync(GEO_TASK, geo);
      await SecureStore.setItemAsync(SIG_KEY, sig, OPTS);
    }
    // уже стоїть на об'єкті — входу в зону не буде, тож повідомити зараз (одним повним запитом: позиція вже є)
    await enterIfInside(who, list, cfg);
    await takeDueDwells();
    await flushEvents();
    return "on";
  } catch { return "error"; }
}

/** Phone inside a zone right now (app opened on site): one complete "enter" with the distance (no coordinates). */
async function enterIfInside(who: string, list: Region[], cfg: ServerConfig) {
  if (!cfg.supported) return;
  const p = await position();
  if (!p) return;
  const at = Date.now();
  for (const g of list) {
    const s = sampleFor(p, g);
    // same acceptance as the previous app (fresh, accuracy ≤ 150 m, inside the zone); the server judges the rest
    if (!s || Math.abs(at - s.fixAt) > cfg.freshSec * 1000 || s.acc > 150 || s.dist > g.radius) continue;
    if (!(await passGate(who, g.id, "enter", at))) break;   // already reported inside this zone → not again on every app open
    const eid = rnd();
    await S.addEvent(who, eid, eventBody({ id: g.id, event: "enter", eid, firedAt: at, live: false, appVersion: APP_VERSION, sample: s }), { firedAt: at, seq: seqOf(at), hold: false, fixState: "queued" });
    // the same independent second measurement as after a geofence arrival (GPS-7b)
    if (cfg.delivery === "two_step") { await S.addDwell(who, { eid, id: g.id, firstFixAt: s.fixAt, firedAt: at }); await startDwellWatch(); }
    break;
  }
}

export async function stopGeofences() {
  try { if (await Location.hasStartedGeofencingAsync(GEO_TASK)) await Location.stopGeofencingAsync(GEO_TASK); } catch {}
  await stopDwellWatch();
  try { if (await TaskManager.isTaskRegisteredAsync(GEO_RETRY_TASK)) await BackgroundTask.unregisterTaskAsync(GEO_RETRY_TASK); } catch {}
}

/** Повідомити сервер, чи працює автоматичний облік (+ денний звіт «Стан GPS»; сервер поки зберігає лише статус). */
export async function reportGeoStatus(status: GeoStatus) {
  try {
    const token = await getToken();                       // helper only (the owner's token is refused by /api/worker)
    if (!token) return;
    const who = ownerKey(token);
    const h = await S.health(who);
    const rs = await S.rows(who);
    let raw: string | null = null, failed = false, owner: string | null = null;
    try { raw = await SecureStore.getItemAsync(LEGACY_QUEUE_KEY, OPTS); owner = await SecureStore.getItemAsync(LEGACY_OWNER_KEY, OPTS); } catch { failed = true; }
    const legacy = legacyStatus(parseLegacy(raw, failed), owner, who);
    const gpsHealth = { ...h, queued: rs.filter(r => r.state === "pending").length, quarantine: rs.filter(r => r.state === "quarantine").length, legacy, appVersion: APP_VERSION };
    await fetch(`${BASE}/api/worker`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action: "geo_status", status, health: gpsHealth }) });
  } catch {}
}
