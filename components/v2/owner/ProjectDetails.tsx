"use client";
import { useState } from "react";
import { Phone, MessageCircle, Navigation, Share, FileText, DollarSign, Package, HardHat, CalendarDays, Image as ImageIcon, ListTodo, FolderOpen, Plus, Receipt } from "lucide-react";
import { BackBar, Badge, DemoNote, Row, Sheet, fmtDate, maps, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, clientById, estimates, estimateStatus, money, projectById, projectStatus, received, spent } from "@/lib/v2/demo";
import { shifts, workerById, workerTasks } from "@/lib/v2/demo2";

type Sec = "" | "docs" | "payments" | "expenses" | "labor" | "schedule" | "photos" | "tasks" | "files" | "add";

export default function ProjectDetails({ id }: { id: string }) {
  const { toast, t, locale } = useShell();
  const [sec, setSec] = useState<Sec>("");
  const p = projectById(id);
  if (!p) return <div className="qm2-page"><BackBar href="/v2/projects" label={t("Projects")} /><div className="qm2-empty">{t("Nothing here yet.")}</div></div>;
  const c = clientById(p.clientId)!, st = projectStatus[p.status];
  const rec = received(p), exp = spent(p), profit = Math.round((p.contract - exp) * 100) / 100;
  const myShifts = shifts.filter(s => s.projectId === p.id);
  const share = async () => {
    try { if (navigator.share) { await navigator.share({ title: p.title, text: `${p.title} — ${c.name}` }); return; } } catch { return; }
    toast(t("Link copied"));
  };
  const titles: Record<Exclude<Sec, "">, string> = {
    docs: t("Estimates & Invoices"), payments: t("Payments"), expenses: t("Materials & Expenses"), labor: t("Labor & Hours"),
    schedule: t("Schedule"), photos: t("Project Photos"), tasks: t("Tasks & Notes"), files: t("Documents"), add: t("Add Payment or Expense"),
  };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/projects" label={t("Projects")} right={<Badge tone={st.tone}>{t(st.label)}</Badge>} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{p.title}</h1>
      <div className="qm2-sub">{c.name} · {p.address}, {p.city}</div>

      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Estimated project profit")}>
        <div className="qm2-fin-label">{t("Estimated project profit")}</div>
        <div className="qm2-fin-big">{money(profit)}</div>
        <div className="qm2-fin-label" style={{ marginTop: 2 }}>{t("Contract minus recorded expenses")}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">{t("Contract")}</span><b>{money(p.contract)}</b></div>
          <div><span className="qm2-fin-label">{t("Expenses")}</span><b>{money(exp)}</b></div>
          <div><span className="qm2-fin-label">{t("Received")}</span><b>{money(rec)}</b></div>
          <div><span className="qm2-fin-label">{t("Remaining payment")}</span><b>{money(balance(p))}</b></div>
        </div>
      </section>

      <div className="qm2-actions4">
        <a href={tel(c.phone)}><Phone size={20} /><span>{t("Call")}</span></a>
        <a href={sms(c.phone)}><MessageCircle size={20} /><span>{t("Message")}</span></a>
        <a href={maps(`${p.address}, ${p.city}`)} target="_blank" rel="noreferrer"><Navigation size={20} /><span>{t("Directions")}</span></a>
        <button onClick={share}><Share size={20} /><span>{t("Share")}</span></button>
      </div>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">{t("Money")}</div>
          <div className="qm2-list">
            <Row onClick={() => setSec("docs")} icon={<FileText size={18} />} title={t("Estimates & Invoices")} end={p.estimates} />
            <Row onClick={() => setSec("payments")} icon={<DollarSign size={18} />} iconBg="#34C759" title={t("Payments")} end={p.payments.length} />
            <Row onClick={() => setSec("expenses")} icon={<Package size={18} />} iconBg="#FF9500" title={t("Materials & Expenses")} end={money(exp)} />
            <Row onClick={() => setSec("labor")} icon={<HardHat size={18} />} iconBg="#5856D6" title={t("Labor & Hours")} end={`${p.hours} h`} />
          </div>
        </div>
        <div>
          <div className="qm2-caption">{t("Work")}</div>
          <div className="qm2-list">
            <Row onClick={() => setSec("schedule")} icon={<CalendarDays size={18} />} iconBg="#FF3B30" title={t("Schedule")} sub={`${t("Start")}: ${fmtDate(p.start, locale)}`} />
            <Row onClick={() => setSec("photos")} icon={<ImageIcon size={18} />} iconBg="#32ADE6" title={t("Project Photos")} end={p.photos} />
            <Row onClick={() => setSec("tasks")} icon={<ListTodo size={18} />} iconBg="#30B0C7" title={t("Tasks & Notes")} end={p.tasks ? `${p.tasks.done}/${p.tasks.total}` : undefined} />
            <Row onClick={() => setSec("files")} icon={<FolderOpen size={18} />} iconBg="#8E8E93" title={t("Documents")} end={p.documents} />
          </div>
        </div>
      </div>

      <div className="qm2-space" /><div className="qm2-space" />
      <button className="qm2-primary" onClick={() => setSec("add")}><Plus size={22} strokeWidth={2.4} />{t("Add Payment or Expense")}</button>

      <Sheet open={sec !== ""} onClose={() => setSec("")} title={sec ? titles[sec] : ""}>
        {sec === "add" && (
          <div className="qm2-list">
            <Row onClick={() => { setSec(""); toast(t("Opens payment entry")); }} icon={<DollarSign size={18} />} iconBg="#34C759" title={t("Payment received")} sub="Zelle · Check · Card · Cash" />
            <Row onClick={() => { setSec(""); toast(t("Opens the receipt scanner")); }} icon={<Receipt size={18} />} iconBg="#FF9500" title={t("Expense or receipt")} />
            <Row onClick={() => { setSec(""); toast(t("Opens hours entry")); }} icon={<HardHat size={18} />} iconBg="#5856D6" title={t("Labor hours")} />
          </div>
        )}
        {sec === "payments" && <div className="qm2-list">{p.payments.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : p.payments.map(x => (
          <Row key={x.id} icon={<DollarSign size={18} />} iconBg="#34C759" title={money(x.amount)} sub={`${fmtDate(x.date, locale)} · ${x.method} · ${x.note}`} chevron={false} />))}</div>}
        {sec === "expenses" && <div className="qm2-list">{p.expenses.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : p.expenses.map(x => (
          <Row key={x.id} icon={<Package size={18} />} iconBg="#FF9500" title={x.vendor} sub={`${fmtDate(x.date, locale)} · ${t(x.category)}`} end={money(x.amount, true)} chevron={false} />))}</div>}
        {sec === "labor" && <div className="qm2-list">{myShifts.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : myShifts.map(s => (
          <Row key={s.id} icon={<HardHat size={18} />} iconBg="#5856D6" title={workerById(s.workerId)?.name} sub={`${fmtDate(s.date, locale)} · ${s.start} – ${s.end}`} end={`${s.hours} h`} chevron={false} />))}</div>}
        {sec === "docs" && <div className="qm2-list">{estimates.filter(e => e.clientId === p.clientId).map(e => (
          <Row key={e.id} href="/v2/estimates/new?demo=result" icon={<FileText size={18} />} title={e.title} sub={`#${e.id.slice(2)} · ${money(e.total)}`} end={<Badge tone={estimateStatus[e.status].tone}>{t(estimateStatus[e.status].label)}</Badge>} />))}</div>}
        {sec === "tasks" && <div className="qm2-list">{(workerTasks[p.id] || []).length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : (workerTasks[p.id] || []).map(x => <Row key={x} title={x} chevron={false} />)}</div>}
        {sec === "schedule" && <div className="qm2-list"><Row title={t("Start")} end={fmtDate(p.start, locale, { month: "long", day: "numeric", year: "numeric" })} chevron={false} />{p.end && <Row title={t("Finish")} end={fmtDate(p.end, locale, { month: "long", day: "numeric", year: "numeric" })} chevron={false} />}</div>}
        {(sec === "photos" || sec === "files") && <div className="qm2-photos">{Array.from({ length: Math.min(6, sec === "photos" ? p.photos : p.documents) }, (_, i) => <div key={i} className="qm2-ph" style={{ ["--h" as string]: 200 + i * 14 }}>{sec === "photos" ? <ImageIcon size={22} /> : <FileText size={22} />}</div>)}</div>}
        {sec !== "" && sec !== "add" && <DemoNote>{t("Sample content. In the app this opens the existing screen with your data.")}</DemoNote>}
      </Sheet>
    </div>
  );
}
