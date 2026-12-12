"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Download, CreditCard, Landmark } from "lucide-react";
import { BackBar, Badge, DemoNote, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useApprovals, useClientData } from "@/components/v2/client/ClientShell";
import { money } from "@/lib/v2/format";
import { docKind, docState } from "@/lib/v2/labels";
import { priceOfChoice } from "@/lib/v2/dto";

// Public document page (estimate / invoice / change order) in the 2.0 style: view, approve with a typed signature, pay.
function Doc() {
  const { toast, t, locale } = useShell();
  const id = useSearchParams().get("id") || "";
  const { docs, company } = useClientData();
  const d = docs.find(x => x.id === id);
  const { approved, approve } = useApprovals();
  const prev = approved[id];                                       // approved earlier during this visit
  const [name, setName] = useState(prev?.name || "");
  const [agree, setAgree] = useState(false);
  const done = !!prev;
  const [option, setOption] = useState<number | null>(prev?.price ? prev.price.option : null);   // nothing is chosen for the client
  const [addOns, setAddOns] = useState<string[]>(prev?.price ? prev.price.addOnIds : []);
  if (!d) return <div className="qm2-page"><BackBar href="/v2/client/documents" label={t("Documents")} /><div className="qm2-empty">{t("This link is not valid.")}</div></div>;
  // An estimate with a choice: option prices and optional-item prices come from the server; the price of the client's
  // choice is priceOfChoice() — the application's own rule for optional items. This page has no formula of its own.
  // Without options there is a single option, chosen by definition.
  const ch = d.choice;
  const many = !!ch && ch.options.length > 1;
  const picked = ch ? (many ? option : 0) : null;
  const opt = ch && picked !== null ? ch.options[picked]! : null;
  const sum = ch && picked !== null ? priceOfChoice(ch, picked, addOns) : null;
  const chosenAddOns = sum ? sum.addOnIds : [];
  const lines = opt ? opt.lines : ch ? [] : d.lines;
  const open = (d.kind === "change" || d.kind === "estimate") && (d.state === "awaiting" || d.state === "open");
  const canApprove = open && !done;
  const choiceReady = !ch || !!sum;
  const st = done ? docState.approved : docState[d.state];
  return (
    <div className="qm2-page">
      <BackBar href="/v2/client/documents" label={t("Documents")} right={<button className="qm2-icon-btn" aria-label={t("Download PDF")} onClick={() => toast(t("Demo — PDF is not generated here"))}><Download size={22} /></button>} />
      <div className="qm2-card qm2-pad">
        <div className="qm2-row-flex" style={{ justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap" }}>
          <div className="qm2-row-flex"><span className="qm2-logo" aria-hidden>{company.mark}</span><span><b style={{ display: "block" }}>{company.name}</b><span className="qm2-sub">{t(docKind[d.kind])}</span></span></div>
          <Badge tone={st.tone}>{t(st.label)}</Badge>
        </div>
        <h1 style={{ fontSize: 20, margin: "14px 0 2px", letterSpacing: "-0.01em" }}>{d.title}</h1>
        <div className="qm2-sub">{fmtDate(d.date, locale, { month: "long", day: "numeric", year: "numeric" })}</div>
        {ch && many && !opt && <p className="qm2-sub" style={{ marginTop: 14 }}>{t("Choose an option below to see what it includes.")}</p>}
        {(!ch || opt) && (
          <table className="qm2-lines"><tbody>
            {lines.map(l => <tr key={l.name}><td>{l.name}</td><td>{money(l.amount, !!ch)}</td></tr>)}
            {opt && opt.addOns.filter(a => chosenAddOns.includes(a.id)).map(a => <tr key={a.id}><td>{a.name}</td><td>{money(a.amount, true)}</td></tr>)}
            <tr><td><b>{t("Total")}</b></td><td><b>{sum ? money(sum.total, true) : money(d.amount)}</b></td></tr>
            {sum && ch && ch.depositPct > 0 && <tr><td>{t("Deposit")} {ch.depositPct}%</td><td>{money(sum.deposit, true)}</td></tr>}
          </tbody></table>
        )}
      </div>

      {ch && many && (
        <>
          <div className="qm2-caption">{t("Choose an option")}</div>
          <div className="qm2-list" role="radiogroup" aria-label={t("Choose an option")}>
            {ch.options.map((o, i) => {
              const tt = priceOfChoice(ch, i, addOns);
              return (
                <button key={i} type="button" role="radio" aria-checked={option === i} disabled={done} className="qm2-row noicon qm2-radio" onClick={() => setOption(i)}>
                  <span className="qm2-radio-dot" aria-hidden />
                  <span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block" }}>{o.name}</span></span>
                  <span className="qm2-row-end"><b className="qm2-num" style={{ color: "var(--text)" }}>{tt ? money(tt.total, true) : ""}</b></span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {opt && opt.addOns.length > 0 && (
        <>
          <div className="qm2-caption">{t("Optional items")}</div>
          <div className="qm2-list">
            {opt.addOns.map(a => (
              <label key={a.id} className="qm2-field" style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ minWidth: 0 }}><span style={{ display: "block" }}>{a.name}</span><span className="qm2-sub qm2-num">+{money(a.amount, true)}</span></span>
                <input type="checkbox" className="qm2-switch" disabled={done} checked={chosenAddOns.includes(a.id)} onChange={e => setAddOns(x => (e.target.checked ? [...x, a.id] : x.filter(y => y !== a.id)))} />
              </label>
            ))}
          </div>
        </>
      )}

      {canApprove && (
        <>
          <div className="qm2-caption">{t("Approval")}</div>
          <div className="qm2-list">
            <div className="qm2-field"><label htmlFor="sg">{t("Type your full name to sign")}</label><input id="sg" value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></div>
            <label className="qm2-field" style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
              <span>{t("I approve this work and its price")}</span>
              <input type="checkbox" className="qm2-switch" checked={agree} onChange={e => setAgree(e.target.checked)} />
            </label>
          </div>
          <div className="qm2-space" />
          <button className="qm2-primary" disabled={!agree || name.trim().length < 3 || !choiceReady} onClick={() => { approve(d.id, { name: name.trim(), optionName: opt && many ? opt.name : "", price: sum }); toast(t("Demo — nothing was sent")); }}><Check size={20} />{t("Approve and Sign")}</button>
        </>
      )}
      {done && <p className="qm2-sub" style={{ marginTop: 12 }}>{t("Signed by")} {name.trim()}{opt && many ? ` · ${opt.name}` : ""}</p>}
      {done && ch && sum && ch.depositPct > 0 && (
        <>
          <div className="qm2-caption">{t("How to pay the deposit")}</div>
          <div className="qm2-list">
            <div className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block" }}>{t("Deposit")} {ch.depositPct}%</span></span><span className="qm2-row-end"><b className="qm2-num" style={{ color: "var(--text)" }}>{money(sum.deposit, true)}</b></span></div>
            {ch.payTo && <div className="qm2-row"><span className="qm2-row-ico" style={{ background: "#34C759" }}><Landmark size={18} /></span><span className="qm2-row-main wrap"><span className="qm2-row-title" style={{ display: "block" }}>{ch.payTo.method}</span><span className="qm2-row-sub" style={{ display: "block", userSelect: "all" }}>{ch.payTo.name} · {ch.payTo.to}</span></span></div>}
          </div>
        </>
      )}
      {d.kind === "invoice" && d.state === "open" && <><div className="qm2-space" /><button className="qm2-primary" onClick={() => toast(t("Demo — online payment uses the existing checkout"))}><CreditCard size={20} />{t("Make a Payment")}</button></>}
      <DemoNote>{t("Existing client links, signing and online payment keep working the same way — only the look changes.")}</DemoNote>
    </div>
  );
}
export default function ClientDoc() { return <Suspense fallback={null}><Doc /></Suspense>; }
