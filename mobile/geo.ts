import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as SecureStore from "expo-secure-store";

// 📍 Геозони об'єктів: телефон сам помічає «зайшов / вийшов» і шле на сервер — години рахуються без кнопок.
export const BASE = "https://quotecraftai-app.vercel.app";
export const GEO_TASK = "qc-geofence";
const TOKEN_KEY = "qc_worker_token";
const QUEUE_KEY = "qc_geo_queue";
const STARTED_KEY = "qc_geo_started";
const SIG_KEY = "qc_geo_sig";
// після (пере)запуску зон iOS одразу «визначає стан» кожної зони і може прислати хибний «вийшов» — ці секунди ігноруємо
const SETTLE_MS = 90 * 1000;
// доступно у фоні після першого розблокування телефона
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

export const getToken = () => SecureStore.getItemAsync(TOKEN_KEY, OPTS);
export const setToken = (t: string) => SecureStore.setItemAsync(TOKEN_KEY, t, OPTS);
export const clearToken = () => SecureStore.deleteItemAsync(TOKEN_KEY, OPTS);

type GeoEvent = { id: string; event: "enter" | "exit"; at: string; live?: boolean; eid?: string; lat?: number; lng?: number; acc?: number; fixAt?: number };
const DEVICE_KEY = "qc_device_id";
const rnd = () => Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
/** постійний id цього телефона (сервер приймає події годин лише з прив'язаного телефона) */
export async function deviceId(): Promise<string> {
  let d = await SecureStore.getItemAsync(DEVICE_KEY, OPTS);
  if (!d) { d = rnd(); await SecureStore.setItemAsync(DEVICE_KEY, d, OPTS); }
  return d;
}

async function readQueue(): Promise<GeoEvent[]> {
  try { return JSON.parse((await SecureStore.getItemAsync(QUEUE_KEY, OPTS)) || "[]"); } catch { return []; }
}
const writeQueue = (q: GeoEvent[]) => SecureStore.setItemAsync(QUEUE_KEY, JSON.stringify(q.slice(-40)), OPTS);

/** Надіслати події (спершу ті, що не дійшли раніше — напр. не було інтернету в підвалі). */
export async function flushEvents(extra?: GeoEvent) {
  const token = await getToken();
  if (!token) return;
  const q = await readQueue();
  if (extra) q.push({ ...extra, eid: extra.eid || rnd() });
  const device = await deviceId();
  const left: GeoEvent[] = [];
  for (let i = 0; i < q.length; i++) {
    try {
      const r = await fetch(`${BASE}/api/worker-geo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, device, ...q[i], eid: q[i].eid || rnd() }) });
      // 4xx — подія не підходить (старе посилання тощо): не повторюємо; 5xx / мережа — лишаємо в черзі
      if (r.status >= 500) { left.push(...q.slice(i)); break; }
    } catch { left.push(...q.slice(i)); break; }
  }
  await writeQueue(left);
}

TaskManager.defineTask<{ eventType: Location.GeofencingEventType; region: Location.LocationRegion }>(GEO_TASK, async ({ data, error }) => {
  if (error || !data?.region?.identifier) return;
  const event = data.eventType === Location.GeofencingEventType.Enter ? "enter" : data.eventType === Location.GeofencingEventType.Exit ? "exit" : null;
  if (!event) return;
  const started = Number((await SecureStore.getItemAsync(STARTED_KEY, OPTS)) || 0);
  const settling = Date.now() - started < SETTLE_MS;
  if (settling && event === "exit") return;
  // live — справжній перетин межі (не стартове визначення стану): лише тоді сервер може сповістити «пішов без приїзду»
  // координати для перевірки на сервері: свіжа позиція (до 8 с), інакше остання відома не старша 2 хв; без них подія теж іде
  let fix: { lat?: number; lng?: number; acc?: number; fixAt?: number } = {};
  try {
    const p = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>(res => setTimeout(() => res(null), 8000)),
    ]) || await Location.getLastKnownPositionAsync({ maxAge: 2 * 60e3 });
    if (p) fix = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy ?? 1000), fixAt: p.timestamp };
  } catch {}
  await flushEvents({ id: data.region.identifier, event, at: new Date().toISOString(), live: !settling, ...fix });
});

export type GeoStatus = "on" | "no-permission" | "no-sites" | "error";

/** Оновити список зон із сервера (об'єкти помічника) і ввімкнути стеження за входом/виходом. */
export async function syncGeofences(): Promise<GeoStatus> {
  try {
    const token = await getToken();
    if (!token) return "error";
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== "granted") return "no-permission";
    const bg = await Location.requestBackgroundPermissionsAsync();
    if (bg.status !== "granted") return "no-permission";
    const r = await fetch(`${BASE}/api/worker-geo?token=${encodeURIComponent(token)}`);
    if (!r.ok) return "error";
    const j = (await r.json()) as { regions?: { id: string; lat: number; lng: number; radius: number }[] };
    const regions = (j.regions || []).slice(0, 20).map(x => ({ identifier: x.id, latitude: x.lat, longitude: x.lng, radius: x.radius, notifyOnEnter: true, notifyOnExit: true }));
    if (!regions.length) {
      if (await Location.hasStartedGeofencingAsync(GEO_TASK)) await Location.stopGeofencingAsync(GEO_TASK);
      return "no-sites";
    }
    // ті самі зони вже стоять — не перезапускаємо (перезапуск = хибні «вийшов» і скинутий стан)
    const sig = JSON.stringify(regions.map(g => [g.identifier, Math.round(g.latitude * 1e5), Math.round(g.longitude * 1e5), g.radius]));
    const running = await Location.hasStartedGeofencingAsync(GEO_TASK);
    if (!running || (await SecureStore.getItemAsync(SIG_KEY, OPTS)) !== sig) {
      await SecureStore.setItemAsync(STARTED_KEY, String(Date.now()), OPTS);
      await Location.startGeofencingAsync(GEO_TASK, regions);
      await SecureStore.setItemAsync(SIG_KEY, sig, OPTS);
    }
    // уже стоїть на об'єкті (ввімкнули «Завжди» чи відкрив застосунок на місці) — входу в зону не буде, тож почати зміну зараз
    await enterIfInside(regions);
    await flushEvents();
    return "on";
  } catch { return "error"; }
}

function distM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * r, dLng = (b.longitude - a.longitude) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * r) * Math.cos(b.latitude * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Якщо телефон зараз у зоні об'єкта — надіслати «enter» (сервер ігнорує, коли зміна вже йде). */
async function enterIfInside(regions: { identifier: string; latitude: number; longitude: number; radius: number }[]) {
  try {
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>(res => setTimeout(() => res(null), 10000)),
    ]);
    if (!pos) return;
    const acc = pos.coords.accuracy ?? 0;
    if (acc > 150) return; // неточна позиція — краще промовчати, ніж почати зміну не там
    const here = regions.find(g => distM(pos.coords, g) <= g.radius);
    if (here) await flushEvents({ id: here.identifier, event: "enter", at: new Date().toISOString(), lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(acc), fixAt: pos.timestamp });
  } catch {}
}

export async function stopGeofences() {
  try { if (await Location.hasStartedGeofencingAsync(GEO_TASK)) await Location.stopGeofencingAsync(GEO_TASK); } catch {}
}

/** Повідомити сервер, чи працює автоматичний облік (щоб власник знав, коли доступ «Завжди» злетів). */
export async function reportGeoStatus(status: GeoStatus) {
  try {
    const token = await getToken();
    if (!token) return;
    await fetch(`${BASE}/api/worker`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, action: "geo_status", status }) });
  } catch {}
}
