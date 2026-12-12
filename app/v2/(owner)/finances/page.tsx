"use client";
import { useMemo, useState } from "react";
import { CalendarDays, DollarSign, Package, HardHat, Wrench, CircleDot, Receipt, Clock, FileText, Search, MapPin } from "lucide-react";
import { Avatar, BackBar, Badge, DemoNote, Row, Segmented, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, clientById, finance, money, spent, sum, type Period } from "@/lib/v2/demo";
import { liveProjects, liveWorkerTotals } from "@/lib/v2/projectMoney";
import { entrySource } from "@/lib/v2/hoursCalendar";
import { useMoney } from "@/components/v2/owner/useMoney";
import { gpsLabel, shiftLabel, shifts, workers } from "@/lib/v2/demo2";

const CAT = { Materials: { I: Package, bg: "#FF9500" }, Labor: { I: HardHat, bg: "#5856D6" }, Tools: { I: Wrench, bg: "#8E8E93" }, Other: { I: CircleDot, bg: "#8E8E93" } } as const;
type Tab = "overview" | "transactions" | "team";
type TxF = "all" | "income" | "expenses" | "receipts";

export default function Finances() {
  const { toast, t, locale } = useShell();
  const [period, setPeriod] = useState<Period>("month");
  const [tab, setTab] = useState<Tab>("overview");
  const [sel, setSel] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [txf, setTxf] = useState<TxF>("all");
  // the visit's projects: an imported, moved or dictated receipt or a recorded payment shows here too
  const all = useMoney();
  const projects = useMemo(() => liveProjects(all), [all]);
  const f = finance(period, projects);
  const max = Math.max(1, ...f.bars.flatMap(b => [b.rec, b.exp]));
  const open = projects.filter(p => p.status !== "completed" && balance(p) > 0).sort((a, b) => balance(b) - balance(a));
  const byCat = (["Materials", "Labor", "Tools", "Other"] as const).map(k => ({ k, v: sum(f.exps.filter(e => e.category === k).map(e => e.amount)) })).filter(x => x.v > 0);
  const barLabel = (l: string) => period === "week" ? fmtDate(l, locale, { weekday: "short" }) : period === "year" ? fmtDate(l, locale, { month: "short" }) : l;
  const tx = useMemo(() => {
    const inc = projects.flatMap(p => p.payments.map(x => ({ id: x.id, date: x.date, amount: x.amount, kind: "income" as const, title: p.title, sub: `${x.method} · ${x.note}`, receipt: false })));
    const exp = projects.flatMap(p => p.expenses.map(x => ({ id: x.id, date: x.date, amount: -x.amount, kind: "expenses" as const, title: x.vendor, sub: `${x.category} · ${p.title}`, receipt: x.category === "Materials" })));
    const s = q.trim().toLowerCase();
    return [...inc, ...exp].filter(x => txf === "all" || (txf === "receipts" ? x.receipt : x.kind === txf)).filter(x => !s || (x.title + " " + x.sub).toLowerCase().includes(s)).sort((a, b) => b.date.localeCompare(a.date));
  }, [q, txf, projects]);
  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} />
      <h1 className="qm2-large">{t("Payments & Finances")}</h1>
      <div className="qm2-space" />
      <Segmented label={t("Period")} value={period} onChange={p => { setPeriod(p); setSel(null); }} options={[{ value: "week", label: t("Week") }, { value: "month", label: t("Month") }, { value: "year", label: t("Year") }]} />
      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Gross profit")}>
        <div className="qm2-fin-label">{t("Gross profit")}</div>
        <div className="qm2-fin-big" style={{ color: f.profit < 0 ? "#FF6961" : undefined }}>{money(f.profit)}</div>
        <div className="qm2-fin-label">{t("Received minus recorded job expenses. Overhead and taxes are not included.")}</div>
        <div className="qm2-fin-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
          <div><span className="qm2-fin-label">{t("Received")}</span><b style={{ fontSize: 17 }}>{money(f.rec)}</b></div>
          <div><span className="qm2-fin-label">{t("Expenses")}</span><b style={{ fontSize: 17 }}>{money(f.exp)}</b></div>
          <div><span className="qm2-fin-label">{t("Margin")}</span><b style={{ fontSize: 17 }}>{f.rec > 0 ? `${f.margin}%` : "—"}</b></div>
        </div>
        <div className="qm2-chart">
          {f.bars.map((b, i) => (
            <button key={b.label} onClick={() => setSel(sel === i ? null : i)} aria-pressed={sel === i} aria-label={`${barLabel(b.label)}: ${t("Received")} ${money(b.rec)}, ${t("Expenses")} ${money(b.exp)}`} style={{ opacity: sel === null || sel === i ? 1 : 0.45 }}>
              <span style={{ display: "flex", gap: 3, alignItems: "flex-end", height: "100%", width: "100%", justifyContent: "center" }}>
                <i style={{ height: `${(b.rec / max) * 100}%` }} />
                <i className="exp" style={{ height: `${(b.exp / max) * 100}%` }} />
              </span>
              <small>{barLabel(b.label)}</small>
            </button>
          ))}
        </div>
        <div className="qm2-legend">
          {sel === null ? <><span>{t("Received")}</span><span className="exp">{t("Expenses")}</span></> : <>
            <span>{t("Received")} {money(f.bars[sel]!.rec)}</span><span className="exp">{t("Expenses")} {money(f.bars[sel]!.exp)}</span></>}
        </div>
      </section>

      <div className="qm2-quick">
        <button onClick={() => toast(t("Opens payment entry"))}><DollarSign size={22} /><span>{t("Payment")}</span></button>
        <button onClick={() => toast(t("Opens the receipt scanner"))}><Receipt size={22} /><span>{t("Receipt")}</span></button>
        <button onClick={() => toast(t("Opens hours entry"))}><Clock size={22} /><span>{t("Hours")}</span></button>
        <button onClick={() => toast(t("Opens the invoice form"))}><FileText size={22} /><span>{t("Invoice")}</span></button>
      </div>

      <div className="qm2-caption">{t("Outstanding Payments")}</div>
      <div className="qm2-card qm2-pad" style={{ paddingBottom: 6 }}>
        <div className="qm2-row-flex" style={{ justifyContent: "space-between" }}><span className="qm2-muted">{t("Total")}</span><b className="qm2-num" style={{ fontSize: 22 }}>{money(sum(open.map(balance)))}</b></div>
        <div className="qm2-list" style={{ boxShadow: "none", margin: "8px -16px 0", borderRadius: 0, background: "transparent" }}>
          {open.map(p => <Row key={p.id} href={`/v2/projects/${p.id}`} title={p.title} sub={clientById(p.clientId)?.name} end={<span className="qm2-num">{money(balance(p))}</span>} />)}
        </div>
      </div>

      <div className="qm2-space" /><div className="qm2-space" />
      <Segmented label={t("Section")} value={tab} onChange={setTab} options={[{ value: "overview", label: t("Overview") }, { value: "transactions", label: t("Transactions") }, { value: "team", label: t("Team") }]} />

      {tab === "overview" && (
        <div className="qm2-twocol">
          <div>
            <div className="qm2-caption">{t("Expenses by category")}</div>
            <div className="qm2-list">
              {byCat.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : byCat.map(({ k, v }) => {
                const { I, bg } = CAT[k];
                return <Row key={k} icon={<I size={18} />} iconBg={bg} title={t(k)} end={<span className="qm2-num">{money(v, true)}</span>} chevron={false} />;
              })}
            </div>
          </div>
          <div>
            <div className="qm2-caption">{t("Project profitability")}</div>
            <div className="qm2-list">
              {projects.filter(p => p.expenses.length > 0).map(p => {
                const e = spent(p), m = Math.round(((p.contract - e) / p.contract) * 100);
                return <Row key={p.id} href={`/v2/projects/${p.id}`} title={p.title} sub={`${t("Contract")} ${money(p.contract)} · ${t("Expenses")} ${money(e)}`} end={<span className="qm2-num">{m}%</span>} />;
              })}
            </div>
            <DemoNote>{t("Gross margin so far: contract minus recorded expenses. It changes as expenses are added.")}</DemoNote>
          </div>
        </div>
      )}

      {tab === "transactions" && (
        <>
          <div className="qm2-toolbar"><label className="qm2-search"><Search size={18} /><input placeholder={t("Search transactions")} value={q} onChange={e => setQ(e.target.value)} aria-label={t("Search transactions")} /></label></div>
          <Segmented label={t("Filters")} value={txf} onChange={setTxf} options={[{ value: "all", label: t("All") }, { value: "income", label: t("Income") }, { value: "expenses", label: t("Expenses") }, { value: "receipts", label: t("Receipts") }]} />
          <div className="qm2-space" />
          <div className="qm2-list">
            {tx.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : tx.map(x => (
              <Row key={x.id} icon={x.kind === "income" ? <DollarSign size={18} /> : <Receipt size={18} />} iconBg={x.kind === "income" ? "#34C759" : "#FF9500"} title={x.title}
                sub={`${fmtDate(x.date, locale)} · ${x.sub}`} end={<span className="qm2-num" style={{ color: x.amount > 0 ? "var(--green)" : "var(--text)" }}>{x.amount > 0 ? "+" : "−"}{money(Math.abs(x.amount), true)}</span>} chevron={false} />
            ))}
          </div>
        </>
      )}

      {tab === "team" && (
        <>
          <div className="qm2-list" style={{ marginTop: 12 }}><Row href="/v2/tools/calendar" icon={<CalendarDays size={18} />} iconBg="#FF3B30" title={t("Hours calendar")} sub={t("Hours, payouts and planned jobs by day")} /></div>
          <div className="qm2-caption">{t("Workers")}</div>
          <div className="qm2-list">
            {workers.map(w => { const tt = liveWorkerTotals(all, w.id); return (
              <Row key={w.id} icon={<Avatar name={w.name} />} iconBg="transparent" title={w.name} sub={`${t(w.role)} · ${tt.hours} h · ${t("Accrued")} ${money(tt.accrued)}`}
                end={<span style={{ textAlign: "right" }}><span className="qm2-num" style={{ display: "block", color: "var(--text)", fontWeight: 600 }}>{money(tt.owed)}</span><span style={{ fontSize: 12 }}>{t("To pay")}</span></span>} onClick={() => toast(t("Opens settle-up with the worker"))} />
            ); })}
          </div>
          <div className="qm2-caption">{t("Work hours and GPS shifts")}</div>
          <div className="qm2-list">
            {[...shifts].sort((a, b) => b.date.localeCompare(a.date)).map(s => (
              <Row key={s.id} wrap icon={<MapPin size={18} />} iconBg={s.gps === "verified" ? "#34C759" : s.gps === "unverified" ? "#FF9500" : "#8E8E93"}
                title={`${workers.find(w => w.id === s.workerId)?.name} · ${s.hours} h`}
                sub={<>{fmtDate(s.date, locale)} · {s.start} – {s.end}<br /><Badge tone={gpsLabel[s.gps].tone}>{t(gpsLabel[s.gps].label)}</Badge> <Badge tone={shiftLabel[s.status].tone}>{t(shiftLabel[s.status].label)}</Badge></>} chevron={false} />
            ))}
            {workers.flatMap(w => liveWorkerTotals(all, w.id).logged.map(e => (
              <Row key={e.id} wrap icon={<MapPin size={18} />} iconBg="#FF2D55" title={`${w.name} · ${e.hours} h`}
                sub={<>{fmtDate(e.date, locale)} · {projects.find(p => p.id === e.projectId)?.title}<br /><Badge tone="gray">{t(entrySource(e.id) === "calendar" ? "Hours calendar" : "voice log")}</Badge></>} chevron={false} />)))}
          </div>
        </>
      )}
    </div>
  );
}
