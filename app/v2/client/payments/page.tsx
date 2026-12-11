"use client";
import { CreditCard, DollarSign } from "lucide-react";
import PortalHeader from "@/components/v2/client/Header";
import { DemoNote, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, money, projectById, received } from "@/lib/v2/demo";
import { portal } from "@/lib/v2/demo2";

export default function ClientPayments() {
  const { toast, t, locale } = useShell();
  const p = projectById(portal.projectId)!;
  return (
    <div className="qm2-page">
      <PortalHeader />
      <h1 className="qm2-large">{t("Payments")}</h1>
      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Payments")}>
        <div className="qm2-fin-label">{t("Remaining Balance")}</div>
        <div className="qm2-fin-big">{money(balance(p))}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">{t("Contract Total")}</span><b>{money(p.contract)}</b></div>
          <div><span className="qm2-fin-label">{t("Paid to Date")}</span><b>{money(received(p))}</b></div>
        </div>
      </section>
      <div className="qm2-space" />
      <button className="qm2-primary" onClick={() => toast(t("Demo — online payment uses the existing checkout"))}><CreditCard size={20} />{t("Make a Payment")}</button>
      <div className="qm2-caption">{t("Payment History")}</div>
      <div className="qm2-list">
        {[...p.payments].sort((a, b) => b.date.localeCompare(a.date)).map(x => (
          <Row key={x.id} icon={<DollarSign size={18} />} iconBg="#34C759" title={money(x.amount)} sub={`${fmtDate(x.date, locale, { month: "long", day: "numeric", year: "numeric" })} · ${x.method}`} chevron={false} />
        ))}
      </div>
      <DemoNote>{t("Existing client links, signing and online payment keep working the same way — only the look changes.")}</DemoNote>
    </div>
  );
}
