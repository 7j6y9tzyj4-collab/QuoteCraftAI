"use client";
import Link from "next/link";
import { Phone, MessageCircle, Mail, CreditCard, ChevronRight, Image as ImageIcon, FileSignature, PenLine } from "lucide-react";
import PortalHeader from "@/components/v2/client/Header";
import { Avatar, Badge, Row, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useApprovals, useClientData } from "@/components/v2/client/ClientShell";
import { money } from "@/lib/v2/format";
import { projectStatus } from "@/lib/v2/labels";

export default function ClientOverview() {
  const { t } = useShell();
  const { project: p, docs, company: co, greetingName } = useClientData();
  const st = projectStatus[p.status];
  const pct = p.progress && p.progress.total > 0 ? Math.round((p.progress.done / p.progress.total) * 100) : null;
  const { approved } = useApprovals();
  const waiting = docs.filter(d => d.state === "awaiting" && !approved[d.id]);
  return (
    <div className="qm2-page">
      <PortalHeader />
      <div className="qm2-space" />
      <div className="qm2-sub">{t("Hello")}, {greetingName}</div>
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{p.title}</h1>

      <div className="qm2-space" />
      <div className="qm2-card" style={{ overflow: "hidden" }}>
        <div className="qm2-hero" role="img" aria-label={t("Project photo")}><ImageIcon size={28} /></div>
        <div className="qm2-pad">
          <div className="qm2-row-flex" style={{ justifyContent: "space-between" }}><span className="qm2-muted">{t("Status")}</span><Badge tone={st.tone}>{t(st.label)}</Badge></div>
          {pct !== null && (
            <div style={{ marginTop: 10 }}>
              <div className="qm2-row-sub" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>{t("Work Progress")} · {t("{a} of {b} tasks", { a: p.progress!.done, b: p.progress!.total })}</span><span className="qm2-num">{pct}%</span></div>
              <div className="qm2-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
            </div>
          )}
        </div>
      </div>

      {waiting.length > 0 && (
        <>
          <div className="qm2-caption">{t("Needs your approval")}</div>
          <div className="qm2-list">{waiting.map(d => <Row key={d.id} wrap href={`/v2/client/doc?id=${d.id}`} icon={<FileSignature size={18} />} iconBg="#FF9500" title={d.title} sub={money(d.amount)} />)}</div>
        </>
      )}

      <div className="qm2-caption">{t("Job sign-off")}</div>
      <div className="qm2-list"><Row href="/v2/client/signoff" icon={<PenLine size={18} />} iconBg="#007AFF" title={t("Sign off the finished job")} /></div>

      <div className="qm2-space" /><div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Payments")}>
        <div className="qm2-fin-label">{t("Remaining Balance")}</div>
        <div className="qm2-fin-big">{money(p.balance)}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">{t("Contract Total")}</span><b>{money(p.contractTotal)}</b></div>
          <div><span className="qm2-fin-label">{t("Paid to Date")}</span><b>{money(p.paidToDate)}</b></div>
        </div>
        <Link className="qm2-fin-link" href="/v2/client/payments"><span className="qm2-row-flex"><CreditCard size={18} />{t("Make a Payment")}</span><ChevronRight size={18} /></Link>
      </section>

      <div className="qm2-caption">{t("Your Contractor")}</div>
      <div className="qm2-card qm2-pad">
        <div className="qm2-row-flex"><Avatar name={co.person} /><span><span style={{ display: "block", fontWeight: 600 }}>{co.person}</span><span className="qm2-sub" style={{ display: "block" }}>{co.name} · {co.city}</span></span></div>
        <div className="qm2-actions4" style={{ gridTemplateColumns: "repeat(3, 1fr)", marginBottom: 0 }}>
          <a href={tel(co.phone)} style={{ background: "var(--card-2)", boxShadow: "none" }}><Phone size={20} /><span>{t("Call")}</span></a>
          <a href={sms(co.phone)} style={{ background: "var(--card-2)", boxShadow: "none" }}><MessageCircle size={20} /><span>{t("Message")}</span></a>
          <a href={`mailto:${co.email}`} style={{ background: "var(--card-2)", boxShadow: "none" }}><Mail size={20} /><span>{t("Email")}</span></a>
        </div>
      </div>
    </div>
  );
}
