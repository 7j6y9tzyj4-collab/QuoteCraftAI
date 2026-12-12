"use client";
// More › 3D Scans & Room Plans › Room plan (inventory C06): one room or the whole floor, drawn to scale. Draw a room by
// finger, set each wall's exact length, add doors, windows, partitions and niches, move rooms on the floor plan, zoom,
// pan and undo. Sizes come from and go back to the shared survey (C05), so nothing is typed twice. The geometry is the
// current app's (lib/outline.ts, lib/floorGeo.ts, lib/survey.ts). "Edit in words" is a demo — in the app AI does it.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DoorOpen, Hand, Maximize, Minus, PencilLine, Plus, RectangleHorizontal, SeparatorVertical, Sparkles, SquareDashed, Undo2 } from "lucide-react";
import { BackBar, DemoNote, Segmented, Sheet } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { strokeToEdges, type Edge, type Pt } from "@/lib/outline";
import { edgeLen, type Geo, type P } from "@/lib/floorGeo";
import { fmtInches, parseInches, roomAreas, type Room } from "@/lib/survey";
import { surveyStore } from "@/lib/v2/surveyStore";
import { EDIT_FEATURE, addNiche, door, edgeSide, editInWords, floorLayout, geoOf, moveOnFloor, outlineFromDrawing, partition, sideSegment, wallLength, windowOn } from "@/lib/v2/roomPlan";

const VB_W = 360, VB_H = 300, PAD = 28;
const ARROW: Record<Edge["dir"], string> = { R: "→", D: "↓", L: "←", U: "↑" };
type View = { s: number; tx: number; ty: number };

