// QuoteMaister 2.0 — first-run set-up (S02): the demo's draft and "already set up" mark, kept in this browser only.
// Nothing here talks to a server. Every key carries the demo account it belongs to, so one demo account never sees
// another's draft. The sample company is already set up; a new demo account (More › New demo account) starts empty
// and gets the set-up opened for it once. In the real application the company profile on the server decides this
// (the current app opens its set-up when the saved company name is empty) — see FEATURE_INVENTORY, S02.
import { cleanCompany, type Company } from "../company";
import { START, type PlanId } from "./onboarding";

/** A minimal key–value store (localStorage / sessionStorage, or a map in tests). */
export type KV = { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void; readonly length?: number; key?(i: number): string | null };

export const SAMPLE_ACCOUNT = "sample";
const ACCOUNT_KEY = "qm2-demo-account";
const NEW_ID = /^new-[a-z0-9]{8,32}$/;
/** Last step a draft can return to (0 language … 3 plan); "done" is never a draft. */
export const LAST_DRAFT_STEP = 3;
/** A draft older than this is dropped instead of restored. */
export const DRAFT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const DRAFT_VERSION = 1;

export const isAccountId = (v: unknown): v is string => v === SAMPLE_ACCOUNT || (typeof v === "string" && NEW_ID.test(v));
export const draftKey = (acct: string) => `qm2-setup-draft:${acct}`;
export const stateKey = (acct: string) => `qm2-setup-state:${acct}`;
export const redirectKey = (acct: string) => `qm2-setup-opened:${acct}`;

export type SetupState = "done" | "skipped";
export type Draft = { v: 1; step: number; company: Company; zelle: string; hourly: string; minPrice: string; plan: PlanId | ""; savedAt: number };

export function newDraft(now: number): Draft {
  return { v: DRAFT_VERSION, step: 0, company: { ...START.company }, zelle: START.zelle, hourly: String(START.hourly), minPrice: String(START.minPrice), plan: "", savedAt: now };
}

const PLAN_IDS: (PlanId | "")[] = ["", "starter", "professional", "business"];
const short = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

/** Reads a stored draft. Anything that is not a well-formed, recent draft of this version gives null. */
export function parseDraft(raw: string | null, now: number): Draft | null {
  if (!raw || raw.length > 20000) return null;
  let d: Record<string, unknown>;
  try { const x = JSON.parse(raw); if (!x || typeof x !== "object" || Array.isArray(x)) return null; d = x; } catch { return null; }
  if (d.v !== DRAFT_VERSION) return null;
  const step = d.step, savedAt = d.savedAt;
  if (typeof step !== "number" || !Number.isInteger(step) || step < 0 || step > LAST_DRAFT_STEP) return null;
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt) || savedAt > now + 60_000 || now - savedAt > DRAFT_TTL_MS) return null;
  const zelle = short(d.zelle, 200), hourly = short(d.hourly, 20), minPrice = short(d.minPrice, 20);
  if (zelle === null || hourly === null || minPrice === null) return null;
  if (typeof d.plan !== "string" || !PLAN_IDS.includes(d.plan as PlanId | "")) return null;
  if (!d.company || typeof d.company !== "object" || Array.isArray(d.company)) return null;
  return { v: DRAFT_VERSION, step, company: cleanCompany(d.company), zelle, hourly, minPrice, plan: d.plan as PlanId | "", savedAt };
}

const safe = <T,>(f: () => T, fallback: T): T => { try { return f(); } catch { return fallback; } };

/** The demo account this browser is in; anything unknown is the sample company. */
export function currentAccount(store: KV | null): string {
  const v = store ? safe(() => store.getItem(ACCOUNT_KEY), null) : null;
  return isAccountId(v) ? v : SAMPLE_ACCOUNT;
}

/** Starts a new, empty demo account and forgets earlier new demo accounts (they are throwaway). */
export function startNewAccount(local: KV | null, session: KV | null, makeId: () => string): string {
  const id = `new-${makeId().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24)}`;
  if (!isAccountId(id)) throw new Error("bad demo account id");
  if (local) { forgetNewAccounts(local); safe(() => local.setItem(ACCOUNT_KEY, id), undefined); }
  if (session) forgetNewAccounts(session);
  return id;
}

/** Back to the sample company; the new demo account's draft and marks are cleared. */
export function backToSample(local: KV | null, session: KV | null) {
  if (local) { forgetNewAccounts(local); safe(() => local.removeItem(ACCOUNT_KEY), undefined); }
  if (session) forgetNewAccounts(session);
}

function forgetNewAccounts(store: KV) {
  const keys: string[] = [];
  safe(() => { const n = store.length ?? 0; for (let i = 0; i < n; i++) { const k = store.key?.(i); if (k) keys.push(k); } }, undefined);
  for (const k of keys) if (/^qm2-setup-(draft|state|opened):new-/.test(k)) safe(() => store.removeItem(k), undefined);
}

export function readState(store: KV | null, acct: string): SetupState | null {
  if (acct === SAMPLE_ACCOUNT) return "done";   // the sample company is already set up
  const v = store ? safe(() => store.getItem(stateKey(acct)), null) : null;
  return v === "done" || v === "skipped" ? v : null;
}

export function readDraft(store: KV | null, acct: string, now: number): Draft | null {
  if (!store) return null;
  const raw = safe(() => store.getItem(draftKey(acct)), null);
  const d = parseDraft(raw, now);
  if (raw !== null && !d) safe(() => store.removeItem(draftKey(acct)), undefined);   // broken or old: drop it
  return d;
}

export function saveDraft(store: KV | null, acct: string, d: Draft) {
  if (store) safe(() => store.setItem(draftKey(acct), JSON.stringify(d)), undefined);
}

export function clearDraft(store: KV | null, acct: string) {
  if (store) safe(() => store.removeItem(draftKey(acct)), undefined);
}

/** Finished or skipped: the draft is cleared and the set-up never opens by itself again for this account. */
export function finish(store: KV | null, acct: string, how: SetupState) {
  clearDraft(store, acct);
  if (store && acct !== SAMPLE_ACCOUNT) safe(() => store.setItem(stateKey(acct), how), undefined);
}

/** Should the owner portal open the set-up by itself? Only for a demo account that has neither finished nor skipped
 *  it, never on the set-up page itself, and at most once per browser session (so leaving it with a tab does not
 *  bounce back: no redirect loop). */
export function shouldAutoOpen(path: string, acct: string, state: SetupState | null, openedThisSession: boolean): boolean {
  const p = path.replace(/(.)\/$/, "$1");
  if (acct === SAMPLE_ACCOUNT || state !== null || openedThisSession) return false;
  if (p === "/v2/welcome" || p.startsWith("/v2/welcome/")) return false;
  return p === "/v2" || p.startsWith("/v2/");
}
