"use client";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Phone, MessageCircle, Navigation, Share, FileText, DollarSign, Package, HardHat, CalendarDays, Image as ImageIcon, ListTodo, FolderOpen, Plus, Receipt } from "lucide-react";
import { BackBar, Badge, Row, Sheet, maps, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, clientById, money, projectById, projectStatus, received, spent } from "@/lib/v2/demo";

export default function ProjectDetails() {
  const { id } = useParams<{ id: string }>();
  const { toast } = useShell();
  const [sheet, setSheet] = useState(false);
  const p = projectById(id);
  if (!p) return <div className="qm2-page"><BackBar href="/v2/projects" label="Projects" /><div className="qm2-empty">Project not found.</div></div>;
  const c = clientById(p.clientId)!, st = projectStatus[p.status];
  const rec = received(p), exp = spent(p), profit = Math.round((p.contract - exp) * 100) / 100;
  const share = async () => {
    const data = { title: p.title, text: `${p.title} — ${c.name}` };
    try { if (navigator.share) { await navigator.share(data); return; } } catch { return; }
    toast("Share link copied (demo)");
  };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/projects" label="Projects" right={<Badge tone={st.tone}>{st.label}</Badge>} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{p.title}</h1>
      <div className="qm2-sub">{c.name} · {p.address}, {p.city}</div>

      <div className="qm2-space" />
      <section className="qm2-fin" aria-label="Project finances">
        <div className="qm2-fin-label">Estimated project profit</div>
        <div className="qm2-fin-big">{money(profit)}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">Contract</span><b>{money(p.contract)}</b></div>
          <div><span className="qm2-fin-label">Expenses</span><b>{money(exp)}</b></div>
          <div><span className="qm2-fin-label">Received</span><b>{money(rec)}</b></div>
          <div><span className="qm2-fin-label">Remaining payment</span><b>{money(balance(p))}</b></div>
        </div>
      </section>

      <div className="qm2-actions4">
        <a href={tel(c.phone)}><Phone size={20} />Call</a>
        <a href={sms(c.phone)}><MessageCircle size={20} />Message</a>
        <a href={maps(`${p.address}, ${p.city}`)} target="_blank" rel="noreferrer"><Navigation size={20} />Directions</a>
        <button onClick={share}><Share size={20} />Share</button>
      </div>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">Money</div>
          <div className="qm2-list">
            <Row onClick={() => toast("Estimates & invoices")} icon={<FileText size={18} />} title="Estimates & Invoices" end={p.estimates} />
            <Row onClick={() => toast("Payments")} icon={<DollarSign size={18} />} iconBg="#34C759" title="Payments" end={p.payments.length} />
            <Row onClick={() => toast("Materials & expenses")} icon={<Package size={18} />} iconBg="#FF9500" title="Materials & Expenses" end={money(exp)} />
            <Row onClick={() => toast("Labor & hours")} icon={<HardHat size={18} />} iconBg="#5856D6" title="Labor & Hours" end={`${p.hours} h`} />
          </div>
        </div>
        <div>
          <div className="qm2-caption">Work</div>
          <div className="qm2-list">
            <Row onClick={() => toast("Schedule")} icon={<CalendarDays size={18} />} iconBg="#FF3B30" title="Schedule" sub={`Started ${new Date(p.start + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}`} />
            <Row onClick={() => toast("Project photos")} icon={<ImageIcon size={18} />} iconBg="#32ADE6" title="Project Photos" end={p.photos} />
            <Row onClick={() => toast("Tasks & notes")} icon={<ListTodo size={18} />} iconBg="#30B0C7" title="Tasks & Notes" end={p.tasks ? `${p.tasks.done}/${p.tasks.total}` : undefined} />
            <Row onClick={() => toast("Documents")} icon={<FolderOpen size={18} />} iconBg="#8E8E93" title="Documents" end={p.documents} />
          </div>
        </div>
      </div>

      <div className="qm2-space" /><div className="qm2-space" />
      <button className="qm2-primary" onClick={() => setSheet(true)}><Plus size={22} strokeWidth={2.4} />Add Payment or Expense</button>

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Add to project">
        <div className="qm2-list">
          <Row onClick={() => { setSheet(false); toast("Record payment (demo)"); }} icon={<DollarSign size={18} />} iconBg="#34C759" title="Payment received" sub="Zelle, check, card or cash" />
          <Row onClick={() => { setSheet(false); toast("Scan receipt (demo)"); }} icon={<Receipt size={18} />} iconBg="#FF9500" title="Expense or receipt" sub="Scan, photo or manual" />
          <Row onClick={() => { setSheet(false); toast("Log hours (demo)"); }} icon={<HardHat size={18} />} iconBg="#5856D6" title="Labor hours" sub="You or a helper" />
        </div>
      </Sheet>
    </div>
  );
}
