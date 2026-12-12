"use client";
// More › AI usage (inventory S05): this month's AI credits — used, left, when they start again, what used them and
// who (owner or helpers); warnings at 80 % and 95 %; at 100 % only new paid AI requests stop, the rest of the app keeps
// working. Plans, weights and limits are preliminary (owner, 12 Dec 2026). Users see credits only, never dollars.
// Demo: sample month, four sample states, buttons for buying credits or a bigger plan are off; nothing is sent.
import { useMemo, useState } from "react";
import { AlertTriangle, CircleSlash, Sparkles } from "lucide-react";
import { BackBar, Badge, DemoNote, Segmented, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { breakdown, canStart, nextReset, spend, type AiUse } from "@/lib/aiCredits/core";
import { AI_FEATURES, AI_PLANS, DEMO_PLAN, demoMeter, featureById, type DemoState } from "@/lib/v2/aiUsage";

const TODAY = new Date(Date.UTC(2026, 11, 12, 15));
const TRY = featureById("calc-review")!;
const SHOWN = 8;   // feature rows shown; the rest are summed in one "Other features" row, so the rows add up to the total

export default function AiUsage() {
  const { t, locale } = useShell();
  const [state, setState] = useState<DemoState>("normal");
  const base = useMemo(() => demoMeter(state), [state]);
  const [tried, setTried] = useState<{ state: DemoState; n: number }>({ state: "normal", n: 0 });
  const triedN = tried.state === state ? tried.n : 0;
  let m = base.meter; for (let i = 0; i < triedN; i++) m = spend(m, TRY.credits);
  // every figure on the screen comes from the same list of uses, sample actions included (Codex, PR #24)
  const parts = useMemo(() => breakdown([...base.uses, ...Array.from({ length: triedN }, (): AiUse => ({ feature: TRY.id, credits: TRY.credits, by: "owner", at: "2026-12-12" }))]), [base, triedN]);
  const can = canStart(m, TRY);
  const plan = AI_PLANS.find(p => p.id === DEMO_PLAN)!;
  const reset = fmtDate(nextReset(TODAY).toISOString().slice(0, 10), locale, { month: "long", day: "numeric" });
  const rest = parts.features.slice(SHOWN);
  const tone = m.level === "blocked" ? "var(--red)" : m.level === "high" ? "var(--red)" : m.level === "warn" ? "var(--orange)" : "var(--accent)";
  const nf = (n: number) => n.toLocaleString(locale);
  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("AI usage")}</h1>
      <p className="qm2-sub">{t("AI features use credits. Your plan includes credits every month.")}</p>

      <div className="qm2-caption">{t("Sample state")}</div>
      <Segmented wrap label={t("Sample state")} value={state} onChange={v => { setState(v); setTried({ state: v, n: 0 }); }}
        options={[{ value: "normal", label: t("Normal") }, { value: "warn", label: "80%" }, { value: "high", label: "95%" }, { value: "blocked", label: "100%" }]} />

      <div className="qm2-card qm2-pad" style={{ marginTop: 12 }} data-level={m.level}>
        <div className="qm2-row-flex" style={{ justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <span className="qm2-row-title">{plan.name}</span>
          <Badge tone="gray">{t("Preliminary")}</Badge>
        </div>
        <p style={{ fontSize: 28, fontWeight: 700, margin: "8px 0 0" }} aria-live="polite">
          {t("Credits left: {left}", { left: nf(m.remaining) })}</p>
        <p className="qm2-sub" style={{ margin: "2px 0 0" }}>{t("Monthly credits used: {used} of {total}", { used: nf(m.used), total: nf(m.allowance) })}</p>
        <div className="qm2-progress" role="progressbar" aria-label={t("Monthly credits used")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.percent}>
          <i style={{ width: `${m.percent}%`, background: tone }} /></div>
        <p className="qm2-sub" style={{ margin: "8px 0 0" }}>{t("Credits start again on {date}.", { date: reset })}</p>
      </div>

      {m.level !== "ok" && (
        <div className="qm2-card qm2-pad" role={m.level === "blocked" ? "alert" : "status"} style={{ marginTop: 10, display: "flex", gap: 10, alignItems: "flex-start" }}>
          {m.level === "blocked" ? <CircleSlash size={20} style={{ color: "var(--red-text)", flex: "none" }} /> : <AlertTriangle size={20} style={{ color: m.level === "high" ? "var(--red-text)" : "var(--orange-text)", flex: "none" }} />}
          <span>{m.level === "blocked"
            ? t("Monthly AI credits are used up. New AI requests are paused until {date}. Everything else in the app keeps working.", { date: reset })
            : m.level === "high" ? t("{pct}% of your monthly AI credits are used.", { pct: m.percent }) + " " + t("New AI requests will pause when none are left.")
            : t("{pct}% of your monthly AI credits are used.", { pct: m.percent })}</span>
        </div>)}

      <div className="qm2-list" style={{ marginTop: 10 }}>
        <button className="qm2-row noicon" disabled aria-describedby="ai-buy-note"><span className="qm2-row-main"><span className="qm2-row-title">{t("Buy more credits")}</span></span><Badge tone="gray">{t("Later")}</Badge></button>
        <button className="qm2-row noicon" disabled aria-describedby="ai-buy-note"><span className="qm2-row-main"><span className="qm2-row-title">{t("Move to a bigger plan")}</span></span><Badge tone="gray">{t("Later")}</Badge></button>
      </div>
      <p id="ai-buy-note" className="qm2-sub" style={{ margin: "6px 4px 0" }}>{t("Buying credits and changing plans will come later. No payment is taken in the preview.")}</p>

      <div className="qm2-caption">{t("Try it")}</div>
      <div className="qm2-list">
        <button className="qm2-row" id="ai-try" disabled={!can.ok} onClick={() => setTried({ state, n: triedN + 1 })}>
          <span className="qm2-row-ico" style={{ background: "#5856D6" }}><Sparkles size={18} /></span>
          <span className="qm2-row-main"><span className="qm2-row-title">{t(TRY.label)}</span>
            <span className="qm2-row-sub" style={{ display: "block" }}>{can.ok ? t("Credits: {credits}", { credits: TRY.credits }) : t("Paused — no credits left")}</span></span>
        </button>
      </div>
      <p className="qm2-sub" style={{ margin: "6px 4px 0" }}>{t("Projects, estimates, payments and hours work without credits.")}</p>

      <div className="qm2-caption">{t("Used this month")}</div>
      <div className="qm2-list">
        <div className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-title">{t("You")}</span></span><span className="qm2-row-end">{nf(parts.owner)}</span></div>
        <div className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-title">{t("Helpers")}</span><span className="qm2-row-sub" style={{ display: "block" }}>{t("Counted to your company")}</span></span><span className="qm2-row-end">{nf(parts.team)}</span></div>
        <div className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-title" style={{ fontWeight: 600 }}>{t("Total")}</span></span><span className="qm2-row-end" style={{ fontWeight: 600 }}>{nf(parts.total)}</span></div>
      </div>
      <div className="qm2-list" style={{ marginTop: 10 }} aria-label={t("By feature")}>
        {parts.features.slice(0, SHOWN).map(r => { const f = featureById(r.feature); return (
          <div key={r.feature} className="qm2-row noicon"><span className="qm2-row-main wrap"><span className="qm2-row-title">{f ? t(f.label) : r.feature}</span>
            <span className="qm2-row-sub" style={{ display: "block" }}>{"×" + nf(r.count)}</span></span><span className="qm2-row-end">{nf(r.credits)}</span></div>); })}
        {rest.length > 0 && (
          <div className="qm2-row noicon" data-other><span className="qm2-row-main wrap"><span className="qm2-row-title">{t("Other features")}</span>
            <span className="qm2-row-sub" style={{ display: "block" }}>{rest.map(r => { const f = featureById(r.feature); return f ? t(f.label) : r.feature; }).join(", ")}</span></span>
            <span className="qm2-row-end">{nf(rest.reduce((a, r) => a + r.credits, 0))}</span></div>)}
      </div>

      <div className="qm2-caption">{t("What uses credits")}</div>
      <div className="qm2-list">
        {AI_FEATURES.filter(f => f.credits > 1).map(f => (
          <div key={f.id} className="qm2-row noicon"><span className="qm2-row-main wrap"><span className="qm2-row-title">{t(f.label)}</span>
            {f.dailyMax && <span className="qm2-row-sub" style={{ display: "block" }}>{t("Up to {perDay} a day", { perDay: f.dailyMax })}</span>}</span>
            <span className="qm2-row-end">{t("Credits: {credits}", { credits: f.credits })}</span></div>))}
        <div className="qm2-row noicon"><span className="qm2-row-main wrap"><span className="qm2-row-title">{t("Everything else")}</span>
          <span className="qm2-row-sub" style={{ display: "block" }}>{t("Estimates, checks, receipts, messages, dictation")}</span></span><span className="qm2-row-end">{t("Credits: {credits}", { credits: 1 })}</span></div>
      </div>

      <div className="qm2-caption">{t("Plans")}</div>
      <div className="qm2-list">
        {AI_PLANS.map(p => (
          <div key={p.id} className="qm2-row noicon" aria-current={p.id === DEMO_PLAN ? "true" : undefined}><span className="qm2-row-main"><span className="qm2-row-title">{p.name}{p.id === DEMO_PLAN ? " · " + t("your plan") : ""}</span>
            <span className="qm2-row-sub" style={{ display: "block" }}>{t("Credits a month: {credits}", { credits: nf(p.monthlyCredits) })}</span></span>
            <span className="qm2-row-end">${p.priceMonth}</span></div>))}
      </div>
      <p className="qm2-sub" style={{ margin: "6px 4px 0" }}>{t("Prices, credits per plan and credits per feature are preliminary, not final.")}</p>
      <DemoNote>{t("Demo — a sample month. In the app the server counts every AI request for your company, including your helpers'.")}</DemoNote>
    </div>
  );
}
