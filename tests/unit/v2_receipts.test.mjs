// tsx tests/unit/v2_receipts.test.mjs — QuoteMaister 2.0 project money, part 2 (P04, P05, P16, P19, P23, P24, P25, P27):
// the store import runs the application's own parser and placement, duplicates never become a second copy, amounts
// are right to the cent, and sign-off / money data stay with the owner of the company or the client it belongs to.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
import { zipSync, strToU8 } from "fflate";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");

const RT = await import("../../lib/v2/receiptTools.ts");
const SI = await import("../../lib/storeImport.ts");
const ST = await import("../../lib/statement.ts");
const MS = await import("../../lib/v2/moneyStore.ts");
const PM = await import("../../lib/v2/projectMoney.ts");
const EX = await import("../../lib/v2/sampleExports.ts");
const SD = await import("../../lib/v2/signoffDemo.ts");
const SS = await import("../../lib/v2/signoffStore.ts");
const W = await import("../../lib/v2/portalData.ts");
const SL = await import("../../components/StoreLinks.tsx");          // the current application's screen (test only)
const r2 = x => Math.round(x * 100) / 100;
const fresh = () => { MS.moneyStore.reset(); return MS.moneyStore.snapshot(); };
const sample = s => EX.SAMPLE_EXPORTS.find(x => x.store === s);
const table = async s => SI.readTable(new File([sample(s).text], sample(s).file, { type: "text/csv" }));
const allReceipts = list => Object.values(list).flatMap(s => s.receipts);

// ---------- 1. the store keeps only the owner's own company ----------
{
  const list = fresh();
  t(Object.keys(list).sort().join() === ["p-fire", "p-kitchen", "p-master", "p-pantry", "p-shower", "p-stairs"].join(), "the money store holds the demo company's projects");
  t(Object.values(list).every(s => JSON.stringify(s) === JSON.stringify(PM.getProjectMoney(PM.DEMO_OWNER_CTX, s.id))), "each project is getProjectMoney()'s owner view");
}

