"use client";
import { Suspense, useState } from "react";
import { surveyToPrompt } from "@/lib/survey";
import { surveyStore } from "@/lib/v2/surveyStore";
import { useSearchParams } from "next/navigation";
import { Mic, Camera, Type, Sparkles, Paperclip, Save, Calculator, X } from "lucide-react";
import Link from "next/link";
import { BackBar, DemoNote, Segmented } from "@/components/v2/ui";
import EstimateEditor from "@/components/v2/owner/EstimateEditor";
import { useShell } from "@/components/v2/Shell";
import { usePhotoUrls } from "@/components/v2/usePhotoUrls";
import { clients, clientById, estimates } from "@/lib/v2/demo";
import { blankLine, demoEstimateLines } from "@/lib/v2/demoEstimate";
import { LANGS, type Lang } from "@/lib/v2/i18n";
import type { CalcItem } from "@/lib/calcTypes";

type Mode = "voice" | "photos" | "text";

function NewEstimateInner() {
  const sp = useSearchParams();
  const { toast, t } = useShell();
  const [step, setStep] = useState<"form" | "working" | "result">(sp.get("demo") === "result" ? "result" : "form");
  const [mode, setMode] = useState<Mode>("text");
  const [clientId, setClientId] = useState("c-brooks");
  const [address, setAddress] = useState(clientById("c-brooks")!.address + ", " + clientById("c-brooks")!.city);
  // from the site survey: the current app's survey text (lib/survey.ts surveyToPrompt) — rooms, sizes, areas and the
  // plan, so nothing is typed again
  const [scope, setScope] = useState(() => sp.get("from") === "survey" ? surveyToPrompt(surveyStore.get()) : "Kitchen floor, about 280 sq ft. Remove old vinyl, repair a soft spot in the subfloor, install uncoupling membrane and 12×24 porcelain tile, grout and seal.");
  const [withMat, setWithMat] = useState(true);
  const [docLang, setDocLang] = useState<Lang>("en");      // language of the finished document — independent of the input / interface language
  const { photos, add: addPhotos, remove: removePhoto } = usePhotoUrls(12);   // previews stay valid when more photos are added
  const [lines, setLines] = useState<CalcItem[]>(() => demoEstimateLines(true));
  const [seed, setSeed] = useState(0);                     // a new result starts a fresh editor
  // The estimate named in the link (?id=) is shown only as it was opened. A result generated or started by hand on
  // this screen is a new estimate: it takes the client and address of the form and is never marked as accepted.
  const [openedId, setOpenedId] = useState<string | null>(() => sp.get("id"));

  const pickClient = (id: string) => { setClientId(id); const c = clientById(id); if (c) setAddress(`${c.address}, ${c.city}`); };
  const generate = () => { setOpenedId(null); setStep("working"); setLines(demoEstimateLines(withMat)); setSeed(x => x + 1); window.setTimeout(() => setStep("result"), 1100); };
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

  if (step === "result") {
    const est = (openedId && estimates.find(e => e.id === openedId)) || null;
    const c = est ? clientById(est.clientId) : clientById(clientId);
    const accepted = est && est.status === "accepted" && c ? { by: c.name, date: est.date } : null;
    return <EstimateEditor key={seed} meta={{ client: c?.name || "", address: est && c ? `${c.address}, ${c.city}` : address, accepted }} initial={lines} includeMaterials={openedId ? true : withMat} docLang={docLang} setDocLang={setDocLang} onBack={() => setStep("form")} />;
  }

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
        <button className="qm2-ghost" onClick={() => { setOpenedId(null); setLines([blankLine("m1", t("New item"))]); setSeed(x => x + 1); setStep("result"); }}><Type size={18} />{t("Create Manually")}</button>
      </div>
      <DemoNote>{t("Demo: the result is a fixed sample. The real AI estimate engine is unchanged and not called from this preview.")}</DemoNote>
    </div>
  );
}

export default function NewEstimate() {
  return <Suspense fallback={null}><NewEstimateInner /></Suspense>;
}
