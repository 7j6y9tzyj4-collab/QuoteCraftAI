"use client";
import { useState } from "react";
import { AlertTriangle, FileUp } from "lucide-react";
import { BackBar, DemoNote, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useMoney } from "@/components/v2/owner/useMoney";
import { moneyStore } from "@/lib/v2/moneyStore";
import { money } from "@/lib/v2/demo";
import { readTable, importAmount } from "@/lib/storeImport";
import { DEFAULT_TAX_PCT, IMPORT_STORES, applyImport, previewImport, retaxImport, storeFromFileName, taxPct, type ImportPreview } from "@/lib/v2/receiptTools";
import { SAMPLE_EXPORTS } from "@/lib/v2/sampleExports";

// P23: purchases from a store export → receipts in projects, without duplicates. The file is read in the browser
// by the application's own parser and never leaves the device.
export default function ImportPurchases() {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  const [store, setStore] = useState("Home Depot");
  const [tax, setTax] = useState(DEFAULT_TAX_PCT);
  // the field keeps the text being typed ("8.", "8.5"); the rate changes only when the text is a valid percentage
  const [taxText, setTaxText] = useState(String(DEFAULT_TAX_PCT));
  const [file, setFile] = useState("");
  const [table, setTable] = useState<string[][] | null>(null);
  const [prev, setPrev] = useState<ImportPreview | null>(null);
  const [err, setErr] = useState("");
  const load = async (f: File, chosen: string) => {
    setErr(""); setPrev(null);
    try {
      const tb = await readTable(f), st = storeFromFileName(f.name, chosen);
      setStore(st); setFile(f.name); setTable(tb); setPrev(previewImport(tb, st, tax, all));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const retax = (v: number) => { setTax(v); if (table && prev) setPrev(retaxImport(prev, table, store, v, all)); };
  const ready = prev ? prev.placed.filter(p => prev.pick[p.row.key] && prev.pick[p.row.key] !== "skip") : [];
  const save = () => {
    if (!prev) return;
    const r = applyImport(all, prev, tax);
    moneyStore.setAll(r.list); setPrev(null); setTable(null); setFile("");
    toast(t("Added: {added} for {sum}", { added: r.added, sum: money(r.sum, true) }) + (r.skipped ? " · " + t("Skipped duplicates: {skipped}", { skipped: r.skipped }) : ""));
  };
  const projects = Object.values(all).filter(s => !s.own);
  return (
    <div className="qm2-page">
      <BackBar href="/v2/tools/receipts" label={t("Receipts & Expenses")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Import purchases")}</h1>
      <p className="qm2-sub">{t("Home Depot: My Account → Purchase History → choose dates → Export (CSV or Excel). The app groups the lines into receipts, adds tax, skips duplicates and finds the project by Job Name.")}</p>
      <div className="qm2-space" />
      <div className="qm2-list">
        <label className="qm2-field"><span className="qm2-flabel">{t("Store")}</span>
          <select value={store} onChange={e => setStore(e.target.value)}>{IMPORT_STORES.map(s => <option key={s} value={s}>{t(s)}</option>)}</select></label>
        <label className="qm2-field"><span className="qm2-flabel">{t("File")}</span>
          <input type="file" accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={e => { const f = e.target.files?.[0]; if (f) void load(f, store); e.target.value = ""; }} /></label>
      </div>
      <div className="qm2-caption">{t("Or try a sample file")}</div>
      <div className="qm2-chips">{SAMPLE_EXPORTS.map(x => (
        <button key={x.file} className="qm2-chip" onClick={() => void load(new File([x.text], x.file, { type: "text/csv" }), x.store)}><FileUp size={14} /> {x.store}</button>))}</div>
      {err && <p className="qm2-err" role="alert">{err}</p>}
      {prev && <>
        <div className="qm2-caption">{file}</div>
        {prev.problem && <p className="qm2-warn" role="alert"><AlertTriangle size={16} /><span>{prev.problem}</span></p>}
        {!prev.hasTax && prev.rows.length > 0 && <div className="qm2-list"><label className="qm2-field"><span className="qm2-flabel">{t("Sales tax, % (the file has no tax column)")}</span>
          <input inputMode="decimal" value={taxText} aria-invalid={taxPct(taxText) === null} onChange={e => { setTaxText(e.target.value); const n = taxPct(e.target.value); if (n !== null) retax(n); }} onBlur={() => setTaxText(String(tax))} /></label></div>}
        <div className="qm2-list" style={{ marginTop: 8 }}>{prev.placed.map(p => {
          const pick = prev.pick[p.row.key] || "";
          return (
            <label key={p.row.key} className="qm2-field">
              <span className="qm2-flabel">{p.row.store} · {fmtDate(p.row.date, locale)}{p.row.receiptNo ? ` · #${p.row.receiptNo}` : ""} · <b>{money(importAmount(p.row, tax), true)}</b>{p.row.job ? ` · Job: ${p.row.job}` : ""}</span>
              <span className="qm2-flabel">{p.row.items}</span>
              {p.dup ? <span className="qm2-badge orange">{t("Already in {project}", { project: all[p.dup.sid]?.project || p.dup.label })}</span>
                : <select value={pick} onChange={e => setPrev({ ...prev, pick: { ...prev.pick, [p.row.key]: e.target.value } })} aria-label={`${p.row.store} ${p.row.receiptNo}`}>
                  <option value="">{t("Choose a project")}</option>
                  <option value="skip">{t("Do not add")}</option>
                  {projects.map(s => <option key={s.id} value={s.id}>{s.project} · {s.client}</option>)}
                </select>}
            </label>);
        })}</div>
        <div className="qm2-space" />
        <button className="qm2-primary" disabled={ready.length === 0} onClick={save}>{t("Add receipts: {count}", { count: ready.length })}</button>
      </>}
      <DemoNote>{t("Sample projects. The file stays on this device; in the app the receipts are saved to your projects.")}</DemoNote>
    </div>
  );
}
