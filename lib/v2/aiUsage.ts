// QuoteMaister 2.0 — AI usage (inventory S05), demo. QuoteMaister's catalog for the business-independent credits core
// (lib/aiCredits/core.ts): one entry for every paid AI feature the current server meters (the feature names passed to
// aiGuard in app/api — kept in step by test), preliminary weights, and the owner's preliminary plans of 12 Dec 2026.
// Users see credits only. The AI budget per plan is for the platform admin, never shown to users. Nothing here is a
// final price, weight or limit; nothing talks to a server.
import { breakdown, meter, type AiCatalog, type AiFeature, type AiMeter, type AiUse } from "../aiCredits/core";
import { L } from "./i18n";

export type PlanId = "starter" | "professional" | "business";

/** Preliminary — owner, 12 Dec 2026. Not the final commercial model. */
export const AI_PLANS: { id: PlanId; name: string; monthlyCredits: number; priceMonth: number; aiBudgetUsd: number }[] = [
  { id: "starter", name: "Starter", monthlyCredits: 100, priceMonth: 19.99, aiBudgetUsd: 2.5 },
  { id: "professional", name: "Professional", monthlyCredits: 250, priceMonth: 39.99, aiBudgetUsd: 5 },
  { id: "business", name: "Business", monthlyCredits: 500, priceMonth: 69.99, aiBudgetUsd: 10 },
];

type QmFeature = AiFeature & { label: string; group: string };
const F = (id: string, credits: number, label: string, group: string, extra: Partial<AiFeature> = {}): QmFeature => ({ id, credits, label, group, ...extra });
const EST = L("Estimates"), REC = L("Receipts"), VOICE = L("Voice"), MSG = L("Messages and help"), PLAN = L("Plans and pictures");

/** Every metered AI feature of the current server, with preliminary credits. */
export const AI_FEATURES: QmFeature[] = [
  F("parse-calculator-estimate", 1, L("Estimate from a description"), EST),
  F("parse-estimate", 1, L("Estimate from text"), EST),
  F("calc-edit", 1, L("Change an estimate by asking"), EST),
  F("calc-review", 1, L("Check the estimate"), EST),
  F("change-draft", 1, L("Change order draft"), EST),
  F("parse-receipt", 1, L("Read a receipt photo"), REC),
  F("worker-receipt", 1, L("Helper's receipt"), REC),
  F("receipt-assign", 1, L("Match receipt to project"), REC),
  F("receipts-mail", 1, L("Receipts from e-mail"), REC),
  F("find-purchase", 1, L("Where did I buy this?"), REC),
  F("shop-list", 1, L("Shopping list"), REC),
  F("transcribe", 1, L("Dictation"), VOICE),
  F("voice-log", 1, L("Voice log"), VOICE),
  F("meeting-audio", 2, L("Meeting recording"), VOICE),
  F("meeting", 2, L("Meeting summary"), VOICE),
  F("translator", 12, L("Live translator (one session)"), VOICE, { expensive: true, dailyMax: 5 }),
  F("client-message", 1, L("Message to a client"), MSG),
  F("translate", 1, L("Translate text"), MSG),
  F("help-ask", 1, L("Ask the help"), MSG),
  F("room-plan", 1, L("Room plan"), PLAN),
  F("plan-edit", 1, L("Change a plan by asking"), PLAN),
  F("photo-measurements", 1, L("Measurements from a photo"), PLAN),
  F("render", 5, L("Picture of the finished room"), PLAN, { expensive: true, dailyMax: 10 }),
];

export const AI_CATALOG: AiCatalog = {
  version: "qm-2026-12-12-preliminary",
  features: AI_FEATURES.map(({ id, credits, expensive, dailyMax }) => ({ id, credits, expensive, dailyMax })),
  plans: AI_PLANS.map(p => ({ id: p.id, monthlyCredits: p.monthlyCredits })),
  warnAt: [80, 95],
};

export const featureById = (id: string) => AI_FEATURES.find(f => f.id === id);

/** The demo company is on Professional (250 credits). Four sample states of the same month. */
export type DemoState = "normal" | "warn" | "high" | "blocked";
export const DEMO_PLAN: PlanId = "professional";
const SAMPLE: [string, number, "owner" | "team"][] = [
  ["parse-calculator-estimate", 24, "owner"], ["calc-review", 22, "owner"], ["calc-edit", 31, "owner"], ["client-message", 14, "owner"],
  ["parse-receipt", 9, "owner"], ["worker-receipt", 12, "team"], ["receipt-assign", 8, "owner"], ["transcribe", 11, "owner"],
  ["voice-log", 6, "team"], ["render", 1, "owner"], ["translate", 4, "owner"],
];
/** How many credits each sample state has used (Professional: 250). 0 bought credits in every state. */
export const DEMO_USED: Record<DemoState, number> = { normal: 0, warn: 205, high: 240, blocked: 250 };

function sampleUses(): AiUse[] {
  const out: AiUse[] = [];
  let day = 1;
  for (const [feature, n, by] of SAMPLE) {
    const f = featureById(feature)!;
    for (let i = 0; i < n; i++) out.push({ feature, credits: f.credits, by, at: `2026-12-${String(1 + (day++ % 11)).padStart(2, "0")}` });
  }
  return out;
}

/** Uses for a demo state: the sample month, topped up with estimate checks to reach that state's total. */
export function demoUses(state: DemoState): AiUse[] {
  const base = sampleUses();
  const baseTotal = base.reduce((s, u) => s + u.credits, 0);
  const target = state === "normal" ? baseTotal : DEMO_USED[state];
  for (let i = baseTotal; i < target; i++) base.push({ feature: "calc-review", credits: 1, by: "owner", at: "2026-12-11" });
  return base;
}

export function demoMeter(state: DemoState): { meter: AiMeter; uses: AiUse[]; parts: ReturnType<typeof breakdown> } {
  const uses = demoUses(state), parts = breakdown(uses);
  const plan = AI_PLANS.find(p => p.id === DEMO_PLAN)!;
  return { meter: meter(plan.monthlyCredits, parts.total, 0, AI_CATALOG.warnAt), uses, parts };
}
