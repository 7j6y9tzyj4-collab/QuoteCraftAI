"use client";
// Project money screens (inventory P06, P07, P12, P14). No formula here: every figure comes from lib/v2/projectMoney.ts,
// which calls the current application's lib/statement.ts. Changes stay in memory for the visit.
import { useState } from "react";
import { AlertTriangle, CheckCircle2, Circle, CircleDot, CreditCard, DollarSign, Package, UserRound } from "lucide-react";
import { Badge, Row, Segmented, fmtDate } from "@/components/v2/ui";
import NumField from "@/components/v2/NumField";
import { useShell } from "@/components/v2/Shell";
import { money } from "@/lib/v2/demo";
import type { DemoExpense } from "@/lib/v2/demo";
import { findDuplicatePayment, materialsView, moneySummary, paymentDate, paymentDraft, withMatMode, type MatMode } from "@/lib/v2/projectMoney";
import { moveReceipt } from "@/lib/v2/receiptTools";
import { moneyStore } from "@/lib/v2/moneyStore";
import { useMoney } from "@/components/v2/owner/useMoney";
import type { Statement } from "@/lib/statement";

const METHODS = ["Zelle", "Check", "Card", "Cash"] as const;

export function PaymentsMoney({ st, today, onChange }: { st: Statement; today: string; onChange: (s: Statement) => void }) {
  const { t, locale, toast } = useShell();
  const m = moneySummary(st, today);
  // the amount is read from the text that is on screen, so an emptied or invalid field can never save an old value
  const [amountText, setAmountText] = useState("");
  const amount = paymentDraft(amountText);
  const [date, setDate] = useState(today);
  const day = paymentDate(date);   // null when the date field is cleared or not a real date
  const [method, setMethod] = useState<(typeof METHODS)[number]>("Zelle");
  const [dupOk, setDupOk] = useState(false);
  const dup = amount !== null && day ? findDuplicatePayment(st, { date: day, amount }) : null;
  const save = () => {
    if (amount === null || !day) return;
    if (dup && !dupOk) { setDupOk(true); return; }
    onChange({ ...st, payments: [...st.payments, { id: "new-" + (st.payments.length + 1), date: day, amount, method }] });
    setAmountText(""); setDupOk(false); toast(t("Payment recorded"));
  };
  return (
    <>
      <section className="qm2-stat" aria-label={t("Collect now")}>
        <span>{t("Collect now")}</span>
        <b>{money(m.due.now, true)}</b>
        <span>{m.due.partial ? t("Part of the remaining {amount}", { amount: money(m.t.balance, true) }) : m.t.balance > 0 ? t("Everything that remains") : t("Nothing to collect")}</span>
      </section>

      <div className="qm2-caption">{t("Payment schedule")}</div>
      {m.next && <p className={m.next.overdue ? "qm2-warn" : "qm2-sub"} style={{ margin: "0 0 8px" }}>
        {m.next.overdue && <AlertTriangle size={16} />}
        <span>{t("Next payment: {label} — {amount}", { label: m.next.label, amount: money(Math.round((m.next.amount - m.next.got) * 100) / 100, true) })}
          {m.next.due ? " · " + t("due {date}", { date: fmtDate(m.next.due, locale) }) : ""}{m.next.overdue ? " · " + t("Overdue") : ""}</span>
      </p>}
      {(st.schedule || []).length > 0 && !m.next && <p className="qm2-sub">{t("All stages paid.")}</p>}
      <div className="qm2-list">
        {m.stages.length === 0 ? <div className="qm2-empty">{t("No payment schedule yet.")}</div> : m.stages.map(s => (
          <Row key={s.id} chevron={false}
            icon={s.done ? <CheckCircle2 size={18} /> : s.got > 0 ? <CircleDot size={18} /> : s.overdue ? <AlertTriangle size={18} /> : <Circle size={18} />}
            iconBg={s.done ? "#34C759" : s.overdue ? "#FF3B30" : s.got > 0 ? "#FF9500" : "#8E8E93"}
            title={s.label} sub={[s.due ? fmtDate(s.due, locale) : "", s.done ? t("Paid") : s.got > 0 ? t("Partly paid {amount}", { amount: money(s.got, true) }) : s.overdue ? t("Overdue") : ""].filter(Boolean).join(" · ")}
            end={money(s.amount, true)} />))}
      </div>
      {m.stages.length > 0 && Math.abs(m.scheduled - m.t.total) > 0.01 && <p className="qm2-sub" style={{ marginTop: 6 }}>
        {t("Schedule total {total} · contract {contract} (difference {diff})", { total: money(m.scheduled, true), contract: money(m.t.total, true), diff: money(Math.round((m.t.total - m.scheduled) * 100) / 100, true) })}</p>}

      <div className="qm2-caption">{t("Payments received")}</div>
      <div className="qm2-list">{st.payments.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : st.payments.map(x => (
        <Row key={x.id} icon={<DollarSign size={18} />} iconBg="#34C759" title={money(x.amount, true)} sub={`${fmtDate(x.date, locale)} · ${x.method}`} chevron={false} />))}</div>

      <div className="qm2-caption">{t("Record payment")}</div>
      <div className="qm2-list">
        <label className="qm2-field"><span className="qm2-flabel">{t("Amount")}, $</span><input inputMode="decimal" value={amountText} placeholder="0.00" onChange={e => { setAmountText(e.target.value); setDupOk(false); }} aria-label={t("Amount")} aria-invalid={amountText.trim() !== "" && amount === null} /></label>
        <label className="qm2-field"><span className="qm2-flabel">{t("Date")}</span><input type="date" value={date} aria-invalid={!day} onChange={e => { setDate(e.target.value); setDupOk(false); }} /></label>
        <label className="qm2-field"><span className="qm2-flabel">{t("Method")}</span>
          <select value={method} onChange={e => setMethod(e.target.value as (typeof METHODS)[number])}>{METHODS.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
      </div>
      {dup && <p className="qm2-warn" role="status"><AlertTriangle size={16} /><span>{t("Possible duplicate: {amount} on {date} is already recorded.", { amount: money(dup.amount, true), date: fmtDate(dup.date, locale) })} {dupOk ? t("Tap Save again to record it anyway.") : ""}</span></p>}
      <div className="qm2-space" />
      <button className="qm2-primary" disabled={amount === null || !day} onClick={save}>{dup && dupOk ? t("Save anyway") : t("Save payment")}</button>
    </>
  );
}

export function MaterialsMoney({ projectId, st, other, onChange }: { projectId: string; st: Statement; other: DemoExpense[]; onChange: (s: Statement) => void }) {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  // P05: move a receipt to another project of the company (checked for a duplicate in the target first)
  const [moving, setMoving] = useState("");
  const [target, setTarget] = useState("");
  const move = () => {
    const res = moveReceipt(all, projectId, target, moving);
    if (res.error === "duplicate") { toast(t("That project already has this receipt")); return; }
    if (res.error) return;
    moneyStore.setAll(res.list); setMoving(""); setTarget(""); toast(t("Receipt moved"));
  };
  const v = materialsView(st), tt = v.t;
  const mode: MatMode = st.matMode === "estimate" ? "estimate" : st.matMode === "included" ? "included" : "receipts";
  const m = moneySummary(st, "");
  const payer = (p?: string, card?: string) =>
    p === "biz" ? <Badge tone="green">{t("Business card ··{card}", { card: card || "" })}</Badge>
      : p === "" ? <Badge tone="orange">{t("Ask who paid")}</Badge>
        : p ? <Badge tone="blue">{t("{name} — to reimburse", { name: p })}</Badge>
          : <Badge tone="gray">{t("Business")}</Badge>;
  return (
    <>
      <div className="qm2-caption">{t("Materials: estimate → receipts")}</div>
      {v.plan > 0 ? <section className="qm2-card qm2-pad">
        <div className="qm2-money3">
          <div><span>{t("In the estimate")}</span><b>{money(v.plan)}</b></div>
          <div><span>{t("Receipts so far")}</span><b>{money(v.spent)}</b></div>
          <div><span>{v.over ? t("Over") : t("Left")}</span><b style={{ color: v.over ? "var(--red-text)" : "var(--green-text)" }}>{v.over ? "+" : ""}{money(Math.abs(v.diff))}</b></div>
        </div>
        <div className="qm2-progress" role="img" aria-label={t("{pct}% of the estimated materials used.", { pct: v.pct })}><i style={{ width: v.pct + "%", background: v.over ? "var(--red)" : undefined }} /></div>
        <p className="qm2-sub" style={{ marginTop: 6 }}>{v.over ? t("Receipts are {amount} over the estimate.", { amount: money(v.diff) }) : t("{pct}% of the estimated materials used.", { pct: v.pct })}</p>
      </section> : <p className="qm2-sub">{t("No materials amount in the estimate yet.")}</p>}

      <div className="qm2-caption">{t("How materials are billed")}</div>
      <Segmented wrap label={t("How materials are billed")} value={mode} onChange={x => onChange(withMatMode(st, x))}
        options={[{ value: "receipts", label: t("By receipts") }, { value: "estimate", label: t("By estimate") }, { value: "included", label: t("Included in price") }]} />
      {mode === "estimate" && <div className="qm2-list" style={{ marginTop: 8 }}>
        <label className="qm2-field"><span className="qm2-flabel">{t("Estimated materials, $")}</span><NumField value={Number(st.matPlan) || 0} onValue={n => onChange({ ...st, matPlan: n })} aria-label={t("Estimated materials, $")} /></label>
      </div>}
      <p className="qm2-sub" style={{ marginTop: 8 }}>
        {tt.included ? t("The client pays only the work price {labor}; materials are in it. Receipts ({receipts}) are your cost.", { labor: money(tt.labor, true), receipts: money(tt.receipts, true) })
          : tt.fixed ? (tt.matOver > 0 ? t("The client pays the estimated {plan} plus a separate line “Additional materials (over estimate)” {over}.", { plan: money(tt.matPlan, true), over: money(tt.matOver, true) })
            : t("The client pays the estimated {plan}. If receipts stay at {receipts}, {keep} is yours.", { plan: money(tt.matPlan, true), receipts: money(tt.receipts, true), keep: money(tt.matKeep, true) }))
            : t("The client pays exactly what the receipts show: {amount}.", { amount: money(tt.receipts, true) })}
      </p>

      <div className="qm2-caption">{t("Receipts")}</div>
      <div className="qm2-list">{st.receipts.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : st.receipts.map(r => (
        <Row key={r.id} onClick={() => { setMoving(moving === r.id ? "" : r.id); setTarget(""); }} icon={<Package size={18} />} iconBg="#FF9500" chevron={false} wrap title={r.store}
          sub={<>{fmtDate(r.date, locale)}{r.receiptNo ? ` · #${r.receiptNo}` : ""}{r.items ? ` · ${r.items}` : ""}<span style={{ display: "block", marginTop: 4 }}>{payer(r.paidBy, r.card)}</span></>}
          end={money(r.amount, true)} />))}</div>
      {moving && <div className="qm2-list" style={{ marginTop: 8 }}>
        <label className="qm2-field"><span className="qm2-flabel">{t("Move to project")}</span>
          <select value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">—</option>
            {Object.values(all).filter(x => x.id !== projectId).map(x => <option key={x.id} value={x.id}>{x.project} · {x.client}</option>)}
          </select></label>
        <div className="qm2-pad" style={{ paddingTop: 0 }}><button className="qm2-primary" disabled={!target} onClick={move}>{t("Move receipt")}</button></div>
      </div>}
      {m.toClarify.length > 0 && <p className="qm2-warn"><CreditCard size={16} /><span>{t("A receipt was paid with a card that is not a business card — ask who paid.")}</span></p>}
      {m.reimburse.length > 0 && <>
        <div className="qm2-caption">{t("To reimburse")}</div>
        <div className="qm2-list">{m.reimburse.map(r => <Row key={r.name} icon={<UserRound size={18} />} iconBg="#5856D6" title={r.name} end={money(r.amount, true)} chevron={false} />)}</div>
      </>}

      {other.length > 0 && <>
        <div className="qm2-caption">{t("Other expenses")}</div>
        <div className="qm2-list">{other.map(x => <Row key={x.id} icon={<Package size={18} />} iconBg="#8E8E93" title={x.vendor} sub={`${fmtDate(x.date, locale)} · ${t(x.category)}`} end={money(x.amount, true)} chevron={false} />)}</div>
      </>}
    </>
  );
}
