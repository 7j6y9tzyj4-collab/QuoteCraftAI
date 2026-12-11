"use client";
import { useMemo, useState } from "react";
import { MapPin, LocateFixed, SlidersHorizontal, FileUp, Plus, Info, TriangleAlert } from "lucide-react";
import { BackBar, DemoNote, Row, Segmented, Sheet, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { money } from "@/lib/v2/demo";
import { PRICE_SOURCE, STATES, categories, defaultCompany, priceCalc, regionFromAddress, unitLabel, unitShort, type CompanySettings, type PriceMode } from "@/lib/v2/demo2";

const num = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : 0; };

export default function PriceCalculator() {
  const { toast, t, locale } = useShell();
  const [address, setAddress] = useState("1418 Maple Ave, Oak Park, IL 60302");
  const [state, setState] = useState("IL");
  const [city, setCity] = useState("Oak Park");
  const [zip, setZip] = useState("60302");
  const [auto, setAuto] = useState(true);
  const [catId, setCatId] = useState("tile");
  const [qty, setQty] = useState(120);
  const [mode, setMode] = useState<PriceMode>("hybrid");
  const [co, setCo] = useState<CompanySettings>(defaultCompany);
  const [sheet, setSheet] = useState<"" | "company" | "import">("");
  const [csv, setCsv] = useState<{ name: string; rows: number; cols: string[]; sample: string[][] } | null>(null);
  const [csvErr, setCsvErr] = useState("");
  const cat = categories.find(c => c.id === catId)!;
  const r = useMemo(() => priceCalc(cat, qty, state, mode, co), [cat, qty, state, mode, co]);

  const detect = (a: string) => { const g = regionFromAddress(a); if (g.state) { setState(g.state); if (g.city) setCity(g.city); if (g.zip) setZip(g.zip); setAuto(true); return true; } return false; };
  const pickCat = (id: string) => { setCatId(id); setQty(categories.find(c => c.id === id)!.qty); };
  const set = (k: keyof CompanySettings) => (e: React.ChangeEvent<HTMLInputElement>) => setCo(c => ({ ...c, [k]: num(e.target.value) }));
  // Homewyse CSV import preview: the file is read in the browser only and never uploaded.
  const onCsv = async (file: File | undefined) => {
    setCsv(null); setCsvErr("");
    if (!file) return;
    if (file.size > 5_000_000) { setCsvErr(t("File is too large (max 5 MB).")); return; }
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) { setCsvErr(t("This file has no rows.")); return; }
    const split = (l: string) => { const out: string[] = []; let cur = "", inQ = false; for (const ch of l) { if (ch === '"') inQ = !inQ; else if (ch === "," && !inQ) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map(x => x.trim()); };
    setCsv({ name: file.name, rows: lines.length - 1, cols: split(lines[0]!).slice(0, 8), sample: lines.slice(1, 4).map(l => split(l).slice(0, 8)) });
  };
  const fields: [keyof CompanySettings, string, string][] = [["hourly", t("Hourly Rate"), "$"], ["minCharge", t("Minimum Service Charge"), "$"], ["laborAdj", t("Labor Adjustment"), "%"], ["markup", t("Material Markup"), "%"], ["overhead", t("Overhead"), "%"], ["margin", t("Target Profit Margin"), "%"], ["travel", t("Travel Charge"), "$"]];

  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} right={<button className="qm2-icon-btn" aria-label={t("Company settings")} onClick={() => setSheet("company")}><SlidersHorizontal size={22} /></button>} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Regional Price Calculator")}</h1>
      <div className="qm2-warn"><TriangleAlert size={16} /><span>{t("Demo figures for showing the interface. They are not real market prices.")}</span></div>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">{t("Region")}</div>
          <div className="qm2-list">
            <div className="qm2-field">
              <label htmlFor="pa">{t("Project Address")}</label>
              <input id="pa" value={address} onChange={e => { setAddress(e.target.value); if (auto) detect(e.target.value); }} autoComplete="street-address" />
            </div>
            <div className="qm2-field" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <span><LocateFixed size={16} style={{ verticalAlign: "-3px", marginRight: 6, color: "var(--accent)" }} />{t("Detect region from address")}</span>
              <input type="checkbox" className="qm2-switch" checked={auto} onChange={e => { setAuto(e.target.checked); if (e.target.checked && !detect(address)) toast(t("Could not read the state from this address")); }} aria-label={t("Detect region from address")} />
            </div>
            <div className="qm2-field"><label htmlFor="st">{t("State")}</label>
              <select id="st" value={state} onChange={e => { setState(e.target.value); setAuto(false); }}>{STATES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></div>
            <div className="qm2-field"><label htmlFor="ci">{t("City")}</label><input id="ci" value={city} onChange={e => { setCity(e.target.value); setAuto(false); }} /></div>
            <div className="qm2-field"><label htmlFor="zp">{t("ZIP Code")}</label><input id="zp" inputMode="numeric" maxLength={5} value={zip} onChange={e => { setZip(e.target.value.replace(/\D/g, "")); setAuto(false); }} /></div>
          </div>

          <div className="qm2-caption">{t("Work")}</div>
          <div className="qm2-list">
            <div className="qm2-field"><label htmlFor="ct">{t("Category")}</label>
              <select id="ct" value={catId} onChange={e => pickCat(e.target.value)}>{categories.map(c => <option key={c.id} value={c.id}>{t(c.name)}</option>)}</select></div>
            <div className="qm2-field"><span className="qm2-flabel">{t("Unit")}</span><div>{t(unitLabel[cat.unit])}</div></div>
            <div className="qm2-field"><label htmlFor="qt">{t("Quantity")} ({unitShort[cat.unit]})</label><input id="qt" inputMode="decimal" value={qty} onChange={e => setQty(num(e.target.value))} /></div>
          </div>

          <div className="qm2-caption">{t("Pricing mode")}</div>
          <Segmented label={t("Pricing mode")} value={mode} onChange={setMode} options={[{ value: "regional", label: t("Regional") }, { value: "company", label: t("My Prices") }, { value: "hybrid", label: t("Hybrid") }]} />
          <p className="qm2-sub" style={{ marginTop: 8 }}>{mode === "regional" ? t("Regional Market Pricing: typical price for the region.") : mode === "company" ? t("My Company Prices: your rates, markup, overhead and margin.") : t("Hybrid Pricing: average of regional and your company price.")}</p>
        </div>

        <div>
          <div className="qm2-caption">{t("Result")} · {city || "—"}, {state} {zip}</div>
          <section className="qm2-fin" aria-label={t("Result")}>
            <div className="qm2-fin-label">{t("Typical Estimate")}</div>
            <div className="qm2-fin-big">{money(r.typical)}</div>
            <div className="qm2-fin-grid">
              <div><span className="qm2-fin-label">{t("Low Estimate")}</span><b>{money(r.low)}</b></div>
              <div><span className="qm2-fin-label">{t("High Estimate")}</span><b>{money(r.high)}</b></div>
            </div>
          </section>
          <div className="qm2-space" />
          <div className="qm2-list">
            <Row title={t("Labor")} end={money(r.labor)} chevron={false} />
            <Row title={t("Materials")} end={money(r.materials)} chevron={false} />
            <Row title={t("Equipment")} end={money(r.equipment)} chevron={false} />
            <Row title={t("Additional Costs")} sub={mode === "regional" ? undefined : t("Travel Charge")} end={money(r.additional)} chevron={false} />
          </div>
          {r.minApplied && <p className="qm2-sub" style={{ marginTop: 8 }}>{t("Minimum Service Charge applied.")}</p>}
          <div className="qm2-source"><Info size={14} />
            <span>{t("Source")}: {t(PRICE_SOURCE.source)} · {t("Updated")}: {fmtDate(PRICE_SOURCE.updated, locale, { month: "short", day: "numeric", year: "numeric" })} · {t("Data type")}: {t(PRICE_SOURCE.type)} · {t("Demo regional index")}: {r.idx.toFixed(2)}</span>
          </div>
          <div className="qm2-space" />
          <button className="qm2-primary" onClick={() => toast(t("Demo — the line was not added to a real estimate"))}><Plus size={20} />{t("Add to Estimate")}</button>
          <div className="qm2-space" />
          <div className="qm2-list">
            <Row onClick={() => setSheet("company")} icon={<SlidersHorizontal size={18} />} iconBg="#8E8E93" title={t("Company settings")} sub={`${t("Hourly Rate")} ${money(co.hourly)} · ${t("Target Profit Margin")} ${co.margin}%`} />
            <Row onClick={() => toast(t("Opens the price list"))} icon={<MapPin size={18} />} iconBg="#FF9500" title={t("Company Price List")} sub={t("Custom Prices")} />
            <Row onClick={() => setSheet("import")} icon={<FileUp size={18} />} iconBg="#34C759" title={t("Import Homewyse CSV")} sub={t("Bring your own lists and estimates")} />
          </div>
          <DemoNote>{t("Saved estimates keep their prices. Updating the price base never changes estimates created earlier.")}</DemoNote>
        </div>
      </div>

      <Sheet open={sheet === "company"} onClose={() => setSheet("")} title={t("Company settings")}>
        <div className="qm2-list">
          {fields.map(([k, label, u]) => (
            <div className="qm2-field" key={k} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <label htmlFor={"co-" + k} style={{ margin: 0, fontSize: 16, color: "var(--text)" }}>{label}</label>
              <span className="qm2-row-flex" style={{ gap: 6 }}><input id={"co-" + k} inputMode="decimal" value={co[k]} onChange={set(k)} style={{ width: 84, textAlign: "right", background: "var(--card-2)", borderRadius: 8, padding: "6px 8px" }} /><span className="qm2-muted" style={{ width: 14 }}>{u}</span></span>
            </div>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === "import"} onClose={() => setSheet("")} title={t("Import Homewyse CSV")}>
        <p className="qm2-sub">{t("For former Homewyse Lists users: import the CSV you exported from your own account.")}</p>
        <div className="qm2-space" />
        <label className="qm2-primary" style={{ cursor: "pointer" }}><FileUp size={20} />{t("Choose CSV file")}
          <input type="file" accept=".csv,text/csv" hidden onChange={e => { void onCsv(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {csvErr && <p className="qm2-sub" style={{ color: "var(--red)", marginTop: 10 }}>{csvErr}</p>}
        {csv && (
          <div style={{ marginTop: 12 }}>
            <div className="qm2-list"><Row title={csv.name} sub={`${t("Rows")}: ${csv.rows} · ${t("Columns")}: ${csv.cols.length}`} chevron={false} /></div>
            <div className="qm2-pdf" style={{ marginTop: 10, overflowX: "auto" }}>
              <table><tbody>
                <tr>{csv.cols.map((c, i) => <td key={i}><b>{c}</b></td>)}</tr>
                {csv.sample.map((row, i) => <tr key={i}>{row.map((c, j) => <td key={j} style={{ textAlign: "left" }}>{c}</td>)}</tr>)}
              </tbody></table>
            </div>
          </div>
        )}
        <DemoNote>{t("Demo preview: the file is read on this device only and is not uploaded or saved. Column mapping and saving need a separate approval.")}</DemoNote>
      </Sheet>
    </div>
  );
}
