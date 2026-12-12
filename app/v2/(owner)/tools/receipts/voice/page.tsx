"use client";
import { useState } from "react";
import { AlertTriangle, Mic } from "lucide-react";
import { BackBar, DemoNote, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useMoney } from "@/components/v2/owner/useMoney";
import { moneyStore } from "@/lib/v2/moneyStore";
import { money } from "@/lib/v2/demo";
import { workerById } from "@/lib/v2/demo2";
import { VOICE_SAMPLE, applyVoice, voiceDuplicate } from "@/lib/v2/receiptTools";

// P19: hours, payments and receipts without a photo, by voice. A sample of what speech-to-text and the AI return;
// the owner checks every line, and a line that would duplicate an existing entry starts switched off.
export default function VoiceLog() {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  const [on, setOn] = useState<boolean[] | null>(null);
  const start = () => setOn(VOICE_SAMPLE.actions.map(a => !voiceDuplicate(all, a)));
  const save = () => {
    if (!on) return;
    const chosen = VOICE_SAMPLE.actions.filter((_, i) => on[i]);
    moneyStore.setAll(applyVoice(all, chosen)); setOn(null);
    toast(t("Added: {added}", { added: chosen.length }));
  };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/tools/receipts" label={t("Receipts & Expenses")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Voice log")}</h1>
      <p className="qm2-sub">{t("Say who worked how long, who paid what and what you bought — the app turns it into entries for you to check.")}</p>
      <div className="qm2-space" />
      <button className="qm2-primary" onClick={start}><Mic size={20} />{t("Use the sample recording")}</button>
      {on && <>
        <div className="qm2-caption">{t("What was heard")}</div>
        <p className="qm2-card qm2-pad" style={{ margin: 0 }}>{VOICE_SAMPLE.text}</p>
        <div className="qm2-caption">{t("Entries")}</div>
        <div className="qm2-list">{VOICE_SAMPLE.actions.map((a, i) => {
          const dup = voiceDuplicate(all, a), proj = all[a.projectId]?.project || "";
          const label = a.type === "hours" ? t("{hours} h · {name}", { hours: a.hours, name: workerById(a.workerId)?.name || "" })
            : a.type === "payment" ? t("Payment {amount} · {method}", { amount: money(a.amount, true), method: a.method })
              : t("Receipt {amount} · {store}", { amount: money(a.amount, true), store: a.store });
          return (
            <label key={i} className="qm2-field">
              <div className="qm2-row-flex" style={{ justifyContent: "space-between", gap: 12 }}>
                <span><b>{label}</b><span className="qm2-flabel" style={{ margin: 0 }}>{proj} · {fmtDate(a.date, locale)}</span>
                  {dup && <span className="qm2-flabel" style={{ color: "var(--orange-text)", margin: 0 }}><AlertTriangle size={12} /> {t("Looks like a duplicate of an existing entry")}</span>}</span>
                <input type="checkbox" className="qm2-switch" checked={on[i]} aria-label={label} onChange={e => setOn(on.map((x, k) => (k === i ? e.target.checked : x)))} />
              </div>
            </label>);
        })}</div>
        <div className="qm2-space" />
        <button className="qm2-primary" disabled={!on.some(Boolean)} onClick={save}>{t("Add checked entries")}</button>
      </>}
      <DemoNote>{t("Sample recording. In the app your voice is turned into text and entries on the server; nothing is added until you confirm.")}</DemoNote>
    </div>
  );
}
