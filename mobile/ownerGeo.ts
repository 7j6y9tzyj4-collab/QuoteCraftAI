import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";
import * as Notifications from "expo-notifications";
import { zoneSig } from "./geoProtocol";
import { clearOwnerGpsToken, getOwnerGpsToken, lastZonesHttp, setWakeHook, stopGeofences, syncGeofences } from "./geo";

// 📍 Нагадування власнику: «Ви приїхали до клієнта — почати облік часу?» і, коли поїхав, — скільки був на об'єкті.
// Зони (адреси активних проєктів) надсилає сайт; телефон сам помічає приїзд/від'їзд, навіть коли застосунок закритий.
export const OWNER_GEO_TASK = "qc-owner-geofence";
const SITES_KEY = "qc_owner_sites";
const STATE_KEY = "qc_owner_geo_state";
/** the last full list from the site (client sites' positions — nothing about the owner), to restore the old reminders at once */
const FULL_KEY = "qc_owner_sites_full";
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

export type OwnerSite = { id: string; lat: number; lng: number; radius: number; title: string };
type Sites = Record<string, string>;                                       // id зони → назва клієнта
type State = Record<string, { day: string; first: number; in: number; told: boolean; out?: number; done?: boolean }>;

async function read<T>(key: string, empty: T): Promise<T> {
  try { return JSON.parse((await SecureStore.getItemAsync(key, OPTS)) || "") as T; } catch { return empty; }
}
const write = (key: string, v: unknown) => SecureStore.setItemAsync(key, JSON.stringify(v), OPTS);
const hm = (ms: number) => new Date(ms).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });

async function notify(title: string, body: string, sid: string) {
  try {
    await Notifications.scheduleNotificationAsync({ content: { title, body, sound: "default", data: { url: `/?screen=pay&sid=${encodeURIComponent(sid)}` } }, trigger: null });
  } catch {}
}

/** One zone event for the owner reminders. `id` may list several projects at one address ("sid1,sid2", GPS zones) —
 *  the first one the site named is used. Same rules as before (once a day per site; "you left" after ≥ 30 min). */
export async function ownerZoneEvent(id: string, enter: boolean) {
  const sites = await read<Sites>(SITES_KEY, {});
  const sid = id.split(",").find(x => sites[x]);
  if (!sid) return;
  const title = sites[sid];
  const state = await read<State>(STATE_KEY, {});
  const now = Date.now();
  const day = new Date(now).toDateString();
  const cur = state[sid] && state[sid].day === day ? state[sid] : null;
  if (enter) {
    // раз на день на об'єкт: вийшов до машини й повернувся — вдруге не турбуємо
    const told = cur ? cur.told : false;
    state[sid] = { day, first: cur ? cur.first : now, in: now, told: true, out: 0, done: cur ? cur.done : false };
    await write(STATE_KEY, state);
    if (!told) await notify(`📍 Ви на об'єкті: ${title}`, "Почати облік часу? Натисніть, щоб відкрити проєкт.", sid);
  } else {
    if (!cur || !cur.in) return;
    const stayed = now - cur.in;
    state[sid] = { ...cur, in: 0, out: now };
    await write(STATE_KEY, state);
    // коротка відлучка (до машини) або проїздом — мовчимо
    if (stayed < 30 * 60000) return;
    const hours = Math.round(((now - cur.first) / 3600000) * 4) / 4;
    await notify(`⏹ Ви поїхали: ${title}`, `На об'єкті з ${hm(cur.first)} до ${hm(now)} — приблизно ${hours} год. Записати години?`, sid);
  }
}

// the old separate owner zones (used until the owner's GPS token exists)
TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(OWNER_GEO_TASK, async ({ data, error }) => {
  const id = data?.region?.identifier;
  if (error || !id) return;
  if (data.eventType === Location.GeofencingEventType.Enter) await ownerZoneEvent(id, true);
  else if (data.eventType === Location.GeofencingEventType.Exit) await ownerZoneEvent(id, false);
});
// GPS-7b: with the owner's GPS token the same reminders come from the shared GPS zones (geo.ts)
setWakeHook((id, event) => ownerZoneEvent(id, event === "enter"));

