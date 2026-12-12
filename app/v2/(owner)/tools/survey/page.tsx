"use client";
// More › 3D Scans & Room Plans › Site survey (inventory C05): rooms with sizes in feet and inches, doors and windows on
// walls A–D, photos and notes, the exact areas, and the work plan. Measurements are the current app's own
// (lib/survey.ts); the plan here is a sample built from those areas — in the app AI writes it (api/room-plan).
// Demo: this visit only; photos stay on this device and are never uploaded; no AI call.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Camera, ClipboardList, DoorOpen, Loader2, Plus, RectangleHorizontal, Trash2, X } from "lucide-react";
import { BackBar, DemoNote, Sheet } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { fmtInches, parseInches, type Room, type Survey } from "@/lib/survey";
import { MAX_PHOTOS, PHOTO_TYPES, PLAN_FEATURE, WALLS, areasOf, emptyRoom, opening, samplePlan } from "@/lib/v2/survey";
import { surveyStore } from "@/lib/v2/surveyStore";

type Photo = { id: string; url: string; name: string };
const DELAY = 900;

export default function SiteSurvey() {
  const { t, locale } = useShell();
  // the survey is shared with the room plan, 3D and scan tools and the new estimate: sizes are entered once
  const survey = useSyncExternalStore(surveyStore.subscribe, surveyStore.get, surveyStore.get);
  const setSurvey = (f: (s: Survey) => Survey) => surveyStore.set(f(surveyStore.get()));
  const [sel, setSelState] = useState(() => surveyStore.selected());
  const setSel = (id: string) => { surveyStore.select(id); setSelState(id); };
  const [photos, setPhotos] = useState<Record<string, Photo[]>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [del, setDel] = useState(false);
  const urls = useRef<string[]>([]);
  // sample names and notes are shown in the interface language until the user edits them; what the user types is
  // kept and shown exactly as typed (Codex, PR #27)
  // which fields were typed is kept in the shared survey, so every tool shows typed text as typed (Codex, PR #28)
  const shown = (r: Room, f: "name" | "notes") => surveyStore.shown(r, f, t);
  const typeIn = (r: Room, f: "name" | "notes", v: string) => { surveyStore.markTyped(r.id, f); setRoom({ [f]: v } as Partial<Room>); };
  const timer = useRef<number | null>(null);
  useEffect(() => () => { urls.current.forEach(u => URL.revokeObjectURL(u)); if (timer.current) window.clearTimeout(timer.current); }, []);

  const room = survey.rooms.find(r => r.id === sel) ?? survey.rooms[0]!;
  const a = areasOf(room);
  const pics = photos[room.id] ?? [];
  const plan = room.plan;                     // kept on the room (Room.plan), so the estimate can read it
  const nf = (n: number | null, unit: string) => (n === null ? "—" : `${n.toLocaleString(locale)} ${unit}`);
  // a pending plan is cancelled by any change, so a plan never shows numbers from sizes that changed meanwhile (Codex, PR #27)
  const cancelPending = () => { if (timer.current) { window.clearTimeout(timer.current); timer.current = null; setBusy(false); } };
  // a change goes through the shared survey: a size, door / window, niche or partition change clears the work plan
  // and fits the room's partitions, doors, windows and niches to the new shape; what was adjusted is said here with
  // an Undo (owner, 12 Dec 2026)
  const [fitted, setFitted] = useState<{ before: Room; text: string } | null>(null);
  const setRoom = (patch: Partial<Room>) => {
    cancelPending();
    const before = surveyStore.get().rooms.find(r => r.id === room.id);
    const notes = surveyStore.patchRoom(room.id, patch);
    setFitted(notes.length && before ? { before, text: notes.map(n => t(n.said, n.vars)).join(" ") } : null);
    setErr("");
  };
  const undoFit = () => { if (!fitted) return; const s = surveyStore.get(); surveyStore.set({ ...s, rooms: s.rooms.map(r => (r.id === fitted.before.id ? fitted.before : r)) }); setFitted(null); };
  const addRoom = () => { cancelPending(); const r = emptyRoom(t("Room {number}", { number: survey.rooms.length + 1 })); surveyStore.markTyped(r.id, "name"); surveyStore.markTyped(r.id, "notes"); setSurvey(s => ({ ...s, rooms: [...s.rooms, r] })); setSel(r.id); setErr(""); };
  const removeRoom = () => {
    cancelPending();
    (photos[room.id] ?? []).forEach(p => URL.revokeObjectURL(p.url));
    const rest = survey.rooms.filter(r => r.id !== room.id);
    setSurvey(s => ({ ...s, rooms: rest })); setSel(rest[0]!.id); setDel(false);
  };
  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    cancelPending();
    const ok = Array.from(files).filter(f => PHOTO_TYPES.includes(f.type)).slice(0, Math.max(0, MAX_PHOTOS - pics.length));
    const skipped = files.length - ok.length;
    const add = ok.map(f => { const url = URL.createObjectURL(f); urls.current.push(url); return { id: `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 7)}`, url, name: f.name }; });
    setPhotos(p => ({ ...p, [room.id]: [...(p[room.id] ?? []), ...add] }));
    setErr(skipped > 0 ? t("Some files were not added: JPEG, PNG or WebP only, up to {max} photos per room.", { max: MAX_PHOTOS }) : "");
  };
  const removePhoto = (ph: Photo) => { cancelPending(); URL.revokeObjectURL(ph.url); setPhotos(p => ({ ...p, [room.id]: (p[room.id] ?? []).filter(x => x.id !== ph.id) })); };
  const makePlan = () => {
    if (busy) return;
    const p = samplePlan(room, pics.length, new Date().toISOString());
    if (!p) { setErr(t("Length and width are needed for the floor and wall areas.")); return; }
    setErr(""); setBusy(true);
    const rid = room.id;
    timer.current = window.setTimeout(() => { timer.current = null; surveyStore.patchRoom(rid, { plan: p }); setBusy(false); }, DELAY);
  };
  const sizeField = (key: "length" | "width" | "height", label: string) => {
    const v = room[key], bad = v.trim() !== "" && parseInches(v) === null;
    return (
      <label className="qm2-field" key={key}><span className="qm2-flabel">{label}</span>
        <input value={v} inputMode="text" autoComplete="off" onChange={e => setRoom({ [key]: e.target.value } as Partial<Room>)} aria-invalid={bad || undefined} aria-describedby={bad ? `bad-${key}` : undefined} placeholder={key === "height" ? "96" : "8'6\""} />
        {bad ? <span id={`bad-${key}`} className="qm2-err" style={{ display: "block", fontSize: 13 }}>{t("Use feet and inches, e.g. 8'6\" or 102")}</span>
          : parseInches(v) !== null && <span className="qm2-sub" style={{ display: "block", fontSize: 13 }}>{fmtInches(parseInches(v))}</span>}
      </label>
    );
  };

  return (
    <div className="qm2-page">
      <BackBar href="/v2/tools/scans" label={t("3D Scans & Room Plans")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Site survey")}</h1>
      <p className="qm2-sub">{survey.address}</p>

      <div className="qm2-caption">{t("Rooms")}</div>
      <div className="qm2-list" role="listbox" aria-label={t("Rooms")}>
        {survey.rooms.map(r => { const ar = areasOf(r); return (
          <button key={r.id} role="option" aria-selected={r.id === room.id} className="qm2-row qm2-radio noicon" onClick={() => { cancelPending(); setSel(r.id); setErr(""); }}>
            <span className="qm2-radio-dot" aria-hidden />
            <span className="qm2-row-main"><span className="qm2-row-title">{r.name ? shown(r, "name") : t("Untitled room")}</span>
              <span className="qm2-row-sub" style={{ display: "block" }}>{ar.floorSqft === null ? t("Sizes missing") : t("Floor {area}", { area: nf(ar.floorSqft, "sq ft") })}{r.plan ? " · " + t("Plan ready") : ""}</span></span>
          </button>); })}
        <button className="qm2-row" onClick={addRoom}><span className="qm2-row-ico" style={{ background: "#34C759" }}><Plus size={18} /></span><span className="qm2-row-main"><span className="qm2-row-title">{t("Add room")}</span></span></button>
      </div>

      <div className="qm2-caption">{t("Room")}</div>
      <div className="qm2-list">
        <label className="qm2-field"><span className="qm2-flabel">{t("Name")}</span><input value={shown(room, "name")} onChange={e => typeIn(room, "name", e.target.value)} /></label>
        {sizeField("length", t("Length"))}
        {sizeField("width", t("Width"))}
        {sizeField("height", t("Ceiling height"))}
      </div>

      <div className="qm2-card qm2-pad" style={{ marginTop: 10 }} aria-label={t("Areas")} role="group">
        <div className="qm2-row-title" style={{ fontWeight: 600, marginBottom: 6 }}>{t("Areas")}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8 }}>
          {[[t("Floor"), nf(a.floorSqft, "sq ft")], [t("Walls (no doors, windows)"), nf(a.wallsSqft, "sq ft")], [t("Ceiling"), nf(a.ceilingSqft, "sq ft")], [t("Perimeter"), nf(a.perimeterFt, "lin ft")]].map(([k, v]) => (
            <div key={k} data-area={k}><div className="qm2-sub" style={{ fontSize: 13 }}>{k}</div><div style={{ fontWeight: 600 }}>{v}</div></div>))}
        </div>
      </div>

      <Link href="/v2/tools/plan" className="qm2-secondary" style={{ display: "flex", justifyContent: "center", marginTop: 8 }} data-to-plan>{t("Draw or adjust on the plan")}</Link>

      <div className="qm2-caption">{t("Doors and windows")}</div>
      <div className="qm2-list">
        {(room.openings ?? []).length === 0 && <div className="qm2-empty">{t("None yet.")}</div>}
        {(room.openings ?? []).map(o => (
          <div key={o.id} className="qm2-row noicon" data-opening style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="qm2-row-main"><span className="qm2-row-title">{t(o.name)}</span>
              <span className="qm2-row-sub" style={{ display: "block" }}>{`${o.w}" × ${o.h}"`}{o.count > 1 ? ` × ${o.count}` : ""}</span></span>
            <label className="qm2-sr" htmlFor={`wall-${o.id}`}>{t("Wall")}</label>
            <select id={`wall-${o.id}`} className="qm2-select" value={o.wall ?? "A"} onChange={e => setRoom({ openings: (room.openings ?? []).map(x => (x.id === o.id ? { ...x, wall: e.target.value } : x)) })}>
              {WALLS.map(w => <option key={w} value={w}>{t("Wall {wall}", { wall: w })}</option>)}
            </select>
            <button className="qm2-icon-btn" aria-label={t("Remove {name}", { name: t(o.name) })} onClick={() => setRoom({ openings: (room.openings ?? []).filter(x => x.id !== o.id) })}><X size={18} /></button>
          </div>))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
        <button className="qm2-secondary" onClick={() => setRoom({ openings: [...(room.openings ?? []), opening("door", "A")] })}><DoorOpen size={16} aria-hidden /> {t("Add door")}</button>
        <button className="qm2-secondary" onClick={() => setRoom({ openings: [...(room.openings ?? []), opening("window", "A")] })}><RectangleHorizontal size={16} aria-hidden /> {t("Add window")}</button>
      </div>

      <div className="qm2-caption">{t("Photos")} · {pics.length}/{MAX_PHOTOS}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(88px, 1fr))", gap: 8 }}>
        {pics.map(ph => (
          <div key={ph.id} style={{ position: "relative", aspectRatio: "1", borderRadius: 12, overflow: "hidden", background: "var(--card-2)" }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of a file on this device */}
            <img src={ph.url} alt={ph.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            <button className="qm2-icon-btn" aria-label={t("Remove photo")} onClick={() => removePhoto(ph)} style={{ position: "absolute", top: 4, right: 4, background: "rgba(0,0,0,0.55)", color: "#fff", borderRadius: 999 }}><X size={14} /></button>
          </div>))}
        {pics.length < MAX_PHOTOS && (
          <label className="qm2-secondary" style={{ aspectRatio: "1", borderRadius: 12, display: "grid", placeItems: "center", cursor: "pointer", textAlign: "center", fontSize: 13 }}>
            <span><Camera size={22} aria-hidden /><br />{t("Add photos")}</span>
            <input type="file" accept={PHOTO_TYPES.join(",")} multiple hidden onChange={e => { addPhotos(e.target.files); e.target.value = ""; }} data-photos />
          </label>)}
      </div>

      <div className="qm2-caption">{t("Notes")}</div>
      <div className="qm2-list"><div className="qm2-field"><label className="qm2-sr" htmlFor="room-notes">{t("Notes")}</label>
        <textarea id="room-notes" rows={3} value={shown(room, "notes")} onChange={e => typeIn(room, "notes", e.target.value)} placeholder={t("What the client wants, what stays, what to check")} style={{ width: "100%" }} /></div></div>

      {fitted && <p className="qm2-sub" role="status" data-fitted style={{ margin: "10px 4px 0" }}>{fitted.text}{" "}
        <button className="qm2-link-btn" style={{ padding: "4px 2px" }} onClick={undoFit}>{t("Undo")}</button></p>}
      {err && <p className="qm2-err" role="alert" style={{ marginTop: 10 }}>{err}</p>}
      <button className="qm2-primary" style={{ marginTop: 14 }} onClick={makePlan} disabled={busy} aria-busy={busy}>
        {busy ? <Loader2 size={18} className="qm2-spin" aria-hidden /> : <ClipboardList size={18} aria-hidden />} {busy ? t("Making the plan…") : plan ? t("Make the plan again") : t("Make work plan")}</button>
      <p className="qm2-sub" style={{ margin: "6px 4px 0", textAlign: "center" }}>{t("In the app: AI credits: {credits}", { credits: PLAN_FEATURE.credits })}</p>

      {plan && (
        <div className="qm2-card qm2-pad" style={{ marginTop: 12 }} role="region" aria-label={t("Work plan")} data-plan>
          <div className="qm2-row-title" style={{ fontWeight: 600 }}>{t("Work plan")} · {room.name ? shown(room, "name") : t("Untitled room")}</div>
          <p className="qm2-sub" style={{ margin: "4px 0 0" }}>{t(plan.summary)} {t(plan.condition)}</p>
          <div className="qm2-list" style={{ marginTop: 10 }}>
            {plan.tasks.map(tk => (
              <div key={tk.name} className="qm2-row noicon" data-task><span className="qm2-row-main wrap"><span className="qm2-row-title">{t(tk.name)}</span>
                <span className="qm2-row-sub" style={{ display: "block" }}>{t(tk.basis)}</span></span><span className="qm2-row-end">{tk.qty.toLocaleString(locale)} {tk.unit}</span></div>))}
          </div>
          {plan.questions.length > 0 && <>
            <div className="qm2-caption">{t("Questions")}</div>
            <ul style={{ margin: 0, paddingLeft: 20 }}>{plan.questions.map(q => <li key={q} className="qm2-sub">{t(q)}</li>)}</ul>
          </>}
          <Link className="qm2-secondary" href="/v2/estimates/new?from=survey" style={{ display: "flex", justifyContent: "center", marginTop: 12 }}>{t("Create estimate from the plan")}</Link>
        </div>)}

      {survey.rooms.length > 1 && <button className="qm2-ghost qm2-danger-text" style={{ marginTop: 14 }} onClick={() => setDel(true)}><Trash2 size={16} aria-hidden /> {t("Delete this room")}</button>}
      <Sheet open={del} onClose={() => setDel(false)} title={t("Delete {name}?", { name: room.name ? shown(room, "name") : t("Untitled room") })}>
        <p style={{ margin: "4px 0 14px" }}>{t("Its sizes, photos, notes and plan will be removed from this survey.")}</p>
        <div style={{ display: "grid", gap: 8 }}>
          <button className="qm2-secondary qm2-danger" data-confirm="delete" onClick={removeRoom}>{t("Delete")}</button>
          <button className="qm2-ghost" onClick={() => setDel(false)}>{t("Cancel")}</button>
        </div>
      </Sheet>
      <DemoNote>{t("Demo — kept for this visit only. Photos stay on this device. The plan here is a sample from the measured areas; in the app AI writes it from the photos, sizes, notes and your price list.")}</DemoNote>
    </div>
  );
}
