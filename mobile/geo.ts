import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";
import * as BackgroundTask from "expo-background-task";
import * as Battery from "expo-battery";
import NetInfo from "@react-native-community/netinfo";
import Constants from "expo-constants";
import {
  appVersionOf, arrivedSince, backoffMs, classify, dwellDue, isFarNoise, primaryCode, provesClosed, sameSite, waitReason, eventBody, fixBody, legacyStatus, MAX_PRIMARY_WAITS, nextStep, noteFix, ownerKey, parseConfig, parseLegacy, parseRegions, zoneGate, zoneKey, zoneSig, type ZoneClosed, type ZoneLast,
  sampleFields, siteOf, stableLegacy, toSample, type Region, type Sample, type ServerConfig, SETTLE_MS,
} from "./geoProtocol";
import * as S from "./geoStore";
import { bgHistory, buildNumber, holdBackground, type BgHold } from "./modules/qc-bg";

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
export const APP_VERSION = appVersionOf(Constants.expoConfig?.version || "0", buildNumber());
/** When this JS process started. iOS restarts a terminated app for a zone event; expo-location then reports EVERY zone again. */
const PROCESS_AT = Date.now();

export const getToken = () => SecureStore.getItemAsync(TOKEN_KEY, OPTS);
export const setToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t, OPTS);
/** sign-out: the link token goes, the queued events stay (bound to that person; sent when the same link signs in again) */
export const clearToken = () => { burst = null; return SecureStore.deleteItemAsync(TOKEN_KEY, OPTS); };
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
let lastSeq = 0;
/** Timeline position of an event: the wake time, strictly after the previous event of this process. The step is larger than the
 *  distance of a first position from its event (+0.0005), so of two events in the same millisecond the second one never
 *  gets between the first one and its position. (Steps below 0.00025 are lost: these numbers are ~1.8e12.) */
const seqOf = (t: number) => (lastSeq = t > lastSeq || lastSeq - t > 1 ? t : lastSeq + 0.001);

/** current position (fresh, with a timeout). Returned only to be turned into a distance — never stored. */
async function position(): Promise<Location.LocationObject | null> {
  try {
    return await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>(res => setTimeout(() => res(null), FIX_TIMEOUT_MS)),
    ]);
  } catch { return null; }
}
/** One measurement for a burst of simultaneous wakes: a wake within this time of its start shares it. The position lives only in
 *  memory, only this long. Second measurements (dwell) never use it — they need their own, later one. */