// ---------- 2. P23: store import — the application's parser and placement ----------
{
  t(RT.IMPORT_STORES.slice(0, 4).join() === "Home Depot,Lowe's,Menards,Floor & Decor" && read("components/StoreImport.tsx").includes(`const STORES=["Home Depot","Lowe's","Menards","Floor & Decor","Інший магазин"]`), "the same stores as the current import");
  t(read("components/StoreImport.tsx").includes(`const st=/lowe/i.test(f.name)?"Lowe's":/menard/i.test(f.name)?"Menards":store`) && RT.storeFromFileName("my_LOWES.csv", "Home Depot") === "Lowe's" && RT.storeFromFileName("menards.xlsx", "Home Depot") === "Menards" && RT.storeFromFileName("x.csv", "Floor & Decor") === "Floor & Decor", "the file name picks the store as in the current import");
  t(read("components/StoreImport.tsx").includes(`||10.25}catch{return 10.25}`) && RT.DEFAULT_TAX_PCT === 10.25, "same default sales tax as the current import");

  const list = fresh();
  const hd = RT.previewImport(await table("Home Depot"), "Home Depot", RT.DEFAULT_TAX_PCT, list);
  const byNo = no => hd.placed.find(p => p.row.receiptNo === no);
  t(hd.rows.length === 4 && hd.hasTax && !hd.problem, "Home Depot: 6 lines → 4 receipts, tax column found, the Total row ignored");
  t(JSON.stringify(hd.placed) === JSON.stringify(SI.placeRows(hd.rows, Object.values(list), RT.DEFAULT_TAX_PCT)), "placement is the application's placeRows");
  t(SI.importAmount(byNo("HD-0612-4471").row, 0) === 1844.12 && SI.importAmount(byNo("HD-1207-5520").row, 0) === 251.49 && SI.importAmount(byNo("HD-1209-6110").row, 0) === 27.53 && SI.importAmount(byNo("HD-1210-0042").row, 0) === -48.97, "amounts = lines + tax, to the cent (1844.12, 251.49, 27.53, −48.97)");
  t(byNo("HD-0612-4471").dup?.sid === "p-master" && hd.pick[byNo("HD-0612-4471").row.key] === "skip", "a receipt already in a project starts as 'skip' (same receipt number)");
  t(hd.pick[byNo("HD-1207-5520").row.key] === "p-kitchen" && hd.pick[byNo("HD-1210-0042").row.key] === "p-master", "Job Name finds the project (Brooks → kitchen, Reyes → master bath)");
  t(hd.pick[byNo("HD-1209-6110").row.key] === "", "no Job Name → the owner chooses");
  const before = allReceipts(list).reduce((a, r) => a + r.amount, 0);
  const a1 = RT.applyImport(list, hd, RT.DEFAULT_TAX_PCT);
  t(a1.added === 2 && a1.skipped === 0 && a1.sum === r2(251.49 - 48.97), "two receipts added (the unplaced and the duplicate are not)");
  t(r2(allReceipts(a1.list).reduce((a, r) => a + r.amount, 0) - before) === r2(251.49 - 48.97), "totals across projects grow by exactly the imported amounts");
  const ret = a1.list["p-master"].receipts.find(r => r.receiptNo === "HD-1210-0042");
  t(ret.kind === "return" && ret.amount === -48.97 && ret.paidBy === "biz", "a negative receipt is a return; imported receipts are paid by the business, as in the current import");
  t(ST.statementTotals(a1.list["p-kitchen"]).receipts === r2(982.4 + 251.49), "the kitchen's receipts total, by statementTotals, to the cent");
  // duplicates: the same preview saved twice (double tap), and the same file imported again
  const a2 = RT.applyImport(a1.list, hd, RT.DEFAULT_TAX_PCT);
  t(a2.added === 0 && a2.skipped === 2, "saving the same preview again adds nothing (checked again at save time)");
  const hd2 = RT.previewImport(await table("Home Depot"), "Home Depot", RT.DEFAULT_TAX_PCT, a1.list);
  t(hd2.placed.filter(p => p.dup).length === 3 && hd2.placed.filter(p => !p.dup).map(p => p.row.receiptNo).join() === "HD-1209-6110", "importing the file again: every saved receipt is a duplicate");
  // a project id that is not the owner's is ignored
  const bad = { ...hd, pick: { ...hd.pick, [byNo("HD-1209-6110").row.key]: "p-other-company" } };
  t(RT.applyImport(list, bad, RT.DEFAULT_TAX_PCT).list["p-other-company"] === undefined, "a receipt cannot be placed in a project outside the owner's list");

  const lw = RT.previewImport(await table("Lowe's"), "Lowe's", RT.DEFAULT_TAX_PCT, fresh());
  t(lw.rows.length === 2 && lw.placed.find(p => p.row.receiptNo === "LW-55120").dup?.sid === "p-fire", "Lowe's: the accent-wall receipt is recognised as a duplicate");
  t(lw.pick[lw.placed.find(p => p.row.receiptNo === "LW-60331").row.key] === "", "a client with two projects and no project word in the Job Name → the owner chooses");
  const mn = RT.previewImport(await table("Menards"), "Menards", RT.DEFAULT_TAX_PCT, fresh());
  t(mn.rows.length === 1 && !mn.hasTax && mn.rows[0].subtotal === 75.15 && mn.rows[0].card === "4417", "Menards: semicolon file, two lines → one receipt, card digits read");
  t(SI.importAmount(mn.rows[0], 10.25) === 82.85 && SI.importAmount(mn.rows[0], 0) === 75.15 && SI.importAmount(mn.rows[0], 9.5) === 82.29, "no tax column: tax by percentage, to the cent");
  // Excel: the same Home Depot data as .xlsx is read the same way
  const rows = sample("Home Depot").text.split("\n").map(l => l.split(","));
  const ss = [...new Set(rows.flat())];
  const col = i => String.fromCharCode(65 + i);
  const sheet = `<worksheet><sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => v === "" ? "" : `<c r="${col(x)}${y + 1}" t="s"><v>${ss.indexOf(v)}</v></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const sst = `<sst>${ss.map(v => `<si><t>${v.replace(/&/g, "&amp;")}</t></si>`).join("")}</sst>`;
  const xlsx = zipSync({ "xl/worksheets/sheet1.xml": strToU8(sheet), "xl/sharedStrings.xml": strToU8(sst), "[Content_Types].xml": strToU8("<Types/>") });
  const fromX = RT.previewImport(await SI.readTable(new File([xlsx], "HomeDepot.xlsx")), "Home Depot", RT.DEFAULT_TAX_PCT, fresh());
  t(JSON.stringify(fromX.rows) === JSON.stringify(RT.previewImport(await table("Home Depot"), "Home Depot", RT.DEFAULT_TAX_PCT, fresh()).rows), "Excel export gives the same receipts as the CSV");
  t(RT.previewImport([["nothing", "here"]], "Home Depot", 0, fresh()).problem, "a file without the columns reports a problem instead of guessing");
}

// ---------- 3. P05: move a receipt; batch across a client's projects ----------
{
  const list = fresh(), tot = l => r2(allReceipts(l).reduce((a, r) => a + r.amount, 0));
  t(RT.moveReceipt(list, "p-master", "p-master", "e1").error === "same" && RT.moveReceipt(list, "p-master", "p-kitchen", "zzz").error === "missing" && RT.moveReceipt(list, "p-master", "p-unknown", "e1").error === "missing", "a move to the same, an unknown project or of an unknown receipt does nothing");
  const m = RT.moveReceipt(list, "p-master", "p-kitchen", "e1");
  t(!m.error && !m.list["p-master"].receipts.some(r => r.id === "e1") && m.list["p-kitchen"].receipts.some(r => r.id === "e1"), "the receipt leaves one project and arrives in the other");
  t(tot(m.list) === tot(list), "moving changes no total across projects");
  const back = { ...m.list, "p-master": { ...m.list["p-master"], receipts: [...m.list["p-master"].receipts, { ...list["p-master"].receipts.find(r => r.id === "e1"), id: "copy" }] } };
  t(RT.moveReceipt(back, "p-master", "p-kitchen", "copy").error === "duplicate", "a receipt the target already has is refused (same receipt number)");
  const b = RT.applyBatch(list, { b1: "p-fire", b2: "p-pantry", b3: "p-pantry" });
  t(b.added === 2 && b.skipped === 1, "batch: the receipt already in the bench project is skipped (same receipt number)");
  t(RT.applyBatch(b.list, { b1: "p-fire", b2: "p-pantry" }).added === 0, "batch saved twice adds nothing");
  t(RT.applyBatch(list, { b1: "", b2: "p-other" }).added === 0, "an empty choice or a project outside the list adds nothing");
}