export default function RoomPlan() {
  const { t, locale } = useShell();
  const survey = useSyncExternalStore(surveyStore.subscribe, surveyStore.get, surveyStore.get);
  const [mode, setMode] = useState<"room" | "floor">("room");
  // opens on the room chosen in the survey, and keeps the choice for the other tools (Codex, PR #28)
  const [sel, setSelState] = useState(() => surveyStore.selected());
  const setSel = (id: string) => { surveyStore.select(id); setSelState(id); };
  const room = survey.rooms.find(r => r.id === sel) ?? survey.rooms[0]!;
  const [hist, setHist] = useState<Room[][]>([]);   // each step keeps every room it changed, as it was
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [words, setWords] = useState("");
  const [drawOpen, setDrawOpen] = useState(false);
  const [wall, setWall] = useState("A");

  // every change is undoable: the room as it was is kept first. After a size change the room's partitions, doors,
  // windows and niches are fitted to the new shape (surveyStore → lib/v2/roomFit.ts); what was adjusted is said, and
  // Undo puts all of it back.
  const apply = (id: string, patch: Partial<Room>, text?: string) => {
    const before = surveyStore.get().rooms.find(r => r.id === id); if (!before) return;
    setHist(h => [...h.slice(-49), [before]]);
    const notes = surveyStore.patchRoom(id, patch);
    const parts = [text, ...notes.map(n => t(n.said, n.vars)), notes.length ? t("Undo puts everything back.") : undefined].filter(Boolean);
    if (parts.length) setMsg({ text: parts.join(" "), ok: true });
  };
  // the first move on the floor plan fixes every room's current place, so moving one room never moves the others
  const moveRoom = (id: string, pos: P) => {
    const s = surveyStore.get(), patches = moveOnFloor(s.rooms, id, pos);
    setHist(h => [...h.slice(-49), s.rooms.filter(r => patches.some(p => p.id === r.id))]);
    surveyStore.patchRooms(patches);
  };
  const undo = () => {
    const last = hist[hist.length - 1]; if (!last) return;
    const s = surveyStore.get(), by = new Map(last.map(r => [r.id, r]));
    surveyStore.set({ ...s, rooms: s.rooms.map(r => by.get(r.id) ?? r) });
    setHist(h => h.slice(0, -1)); setMsg({ text: t("Last change undone."), ok: true });
  };

  const a = roomAreas(room);
  const g = geoOf(room);
  const isRect = g.pts.length === 4;
  const layout = useMemo(() => floorLayout(survey.rooms), [survey.rooms]);
  const fi = (n: number) => fmtInches(n);

  const runWords = () => {
    const r = editInWords(room, words);
    const text = r.msgs.map(m => t(m.said, m.vars)).join(" ");
    if (r.patch) { apply(room.id, r.patch, text); setWords(""); } else setMsg({ text, ok: false });
  };
  const addPartition = () => { const p = partition(room); if (!p) { setMsg({ text: parseInches(room.length) && parseInches(room.width) ? t("No place for a partition across the middle of this shape.") : t("Enter the length and width first."), ok: false }); return; } apply(room.id, { walls: [...(room.walls ?? []), p] }, t("Partition added.")); };

  return (
    <div className="qm2-page">
      <BackBar href="/v2/tools/scans" label={t("3D Scans & Room Plans")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Room plan")}</h1>
      <p className="qm2-sub">{t("Sizes are shared with the site survey, 3D view and estimate — enter them once.")}</p>
      <Segmented label={t("View")} value={mode} onChange={v => { setMode(v); setMsg(null); }} options={[{ value: "room", label: t("Room") }, { value: "floor", label: t("Floor plan") }]} />

      {mode === "room" && <>
        <div className="qm2-caption">{t("Room")}</div>
        <div role="radiogroup" aria-label={t("Room")} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {survey.rooms.map(r => (
            <button key={r.id} role="radio" aria-checked={r.id === room.id} className="qm2-chip" onClick={() => { setSel(r.id); setMsg(null); }}>{r.name ? surveyStore.shown(r, "name", t) : t("Untitled room")}</button>))}
        </div>
      </>}

      <PlanCanvas
        key={mode}
        label={mode === "room" ? t("Plan of {name}", { name: room.name ? surveyStore.shown(room, "name", t) : t("Untitled room") }) : t("Floor plan")}
        shapes={mode === "room" ? [{ room, geo: { ...g, pos: [0, 0] } }] : survey.rooms.map(r => ({ room: r, geo: layout.get(r.id)! }))}
        selected={room.id}
        labelOf={r => (r.name ? surveyStore.shown(r, "name", t) : t("Untitled room"))}
        onSelect={id => setSel(id)}
        onMove={mode === "floor" ? moveRoom : undefined}
        t={t}
      />

      {mode === "room" ? <>
        <div className="qm2-card qm2-pad" style={{ marginTop: 10 }} role="group" aria-label={t("Areas")}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 8 }}>
            {[[t("Floor"), a.floorSqft, "sq ft"], [t("Walls (no doors, windows)"), a.wallsSqft, "sq ft"], [t("Perimeter"), a.perimeterFt, "lin ft"]].map(([k, v, u]) => (
              <div key={String(k)} data-area={String(k)}><div className="qm2-sub" style={{ fontSize: 13 }}>{k}</div><div style={{ fontWeight: 600 }}>{v === null ? "—" : `${Number(v).toLocaleString(locale)} ${u}`}</div></div>))}
          </div>
        </div>

        <div className="qm2-caption">{t("Walls")}</div>
        <div className="qm2-list">
          {g.pts.map((_, i) => <WallRow key={`${room.id}-${i}-${g.pts.length}`} index={i} name={(isRect && edgeSide(g, i)) || String(i + 1)} len={edgeLen(g, i)} t={t}
            onSet={inches => apply(room.id, wallLength(room, i, inches), t("Wall length changed."))} />)}
        </div>

        <div className="qm2-caption">{t("Add")}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <label htmlFor="add-wall" className="qm2-sub">{t("On wall")}</label>
          <select id="add-wall" className="qm2-select" value={wall} onChange={e => setWall(e.target.value)}>{["A", "B", "C", "D"].map(w => <option key={w} value={w}>{t("Wall {wall}", { wall: w })}</option>)}</select>
        </div>
        <div className="qm2-tools">
          <button className="qm2-secondary" onClick={() => setDrawOpen(true)}><PencilLine size={16} aria-hidden /> {t("Draw by finger")}</button>
          <button className="qm2-secondary" onClick={() => apply(room.id, { openings: [...(room.openings ?? []), door(wall)] }, t("Door added on wall {wall}.", { wall }))}><DoorOpen size={16} aria-hidden /> {t("Door")}</button>
          <button className="qm2-secondary" onClick={() => apply(room.id, { openings: [...(room.openings ?? []), windowOn(wall)] }, t("Window added on wall {wall}.", { wall }))}><RectangleHorizontal size={16} aria-hidden /> {t("Window")}</button>
          <button className="qm2-secondary" onClick={addPartition}><SeparatorVertical size={16} aria-hidden /> {t("Partition")}</button>
          <button className="qm2-secondary" onClick={() => { const r = addNiche(room, wall); if (r.patch) apply(room.id, r.patch, t(r.said, r.vars)); else setMsg({ text: t(r.said, r.vars), ok: false }); }}><SquareDashed size={16} aria-hidden /> {t("Niche")}</button>
          <button className="qm2-secondary" onClick={undo} disabled={hist.length === 0} aria-label={t("Undo")}><Undo2 size={16} aria-hidden /> {t("Undo")}</button>
        </div>

        <div className="qm2-caption">{t("Edit in words")}</div>
        <form className="qm2-list" onSubmit={e => { e.preventDefault(); runWords(); }}>
          <div className="qm2-field" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label className="qm2-sr" htmlFor="plan-words">{t("Edit in words")}</label>
            <input id="plan-words" style={{ flex: 1, minWidth: 0 }} value={words} onChange={e => setWords(e.target.value)} placeholder={t("e.g. length 10 ft, add a window on wall B")} />
            <button type="submit" className="qm2-icon-btn" aria-label={t("Apply")}><Sparkles size={18} /></button>
          </div>
        </form>
        <p className="qm2-sub" style={{ margin: "6px 4px 0" }}>{t("Demo: a few simple phrases. In the app AI changes the plan from any wording (AI credits: {credits}).", { credits: EDIT_FEATURE.credits })}</p>
      </> : <>
        <p className="qm2-sub" style={{ margin: "8px 4px 0" }}><Hand size={14} aria-hidden /> {t("Drag a room to move it. Pinch or use the buttons to zoom; drag the empty space to pan.")}</p>
        <div className="qm2-card qm2-pad" style={{ marginTop: 10 }}>
          <span className="qm2-sub">{t("Total floor area")}</span>{" "}
          <b data-total>{survey.rooms.reduce((s, r) => s + (roomAreas(r).floorSqft ?? 0), 0).toLocaleString(locale, { maximumFractionDigits: 1 })} sq ft</b>
        </div>
        <button className="qm2-secondary" style={{ marginTop: 10, width: "100%" }} onClick={undo} disabled={hist.length === 0}><Undo2 size={16} aria-hidden /> {t("Undo")}</button>
      </>}

      {msg && <p className={msg.ok ? "qm2-sub" : "qm2-err"} role={msg.ok ? "status" : "alert"} style={{ margin: "10px 4px 0" }}>{msg.text}</p>}

      <Sheet open={drawOpen} onClose={() => setDrawOpen(false)} title={t("Draw the room by finger")}>
        <DrawRoom t={t} fi={fi} onSave={patch => { apply(room.id, patch, t("Room shape saved.")); setDrawOpen(false); }} />
      </Sheet>
      <DemoNote>{t("Demo — changes stay for this visit and are shared with the site survey. In the app the plan is saved with the survey.")}</DemoNote>
    </div>
  );
}

