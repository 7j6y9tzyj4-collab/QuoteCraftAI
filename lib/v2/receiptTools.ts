// QuoteMaister 2.0 — receipts and project tools on sample data (inventory P04, P05, P19, P23, P24, P25, P27).
//
// The store-file import is the current application's own code, unchanged (owner approval, 11 December 2026):
// lib/storeImport.ts reads CSV / Excel exports (readTable, parseStoreExport), groups lines into receipts, adds tax,
// finds duplicates and the project by Job Name (placeRows) and builds the receipt (toReceipt); lib/receiptBatch.ts
// holds the duplicate rules (findDuplicate, findManualMatch). This file only drives them over the preview's projects
// and adds three protections the preview needs: a second duplicate check at the moment of saving, a duplicate check
// when a receipt is moved, and owner-only access to all of it.
import { findDuplicate, findManualMatch, matchStatementByName, normDate } from "../receiptBatch";
import { importAmount, parseStoreExport, placeRows, toReceipt, type ImportRow, type Placed } from "../storeImport";
import type { Decision, Payment, Receipt, WorkEntry } from "../statement";
import { findDuplicatePayment } from "./projectMoney";
import { L } from "./i18n";

import type { Projects } from "./moneyStore";
export type { Projects };
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

// ---------- P23: import purchases from a store export ----------
/** The stores the current import offers (components/StoreImport.tsx); the last one is "another store". */
export const IMPORT_STORES = ["Home Depot", "Lowe's", "Menards", "Floor & Decor", L("Other store")];
/** As in the current import: a Lowe's or Menards file name picks that store, otherwise the chosen one stays. */
export const storeFromFileName = (name: string, chosen: string) => (/lowe/i.test(name) ? "Lowe's" : /menard/i.test(name) ? "Menards" : chosen);
/** The current import's default sales tax when the file has no tax column (Cook County, IL). */
export const DEFAULT_TAX_PCT = 10.25;

/** The sales-tax field's text as a percentage (0–20: a sanity range added in 2.0; the current import takes any number), or null while it is not one yet
 *  ("", "8.", "abc", "25") — the field keeps the text, the rate stays as it was. */
export function taxPct(text: string): number | null {
  const s = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n <= 20 ? n : null;
}

export type ImportPreview = { rows: ImportRow[]; problem?: string; hasTax: boolean; placed: Placed[]; pick: Record<string, string> };
/** Reads a table with the application's parser and places each receipt with the application's placeRows. As in the
 *  current import: a duplicate starts as "skip", a receipt whose Job Name matches a project starts in that project. */
export function previewImport(table: string[][], storeName: string, taxPct: number, list: Projects): ImportPreview {
  const r = parseStoreExport(table, storeName);
  const placed = r.rows.length ? placeRows(r.rows, Object.values(list).filter(s => !s.own), taxPct) : [];
  const pick: Record<string, string> = {};
  for (const x of placed) pick[x.row.key] = x.dup ? "skip" : x.sid || "";
  return { rows: r.rows, problem: r.problem, hasTax: r.hasTax, placed, pick };
}

/** Recalculates a preview for another sales tax. The owner's choices stay: a receipt that is still not a duplicate
 *  keeps the project or "Do not add" chosen before; only a receipt that has become a duplicate turns to "skip". */
export function retaxImport(prev: ImportPreview, table: string[][], storeName: string, taxPct: number, list: Projects): ImportPreview {
  const next = previewImport(table, storeName, taxPct, list);
  const pick: Record<string, string> = {};
  for (const x of next.placed) pick[x.row.key] = x.dup ? "skip" : (x.row.key in prev.pick ? prev.pick[x.row.key]! : next.pick[x.row.key]!);
  return { ...next, pick };
}

/** Saves the chosen receipts. Each one is checked again against every project at the moment of saving, so a file
 *  imported twice, a double tap or a receipt added meanwhile never becomes a second copy. */
export function applyImport(list: Projects, prev: ImportPreview, taxPct: number) {
  const next: Projects = { ...list };
  let added = 0, skipped = 0, sum = 0;
  for (const p of prev.placed) {
    const sid = prev.pick[p.row.key];
    if (!sid || sid === "skip" || !next[sid]) continue;
    const r = toReceipt({ ...p, amount: importAmount(p.row, taxPct) });
    const d = { store: r.store, date: r.date, amount: r.amount, receiptNo: r.receiptNo };
    if (Object.values(next).some(s => findDuplicate(d, s.receipts || []) || findManualMatch(d, s.receipts || []))) { skipped++; continue; }
    next[sid] = { ...next[sid]!, receipts: [...next[sid]!.receipts, { ...r, paidBy: "biz" }] };
    added++; sum = r2(sum + r.amount);
  }
  return { list: next, added, skipped, sum };
}

