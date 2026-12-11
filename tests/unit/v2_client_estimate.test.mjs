// QuoteMaister 2.0 preview — the client's side of an estimate: Good / Better / Best, optional items, final price,
// deposit. What these checks protect: the client gets names and final amounts computed on the server by the app's own
// functions, only for an estimate of their own company and their own client record, and never the contractor's rates,
// multipliers, costs, margin, wages or private notes. Run: npx tsx tests/unit/v2_client_estimate.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const keys = o => Object.keys(o).sort().join();

const D = await import("../../lib/v2/dto.ts");
const P = await import("../../lib/v2/portalData.ts");
const S = await import("../../lib/v2/demoEstimate.ts");
const T = await import("../../lib/tiers.ts");
const E = await import("../../lib/calcEngine.ts");
const Q = await import("../../lib/sharedQuote.ts");            // the current application's own client-quote functions (test only)
const r2 = x => Math.round(x * 100) / 100;

const ctx = P.DEMO_CLIENT_CTX;                                   // tenant t-lakeview, client c-reyes
const mine = S.portalEstimates.find(e => e.clientId === ctx.clientId), theirs = S.portalEstimates.find(e => e.clientId !== ctx.clientId);
t(mine && theirs && mine.docId === theirs.docId && mine.tenantId === theirs.tenantId, "fixture: two clients of one company have an estimate under the same document id");

// ---------- 1. shape: exactly the allow-listed fields, at every level ----------
const data = P.getClientPortalData(ctx), doc = data.docs.find(d => d.id === mine.docId), ch = doc.choice;
for (const d of data.docs) t(keys(d) === [...D.CLIENT_DOC_FIELDS].sort().join(), "client document has exactly the allow-listed fields: " + d.id);
t(ch && keys(ch) === [...D.CLIENT_CHOICE_FIELDS].sort().join(), "choice has exactly the allow-listed fields");
for (const o of ch.options) {
  t(keys(o) === [...D.CLIENT_OPTION_FIELDS].sort().join(), "option has exactly the allow-listed fields: " + o.name);
  for (const l of o.lines) t(keys(l) === [...D.CLIENT_LINE_FIELDS].sort().join() && typeof l.name === "string" && Number.isFinite(l.amount), "line: name and amount only");
  for (const a of o.addOns) t(keys(a) === [...D.CLIENT_ADDON_FIELDS].sort().join() && /^a\d+$/.test(a.id), "add-on: id, name and amount only; the id is not an internal line id");
}
t(keys(ch.range) === [...D.CLIENT_RANGE_FIELDS].sort().join() && !("totals" in ch), "range: low and high only; there is no table of combinations");
t(keys(ch.payTo) === [...D.CLIENT_PAYTO_FIELDS].sort().join(), "payment details: method, name and where to send only");
t(data.docs.filter(d => d.choice).length === 1 && data.docs.filter(d => d.kind !== "estimate").every(d => d.choice === null), "only the estimate that has a choice carries one");

// ---------- 2. nothing internal anywhere in what the client receives ----------
const payload = JSON.stringify(data);
const FORBIDDEN_KEYS = ["laborRate", "materialRate", "finishRate", "suppliesPct", "suppliesFixed", "difficulty", "difficultyMultipliers", "minPrice", "lowMult", "highMult", "mult", "tiers", "quantity", "unit", "taskId", "category", "notes", "note", "internalNote", "optional", "laborOwn", "finishOwn", "locationMultiplier", "includeFinish", "cost", "costs", "margin", "profit", "wage", "wages", "hourly", "rate", "expenses", "hours", "tenantId", "clientId", "workerIds"];
const allKeys = new Set(); JSON.parse(payload, (k, v) => { if (k && !/^\d+$/.test(k)) allKeys.add(k); return v; });
for (const k of FORBIDDEN_KEYS) t(!allKeys.has(k), "client payload has no field named " + k);
t(!payload.includes(mine.internalNote) && !/margin above/i.test(payload), "the contractor's private note is not in the payload");
{
  // internal numbers must not travel as values: quantities and rates of lines priced per unit, the options'
  // material multipliers, the supplies percentage, complexity multipliers; nor internal line ids
  const numbers = new Set(); JSON.parse(JSON.stringify(doc), (k, v) => { if (typeof v === "number") numbers.add(v); return v; });
  const perUnit = mine.items.filter(l => l.quantity !== 1);
  t(perUnit.length >= 2, "fixture has lines priced per unit");
  for (const l of perUnit) for (const [what, v] of [["quantity", l.quantity], ["labor rate", l.laborRate], ["material rate", l.materialRate], ["finish rate", l.finishRate]]) if (v) t(!numbers.has(v), `the estimate sent to the client does not carry the ${what} of "${l.name}" (${v})`);
  for (const v of [1.4, 2, 0.03, 1.25, 0.9, 0.85]) t(!numbers.has(v), "the estimate sent to the client does not carry the internal factor " + v);
  for (const l of mine.items) t(!payload.includes(`"${l.id}"`) && !payload.includes(l.taskId), "client payload does not carry the internal line id " + l.id);
}
t(!payload.includes("Chen") && !payload.includes(String(E.computeCalcLine(theirs.items[0], 1, true).lineTotal)), "another client's estimate (same company, same document id) is not in the payload");

