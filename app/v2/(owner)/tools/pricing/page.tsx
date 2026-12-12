"use client";
import { useMemo, useState } from "react";
import { MapPin, LocateFixed, SlidersHorizontal, FileUp, Plus, Info, TriangleAlert, History, RotateCcw, Unplug } from "lucide-react";
import { BackBar, DemoNote, Row, Segmented, Sheet } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { money } from "@/lib/v2/format";
import { L } from "@/lib/v2/i18n";
import { DEMO_COMPANY_LIST, STATES, categories, defaultCompany, fromCents, quote, regionFromAddress, unitLabel, unitShort, type Category, type CompanySettings, type ItemField, type PriceError, type PriceMode } from "@/lib/v2/pricing";
import { FIELDS, mapRows, parseCsv, readCsvFile, suggestMapping, type CsvIssue, type CsvTable, type Field, type Mapping, type NumberFormat, type RowProblem } from "@/lib/v2/csv";

// keeps what the user typed; an unparsable value becomes NaN so validation can point at it instead of silently using 0
const num = (v: string) => { const s = v.trim().replace(",", "."); return s === "" ? NaN : Number(s); };
const usd = (cents: number) => money(fromCents(cents), true);
const FIELD_LABEL: Record<Field, string> = { name: L("Item name"), category: L("Category"), unit: L("Unit"), quantity: L("Quantity"), unitPrice: L("Unit price"), total: L("Total"), notes: L("Notes") };
const READ_ERR = { "too-large": L("File is too large (max 5 MB)."), "empty-file": L("This file has no rows."), "read-failed": L("Could not read the file. Try again."), "not-csv": L("This is not a CSV file.") } as const;
// Every parser issue has a message (the type is a full Record, so a new issue code cannot be dropped silently).
const ISSUE_TEXT: Record<CsvIssue["code"], string> = {
  "unterminated-quote": L("A quoted value is not closed. Check the file."), "not-utf8": L("The file is not UTF-8 text. Export it again as UTF-8."),
  "column-count": L("Some rows have a different number of columns."), "too-many-rows": L("The file is too long. Only the first rows were read."),
  "empty": L("This file has no rows."), "no-header": L("The first row must contain column names."),
  "cell-too-long": L("Some values were too long and were cut."), "too-many-columns": L("The file has too many columns. Only the first 60 were read."),
  "stray-quote": L("Some rows have a quote in an unexpected place."),
};
const ROW_PROBLEM: Record<RowProblem["code"], string> = {
  required: L("Name is missing"), "not-a-number": L("Not a number"), "ambiguous-number": L("Unclear number — choose the number format"),
  negative: L("Negative value"), "total-mismatch": L("Quantity × unit price does not match the total"),
  "cell-too-long": L("A value was too long and was cut"), "column-count": L("Wrong number of columns"), "stray-quote": L("A quote in an unexpected place"),
};
const ERR_TEXT: Record<PriceError["code"], string> = {
  "not-a-number": L("Enter a number."), negative: L("The value cannot be negative."), zero: L("Enter a quantity greater than zero."),
  "too-large": L("The value is too large."), "margin-too-high": L("Target margin must be 80% or less."), "below-minus-100": L("The adjustment cannot be −100% or lower."),
};

const itemText = (c: Category): Record<ItemField, string> => ({ laborHours: String(c.laborHours), materialCost: String(c.materialCost), equipmentCost: String(c.equipmentCost) });