// ---------- 4. P24, P25, P27 ----------
{
  const list = fresh();
  const f = RT.findPurchases(list, "202536721");
  t(f.length === 2 && f.every(x => x.score >= 10) && f.map(x => x.receipt.id).sort().join() === "e1,e4", "a product code finds every receipt it was on");
  t(RT.findPurchases(list, "slate grey")[0].receipt.id === "e2" && RT.findPurchases(list, "").length === 0 && RT.findPurchases(list, "zzzz").length === 0, "text search; empty or unknown finds nothing");
  const src = read("components/ClientDecisions.tsx");
  for (const s of ["const history=prev&&prev.answer.trim()&&prev.answer.trim()!==d.answer.trim()?[...(prev.history||[]),{answer:prev.answer,date:prev.date}]:(prev?.history||d.history);",
    "const next={...d,question:d.question.trim(),answer:d.answer.trim(),date:d.answer.trim()?(prev&&prev.answer.trim()===d.answer.trim()?prev.date:today()):\"\",history};"]) t(src.includes(s), "the current decisions screen still has the rule the copy follows");
  const d0 = list["p-master"].decisions;
  const d1 = RT.saveDecision(d0, { ...d0[2], answer: "Charcoal" }, "2026-12-11");
  const g = d1.find(x => x.id === "d3");
  t(g.answer === "Charcoal" && g.date === "2026-12-11" && g.history.at(-1).answer === "Warm grey" && g.history.at(-1).date === "2026-12-02", "a changed answer keeps the old one in the history with its date");
  t(RT.saveDecision(d0, { ...d0[2], answer: " Warm grey " }, "2026-12-11").find(x => x.id === "d3").date === "2026-12-02", "the same answer keeps its date");
  t(RT.saveDecision(d0, { id: "x", question: "  Trim colour ", answer: "", date: "" }, "2026-12-11").at(-1).question === "Trim colour" && RT.saveDecision(d0, { id: "x", question: "q", answer: "", date: "" }, "2026-12-11").at(-1).date === "", "a new question without an answer waits");
  t(JSON.stringify(RT.NEAR_STORES) === JSON.stringify(SL.STORES) && RT.storeHref("Menards", "722 Linden St") === SL.storeHref("Menards", "722 Linden St"), "nearest stores: the current list and map search");
}

// ---------- 5. P19: voice log ----------
{
  const list = fresh(), [h, p, r] = RT.VOICE_SAMPLE.actions;
  t(!RT.voiceDuplicate(list, h) && RT.voiceDuplicate(list, p) && !RT.voiceDuplicate(list, r), "the sample payment (6,200 on Dec 5) is recognised as a duplicate; the others are new");
  const v = RT.applyVoice(list, [h, r]);
  t(RT.voiceDuplicate(v, h) && RT.voiceDuplicate(v, r), "once added, the same hours and receipt are duplicates");
  t(ST.statementTotals(v["p-kitchen"]).receipts === r2(982.4 + 42.8) && ST.crewSummary(v["p-master"]).rows.find(x => x.id === "w-mark").hours === 9, "added entries count in the application's totals (receipts, crew hours)");
  t(JSON.stringify(RT.applyVoice(list, [{ ...p, projectId: "p-other" }])) === JSON.stringify(list), "an entry for a project outside the list is ignored");
}

// ---------- 6. P04: receipts from e-mail ----------
{
  const list = fresh(), st = RT.mailedStatus(list);
  t(st.find(m => m.id === "m2").inProject === "p-master" && st.find(m => m.id === "m1").inProject === "" && RT.mailTarget(list, "Brooks kitchen") === "p-kitchen", "a mailed receipt already in a project is shown as such; a new one goes by Job Name");
  const a = RT.applyMailed(list);
  t(a.added === 1 && a.list["p-kitchen"].receipts.some(r => r.receiptNo === "HD-1207-5520" && r.src === "mail") && RT.applyMailed(a.list).added === 0, "mail adds the new receipt once");
  const hd = RT.previewImport([["Date", "Transaction ID", "Job Name", "Pre-Tax Amount", "Sales Tax"], ["12/08/2026", "HD-1207-5520", "Brooks kitchen", "228.14", "23.35"]], "Home Depot", 0, a.list);
  t(hd.placed[0].dup?.sid === "p-kitchen", "a receipt that came by mail is a duplicate when the store file brings it again");
}