/** Сайт надіслав список об'єктів → оновити зони. Порожній список — вимкнути. */
export async function syncOwnerGeofences(list: OwnerSite[]): Promise<void> {
  try {
    const sites = list.filter(s => s && typeof s.id === "string" && Number.isFinite(s.lat) && Number.isFinite(s.lng)).slice(0, 15);
    await write(FULL_KEY, sites);
    const running = await Location.hasStartedGeofencingAsync(OWNER_GEO_TASK);
    if (!sites.length) { if (running) await Location.stopGeofencingAsync(OWNER_GEO_TASK); await write(SITES_KEY, {}); return; }
    // GPS-7b: the owner's GPS zones (geo.ts) are on → keep only the names for the reminders; never a second set of zones
    if (await getOwnerGpsToken()) {
      const names: Sites = {};
      for (const s of sites) names[s.id] = String(s.title || "клієнт").slice(0, 40);
      await write(SITES_KEY, names);
      if (running) await Location.stopGeofencingAsync(OWNER_GEO_TASK);
      return;
    }
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== "granted") return;
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== "granted") return;
    const names: Sites = {};
    for (const s of sites) names[s.id] = String(s.title || "клієнт").slice(0, 40);
    // той самий список — зони вже стоять, не перезапускаємо (щоб не скидати стан «на об'єкті»)
    const sig = zoneSig(sites.map(s => ({ identifier: s.id, latitude: s.lat, longitude: s.lng, radius: s.radius })));
    const prev = await read<{ sig?: string }>(SITES_KEY + "_sig", {});
    await write(SITES_KEY, names);
    if (running && prev.sig === sig) return;
    await Location.startGeofencingAsync(OWNER_GEO_TASK, sites.map(s => ({ identifier: s.id, latitude: s.lat, longitude: s.lng, radius: Math.min(400, Math.max(80, Number(s.radius) || 120)), notifyOnEnter: true, notifyOnExit: true })));
    await write(SITES_KEY + "_sig", { sig });
  } catch {}
}

export async function stopOwnerGeofences() {
  try { if (await Location.hasStartedGeofencingAsync(OWNER_GEO_TASK)) await Location.stopGeofencingAsync(OWNER_GEO_TASK); } catch {}
}

export type OnSite = { id: string; title: string; first: number; in: number; out: number };
/** Де власник сьогодні був / є зараз (для картки «⏱ Ви на об'єкті» на сайті). Записані чи сховані — не показуємо. */
export async function ownerOnSite(): Promise<OnSite[]> {
  const sites = await read<Sites>(SITES_KEY, {});
  const state = await read<State>(STATE_KEY, {});
  const day = new Date().toDateString();
  return Object.entries(state)
    .filter(([id, v]) => v && v.day === day && !v.done && sites[id] && (v.in > 0 || (v.out || 0) > 0))
    .map(([id, v]) => ({ id, title: sites[id], first: v.first, in: v.in, out: v.out || 0 }));
}
/** Години записано або картку сховали — більше не показувати сьогодні. */
export async function ownerSiteDone(id: string) {
  const state = await read<State>(STATE_KEY, {});
  if (!state[id]) return;
  state[id] = { ...state[id], done: true };
  await write(STATE_KEY, state);
}

/** GPS-7b: switch the owner's phone to the shared GPS zones — or back. The old zones are stopped only after the shared zones
 *  are confirmed by the server; a token the server no longer knows (404 / 426) brings the old reminders back at once from the
 *  last site list (never a moment with no zones). Network errors change nothing. */
export async function refreshOwnerGps(): Promise<"gps" | "legacy" | "none"> {
  if (!(await getOwnerGpsToken())) return "none";
  const st = await syncGeofences();
  if (st === "error" && (lastZonesHttp === 404 || lastZonesHttp === 426)) {
    await stopGeofences();
    await clearOwnerGpsToken();
    await syncOwnerGeofences(await read<OwnerSite[]>(FULL_KEY, []));
    return "legacy";
  }
  if (st === "on" || st === "no-sites") {
    try { if (await Location.hasStartedGeofencingAsync(OWNER_GEO_TASK)) await Location.stopGeofencingAsync(OWNER_GEO_TASK); } catch {}
  }
  return "gps";
}

/** Sign-out: the owner's reminder state (site names, today's visits, the site list) is removed so the next account sees nothing
 *  of it. The GPS queue (SQLite, per person) is NOT touched: unsent events stay with their own account. */
export async function ownerSignOut() {
  await stopOwnerGeofences();
  for (const k of [SITES_KEY, SITES_KEY + "_sig", STATE_KEY, FULL_KEY]) { try { await SecureStore.deleteItemAsync(k, OPTS); } catch {} }
}
