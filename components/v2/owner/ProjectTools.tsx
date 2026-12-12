"use client";
// Project tools (inventory P16, P25, P27) on sample data, kept in memory for the visit.
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { CheckCircle2, Circle, Clock, ExternalLink, Send, Store } from "lucide-react";
import { Badge, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import type { Decision, Statement } from "@/lib/statement";
import { NEAR_STORES, newDecisionId, saveDecision, storeHref } from "@/lib/v2/receiptTools";
import { getOwnerSignoff } from "@/lib/v2/signoffDemo";
import { signoffStore } from "@/lib/v2/signoffStore";
import { DEMO_OWNER_CTX } from "@/lib/v2/projectMoney";

// ---------- P25: client decisions ----------
export function DecisionsSheet({ st, today, onChange }: { st: Statement; today: string; onChange: (s: Statement) => void }) {
  const { t, locale } = useShell();
  const list = st.decisions || [];
  const [edit, setEdit] = useState<Decision | null>(null);
  const [old, setOld] = useState("");
  const save = (d: Decision) => { onChange({ ...st, decisions: saveDecision(list, d, today) }); setEdit(null); };
  const waiting = list.filter(d => !d.answer.trim()).length;
  if (edit) return (
    <>
      <div className="qm2-list">
        <label className="qm2-field"><span className="qm2-flabel">{t("Question")}</span><input value={edit.question} onChange={e => setEdit({ ...edit, question: e.target.value })} placeholder={t("Wall colour by the fireplace")} /></label>
        <label className="qm2-field"><span className="qm2-flabel">{t("What the client decided (empty — still waiting)")}</span><textarea rows={2} value={edit.answer} onChange={e => setEdit({ ...edit, answer: e.target.value })} /></label>
      </div>
      <p className="qm2-sub" style={{ marginTop: 6 }}>{t("If the client changes their mind, the old answer stays in the history.")}</p>
      <div className="qm2-space" />
      <button className="qm2-primary" disabled={!edit.question.trim()} onClick={() => save(edit)}>{t("Save")}</button>
      <div className="qm2-space" />
      {list.some(x => x.id === edit.id) && <button className="qm2-secondary" onClick={() => { onChange({ ...st, decisions: list.filter(x => x.id !== edit.id) }); setEdit(null); }}>{t("Delete")}</button>}
      <button className="qm2-ghost" onClick={() => setEdit(null)}>{t("Cancel")}</button>
    </>
  );
  return (
    <>
      {waiting > 0 && <p className="qm2-sub">{t("Waiting for answers: {count}", { count: waiting })}</p>}
      <div className="qm2-list">
        {list.length === 0 && <div className="qm2-empty">{t("Write down what the client decided: colour, tile, where the lights go.")}</div>}
        {list.map(d => (
          <div key={d.id}>
            <Row onClick={() => setEdit(d)} icon={d.answer ? <CheckCircle2 size={18} /> : <Clock size={18} />} iconBg={d.answer ? "#34C759" : "#FF9500"} wrap
              title={d.question} sub={d.answer ? `${d.answer} · ${fmtDate(d.date, locale)}` : t("Waiting for the answer")} />
            {(d.history || []).length > 0 && <button className="qm2-ghost" style={{ fontSize: 13, padding: "0 16px 8px" }} aria-expanded={old === d.id} onClick={() => setOld(old === d.id ? "" : d.id)}>
              {t("Earlier answers: {count}", { count: d.history!.length })}</button>}
            {old === d.id && (d.history || []).slice().reverse().map((h, i) => <p key={i} className="qm2-sub" style={{ padding: "0 16px 6px", textDecoration: "line-through" }}>{h.answer} · {fmtDate(h.date, locale)}</p>)}
          </div>
        ))}
      </div>
      <div className="qm2-space" />
      <button className="qm2-primary" onClick={() => setEdit({ id: newDecisionId(list), question: "", answer: "", date: "" })}>{t("Add question")}</button>
    </>
  );
}

// ---------- P16: job sign-off (owner side) ----------
export function SignoffSheet({ projectId }: { projectId: string }) {
  const { t, locale } = useShell();
  useSyncExternalStore(signoffStore.subscribe, signoffStore.version, signoffStore.version);
  const v = getOwnerSignoff(DEMO_OWNER_CTX, projectId);
  if (!v) return <div className="qm2-empty">{t("Nothing here yet.")}</div>;
  const s = signoffStore.get(projectId, v.initial);
  return (
    <>
      <div className="qm2-caption">{t("Punch list")}</div>
      <div className="qm2-list">{v.items.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : v.items.map((i, k) => (
        <Row key={k} chevron={false} wrap icon={i.done ? <CheckCircle2 size={18} /> : <Circle size={18} />} iconBg={i.done ? "#34C759" : "#8E8E93"} title={i.text} />))}</div>
      <div className="qm2-space" />
      {s.status === "signed" ? <p className="qm2-sub" role="status"><Badge tone="green">{t("Signed")}</Badge> {t("Signed by {name} on {date}", { name: s.name || "", date: fmtDate(s.at || "", locale) })}
        {s.open ? " · " + t("Open items at signing: {count}", { count: s.open }) : ""}</p>
        : s.status === "sent" ? <>
          <p className="qm2-sub" role="status"><Badge tone="blue">{t("Sent")}</Badge> {t("The client signs with a finger on the link.")}</p>
          <div className="qm2-space" />
          {/* the client preview shows the demo client's own project only; another project's client opens their own link */}
          {v.clientPreview ? <Link className="qm2-secondary" href="/v2/client/signoff" style={{ display: "flex", justifyContent: "center", gap: 8 }}><ExternalLink size={18} />{t("Open as the client")}</Link>
            : <p className="qm2-sub">{t("The client of this project opens it from the link on their phone.")}</p>}
        </>
          : <button className="qm2-primary" onClick={() => signoffStore.send(projectId, v.initial)}><Send size={20} />{t("Create sign-off link")}</button>}
    </>
  );
}

// ---------- P27: nearest stores ----------
export function StoresSheet({ address }: { address: string }) {
  const { t } = useShell();
  return (
    <>
      <p className="qm2-sub">{t("Maps search for the store near the job address.")}</p>
      <div className="qm2-list">{NEAR_STORES.map(s => (
        <Row key={s} href={storeHref(s, address)} icon={<Store size={18} />} iconBg="#FF9500" title={s} sub={address} />))}</div>
    </>
  );
}
