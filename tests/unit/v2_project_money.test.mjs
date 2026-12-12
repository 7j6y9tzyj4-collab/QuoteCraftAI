// tsx tests/unit/v2_project_money.test.mjs — QuoteMaister 2.0 project money (P06, P07, P12, P14) on sample data:
// every figure equals the current application's own functions to the cent, the two copied display rules equal
// their originals, duplicates are caught, and only the owner of the same company gets the figures.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

const M = await import("../../lib/v2/projectMoney.ts");
const S = await import("../../lib/statement.ts");
const D = await import("../../lib/v2/demo.ts");
const W = await import("../../lib/v2/portalData.ts");
const PS = await import("../../components/PaymentSchedule.tsx");      // the current application's screen (test only)
const r2 = x => Math.round(x * 100) / 100;
const TODAY = D.today.date;

// ---------- 1. access: owner of the same company only ----------
const own = D.projects.map(p => M.getProjectMoney(M.DEMO_OWNER_CTX, p.id));
t(own.every(Boolean), "the owner gets every project of the company");
for (const p of D.projects) {
  t(M.getProjectMoney({ role: "owner", tenantId: "t-other" }, p.id) === null, "another company's owner gets nothing: " + p.id);
  t(M.getProjectMoney({ role: "owner", tenantId: "" }, p.id) === null, "an empty company id gets nothing: " + p.id);
  t(M.getProjectMoney(W.DEMO_WORKER_CTX, p.id) === null, "a helper gets no project money: " + p.id);
  t(M.getProjectMoney(W.DEMO_CLIENT_CTX, p.id) === null, "a client gets no project money: " + p.id);
}
t(M.getProjectMoney(M.DEMO_OWNER_CTX, "p-missing") === null, "an unknown project gives nothing");
// the helper and client portals do not import the money module at all
for (const f of ["app/v2/worker", "app/v2/client", "components/v2/client"]) {
  const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const file of walk(f).filter(x => /\.tsx?$/.test(x))) t(!/projectMoney|ProjectMoney|lib\/statement/.test(read(file)), "no project money in " + file);
}

// ---------- 2. amounts: the application's functions, to the cent ----------
for (const [i, p] of D.projects.entries()) {
  const st = own[i], tot = S.statementTotals(st);
  // the sample contract is a turnkey price: the totals equal what the project card showed before
  t(tot.total === p.contract && tot.paid === D.received(p) && tot.balance === r2(p.contract - D.received(p)), "card figures unchanged: " + p.id);
  t(tot.receipts === r2(p.expenses.filter(e => e.category === "Materials").reduce((a, e) => a + e.amount, 0)), "receipts = sample materials: " + p.id);
  const m = M.moneySummary(st, TODAY);
  t(JSON.stringify(m.t) === JSON.stringify(tot) && JSON.stringify(m.due) === JSON.stringify(S.dueNowOf(st, tot)), "collect-now and totals come from dueNowOf / statementTotals: " + p.id);
  // switching how materials are billed: every mode, totals by the application's function
  for (const mode of ["receipts", "estimate", "included"]) {
    const x = M.withMatMode(st, mode), xt = S.statementTotals(x);
    const exp = mode === "included" ? tot.labor : mode === "estimate" && (Number(st.matPlan) || 0) > 0 ? r2(tot.labor + Math.max(st.matPlan, tot.receipts)) : r2(tot.labor + tot.receipts);
    t(xt.total === exp && xt.balance === r2(xt.total - xt.paid), `mode ${mode}: total and balance to the cent: ${p.id}`);
    t(JSON.stringify(M.moneySummary(x, TODAY).t) === JSON.stringify(xt), `mode ${mode}: summary uses statementTotals: ${p.id}`);
  }
}
// collect now with a request: 6200 requested when 12400 had been paid; nothing since → 6200, part of 12400
{
  const st = M.getProjectMoney(M.DEMO_OWNER_CTX, "p-master"), m = M.moneySummary(st, TODAY);
  t(m.due.now === 6200 && m.due.partial === true && m.t.balance === 12400, "collect now: the requested 6200 of 12400");
  const paid = { ...st, payments: [...st.payments, { id: "x", date: "2026-12-11", amount: 2000.55, method: "Zelle" }] };
  t(M.moneySummary(paid, TODAY).due.now === 4199.45, "a payment after the request lowers 'collect now' to the cent");
  const all = { ...st, payments: [...st.payments, { id: "y", date: "2026-12-11", amount: 12400, method: "Check" }] };
  t(M.moneySummary(all, TODAY).due.now === 0 && S.statementTotals(all).balance === 0, "fully paid: nothing to collect");
}

