import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { ActivityIndicator, Alert, AppState, Linking, Pressable, SafeAreaView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import * as SecureStore from "expo-secure-store";
import { WebView as RNWebView, type WebViewProps } from "react-native-webview";
// типи бібліотеки зводять пропси до never без параметра — задаємо явно
// сайти, яким дозволено слати команди застосунку
const TRUSTED_ORIGINS = ["https://quotecraftai-app.vercel.app", "https://quotemaister.com"];
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: unknown }>;
import { BASE, clearOwnerGpsToken, clearToken, deviceId, getOwnerGpsToken, getToken, gpsDiagnostics, reportGeoStatus, setOwnerGpsToken, setToken, stopGeofences, syncGeofences, type GeoStatus } from "./geo";
import { docScanAvailable, scanDocument, scanRoom, scanSupported } from "./modules/qc-scan";
import BeforeAfter from "./BeforeAfter";
import { ownerOnSite, ownerSiteDone, ownerSignOut, refreshOwnerGps as ownerGpsRefresh, syncOwnerGeofences, type OwnerSite } from "./ownerGeo";
import { onPushOpen, pushEnable, pushStatus, type PushState } from "./push";
import { NativeOAuthGate, OAUTH_RETURN, type ShellCtx } from "./oauthCallback";

// сайт дізнається, що LiDAR-сканер вбудований у застосунок (iPhone з LiDAR), і не просить відкривати QuoteMaister Scan
const NATIVE_FLAGS = `window.__QC_NATIVE_SCAN=${scanSupported() ? "true" : "false"};window.__QC_NATIVE_PUSH=true;window.__QC_NATIVE_DOCSCAN=${docScanAvailable() ? "true" : "false"};window.__QC_NATIVE_OWNERGEO=true;window.__QC_NATIVE_OWNERGPS=true;window.__QC_NATIVE_OAUTH=2;window.__QC_NATIVE_ONSITE=true;window.__QC_NATIVE_BA=true;true;`;

// QuoteMaister на телефоні: всі екрани — це сайт (оновлюється без App Store),
// а застосунок додає те, чого сайт не вміє: геозони об'єктів для помічника.
type Mode = "owner" | "worker" | null;
const MODE_KEY = "qc_mode";
const tokenFrom = (s: string) => (s.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [""])[0];

