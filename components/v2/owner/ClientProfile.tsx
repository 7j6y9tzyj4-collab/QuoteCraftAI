"use client";
import Link from "next/link";
import ClientLinkCard from "./ClientLinkCard";
import { Phone, MessageCircle, Mail, Navigation, Plus, FileText, DollarSign, Globe, StickyNote, Contact } from "lucide-react";
import { Avatar, BackBar, Badge, Row, fmtDate, maps, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, clientById, estimateStatus, estimates, money, projectStatus, received, sum } from "@/lib/v2/demo";
import { liveProjects } from "@/lib/v2/projectMoney";
import { useMoney } from "@/components/v2/owner/useMoney";

export default function ClientProfile({ id }: { id: string }) {
  const { toast, t, locale } = useShell();
  const all = useMoney();
  const c = clientById(id);                       // identity by clientId only — never by name
  if (!c) return <div className="qm2-page"><BackBar href="/v2/clients" label={t("Clients")} /><div className="qm2-empty">{t("Nothing here yet.")}</div></div>;
  const ps = liveProjects(all).filter(p => p.clientId === c.id);   // by clientId only; amounts follow the visit's changes
  const est = estimates.filter(e => e.clientId === c.id);
  const pays = ps.flatMap(p => p.payments.map(x => ({ ...x, project: p.title }))).sort((a, b) => b.date.localeCompare(a.date));
  const value = sum(ps.map(p => p.contract)), rec = sum(ps.map(received)), bal = sum(ps.map(balance));
  return (
    <div className="qm2-page">
      <BackBar href="/v2/clients" label={t("Clients")} />
      <div style={{ textAlign: "center", marginTop: 4 }}>
        <Avatar name={c.name} lg />
        <h1 className="qm2-large" style={{ fontSize: 28, marginTop: 10 }}>{c.name}</h1>
        <div className="qm2-sub">{c.city} · {t("Client since")} {fmtDate(c.since, locale, { month: "short", year: "numeric" })}</div>
      </div>
      <div className="qm2-actions4">
        <a href={tel(c.phone)}><Phone size={20} /><span>{t("Call")}</span></a>
        <a href={sms(c.phone)}><MessageCircle size={20} /><span>{t("Message")}</span></a>
        <a href={`mailto:${c.email}`}><Mail size={20} /><span>{t("Email")}</span></a>
        <a href={maps(`${c.address}, ${c.city}`)} target="_blank" rel="noreferrer"><Navigation size={20} /><span>{t("Directions")}</span></a>
      </div>
      <div className="qm2-stats">
        <div className="qm2-stat"><b style={{ fontSize: 18 }}>{money(value)}</b><span>{t("Total Project Value")}</span></div>
        <div className="qm2-stat"><b style={{ fontSize: 18 }}>{money(rec)}</b><span>{t("Received")}</span></div>
        <div className="qm2-stat"><b style={{ fontSize: 18 }}>{money(bal)}</b><span>{t("Balance")}</span></div>
      </div>
      <div className="qm2-space" />
      <Link className="qm2-primary" href="/v2/estimates/new"><Plus size={22} strokeWidth={2.4} />{t("New Estimate")}</Link>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">{t("Projects")}</div>
          <div className="qm2-list">
            {ps.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : ps.map(p => (
              <Row key={p.id} href={`/v2/projects/${p.id}`} title={p.title} sub={money(p.contract)} end={<Badge tone={projectStatus[p.status].tone}>{t(projectStatus[p.status].label)}</Badge>} />
            ))}
          </div>
          <div className="qm2-caption">{t("Estimates & Invoices")}</div>
          <div className="qm2-list">
            {est.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : est.map(e => (
              <Row key={e.id} href="/v2/estimates/new?demo=result" icon={<FileText size={18} />} title={e.title} sub={`#${e.id.slice(2)} · ${money(e.total)}`} end={<Badge tone={estimateStatus[e.status].tone}>{t(estimateStatus[e.status].label)}</Badge>} />
            ))}
          </div>
        </div>
        <div>
          <div className="qm2-caption">{t("Payment History")}</div>
          <div className="qm2-list">
            {pays.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : pays.map(x => (
              <Row key={x.id} icon={<DollarSign size={18} />} iconBg="#34C759" title={money(x.amount)} sub={`${fmtDate(x.date, locale, { month: "short", day: "numeric", year: "numeric" })} · ${x.method} · ${x.project}`} chevron={false} />
            ))}
          </div>
          <div className="qm2-caption">{t("Client link")}</div>
          <ClientLinkCard clientId={c.id} clientName={c.name} />
          <div className="qm2-caption">{t("More")}</div>
          <div className="qm2-list">
            <Row href="/v2/client" icon={<Globe size={18} />} iconBg="#5856D6" title={t("Client Portal")} sub={t("What the client sees")} />
            <Row onClick={() => toast(t("Opens notes"))} icon={<StickyNote size={18} />} iconBg="#FFCC00" title={t("Notes")} sub={c.notes || "—"} />
            <Row onClick={() => toast(t("Opens contact details"))} icon={<Contact size={18} />} iconBg="#8E8E93" title={t("Contact Details")} sub={`${c.address}, ${c.city}`} />
          </div>
        </div>
      </div>
    </div>
  );
}
