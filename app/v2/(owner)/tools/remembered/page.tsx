"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { BackBar, DemoNote } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { demoRememberedRules } from "@/lib/v2/demoEstimate";

// "What the app remembers": rules learned from the owner's own edits. Sample rules; nothing is saved.
export default function Remembered() {
  const { t, toast } = useShell();
  const [rules, setRules] = useState(demoRememberedRules);
  const [text, setText] = useState("");
  const add = () => { const v = text.trim(); if (!v) return; setRules(r => [...r, { id: "n" + Date.now(), text: v, on: true }]); setText(""); toast(t("Demo — the rule stays on this screen only")); };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("What the app remembers")}</h1>
      <p className="qm2-sub">{t("When you correct an estimate and it is your habit, the app keeps it as a rule and uses it in new estimates. One-off changes are not remembered.")}</p>
      <div className="qm2-space" />
      {rules.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : (
        <div className="qm2-list">
          {rules.map(r => (
            <div className="qm2-field" key={r.id}>
              <div className="qm2-row-flex" style={{ justifyContent: "space-between" }}>
                <input value={r.text} aria-label={t("Rule")} style={{ flex: 1, minWidth: 0 }} onChange={e => setRules(xs => xs.map(x => (x.id === r.id ? { ...x, text: e.target.value } : x)))} />
                <input type="checkbox" className="qm2-switch" checked={r.on} aria-label={`${t("Use this rule")}: ${r.text}`} onChange={e => setRules(xs => xs.map(x => (x.id === r.id ? { ...x, on: e.target.checked } : x)))} />
                <button className="qm2-icon-btn" style={{ color: "var(--red-text)" }} aria-label={`${t("Remove")}: ${r.text}`} onClick={() => setRules(xs => xs.filter(x => x.id !== r.id))}><Trash2 size={18} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="qm2-caption">{t("Add your own rule")}</div>
      <div className="qm2-list">
        <div className="qm2-field"><label htmlFor="nr">{t("Rule")}</label><textarea id="nr" value={text} onChange={e => setText(e.target.value)} placeholder={t("For example: in bathrooms always add waterproofing")} /></div>
      </div>
      <div className="qm2-space" />
      <button className="qm2-primary" disabled={!text.trim()} onClick={add}><Plus size={20} />{t("Add Rule")}</button>
      <DemoNote>{t("Sample rules. In the app they come from your own edits and are saved to your account.")}</DemoNote>
    </div>
  );
}
