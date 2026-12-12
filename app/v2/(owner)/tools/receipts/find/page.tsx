"use client";
import { useState } from "react";
import { Camera, Package } from "lucide-react";
import { BackBar, DemoNote, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useMoney } from "@/components/v2/owner/useMoney";
import { money } from "@/lib/v2/demo";
import { findPurchases } from "@/lib/v2/receiptTools";

// P24: "Where did I buy this?" — the leftover material → the receipt and the project it was bought for.
export default function FindPurchase() {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  const [q, setQ] = useState("");
  const found = findPurchases(all, q);
  return (
    <div className="qm2-page">
      <BackBar href="/v2/tools/receipts" label={t("Receipts & Expenses")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Where did I buy this?")}</h1>
      <p className="qm2-sub">{t("Take a photo of the leftover material or type its name or code — the app finds the receipt it was on.")}</p>
      <div className="qm2-space" />
      <button className="qm2-secondary" onClick={() => { setQ("thinset"); toast(t("Demo — the photo is read by AI in the app")); }}><Camera size={18} /> {t("Photo of the material")}</button>
      <div className="qm2-space" />
      <div className="qm2-list"><label className="qm2-field"><span className="qm2-flabel">{t("Name or code")}</span>
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="thinset · 202536721 · grout" /></label></div>
      <div className="qm2-chips" style={{ marginTop: 8 }}>{["thinset", "202536721", "grout", "Slate Grey"].map(x => <button key={x} className="qm2-chip" onClick={() => setQ(x)}>{x}</button>)}</div>
      {q.trim() && <>
        <div className="qm2-caption">{t("Found: {count}", { count: found.length })}</div>
        <div className="qm2-list">{found.length === 0 ? <div className="qm2-empty">{t("No receipt has it.")}</div> : found.map(f => (
          <Row key={f.sid + f.receipt.id} href={`/v2/projects/${f.sid}`} icon={<Package size={18} />} iconBg="#FF9500" wrap
            title={`${f.receipt.store}${f.receipt.receiptNo ? ` · #${f.receipt.receiptNo}` : ""}`}
            sub={`${fmtDate(f.receipt.date, locale)} · ${all[f.sid]?.project} · ${f.receipt.full || f.receipt.items}`} end={money(f.receipt.amount, true)} />))}</div>
      </>}
      <DemoNote>{t("Sample receipts. In the app the AI reads the product from the photo and searches all your receipts.")}</DemoNote>
    </div>
  );
}
