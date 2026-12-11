"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Phone, MessageCircle, Mail, Navigation, Plus, FileText, DollarSign, Globe, StickyNote, Contact } from "lucide-react";
import { Avatar, BackBar, Badge, Row, maps, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, clientById, estimateStatus, estimates, money, projectStatus, projectsOf, received, sum } from "@/lib/v2/demo";

export default function ClientProfile() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useShell();
  const c = clientById(id);                       // identity by clientId only — never by name
  if (!c) return <div className="qm2-page"><BackBar href="/v2/clients" label="Clients" /><div className="qm2-empty">Client not found.</div></div>;
  const ps = projectsOf(c.id);
  const est = estimates.filter(e => e.clientId === c.id);
  const pays = ps.flatMap(p => p.payments.map(x => ({ ...x, project: p.title }))).sort((a, b) => b.date.localeCompare(a.date));
  const value = sum(ps.map(p => p.contract)), rec = sum(ps.map(received)), bal = sum(ps.map(balance));
  const fmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  return (
    <div className="qm2-page">
      <BackBar href="/v2/clients" label="Clients" />
      <div style={{ textAlign: "center", marginTop: 4 }}>
        <Avatar name={c.name} lg />
        <h1 className="qm2-large" style={{ fontSize: 28, marginTop: 10 }}>{c.name}</h1>
        <div className="qm2-sub">{c.city} · client since {new Date(c.since + "-15").toLocaleDateString("en-US", { month: "short", year: "numeric" })}</div>
      </div>
      <div className="qm2-actions4">
        <a href={tel(c.phone)}><Phone size={20} />Call</a>
        <a href={sms(c.phone)}><MessageCircle size={20} />Message</a>
        <a href={`mailto:${c.email}`}><Mail size={20} />Email</a>
        <a href={maps(`${c.address}, ${c.city}`)} target="_blank" rel="noreferrer"><Navigation size={20} />Directions</a>
      </div>
      <div className="qm2-stats">
        <div className="qm2-stat"><b style={{ fontSize: 18 }}>{money(value)}</b><span>Total Project Value</span></div>
        <div className="qm2-stat"><b style={{ fontSize: 18 }}>{money(rec)}</b><span>Received</span></div>
        <div className="qm2-stat"><b style={{ fontSize: 18 }}>{money(bal)}</b><span>Balance</span></div>
      </div>
      <div className="qm2-space" />
      <Link className="qm2-primary" href="/v2/estimates/new"><Plus size={22} strokeWidth={2.4} />New Estimate</Link>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">Projects</div>
          <div className="qm2-list">
            {ps.length === 0 ? <div className="qm2-empty">No projects yet.</div> : ps.map(p => (
              <Row key={p.id} href={`/v2/projects/${p.id}`} title={p.title} sub={money(p.contract)} end={<Badge tone={projectStatus[p.status].tone}>{projectStatus[p.status].label}</Badge>} />
            ))}
          </div>
          <div className="qm2-caption">Estimates & Invoices</div>
          <div className="qm2-list">
            {est.length === 0 ? <div className="qm2-empty">No estimates.</div> : est.map(e => (
              <Row key={e.id} href="/v2/estimates/new?demo=result" icon={<FileText size={18} />} title={e.title} sub={`#${e.id.slice(2)} · ${money(e.total)}`} end={<Badge tone={estimateStatus[e.status].tone}>{estimateStatus[e.status].label}</Badge>} />
            ))}
          </div>
        </div>
        <div>
          <div className="qm2-caption">Payment History</div>
          <div className="qm2-list">
            {pays.length === 0 ? <div className="qm2-empty">No payments yet.</div> : pays.map(x => (
              <Row key={x.id} icon={<DollarSign size={18} />} iconBg="#34C759" title={money(x.amount)} sub={`${fmt(x.date)} · ${x.method} · ${x.project}`} chevron={false} />
            ))}
          </div>
          <div className="qm2-caption">More</div>
          <div className="qm2-list">
            <Row onClick={() => toast("Client Portal link (demo)")} icon={<Globe size={18} />} iconBg="#5856D6" title="Client Portal" sub="Estimates, change orders, photos" />
            <Row onClick={() => toast("Notes")} icon={<StickyNote size={18} />} iconBg="#FFCC00" title="Notes" sub={c.notes || "No notes"} />
            <Row onClick={() => toast("Contact details")} icon={<Contact size={18} />} iconBg="#8E8E93" title="Contact Details" sub={`${c.address}, ${c.city}`} />
          </div>
        </div>
      </div>
    </div>
  );
}
