"use client";
import { CheckCircle2, Mail } from "lucide-react";
import { BackBar, DemoNote, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useMoney } from "@/components/v2/owner/useMoney";
import { moneyStore } from "@/lib/v2/moneyStore";
import { money } from "@/lib/v2/demo";
import { applyMailed, mailTarget, mailedStatus } from "@/lib/v2/receiptTools";
import { L } from "@/lib/v2/i18n";

// P04: receipts from Gmail automatically, after a one-time set-up of a script in the owner's own Google account.
// The preview shows the steps and a sample of found receipts; it has no script, key or connection.
const STEPS = [
  L("On a computer, open script.google.com in the same Google account as your mail → New project."),
  L("Delete everything in the editor, paste the script and press Save."),
  L("At the top choose the function setup → Run → Review permissions → your account → Allow."),
  L("Done: new receipts arrive every 15 minutes; mail from the last 3 days is checked."),
];
export default function MailReceipts() {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  const list = mailedStatus(all);
  const waiting = list.filter(m => !m.inProject);
  const add = () => { const r = applyMailed(all); moneyStore.setAll(r.list); toast(t("Added: {added}", { added: r.added })); };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/tools/receipts" label={t("Receipts & Expenses")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Receipts from e-mail")}</h1>
      <p className="qm2-sub">{t("Store receipts that arrive in your mail go to the project by themselves. One-time set-up, about 3 minutes.")}</p>
      <div className="qm2-caption">{t("Set-up")}</div>
      <ol className="qm2-card qm2-pad" style={{ margin: 0, paddingLeft: 34, lineHeight: 1.5 }}>{STEPS.map(s => <li key={s}>{t(s)}</li>)}</ol>
      <div className="qm2-space" />
      <button className="qm2-secondary" onClick={() => toast(t("Demo — in the app this copies your personal script"))}>{t("Copy the script")}</button>
      <div className="qm2-caption">{t("Found in mail")}</div>
      <div className="qm2-list">{list.map(m => {
        const target = m.inProject || mailTarget(all, m.job);
        return <Row key={m.id} chevron={false} wrap icon={m.inProject ? <CheckCircle2 size={18} /> : <Mail size={18} />} iconBg={m.inProject ? "#34C759" : "#007AFF"}
          title={`${m.store} · #${m.receiptNo}`} sub={`${fmtDate(m.date, locale)} · ${m.items} · ${m.inProject ? t("Already in {project}", { project: all[m.inProject]?.project || "" }) : target ? t("Goes to {project}", { project: all[target]?.project || "" }) : t("Choose a project")}`}
          end={money(m.amount, true)} />;
      })}</div>
      <div className="qm2-space" />
      <button className="qm2-primary" disabled={!waiting.some(m => mailTarget(all, m.job))} onClick={add}>{t("Add new receipts")}</button>
      <DemoNote>{t("Sample receipts. Needs real integration: the script, its key and the mail check run in your Google account.")}</DemoNote>
    </div>
  );
}