// ---------- 3. the amounts are the app's own functions' results ----------
const opts = { loc: mine.locationMultiplier, includeFinish: mine.includeFinish, depositPct: mine.depositPct };
const optional = mine.items.filter(l => l.optional), idOf = new Map(optional.map((l, k) => [l.id, "a" + (k + 1)]));
const subsets = xs => xs.reduce((acc, x) => [...acc, ...acc.map(s2 => [...s2, x])], [[]]);
t(ch.options.length === 3 && ch.options.map(o => o.name).join() === mine.tiers.names.join() && ch.depositPct === mine.depositPct, "three options with the contractor's names; deposit percentage");
// the application's own snapshot of the same estimate, as its client page receives it
const snapOf = (items, tiers, depositPct) => { const tot = E.computeCalcTotals(items, 1, true); return Q.buildQuoteSnapshot({ client: "", project: "", items, locationMultiplier: 1, includeFinish: true, totals: tot, discount: 0, discountLabel: "", grandTotal: tot.lineTotal, notes: "", depositPct, tiers: tiers || undefined }); };
const snap = snapOf(mine.items, mine.tiers, mine.depositPct);
for (const i of [0, 1, 2]) {
  const own = T.tierSummary(mine.items, mine.tiers, i, opts), o = ch.options[i];
  t(o.total === own.total && o.deposit === own.deposit, `option ${i}: base price and deposit are tierSummary's`);
  t(o.total === snap.tiers[i].totals.total && o.deposit === snap.tiers[i].totals.deposit && Q.acceptedAmounts({ ...snap, chosenTier: i }).total === o.total, `option ${i}: equal to what the current app shows and records for this option`);
  t(JSON.stringify(o.lines) === JSON.stringify(snap.tiers[i].lines.map(l => ({ name: l.name, amount: l.total }))), `option ${i}: lines and prices equal the current app's lines for this option`);
  t(Math.abs(o.lines.reduce((a, l) => a + l.amount, 0) - o.total) < 0.02, `option ${i}: listed lines add up to its price`);
  t(JSON.stringify(o.addOns) === JSON.stringify(optional.filter(l => T.inTier(l, i)).map(l => ({ id: idOf.get(l.id), name: l.name, amount: r2(E.computeCalcLine(l, 1, true).lineTotal) }))) && JSON.stringify(o.addOns.map(a => a.amount)) === JSON.stringify(snap.optional.map(l => l.total)), `option ${i}: every optional item is offered at the price the current app stores for it`);
  t(D.priceOfChoice(ch, i, []).total === o.total && D.priceOfChoice(ch, i, []).deposit === o.deposit, `option ${i} with no extras: exactly the option's price and deposit`);
  for (const chosen of subsets(o.addOns.map(a => a.id))) {
    const p = D.priceOfChoice(ch, i, chosen), add = o.addOns.filter(a => chosen.includes(a.id)).reduce((a, x) => a + x.amount, 0);
    t(p.total === r2(o.total + add) && p.deposit === r2(p.total * ch.depositPct / 100) && p.option === i && p.addOnIds.join() === o.addOns.filter(a => chosen.includes(a.id)).map(a => a.id).join(), `option ${i} + ${chosen.join("+") || "no extras"}: base price plus the chosen optional items; deposit is the percentage of that`);
  }
}
t(!ch.options[0].lines.some(l => /glass door/i.test(l.name)) && ch.options[1].lines.some(l => /glass door/i.test(l.name)) && ch.options[2].lines.some(l => /glass door/i.test(l.name)), "a line limited to Better and Best is not listed under Good");
t(ch.options[0].total < ch.options[1].total && ch.options[1].total < ch.options[2].total, "Good < Better < Best");
t(ch.range.low === ch.options[0].total && ch.range.high === ch.options[2].total && doc.amount === ch.range.low && JSON.stringify(doc.lines) === JSON.stringify(ch.options[0].lines), "range is the lowest and highest base price; the document's fallback amount is the lowest");
// priceOfChoice is the current application's rule for optional items — compared with its own function
{
  for (const [label, items, pct] of [["sample estimate without options", mine.items, 25], ["kitchen floor sample", S.demoEstimateLines(true), 30], ["labor only", S.demoEstimateLines(false), 10], ["no deposit", mine.items, 0]]) {
    const src = { ...mine, items, tiers: null, depositPct: pct }, c = P.toClientEstimateChoice(ctx, src), q = snapOf(items, null, pct);
    t(c.options.length === 1 && c.options[0].name === "" && c.options[0].total === q.totals.total && c.options[0].deposit === q.totals.deposit && c.range.low === c.range.high, `${label}: one unnamed option with the app's total and deposit`);
    t(JSON.stringify(c.options[0].addOns.map(a => a.amount)) === JSON.stringify(q.optional.map(l => l.total)) && JSON.stringify(c.options[0].lines.map(l => l.amount)) === JSON.stringify(q.lines.map(l => l.total)), `${label}: line and optional-item prices equal the app's snapshot`);
    const idx = c.options[0].addOns.map((_, k) => k);
    for (const chosen of subsets(idx)) { const want = Q.quoteWithOptions(q, chosen), got = D.priceOfChoice(c, 0, chosen.map(k => "a" + (k + 1))); assert.ok(got.total === want.total && got.deposit === want.deposit, `${label}: priceOfChoice equals quoteWithOptions for ${chosen.join()}`); n++; }
  }
}
// any number of optional items: all offered, one price each, no table of combinations
{
  const extra = Array.from({ length: 40 }, (_, k) => ({ ...mine.items[6], id: "x" + k, name: "Extra " + (k + 1), quantity: 10 + k, materialRate: 3.33 + k / 7 }));
  for (const tiers of [null, mine.tiers]) {
    const src = { ...mine, tiers, items: [...mine.items, ...extra] }, c = P.toClientEstimateChoice(ctx, src);
    t(c.options.every(o => o.addOns.length === 42) && new Set(c.options[0].addOns.map(a => a.id)).size === 42, `${tiers ? "three options" : "no options"}: all 42 optional items are offered`);
    t(JSON.stringify(c).length < 42 * c.options.length * 80 + 4000, "the payload grows with the number of optional items, not with the number of combinations");
    if (!tiers) {
      const q = snapOf(src.items, null, src.depositPct); let seed = 7;
      for (let r = 0; r < 300; r++) { const chosen = []; for (let k = 0; k < 42; k++) { seed = (seed * 1103515245 + 12345) % 2147483648; if (seed % 3 === 0) chosen.push(k); } const want = Q.quoteWithOptions(q, chosen), got = D.priceOfChoice(c, 0, chosen.map(k => "a" + (k + 1))); assert.ok(got.total === want.total && got.deposit === want.deposit, "42 optional items, random choice " + r); n++; }
      const all = D.priceOfChoice(c, 0, c.options[0].addOns.map(a => a.id)), wantAll = Q.quoteWithOptions(q, [...Array(42).keys()]);
      t(all.total === wantAll.total && all.deposit === wantAll.deposit, "42 optional items, all chosen: equal to the app's function");
    }
  }
}
// defensive behaviour of priceOfChoice
// an optional item limited to some options is offered only there
{
  const lim = { ...mine, items: mine.items.map(l => (l.id === "k8" ? { ...l, tiers: [2] } : l)) }, c = P.toClientEstimateChoice(ctx, lim);
  t(c.options[0].addOns.length === 1 && c.options[1].addOns.length === 1 && c.options[2].addOns.length === 2 && c.options[2].addOns[1].id === "a2", "an optional item limited to Best is offered only under Best, with the same id");
  t(D.priceOfChoice(c, 0, ["a2"]).total === c.options[0].total && D.priceOfChoice(c, 2, ["a2"]).total > c.options[2].total, "choosing it under another option changes nothing");
}
// an estimate with no optional items keeps the deposit the app stores with it
{
  const none = { ...mine, tiers: null, depositPct: 33, items: mine.items.filter(l => !l.optional) }, c = P.toClientEstimateChoice(ctx, none), q = snapOf(none.items, null, 33);
  t(c.options[0].addOns.length === 0 && D.priceOfChoice(c, 0, []).total === q.totals.total && D.priceOfChoice(c, 0, []).deposit === q.totals.deposit, "no optional items: total and deposit are the app's stored ones");
}
t(D.priceOfChoice(ch, 3, []) === null && D.priceOfChoice(ch, -1, []) === null && D.priceOfChoice(ch, 1.5, []) === null && D.priceOfChoice(ch, NaN, []) === null, "an option that does not exist has no price");
t(D.priceOfChoice(ch, 1, ["a1", "a1", "zz", "k7"]).total === D.priceOfChoice(ch, 1, ["a1"]).total && D.priceOfChoice(ch, 1, ["a2", "a1"]).total === D.priceOfChoice(ch, 1, ["a1", "a2"]).total, "repeated, unknown or internal ids do not count; order does not matter");
t(P.toClientEstimateChoice(ctx, { ...mine, payTo: null }).payTo === null && P.toClientEstimateChoice(ctx, { ...mine, depositPct: 0 }).options.every(o => o.deposit === 0), "no payment details / no deposit when the contractor set none");