// ---------- 7. P16: sign-off access ----------
{
  SS.signoffStore.reset();
  const own = SD.getOwnerSignoff(PM.DEMO_OWNER_CTX, "p-master"), cli = SD.getClientSignoff(W.DEMO_CLIENT_CTX, "p-master");
  t(own && cli && cli.items.length === 3 && cli.initial.status === "sent", "owner and the project's own client see the sign-off");
  t(SD.getClientSignoff(W.DEMO_CLIENT_CTX, "p-kitchen") === null && SD.getClientSignoff({ role: "client", tenantId: "t-lakeview", clientId: "c-chen" }, "p-master") === null, "another client's project or another client gets nothing");
  t(SD.getClientSignoff({ role: "client", tenantId: "t-other", clientId: "c-reyes" }, "p-master") === null && SD.getClientSignoff({ role: "client", tenantId: "t-lakeview", clientId: "" }, "p-master") === null, "another company or an empty client id gets nothing");
  t(SD.getOwnerSignoff({ role: "owner", tenantId: "t-other" }, "p-master") === null && SD.getOwnerSignoff(W.DEMO_WORKER_CTX, "p-master") === null && SD.getClientSignoff(W.DEMO_WORKER_CTX, "p-master") === null, "another company's owner or a helper gets nothing");
  t(!/amount|contract|payment|\$/i.test(JSON.stringify(cli)), "the client's sign-off carries no money");
  const kit = SD.getOwnerSignoff(PM.DEMO_OWNER_CTX, "p-kitchen");
  t(!SS.signoffStore.sign("p-kitchen", kit.initial, "Daniel", "2026-12-10", 2), "a sign-off that was not sent cannot be signed");
  t(SS.signoffStore.send("p-kitchen", kit.initial) && SS.signoffStore.get("p-kitchen", kit.initial).status === "sent" && !SS.signoffStore.send("p-kitchen", kit.initial), "the owner sends it once");
  t(!SS.signoffStore.sign("p-master", cli.initial, "   ", "2026-12-10", 1), "a name is required");
  t(SS.signoffStore.sign("p-master", cli.initial, " Sofia Reyes ", "2026-12-10", 1) && SS.signoffStore.get("p-master", cli.initial).name === "Sofia Reyes" && SS.signoffStore.get("p-master", cli.initial).open === 1, "signed with the name and the open items at that moment");
  t(!SS.signoffStore.sign("p-master", cli.initial, "Someone else", "2026-12-11", 0), "a signed sign-off cannot be signed again");
  t(!/projects|demo"|demo2"|projectMoney|moneyStore/.test(read("lib/v2/signoffStore.ts")) && !/from "@\/lib\/v2\/(demo|demo2|signoffDemo|projectMoney|moneyStore)"/.test(read("components/v2/client/SignoffClient.tsx").replace(/import type[^\n]*/g, "")), "the client's sign-off screen imports no owner data (the data comes through the server page)");
  t(/clientPortalSignoff\(\)/.test(read("app/v2/client/signoff/page.tsx")) && /getClientSignoff\(DEMO_CLIENT_CTX, portal.projectId\)/.test(read("lib/v2/signoffDemo.ts")) && !/"use client"/.test(read("app/v2/client/signoff/page.tsx")), "the client's sign-off page is a Server Component with the access check");
}

// ---------- 8. the screens compute no money themselves ----------
for (const f of ["app/v2/(owner)/tools/receipts/page.tsx", "app/v2/(owner)/tools/receipts/import/page.tsx", "app/v2/(owner)/tools/receipts/find/page.tsx", "app/v2/(owner)/tools/receipts/voice/page.tsx", "app/v2/(owner)/tools/receipts/mail/page.tsx", "components/v2/owner/ProjectTools.tsx", "components/v2/client/SignoffClient.tsx"]) {
  const src = read(f);
  t(!/findDuplicate|placeRows|statementTotals|\.amount\s*[*+-]/.test(src), "no duplicate rule or money formula in " + f);
}

