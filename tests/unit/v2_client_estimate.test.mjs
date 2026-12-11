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
for (const [k, v] of Object.entries(ch.totals)) t(keys(v) === [...D.CLIENT_TOTAL_FIELDS].sort().join() && /^\d\|(a\d+(,a\d+)*)?$/.test(k), "total entry: total and deposit only — " + k);
t(keys(ch.payTo) === [...D.CLIENT_PAYTO_FIELDS].sort().join(), "payment details: method, name and where to send only");
t(data.docs.filter(d => d.choice).length === 1 && data.docs.filter(d => d.kind !== "estimate").every(d => d.choice === null), "only the estimate that has a choice carries one");

// ---------- 2. nothing internal anywhere in what the client receives ----------
const payload = JSON.stringify(data);
const FORBIDDEN_KEYS = ["laborRate", "materialRate", "finishRate", "suppliesPct", "suppliesFixed", "difficulty", "difficultyMultipliers", "minPrice", "lowMult", "highMult", "mult", "tiers", "quantity", "unit", "taskId", "category", "notes", "note", "internalNote", "optional", "laborOwn", "finishOwn", "locationMultiplier", "includeFinish", "cost", "costs", "margin", "profit", "wage", "wages", "hourly", "rate", "expenses", "hours", "tenantId", "clientId", "workerIds"];
const allKeys = new Set(); JSON.parse(payload, (k, v) => { if (k && !/^\d+$/.test(k) && !/^\d\|/.test(k)) allKeys.add(k); return v; });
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
t(ch.options.length === 3 && ch.options.map(o => o.name).join() === mine.tiers.names.join() && ch.depositPct === mine.depositPct, "three options with the contractor's names; deposit percentage");
t(Object.keys(ch.totals).length === 3 * 2 ** optional.length, "a price for every option × every set of optional items");
for (const i of [0, 1, 2]) {
  const own = T.tierSummary(mine.items, mine.tiers, i, opts);
  t(JSON.stringify(ch.options[i].lines) === JSON.stringify(own.items.filter(l => !l.optional).map(l => ({ name: l.name, amount: r2(E.computeCalcLine(l, 1, true).lineTotal) }))), `option ${i}: lines and prices are the option's own, from the engine`);
  t(Math.abs(ch.options[i].lines.reduce((a, l) => a + l.amount, 0) - ch.totals[D.choiceKey(i, [])].total) < 0.02, `option ${i}: listed lines add up to its total`);
  for (const mask of [0, 1, 2, 3]) {
    const chosen = optional.filter((_, k) => mask & (1 << k)).map(l => l.id);
    const want = T.tierSummary(mine.items.map(l => (chosen.includes(l.id) ? { ...l, optional: false } : l)), mine.tiers, i, opts);
    const got = ch.totals[D.choiceKey(i, chosen.map(id => idOf.get(id)))];
    t(got.total === want.total && got.deposit === want.deposit && got.deposit === r2(got.total * mine.depositPct / 100), `option ${i}, add-ons ${chosen.join("+") || "none"}: total and deposit equal tierSummary`);
  }
  const withAll = ch.totals[D.choiceKey(i, ["a1", "a2"])].total, none = ch.totals[D.choiceKey(i, [])].total;
  t(Math.abs(withAll - none - ch.options[i].addOns.reduce((a, x) => a + x.amount, 0)) < 0.02, `option ${i}: the add-on prices shown explain the difference in the total`);
}
t(!ch.options[0].lines.some(l => /glass door/i.test(l.name)) && ch.options[1].lines.some(l => /glass door/i.test(l.name)) && ch.options[2].lines.some(l => /glass door/i.test(l.name)), "a line limited to Better and Best is not listed under Good");
t(ch.totals[D.choiceKey(0, [])].total < ch.totals[D.choiceKey(1, [])].total && ch.totals[D.choiceKey(1, [])].total < ch.totals[D.choiceKey(2, [])].total, "Good < Better < Best");
t(doc.amount === ch.totals[D.choiceKey(0, [])].total && JSON.stringify(doc.lines) === JSON.stringify(ch.options[0].lines), "the document's headline amount and lines are those of the first option");
t(D.choiceKey(1, ["a2", "a1"]) === D.choiceKey(1, ["a1", "a2"]) && D.choiceKey(1, ["a1", "a1"]) === D.choiceKey(1, ["a1"]) && D.choiceKey(0, []) === "0|", "choice keys do not depend on order or repeats");
// an estimate without options: one unnamed option, tier limits ignored
{
  const plain = { ...mine, tiers: null }, c = P.toClientEstimateChoice(ctx, plain);
  const want = T.tierSummary(mine.items.map(l => ({ ...l, tiers: undefined })), { enabled: false, names: ["", "", ""], mult: [1, 1, 1] }, 0, opts);
  t(c.options.length === 1 && c.options[0].name === "" && c.totals[D.choiceKey(0, [])].total === want.total && c.options[0].lines.length === mine.items.filter(l => !l.optional).length, "no options: a single option with every non-optional line");
  t(Object.keys(c.totals).length === 2 ** optional.length, "no options: one price per set of optional items");
}
// more optional items than can be offered: only the first MAX_ADDONS are selectable, and nothing is priced for the rest
{
  const many = { ...mine, tiers: null, items: [...mine.items, ...[1, 2, 3, 4].map(k => ({ ...mine.items[6], id: "x" + k, name: "Extra " + k }))] };
  const c = P.toClientEstimateChoice(ctx, many);
  t(c.options[0].addOns.length === D.MAX_ADDONS && Object.keys(c.totals).length === 2 ** D.MAX_ADDONS, "at most MAX_ADDONS optional items are offered");
}
t(P.toClientEstimateChoice(ctx, { ...mine, payTo: null }).payTo === null && P.toClientEstimateChoice(ctx, { ...mine, depositPct: 0 }).totals["0|"].deposit === 0, "no payment details / no deposit when the contractor set none");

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
t(/import \{ tierSummary, type Tiers \} from "\.\.\/tiers"/.test(pd) && /import \{ computeCalcLine \} from "\.\.\/calcEngine"/.test(pd), "the server builder uses the app's own functions");
const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
for (const f of [...walk("app/v2/client"), ...walk("components/v2/client"), ...walk("app/v2/worker"), ...walk("components/v2/worker")].filter(f => /\.tsx?$/.test(f))) {
  const s = read(f), layout = /app\/v2\/(client|worker)\/layout\.tsx$/.test(f);
  t(!/demoEstimate|@\/lib\/(tiers|calcEngine|calcTypes)|\.\.\/(tiers|calcEngine)/.test(s), "portal code does not import the estimate source data or the engine: " + f);
  if (!layout) t(!/portalData/.test(s), "portal client code does not import the server builder: " + f);
}
const code = page.replace(/\/\/.*$/gm, "");
t(!/Math\.|\.reduce\(|toFixed/.test(code) && !/(amount|total|deposit)\s*[*/+-]\s*[\w(]/.test(code.replace(/"[^"]*"/g, '""')), "the client page does no arithmetic: amounts are looked up");
t(/ch\.totals\[choiceKey\(picked, chosenAddOns\)\]/.test(page) && /disabled=\{!agree \|\| name\.trim\(\)\.length < 3 \|\| !choiceReady\}/.test(page), "the price shown is the server's entry for the choice; approval needs a choice");
t(/useState<number \| null>\(null\)/.test(page), "no option is pre-selected for the client");
t(!/localStorage|sessionStorage|\bfetch\s*\(/.test(page), "the client page stores and sends nothing");

console.log(`v2 client estimate: ${n} checks passed (allow-listed fields, nothing internal, engine amounts, company / client / role access)`);