// ---------- 4. access: company, client, role ----------
const other = (patch) => P.toClientEstimateChoice({ ...ctx, ...patch }, mine);
t(other({ tenantId: "t-other" }) === null, "another company's session gets nothing (same client id)");
t(other({ clientId: "c-chen" }) === null && other({ clientId: "c-nobody" }) === null, "another client of the same company gets nothing");
t(other({ tenantId: "" }) === null && other({ clientId: "" }) === null, "empty company or client id gets nothing");
t(P.toClientEstimateChoice(P.DEMO_WORKER_CTX, mine) === null && P.toClientEstimateChoice({ role: "worker", tenantId: ctx.tenantId, workerId: ctx.clientId }, mine) === null, "a helper's session gets nothing");
t(P.toClientEstimateChoice(ctx, { ...mine, tenantId: "t-other" }) === null && P.toClientEstimateChoice(ctx, { ...mine, clientId: "c-chen" }) === null, "an estimate of another company or another client is refused whatever its document id");
t(P.toClientEstimateChoice(ctx, theirs) === null, "the other client's estimate under the same document id is refused");
t(D.canClientSeeEstimate(ctx, mine) && !D.canClientSeeEstimate(ctx, theirs) && !D.canClientSeeEstimate({ role: "client", tenantId: "t-other", clientId: "c-reyes" }, mine), "canClientSeeEstimate: company AND client must match");
// the portal as a whole for other sessions
t(P.getClientPortalData({ role: "client", tenantId: "t-other", clientId: ctx.clientId }) === null && P.getClientPortalData({ role: "client", tenantId: ctx.tenantId, clientId: "c-chen" }) === null, "another company / another client: no portal payload at all");
t(P.getClientPortalData(P.DEMO_WORKER_CTX) === null && !JSON.stringify(P.getWorkerPortalData(P.DEMO_WORKER_CTX)).includes("Wall & floor tile"), "a helper's portal has no estimate lines or prices");

