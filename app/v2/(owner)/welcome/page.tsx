"use client";
// First-run set-up (inventory S02) in four short steps, as native as a new-iPhone set-up: language and appearance →
// company → payments and prices → plan → done. The steps and rules follow the current Onboarding; nothing is saved.
import { useState } from "react";
import Link from "next/link";
import { Building2, CheckCircle2, CreditCard, Globe2, Sparkles } from "lucide-react";
import { AppearanceCard, DemoNote, LanguageList } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { PLANS, START, TRIAL_DAYS, checkCompany, checkPay, type PlanId } from "@/lib/v2/onboarding";
import type { Company } from "@/lib/company";

const STEPS = 5;

export default function Welcome() {
  const { t } = useShell();
  const [step, setStep] = useState(0);
  const [c, setC] = useState<Company>(START.company);
  const [zelle, setZelle] = useState(START.zelle);
  const [hourly, setHourly] = useState(String(START.hourly));
  const [minPrice, setMinPrice] = useState(String(START.minPrice));
  const [plan, setPlan] = useState<PlanId | "">("");
  const [err, setErr] = useState("");
  const set = (x: Partial<Company>) => setC(v => ({ ...v, ...x }));
  const pay = checkPay(zelle, hourly, minPrice);
  const next = () => {
    setErr("");
    if (step === 1) { const r = checkCompany(c); if (!r.ok) { setErr(t("Enter your company name and your first name.")); return; } setC(r.company); }
    if (step === 2 && !pay) { setErr(t("Check the labor rate (20–300) and the minimum price.")); return; }
    setStep(s => Math.min(STEPS - 1, s + 1));
  };
  const Head = ({ icon, title, sub }: { icon: React.ReactNode; title: string; sub?: string }) => (
    <div style={{ textAlign: "center", margin: "12px 0 18px" }}>
      <div style={{ width: 64, height: 64, borderRadius: 18, margin: "0 auto 12px", display: "grid", placeItems: "center", background: "var(--accent)", color: "#fff" }}>{icon}</div>
      <h1 className="qm2-large" style={{ fontSize: 28, margin: 0 }}>{title}</h1>
      {sub && <p className="qm2-sub" style={{ marginTop: 6 }}>{sub}</p>}
    </div>
  );
  return (
    <div className="qm2-page" style={{ maxWidth: 560, margin: "0 auto" }}>
      <div role="progressbar" aria-valuemin={1} aria-valuemax={STEPS} aria-valuenow={step + 1} aria-label={t("Set-up")} style={{ display: "flex", gap: 6, justifyContent: "center", margin: "8px 0" }}>
        {Array.from({ length: STEPS }, (_, i) => <span key={i} style={{ width: i === step ? 22 : 8, height: 8, borderRadius: 4, background: i <= step ? "var(--accent)" : "var(--sep)" }} />)}
      </div>

      {step === 0 && <>
        <Head icon={<Globe2 size={32} />} title={t("Welcome to QuoteMaister")} sub={t("Let's set up the app in two minutes.")} />
        <div className="qm2-caption">{t("Language")}</div>
        <LanguageList />
        <div className="qm2-caption">{t("Appearance")}</div>
        <AppearanceCard />
      </>}

      {step === 1 && <>
        <Head icon={<Building2 size={32} />} title={t("Your company")} sub={t("Clients see this on estimates and invoices.")} />
        <div className="qm2-list">
          <label className="qm2-field"><span className="qm2-flabel">{t("Company name")} *</span><input value={c.name} onChange={e => set({ name: e.target.value })} autoComplete="organization" /></label>
          <label className="qm2-field"><span className="qm2-flabel">{t("Your first name")} *</span><input value={c.owner} onChange={e => set({ owner: e.target.value })} autoComplete="given-name" /></label>
          <label className="qm2-field"><span className="qm2-flabel">{t("Phone")}</span><input type="tel" value={c.phone} onChange={e => set({ phone: e.target.value })} autoComplete="tel" /></label>
          <label className="qm2-field"><span className="qm2-flabel">{t("City, state")}</span><input value={c.address} onChange={e => set({ address: e.target.value })} autoComplete="address-level2" /></label>
        </div>
      </>}

      {step === 2 && <>
        <Head icon={<CreditCard size={32} />} title={t("Payments and prices")} />
        <div className="qm2-list">
          <label className="qm2-field"><span className="qm2-flabel">{t("Zelle for the deposit (phone or e-mail, optional)")}</span><input value={zelle} onChange={e => setZelle(e.target.value)} /></label>
          <label className="qm2-field"><span className="qm2-flabel">{t("Your labor rate per hour, $")}</span><input inputMode="decimal" value={hourly} aria-invalid={!pay} onChange={e => setHourly(e.target.value)} /></label>
          <label className="qm2-field"><span className="qm2-flabel">{t("Minimum job price, $")}</span><input inputMode="decimal" value={minPrice} onChange={e => setMinPrice(e.target.value)} /></label>
        </div>
        <p className="qm2-sub" style={{ margin: "6px 4px" }}>{t("The client sees Zelle after accepting. The app warns you when an estimate is below the minimum.")}</p>
      </>}

      {step === 3 && <>
        <Head icon={<Sparkles size={32} />} title={t("Choose a plan")} sub={t("Free for {days} days. You can choose later in More › Subscription.", { days: TRIAL_DAYS })} />
        <div role="radiogroup" aria-label={t("Choose a plan")} className="qm2-list">
          {PLANS.map(p => (
            <button key={p.id} role="radio" aria-checked={plan === p.id} className="qm2-row qm2-radio noicon" onClick={() => setPlan(p.id)} style={{ alignItems: "flex-start" }}>
              <span className="qm2-radio-dot" aria-hidden />
              <span className="qm2-row-main wrap"><span className="qm2-row-title" style={{ display: "block" }}>{p.name}</span>
                <span className="qm2-row-sub" style={{ display: "block" }}>{p.points.map(x => t(x)).join(" · ")}</span></span>
              <span className="qm2-row-end" style={{ textAlign: "right" }}>${p.month}<br /><span className="qm2-muted" style={{ fontSize: 12 }}>{t("per month")}</span></span>
            </button>))}
        </div>
        <p className="qm2-sub" style={{ margin: "6px 4px" }}>{t("Proposed prices, not final. No payment is taken in the preview.")}</p>
      </>}

      {step === 4 && <>
        <Head icon={<CheckCircle2 size={32} />} title={t("All set, {name}!", { name: c.owner.trim().split(/\s+/)[0] || "" })} sub={t("Make your first estimate — it takes a minute.")} />
        <Link className="qm2-primary" href="/v2/estimates/new" style={{ display: "flex", justifyContent: "center" }}>{t("Create Estimate")}</Link>
        <div className="qm2-space" />
        <Link className="qm2-secondary" href="/v2" style={{ display: "flex", justifyContent: "center" }}>{t("Go to Home")}</Link>
      </>}

      {err && <p className="qm2-err" role="alert" style={{ marginTop: 10 }}>{err}</p>}
      {step < 4 && <>
        <div className="qm2-space" />
        <button className="qm2-primary" onClick={next}>{step === 0 ? t("Start") : t("Continue")}</button>
        {step > 0 && <button className="qm2-ghost" onClick={() => { setErr(""); setStep(s => s - 1); }}>{t("Back")}</button>}
        {step === 0 && <Link className="qm2-ghost" href="/v2" style={{ display: "block", textAlign: "center" }}>{t("Skip, set up later")}</Link>}
        {step === 3 && <button className="qm2-ghost" onClick={() => { setPlan(""); setStep(4); }}>{t("Decide later")}</button>}
      </>}
      <DemoNote>{t("Demo — nothing is saved. In the app this opens after the first sign-in and saves to your company profile.")}</DemoNote>
    </div>
  );
}
