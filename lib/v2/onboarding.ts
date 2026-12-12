// QuoteMaister 2.0 — first-run set-up (inventory S02). The current application asks four things after the first
// sign-in (components/Onboarding.tsx): language; company (name and owner's first name required, phone, city, logo);
// payments and prices (Zelle for the deposit, labor rate per hour, minimum job price); a first estimate. The preview
// keeps those steps and rules and adds a plan step so subscriptions and the free trial can be connected later.
// Company fields are cleaned by the current application's own cleanCompany (lib/company.ts). Nothing is saved.
import { EMPTY_COMPANY, cleanCompany, type Company } from "../company";
import { L } from "./i18n";

export type PlanId = "starter" | "professional" | "business";
/** The owner's PROPOSED plans (ROADMAP, 11 December 2026) — not final prices; shown with that label. */
export const PLANS: { id: PlanId; name: string; month: number; year: number; points: string[] }[] = [
  { id: "starter", name: "Starter", month: 19.99, year: 199.99, points: [L("Estimates and invoices"), L("Client links")] },
  { id: "professional", name: "Professional", month: 39.99, year: 399.99, points: [L("Everything in Starter"), L("Team and hours"), L("Receipts and project money")] },
  { id: "business", name: "Business", month: 69.99, year: 699.99, points: [L("Everything in Professional"), L("Several helpers"), L("Priority support")] },
];
/** Days of the free trial: to be decided with the plans; the preview shows the placeholder. */
export const TRIAL_DAYS = 14;

export type SetupDraft = { company: Company; zelle: string; hourly: number; minPrice: number; plan: PlanId | "" };
export const START: SetupDraft = { company: { ...EMPTY_COMPANY }, zelle: "", hourly: 95, minPrice: 300, plan: "" };

/** Step 1: the current rule — company name and the owner's first name are required. Returns the cleaned company. */
export function checkCompany(c: Company): { ok: true; company: Company } | { ok: false } {
  if (!c.name.trim() || !c.owner.trim()) return { ok: false };
  return { ok: true, company: cleanCompany(c) };
}
/** Step 2: Zelle is optional; the minimum job price is never below 0 (the current rule); the labor rate stays in the
 *  current input's range (20–300). Returns null for a value that is not a number. */
export function checkPay(zelle: string, hourlyText: string, minText: string): { zelle: string; hourly: number; minPrice: number } | null {
  const h = Number(String(hourlyText).trim().replace(",", ".")), m = Number(String(minText).trim().replace(",", "."));
  if (String(hourlyText).trim() === "" || !Number.isFinite(h) || h < 20 || h > 300) return null;
  if (String(minText).trim() === "" || !Number.isFinite(m)) return null;
  return { zelle: zelle.trim().slice(0, 200), hourly: Math.round(h * 100) / 100, minPrice: Math.max(0, Math.round(m * 100) / 100) };
}
