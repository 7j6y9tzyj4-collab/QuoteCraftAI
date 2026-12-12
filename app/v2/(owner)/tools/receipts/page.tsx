"use client";
import { useState } from "react";
import { FileSpreadsheet, Mail, Mic, Search, Sparkles } from "lucide-react";
import { BackBar, DemoNote, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useMoney } from "@/components/v2/owner/useMoney";
import { moneyStore } from "@/lib/v2/moneyStore";
import { money } from "@/lib/v2/demo";
import { BATCH, applyBatch } from "@/lib/v2/receiptTools";

// Receipts & Expenses (inventory P04, P05 batch, P19, P23, P24): one place for every way a receipt arrives.
export default function ReceiptsHub() {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  const count = Object.values(all).reduce((a, s) => a + s.receipts.length, 0);
  const [pick, setPick] = useState<Record<string, string>>(() => Object.fromEntries(BATCH.map(b => [b.id, b.suggest])));
  const turner = Object.values(all).filter(s => s.clientId === "c-turner");
  const add = () => {
    const r = applyBatch(all, pick);
    moneyStore.setAll(r.list);
    toast(r.skipped ? t("Added: {added}. Skipped duplicates: {skipped}", { added: r.added, skipped: r.skipped }) : t("Added: {added}", { added: r.added }));
  };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Receipts & Expenses")}</h1>
      <p className="qm2-sub">{t("Receipts in all projects: {count}", { count })}</p>
      <div className="qm2-space" />
      <div className="qm2-list">
        <Row href="/v2/tools/receipts/import" icon={<FileSpreadsheet size={18} />} iconBg="#34C759" title={t("Import purchases")} sub="Home Depot · Lowe's · Menards" />
        <Row href="/v2/tools/receipts/mail" icon={<Mail size={18} />} iconBg="#007AFF" title={t("Receipts from e-mail")} />
        <Row href="/v2/tools/receipts/find" icon={<Search size={18} />} iconBg="#FF9500" title={t("Where did I buy this?")} />
        <Row href="/v2/tools/receipts/voice" icon={<Mic size={18} />} iconBg="#FF2D55" title={t("Voice log")} sub={t("Hours, payments and receipts by voice")} />
      </div>

      <div className="qm2-caption">{t("Assign a batch across a client's projects")}</div>
      <p className="qm2-sub" style={{ margin: "0 0 8px" }}><Sparkles size={14} /> {t("The AI suggests a project for each receipt; you confirm.")}</p>
      <div className="qm2-list">{BATCH.map(b => (
        <label key={b.id} className="qm2-field">
          <span className="qm2-flabel">{b.store} · {fmtDate(b.date, locale)} · {money(b.amount, true)} — {b.items} · {t(b.why)}</span>
          <select value={pick[b.id] || ""} onChange={e => setPick({ ...pick, [b.id]: e.target.value })} aria-label={`${b.store} ${money(b.amount, true)}`}>
            <option value="">{t("Do not add")}</option>
            {turner.map(s => <option key={s.id} value={s.id}>{s.project}</option>)}
          </select>
        </label>))}</div>
      <div className="qm2-space" />
      <button className="qm2-primary" disabled={!Object.values(pick).some(Boolean)} onClick={add}>{t("Add to projects")}</button>
      <DemoNote>{t("Sample receipts. In the app the AI reads your receipts and nothing is added until you confirm.")}</DemoNote>
    </div>
  );
}