// ---------- 9. Codex review, PR #17, round 1 ----------
{
  const D = await import("../../lib/v2/demo.ts");
  // a. decision ids: add, add, delete the first, add — nothing is overwritten
  let list = [];
  const q1 = { id: RT.newDecisionId(list), question: "One", answer: "", date: "" }; list = RT.saveDecision(list, q1, "2026-12-11");
  const q2 = { id: RT.newDecisionId(list), question: "Two", answer: "", date: "" }; list = RT.saveDecision(list, q2, "2026-12-11");
  list = list.filter(d => d.id !== q1.id);
  const q3 = { id: RT.newDecisionId(list), question: "Three", answer: "", date: "" }; list = RT.saveDecision(list, q3, "2026-12-11");
  t(list.map(d => d.question).join() === "Two,Three" && new Set(list.map(d => d.id)).size === 2, "add, add, delete, add: the surviving question is not overwritten");
  const many = []; for (let i = 0; i < 200; i++) many.push({ id: RT.newDecisionId(many), question: "q", answer: "", date: "" });
  t(new Set(many.map(d => d.id)).size === 200, "new ids never repeat");
  t(/id: newDecisionId\(list\)/.test(read("components/v2/owner/ProjectTools.tsx")) && !/list\.length \+ 1/.test(read("components/v2/owner/ProjectTools.tsx")), "the decisions screen takes its ids from newDecisionId");
  // b. the project card's expenses follow the money store
  const base = fresh();
  for (const p of D.projects) t(PM.projectExpenses(base[p.id], p.expenses.filter(x => x.category !== "Materials")) === D.spent(p), "card expenses equal the sample at the start: " + p.id);
  const kitchen = D.projects.find(p => p.id === "p-kitchen"), other = kitchen.expenses.filter(x => x.category !== "Materials");
  const mailed = RT.applyMailed(base).list;
  t(PM.projectExpenses(mailed["p-kitchen"], other) === r2(D.spent(kitchen) + 251.49) && PM.projectExpenses(mailed["p-kitchen"], other) === 1873.89, "a mailed receipt raises the kitchen's expenses on the card (1,622.40 → 1,873.89)");
  const moved = RT.moveReceipt(base, "p-master", "p-kitchen", "e1").list;
  t(PM.projectExpenses(moved["p-kitchen"], other) === r2(D.spent(kitchen) + 1844.12), "a moved receipt counts in the project it moved to");
  const pd = read("components/v2/owner/ProjectDetails.tsx");
  t(/exp = projectExpenses\(stm, other\)/.test(pd) && !/spent\(p\)/.test(pd) && /profit = Math\.round\(\(m\.t\.total - exp\) \* 100\) \/ 100/.test(pd), "the card's expenses and profit come from the money store");
  // c. "open as the client" only for the demo client's own project
  t(SD.getOwnerSignoff(PM.DEMO_OWNER_CTX, "p-master").clientPreview === true && SD.getOwnerSignoff(PM.DEMO_OWNER_CTX, "p-kitchen").clientPreview === false && SD.getOwnerSignoff(PM.DEMO_OWNER_CTX, "p-fire").clientPreview === false, "only the portal client's project can be opened as the client");
  t(/v\.clientPreview \? <Link className="qm2-secondary" href="\/v2\/client\/signoff"/.test(read("components/v2/owner/ProjectTools.tsx")), "the owner's link to the client preview depends on clientPreview");
  // d. changing the tax keeps the owner's choices
  const lst = fresh(), tb = await table("Menards");
  let pv = RT.previewImport(tb, "Menards", 10.25, lst);
  const k = pv.placed[0].row.key;
  pv = { ...pv, pick: { ...pv.pick, [k]: "p-master" } };
  t(RT.retaxImport(pv, tb, "Menards", 0, lst).pick[k] === "p-master" && SI.importAmount(RT.retaxImport(pv, tb, "Menards", 0, lst).placed[0].row, 0) === 75.15, "a project chosen by hand stays after the tax changes");
  pv = { ...pv, pick: { ...pv.pick, [k]: "skip" } };
  t(RT.retaxImport(pv, tb, "Menards", 7, lst).pick[k] === "skip", "'Do not add' stays after the tax changes");
  const hdT = await table("Home Depot"); let hp = RT.previewImport(hdT, "Home Depot", 10.25, lst);
  const kitKey = hp.placed.find(p => p.row.receiptNo === "HD-1207-5520").row.key;
  hp = { ...hp, pick: { ...hp.pick, [kitKey]: "p-master" } };
  const withMail = RT.applyMailed(lst).list;     // the receipt arrives by mail meanwhile → it becomes a duplicate
  t(RT.retaxImport(hp, hdT, "Home Depot", 10.25, withMail).pick[kitKey] === "skip", "a receipt that has become a duplicate turns to 'skip'");
  t(/retaxImport\(prev, table, store, v, all\)/.test(read("app/v2/(owner)/tools/receipts/import/page.tsx")), "the import screen recalculates tax with retaxImport");
}

