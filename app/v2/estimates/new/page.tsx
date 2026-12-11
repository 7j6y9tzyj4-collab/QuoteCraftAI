"use client";
import { Suspense, useMemo, useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Mic, Camera, Type, Sparkles, Paperclip, Plus, WandSparkles, Eye, Send, Save, Trash2, PencilLine } from "lucide-react";
import { BackBar, Segmented, Sheet } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { clients, clientById, demoEstimateItems, money, type DemoItem } from "@/lib/v2/demo";

type Mode = "voice" | "photos" | "text";

function NewEstimateInner() {
  const sp = useSearchParams();
  const { toast } = useShell();
  const [step, setStep] = useState<"form" | "working" | "result">(sp.get("demo") === "result" ? "result" : "form");
  const [mode, setMode] = useState<Mode>("text");
  const [clientId, setClientId] = useState("c-brooks");
  const [address, setAddress] = useState(clientById("c-brooks")!.address + ", " + clientById("c-brooks")!.city);
  const [scope, setScope] = useState("Kitchen floor, about 280 sq ft. Remove old vinyl, repair a soft spot in the subfloor, install uncoupling membrane and 12×24 porcelain tile, grout and seal.");
  const [withMat, setWithMat] = useState(true);
  const [photos, setPhotos] = useState<string[]>([]);
  const [items, setItems] = useState<DemoItem[]>(() => demoEstimateItems(true));
  const [pdf, setPdf] = useState(false);
  useEffect(() => () => photos.forEach(u => URL.revokeObjectURL(u)), [photos]);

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

  if (step === "working") return (
    <div className="qm2-page"><BackBar label="Cancel" href="/v2/estimates" />
      <div className="qm2-empty" style={{ paddingTop: 80 }}><Sparkles size={36} color="var(--accent)" /><p style={{ fontSize: 17, color: "var(--text)" }}>Building your estimate…</p><p>Reading the scope, photos and your price list.</p></div>
    </div>
  );

  if (step === "result") return (
    <div className="qm2-page">
      <BackBar label="Edit request" onBack={() => setStep("form")} right={<button className="qm2-ghost" onClick={() => toast("Draft saved (demo)")}><Save size={18} />Save Draft</button>} />
      <div className="qm2-sub">{clientById(clientId)?.name} · {address}</div>
      <h1 className="qm2-large" style={{ fontSize: 30 }}>Estimate ready</h1>
      <div className="qm2-space" />
      <section className="qm2-fin" aria-label="Estimate total">
        <div className="qm2-fin-label">Total Estimate</div>
        <div className="qm2-fin-big">{money(totals.total, true)}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">Labor</span><b>{money(totals.labor, true)}</b></div>
          <div><span className="qm2-fin-label">Materials</span><b>{money(totals.materials, true)}</b></div>
        </div>
      </section>
      <div className="qm2-caption" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><span>Work & prices — tap to edit</span><PencilLine size={14} /></div>
      <div className="qm2-list">
        {items.map(i => (
          <div className="qm2-item" key={i.id}>
            <input className="name" value={i.name} onChange={e => upd(i.id, { name: e.target.value })} aria-label="Item name" />
            <button className="qm2-icon-btn" style={{ width: 36, height: 36, color: "var(--red)" }} aria-label={`Remove ${i.name}`} onClick={() => setItems(xs => xs.filter(x => x.id !== i.id))}><Trash2 size={18} /></button>
            <span className="nums">
              <input inputMode="decimal" value={i.qty} onChange={e => upd(i.id, { qty: num(e.target.value) })} aria-label="Quantity" /> {i.unit} ×
              <input inputMode="decimal" value={i.price} onChange={e => upd(i.id, { price: num(e.target.value) })} aria-label="Unit price" />
            </span>
            <span className="tot">{money(totals.line(i), true)}</span>
          </div>
        ))}
      </div>
      <div className="qm2-row-flex" style={{ marginTop: 10, flexWrap: "wrap" }}>
        <button className="qm2-secondary" onClick={() => setItems(xs => [...xs, { id: "n" + Date.now(), name: "New item", kind: "labor", qty: 1, unit: "job", price: 0 }])}><Plus size={18} />Add Item</button>
        <button className="qm2-secondary" onClick={() => toast("Refine with AI: describe the change (demo)")}><WandSparkles size={18} />Refine with AI</button>
        <button className="qm2-secondary" onClick={() => setPdf(true)}><Eye size={18} />Preview PDF</button>
      </div>
      <p className="qm2-sub" style={{ marginTop: 12 }}>AI suggestions stay editable — nothing is sent until you press Send.</p>
      <div className="qm2-space" />
      <button className="qm2-primary" onClick={() => toast("Sent to client (demo — nothing was sent)")} disabled={items.length === 0}><Send size={20} />Send</button>

      <Sheet open={pdf} onClose={() => setPdf(false)} title="Preview PDF">
        <div className="qm2-pdf">
          <strong style={{ fontSize: 16 }}>K&V House Renovation</strong>
          <div style={{ color: "#666" }}>Estimate for {clientById(clientId)?.name} · {address}</div>
          <table><tbody>
            {items.map(i => <tr key={i.id}><td>{i.name}</td><td>{money(totals.line(i), true)}</td></tr>)}
            <tr><td><b>Total</b></td><td><b>{money(totals.total, true)}</b></td></tr>
          </tbody></table>
        </div>
      </Sheet>
    </div>
  );

  return (
    <div className="qm2-page">
      <BackBar href="/v2/estimates" label="Estimates" right={<button className="qm2-ghost" onClick={() => toast("Draft saved (demo)")}><Save size={18} />Save Draft</button>} />
      <h1 className="qm2-large">New Estimate</h1>
      <div className="qm2-sub" style={{ display: "flex", alignItems: "center", gap: 6 }}><Sparkles size={16} color="var(--accent)" />AI Estimate Assistant</div>
      <div className="qm2-space" />
      <Segmented label="Input" value={mode} onChange={setMode} options={[{ value: "voice", label: "Voice" }, { value: "photos", label: "Photos" }, { value: "text", label: "Text" }]} />
      <div className="qm2-space" />
      <div className="qm2-list">
        <div className="qm2-field">
          <label htmlFor="cl">Client</label>
          <select id="cl" value={clientId} onChange={e => pickClient(e.target.value)}>
            {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="qm2-field"><label htmlFor="ad">Project Address</label><input id="ad" value={address} onChange={e => setAddress(e.target.value)} autoComplete="street-address" /></div>
        <div className="qm2-field">
          <label htmlFor="sc">Scope of Work</label>
          {mode === "voice" ? (
            <button className="qm2-secondary" style={{ width: "100%", minHeight: 56, marginTop: 4 }} onClick={() => toast("Recording… (demo)")}><Mic size={20} />Hold to describe the job</button>
          ) : (
            <textarea id="sc" value={scope} onChange={e => setScope(e.target.value)} placeholder="Describe the job: rooms, sizes, what to remove and install" />
          )}
        </div>
        <div className="qm2-field">
          <span className="qm2-flabel">Photos & attachments</span>
          <div className="qm2-thumbs">
            {photos.map((u, i) => <img key={u} src={u} alt={`Attachment ${i + 1}`} />)}
            <label className="qm2-add" aria-label="Add photos">
              {mode === "photos" ? <Camera size={22} /> : <Paperclip size={22} />}
              <input type="file" accept="image/*" multiple hidden onChange={e => { const fs = Array.from(e.target.files || []).slice(0, 8); setPhotos(ps => [...ps, ...fs.map(f => URL.createObjectURL(f))]); e.target.value = ""; }} />
            </label>
          </div>
        </div>
        <label className="qm2-field" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <span><span style={{ display: "block" }}>Include Materials</span><span className="qm2-row-sub">Adds material lines from your price list</span></span>
          <input type="checkbox" className="qm2-switch" checked={withMat} onChange={e => setWithMat(e.target.checked)} />
        </label>
      </div>
      <div className="qm2-space" /><div className="qm2-space" />
      <button className="qm2-primary" onClick={generate} disabled={mode !== "voice" && !scope.trim() && photos.length === 0}><Sparkles size={20} />Generate Estimate</button>
      <div style={{ textAlign: "center", marginTop: 6 }}>
        <button className="qm2-ghost" onClick={() => { setItems([{ id: "m1", name: "New item", kind: "labor", qty: 1, unit: "job", price: 0 }]); setStep("result"); }}><Type size={18} />Create Manually</button>
      </div>
    </div>
  );
}

export default function NewEstimate() {
  return <Suspense fallback={null}><NewEstimateInner /></Suspense>;
}
