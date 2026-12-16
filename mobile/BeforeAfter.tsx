import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Image, Modal, PanResponder, Pressable, SafeAreaView, Share, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { requestPermissionsAsync, saveToLibraryAsync } from "expo-media-library/legacy";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";

// "Before & After" in full camera quality. The owner picks the "before" photo from the gallery, the camera shows it
// half-transparent on top of the live picture, and the "after" photo is taken with the phone's photo sensor (not a
// video frame) and saved to the gallery. Nothing leaves the phone.
type Shot = { uri: string; width: number; height: number };
type Stage = "start" | "camera" | "review" | "compare";

/** A plain horizontal slider (0..1) — avoids one more native dependency. */
function Slider({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const w = useRef(1); const x0 = useRef(0);
  const set = (pageX: number) => onChange(Math.max(0, Math.min(1, (pageX - x0.current) / w.current)));
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: e => set(e.nativeEvent.pageX), onPanResponderMove: e => set(e.nativeEvent.pageX),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  return <View style={st.sliderRow}>
    <Text style={st.sliderLabel}>{label}</Text>
    <View style={st.sliderHit} {...pan.panHandlers}
      ref={v => { v?.measureInWindow((x, _y, width) => { if (width > 0) { x0.current = x; w.current = width; } }); }}
      onLayout={e => { w.current = e.nativeEvent.layout.width || 1; }}>
      <View style={st.sliderTrack}><View style={[st.sliderFill, { width: `${value * 100}%` }]} /></View>
      <View style={[st.sliderKnob, { left: `${value * 100}%` }]} />
    </View>
  </View>;
}

export default function BeforeAfter({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { width: W, height: H } = useWindowDimensions();
  const [perm, askPerm] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [stage, setStage] = useState<Stage>("start");
  const [before, setBefore] = useState<Shot | null>(null);
  const [after, setAfter] = useState<Shot | null>(null);
  const [opacity, setOpacity] = useState(0.5);
  const [zoom, setZoom] = useState(0);
  const [split, setSplit] = useState(0.5);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [note, setNote] = useState("");
  // 16:9 fills the phone screen and is the default; 4:3 is the full sensor frame
  const [wide, setWide] = useState(true);

  // closing the tool invalidates anything still in flight (a capture or a save that finishes later is ignored)
  const run = useRef(0);
  const close = () => { run.current++; setBusy(false); setStage("start"); setBefore(null); setAfter(null); setSaved(false); setNote(""); setZoom(0); setOpacity(0.5); onClose(); };

  const pick = async () => {
    setNote("");
    try {
      const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsMultipleSelection: false });
      const a = r.canceled ? null : r.assets?.[0];
      if (!a) return;
      setBefore({ uri: a.uri, width: a.width, height: a.height }); setAfter(null); setSaved(false);
      const p = perm?.granted ? perm : await askPerm();
      if (!p.granted) { setNote("Немає доступу до камери. Дозволь камеру для QuoteMaister у Параметрах телефона."); return; }
      setStage("camera");
    } catch { setNote("Не вдалося відкрити галерею. Спробуй ще раз."); }
  };

  const shoot = async () => {
    if (busy) return;
    setBusy(true); setNote(""); const id = run.current;
    try {
      // quality 1 and the default "Photo" size: the full photo the phone's camera can take
      const p = await cam.current?.takePictureAsync({ quality: 1, exif: false, shutterSound: false });
      if (id !== run.current) return;
      if (!p?.uri) { setNote("Камера не віддала фото. Спробуй ще раз."); return; }
      let shot: Shot = { uri: p.uri, width: p.width, height: p.height };
      if (wide) {
        // the sensor photo is 4:3; 16:9 is its centre part — the same part the full-screen preview shows
        const a = 9 / 16; let w = shot.width, h = shot.height, x = 0, y = 0;
        if (w / h > a) { w = Math.round(h * a); x = Math.round((shot.width - w) / 2); } else { h = Math.round(w / a); y = Math.round((shot.height - h) / 2); }
        try { const c = await manipulateAsync(shot.uri, [{ crop: { originX: x, originY: y, width: w, height: h } }], { compress: 1, format: SaveFormat.JPEG }); shot = { uri: c.uri, width: c.width, height: c.height }; }
        catch { setNote("Не вдалося обрізати до 16:9 — збережено повний кадр 4:3."); }
      }
      if (id !== run.current) return;
      setAfter(shot); setSaved(false); setStage("review");
    } catch { if (id === run.current) setNote("Не вдалося зробити фото. Спробуй ще раз."); }
    finally { if (id === run.current) setBusy(false); }
  };

  // The photo file stays in the app until it is in the gallery, so a failed save can simply be repeated.
  const save = async () => {
    if (!after || busy) return;
    setBusy(true); setNote(""); const id = run.current;
    try {
      const p = await requestPermissionsAsync(true);
      if (id !== run.current) return;
      if (!p.granted) { setNote("Немає дозволу додавати фото в галерею. Дозволь у Параметрах → QuoteMaister → Фото, потім натисни «Зберегти» ще раз. Фото не втрачено."); return; }
      await saveToLibraryAsync(after.uri);
      if (id !== run.current) return;
      setSaved(true); setNote("Збережено в галерею."); setStage("compare");
    } catch { if (id === run.current) setNote("Не вдалося зберегти. Фото не втрачено — натисни «Зберегти» ще раз або «Поділитися»."); }
    finally { if (id === run.current) setBusy(false); }
  };
  const share = async () => { if (!after) return; try { await Share.share({ url: after.uri }); } catch { /* closed */ } };

  // frame: 9:16 by default (fills the screen; the saved photo is the same centre part of the sensor), or the full 3:4 sensor frame
  const fr = wide ? 16 / 9 : 4 / 3; const maxH = H - 130; let fw = W, fh = W * fr; if (fh > maxH) { fh = maxH; fw = fh / fr; }
  const rr = after ? after.height / Math.max(1, after.width) : fr; const rMax = H - 330; let rw = W, rh = W * rr; if (rh > rMax) { rh = rMax; rw = rh / rr; }
  // compare box: the "before" photo's own proportions
  const ar = after ? after.width / Math.max(1, after.height) : 9 / 16; let cw = W, ch = W / ar; const cMax = H - 360; if (ch > cMax) { ch = cMax; cw = ch * ar; }

  return <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
    <SafeAreaView style={st.wrap}>
      <View style={st.bar}>
        <Pressable onPress={close} style={st.round} accessibilityLabel="Закрити"><Text style={st.roundT}>✕</Text></Pressable>
        <Text style={st.title}>{stage === "camera" ? "Фото «після»" : stage === "compare" ? "До і після" : stage === "review" ? "Результат" : "До і після"}</Text>
        <View style={{ width: 44 }} />
      </View>

      {stage === "start" && <View style={st.center}>
        <Text style={st.lead}>Вибери фото «до» з галереї. Камера покаже його напівпрозорим поверх кадру, щоб зняти «після» з того самого місця.</Text>
        <Pressable onPress={pick} style={[st.btn, st.blue]}><Text style={st.btnT}>Вибрати фото «до» з галереї</Text></Pressable>
        {!!note && <Text style={st.note}>{note}</Text>}
      </View>}

      {stage === "camera" && before && <>
        <View style={st.stageBox}>
          <View style={{ width: fw, height: fh, overflow: "hidden", backgroundColor: "#111" }}>
            <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" mode="picture" zoom={zoom} animateShutter={false} />
            <Image source={{ uri: before.uri }} resizeMode="cover" style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none" />
          </View>
        </View>
        <View style={[st.controls, st.over]}>
          <Slider value={opacity} onChange={setOpacity} label={`Фото «до» ${Math.round(opacity * 100)}%`} />
          <Slider value={zoom} onChange={setZoom} label="Зум" />
          {!!note && <Text style={st.note}>{note}</Text>}
          <View style={st.shutterRow}>
            <Pressable onPress={() => setWide(v => !v)} disabled={busy} style={st.ratio} accessibilityLabel="Формат кадру"><Text style={st.ratioT}>{wide ? "16:9" : "4:3"}</Text></Pressable>
            <Pressable onPress={shoot} disabled={busy} style={[st.shutter, busy && { opacity: 0.4 }]} accessibilityLabel="Зняти">{busy && <ActivityIndicator />}</Pressable>
            <View style={{ width: 64 }} />
          </View>
        </View>
      </>}

      {stage === "review" && after && <>
        <View style={st.stageBox}><Image source={{ uri: after.uri }} resizeMode="contain" style={{ width: rw, height: rh }} /></View>
        <View style={st.controls}>
          <Text style={st.meta}>{after.width} × {after.height} · {(after.width * after.height / 1e6).toFixed(1)} МП</Text>
          {!!note && <Text style={st.note}>{note}</Text>}
          <Pressable onPress={save} disabled={busy} style={[st.btn, st.blue]}>{busy ? <ActivityIndicator color="#fff" /> : <Text style={st.btnT}>Зберегти в галерею</Text>}</Pressable>
          <View style={st.row2}>
            <Pressable onPress={() => { setNote(""); setStage("camera"); }} disabled={busy} style={[st.btn, st.grey, { flex: 1 }]}><Text style={st.btnT}>Ще раз</Text></Pressable>
            <Pressable onPress={share} disabled={busy} style={[st.btn, st.grey, { flex: 1 }]}><Text style={st.btnT}>Поділитися</Text></Pressable>
          </View>
        </View>
      </>}

      {stage === "compare" && before && after && <>
        <View style={st.stageBox}>
          <View style={{ width: cw, height: ch, overflow: "hidden", backgroundColor: "#111" }}>
            <Image source={{ uri: before.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
            <View style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: cw * (1 - split), overflow: "hidden" }}>
              <Image source={{ uri: after.uri }} resizeMode="cover" style={{ position: "absolute", top: 0, right: 0, width: cw, height: ch }} />
            </View>
            <View style={{ position: "absolute", top: 0, bottom: 0, left: cw * split - 1, width: 2, backgroundColor: "#fff" }} />
            <Text style={[st.tag, { left: 8 }]}>ДО</Text><Text style={[st.tag, { right: 8 }]}>ПІСЛЯ</Text>
          </View>
        </View>
        <View style={st.controls}>
          <Slider value={split} onChange={setSplit} label="Порівняти" />
          {!!note && <Text style={st.note}>{note}</Text>}
          {!saved && <Pressable onPress={save} disabled={busy} style={[st.btn, st.blue]}><Text style={st.btnT}>Зберегти «після» в галерею</Text></Pressable>}
          <View style={st.row2}>
            <Pressable onPress={share} style={[st.btn, st.grey, { flex: 1 }]}><Text style={st.btnT}>Поділитися</Text></Pressable>
            <Pressable onPress={() => { setNote(""); setStage("camera"); }} style={[st.btn, st.grey, { flex: 1 }]}><Text style={st.btnT}>Перезняти</Text></Pressable>
          </View>
          <Pressable onPress={pick} style={[st.btn, st.grey]}><Text style={st.btnT}>Нова пара</Text></Pressable>
        </View>
      </>}
    </SafeAreaView>
  </Modal>;
}