// ---------- 3. who paid (payerFor) and reimbursement (crewSummary) ----------
{
  const master = M.getProjectMoney(M.DEMO_OWNER_CTX, "p-master"), kitchen = M.getProjectMoney(M.DEMO_OWNER_CTX, "p-kitchen");
  const e1 = master.receipts.find(r => r.id === "e1"), e2 = master.receipts.find(r => r.id === "e2"), e4 = kitchen.receipts.find(r => r.id === "e4");
  t(e1.paidBy === "biz" && e1.paidBy === S.payerFor(e1.card, e1.by, M.BUSINESS_CARDS), "business card → business");
  t(e2.paidBy === "Luis Ortega" && e2.paidBy === S.payerFor(e2.card, e2.by, M.BUSINESS_CARDS), "a helper's own card → the helper");
  t(e4.paidBy === "" && e4.paidBy === S.payerFor(e4.card, e4.by, M.BUSINESS_CARDS), "the owner added a receipt with another card → ask who paid");
  const m = M.moneySummary(master, TODAY);
  t(m.reimburse.length === 1 && m.reimburse[0].name === "Luis Ortega" && m.reimburse[0].amount === e2.amount, "reimburse the helper exactly his receipt");
  t(JSON.stringify(m.reimburse) === JSON.stringify(S.crewSummary(master).rows.filter(r => r.reimb > 0).map(r => ({ name: r.name, amount: r.reimb }))), "reimbursement is crewSummary's");
  t(M.moneySummary(kitchen, TODAY).toClarify.map(r => r.id).join() === "e4", "receipts to clarify are listed");
}

// ---------- 4. the copied schedule rule equals the application's scheduleStatus ----------
const realToday = new Date().toLocaleDateString("sv-SE");
let rnd = 7; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
const randomSt = () => {
  const steps = Array.from({ length: 1 + Math.floor(rand() * 5) }, (_, k) => ({ id: "s" + k, label: "Stage " + k, amount: r2(rand() * 5000), due: rand() < 0.7 ? `20${25 + Math.floor(rand() * 3)}-${String(1 + Math.floor(rand() * 12)).padStart(2, "0")}-15` : undefined }));
  const pays = Array.from({ length: Math.floor(rand() * 5) }, (_, k) => ({ id: "p" + k, date: "2026-01-01", amount: r2(rand() * 6000), method: "Zelle" }));
  return { id: "r", client: "", project: "", labor: [{ id: "l", description: "", amount: 20000 }], receipts: [], payments: pays, notes: "", updatedAt: "", schedule: steps };
};
const samples = [...own, ...Array.from({ length: 300 }, randomSt)];
for (const st of samples) t(JSON.stringify(M.scheduleStatus(st, realToday)) === JSON.stringify(PS.scheduleStatus(st)), "scheduleStatus copy equals the application's: " + st.id);
{
  const fire = M.moneySummary(M.getProjectMoney(M.DEMO_OWNER_CTX, "p-fire"), TODAY);
  t(fire.next && fire.next.label === "Final payment" && fire.next.got === 3800 && fire.next.overdue, "payments close stages in order; the unpaid rest is overdue");
  const kitchen = M.moneySummary(M.getProjectMoney(M.DEMO_OWNER_CTX, "p-kitchen"), TODAY);
  t(kitchen.stages[0].done && !kitchen.stages[1].done && !kitchen.stages[1].overdue && kitchen.scheduled === 6400, "kitchen: deposit paid, final not yet due, schedule = contract");
  const pantry = M.moneySummary(M.getProjectMoney(M.DEMO_OWNER_CTX, "p-pantry"), TODAY);
  t(pantry.next === null && pantry.stages.every(s => s.done), "paid in full: all stages paid");
}