// ---------- 10. Codex review, PR #17, round 2 ----------
{
  const D = await import("../../lib/v2/demo.ts");
  // a. voice hours reach the project's hours and costs
  const base = fresh(), master = D.projects.find(p => p.id === "p-master"), other = master.expenses.filter(x => x.category !== "Materials");
  const [h] = RT.VOICE_SAMPLE.actions;
  const v = RT.applyVoice(base, [h]);
  t(PM.loggedHours(v["p-master"]).hours === 9 && PM.loggedHours(v["p-master"]).rows[0].name === "Mark Nowak" && PM.loggedHours(base["p-master"]).hours === 0, "voice hours are listed with the person's name");
  t(PM.projectExpenses(v["p-master"], other) === r2(D.spent(master) + 9 * 30), "9 voice hours at $30 add $270 to the card's expenses (crewSummary's cost)");
  const pd = read("components/v2/owner/ProjectDetails.tsx");
  t(/p\.hours \+ logged\.hours/.test(pd) && /logged\.rows\.map/.test(pd), "the Labor & Hours row and sheet show the recorded hours");
  // b. every accepted voice entry gets its own id; moving one never removes the other
  const r = RT.VOICE_SAMPLE.actions[2];
  const twice = RT.applyVoice(RT.applyVoice(base, [r]), [r]);
  const ids = twice["p-kitchen"].receipts.filter(x => x.why === "voice log").map(x => x.id);
  t(ids.length === 2 && ids[0] !== ids[1], "the same receipt accepted twice gets two ids");
  const mv = RT.moveReceipt(twice, "p-kitchen", "p-stairs", ids[0]);
  t(!mv.error && mv.list["p-kitchen"].receipts.some(x => x.id === ids[1]) && mv.list["p-stairs"].receipts.some(x => x.id === ids[0]), "moving one of them leaves the other in place");
  // c. moving a helper-paid receipt keeps the reimbursement
  const reimb = l => r2(Object.values(l).reduce((a, s) => a + ST.crewSummary(s).rows.reduce((b, x) => b + x.reimb, 0), 0));
  const m2 = RT.moveReceipt(base, "p-master", "p-shower", "e2");
  t(reimb(base) === 912.4 && reimb(m2.list) === 912.4, "the helper's $912.40 is still to reimburse after the move");
  t(PM.moneySummary(m2.list["p-shower"], "2026-12-10").reimburse.map(x => x.name + x.amount).join() === "Luis Ortega912.4" && PM.moneySummary(m2.list["p-master"], "2026-12-10").reimburse.length === 0, "the reimbursement moves with the receipt");
  t(m2.list["p-shower"].crew.find(c => c.name === "Luis Ortega").rate === 34 && ST.crewSummary(m2.list["p-shower"]).cost === 0, "the helper joins the target crew with his rate and no hours (no cost added)");
  const back = RT.moveReceipt(m2.list, "p-shower", "p-master", "e2");
  t(reimb(back.list) === 912.4 && back.list["p-master"].crew.filter(c => c.name === "Luis Ortega").length === 1, "moving it back does not duplicate the crew member");
  const dupId = { ...base, "p-stairs": { ...base["p-stairs"], receipts: [{ id: "e1", date: "2026-01-01", store: "Other", items: "", amount: 5 }] } };
  const m3 = RT.moveReceipt(dupId, "p-master", "p-stairs", "e1");
  t(m3.list["p-stairs"].receipts.length === 2 && new Set(m3.list["p-stairs"].receipts.map(x => x.id)).size === 2, "a moved receipt gets a new id when the target already uses its id");
  // d. tax field text
  for (const [txt, want] of [["8.5", 8.5], ["8,5", 8.5], ["8.", null], ["", null], ["abc", null], ["25", null], ["0", 0], ["10.25", 10.25], [" 7 ", 7]]) t(RT.taxPct(txt) === want, `tax field "${txt}" → ${want}`);
  const ip = read("app/v2/(owner)/tools/receipts/import/page.tsx");
  t(/value=\{taxText\}/.test(ip) && /const n = taxPct\(e\.target\.value\); if \(n !== null\) retax\(n\);/.test(ip), "the tax field keeps the typed text and changes the rate only for a valid percentage");
}

// ---------- 11. Codex review, PR #17, round 3 ----------
{
  const D = await import("../../lib/v2/demo.ts");
  const base = fresh(), live = PM.liveProjects(base);
  // a. the finance views read the visit's projects; at the start nothing changes
  for (const period of ["week", "month", "year"]) {
    const a0 = D.finance(period), a1 = D.finance(period, live);
    t(a0.rec === a1.rec && a0.exp === a1.exp && a0.profit === a1.profit && a0.margin === a1.margin && JSON.stringify(a0.bars) === JSON.stringify(a1.bars), "finances at the start equal the sample: " + period);
  }
  t(JSON.stringify(D.homeFinance()) === JSON.stringify(D.homeFinance(live)), "home figures at the start equal the sample");
  for (const p of D.projects) { const q = live.find(x => x.id === p.id); t(D.balance(q) === D.balance(p) && D.received(q) === D.received(p) && D.spent(q) === D.spent(p) && q.contract === p.contract, "project figures at the start equal the sample: " + p.id); }
  // b. a mailed receipt, a returned item, voice hours and a payment reach the finance views, to the cent
  const mailed = PM.liveProjects(RT.applyMailed(base).list);
  t(D.finance("month", mailed).exp === r2(D.finance("month").exp + 251.49) && D.finance("month", mailed).exps.some(e => e.id === "m1" && e.date === "2026-12-08"), "the mailed $251.49 receipt is in the month's expenses and transactions");
  const kit = mailed.find(p => p.id === "p-kitchen"), other = D.projects.find(p => p.id === "p-kitchen").expenses.filter(x => x.category !== "Materials");
  t(D.spent(kit) === PM.projectExpenses(RT.applyMailed(base).list["p-kitchen"], other), "the finance view and the project card show the same expenses");
  const hd = RT.previewImport(await table("Home Depot"), "Home Depot", 10.25, base), imp = RT.applyImport(base, hd, 10.25).list;
  t(D.finance("month", PM.liveProjects(imp)).exp === r2(D.finance("month").exp + 251.49 - 48.97), "an imported return lowers expenses (store-file dates read correctly)");
  const voiced = PM.liveProjects(RT.applyVoice(base, [RT.VOICE_SAMPLE.actions[0]]));
  t(D.finance("month", voiced).exps.some(e => e.category === "Labor" && e.vendor === "Mark Nowak" && e.amount === 270), "voice hours appear as a $270 labor expense");
  const paid = { ...base, "p-kitchen": { ...base["p-kitchen"], payments: [...base["p-kitchen"].payments, { id: "x1", date: "2026-12-10", amount: 1000, method: "Zelle" }] } };
  const lp = PM.liveProjects(paid);
  t(D.finance("week", lp).rec === r2(D.finance("week").rec + 1000) && D.balance(lp.find(p => p.id === "p-kitchen")) === r2(D.balance(D.projects.find(p => p.id === "p-kitchen")) - 1000) && D.homeFinance(lp).outstanding === r2(D.homeFinance().outstanding - 1000), "a recorded payment raises income and lowers the balance everywhere");
  const est = PM.liveProjects({ ...base, "p-kitchen": PM.withMatMode(base["p-kitchen"], "receipts") });
  t(est.find(p => p.id === "p-kitchen").contract === 7382.4, "billing materials by receipts changes the contract the finance views use (6,400 + 982.40)");
  const dep = { ...base, "p-stairs": { ...base["p-stairs"], receipts: [{ id: "dp", date: "2026-12-09", store: "U-Haul", items: "Truck deposit", amount: 100, kind: "deposit" }] } };
  t(D.finance("month", PM.liveProjects(dep)).exp === D.finance("month").exp, "a refundable deposit is not an expense (as statementTotals)");
  const src = f => read(f);
  t(/finance\(period, projects\)/.test(src("app/v2/(owner)/finances/page.tsx")) && /liveProjects\(all\)/.test(src("app/v2/(owner)/finances/page.tsx")) && !/\bprojects, spent/.test(src("app/v2/(owner)/finances/page.tsx")), "Payments & Finances reads the visit's projects");
  t(/homeFinance\(liveProjects\(useMoney\(\)\)\)/.test(src("app/v2/(owner)/page.tsx")) && /liveProjects\(all\)/.test(src("app/v2/(owner)/projects/page.tsx")) && /liveProjects\(all\)\.filter\(p => p\.clientId === c\.id\)/.test(src("components/v2/owner/ClientProfile.tsx")), "Home, Projects and the client profile read the visit's projects");
  // c. the client preview keeps the visit (client-side navigation)
  const pt = src("components/v2/owner/ProjectTools.tsx");
  t(/<Link className="qm2-secondary" href="\/v2\/client\/signoff"/.test(pt) && !/<a [^>]*href="\/v2\/client\/signoff"/.test(pt), "'Open as the client' is a client-side link, so the visit's state is kept");
}