function WallRow({ index, name, len, onSet, t }: { index: number; name: string; len: number; onSet: (inches: number) => void; t: (s: string, v?: Record<string, string | number>) => string }) {
  const [txt, setTxt] = useState(fmtInches(len));
  useEffect(() => { setTxt(fmtInches(len)); }, [len]);
  const v = parseInches(txt), bad = txt.trim() !== "" && v === null;
  const commit = () => { if (v !== null && Math.abs(v - len) > 0.01) onSet(v); else if (v === null) setTxt(fmtInches(len)); };
  return (
    <label className="qm2-field" data-wall={index} style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span className="qm2-flabel" style={{ minWidth: 70 }}>{t("Wall {wall}", { wall: name })}</span>
      <input style={{ flex: 1, minWidth: 0 }} value={txt} onChange={e => setTxt(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} aria-invalid={bad || undefined} inputMode="text" />
    </label>
  );
}

function DrawRoom({ onSave, t, fi }: { onSave: (p: Partial<Room>) => void; t: (s: string, v?: Record<string, string | number>) => string; fi: (n: number) => string }) {
  const cv = useRef<HTMLCanvasElement | null>(null);
  const stroke = useRef<Pt[]>([]);
  const [edges, setEdges] = useState<Edge[] | null>(null);
  const [vals, setVals] = useState<string[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (edges) return;
    const c = cv.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1, rect = c.getBoundingClientRect();
    c.width = rect.width * dpr; c.height = rect.height * dpr;
    const g = c.getContext("2d"); if (!g) return;
    g.scale(dpr, dpr); g.lineWidth = 4; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = getComputedStyle(c).color;
    let down = false;
    const pos = (e: PointerEvent): Pt => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const start = (e: PointerEvent) => { e.preventDefault(); down = true; stroke.current = [pos(e)]; g.clearRect(0, 0, rect.width, rect.height); setErr(""); try { c.setPointerCapture(e.pointerId); } catch { /* not supported */ } };
    const move = (e: PointerEvent) => { if (!down) return; e.preventDefault(); const p = pos(e), l = stroke.current[stroke.current.length - 1]!; stroke.current.push(p); g.beginPath(); g.moveTo(l[0], l[1]); g.lineTo(p[0], p[1]); g.stroke(); };
    const end = () => { if (!down) return; down = false; const ed = strokeToEdges(stroke.current);
      if (!ed) { setErr(t("Could not read the shape. Draw the room with one closed line: start in a corner and come back to it.")); return; }
      setEdges(ed); setVals(ed.map(() => "")); };
    c.addEventListener("pointerdown", start); c.addEventListener("pointermove", move); c.addEventListener("pointerup", end); c.addEventListener("pointercancel", end);
    return () => { c.removeEventListener("pointerdown", start); c.removeEventListener("pointermove", move); c.removeEventListener("pointerup", end); c.removeEventListener("pointercancel", end); };
  }, [edges, t]);
  const entered = vals.map(v => (v.trim() ? parseInches(v) : null));
  const res = edges ? outlineFromDrawing(edges, entered) : null;
  const okPatch = res?.patch ?? null;           // only a closed shape can be saved
  if (!edges) return (
    <div>
      <p className="qm2-sub" style={{ marginTop: 0 }}>{t("Trace the room's outline with one finger. Walls become straight at 90°.")}</p>
      <canvas ref={cv} data-draw style={{ width: "100%", height: 260, borderRadius: 14, background: "var(--card-2)", color: "var(--accent)", touchAction: "none", display: "block" }} aria-label={t("Drawing area")} />
      {err && <p className="qm2-err" role="alert">{err}</p>}
    </div>);
  return (
    <div>
      <p className="qm2-sub" style={{ marginTop: 0 }}>{t("Type the length of each wall. The last ones can be left empty — they are worked out.")}</p>
      <div className="qm2-list">
        {edges.map((e, i) => (
          <label key={i} className="qm2-field" style={{ display: "flex", gap: 10, alignItems: "center" }} data-edge={i}>
            <span className="qm2-flabel" style={{ minWidth: 70 }}>{ARROW[e.dir]} {t("Wall {wall}", { wall: i + 1 })}</span>
            <input style={{ flex: 1, minWidth: 0 }} value={vals[i] ?? ""} onChange={ev => setVals(v => v.map((x, k) => (k === i ? ev.target.value : x)))} placeholder={t("e.g. 8'6\"")} aria-invalid={(vals[i] ?? "").trim() !== "" && entered[i] === null || undefined} />
          </label>))}
      </div>
      {res && res.errors.length > 0 && vals.some(v => v.trim()) && <p className="qm2-sub" role="status" style={{ margin: "8px 4px 0" }}>{t("Keep typing lengths until the shape closes.")}</p>}
      {okPatch && <p className="qm2-sub" role="status" style={{ margin: "8px 4px 0" }}>{t("Size: {size}", { size: `${fi(Number(okPatch.length))} × ${fi(Number(okPatch.width))}` })}</p>}
      <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
        <button className="qm2-primary" data-save-drawing disabled={!okPatch} onClick={() => okPatch && onSave(okPatch)}>{t("Save shape")}</button>
        <button className="qm2-ghost" onClick={() => { setEdges(null); setVals([]); }}>{t("Draw again")}</button>
      </div>
    </div>);
}