// ---------- P05: move a receipt to another project ----------
export type MoveResult = { list: Projects; error?: "same" | "missing" | "duplicate" };
export function moveReceipt(list: Projects, fromId: string, toId: string, receiptId: string): MoveResult {
  if (fromId === toId) return { list, error: "same" };
  const from = list[fromId], to = list[toId], r = from?.receipts.find(x => x.id === receiptId);
  if (!from || !to || !r) return { list, error: "missing" };
  if (findDuplicate({ store: r.store, date: r.date, amount: r.amount, receiptNo: r.receiptNo, hash: r.hash }, to.receipts)) return { list, error: "duplicate" };
  // a receipt a helper paid for keeps its reimbursement: the helper comes along into the target's crew (with the same
  // id and rate), because the application's crewSummary counts reimbursements only for people in the project's crew
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const payer = r.paidBy && r.paidBy !== "biz" ? (from.crew || []).find(c => !c.self && same(c.name, r.paidBy!)) : undefined;
  const crew = payer && !(to.crew || []).some(c => same(c.name, payer.name)) ? [...(to.crew || []), { ...payer }] : to.crew;
  // the moved receipt keeps its id unless the target already uses it
  const id = to.receipts.some(x => x.id === r.id) ? "r-" + crypto.randomUUID() : r.id;
  return { list: { ...list, [fromId]: { ...from, receipts: from.receipts.filter(x => x.id !== receiptId) }, [toId]: { ...to, crew, receipts: [...to.receipts, { ...r, id, why: L("moved by hand") }] } } };
}

// ---------- P24: "Where did I buy this?" ----------
export type Found = { sid: string; receipt: Receipt; score: number };
/** Lower case without accents, for search: NFD, combining marks removed, back to NFC. */
export const fold = (s: string) => String(s || "").normalize("NFD").replace(/\p{M}+/gu, "").normalize("NFC").toLowerCase();
/** The current application identifies the product from a photo (AI on the server) and then looks for it in the
 *  receipts. The preview has no AI: it runs the second half — the search over every project's receipts — on text. */
export function findPurchases(list: Projects, query: string): Found[] {
  // words in any of the four languages: Unicode letters and digits; case and accents are ignored ("Плитка" = "плитка",
  // "camion" = "camión"), but letters that are not accented forms stay distinct (ł ≠ l)
  const words = fold(query).split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2);
  if (!words.length) return [];
  const out: Found[] = [];
  for (const [sid, s] of Object.entries(list)) for (const r of s.receipts) {
    const codes = fold(r.codes || "").split(/\s+/);
    const hay = fold([r.items, r.full, r.store, r.receiptNo].join(" "));
    let score = 0;
    for (const w of words) score += codes.includes(w) ? 10 : hay.includes(w) ? 1 : 0;
    if (score > 0) out.push({ sid, receipt: r, score });
  }
  return out.sort((a, b) => b.score - a.score || normDate(b.receipt.date).localeCompare(normDate(a.receipt.date)));
}

// ---------- P25: client decisions ----------
/** The current application's rule (components/ClientDecisions.tsx): an answer that changes moves the old answer into
 *  the history with its date; an empty answer means "waiting for the client". */
/** A new question's id: random, as in the current screen (crypto.randomUUID), and never one already in the list —
 *  an id built from the list length could repeat after a deletion and overwrite another question. */
export function newDecisionId(list: Decision[]): string {
  let id = "";
  do id = "d-" + crypto.randomUUID(); while (list.some(d => d.id === id));
  return id;
}

export function saveDecision(list: Decision[], d: Decision, today: string): Decision[] {
  const prev = list.find(x => x.id === d.id);
  const history = prev && prev.answer.trim() && prev.answer.trim() !== d.answer.trim() ? [...(prev.history || []), { answer: prev.answer, date: prev.date }] : (prev?.history || d.history);
  const next = { ...d, question: d.question.trim(), answer: d.answer.trim(), date: d.answer.trim() ? (prev && prev.answer.trim() === d.answer.trim() ? prev.date : today) : "", history };
  return prev ? list.map(x => (x.id === d.id ? next : x)) : [...list, next];
}

