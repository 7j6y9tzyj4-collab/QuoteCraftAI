"use client";
import { useState } from "react";
import { DollarSign, Package, HardHat, Wrench, CircleDot } from "lucide-react";
import { BackBar, Row, Segmented } from "@/components/v2/ui";
import { balance, clientById, finance, money, projects, sum, type Period } from "@/lib/v2/demo";

const CAT = { Materials: { I: Package, bg: "#FF9500" }, Labor: { I: HardHat, bg: "#5856D6" }, Tools: { I: Wrench, bg: "#8E8E93" }, Other: { I: CircleDot, bg: "#8E8E93" } } as const;

export default function Finances() {
  const [period, setPeriod] = useState<Period>("month");
  const f = finance(period);
  const max = Math.max(1, ...f.bars.flatMap(b => [b.rec, b.exp]));
  const open = projects.filter(p => p.status !== "completed" && balance(p) > 0).sort((a, b) => balance(b) - balance(a));
  const byCat = (["Materials", "Labor", "Tools", "Other"] as const).map(k => ({ k, v: sum(f.exps.filter(e => e.category === k).map(e => e.amount)) })).filter(x => x.v > 0);
  const fmt = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const label = period === "week" ? "this week" : period === "month" ? "this month" : "this year";
  return (
    <div className="qm2-page">
      <BackBar href="/v2" label="Home" />
      <h1 className="qm2-large">Finances</h1>
      <div className="qm2-space" />
      <Segmented label="Period" value={period} onChange={setPeriod} options={[{ value: "week", label: "Week" }, { value: "month", label: "Month" }, { value: "year", label: "Year" }]} />
      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={`Profit ${label}`}>
        <div className="qm2-fin-label">Profit {label}</div>
        <div className="qm2-fin-big" style={{ color: f.profit < 0 ? "#FF6961" : undefined }}>{money(f.profit)}</div>
        <div className="qm2-fin-grid" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
          <div><span className="qm2-fin-label">Received</span><b style={{ fontSize: 17 }}>{money(f.rec)}</b></div>
          <div><span className="qm2-fin-label">Expenses</span><b style={{ fontSize: 17 }}>{money(f.exp)}</b></div>
          <div><span className="qm2-fin-label">Margin</span><b style={{ fontSize: 17 }}>{f.rec > 0 ? `${f.margin}%` : "—"}</b></div>
        </div>
        <div className="qm2-chart" role="img" aria-label="Received and expenses chart">
          {f.bars.map(b => (
            <div key={b.label}>
              <span style={{ display: "flex", gap: 3, alignItems: "flex-end", height: "100%", width: "100%", justifyContent: "center" }}>
                <i style={{ height: `${(b.rec / max) * 100}%` }} title={`Received ${money(b.rec)}`} />
                <i className="exp" style={{ height: `${(b.exp / max) * 100}%` }} title={`Expenses ${money(b.exp)}`} />
              </span>
              <small>{b.label}</small>
            </div>
          ))}
        </div>
        <div className="qm2-legend"><span>Received</span><span className="exp">Expenses</span></div>
      </section>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">Outstanding</div>
          <div className="qm2-list">
            {open.length === 0 ? <div className="qm2-empty">Nothing outstanding.</div> : open.map(p => (
              <Row key={p.id} href={`/v2/projects/${p.id}`} title={p.title} sub={clientById(p.clientId)?.name} end={<span className="qm2-num">{money(balance(p))}</span>} />
            ))}
          </div>
          <div className="qm2-caption">Expenses by category</div>
          <div className="qm2-list">
            {byCat.length === 0 ? <div className="qm2-empty">No expenses {label}.</div> : byCat.map(({ k, v }) => {
              const { I, bg } = CAT[k];
              return <Row key={k} icon={<I size={18} />} iconBg={bg} title={k} end={<span className="qm2-num">{money(v, true)}</span>} chevron={false} />;
            })}
          </div>
        </div>
        <div>
          <div className="qm2-caption">Payments received</div>
          <div className="qm2-list">
            {f.pays.length === 0 ? <div className="qm2-empty">No payments {label}.</div> : [...f.pays].sort((a, b) => b.date.localeCompare(a.date)).map(x => (
              <Row key={x.id} icon={<DollarSign size={18} />} iconBg="#34C759" title={money(x.amount)} sub={`${fmt(x.date)} · ${x.method} · ${x.note}`} chevron={false} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