const BURST_MS = 3000;
let burst: { at: number; p: Promise<Location.LocationObject | null> } | null = null;
function burstPosition(firedAt: number): Promise<Location.LocationObject | null> {
  if (burst && firedAt >= burst.at && firedAt - burst.at < BURST_MS) return burst.p;
  const mine = { at: firedAt, p: position() };
  burst = mine;
  const forget = () => { if (burst === mine) burst = null; };
  void mine.p.then(p => { if (!p) forget(); });      // no position: the next wake tries again
  setTimeout(forget, BURST_MS);
  return mine.p;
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
    if (st.kind === "wait") { await S.diagWait(who, waitReason(st.row, now), now); break; }
    if (st.kind === "idle") break;
    const row = st.row;
    if (st.kind === "too_old") { await S.quarantine(row, "too old"); await S.diagOutcome(who, row.eid, "too old"); await S.updateHealth(who, h => ({ ...h, quarantined: h.quarantined + 1 })); continue; }
    if (st.kind === "fix_timeout") { await S.noFix(who, row.eid); continue; }
    if (st.kind === "cleanup") { await S.remove(row.rowid!); continue; }
    if (st.kind === "orphan_fix") { await S.quarantine(row, "event rejected"); continue; }
    await S.diagSend(row, now);
    const { status, json } = await post(token, device, { ...row.body, attempts: row.attempts });
    const v = classify(status, json);
    const j = json as { code?: string; error?: string } | null;
    const note = `${status ?? "net"} ${String(j?.code || j?.error || (status && status < 300 ? "unconfirmed" : ""))}`;
    if (v === "ack") {
      // before the row leaves the queue: a crash in between repeats the request, never loses the server's answer
      if (row.body.event === "exit" && provesClosed(json)) await noteClosed(who, String(row.body.id || ""), row.firedAt);
      await S.acked(row); await S.diagAck(row, Date.now()); await S.updateHealth(who, h => ({ ...h, sent: h.sent + 1, lastSentAt: Date.now() })); continue; }
    if (v === "quarantine") { await S.quarantine(row, note); await S.diagOutcome(who, row.eid, `rejected ${note}`.slice(0, 80)); await S.updateHealth(who, h => ({ ...h, quarantined: h.quarantined + 1, lastError: note })); continue; }
    // a position whose event the server does not know (primary_missing) — counted separately; after several such
    // answers → quarantine so the line moves on. Network / 429 / 5xx / primary_pending never use up this limit (S4).
    const missing = v === "wait_primary" && primaryCode(json) === "missing";
    const misses = (row.misses || 0) + (missing ? 1 : 0);
    if (missing && row.kind === "fix" && misses >= MAX_PRIMARY_WAITS) { await S.quarantine(row, note); continue; }
    // retry / wait_primary: the row keeps its place; nothing later may overtake it → stop this flush
    await S.reschedule(row.rowid!, row.attempts + 1, Date.now() + backoffMs(row.attempts), status == null ? "net" : note, missing ? misses : undefined);
    await S.diagWait(who, `backoff after ${status == null ? "net" : note}`.slice(0, 60), Date.now());
    await S.updateHealth(who, h => ({ ...h, retries: h.retries + 1, lastError: note }));
    break;
  }
  await S.pruneQuarantine();
  await S.diagPrune();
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
export async function onWake(id: string, event: "enter" | "exit", live: boolean, bg: string | null = null): Promise<boolean> {
  const firedAt = Date.now();
  const token = await gpsToken();
  if (!token) return false;
  const who = ownerKey(token);
  const gate = await passGate(who, id, event, firedAt);
  if (gate === "drop") return false;
  const check = gate === "check_far";
  const cfg = await config(who);
  const site = siteOf(await regions(who), id);
  const eid = rnd();
  const seq = seqOf(firedAt);
  const twoStep = cfg.delivery === "two_step";
  // 1) the event is persisted FIRST (no position yet) — if iOS ends the app now, it is still in the queue
  await S.addEvent(who, eid, eventBody({ id, event, eid, firedAt, live, appVersion: APP_VERSION }), { firedAt, seq, hold: !twoStep || check, fixState: "acquiring" });
  await S.diagWake(who, eid, { event, zone: id, app: APP_VERSION, bg, wokeAt: firedAt, savedAt: Date.now() });
  await S.updateHealth(who, h => ({ ...h, events: h.events + 1 }));
  const sending = twoStep ? flushEvents() : null;          // two-step: the bare event goes out at once
  // 2) position → a distance for this site
  const s = sampleFor(await burstPosition(firedAt), site);
  await S.diagFix(who, eid, s ? s.fixAt : null, Date.now());
  // a zone the server has already closed, reported again after a restart from kilometres away: a state report, not a departure.
  // Anything else — no position, an inaccurate one, near the site — goes to the server as before.
  if (check && site && isFarNoise(s, firedAt, Date.now(), cfg, site.radius) && await S.dropHeld(who, eid)) {
    await S.diagOutcome(who, eid, "start-up report of a far closed zone");
    await S.updateHealth(who, h => ({ ...h, dupDropped: (h.dupDropped || 0) + 1 }));
    if (sending) await sending;
    await flushEvents();
    return false;
  }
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

/** Last known state of each zone (by zoneKey), and which zones the SERVER has answered to be without an open shift.
 *  Only a repeated arrival is dropped here; a "left" is at most held for its position ("check_far", see zoneGate). */
function passGate(who: string, id: string, event: "enter" | "exit", now: number): Promise<"send" | "check_far" | "drop"> {
  // one at a time: after a restart iOS reports all zones at once, and each report reads and writes the same map
  return inGate(() => checkGate(who, id, event, now));
}
let gateQueue: Promise<void> = Promise.resolve();
function inGate<T>(f: () => Promise<T>): Promise<T> {
  const run = gateQueue.then(f);
  gateQueue = run.then(() => {}, () => {});
  return run;
}
type Zones<T> = Record<string, T>;
async function checkGate(who: string, id: string, event: "enter" | "exit", now: number): Promise<"send" | "check_far" | "drop"> {
  try {
    const last = await S.kvGet<Zones<ZoneLast>>(who, "zoneLast", {});
    const closed = await S.kvGet<Zones<ZoneClosed>>(who, "zoneClosed", {});
    const key = zoneKey(id);
    const started = Number((await SecureStore.getItemAsync(STARTED_KEY, OPTS)) || 0);
    // an arrival cancels the server's "no shift here" for every zone id of this place (A,A2 also cancels A), and first:
    // if a later write fails, the zone is simply not filtered
    if (event === "enter") {
      const stale = Object.keys(closed).filter(k => sameSite(k, id));
      if (stale.length) { for (const k of stale) delete closed[k]; await S.kvSet(who, "zoneClosed", closed); }
    }
    const proof = closed[key] && !arrivedSince(last, id, closed[key].at) ? closed[key] : null;
    const g = zoneGate(last[key], event, now, started, proof, PROCESS_AT);
    if (g === "dup_enter") {
      await S.updateHealth(who, h => ({ ...h, dupDropped: (h.dupDropped || 0) + 1 }));
      return "drop";
    }
    last[key] = { event, at: now };
    await S.kvSet(who, "zoneLast", last);
    return g === "check_far" ? "check_far" : "send";
  } catch { return "send"; /* state unreadable → send (the server decides) */ }
}
/** the server answered a departure: no shift of this zone is on. Not kept when the person has arrived there since,
 *  also under another list of projects — the answer may come late (the departure waited in the queue). */
async function noteClosed(who: string, id: string, at: number) {
  try {
    await inGate(async () => {
      const key = zoneKey(id);
      const last = await S.kvGet<Zones<ZoneLast>>(who, "zoneLast", {});
      if (!key || arrivedSince(last, id, at)) return;
      const closed = await S.kvGet<Zones<ZoneClosed>>(who, "zoneClosed", {});
      closed[key] = { at };
      await S.kvSet(who, "zoneClosed", closed);
    });
  } catch { /* not remembered → not filtered */ }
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
        if (await S.addFix(who, d.eid, fixBody({ id: d.id, event: "enter", eid: d.eid, appVersion: APP_VERSION, sample: s }), { seq: s.fixAt, firedAt: d.firedAt, first: false }))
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
/** Rows waiting for a retry that is due soon are sent while iOS still gives this wake its time (the backoff itself is unchanged).
 *  Without a hold (Android, an older build, no time left) → returns at once, as before. */
const DRAIN_MS = 20_000;
async function drain(bg: BgHold) {
  const until = Date.now() + DRAIN_MS;
  for (let i = 0; i < 5 && bg.held(); i++) {
    const token = await gpsToken();
    const due = token ? await S.nextDue(ownerKey(token)) : null;
    if (due == null || due > until) return;
    await new Promise<void>(res => setTimeout(res, Math.max(250, due - Date.now())));
    if (!bg.held()) return;
    await flushEvents();
  }
}

TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(GEO_DWELL_TASK, async ({ data, error }) => {
  if (error) return;
  const bg = holdBackground("dwell");
  let how: "done" | "error" = "done";
  const locs = data?.locations || [];
  try { await takeDueDwells(locs.length ? locs[locs.length - 1] : null); await flushEvents(); } catch { how = "error"; }
  finally { bg.end(how); }
});

TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(GEO_TASK, async ({ data, error }) => {
  if (error || !data?.region?.identifier) return;
  const event = data.eventType === Location.GeofencingEventType.Enter ? "enter" : data.eventType === Location.GeofencingEventType.Exit ? "exit" : null;
  if (!event) return;
  const bg = holdBackground(event);     // before the first await; this wake's own hold
  let how: "done" | "error" = "done";
  try {
    const started = Number((await SecureStore.getItemAsync(STARTED_KEY, OPTS).catch(() => null)) || 0);
    const settling = Date.now() - started < SETTLE_MS;
    let real = false;
    try { real = await onWake(data.region.identifier, event, !settling, bg.id); } catch { how = "error"; /* the event row is written first; retried later */ }
    // owner mode: the reminders ("you are at the client" / "you left") ride on the same wake — no second set of zones
    if (wakeHook && !(settling && event === "exit" && !real)) {   // start-up noise: no owner reminder either
      try { if (!(await getToken()) && (await getOwnerGpsToken())) await wakeHook(data.region.identifier, event); } catch {}
    }
    try { await takeDueDwells(); await flushEvents(); await drain(bg); } catch { how = "error"; }
  } finally { bg.end(how); }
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
    if ((await passGate(who, g.id, "enter", at)) === "drop") break;   // already reported inside this zone → not again on every app open
    const eid = rnd();
    await S.addEvent(who, eid, eventBody({ id: g.id, event: "enter", eid, firedAt: at, live: false, appVersion: APP_VERSION, sample: s }), { firedAt: at, seq: seqOf(at), hold: false, fixState: "queued" });
    await S.diagWake(who, eid, { event: "enter", zone: g.id, app: APP_VERSION, bg: null, wokeAt: at, savedAt: Date.now() });
    await S.diagFix(who, eid, s.fixAt, at);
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

/** GPS-9: the delivery diagnostics of the signed-in person as text (times of day, counts, how the background time ended).
 *  No coordinates, no distances, no link token. Shared only when the person taps "GPS діагностика". */
export async function gpsDiagnostics(): Promise<string> {
  const token = await gpsToken();
  if (!token) return "GPS: no link";
  const who = ownerKey(token);
  const t = (x: number | null) => (x == null ? "—" : new Date(x).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).slice(5));
  const sec = (from: number, x: number | null) => (x == null ? "—" : `+${((x - from) / 1000).toFixed(1)}s`);
  const holds = new Map(bgHistory().map(b => [b.id, b]));
  const lines = (await S.diagList(who)).slice(0, 80).map(d => {
    const b = d.bg ? holds.get(d.bg) : null;
    return [`${t(d.woke_at)} ${d.event} ${d.zone.split(",").map(x => x.slice(0, 8)).join(",")} [${d.app}] ${d.eid.slice(0, 8)}`,
      `  saved ${sec(d.woke_at, d.saved_at)} · position ${d.fix_got_at == null ? "—" : d.fix_at == null ? `none ${sec(d.woke_at, d.fix_got_at)}` : sec(d.woke_at, d.fix_got_at)}`,
      `  event: first request ${sec(d.woke_at, d.first_send_at)}, requests ${d.sends}, confirmed ${sec(d.woke_at, d.acked_at)} · position: ${sec(d.woke_at, d.fix_send_at)}, ${d.fix_sends}, ${sec(d.woke_at, d.fix_acked_at)}`,
      `  waited: ${d.wait ? `${d.wait} (${sec(d.woke_at, d.wait_at)})` : "—"} · background: ${b ? `${b.reason} ${sec(d.woke_at, b.ended)}` : d.bg ? "end not recorded" : "none"}${d.outcome ? ` · ${d.outcome}` : ""}`].join("\n");
  });
  const q = await S.rows(who);
  const launch = bgHistory().filter(b => b.label === "launch").slice(-5).map(b => `${t(b.began)} ${b.reason} +${((b.ended - b.began) / 1000).toFixed(1)}s`);
  return [`GPS ${APP_VERSION} · process since ${t(PROCESS_AT)} · in queue ${q.filter(r => r.state === "pending").length}, rejected ${q.filter(r => r.state === "quarantine").length}`,
    `iOS launches: ${launch.join("; ") || "—"}`, "", ...lines].join("\n");
}