// ---------- 5. where the code runs ----------
const dto = read("lib/v2/dto.ts"), pd = read("lib/v2/portalData.ts"), page = read("app/v2/client/doc/page.tsx");
t(!/from\s+"\.\.\/(tiers|calcEngine)"/.test(dto.replace(/import type [^;]+;/g, "")) && /import type \{ CalcItem \} from "\.\.\/calcTypes"/.test(dto), "dto.ts uses the engine's types only; no calculation code is pulled into pages that import it");
t(/import \{ inTier, tierSummary, type Tiers \} from "\.\.\/tiers"/.test(pd) && /import \{ computeCalcLine, computeCalcTotals \} from "\.\.\/calcEngine"/.test(pd), "the server builder uses the app's own functions");
const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of [...walk("app/v2/client"), ...walk("components/v2/client"), ...walk("app/v2/worker"), ...walk("components/v2/worker")].filter(f => /\.tsx?$/.test(f))) {
  const s = read(f), layout = /app\/v2\/(client|worker)\/layout\.tsx$/.test(f);
  t(!/demoEstimate|@\/lib\/(tiers|calcEngine|calcTypes)|\.\.\/(tiers|calcEngine)/.test(s), "portal code does not import the estimate source data or the engine: " + f);
  if (!layout) t(!/portalData/.test(s), "portal client code does not import the server builder: " + f);
}
const code = page.replace(/\/\/.*$/gm, "");
t(!/Math\.|\.reduce\(|toFixed/.test(code) && !/(amount|total|deposit)\s*[*/+-]\s*[\w(]/.test(code.replace(/"[^"]*"/g, '""')), "the client page has no formula of its own");
t(/const sum = ch && picked !== null \? priceOfChoice\(ch, picked, addOns\) : null/.test(page) && /disabled=\{!agree \|\| name\.trim\(\)\.length < 3 \|\| !choiceReady\}/.test(page), "the price shown is priceOfChoice for the choice; approval needs a choice");
t(/useState<number \| null>\(prev\?\.price \? prev\.price\.option : null\)/.test(page), "no option is pre-selected for the client");
// the Documents list: range before the choice, the approved amount after
{
  const C = await import("../../lib/v2/clientDocs.ts");
  const shell = read("components/v2/client/ClientShell.tsx"), list = read("app/v2/client/documents/page.tsx");
  t(/docAmountLabel\(d, approved\[d\.id\], money\)/.test(list) && /approve\(d\.id, \{ name: name\.trim\(\), optionName: opt && many \? opt\.name : "", price: sum \}\)/.test(page), "the list shows docAmountLabel, and approval records the chosen price for this visit");
  t(!/localStorage|sessionStorage|indexedDB|\bfetch\s*\(/.test(shell + read("lib/v2/clientDocs.ts")) && /useState<Record<string, Approval>>\(\{\}\)/.test(shell), "the approval of this visit is kept in memory only");
  const fmt = (x, c) => "$" + (c ? x.toFixed(2) : Math.round(x));
  t(C.docAmountLabel(doc, undefined, fmt) === `$${ch.range.low.toFixed(2)} – $${ch.range.high.toFixed(2)}`, "before approval: range of the options' base prices, to the cent");
  const pr = D.priceOfChoice(ch, 1, ["a1"]);
  t(C.docAmountLabel(doc, { name: "x", optionName: "Better", price: pr }, fmt) === "$" + pr.total.toFixed(2) && pr.total !== ch.options[1].total, "after approval: the approved amount, with the chosen optional items");
  const plainDoc = data.docs.find(d => d.id === "d4");
  t(C.docAmountLabel(plainDoc, undefined, fmt) === "$" + plainDoc.amount && C.docAmountLabel(data.docs.find(d => d.id === "d5"), { name: "x", optionName: "", price: null }, fmt) === "$480", "documents without a choice keep their amount, approved or not");
  const single = { ...doc, choice: P.toClientEstimateChoice(ctx, { ...mine, tiers: null }) };
  t(C.docAmountLabel(single, undefined, fmt) === "$" + Math.round(single.amount), "an estimate without options shows one amount, not a range");
  t(!/\s[*/+]\s|Math\.|reduce\(/.test(read("lib/v2/clientDocs.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")), "the label helper calculates nothing");
}

// ---------- 9. an optional item never duplicates a work the chosen option already includes ----------
{
  const clone = (items, tiers = mine.tiers) => ({ ...mine, items, tiers });
  const opt = (id, name, extra = {}) => ({ ...mine.items.find(l => l.optional), id, taskId: "t-" + id, name, ...extra });
  const baseName = mine.items.find(l => !l.optional && !l.tiers).name;              // in every option
  const limited = mine.items.find(l => !l.optional && l.tiers);                     // base line only in some options
  const names = o => o.addOns.map(a => a.name);
  t(P.workKey("  Wall &  FLOOR tile! ") === P.workKey("wall & floor tile") && P.workKey("Wall tile") !== P.workKey("Floor tile"), "work identity ignores case, spacing and punctuation only");
  // a. same work as a base line in every option -> offered in none
  let c = P.toClientEstimateChoice(ctx, clone([...mine.items, opt("x1", "  " + baseName.toUpperCase() + "!! ")]));
  for (const o of c.options) t(!names(o).some(n => P.workKey(n) === P.workKey(baseName)), "an optional copy of an included work is not offered: " + o.name);
  // b. same work as a base line that only some options include -> offered only where the option lacks it
  c = P.toClientEstimateChoice(ctx, clone([...mine.items, opt("x2", limited.name)]));
  c.options.forEach((o, i) => t(names(o).includes(limited.name) === !limited.tiers.includes(i), "a work included in an option is offered as an extra only in the options without it: " + o.name));
  // c. the same optional work listed twice -> offered once per option, at the first listing's price
  const twice = [...mine.items, opt("y1", "Towel warmer", { laborRate: 100 }), opt("y2", "towel  WARMER", { laborRate: 300 })];
  c = P.toClientEstimateChoice(ctx, clone(twice));
  for (const o of c.options) {
    const tw = o.addOns.filter(a => P.workKey(a.name) === "towel warmer");
    t(tw.length === 1 && tw[0].amount === r2(E.computeCalcLine(twice.at(-2), mine.locationMultiplier, mine.includeFinish).lineTotal), "the same optional work is offered once, at its own price: " + o.name);
  }
  // d. if the first listing is limited to some options, the second listing is offered in the others
  const split = [...mine.items, opt("z1", "Grab bar", { tiers: [2] }), opt("z2", "grab bar")];
  c = P.toClientEstimateChoice(ctx, clone(split));
  const zIds = c.options.map(o => o.addOns.filter(a => P.workKey(a.name) === "grab bar").map(a => a.id));
  t(zIds.every(ids => ids.length === 1) && zIds[2][0] !== zIds[0][0] && zIds[0][0] === zIds[1][0], "a work limited to one option and listed again for the others is still offered once in every option");
  // e. without Good / Better / Best: the same rule
  c = P.toClientEstimateChoice(ctx, clone([...mine.items.map(l => ({ ...l, tiers: undefined })), opt("w1", baseName.toLowerCase())], null));
  t(c.options.length === 1 && !names(c.options[0]).some(n => P.workKey(n) === P.workKey(baseName)), "without options, an optional copy of an included work is not offered either");
  // f. a hidden duplicate cannot be added by id; offered extras keep their prices
  c = P.toClientEstimateChoice(ctx, clone([...mine.items, opt("x1", baseName)]));
  const allIds = c.options.flatMap(o => o.addOns.map(a => a.id));
  const hid = "a" + (mine.items.filter(l => l.optional).length + 1);
  t(!allIds.includes(hid), "the duplicate has no id in any option");
  for (let i = 0; i < c.options.length; i++) {
    const p0 = D.priceOfChoice(c, i, []), p1 = D.priceOfChoice(c, i, [hid]);
    t(p1.total === p0.total && p1.addOnIds.length === 0, "choosing the hidden duplicate's id adds nothing: " + c.options[i].name);
  }
  const ref = P.toClientEstimateChoice(ctx, mine);
  c.options.forEach((o, i) => t(JSON.stringify(o.addOns) === JSON.stringify(ref.options[i].addOns) && o.total === ref.options[i].total, "the other extras, their prices and the option totals are unchanged: " + o.name));
}

console.log(`v2 client estimate: ${n} checks passed (allow-listed fields, nothing internal, engine amounts, company / client / role access)`);