// ---------- P27: nearest stores ----------
/** The current application's list and map search (components/StoreLinks.tsx). */
export const NEAR_STORES = ["Home Depot", "Menards", "Lowe's", "Sherwin-Williams", "Floor & Decor"];
export const storeHref = (store: string, address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${store} near ${address}`)}`;

// ---------- P19: voice log ----------
export type VoiceAction =
  | { type: "hours"; projectId: string; date: string; workerId: string; hours: number }
  | { type: "payment"; projectId: string; date: string; amount: number; method: string }
  | { type: "receipt"; projectId: string; date: string; amount: number; store: string; items: string };
/** A sample of what the server's speech-to-text and AI return; the preview never records or sends audio. */
export const VOICE_SAMPLE: { text: string; actions: VoiceAction[] } = {
  text: "Mark worked nine hours on the Reyes bathroom today. Ethan paid six thousand two hundred by Zelle on December fifth. I bought grout at Home Depot for forty-two eighty for the Brooks kitchen.",
  actions: [
    { type: "hours", projectId: "p-master", date: "2026-12-10", workerId: "w-mark", hours: 9 },
    { type: "payment", projectId: "p-master", date: "2026-12-05", amount: 6200, method: "Zelle" },
    { type: "receipt", projectId: "p-kitchen", date: "2026-12-10", amount: 42.8, store: "Home Depot", items: "Grout" },
  ],
};
/** What a voice entry would duplicate: a payment (same day, same amount), a receipt (the application's findDuplicate)
 *  or hours (same person, same day, same hours). A duplicate starts switched off and needs the owner to turn it on. */
export function voiceDuplicate(list: Projects, a: VoiceAction): boolean {
  const s = list[a.projectId];
  if (!s) return false;
  if (a.type === "payment") return !!findDuplicatePayment(s, a);
  // a receipt is looked for in every project of the company (it may have been moved), as import and mail do;
  // payments and hours belong to one project and are checked there
  if (a.type === "receipt") return Object.values(list).some(x => !!findDuplicate({ store: a.store, date: a.date, amount: a.amount }, x.receipts || []));
  return (s.workLog || []).some(w => w.workerId === a.workerId && normDate(w.date) === normDate(a.date) && Number(w.hours) === a.hours);
}
export function applyVoice(list: Projects, actions: VoiceAction[]): Projects {
  const next: Projects = { ...list };
  actions.forEach(a => {
    const s = next[a.projectId]; if (!s) return;
    const id = "voice-" + crypto.randomUUID();     // a fresh id for every accepted entry, even a repeated one
    if (a.type === "payment") next[a.projectId] = { ...s, payments: [...s.payments, { id, date: a.date, amount: r2(a.amount), method: a.method } as Payment] };
    else if (a.type === "receipt") next[a.projectId] = { ...s, receipts: [...s.receipts, { id, date: a.date, store: a.store, items: a.items, amount: r2(a.amount), why: L("voice log") }] };
    else next[a.projectId] = { ...s, workLog: [...(s.workLog || []), { id, date: a.date, workerId: a.workerId, hours: a.hours } as WorkEntry] };
  });
  return next;
}

// ---------- P04: receipts from e-mail ----------
/** Receipts the mail script would have found (sample). Each is checked with the application's findDuplicate before it
 *  is offered: a receipt already in a project is shown as such and is not added again. */
export const MAILED = [
  { id: "m1", date: "2026-12-08", store: "Home Depot", amount: 251.49, receiptNo: "HD-1207-5520", items: "Floor tile spacers, grout float", job: "Brooks kitchen" },
  { id: "m2", date: "2026-11-28", store: "Home Depot", amount: 1844.12, receiptNo: "HD-0612-4471", items: "Thinset, cement board, screws", job: "Reyes master bath" },
];
export function mailedStatus(list: Projects) {
  return MAILED.map(m => {
    for (const [sid, s] of Object.entries(list)) if (findDuplicate(m, s.receipts)) return { ...m, inProject: sid };
    return { ...m, inProject: "" };
  });
}

// ---------- P05: assign a batch across one client's projects ----------
/** A sample of what the server's AI proposes for receipts of a client who has several projects. The owner confirms;
 *  each receipt is checked with findDuplicate against every project before it is added. */
export const BATCH = [
  { id: "b1", date: "2026-10-20", store: "Lowe's", amount: 96.37, receiptNo: "LW-50117", items: "Primer, accent wall paint 2 gal", suggest: "p-fire", why: L("same dates as the accent wall") },
  { id: "b2", date: "2026-11-04", store: "Home Depot", amount: 58.12, receiptNo: "HD-0412-8811", items: "Bench hinges, wood glue", suggest: "p-pantry", why: L("items match the built-in bench") },
  { id: "b3", date: "2026-11-03", store: "Home Depot", amount: 486.2, receiptNo: "HD-0412-7790", items: "Birch plywood, hinges, stain", suggest: "p-pantry", why: L("items match the built-in bench") },
];
export function applyBatch(list: Projects, choice: Record<string, string>) {
  const next: Projects = { ...list };
  let added = 0, skipped = 0;
  for (const b of BATCH) {
    const sid = choice[b.id];
    if (!sid || !next[sid]) continue;
    if (Object.values(next).some(s => findDuplicate(b, s.receipts || []))) { skipped++; continue; }
    next[sid] = { ...next[sid]!, receipts: [...next[sid]!.receipts, { id: b.id, date: b.date, store: b.store, items: b.items, amount: b.amount, receiptNo: b.receiptNo, why: b.why }] };
    added++;
  }
  return { list: next, added, skipped };
}

/** P04: adds the mailed receipts that are not in a project yet to the project their Job Name matches (the
 *  application's matchStatementByName); one without a match waits for the owner. Checked for duplicates again. */
export function mailTarget(list: Projects, job: string): string {
  return matchStatementByName(job, Object.values(list).filter(s => !s.own))?.id || "";
}
export function applyMailed(list: Projects) {
  const next: Projects = { ...list };
  let added = 0;
  for (const m of MAILED) {
    const sid = mailTarget(next, m.job);
    if (!sid || Object.values(next).some(s => findDuplicate(m, s.receipts || []))) continue;
    next[sid] = { ...next[sid]!, receipts: [...next[sid]!.receipts, { id: m.id, date: m.date, store: m.store, items: m.items, amount: m.amount, receiptNo: m.receiptNo, src: "mail" }] };
    added++;
  }
  return { list: next, added };
}