// ---------- 12. Codex review, PR #17, round 4 (owner-approved extra round) ----------
{
  const D2 = await import("../../lib/v2/demo2.ts");
  const base = fresh();
  // a. voice hours reach the Team section's hours, accrued pay and what is owed
  for (const w of D2.workers) { const a0 = D2.workerTotals(w.id), a1 = PM.liveWorkerTotals(base, w.id); t(a1.hours === a0.hours && a1.accrued === a0.accrued && a1.owed === a0.owed && a1.week === a0.week && a1.logged.length === 0, "team totals at the start equal the sample: " + w.id); }
  const v = RT.applyVoice(base, [RT.VOICE_SAMPLE.actions[0]]);
  const mark = PM.liveWorkerTotals(v, "w-mark"), luis = PM.liveWorkerTotals(v, "w-luis");
  t(mark.hours === 57 && mark.accrued === 1710 && mark.owed === 1170 && mark.week === r2(D2.workerTotals("w-mark").week + 9), "Mark after 9 voice hours: 57 h, $1,710 accrued, $1,170 to pay");
  t(luis.hours === D2.workerTotals("w-luis").hours && luis.owed === D2.workerTotals("w-luis").owed, "another helper is unchanged");
  t(mark.logged.length === 1 && mark.logged[0].projectId === "p-master", "the recorded entry is listed with its project");
  t(r2(mark.accrued - D2.workerTotals("w-mark").accrued) === r2(ST.crewSummary(v["p-master"]).cost), "the Team figure and the project's labor cost add the same $270");
  const fp = read("app/v2/(owner)/finances/page.tsx");
  t(/liveWorkerTotals\(all, w\.id\)/.test(fp) && !/workerTotals\(w\.id\)/.test(fp), "Payments & Finances › Team uses the visit's hours");
  t(!/projectMoney|moneyStore/.test(read("lib/v2/portalData.ts")), "the helper's own portal is still built on the server, without the owner's visit data");
  // b. a voice receipt is a duplicate wherever it is now
  const r = RT.VOICE_SAMPLE.actions[2];
  const saved = RT.applyVoice(base, [r]), id = saved["p-kitchen"].receipts.find(x => x.why === "voice log").id;
  const moved = RT.moveReceipt(saved, "p-kitchen", "p-master", id).list;
  t(!moved["p-kitchen"].receipts.some(x => x.id === id) && RT.voiceDuplicate(moved, r), "after the receipt was moved to another project, dictating it again is flagged");
  t(!RT.voiceDuplicate(base, r), "a new receipt is not flagged");
  const payElsewhere = { ...RT.VOICE_SAMPLE.actions[1], projectId: "p-kitchen" };
  t(!RT.voiceDuplicate(base, payElsewhere) && RT.voiceDuplicate(base, RT.VOICE_SAMPLE.actions[1]), "payments are still checked in their own project only");
  const hoursElsewhere = { ...RT.VOICE_SAMPLE.actions[0], projectId: "p-kitchen" };
  t(RT.voiceDuplicate(RT.applyVoice(base, [RT.VOICE_SAMPLE.actions[0]]), RT.VOICE_SAMPLE.actions[0]) && !RT.voiceDuplicate(RT.applyVoice(base, [RT.VOICE_SAMPLE.actions[0]]), hoursElsewhere), "hours are still checked in their own project only");
  // c. the signature is visible in every theme
  const sc = read("components/v2/client/SignoffClient.tsx");
  t(!/getComputedStyle/.test(sc) && /g\.strokeStyle = PAD_INK/.test(sc) && /background: PAD_PAPER/.test(sc), "fixed paper and ink: the ink no longer depends on the theme at the moment the pad is set up");
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = h => { const [r0, g0, b0] = hex(h); return 0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0; };
  const ratio = (a0, b0) => { const [x, y] = [lum(a0), lum(b0)].sort((m, k) => k - m); return (x + 0.05) / (y + 0.05); };
  const grab = n => /export const [^;]*/.exec(sc)[0].match(new RegExp(n + ' = "(#[0-9A-Fa-f]{6})"'))[1];
  const paper = grab("PAD_PAPER"), ink = grab("PAD_INK"), hint = grab("PAD_HINT");
  t(ratio(ink, paper) >= 7 && ratio(hint, paper) >= 4.5, `ink ${ratio(ink, paper).toFixed(1)}:1 and hint ${ratio(hint, paper).toFixed(1)}:1 on the pad meet WCAG`);
}