const st = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: "#000" },
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 10 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" },
  roundT: { color: "#fff", fontSize: 18 },
  title: { color: "#fff", fontSize: 17, fontWeight: "600" },
  center: { flex: 1, justifyContent: "center", paddingHorizontal: 24, gap: 18 },
  lead: { color: "#EBEBF5", fontSize: 17, lineHeight: 23, textAlign: "center" },
  stageBox: { flex: 1, alignItems: "center", justifyContent: "center" },
  controls: { paddingHorizontal: 20, paddingBottom: 14, gap: 10 },
  btn: { minHeight: 50, borderRadius: 14, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  blue: { backgroundColor: "#0A84FF" }, grey: { backgroundColor: "rgba(255,255,255,0.16)" },
  btnT: { color: "#fff", fontSize: 17, fontWeight: "600" },
  row2: { flexDirection: "row", gap: 10 },
  note: { color: "#EBEBF5", fontSize: 14, lineHeight: 19 },
  meta: { color: "rgba(255,255,255,0.6)", fontSize: 13, textAlign: "center" },
  shutterRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 4 },
  over: { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 12, paddingBottom: 30, backgroundColor: "rgba(0,0,0,0.45)" },
  ratio: { width: 64, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" },
  ratioT: { color: "#fff", fontSize: 15, fontWeight: "600" },
  shutter: { width: 74, height: 74, borderRadius: 37, backgroundColor: "#fff", borderWidth: 5, borderColor: "rgba(255,255,255,0.35)", alignItems: "center", justifyContent: "center" },
  sliderRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  sliderLabel: { color: "#fff", fontSize: 14, width: 124 },
  sliderHit: { flex: 1, height: 36, justifyContent: "center" },
  sliderTrack: { height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.3)", overflow: "hidden" },
  sliderFill: { height: 4, backgroundColor: "#0A84FF" },
  sliderKnob: { position: "absolute", width: 24, height: 24, borderRadius: 12, backgroundColor: "#fff", marginLeft: -12, top: 6 },
  tag: { position: "absolute", top: 8, color: "#fff", backgroundColor: "rgba(0,0,0,0.6)", fontSize: 12, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden" },
});
