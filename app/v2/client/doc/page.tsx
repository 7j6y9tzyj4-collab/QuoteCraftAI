"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Check, Download, CreditCard } from "lucide-react";
import { BackBar, Badge, DemoNote, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useClientData } from "@/components/v2/client/ClientShell";
import { money } from "@/lib/v2/format";
import { docKind, docState } from "@/lib/v2/labels";

// Public document page (estimate / invoice / change order) in the 2.0 style: view, approve with a typed signature, pay.
function Doc() {
  const { toast, t, locale } = useShell();
  const id = useSearchParams().get("id") || "";
  const { docs, company } = useClientData();
  const d = docs.find(x => x.id === id);
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [done, setDone] = useState(false);
  if (!d) return <div className="qm2-page"><BackBar href="/v2/client/documents" label={t("Documents")} /><div className="qm2-empty">{t("This link is not valid.")}</div></div>;
  const lines = d.lines;
  const canApprove = (d.kind === "change" || d.kind === "estimate") && (d.state === "awaiting" || d.state === "open") && !done;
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
        <table className="qm2-lines"><tbody>
          {lines.map(l => <tr key={l.name}><td>{l.name}</td><td>{money(l.amount)}</td></tr>)}
          <tr><td><b>{t("Total")}</b></td><td><b>{money(d.amount)}</b></td></tr>
        </tbody></table>
      </div>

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
          <button className="qm2-primary" disabled={!agree || name.trim().length < 3} onClick={() => { setDone(true); toast(t("Demo — nothing was sent")); }}><Check size={20} />{t("Approve and Sign")}</button>
        </>
      )}
      {done && <p className="qm2-sub" style={{ marginTop: 12 }}>{t("Signed by")} {name.trim()}</p>}
      {d.kind === "invoice" && d.state === "open" && <><div className="qm2-space" /><button className="qm2-primary" onClick={() => toast(t("Demo — online payment uses the existing checkout"))}><CreditCard size={20} />{t("Make a Payment")}</button></>}
      <DemoNote>{t("Existing client links, signing and online payment keep working the same way — only the look changes.")}</DemoNote>
    </div>
  );
}
export default function ClientDoc() { return <Suspense fallback={null}><Doc /></Suspense>; }