type Shape = { room: Room; geo: Geo };
function PlanCanvas({ shapes, selected, labelOf, onSelect, onMove, label, t }: {
  shapes: Shape[]; selected: string; labelOf: (r: Room) => string; onSelect: (id: string) => void; onMove?: (id: string, pos: P) => void; label: string;
  t: (s: string, v?: Record<string, string | number>) => string;
}) {
  const svg = useRef<SVGSVGElement | null>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const [live, setLive] = useState<{ id: string; pos: P } | null>(null);
  // fit everything in the frame (inches → frame units)
  const fit = useMemo(() => {
    const xs: number[] = [], ys: number[] = [];
    for (const { geo } of shapes) for (const p of geo.pts) { xs.push(geo.pos[0] + p[0]); ys.push(geo.pos[1] + p[1]); }
    const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0 || 1, h = Math.max(...ys) - y0 || 1;
    const k = Math.min((VB_W - 2 * PAD) / w, (VB_H - 2 * PAD) / h);
    return { k, ox: (VB_W - w * k) / 2 - x0 * k, oy: (VB_H - h * k) / 2 - y0 * k };
  }, [shapes]);
  const ptrs = useRef(new Map<number, [number, number]>());
  const gest = useRef<null | { kind: "pan" | "room" | "pinch"; id?: string; start: [number, number]; v: View; pos?: P; d?: number }>(null);
  const toVB = (e: { clientX: number; clientY: number }): [number, number] => { const r = svg.current!.getBoundingClientRect(); return [(e.clientX - r.left) * VB_W / r.width, (e.clientY - r.top) * VB_H / r.height]; };
  const zoom = (f: number) => setView(v => { const s = Math.max(0.4, Math.min(8, v.s * f)); const cx = VB_W / 2, cy = VB_H / 2; return { s, tx: cx - (cx - v.tx) * (s / v.s), ty: cy - (cy - v.ty) * (s / v.s) }; });
  const down = (e: React.PointerEvent, roomId?: string) => {
    e.stopPropagation();
    ptrs.current.set(e.pointerId, toVB(e));
    try { svg.current?.setPointerCapture(e.pointerId); } catch { /* not supported */ }
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()] as [[number, number], [number, number]]; gest.current = { kind: "pinch", start: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v: view, d: Math.hypot(a[0] - b[0], a[1] - b[1]) }; return; }
    if (roomId) onSelect(roomId);
    const sh = roomId ? shapes.find(s => s.room.id === roomId) : undefined;
    gest.current = roomId && onMove && sh ? { kind: "room", id: roomId, start: toVB(e), v: view, pos: sh.geo.pos } : { kind: "pan", start: toVB(e), v: view };
  };
  const move = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId)) return;
    ptrs.current.set(e.pointerId, toVB(e));
    const gs = gest.current; if (!gs) return;
    if (gs.kind === "pinch" && ptrs.current.size >= 2) {
      const [a, b] = [...ptrs.current.values()] as [[number, number], [number, number]];
      const s = Math.max(0.4, Math.min(8, gs.v.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / (gs.d || 1))), c = gs.start;
      setView({ s, tx: c[0] - (c[0] - gs.v.tx) * (s / gs.v.s), ty: c[1] - (c[1] - gs.v.ty) * (s / gs.v.s) }); return;
    }
    const p = toVB(e), dx = p[0] - gs.start[0], dy = p[1] - gs.start[1];
    if (gs.kind === "pan") setView({ ...gs.v, tx: gs.v.tx + dx, ty: gs.v.ty + dy });
    else if (gs.kind === "room" && gs.id && gs.pos) { const k = fit.k * view.s; setLive({ id: gs.id, pos: [Math.round(gs.pos[0] + dx / k), Math.round(gs.pos[1] + dy / k)] }); }
  };
  const up = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId);
    const gs = gest.current;
    if (gs?.kind === "room" && live && onMove) onMove(live.id, live.pos);
    setLive(null);
    gest.current = ptrs.current.size ? gest.current : null;
  };
  const tf = `translate(${view.tx} ${view.ty}) scale(${view.s}) translate(${fit.ox} ${fit.oy}) scale(${fit.k})`;
  const k = fit.k * view.s;   // frame units per inch, for line widths and text that keep their size
  return (
    <div style={{ position: "relative", marginTop: 12 }}>
      <svg ref={svg} viewBox={`0 0 ${VB_W} ${VB_H}`} role="img" aria-label={label} data-plan-canvas
        style={{ width: "100%", height: "auto", aspectRatio: `${VB_W} / ${VB_H}`, background: "var(--card)", borderRadius: 18, touchAction: "none", display: "block" }}
        onPointerDown={e => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={e => zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15)}>
        <g transform={tf}>
          {shapes.map(({ room, geo }) => {
            const pos = live?.id === room.id ? live.pos : geo.pos;
            const pts = geo.pts.map(p => [pos[0] + p[0], pos[1] + p[1]] as [number, number]);
            const on = room.id === selected, Ln = Math.max(...geo.pts.map(p => p[0])), W = Math.max(...geo.pts.map(p => p[1]));
            const rect = geo.pts.length === 4;
            // a door, window or niche sits on wall A–D: on a drawn shape, on the part of the outline on that side
            const wallSeg = (w: string, t0: number, len: number): [number, number, number, number] => {
              const [sx1, sy1, sx2, sy2] = sideSegment(geo, w), horiz = Math.abs(sy1 - sy2) < 0.01;
              const span = horiz ? sx2 - sx1 : sy2 - sy1, h = Math.min(len, span) / 2;
              const c = (horiz ? sx1 : sy1) + Math.max(h, Math.min(span - h, Math.max(0, Math.min(1, t0)) * span));
              return horiz ? [pos[0] + c - h, pos[1] + sy1, pos[0] + c + h, pos[1] + sy1] : [pos[0] + sx1, pos[1] + c - h, pos[0] + sx1, pos[1] + c + h];
            };
            return (
              <g key={room.id} data-room={room.id} onPointerDown={e => down(e, room.id)} style={{ cursor: onMove ? "grab" : "default" }}>
                <polygon points={pts.map(p => p.join(",")).join(" ")} fill={on ? "var(--tint-blue)" : "var(--card-2)"} stroke={on ? "var(--accent)" : "var(--text-2)"} strokeWidth={2.5 / k} strokeLinejoin="round" />
                {rect && (room.parts ?? []).filter(p => p.kind === "add").map(p => {
                  const len = parseInches(p.length) ?? 24, d = parseInches(p.depth) ?? 12, [x1, y1, x2, y2] = wallSeg(p.wall ?? "A", 0.5, len);
                  const out = p.wall === "A" ? [0, -d] : p.wall === "C" ? [0, d] : p.wall === "B" ? [d, 0] : [-d, 0];
                  return <polygon key={p.id} data-niche points={`${x1},${y1} ${x2},${y2} ${x2 + out[0]!},${y2 + out[1]!} ${x1 + out[0]!},${y1 + out[1]!}`} fill="none" stroke="var(--text-2)" strokeDasharray={`${4 / k} ${3 / k}`} strokeWidth={1.5 / k} />;
                })}
                {(room.openings ?? []).map(o => {
                  const len = parseInches(o.w) ?? 30, [x1, y1, x2, y2] = wallSeg(o.wall ?? "A", o.t ?? 0.5, len), isDoor = /door|двер/i.test(o.name);
                  return <line key={o.id} data-open={isDoor ? "door" : "window"} x1={x1} y1={y1} x2={x2} y2={y2} stroke={isDoor ? "var(--orange)" : "var(--accent)"} strokeWidth={6 / k} strokeLinecap="butt" />;
                })}
                {(room.walls ?? []).map(w => <line key={w.id} data-partition x1={pos[0] + w.x1} y1={pos[1] + w.y1} x2={pos[0] + w.x2} y2={pos[1] + w.y2} stroke="var(--text)" strokeWidth={Math.max(3 / k, w.th ?? 4.5)} strokeLinecap="square" />)}
                {shapes.length === 1 && geo.pts.map((p, i) => {
                  const q = geo.pts[(i + 1) % geo.pts.length]!, mx = pos[0] + (p[0] + q[0]) / 2, my = pos[1] + (p[1] + q[1]) / 2, len = Math.hypot(q[0] - p[0], q[1] - p[1]);
                  const horiz = Math.abs(q[1] - p[1]) < 0.5, off = 14 / k, cx = Ln / 2 + pos[0], cy = W / 2 + pos[1];
                  const tx = horiz ? mx : mx + (mx < cx ? -off : off), ty = horiz ? my + (my < cy ? -off * 0.5 : off) : my;
                  return <text key={i} x={tx} y={ty} fontSize={11 / k} textAnchor="middle" dominantBaseline="middle" fill="var(--text-2)">{fmtInches(len)}</text>;
                })}
                {shapes.length > 1 && <text x={pos[0] + Ln / 2} y={pos[1] + W / 2} fontSize={12 / k} textAnchor="middle" dominantBaseline="middle" fill="var(--text)" style={{ pointerEvents: "none" }}>{labelOf(room)}</text>}
                {rect && shapes.length === 1 && ["A", "B", "C", "D"].map((w, i) => {
                  const off = 26 / k, xy = [[pos[0] + Ln / 2, pos[1] - off], [pos[0] + Ln + off, pos[1] + W / 2], [pos[0] + Ln / 2, pos[1] + W + off], [pos[0] - off, pos[1] + W / 2]][i]!;
                  return <text key={w} x={xy[0]} y={xy[1]} fontSize={10 / k} fontWeight={700} textAnchor="middle" dominantBaseline="middle" fill="var(--accent-text)" style={{ pointerEvents: "none" }}>{w}</text>;
                })}
              </g>);
          })}
        </g>
      </svg>
      <div style={{ position: "absolute", right: 8, bottom: 8, display: "flex", gap: 6 }}>
        <button className="qm2-icon-btn qm2-float" onClick={() => zoom(1.25)} aria-label={t("Zoom in")}><Plus size={18} /></button>
        <button className="qm2-icon-btn qm2-float" onClick={() => zoom(0.8)} aria-label={t("Zoom out")}><Minus size={18} /></button>
        <button className="qm2-icon-btn qm2-float" onClick={() => setView({ s: 1, tx: 0, ty: 0 })} aria-label={t("Fit to screen")}><Maximize size={18} /></button>
      </div>
      <span className="qm2-sr" aria-live="polite" data-zoom={view.s.toFixed(2)} />
    </div>
  );
}
