"use client";
// Estimate editor of the 2.0 preview: lines with complexity and optional items, Good / Better / Best, deposit,
// "Check estimate", versions. Sample data only; nothing is saved or sent.
//
// No formula lives here. Every amount comes from the application's own functions, imported unchanged:
// computeCalcLine (lib/calcEngine.ts) for a line and tierSummary (lib/tiers.ts) for totals, options and the deposit.
import { useMemo, useState } from "react";
import { Plus, WandSparkles, Eye, Send, Save, Trash2, PencilLine, ListChecks, History, Brain, Landmark, FolderPlus, CircleCheck } from "lucide-react";
import { BackBar, Badge, DemoNote, Row, Sheet, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import NumField from "@/components/v2/NumField";
import { money } from "@/lib/v2/format";
import { parseDraft } from "@/lib/v2/numDraft";
import { LANGS, translate, type Lang } from "@/lib/v2/i18n";
import { MIN_TIER_MULT, UNIT_SHORT, blankLine, demoCheckSuggestions, demoDepositSettings, demoRememberedRules, demoVersions, laborOnly } from "@/lib/v2/demoEstimate";
import { computeCalcLine } from "@/lib/calcEngine";
import { DEFAULT_TIERS, inTier, tierSummary, type Tiers } from "@/lib/tiers";
import type { CalcDifficulty, CalcItem } from "@/lib/calcTypes";

const LOC = 1;                                   // no location multiplier in the preview
const usd = (n: number) => money(n, true);
const DIFFICULTY: CalcDifficulty[] = ["basic", "standard", "difficult"];

export type EstimateMeta = { client: string; address: string; accepted?: { by: string; date: string } | null };

export default function EstimateEditor({ meta, initial, includeMaterials, docLang, setDocLang, onBack }: { meta: EstimateMeta; initial: CalcItem[]; includeMaterials: boolean; docLang: Lang; setDocLang: (l: Lang) => void; onBack: () => void }) {
  const { toast, t, locale } = useShell();
  const [items, setItems] = useState<CalcItem[]>(initial);
  const [tiers, setTiers] = useState<Tiers>({ ...DEFAULT_TIERS, enabled: false });
  const [depText, setDepText] = useState(String(demoDepositSettings.defaultPct));
  const [sheet, setSheet] = useState<"" | "pdf" | "check" | "versions">("");
  const [added, setAdded] = useState<string[]>([]);
  const depositPct = Math.min(100, parseDraft(depText) ?? 0);
  const diffLabel: Record<CalcDifficulty, string> = { basic: t("Basic"), standard: t("Standard"), difficult: t("Difficult") };

  // tierSummary gives totals, the total after discount and the deposit for one option. With options switched off the
  // same function is used on the whole list (multiplier 1), so the numbers always come from one place.
  const calc = useMemo(() => {
    const opts = { loc: LOC, includeFinish: true, depositPct };
    const off: Tiers = { ...tiers, enabled: false, mult: [1, 1, 1] };
    const base = tierSummary(items.map(l => ({ ...l, tiers: undefined })), off, 0, opts);
    const options = tiers.enabled ? ([0, 1, 2] as const).map(i => ({ name: tiers.names[i], ...tierSummary(items, tiers, i, opts) })) : null;
    return { base, options };
  }, [items, tiers, depositPct]);
  const lineOf = (l: CalcItem) => computeCalcLine(l, LOC, true);

  const upd = (id: string, patch: Partial<CalcItem>) => setItems(xs => xs.map(x => (x.id === id ? { ...x, ...patch } : x)));
  const toggleTier = (l: CalcItem, i: number) => {
    const cur = [0, 1, 2].filter(k => inTier(l, k)), next = cur.includes(i) ? cur.filter(k => k !== i) : [...cur, i].sort();
    if (next.length === 0) return;                // a line stays in at least one option
    upd(l.id, { tiers: next.length === 3 ? undefined : next });
  };
  const d = (s: string) => translate(docLang, s);  // document strings follow the document language
  // a labor-only estimate gets labor-only suggestions: the price shown and the line added are the same line
  const suggestions = demoCheckSuggestions.filter(s => !added.includes(s.id)).map(s => (includeMaterials ? s : { ...s, item: laborOnly(s.item) }));
  const rulesOn = demoRememberedRules.filter(r => r.on).length;
  const tot = calc.base.totals;
  const shown = (l: CalcItem) => !l.optional;

  return (
    <div className="qm2-page">
      <BackBar label={t("Edit request")} onBack={onBack} right={<button className="qm2-ghost" onClick={() => toast(t("Draft saved"))}><Save size={18} />{t("Save Draft")}</button>} />
      <div className="qm2-sub">{meta.client} · {meta.address}</div>
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{meta.accepted ? t("Estimate") : t("Estimate ready")}</h1>

      {meta.accepted && (
        <div className="qm2-card qm2-pad" style={{ marginTop: 12 }}>
          <div className="qm2-row-flex" style={{ alignItems: "flex-start" }}><CircleCheck size={20} style={{ flex: "none", marginTop: 2, color: "var(--green-text)" }} />
            <span><b style={{ display: "block" }}>{t("Accepted by the client")}</b><span className="qm2-sub">{meta.accepted.by} · {fmtDate(meta.accepted.date, locale, { month: "long", day: "numeric", year: "numeric" })}</span></span></div>
          <div className="qm2-space" />
          <button className="qm2-secondary" style={{ width: "100%" }} onClick={() => toast(t("Demo — in the app this creates the project with the same work and materials"))}><FolderPlus size={18} />{t("Create Project")}</button>
        </div>
      )}

      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Total Estimate")}>
        {calc.options ? (
          <>
            <div className="qm2-fin-label">{t("Three options")}</div>
            <div className="qm2-fin-grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
              {calc.options.map((o, i) => <div key={i}><span className="qm2-fin-label" style={{ overflowWrap: "anywhere" }}>{o.name}</span><b>{money(o.total)}</b></div>)}
            </div>
          </>
        ) : (
          <>
            <div className="qm2-fin-label">{t("Total Estimate")}</div>
            <div className="qm2-fin-big">{usd(calc.base.total)}</div>
          </>
        )}
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">{t("Labor")}</span><b>{usd(tot.labor)}</b></div>
          <div><span className="qm2-fin-label">{t("Materials")}</span><b>{usd(tot.materials)}</b></div>
          {tot.finish > 0 && <div><span className="qm2-fin-label">{t("Finish materials")}</span><b>{usd(tot.finish)}</b></div>}
          {tot.supplies > 0 && <div><span className="qm2-fin-label">{t("Supplies")}</span><b>{usd(tot.supplies)}</b></div>}
          {depositPct > 0 && !calc.options && <div><span className="qm2-fin-label">{t("Deposit")} {depositPct}%</span><b>{usd(calc.base.deposit)}</b></div>}
        </div>
      </section>

      <div className="qm2-caption" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span>{t("Work and prices — tap to edit")}</span><PencilLine size={14} /></div>
      <div className="qm2-list">
        {items.map(l => (
          <div className="qm2-eline" key={l.id}>
            <div className="qm2-eline-head">
              <input value={l.name} onChange={e => upd(l.id, { name: e.target.value })} aria-label={t("Item name")} />
              {l.optional && <Badge tone="orange">{t("Optional")}</Badge>}
              <button className="qm2-icon-btn" style={{ color: "var(--red-text)" }} aria-label={`${t("Remove")}: ${l.name}`} onClick={() => setItems(xs => xs.filter(x => x.id !== l.id))}><Trash2 size={18} /></button>
            </div>
            <div className="qm2-eline-nums">
              <label>{t("Quantity")} ({UNIT_SHORT[l.unit]})<NumField value={l.quantity} onValue={n => upd(l.id, { quantity: n })} /></label>
              <label>{t("Labor rate")}, $<NumField value={l.laborRate} onValue={n => upd(l.id, { laborRate: n, laborOwn: true })} /></label>
              <label>{t("Material rate")}, $<NumField value={l.materialRate} onValue={n => upd(l.id, { materialRate: n })} /></label>
              <label>{t("Finish materials")}, $<NumField value={l.finishRate || 0} onValue={n => upd(l.id, { finishRate: n, finishOwn: true })} /></label>
            </div>
            <div className="qm2-eline-foot">
              <label className="qm2-eline-sel">{t("Complexity")}
                <select value={l.difficulty} onChange={e => upd(l.id, { difficulty: e.target.value as CalcDifficulty })}>{DIFFICULTY.map(k => <option key={k} value={k}>{diffLabel[k]}</option>)}</select>
              </label>
              <label className="qm2-row-flex" style={{ gap: 8, minHeight: 44 }}><span className="qm2-sub">{t("Optional")}</span><input type="checkbox" className="qm2-switch" checked={!!l.optional} onChange={e => upd(l.id, { optional: e.target.checked })} /></label>
              <b className="qm2-num" style={{ marginLeft: "auto" }}>{usd(lineOf(l).lineTotal)}</b>
            </div>
            {tiers.enabled && !l.optional && (
              <div className="qm2-chips" role="group" aria-label={t("In which options")}>
                {[0, 1, 2].map(i => <button key={i} className="qm2-chip" aria-pressed={inTier(l, i)} onClick={() => toggleTier(l, i)}>{tiers.names[i]}</button>)}
              </div>
            )}
          </div>
        ))}
        {items.length === 0 && <div className="qm2-empty">{t("Nothing here yet.")}</div>}
      </div>
      <div className="qm2-row-flex" style={{ marginTop: 10, flexWrap: "wrap" }}>
        <button className="qm2-secondary" onClick={() => setItems(xs => [...xs, blankLine("n" + Date.now(), t("New item"))])}><Plus size={18} />{t("Add Item")}</button>
        <button className="qm2-secondary" onClick={() => toast(t("Opens Refine with AI"))}><WandSparkles size={18} />{t("Refine with AI")}</button>
        <button className="qm2-secondary" onClick={() => setSheet("check")}><ListChecks size={18} />{t("Check Estimate")}</button>
        <button className="qm2-secondary" onClick={() => setSheet("pdf")}><Eye size={18} />{t("Preview PDF")}</button>
      </div>

      <div className="qm2-caption">{t("Options for the client")}</div>
      <div className="qm2-list">
        <label className="qm2-field" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <span>{t("Three options: Good / Better / Best")}</span>
          <input type="checkbox" className="qm2-switch" checked={tiers.enabled} onChange={e => setTiers(x => ({ ...x, enabled: e.target.checked }))} />
        </label>
        {tiers.enabled && calc.options && calc.options.map((o, i) => (
          <div className="qm2-field" key={i}>
            <div className="qm2-row-flex" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
              <input style={{ flex: "1 1 120px", minWidth: 0 }} value={tiers.names[i]} aria-label={t("Option name")} onChange={e => setTiers(x => ({ ...x, names: x.names.map((n, k) => (k === i ? e.target.value : n)) as Tiers["names"] }))} />
              <label className="qm2-row-flex" style={{ gap: 6, margin: 0 }}><span className="qm2-sub">{t("Materials")} ×</span><NumField className="qm2-numbox" min={MIN_TIER_MULT} value={tiers.mult[i]} aria-label={`${t("Materials multiplier")}: ${o.name}`} onValue={n => setTiers(x => ({ ...x, mult: x.mult.map((m, k) => (k === i ? n : m)) as Tiers["mult"] }))} /></label>
              <b className="qm2-num">{usd(o.total)}</b>
            </div>
          </div>
        ))}
      </div>
      <p className="qm2-sub" style={{ marginTop: 8 }}>{t("Optional items are shown to the client separately and are not in the total. With three options, labor stays the same and materials follow each option.")}</p>

      <div className="qm2-caption">{t("Deposit")}</div>
      <div className="qm2-list">
        <div className="qm2-field">
          <div className="qm2-row-flex" style={{ justifyContent: "space-between" }}>
            <label htmlFor="dep" style={{ margin: 0, fontSize: 16, color: "var(--text)" }}>{t("Deposit on acceptance")}</label>
            <span className="qm2-row-flex" style={{ gap: 6 }}><input id="dep" className="qm2-numbox" inputMode="decimal" value={depText} onChange={e => setDepText(e.target.value)} /><span className="qm2-muted" style={{ width: 14 }}>%</span></span>
          </div>
        </div>
        {calc.options
          ? calc.options.map((o, i) => <Row key={i} title={o.name} end={usd(o.deposit)} chevron={false} />)
          : <Row title={t("Deposit amount")} end={usd(calc.base.deposit)} chevron={false} />}
        <Row onClick={() => toast(t("Opens Company Profile"))} icon={<Landmark size={18} />} iconBg="#34C759" title={t("Pay by Zelle")} sub={`${demoDepositSettings.zelleName} · ${demoDepositSettings.zelleTo}`} />
        <Row onClick={() => toast(t("Opens Company Profile"))} title={t("Minimum job price")} end={money(demoDepositSettings.minimumJob)} />
      </div>
      <p className="qm2-sub" style={{ marginTop: 8 }}>{t("After accepting, the client sees how to pay the deposit. Zelle details and the minimum job price are set once in Company Profile.")}</p>

      <div className="qm2-space" />
      <div className="qm2-list">
        <Row onClick={() => setSheet("versions")} icon={<History size={18} />} iconBg="#5856D6" title={t("Versions")} sub={t("What the client saw before")} end={demoVersions.length} />
        <Row href="/v2/tools/remembered" icon={<Brain size={18} />} iconBg="#AF52DE" title={t("What the app remembers")} sub={t("Your habits applied to new estimates")} end={rulesOn} />
        <div className="qm2-field">
          <label htmlFor="dl">{t("Document language")}</label>
          <select id="dl" value={docLang} onChange={e => setDocLang(e.target.value as Lang)}>{LANGS.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</select>
        </div>
      </div>
      <p className="qm2-sub" style={{ marginTop: 12 }}>{t("AI suggestions stay editable — nothing is sent until you press Send.")}</p>
      <div className="qm2-space" />
      <button className="qm2-primary" onClick={() => toast(t("Demo — nothing was sent"))} disabled={items.filter(shown).length === 0}><Send size={20} />{t("Send")}</button>
      <DemoNote>{t("Sample lines and prices of an invented company. Amounts are calculated by the app's own estimate functions; nothing is saved.")}</DemoNote>

      <Sheet open={sheet === "pdf"} onClose={() => setSheet("")} title={t("Preview PDF")}>
        <div className="qm2-pdf" lang={docLang}>
          <strong style={{ fontSize: 16 }}>Lakeview Home Renovation</strong>
          <div style={{ color: "#666" }}>{d("Estimate")} · {meta.client} · {meta.address}</div>
          {calc.options ? calc.options.map((o, i) => (
            <table key={i}><tbody>
              <tr><td><b>{o.name}</b></td><td /></tr>
              {o.items.filter(shown).map(l => <tr key={l.id}><td>{l.name}</td><td>{usd(lineOf(l).lineTotal)}</td></tr>)}
              <tr><td><b>{d("Total")}</b></td><td><b>{usd(o.total)}</b></td></tr>
              {depositPct > 0 && <tr><td>{d("Deposit")} {depositPct}%</td><td>{usd(o.deposit)}</td></tr>}
            </tbody></table>
          )) : (
            <table><tbody>
              {items.filter(shown).map(l => <tr key={l.id}><td>{l.name}</td><td>{usd(lineOf(l).lineTotal)}</td></tr>)}
              <tr><td><b>{d("Total")}</b></td><td><b>{usd(calc.base.total)}</b></td></tr>
              {depositPct > 0 && <tr><td>{d("Deposit")} {depositPct}%</td><td>{usd(calc.base.deposit)}</td></tr>}
            </tbody></table>
          )}
          {items.some(l => l.optional) && (
            <table><tbody>
              {items.filter(l => l.optional).map(l => <tr key={l.id}><td>{d("Optional")}: {l.name}</td><td>{usd(lineOf(l).lineTotal)}</td></tr>)}
            </tbody></table>
          )}
        </div>
        <DemoNote>{t("Document labels follow the document language. Translating the work items themselves is done by the AI on the server — not connected in this demo.")}</DemoNote>
      </Sheet>

      <Sheet open={sheet === "check"} onClose={() => setSheet("")} title={t("Check Estimate")}>
        {suggestions.length === 0 ? <div className="qm2-empty">{t("Nothing else to add.")}</div> : (
          <div className="qm2-list">
            {suggestions.map(s => (
              <div className="qm2-field" key={s.id}>
                <div className="qm2-row-flex" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
                  <span style={{ minWidth: 0 }}><b style={{ display: "block" }}>{s.item.name}</b><span className="qm2-sub" style={{ display: "block" }}>{s.why}</span><span className="qm2-num" style={{ display: "block", marginTop: 4 }}>{usd(lineOf(s.item).lineTotal)}</span></span>
                  <button className="qm2-secondary" style={{ flex: "none" }} aria-label={`${t("Add")}: ${s.item.name}`} onClick={() => { setItems(xs => [...xs, { ...s.item, id: s.id + "-" + xs.length }]); setAdded(a => [...a, s.id]); }}><Plus size={18} />{t("Add")}</button>
                </div>
              </div>
            ))}
          </div>
        )}
        <DemoNote>{t("Demo: fixed sample suggestions. In the app the check is done by the AI and by your remembered rules.")}</DemoNote>
      </Sheet>

      <Sheet open={sheet === "versions"} onClose={() => setSheet("")} title={t("Versions")}>
        <div className="qm2-list">
          {demoVersions.map(v => (
            <Row key={v.id} wrap chevron={false} title={<>{v.id.toUpperCase()} · {fmtDate(v.date, locale)}</>} sub={v.note}
              end={<span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}><span className="qm2-num" style={{ color: "var(--text)", fontWeight: 600 }}>{usd(v.state === "current" ? calc.base.total : v.total)}</span><Badge tone={v.state === "current" ? "blue" : v.state === "viewed" ? "green" : "gray"}>{v.state === "current" ? t("Current") : v.state === "viewed" ? t("Viewed") : t("Sent")}</Badge></span>} />
          ))}
        </div>
        <DemoNote>{t("Each change to an estimate the client has seen keeps the earlier version. Sample history.")}</DemoNote>
      </Sheet>
    </div>
  );
}