// ---------- 13. Codex review, PR #17, round 5 (owner-approved) + self-check of the money block ----------
{
  // a. voice hours are in Team, not in Transactions (whose filters and search they bypassed)
  const fp = read("app/v2/(owner)/finances/page.tsx");
  const txStart = fp.indexOf('{tab === "transactions" && ('), teamStart = fp.indexOf('{tab === "team" && (');
  const txBlock = fp.slice(txStart, teamStart), teamBlock = fp.slice(teamStart);
  t(txStart > 0 && teamStart > txStart && !/\.logged/.test(txBlock) && /liveWorkerTotals\(all, w\.id\)\.logged\.map/.test(teamBlock), "voice-hour rows render in Team only");
  t(/tx\.length === 0 \? <div className="qm2-empty">/.test(txBlock) && (txBlock.match(/\.map\(/g) || []).length === 1, "Transactions renders only the filtered list");
  // b. purchase search in the four languages
  const base = fresh();
  const add = (sid, items) => ({ ...base, [sid]: { ...base[sid], receipts: [...base[sid].receipts, { id: "x-" + items.length, date: "2026-12-09", store: "Local store", items, amount: 10 }] } });
  let l = add("p-master", "Плитка для підлоги 30×60, клей");
  l = { ...l, "p-kitchen": add("p-kitchen", "Płytki ścienne, fuga")["p-kitchen"] };
  l = { ...l, "p-shower": add("p-shower", "Azulejo cerámico, lechada")["p-shower"] };
  const hit = (q, text) => RT.findPurchases(l, q).some(f => f.receipt.items.startsWith(text));
  t(hit("Плитка", "Плитка") && hit("плитка", "Плитка") && hit("ПЛИТКА", "Плитка") && hit("клей", "Плитка"), "Ukrainian: any case finds the item");
  t(hit("płytki", "Płytki") && hit("ŚCIENNE", "Płytki") && hit("ścienne fuga", "Płytki"), "Polish letters (ł, ś) are kept and found");
  t(hit("cerámico", "Azulejo") && hit("ceramico", "Azulejo") && hit("AZULEJO", "Azulejo"), "Spanish: with or without the accent");
  t(RT.findPurchases(l, "thinset").some(f => f.receipt.id === "e1") && RT.findPurchases(l, "202536721")[0].score >= 10, "English text and product codes still work");
  t(!hit("plytki", "Płytki"), "ł is a letter of its own, not an accented l (as in Polish)");
  t(RT.findPurchases(l, "—  ·  ,").length === 0 && RT.findPurchases(l, "п").length === 0, "punctuation alone or a single letter finds nothing");
  t(RT.fold("Cerámico ŁÓDŹ Плитка") === "ceramico łodz плитка", "fold: lower case, accents removed, ł kept");
  // c. self-check: ids of new records never come from a counter, so they never repeat across projects (React keys)
  const pm = read("components/v2/owner/ProjectMoney.tsx");
  t(/id: "pay-" \+ crypto\.randomUUID\(\)/.test(pm) && !/"new-"/.test(pm), "a recorded payment gets a random id");
  for (const f of ["components/v2/owner/ProjectMoney.tsx", "components/v2/owner/ProjectTools.tsx", "lib/v2/receiptTools.ts", "lib/v2/projectMoney.ts", "lib/v2/moneyStore.ts", "app/v2/(owner)/tools/receipts/import/page.tsx", "app/v2/(owner)/tools/receipts/voice/page.tsx"])
    t(!/length \+ 1\)|-\$\{i\}-|`voice-\$\{/.test(read(f)), "no counter-based ids in " + f);
  // d. self-check: no ASCII-only word matching in the money block
  for (const f of ["lib/v2/receiptTools.ts", "lib/v2/projectMoney.ts", "lib/v2/portalData.ts"]) t(!/\[\^a-z0-9\]/.test(read(f)), "no ASCII-only tokenizing in " + f);
}

console.log(`v2 receipts: ${n} checks passed (store import = application's parser to the cent, duplicates at save time, move, batch, voice, mail, decisions, stores, sign-off access)`);
