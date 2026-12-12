"use client";
// P16: the client signs the finished job with a finger. Sample: the signature stays in memory and is not sent.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, Circle, Eraser } from "lucide-react";
import { BackBar, Badge, DemoNote, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { signoffStore } from "@/lib/v2/signoffStore";
import type { SignoffView } from "@/lib/v2/signoffDemo";

const TODAY = "2026-12-10";
// The signature pad looks like paper in every theme: a fixed light surface with dark ink, so the signature is
// always visible, whatever appearance the page starts with or switches to (Codex, PR #17 round 4).
export const PAD_PAPER = "#FFFFFF", PAD_INK = "#1D1D1F", PAD_HINT = "#6E6E73";

export default function SignoffClient({ view }: { view: SignoffView }) {
  const { t, locale, toast } = useShell();
  useSyncExternalStore(signoffStore.subscribe, signoffStore.version, signoffStore.version);
  const s = signoffStore.get(view.projectId, view.initial);
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const open = view.items.filter(i => !i.done).length;
  useEffect(() => {
    const c = canvas.current; if (!c) return;
    const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
    const g = c.getContext("2d"); if (g) { g.scale(dpr, dpr); g.lineWidth = 2.5; g.lineCap = "round"; g.strokeStyle = PAD_INK; }
  }, [s.status]);
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { drawing.current = true; e.currentTarget.setPointerCapture(e.pointerId); const g = e.currentTarget.getContext("2d"); const [x, y] = pos(e); g?.beginPath(); g?.moveTo(x, y); };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => { if (!drawing.current) return; const g = e.currentTarget.getContext("2d"); const [x, y] = pos(e); g?.lineTo(x, y); g?.stroke(); setDrawn(true); };
  const up = () => { drawing.current = false; };
  const clear = () => { const c = canvas.current; c?.getContext("2d")?.clearRect(0, 0, c.width, c.height); setDrawn(false); };
  const sign = () => { if (signoffStore.sign(view.projectId, view.initial, name, TODAY, open)) toast(t("Thank you — the job is signed off")); };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/client" label={t("Overview")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Job sign-off")}</h1>
      <div className="qm2-sub">{view.project}</div>
      <div className="qm2-caption">{t("Punch list")}</div>
      <div className="qm2-list">{view.items.map((i, k) => <Row key={k} chevron={false} wrap icon={i.done ? <CheckCircle2 size={18} /> : <Circle size={18} />} iconBg={i.done ? "#34C759" : "#8E8E93"} title={i.text} sub={i.done ? t("Done") : t("Still to do")} />)}</div>
      {s.status === "signed" ? <>
        <div className="qm2-space" />
        <p className="qm2-sub" role="status"><Badge tone="green">{t("Signed")}</Badge> {t("Signed by {name} on {date}", { name: s.name || "", date: fmtDate(s.at || "", locale) })}</p>
      </> : s.status !== "sent" ? <div className="qm2-empty">{t("Your contractor has not asked for a sign-off yet.")}</div> : <>
        {open > 0 && <p className="qm2-warn"><span>{t("Open items at signing: {count}", { count: open })}. {t("They stay on the list and the contractor still finishes them.")}</span></p>}
        <div className="qm2-caption">{t("Signature")}</div>
        <div className="qm2-card" style={{ position: "relative", background: PAD_PAPER, boxShadow: "inset 0 0 0 1px rgba(60,60,67,0.29)" }}>
          <canvas ref={canvas} aria-label={t("Sign here with your finger")} role="img" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
            style={{ width: "100%", height: 160, display: "block", touchAction: "none", background: PAD_PAPER, borderRadius: "var(--r)" }} />
          {!drawn && <span style={{ position: "absolute", left: 16, bottom: 12, pointerEvents: "none", color: PAD_HINT }}>{t("Sign here with your finger")}</span>}
          <button className="qm2-icon-btn" style={{ position: "absolute", right: 8, top: 8, color: "#0066CC" }} aria-label={t("Clear")} onClick={clear}><Eraser size={18} /></button>
        </div>
        <div className="qm2-space" />
        <div className="qm2-list">
          <label className="qm2-field"><span className="qm2-flabel">{t("Your name")}</span><input value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></label>
          <label className="qm2-field qm2-row-flex" style={{ justifyContent: "space-between", gap: 12 }}><span>{t("I accept the finished work")}</span>
            <input type="checkbox" className="qm2-switch" checked={agree} onChange={e => setAgree(e.target.checked)} /></label>
        </div>
        <div className="qm2-space" />
        <button className="qm2-primary" disabled={!drawn || !name.trim() || !agree} onClick={sign}>{t("Sign off the job")}</button>
      </>}
      <DemoNote>{t("Sample sign-off. In the app the signature is saved with the date and the open items, and the contractor gets a copy.")}</DemoNote>
    </div>
  );
}