// ---------- 5. the copied materials view equals MaterialsCompare's figures ----------
{
  const src = read("components/MaterialsCompare.tsx");
  // the original's formulas, as written in the component (planMat is null in the preview: no linked calculation)
  for (const line of ["const plan=t.fixed?t.matPlan:(planMat??(Number(st.matPlan)||0));", "const spent=t.receipts;const diff=Math.round((spent-plan)*100)/100;",
    "const pct=plan>0?Math.min(100,Math.round(spent/plan*100)):100;", "const over=plan>0&&spent>plan;"]) t(src.includes(line), "MaterialsCompare still computes: " + line);
  const orig = st => { const t0 = S.statementTotals(st); const plan = t0.fixed ? t0.matPlan : (null ?? (Number(st.matPlan) || 0)); const spent = t0.receipts; const diff = Math.round((spent - plan) * 100) / 100; return { plan, spent, diff, pct: plan > 0 ? Math.min(100, Math.round(spent / plan * 100)) : 100, over: plan > 0 && spent > plan }; };
  for (const st of own) for (const mode of ["receipts", "estimate", "included"]) {
    const x = M.withMatMode(st, mode), v = M.materialsView(x), o = orig(x);
    t(v.plan === o.plan && v.spent === o.spent && v.diff === o.diff && v.pct === o.pct && v.over === o.over, `materials view equals the original: ${st.id} ${mode}`);
  }
  const k = M.materialsView(M.withMatMode(M.getProjectMoney(M.DEMO_OWNER_CTX, "p-kitchen"), "estimate"));
  t(k.over && k.diff === 82.4 && k.t.matOver === 82.4 && k.t.total === 7382.4, "kitchen by estimate: receipts 982.40 over 900 → +82.40 over-estimate line; total 6400 + 982.40");
  const ms = M.materialsView(M.withMatMode(M.getProjectMoney(M.DEMO_OWNER_CTX, "p-master"), "estimate"));
  t(!ms.over && ms.t.matKeep === 443.48 && ms.t.total === 28000, "master by estimate: 3200 billed, 2756.52 spent → 443.48 kept");
}

// ---------- 6. duplicate payments ----------
{
  const st = M.getProjectMoney(M.DEMO_OWNER_CTX, "p-master");
  t(M.findDuplicatePayment(st, { date: "2026-12-05", amount: 6200 })?.id === "pm2", "same amount, same day → possible duplicate");
  t(M.findDuplicatePayment(st, { date: "12/05/2026", amount: 6200.001 })?.id === "pm2", "other date format and sub-cent noise still match");
  t(M.findDuplicatePayment(st, { date: "2026-12-06", amount: 6200 }) === null && M.findDuplicatePayment(st, { date: "2026-12-05", amount: 6200.01 }) === null, "another day or another cent is not a duplicate");
  // the amount comes from the text on screen: an emptied or invalid field cannot save (Codex review, PR #16)
  for (const [txt, want] of [["", null], ["  ", null], ["0", null], ["0.00", null], ["abc", null], ["1.2.3", null], ["-5", null], ["6200", 6200], ["6,200.5".replace(",", ""), 6200.5], ["12,5", 12.5], ["0.004", null], ["0.005", 0.01], ["42.799", 42.8]])
    t(M.paymentDraft(txt) === want, `payment field "${txt}" → ${want}`);
  // the date must be a real date: a cleared field cannot save (Codex review, PR #16, round 2)
  for (const [txt, want] of [["", null], ["   ", null], ["2026-02-31", null], ["2026-13-01", null], ["abc", null], ["2026-12-05", "2026-12-05"], ["12/05/2026", "2026-12-05"], ["2028-02-29", "2028-02-29"], ["2027-02-29", null]])
    t(M.paymentDate(txt) === want, `payment date "${txt}" → ${want}`);
  const ui = read("components/v2/owner/ProjectMoney.tsx");
  t(/const day = paymentDate\(date\)/.test(ui) && /disabled=\{amount === null \|\| !day\}/.test(ui) && /if \(amount === null \|\| !day\) return;/.test(ui) && /date: day, amount, method/.test(ui), "the payment form needs a real date: Save disabled and the handler guarded; the saved date is the checked one");
  t(/const amount = paymentDraft\(amountText\)/.test(ui) && /disabled=\{amount === null \|\| !day\}/.test(ui) && !/setAmount\(/.test(ui), "the payment form reads the amount from the visible text and is disabled without a valid amount");
  t(/if \(dup && !dupOk\) \{ setDupOk\(true\); return; \}/.test(ui), "the screen asks for a second tap before saving a possible duplicate");
}

// ---------- 7. the screens compute nothing themselves ----------
for (const f of ["components/v2/owner/ProjectMoney.tsx"]) {
  const src = read(f);
  t(!/statementTotals|dueNowOf|payerFor|crewSummary|\.reduce\(/.test(src), "no formula in " + f);
}
t(!/projectMoney|lib\/statement/.test(read("lib/v2/portalData.ts")) && !/projectMoney|lib\/statement/.test(read("lib/v2/dto.ts")), "the helper and client data mappers do not touch project money");

console.log(`v2 project money: ${n} checks passed (owner-only access, amounts = lib/statement.ts to the cent, schedule and materials copies = originals, duplicates)`);
