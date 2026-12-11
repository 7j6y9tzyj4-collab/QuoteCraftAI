"use client";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Mic, Camera, Type, Sparkles, Paperclip, Plus, WandSparkles, Eye, Send, Save, Trash2, PencilLine, Calculator, X } from "lucide-react";
import Link from "next/link";
import { BackBar, DemoNote, Segmented, Sheet } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { usePhotoUrls } from "@/components/v2/usePhotoUrls";
import { clients, clientById, demoEstimateItems, money, type DemoItem } from "@/lib/v2/demo";
import { LANGS, translate, type Lang } from "@/lib/v2/i18n";

type Mode = "voice" | "photos" | "text";

function NewEstimateInner() {
  const sp = useSearchParams();
  const { toast, t } = useShell();
  const [step, setStep] = useState<"form" | "working" | "result">(sp.get("demo") === "result" ? "result" : "form");
  const [mode, setMode] = useState<Mode>("text");
  const [clientId, setClientId] = useState("c-brooks");
  const [address, setAddress] = useState(clientById("c-brooks")!.address + ", " + clientById("c-brooks")!.city);
  const [scope, setScope] = useState("Kitchen floor, about 280 sq ft. Remove old vinyl, repair a soft spot in the subfloor, install uncoupling membrane and 12×24 porcelain tile, grout and seal.");
  const [withMat, setWithMat] = useState(true);
  const [docLang, setDocLang] = useState<Lang>("en");      // language of the finished document — independent of the input / interface language
  const { photos, add: addPhotos, remove: removePhoto } = usePhotoUrls(12);   // previews stay valid when more photos are added
  const [items, setItems] = useState<DemoItem[]>(() => demoEstimateItems(true));
  const [pdf, setPdf] = useState(false);

  const totals = useMemo(() => {
    const line = (i: DemoItem) => Math.round(i.qty * i.price * 100) / 100;
    const labor = items.filter(i => i.kind === "labor").reduce((a, i) => a + line(i), 0);
    const materials = items.filter(i => i.kind === "materials").reduce((a, i) => a + line(i), 0);
    return { labor, materials, total: labor + materials, line };
  }, [items]);

  const pickClient = (id: string) => { setClientId(id); const c = clientById(id); if (c) setAddress(`${c.address}, ${c.city}`); };
  const generate = () => { setStep("working"); setItems(demoEstimateItems(withMat)); window.setTimeout(() => setStep("result"), 1100); };
  const upd = (id: string, patch: Partial<DemoItem>) => setItems(xs => xs.map(x => x.id === id ? { ...x, ...patch } : x));
  const num = (v: string) => { const n = Number(v.replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const d = (s: string) => translate(docLang, s);          // document strings follow the document language
  const langSelect = (
    <div className="qm2-field">
      <label htmlFor="dl">{t("Document language")}</label>
      <select id="dl" value={docLang} onChange={e => setDocLang(e.target.value as Lang)}>{LANGS.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</select>
    </div>
  );

  if (step === "working") return (
    <div className="qm2-page"><BackBar label={t("Cancel")} href="/v2/estimates" />
      <div className="qm2-empty" style={{ paddingTop: 80 }}><Sparkles size={36} color="var(--accent-text)" /><p style={{ fontSize: 17, color: "var(--text)" }}>{t("Building your estimate…")}</p></div>
    </div>
  );

  if (step === "result") return (
    <div className="qm2-page">
      <BackBar label={t("Edit request")} onBack={() => setStep("form")} right={<button className="qm2-ghost" onClick={() => toast(t("Draft saved"))}><Save size={18} />{t("Save Draft")}</button>} />
      <div className="qm2-sub">{clientById(clientId)?.name} · {address}</div>
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Estimate ready")}</h1>
      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Total Estimate")}>
        <div className="qm2-fin-label">{t("Total Estimate")}</div>
        <div className="qm2-fin-big">{money(totals.total, true)}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">{t("Labor")}</span><b>{money(totals.labor, true)}</b></div>
          <div><span className="qm2-fin-label">{t("Materials")}</span><b>{money(totals.materials, true)}</b></div>
        </div>
      </section>
      <div className="qm2-caption" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span>{t("Work and prices — tap to edit")}</span><PencilLine size={14} /></div>
      <div className="qm2-list">
        {items.map(i => (
          <div className="qm2-item" key={i.id}>
            <input className="name" value={i.name} onChange={e => upd(i.id, { name: e.target.value })} aria-label={t("Item name")} />
            <button className="qm2-icon-btn" style={{ color: "var(--red-text)" }} aria-label={t("Remove")} onClick={() => setItems(xs => xs.filter(x => x.id !== i.id))}><Trash2 size={18} /></button>
            <span className="nums">
              <input inputMode="decimal" value={i.qty} onChange={e => upd(i.id, { qty: num(e.target.value) })} aria-label={t("Quantity")} /> {i.unit} ×
              <input inputMode="decimal" value={i.price} onChange={e => upd(i.id, { price: num(e.target.value) })} aria-label={t("Unit price")} />
            </span>
            <span className="tot">{money(totals.line(i), true)}</span>
          </div>
        ))}
      </div>
      <div className="qm2-row-flex" style={{ marginTop: 10, flexWrap: "wrap" }}>
        <button className="qm2-secondary" onClick={() => setItems(xs => [...xs, { id: "n" + Date.now(), name: t("New item"), kind: "labor", qty: 1, unit: "job", price: 0 }])}><Plus size={18} />{t("Add Item")}</button>
        <button className="qm2-secondary" onClick={() => toast(t("Opens Refine with AI"))}><WandSparkles size={18} />{t("Refine with AI")}</button>
        <button className="qm2-secondary" onClick={() => setPdf(true)}><Eye size={18} />{t("Preview PDF")}</button>
      </div>
      <div className="qm2-space" />
      <div className="qm2-list">{langSelect}</div>
      <p className="qm2-sub" style={{ marginTop: 12 }}>{t("AI suggestions stay editable — nothing is sent until you press Send.")}</p>
      <div className="qm2-space" />
      <button className="qm2-primary" onClick={() => toast(t("Demo — nothing was sent"))} disabled={items.length === 0}><Send size={20} />{t("Send")}</button>

      <Sheet open={pdf} onClose={() => setPdf(false)} title={t("Preview PDF")}>
        <div className="qm2-pdf" lang={docLang}>
          <strong style={{ fontSize: 16 }}>Lakeview Home Renovation</strong>
          <div style={{ color: "#666" }}>{d("Estimate")} · {clientById(clientId)?.name} · {address}</div>
          <table><tbody>
            {items.map(i => <tr key={i.id}><td>{i.name}</td><td>{money(totals.line(i), true)}</td></tr>)}
            <tr><td>{d("Labor")}</td><td>{money(totals.labor, true)}</td></tr>
            <tr><td>{d("Materials")}</td><td>{money(totals.materials, true)}</td></tr>
            <tr><td><b>{d("Total")}</b></td><td><b>{money(totals.total, true)}</b></td></tr>
          </tbody></table>
        </div>
        <DemoNote>{t("Document labels follow the document language. Translating the work items themselves is done by the AI on the server — not connected in this demo.")}</DemoNote>
      </Sheet>
    </div>
  );

  return (
    <div className="qm2-page">
      <BackBar href="/v2/estimates" label={t("Estimates")} right={<button className="qm2-ghost" onClick={() => toast(t("Draft saved"))}><Save size={18} />{t("Save Draft")}</button>} />
      <h1 className="qm2-large">{t("New Estimate")}</h1>
      <div className="qm2-sub" style={{ display: "flex", alignItems: "center", gap: 6 }}><Sparkles size={16} color="var(--accent-text)" />{t("AI Estimate Assistant")}</div>
      <div className="qm2-space" />
      <Segmented label={t("Input")} value={mode} onChange={setMode} options={[{ value: "voice", label: t("Voice") }, { value: "photos", label: t("Photos") }, { value: "text", label: t("Text") }]} />
      <div className="qm2-space" />
      <div className="qm2-list">
        <div className="qm2-field">
          <label htmlFor="cl">{t("Client")}</label>
          <select id="cl" value={clientId} onChange={e => pickClient(e.target.value)}>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="qm2-field"><label htmlFor="ad">{t("Project Address")}</label><input id="ad" value={address} onChange={e => setAddress(e.target.value)} autoComplete="street-address" /></div>
        <div className="qm2-field">
          <label htmlFor="sc">{t("Scope of Work")}</label>
          {mode === "voice" ? (
            <button className="qm2-secondary" style={{ width: "100%", minHeight: 56, marginTop: 4 }} onClick={() => toast(t("Opens voice input"))}><Mic size={20} />{t("Describe the job by voice")}</button>
          ) : (
            <textarea id="sc" value={scope} onChange={e => setScope(e.target.value)} placeholder={t("Rooms, sizes, what to remove and install")} />
          )}
          <span className="qm2-row-sub" style={{ display: "block", whiteSpace: "normal", marginTop: 6 }}>{t("Speak or type in any language — the document language is chosen separately.")}</span>
        </div>
        <div className="qm2-field">
          <span className="qm2-flabel">{t("Photos and attachments")}</span>
          <div className="qm2-thumbs">
            {photos.map((ph, i) => (
              <span className="qm2-thumb" key={ph.id}>
                <img src={ph.url} alt={t("Photo {n}", { n: i + 1 })} />
                <button type="button" aria-label={`${t("Remove")}: ${t("Photo {n}", { n: i + 1 })}`} onClick={() => removePhoto(ph.id)}><X size={14} /></button>
              </span>
            ))}
            <label className="qm2-add" aria-label={t("Add photos")}>
              {mode === "photos" ? <Camera size={22} /> : <Paperclip size={22} />}
              <input type="file" accept="image/*" multiple hidden onChange={e => { addPhotos(e.target.files); e.target.value = ""; }} />
            </label>
          </div>
        </div>
        {langSelect}
        <label className="qm2-field" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <span>{t("Include Materials")}</span>
          <input type="checkbox" className="qm2-switch" checked={withMat} onChange={e => setWithMat(e.target.checked)} />
        </label>
      </div>
      <div className="qm2-space" />
      <Link className="qm2-secondary" style={{ width: "100%" }} href="/v2/tools/pricing"><Calculator size={18} />{t("Regional Price Calculator")}</Link>
      <div className="qm2-space" />
      <button className="qm2-primary" onClick={generate} disabled={mode !== "voice" && !scope.trim() && photos.length === 0}><Sparkles size={20} />{t("Generate Estimate")}</button>
      <div style={{ textAlign: "center", marginTop: 6 }}>
        <button className="qm2-ghost" onClick={() => { setItems([{ id: "m1", name: t("New item"), kind: "labor", qty: 1, unit: "job", price: 0 }]); setStep("result"); }}><Type size={18} />{t("Create Manually")}</button>
      </div>
      <DemoNote>{t("Demo: the result is a fixed sample. The real AI estimate engine is unchanged and not called from this preview.")}</DemoNote>
    </div>
  );
}

export default function NewEstimate() {
  return <Suspense fallback={null}><NewEstimateInner /></Suspense>;
}