export default function PriceCalculator() {
  const { toast, t } = useShell();
  const [address, setAddress] = useState("1418 Maple Ave, Oak Park, IL 60302");
  const [state, setState] = useState("IL");
  const [city, setCity] = useState("Oak Park");
  const [zip, setZip] = useState("60302");
  const [auto, setAuto] = useState(true);
  const [catId, setCatId] = useState("tile");
  const [qtyText, setQtyText] = useState("120");
  const [mode, setMode] = useState<PriceMode>("company");
  const [coText, setCoText] = useState<Record<keyof CompanySettings, string>>(() => Object.fromEntries(Object.entries(defaultCompany).map(([k, v]) => [k, String(v)])) as Record<keyof CompanySettings, string>);
  const [sheet, setSheet] = useState<"" | "company" | "import">("");
  const [csv, setCsv] = useState<{ name: string; table: CsvTable } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [csvErr, setCsvErr] = useState("");
  const [numFmt, setNumFmt] = useState<"auto" | NumberFormat>("auto");
  const cat = categories.find(c => c.id === catId)!;
  // The values of the work item can be typed over by hand. They live only on this screen: nothing is saved.
  const [itText, setItText] = useState<Record<ItemField, string>>(() => itemText(cat));
  const item = useMemo<Category>(() => ({ ...cat, laborHours: num(itText.laborHours), materialCost: num(itText.materialCost), equipmentCost: num(itText.equipmentCost) }), [cat, itText]);
  const edited = (Object.keys(itText) as ItemField[]).some(k => itText[k] !== itemText(cat)[k]);
  const co = useMemo(() => Object.fromEntries(Object.entries(coText).map(([k, v]) => [k, num(v)])) as CompanySettings, [coText]);
  const r = useMemo(() => quote(item, num(qtyText), mode, co, { zip, state }), [item, qtyText, mode, co, zip, state]);
  // company inputs are checked in every mode, so a wrong value is pointed at even while a market mode is selected
  const inputErrors = useMemo(() => { const c = quote(item, num(qtyText), "company", co); return c.ok ? [] : c.errors; }, [item, qtyText, co]);
  const errOf = (f: PriceError["field"]) => inputErrors.find(e => e.field === f);
  const unavailable = !r.ok && r.unavailable ? r.unavailable : null;
  const preview = useMemo(() => (csv ? mapRows(csv.table, mapping, numFmt === "auto" ? undefined : numFmt) : null), [csv, mapping, numFmt]);

  const detect = (a: string) => { const g = regionFromAddress(a); if (g.state) { setState(g.state); if (g.city) setCity(g.city); if (g.zip) setZip(g.zip); setAuto(true); return true; } return false; };
  const pickCat = (id: string) => { const c = categories.find(x => x.id === id)!; setCatId(id); setQtyText(String(c.qty)); setItText(itemText(c)); };
  const itemFields: [ItemField, string, string][] = [["laborHours", t("Labor hours per unit"), "h"], ["materialCost", t("Material cost per unit"), "$"], ["equipmentCost", t("Equipment cost per unit"), "$"]];
  // CSV import preview: the file is read in the browser only and never uploaded or saved.
  const onCsv = async (file: File | undefined) => {
    setCsv(null); setCsvErr(""); setMapping({}); setNumFmt("auto");
    if (!file) return;
    const res = await readCsvFile(file);
    if (!res.ok) { setCsvErr(t(READ_ERR[res.code])); return; }
    const table = parseCsv(res.text);
    const fatal = table.issues.find(i => i.code === "empty" || i.code === "unterminated-quote" || i.code === "no-header");
    if (fatal || table.rows.length === 0) { setCsvErr(t(ISSUE_TEXT[fatal?.code || "empty"])); return; }
    setCsv({ name: file.name, table }); setMapping(suggestMapping(table.header));
  };
  const fields: [keyof CompanySettings, string, string][] = [["hourly", t("Hourly Rate"), "$"], ["minCharge", t("Minimum Service Charge"), "$"], ["laborAdj", t("Labor Adjustment"), "%"], ["markup", t("Material Markup"), "%"], ["overhead", t("Overhead"), "%"], ["margin", t("Target Profit Margin"), "%"], ["travel", t("Travel Charge"), "$"]];
  const p = r.ok ? r.price : null;
  const warnCodes = csv ? [...new Set(csv.table.issues.map(i => i.code))] : [];

  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} right={<button className="qm2-icon-btn" aria-label={t("Company settings")} onClick={() => setSheet("company")}><SlidersHorizontal size={22} /></button>} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Regional Price Calculator")}</h1>
      <div className="qm2-warn"><TriangleAlert size={16} /><span>{t("No market price source is connected. The company figures below are invented demo data, not market prices and not your saved prices.")}</span></div>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">{t("Region")}</div>
          <div className="qm2-list">
            <div className="qm2-field">
              <label htmlFor="pa">{t("Project Address")}</label>
              <input id="pa" value={address} onChange={e => { setAddress(e.target.value); if (auto) detect(e.target.value); }} autoComplete="street-address" />
            </div>
            <div className="qm2-field" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <span><LocateFixed size={16} style={{ verticalAlign: "-3px", marginRight: 6, color: "var(--accent-text)" }} />{t("Detect region from address")}</span>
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
            <div className="qm2-field"><label htmlFor="qt">{t("Quantity")} ({unitShort[cat.unit]})</label><input id="qt" inputMode="decimal" value={qtyText} onChange={e => setQtyText(e.target.value)} aria-invalid={!!errOf("qty")} aria-describedby={errOf("qty") ? "qt-err" : undefined} />
              {errOf("qty") && <p id="qt-err" className="qm2-err" role="alert">{t(ERR_TEXT[errOf("qty")!.code])}</p>}</div>
          </div>

          <div className="qm2-caption">{t("My values for this work")}</div>
          <div className="qm2-list">
            {itemFields.map(([k, label, u]) => (
              <div className="qm2-field" key={k}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <label htmlFor={"it-" + k} style={{ margin: 0, fontSize: 16, color: "var(--text)" }}>{label}</label>
                  <span className="qm2-row-flex" style={{ gap: 6 }}><input id={"it-" + k} className="qm2-numbox" inputMode="decimal" value={itText[k]} onChange={e => setItText(v => ({ ...v, [k]: e.target.value }))} aria-invalid={!!errOf(k)} aria-describedby={errOf(k) ? `it-${k}-err` : undefined} /><span className="qm2-muted" style={{ width: 14 }}>{u}</span></span>
                </div>
                {errOf(k) && <p id={`it-${k}-err`} className="qm2-err" role="alert">{t(ERR_TEXT[errOf(k)!.code])}</p>}
              </div>
            ))}
            {edited && <Row onClick={() => setItText(itemText(cat))} icon={<RotateCcw size={18} />} iconBg="#8E8E93" title={t("Reset to the price list values")} chevron={false} />}
          </div>
          <p className="qm2-sub" style={{ marginTop: 8 }}>{t("Starting values come from the demo company price list. Change any of them by hand; nothing is saved in this preview.")}</p>

          <div className="qm2-caption">{t("Pricing mode")}</div>
          <Segmented label={t("Pricing mode")} value={mode} onChange={setMode} options={[{ value: "regional", label: t("Regional") }, { value: "company", label: t("My Prices") }, { value: "hybrid", label: t("Hybrid") }]} />
          <p className="qm2-sub" style={{ marginTop: 8 }}>{mode === "regional" ? t("Regional Market Pricing needs a verified, licensed price source. None is connected.") : mode === "company" ? t("My Company Prices: your rates, markup, overhead and margin.") : t("Hybrid shows your price next to a market price, without blending them. It needs a verified price source.")}</p>
        </div>

        <div>
          <div className="qm2-caption">{t("Result")} · {city || "—"}, {state} {zip}</div>
          {unavailable ? (
            <div className="qm2-card qm2-pad" role="status" data-testid="no-market-source">
              <div className="qm2-row-flex" style={{ gap: 8, alignItems: "flex-start" }}><Unplug size={20} style={{ flex: "none", marginTop: 2, color: "var(--orange-text)" }} /><b>{t("No market price source connected")}</b></div>
              <p className="qm2-sub" style={{ marginTop: 8 }}>{unavailable === "no-market-source" ? t("Regional and hybrid prices are shown only from a verified, licensed source. Nothing is estimated in its place.") : t("The connected source has no price for this work in this place. Nothing is estimated in its place.")}</p>
              <div className="qm2-space" />
              <button className="qm2-secondary" onClick={() => setMode("company")}>{t("Use My Prices")}</button>
            </div>
          ) : !p ? (
            <div className="qm2-card qm2-pad" role="alert"><b>{t("Check the highlighted values.")}</b>
              <ul className="qm2-errlist">{inputErrors.map(e => <li key={e.field}>{e.field === "qty" ? t("Quantity") : itemFields.find(f => f[0] === e.field)?.[1] || fields.find(f => f[0] === e.field)?.[1]}: {t(ERR_TEXT[e.code])}</li>)}</ul>
            </div>
          ) : (
            <>
              <section className="qm2-fin" aria-label={t("Result")}>
                <div className="qm2-fin-label">{mode === "regional" ? t("Market price") : t("My Company Price")}</div>
                <div className="qm2-fin-big">{usd(p.total)}</div>
                <div className="qm2-fin-grid">
                  {r.ok && r.range && <><div><span className="qm2-fin-label">{t("Low Estimate")}</span><b>{usd(r.range.low)}</b></div><div><span className="qm2-fin-label">{t("High Estimate")}</span><b>{usd(r.range.high)}</b></div></>}
                  {r.ok && mode === "company" && <><div><span className="qm2-fin-label">{t("Direct Cost")}</span><b>{usd(p.directCost)}</b></div><div><span className="qm2-fin-label">{t("Profit")}</span><b>{usd(p.profit)}</b></div></>}
                  {r.ok && r.compare && <><div><span className="qm2-fin-label">{t("Market price")}</span><b>{usd(r.compare.regional.total)}</b></div><div><span className="qm2-fin-label">{t("Difference")}</span><b>{r.compare.difference >= 0 ? "+" : "−"}{usd(Math.abs(r.compare.difference))}</b></div></>}
                </div>
              </section>
              <div className="qm2-space" />
              <div className="qm2-list">
                <Row title={t("Labor")} sub={`${p.laborHours} h`} end={usd(p.labor)} chevron={false} />
                <Row title={t("Materials")} end={usd(p.materials)} chevron={false} />
                <Row title={t("Equipment")} end={usd(p.equipment)} chevron={false} />
                <Row title={t("Overhead")} end={usd(p.overhead)} chevron={false} />
                <Row title={t("Profit")} end={usd(p.profit)} chevron={false} />
                {p.travel > 0 && <Row title={t("Travel Charge")} end={usd(p.travel)} chevron={false} />}
                {p.minimumAdj > 0 && <Row title={t("Minimum Service Charge")} sub={t("Added to reach your minimum")} end={usd(p.minimumAdj)} chevron={false} />}
                <Row title={<b>{t("Total")}</b>} end={<b>{usd(p.total)}</b>} chevron={false} />
              </div>
            </>
          )}
          <div className="qm2-source"><Info size={14} />
            <span>{t("Source")}: {r.ok && r.market ? `${r.market.name} · ${r.market.version}` : t(DEMO_COMPANY_LIST.source)} · {t("Data type")}: {t(DEMO_COMPANY_LIST.dataType)} · {t("Price list")}: {DEMO_COMPANY_LIST.version} · {t("Market price source")}: {r.ok && r.market ? r.market.name : t("not connected")}</span>
          </div>
          <div className="qm2-space" />
          <button className="qm2-primary" disabled={!p} onClick={() => toast(t("Demo — the line was not added to a real estimate"))}><Plus size={20} />{t("Add to Estimate")}</button>
          <div className="qm2-space" />
          <div className="qm2-list">
            <Row onClick={() => setSheet("company")} icon={<SlidersHorizontal size={18} />} iconBg="#8E8E93" title={t("Company settings")} sub={`${t("Hourly Rate")} $${coText.hourly} · ${t("Target Profit Margin")} ${coText.margin}%`} />
            <Row onClick={() => toast(t("Opens the price list"))} icon={<MapPin size={18} />} iconBg="#FF9500" title={t("Company Price List")} sub={t("Custom Prices")} />
            <Row onClick={() => toast(t("Demo — price history comes from your saved estimates and is not connected here"))} icon={<History size={18} />} iconBg="#5856D6" title={t("Price History")} sub={t("What you charged for this work before")} />
            <Row onClick={() => setSheet("import")} icon={<FileUp size={18} />} iconBg="#34C759" title={t("Import Homewyse CSV")} sub={t("Bring your own lists and estimates")} />
          </div>
          <DemoNote>{t("Saved estimates keep their prices. Updating the price base never changes estimates created earlier.")}</DemoNote>
        </div>
      </div>

      <Sheet open={sheet === "company"} onClose={() => setSheet("")} title={t("Company settings")}>
        <div className="qm2-list">
          {fields.map(([k, label, u]) => (
            <div className="qm2-field" key={k}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <label htmlFor={"co-" + k} style={{ margin: 0, fontSize: 16, color: "var(--text)" }}>{label}</label>
                <span className="qm2-row-flex" style={{ gap: 6 }}><input id={"co-" + k} className="qm2-numbox" inputMode="decimal" value={coText[k]} onChange={e => setCoText(c => ({ ...c, [k]: e.target.value }))} aria-invalid={!!errOf(k)} aria-describedby={errOf(k) ? `co-${k}-err` : undefined} /><span className="qm2-muted" style={{ width: 14 }}>{u}</span></span>
              </div>
              {errOf(k) && <p id={`co-${k}-err`} className="qm2-err" role="alert">{t(ERR_TEXT[errOf(k)!.code])}</p>}
            </div>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === "import"} onClose={() => setSheet("")} title={t("Import Homewyse CSV")}>
        <p className="qm2-sub">{t("For former Homewyse Lists users: import the CSV you exported from your own account.")}</p>
        <div className="qm2-space" />
        <label className="qm2-primary" style={{ cursor: "pointer" }}><FileUp size={20} />{t("Choose CSV file")}
          <input type="file" accept=".csv,text/csv" hidden onChange={e => { void onCsv(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {csvErr && <p className="qm2-err" role="alert" style={{ marginTop: 10 }}>{csvErr}</p>}
        {csv && preview && (
          <div style={{ marginTop: 12 }}>
            <div className="qm2-list"><Row wrap title={csv.name} sub={`${t("Rows")}: ${csv.table.rows.length} · ${t("Columns")}: ${csv.table.header.length}`} chevron={false} /></div>
            {warnCodes.map(c => <p key={c} className="qm2-sub" style={{ marginTop: 8 }}><TriangleAlert size={14} style={{ verticalAlign: "-2px", marginRight: 4, color: "var(--orange-text)" }} />{t(ISSUE_TEXT[c])}</p>)}
            <div className="qm2-caption">{t("Column mapping")}</div>
            <div className="qm2-list">
              {FIELDS.map(f => (
                <div className="qm2-field" key={f}><label htmlFor={"map-" + f}>{t(FIELD_LABEL[f])}</label>
                  <select id={"map-" + f} value={mapping[f] ?? -1} onChange={e => setMapping(m => { const v = Number(e.target.value); const n = { ...m }; if (v < 0) delete n[f]; else n[f] = v; return n; })}>
                    <option value={-1}>{t("Not used")}</option>
                    {csv.table.header.map((h, i) => <option key={i} value={i}>{h || `${t("Columns")} ${i + 1}`}</option>)}
                  </select></div>
              ))}
            </div>
            <div className="qm2-list" style={{ marginTop: 10 }}>
              <div className="qm2-field"><label htmlFor="num-fmt">{t("Number format")}</label>
                <select id="num-fmt" value={numFmt} onChange={e => setNumFmt(e.target.value as "auto" | NumberFormat)}>
                  <option value="auto">{t("Detect automatically")}{preview.numberFormat === "unknown" ? "" : ` (${preview.numberFormat === "dot" ? "1,234.56" : "1.234,56"})`}</option>
                  <option value="dot">1,234.56</option>
                  <option value="comma">1.234,56</option>
                </select></div>
            </div>
            <div className="qm2-caption">{t("Preview")}</div>
            <div className="qm2-list">
              <Row title={t("Ready to import")} end={preview.valid} chevron={false} />
              <Row title={t("Rows with problems")} end={preview.rows.length - preview.valid} chevron={false} />
              <Row title={t("Possible duplicates")} end={preview.duplicates.length} chevron={false} />
            </div>
            {mapping.name === undefined && <p className="qm2-err" role="alert" style={{ marginTop: 8 }}>{t("Choose the column with item names.")}</p>}
            {preview.problems.length > 0 && (
              <ul className="qm2-errlist" aria-label={t("Rows with problems")}>
                {preview.problems.slice(0, 8).map((x, i) => <li key={i}>{t("Row {n}", { n: x.row })}{x.field === "row" ? "" : ` · ${t(FIELD_LABEL[x.field])}`}: {t(ROW_PROBLEM[x.code])}</li>)}
                {preview.problems.length > 8 && <li>…</li>}
              </ul>
            )}
            <div className="qm2-pdf" style={{ marginTop: 10, overflowX: "auto" }}>
              <table><tbody>
                <tr>{[t("Item name"), t("Unit"), t("Quantity"), t("Unit price"), t("Total")].map(h => <td key={h}><b>{h}</b></td>)}</tr>
                {preview.rows.slice(0, 5).map(x => <tr key={x.row}><td style={{ textAlign: "left" }}>{x.name || "—"}</td><td style={{ textAlign: "left" }}>{x.unit}</td><td>{x.quantity ?? ""}</td><td>{x.unitPrice === null ? "" : money(x.unitPrice, true)}</td><td>{x.total === null ? "" : money(x.total, true)}</td></tr>)}
              </tbody></table>
            </div>
          </div>
        )}
        <DemoNote>{t("Demo preview: the file is read on this device only and is not uploaded or saved. Saving imported prices needs a separate approval.")}</DemoNote>
      </Sheet>
    </div>
  );
}
