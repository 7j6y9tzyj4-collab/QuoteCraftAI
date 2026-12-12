"use client";
import { useState } from "react";
import { Phone, MessageCircle, Navigation, Share, FileText, DollarSign, Package, HardHat, CalendarDays, Image as ImageIcon, ListTodo, FolderOpen, Plus, Receipt, MessagesSquare, PenLine, Store, ShoppingCart } from "lucide-react";
import { BackBar, Badge, DemoNote, Row, Sheet, fmtDate, maps, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { clientById, estimates, estimateStatus, money, projectById, projectStatus, today } from "@/lib/v2/demo";
import { DEMO_OWNER_CTX, loggedHours, moneySummary, projectExpenses } from "@/lib/v2/projectMoney";
import { entrySource } from "@/lib/v2/hoursCalendar";
import { moneyStore } from "@/lib/v2/moneyStore";
import { useMoney } from "@/components/v2/owner/useMoney";
import { MaterialsMoney, PaymentsMoney } from "@/components/v2/owner/ProjectMoney";
import { DecisionsSheet, SignoffSheet, StoresSheet } from "@/components/v2/owner/ProjectTools";
import ShopList from "@/components/v2/ShopList";
import { ownerShopItems } from "@/lib/v2/shopDemo";
import { shifts, workerById, workerTasks } from "@/lib/v2/demo2";

type Sec = "" | "docs" | "payments" | "expenses" | "labor" | "schedule" | "photos" | "tasks" | "files" | "add" | "decisions" | "signoff" | "stores" | "shop";

export default function ProjectDetails({ id }: { id: string }) {
  const { toast, t, locale } = useShell();
  const [sec, setSec] = useState<Sec>("");
  const p = projectById(id);
  // the project as the current application stores it; amounts come from its own functions (lib/statement.ts)
  const all = useMoney();
  const stm = all[id] || null;
  const setStm = (s: NonNullable<typeof stm>) => moneyStore.set(id, s);
  if (!p || !stm) return <div className="qm2-page"><BackBar href="/v2/projects" label={t("Projects")} /><div className="qm2-empty">{t("Nothing here yet.")}</div></div>;
  const c = clientById(p.clientId)!, st = projectStatus[p.status];
  const other = p.expenses.filter(x => x.category !== "Materials");
  const logged = loggedHours(stm);
  const m = moneySummary(stm, today.date), exp = projectExpenses(stm, other), profit = Math.round((m.t.total - exp) * 100) / 100;
  const myShifts = shifts.filter(s => s.projectId === p.id);
  const share = async () => {
    try { if (navigator.share) { await navigator.share({ title: p.title, text: `${p.title} — ${c.name}` }); return; } } catch { return; }
    toast(t("Link copied"));
  };
  const titles: Record<Exclude<Sec, "">, string> = {
    docs: t("Estimates & Invoices"), payments: t("Payments"), expenses: t("Materials & Expenses"), labor: t("Labor & Hours"),
    schedule: t("Schedule"), photos: t("Project Photos"), tasks: t("Tasks & Notes"), files: t("Documents"), add: t("Add Payment or Expense"),
    decisions: t("Client decisions"), signoff: t("Job sign-off"), stores: t("Nearest stores"), shop: t("Shopping list"),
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
          <div><span className="qm2-fin-label">{t("Contract")}</span><b>{money(m.t.total)}</b></div>
          <div><span className="qm2-fin-label">{t("Expenses")}</span><b>{money(exp)}</b></div>
          <div><span className="qm2-fin-label">{t("Received")}</span><b>{money(m.t.paid)}</b></div>
          <div><span className="qm2-fin-label">{t("Remaining payment")}</span><b>{money(m.t.balance)}</b></div>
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
            <Row onClick={() => setSec("payments")} icon={<DollarSign size={18} />} iconBg="#34C759" title={t("Payments")} sub={m.due.now > 0 ? t("Collect now") + " " + money(m.due.now) : undefined} end={stm.payments.length} />
            <Row onClick={() => setSec("expenses")} icon={<Package size={18} />} iconBg="#FF9500" title={t("Materials & Expenses")} end={money(exp)} />
            <Row onClick={() => setSec("labor")} icon={<HardHat size={18} />} iconBg="#5856D6" title={t("Labor & Hours")} end={`${Math.round((p.hours + logged.hours) * 100) / 100} h`} />
          </div>
        </div>
        <div>
          <div className="qm2-caption">{t("Work")}</div>
          <div className="qm2-list">
            <Row onClick={() => setSec("schedule")} icon={<CalendarDays size={18} />} iconBg="#FF3B30" title={t("Schedule")} sub={`${t("Start")}: ${fmtDate(p.start, locale)}`} />
            <Row onClick={() => setSec("photos")} icon={<ImageIcon size={18} />} iconBg="#32ADE6" title={t("Project Photos")} end={p.photos} />
            <Row onClick={() => setSec("tasks")} icon={<ListTodo size={18} />} iconBg="#30B0C7" title={t("Tasks & Notes")} end={p.tasks ? `${p.tasks.done}/${p.tasks.total}` : undefined} />
            <Row onClick={() => setSec("files")} icon={<FolderOpen size={18} />} iconBg="#8E8E93" title={t("Documents")} end={p.documents} />
            <Row onClick={() => setSec("decisions")} icon={<MessagesSquare size={18} />} iconBg="#AF52DE" title={t("Client decisions")} end={(stm.decisions || []).length || undefined} />
            <Row onClick={() => setSec("signoff")} icon={<PenLine size={18} />} iconBg="#007AFF" title={t("Job sign-off")} />
            <Row onClick={() => setSec("stores")} icon={<Store size={18} />} iconBg="#FF9500" title={t("Nearest stores")} />
            <Row onClick={() => setSec("shop")} icon={<ShoppingCart size={18} />} iconBg="#34C759" title={t("Shopping list")} />
          </div>
        </div>
      </div>

      <div className="qm2-space" /><div className="qm2-space" />
      <button className="qm2-primary" onClick={() => setSec("add")}><Plus size={22} strokeWidth={2.4} />{t("Add Payment or Expense")}</button>

      <Sheet open={sec !== ""} onClose={() => setSec("")} title={sec ? titles[sec] : ""}>
        {sec === "add" && (
          <div className="qm2-list">
            <Row onClick={() => setSec("payments")} icon={<DollarSign size={18} />} iconBg="#34C759" title={t("Payment received")} sub="Zelle · Check · Card · Cash" />
            <Row onClick={() => { setSec(""); toast(t("Opens the receipt scanner")); }} icon={<Receipt size={18} />} iconBg="#FF9500" title={t("Expense or receipt")} />
            <Row onClick={() => { setSec(""); toast(t("Opens hours entry")); }} icon={<HardHat size={18} />} iconBg="#5856D6" title={t("Labor hours")} />
          </div>
        )}
        {sec === "payments" && <PaymentsMoney st={stm} today={today.date} onChange={setStm} />}
        {sec === "expenses" && <MaterialsMoney projectId={p.id} st={stm} other={other} onChange={setStm} />}
        {sec === "labor" && <div className="qm2-list">{myShifts.length + logged.rows.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : <>{myShifts.map(s => (
          <Row key={s.id} icon={<HardHat size={18} />} iconBg="#5856D6" title={workerById(s.workerId)?.name} sub={`${fmtDate(s.date, locale)} · ${s.start} – ${s.end}`} end={`${s.hours} h`} chevron={false} />))}
          {logged.rows.map(w => <Row key={w.id} icon={<HardHat size={18} />} iconBg="#FF2D55" title={w.name} sub={`${fmtDate(w.date, locale)} · ${t(entrySource(w.id) === "calendar" ? "Hours calendar" : "voice log")}`} end={`${w.hours} h`} chevron={false} />)}</>}</div>}
        {sec === "docs" && <div className="qm2-list">{estimates.filter(e => e.clientId === p.clientId).map(e => (
          <Row key={e.id} href="/v2/estimates/new?demo=result" icon={<FileText size={18} />} title={e.title} sub={`#${e.id.slice(2)} · ${money(e.total)}`} end={<Badge tone={estimateStatus[e.status].tone}>{t(estimateStatus[e.status].label)}</Badge>} />))}</div>}
        {sec === "tasks" && <div className="qm2-list">{(workerTasks[p.id] || []).length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : (workerTasks[p.id] || []).map(x => <Row key={x} title={x} chevron={false} />)}</div>}
        {sec === "schedule" && <div className="qm2-list"><Row title={t("Start")} end={fmtDate(p.start, locale, { month: "long", day: "numeric", year: "numeric" })} chevron={false} />{p.end && <Row title={t("Finish")} end={fmtDate(p.end, locale, { month: "long", day: "numeric", year: "numeric" })} chevron={false} />}</div>}
        {(sec === "photos" || sec === "files") && <div className="qm2-photos">{Array.from({ length: Math.min(6, sec === "photos" ? p.photos : p.documents) }, (_, i) => <div key={i} className="qm2-ph" style={{ ["--h" as string]: 200 + i * 14 }}>{sec === "photos" ? <ImageIcon size={22} /> : <FileText size={22} />}</div>)}</div>}
        {sec === "decisions" && <DecisionsSheet st={stm} today={today.date} onChange={setStm} />}
        {sec === "signoff" && <SignoffSheet projectId={p.id} />}
        {sec === "stores" && <StoresSheet address={`${p.address}, ${p.city}`} />}
        {sec === "shop" && <ShopList projectId={p.id} initial={ownerShopItems(DEMO_OWNER_CTX, p.id) || []} by={t("Office")} />}
        {sec !== "" && sec !== "add" && <DemoNote>{t("Sample content. In the app this opens the existing screen with your data.")}</DemoNote>}
      </Sheet>
    </div>
  );
}