export default function App() {
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>(null);
  const [token, setTok] = useState("");
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");
  const [geo, setGeo] = useState<GeoStatus | null>(null);
  const [ba, setBa] = useState(false); // "Before & After" camera (full photo quality), opened from the site
  const [dark, setDark] = useState(false); // the site tells us which theme it shows, so the status bar and safe areas match
  const web = useRef<{ injectJavaScript(js: string): void } | null>(null);
  const scanning = useRef(false);
  const [start, setStart] = useState("");

  useEffect(() => { (async () => {
    const m = (await SecureStore.getItemAsync(MODE_KEY)) as Mode;
    const t = (await getToken()) || "";
    if (m === "worker" && t) { setTok(t); setMode("worker"); }
    else if (m === "owner") setMode("owner");
    setReady(true);
  })(); }, []);

  const refreshGeo = useCallback(async () => { const st = await syncGeofences(); setGeo(st); void reportGeoStatus(st); }, []);
  // помічник: зони оновлюються при запуску і щоразу, коли застосунок відкривають
  useEffect(() => {
    if (mode !== "worker") return;
    refreshGeo();
    const sub = AppState.addEventListener("change", s => { if (s === "active") refreshGeo(); });
    return () => sub.remove();
  }, [mode, refreshGeo]);

  // GPS-7b: власник з GPS-токеном — ті самі зони GPS-1 (тестовий режим на сервері: години не записуються)
  const refreshOwnerGps = useCallback(async () => { await ownerGpsRefresh(); }, []);
  useEffect(() => {
    if (mode !== "owner") return;
    void refreshOwnerGps();
    const sub = AppState.addEventListener("change", s => { if (s === "active") void refreshOwnerGps(); });
    return () => sub.remove();
  }, [mode, refreshOwnerGps]);

  // повернувся в застосунок — сторінці кажемо підтягнути свіжі дані (WebView сам цього не помічає)
  useEffect(() => {
    const sub = AppState.addEventListener("change", s => {
      if (s === "active") web.current?.injectJavaScript(`window.dispatchEvent(new Event("focus"));document.dispatchEvent(new Event("visibilitychange"));true;`);
    });
    return () => sub.remove();
  }, []);

  // дотик до нижнього рядка → звіт про доставку GPS-подій (часи й лічильники, без координат); надсилає лише сама людина
  async function gpsReport() {
    let text = "";
    try { text = await gpsDiagnostics(); } catch (e) { text = `GPS: ${e instanceof Error ? e.message : String(e)}`; }
    Alert.alert("GPS діагностика", text.split("\n")[0], [{ text: "Закрити", style: "cancel" }, { text: "Поділитися", onPress: () => { void Share.share({ message: text }).catch(() => {}); } }]);
  }
  async function asOwner() { await SecureStore.setItemAsync(MODE_KEY, "owner"); setMode("owner"); }
  async function asWorker() {
    const t = tokenFrom(link);
    if (!t) { setErr("Встав посилання на свій кабінет (його надсилає власник)."); return; }
    await setToken(t); await SecureStore.setItemAsync(MODE_KEY, "worker"); setTok(t); setErr(""); setMode("worker");
  }
  async function signOut() { dropOAuth(); await stopGeofences(); await ownerSignOut(); await clearToken(); await clearOwnerGpsToken(); await SecureStore.deleteItemAsync(MODE_KEY); setTok(""); setGeo(null); setMode(null); }

  // «📡 Сканувати LiDAR» на сайті → вбудований сканер; результат відправляється на сервер, сайт забирає його сам
  async function startScan(tok: string) {
    if (!/^[0-9a-f]{32}$/.test(tok) || scanning.current) return;
    scanning.current = true;
    let r: { ok: boolean; message?: string } = { ok: false, message: "error" };
    try { r = await scanRoom(tok, BASE); } catch (e) { r = { ok: false, message: e instanceof Error ? e.message : String(e) }; }
    scanning.current = false;
    web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent("qc-scan-done",{detail:${JSON.stringify({ token: tok, ok: r.ok, message: r.message || "" })}}));true;`);
  }

  // «📷 Чек» на сайті → сканер документів Apple (сам обрізає краї); сторінки повертаються на сайт як фото
  async function startDocScan(reqId: string) {
    if (!/^[a-z0-9]{6,20}$/.test(reqId) || scanning.current) return;
    scanning.current = true;
    let r: { ok: boolean; message?: string; pages: string[] } = { ok: false, message: "error", pages: [] };
    try { r = await scanDocument(); } catch (e) { r = { ok: false, message: e instanceof Error ? e.message : String(e), pages: [] }; }
    scanning.current = false;
    web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent("qc-docscan",{detail:${JSON.stringify({ id: reqId, ok: r.ok, message: r.message || "", pages: r.pages || [] })}}));true;`);
  }

  // картка «⏱ Ви на об'єкті» на сайті: де власник зараз / був сьогодні (з геозон)
  // Вхід через Apple / Google: Google блокує вбудоване вікно, тож відкриваємо системний вхід (ASWebAuthenticationSession).
  // Лише власник, лише з нашого сайту, одна спроба за раз; перед поверненням — повторна перевірка режиму, сайту і завантаження сторінки.
  // Нічого з адрес входу (code, callback) не пишемо в журнали.
  const oauthGate = useRef(new NativeOAuthGate(TRUSTED_ORIGINS)).current;
  const modeRef = useRef<Mode>(null);
  const originRef = useRef("");
  const epochRef = useRef(0);
  const shellCtx = (): ShellCtx => ({ mode: modeRef.current, origin: originRef.current, epoch: epochRef.current });
  const dropOAuth = useCallback(() => { epochRef.current++; if (oauthGate.cancel()) { try { WebBrowser.dismissAuthSession(); } catch { /* sheet already closed */ } } }, [oauthGate]);
  const startOAuth = async (msg: string, origin: string) => {
    const req = oauthGate.begin(msg, { ...shellCtx(), origin });   // слот зайнято синхронно — паралельний вхід неможливий
    if (!req) return;
    let type = "dismiss", url: string | undefined;
    try { const res = await WebBrowser.openAuthSessionAsync(req.url, OAUTH_RETURN); type = res.type; url = res.type === "success" ? res.url : undefined; } catch { type = "dismiss"; }
    const out = oauthGate.finish(req.nonce, type, url, shellCtx());
    if (out) web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent("qc-oauth",{detail:${JSON.stringify(out)}}));true;`);
  };
  useEffect(() => { modeRef.current = mode; dropOAuth(); }, [mode, dropOAuth]);   // зміна режиму / вихід — спроба скасовується
  useEffect(() => () => dropOAuth(), [dropOAuth]);                             // unmount
  const tellOnSite = async () => { const sites = await ownerOnSite(); web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent("qc-onsite",{detail:${JSON.stringify({ sites })}}));true;`); };
  // device — той самий id, що й у GPS-подіях: сервер прив'язує push-токен помічника до його телефона
  const tellPush = (st: PushState) => { deviceId().catch(() => "").then(device => web.current?.injectJavaScript(`window.dispatchEvent(new CustomEvent("qc-push",{detail:${JSON.stringify({ ...st, device })}}));true;`)); };
  // натиснули на сповіщення → відкриваємо потрібний екран сайту
  useEffect(() => {
    if (mode !== "owner") return;
    return onPushOpen(path => setStart(path + (path.includes("?") ? "&" : "?") + "app=1&t=" + Date.now()));
  }, [mode]);

  if (!ready) return <View style={s.center}><ActivityIndicator /></View>;

  if (!mode) return <SafeAreaView style={s.wrap}><StatusBar style="dark" />
    <View style={s.box}>
      <Text style={s.h1}>QuoteMaister</Text>
      <Pressable style={s.primary} onPress={asOwner}><Text style={s.primaryT}>Я власник — увійти</Text></Pressable>
      <Text style={s.or}>або</Text>
      <Text style={s.label}>Я помічник — посилання на мій кабінет:</Text>
      <TextInput style={s.input} value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} placeholder="https://quotecraftai-app.vercel.app/w/…" />
      {!!err && <Text style={s.err}>{err}</Text>}
      <Pressable style={s.secondary} onPress={asWorker}><Text style={s.secondaryT}>Відкрити кабінет</Text></Pressable>
    </View>
  </SafeAreaView>;

  const uri = mode === "worker" ? `${BASE}/w/${token}?app=1` : start ? BASE + start : `${BASE}/?app=1`;
  const banner = mode === "worker" && geo && geo !== "on" ? (
    geo === "no-permission" ? { t: "⚠️ Автоматичний облік годин ВИМКНЕНО. Натисни нижче → Location → «Always» (Завжди) і увімкни «Precise Location». Коли iPhone питає про місце — завжди вибирай «Always».", a: "Відкрити налаштування →", f: () => Linking.openSettings(), red: true }
      : geo === "no-sites" ? { t: "📍 Поки немає об'єктів з адресою — години записуй кнопкою.", a: "Оновити", f: refreshGeo }
        : { t: "📍 Не вдалося оновити зони об'єктів (нема інтернету?).", a: "Спробувати ще", f: refreshGeo }) : null;

  return <SafeAreaView style={[s.wrap, dark ? s.wrapDark : null]}><StatusBar style={dark ? "light" : "dark"} />
    {banner && <View style={[s.banner, (banner as { red?: boolean }).red ? s.bannerRed : null]}><Text style={[s.bannerT, (banner as { red?: boolean }).red ? s.bannerRedT : null]}>{banner.t}</Text><Pressable onPress={banner.f}><Text style={s.bannerA}>{banner.a}</Text></Pressable></View>}
    <BeforeAfter visible={ba} onClose={() => setBa(false)} />
    <WebView ref={web} source={{ uri }} style={{ flex: 1, backgroundColor: dark ? "#000" : "#f2f2f7" }}
      originWhitelist={["https://*"]}
      geolocationEnabled javaScriptEnabled domStorageEnabled
      sharedCookiesEnabled allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false}
      mediaCapturePermissionGrantType="grant"
      pullToRefreshEnabled allowsBackForwardNavigationGestures
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={req => {
        // телефон, пошта, карти, SMS та чужі сайти — відкриваємо поза застосунком
        const u = req.url;
        let o = ""; try { o = new URL(u).origin; } catch {}
        if (TRUSTED_ORIGINS.includes(o) || u.startsWith("about:") || u.startsWith("blob:") || u.startsWith("data:")) return true;
        if (/^https:\/\/[a-z0-9-]+\.supabase\.co\//i.test(u)) return true;
        Linking.openURL(u).catch(() => {});
        return false;
      }}
      injectedJavaScriptBeforeContentLoaded={NATIVE_FLAGS}
      // нове завантаження сторінки скасовує незавершений вхід; поточний origin — для перевірки перед поверненням результату
      onLoadStart={e => { let o = ""; try { o = new URL(e.nativeEvent.url).origin; } catch { /* not a URL */ } originRef.current = o; dropOAuth(); }}
      onNavigationStateChange={nav => { let o = ""; try { o = new URL(nav.url).origin; } catch { /* not a URL */ } if (o !== originRef.current) { originRef.current = o; dropOAuth(); } }}
      onMessage={e => {
        // лише повідомлення з нашого сайту (точний origin), лише відомі команди, з перевіркою ролі й даних
        let origin = "";
        try { origin = new URL(e.nativeEvent.url).origin; } catch { return; }
        if (!TRUSTED_ORIGINS.includes(origin)) return;
        const d = String(e.nativeEvent.data || "");
        if (d.length > 20000) return;
        const owner = mode === "owner", worker = mode === "worker";
        if (d === "qc:signout") signOut();
        else if (d === "qc:dark:1" || d === "qc:dark:0") setDark(owner && d === "qc:dark:1");
        else if (d === "qc:ba" && owner) setBa(true);
        else if (d.startsWith("qc:oauth:") && owner) void startOAuth(d, origin);
        else if (d === "qc:geo" && worker) refreshGeo();
        else if (d.startsWith("qc:scan:") && owner && /^[0-9a-f]{32}$/.test(d.slice(8))) startScan(d.slice(8));
        else if (d.startsWith("qc:docscan:") && /^[a-z0-9]{6,20}$/.test(d.slice(11))) startDocScan(d.slice(11));
        else if (d.startsWith("qc:ownergeo:") && owner) {
          try {
            const raw = JSON.parse(d.slice(12));
            if (!Array.isArray(raw) || raw.length > 50) return;
            const sites = raw.filter((x: OwnerSite) => x && typeof x.id === "string" && x.id.length <= 200 && Number.isFinite(x.lat) && Math.abs(x.lat) <= 90 && Number.isFinite(x.lng) && Math.abs(x.lng) <= 180 && Number.isFinite(x.radius) && x.radius >= 50 && x.radius <= 1000)
              .map((x: OwnerSite) => ({ id: x.id, lat: x.lat, lng: x.lng, radius: x.radius, title: String(x.title || "").slice(0, 80) }));
            void syncOwnerGeofences(sites);
          } catch {}
        }
        else if (d.startsWith("qc:ownergps:") && owner && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.slice(12))) {
          // the site (signed-in owner) got the owner's service GPS token from the server → one set of zones from now on
          void (async () => { const cur = await getOwnerGpsToken(); if (cur !== d.slice(12)) await setOwnerGpsToken(d.slice(12)); await refreshOwnerGps(); })();
        }
        else if (d === "qc:onsite" && owner) void tellOnSite();
        else if (d.startsWith("qc:onsite:done:") && owner && d.length < 300) void ownerSiteDone(d.slice(15)).then(tellOnSite);
        else if (d === "qc:push:status") pushStatus().then(tellPush);
        else if (d === "qc:push:on") pushEnable().then(tellPush);
      }}
      // iOS вивантажує сторінку з пам'яті, поки застосунок у фоні → був білий екран; перезавантажуємо сайт
      onContentProcessDidTerminate={() => (web.current as unknown as { reload(): void } | null)?.reload()}
      onRenderProcessGone={() => (web.current as unknown as { reload(): void } | null)?.reload()}
      renderLoading={() => <View style={s.center}><ActivityIndicator /></View>} startInLoadingState />
    <Pressable onPress={() => void gpsReport()} onLongPress={signOut} delayLongPress={1500} style={s.foot}><Text style={s.footT}>{mode === "worker" ? (geo === "on" ? "📍 Години рахуються автоматично" : "QuoteMaister") : "QuoteMaister"} · утримуй, щоб вийти з режиму</Text></Pressable>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#f2f2f7" }, wrapDark: { backgroundColor: "#000" }, center: { flex: 1, alignItems: "center", justifyContent: "center" },
  box: { flex: 1, justifyContent: "center", padding: 24, gap: 10 },
  h1: { fontSize: 34, fontWeight: "800", marginBottom: 16, textAlign: "center" },
  primary: { backgroundColor: "#2f6df6", borderRadius: 14, padding: 16, alignItems: "center" }, primaryT: { color: "#fff", fontSize: 17, fontWeight: "700" },
  secondary: { backgroundColor: "#079455", borderRadius: 14, padding: 16, alignItems: "center" }, secondaryT: { color: "#fff", fontSize: 17, fontWeight: "700" },
  or: { textAlign: "center", color: "#8e8e93", marginVertical: 8 }, label: { fontSize: 15, fontWeight: "600" },
  input: { backgroundColor: "#fff", borderRadius: 12, padding: 14, fontSize: 15, borderWidth: 1, borderColor: "#d0d5dd" },
  err: { color: "#b42318" },
  banner: { backgroundColor: "#fffaeb", borderBottomWidth: 1, borderColor: "#fedf89", padding: 10, gap: 4 }, bannerT: { fontSize: 14 }, bannerA: { color: "#2f6df6", fontWeight: "700" }, bannerRed: { backgroundColor: "#fef3f2", borderColor: "#fda29b", padding: 14 }, bannerRedT: { color: "#b42318", fontWeight: "700", fontSize: 15 },
  foot: { paddingVertical: 4, alignItems: "center" }, footT: { fontSize: 11, color: "#8e8e93" },
});
