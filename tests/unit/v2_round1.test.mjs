// tsx tests/unit/v2_round1.test.mjs — QuoteMaister 2.0 preview, review round 1:
// portal data isolation (DTOs + access checks), photo URL lifecycle, pricing engine, CSV import, colour contrast.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const read = f => fs.readFileSync(path.join(root, f), "utf8");

// ---------- 1. Worker / Client portals receive DTOs only ----------
const D = await import("../../lib/v2/dto.ts");
const P = await import("../../lib/v2/portalData.ts");
const demo = await import("../../lib/v2/demo.ts");
const keys = o => Object.keys(o).sort().join();
const W = P.getWorkerPortalData(P.DEMO_WORKER_CTX), C = P.getClientPortalData(P.DEMO_CLIENT_CTX);
t(W && W.jobs.length > 0 && C && C.project, "portal payloads are built");
for (const j of W.jobs) t(keys(j) === [...D.WORKER_PROJECT_FIELDS].sort().join(), "worker project has exactly the allow-listed fields: " + j.id);
t(keys(C.project) === [...D.CLIENT_PROJECT_FIELDS].sort().join(), "client project has exactly the allow-listed fields");
for (const x of C.project.payments) t(keys(x) === [...D.CLIENT_PAYMENT_FIELDS].sort().join(), "client payment has exactly the allow-listed fields");
const FORBIDDEN_WORKER = /"(contract|contractTotal|payments|expenses|balance|paidToDate|profit|margin|rate|clientId|workerIds|tenantId|email)"\s*:/;
t(!FORBIDDEN_WORKER.test(JSON.stringify(W)), "worker payload has no contract / payments / expenses / profit / rate / client ids");
const wj = JSON.stringify(W);
for (const p of demo.projects) {
  t(!wj.includes(`"${p.contract}"`) && !new RegExp(`[:,\\[]${p.contract}[,}\\]]`).test(wj), "no contract amount in the worker payload: " + p.id);
  for (const pay of p.payments) t(!wj.includes(pay.note) || pay.note === "", "no payment note in the worker payload: " + pay.id);
  for (const e of p.expenses) t(!new RegExp(`[:,\\[]${String(e.amount).replace(".", "\\.")}[,}\\]]`).test(wj), "no expense amount in the worker payload: " + e.id);
}
for (const c of demo.clients) t(!wj.includes(c.phone) && !wj.includes(c.email) && !wj.includes(c.notes || "\u0000"), "no client contact or notes in the worker payload: " + c.id);
t(!/"(expenses|hours|workerIds|tenantId|clientId|rate|profit|margin|cost|note|notes)"\s*:/.test(JSON.stringify(C)), "client payload has no costs / hours / wages / internal ids / notes");
const cj = JSON.stringify(C), mine = demo.projects.find(p => p.id === C.project.id);
for (const p of demo.projects.filter(p => p.clientId !== mine.clientId)) t(!cj.includes(p.title) && !cj.includes(p.address), "client payload has nothing from another client's project: " + p.id);
for (const e of mine.expenses) t(!cj.includes(e.vendor) || cj.split(e.vendor).length === 1, "client payload has no expense vendor");
t(C.project.contractTotal === mine.contract && C.project.paidToDate === demo.received(mine) && C.project.balance === demo.balance(mine), "client totals match the source project");
// only assigned, same-tenant projects
t(W.jobs.every(j => demo.projects.find(p => p.id === j.id).workerIds.includes(P.DEMO_WORKER_CTX.workerId)), "worker sees only assigned projects");
t(!W.jobs.some(j => j.id === "p-shower"), "a project the worker is not assigned to is absent");

// Codex finding (PR #2): the access check covers the WHOLE worker payload, not only jobs
t(P.getWorkerPortalData({ role: "worker", tenantId: "t-other", workerId: P.DEMO_WORKER_CTX.workerId }) === null, "an existing worker id under another tenant gets nothing at all");
t(P.getWorkerPortalData({ role: "worker", tenantId: "", workerId: P.DEMO_WORKER_CTX.workerId }) === null && P.getWorkerPortalData({ role: "worker", tenantId: demo.DEMO_TENANT, workerId: "w-nobody" }) === null, "empty tenant / unknown worker get nothing");
{
  const luis = P.getWorkerPortalData({ role: "worker", tenantId: demo.DEMO_TENANT, workerId: "w-luis" }), d2x = await import("../../lib/v2/demo2.ts");
  t(luis && luis.me.id === "w-luis", "another worker of the same tenant gets his own payload");
  t(luis.receipts.length === 0 && luis.activity.length === 0 && luis.activeShift === null, "he does not get Mark's receipts, activity or running shift");
  const mine = d2x.shifts.filter(x => x.workerId === "w-luis");
  t(luis.shifts.length === mine.length && luis.shifts.map(x => x.id).join() === mine.map(x => x.id).join(), "only his own shifts");
  const lj = JSON.stringify(luis);
  for (const r of d2x.workerReceipts) t(!lj.includes(r.vendor + '"') || luis.receipts.some(x => x.id === r.id), "no receipt of another worker: " + r.id);
  for (const a of d2x.workerActivity) t(!lj.includes(a.detail), "no activity of another worker: " + a.id);
  t(W.receipts.length === d2x.workerReceipts.filter(r => r.workerId === W.me.id).length && W.activity.length > 0 && W.activeShift !== null, "the owner of those records still gets them");
  t(d2x.workerReceipts.every(r => r.workerId) && d2x.workerActivity.every(a => a.workerId) && !!d2x.activeShift.workerId && d2x.workers.every(w => w.tenantId), "every worker record carries its owner");
}

// access checks (pure functions — the same checks move to the server with real data)
const src = { ...demo.projects[0] };
const wctx = { role: "worker", tenantId: src.tenantId, workerId: src.workerIds[0] }, cctx = { role: "client", tenantId: src.tenantId, clientId: src.clientId };
t(D.toWorkerProject(wctx, src) !== null && D.toClientProject(cctx, src) !== null, "the right worker and client get the project");
t(D.toWorkerProject({ ...wctx, tenantId: "t-other" }, src) === null, "another tenant's worker is refused");
t(D.toWorkerProject({ ...wctx, workerId: "w-nobody" }, src) === null, "an unassigned worker is refused");
t(D.toWorkerProject({ ...wctx, workerId: "" }, src) === null && D.toWorkerProject({ ...wctx, tenantId: "" }, { ...src, tenantId: "" }) === null, "empty ids never match");
t(D.toWorkerProject(cctx, src) === null && D.toClientProject(wctx, src) === null, "roles cannot be swapped");
t(D.toClientProject({ ...cctx, clientId: "c-other" }, src) === null && D.toClientProject({ ...cctx, tenantId: "t-other" }, src) === null, "another client / tenant is refused");
t(P.getWorkerPortalData(P.DEMO_CLIENT_CTX) === null && P.getClientPortalData(P.DEMO_WORKER_CTX) === null, "a portal refuses the wrong kind of session");
t(P.getClientPortalData({ role: "client", tenantId: demo.DEMO_TENANT, clientId: "c-brooks" }) === null, "a client cannot open another client's portal project");
const extra = D.toWorkerProject(wctx, { ...src, secret: "x", contract: 999999 });
t(!("secret" in extra) && !("contract" in extra), "unknown source fields never pass through the mapper");

// Worker / Client code never imports the owner data modules; only the two server layouts import portalData
const portalFiles = [...walk(path.join(root, "app/v2/worker")), ...walk(path.join(root, "app/v2/client")), ...walk(path.join(root, "components/v2/worker")), ...walk(path.join(root, "components/v2/client"))].filter(f => /\.tsx?$/.test(f));
for (const f of portalFiles) {
  const s = fs.readFileSync(f, "utf8"), rel = path.relative(root, f);
  t(!/lib\/v2\/demo2?["']/.test(s), "no owner demo data import in " + rel);
  const isLayout = /app\/v2\/(worker|client)\/layout\.tsx$/.test(rel);
  t(isLayout ? !/^["']use client["']/.test(s.trim()) && /portalData/.test(s) : !/portalData/.test(s), (isLayout ? "server layout builds the DTO: " : "client code does not import the builder: ") + rel);
}
for (const f of ["components/v2/Shell.tsx", "components/v2/ui.tsx", "components/v2/usePhotoUrls.ts", "lib/v2/labels.ts", "lib/v2/format.ts", "lib/v2/dto.ts", "lib/v2/i18n.ts"]) t(!/from\s+["'][^"']*\/demo2?["']/.test(read(f)), "shared module does not pull in owner data: " + f);
// public demo: a fully fictional company
const allV2 = ["app/v2", "components/v2", "lib/v2", "demo-site"].flatMap(d => walk(path.join(root, d))).filter(f => /\.(tsx?|css|md|mjs|json)$/.test(f) && !/node_modules|\/out\/|\/\.next\//.test(f));
for (const f of allV2) t(!/K&V|Koiat|Vasyl|kvhouse/i.test(fs.readFileSync(f, "utf8")), "no real company or owner name in " + path.relative(root, f));
const d2 = await import("../../lib/v2/demo2.ts");
t(/^\+1\d{3}55501\d\d$/.test(d2.portal.company.phone) && /@example\.com$/.test(d2.portal.company.email), "demo company uses a 555-01xx number and example.com");
for (const c of demo.clients) t(/^\+1\d{3}55501\d\d$/.test(c.phone) && /@example\.com$/.test(c.email), "demo client contacts are fictional: " + c.id);

// ---------- 2. Photo object URLs ----------
const { PhotoUrlStore } = await import("../../lib/v2/photoUrls.ts");
const mk = () => { const live = new Set(), revoked = []; let i = 0; return { live, revoked, api: { create: () => { const u = "blob:" + ++i; live.add(u); return u; }, revoke: u => { revoked.push(u); live.delete(u); } } }; };
{
  const h = mk(), s = new PhotoUrlStore(h.api, 5), f = name => ({ name });
  t(s.add([f("a"), f("b")]) === 2 && s.size === 2 && h.live.size === 2, "first group added");
  const first = s.list().map(x => x.url);
  t(s.add([f("c")]) === 1 && h.revoked.length === 0, "adding a second group revokes nothing");
  t(first.every(u => h.live.has(u)) && s.list().slice(0, 2).map(x => x.url).join() === first.join(), "earlier previews stay valid and keep their order");
  const id = s.list()[1].id, url = s.list()[1].url;
  t(s.remove(id) && h.revoked.join() === url && s.size === 2 && !h.live.has(url), "removing one photo revokes exactly its URL");
  t(s.remove(id) === false && s.remove("nope") === false && h.revoked.length === 1, "removing twice / unknown id does nothing");
  t(s.add([f("d"), f("e"), f("f"), f("g")]) === 3 && s.size === 5, "the limit is respected");
  t(new Set(s.list().map(x => x.id)).size === 5, "ids are unique after remove + add");
  s.clear();
  t(s.size === 0 && h.live.size === 0 && h.revoked.length === 6 && new Set(h.revoked).size === 6, "clear revokes every URL exactly once");
  t(s.add([f("h")]) === 1 && h.live.size === 1, "the store works again after clear");
  s.dispose();
  t(h.live.size === 0 && s.add([f("late")]) === 0 && h.live.size === 0, "after the screen closes nothing leaks and late files are ignored");
  s.dispose(); t(new Set(h.revoked).size === h.revoked.length, "no URL is revoked twice");
}
for (const f of ["app/v2/(owner)/estimates/new/page.tsx", "app/v2/worker/receipts/page.tsx"]) t(!/createObjectURL|revokeObjectURL/.test(read(f)) && /usePhotoUrls/.test(read(f)), "page uses the shared photo store: " + f);

// ---------- 3. Pricing engine ----------
const X = await import("../../lib/v2/pricing.ts");
const sumParts = b => b.labor + b.materials + b.equipment + b.overhead + b.profit + b.travel + b.minimumAdj;
const co = X.defaultCompany;
for (const c of X.categories) for (const q of [c.qty, 1, 0.5, 7.33, 1234.567]) {
  const r = X.quote(c, q, "company", co, { zip: "60302", state: "IL" });
  assert.ok(r.ok, "valid input prices"); const b = r.price;
  assert.equal(sumParts(b), b.total, `parts add up to the total exactly: ${c.id} × ${q}`);
  assert.ok(Object.values(b).every(v => Number.isFinite(v)) && [b.labor, b.materials, b.equipment, b.overhead, b.profit, b.travel, b.minimumAdj, b.total].every(v => Number.isInteger(v) && v >= 0), "integer cents, never negative");
  n += 2;
}
const tile = X.categories.find(c => c.id === "tile");
{
  const b = X.companyPrice(tile, 120, co);
  // 120 sq ft × 0.15 h = 18 h × $85 = $1530; materials 120 × 4.2 × 1.15 = $579.60; equipment $84
  t(b.labor === 153000 && b.materials === 57960 && b.equipment === 8400 && b.directCost === 219360 && b.laborHours === 18, "labor norm × hourly rate; markup on materials only");
  t(b.overhead === 21936, "overhead is a share of direct cost");
  const cost = b.directCost + b.overhead;                                    // 241296
  t(b.profit === Math.round(cost / 0.8) - cost && Math.abs(b.profit / (cost + b.profit) - 0.2) < 1e-4, "margin is a share of the price, not a markup on cost");
  t(b.travel === 4500 && b.minimumAdj === 0 && b.total === cost + b.profit + 4500, "travel is added after margin");
  const small = X.companyPrice(X.categories.find(c => c.id === "handy"), 0.5, co);
  t(small.minimumAdj > 0 && small.total === 25000, "minimum service charge lifts a small job to exactly the minimum");
  const adj = X.companyPrice(tile, 120, { ...co, laborAdj: 10 });
  t(adj.labor === 168300 && adj.materials === b.materials, "labor adjustment changes labor only");
}
// ---------- 3a. QM2-001: no fabricated market prices ----------
{
  const src = read("lib/v2/pricing.ts"), page = read("app/v2/(owner)/tools/pricing/page.tsx");
  // nothing that could stand in for a market price ships with the engine
  t(X.MARKET_SOURCE === null, "no market price source is connected");
  for (const gone of ["SAMPLE_BOOK", "regionalPrice", "resolveRegion", "PriceBook"]) t(!(gone in X) && !new RegExp("\\b" + gone + "\\b").test(src) && !new RegExp("\\b" + gone + "\\b").test(page), "removed from the engine and the page: " + gone);
  t(!/laborRate|materialIndex|lowFactor|highFactor|overheadPct:\s*\d|marginPct:\s*\d/.test(src), "no regional labor rate, material index, spread factor or built-in overhead / margin");
  t(!("demoIndex" in X) && !/charCodeAt/.test(src) && !/STATES\.(find|map|some)\([^)]*\)\s*[*+]/.test(src), "no number is derived from a state name or code");
  t(!("region" in X.DEMO_COMPANY_LIST) && X.DEMO_COMPANY_LIST.demo === true && /not market prices/.test(X.DEMO_COMPANY_LIST.dataType), "the only price list is the demo company list, and it says so");
  // every category, quantity and place: regional and hybrid give NO amount without a source
  for (const c of X.categories) for (const q of [c.qty, 1, 0.5, 1234.567]) for (const mode of ["regional", "hybrid"]) for (const place of [{}, { zip: "60302", state: "IL" }, { zip: "94105", state: "CA" }, { zip: "00000" }]) {
    const r = X.quote(c, q, mode, co, place);
    assert.ok(r.ok === false && r.unavailable === "no-market-source" && r.mode === mode && r.errors.length === 0, `unavailable: ${c.id} ${mode}`);
    assert.ok(!("price" in r) && !("range" in r) && !("compare" in r) && !/\d{3,}/.test(JSON.stringify(r)), `no amount of any kind in an unavailable result: ${c.id} ${mode}`);
    n += 2;
  }
  t(X.quote(tile, 120, "regional", co, { market: null }).unavailable === "no-market-source" && X.quote(tile, 120, "hybrid", co, { market: undefined }).unavailable === "no-market-source", "an explicit null / undefined source is still no source");
  // a source that is not verified, throws, answers nothing, or answers zero / broken numbers never produces a price
  const mk = (price, extra = {}) => ({ id: "t", name: "Test source", version: "t1", effective: "2026-01-01", verified: true, price: () => price, ...extra });
  const good = { labor: 100000, materials: 50000, equipment: 0, overhead: 15000, profit: 35000, travel: 0, minimumAdj: 0, total: 200000, directCost: 150000, laborHours: 18 };
  const badSources = {
    "not verified": { ...mk({ price: good, range: null }), verified: false }, "verified is a string": { ...mk({ price: good, range: null }), verified: "yes" },
    "throws": mk(null, { price: () => { throw new Error("down"); } }), "answers null": mk(null), "answers undefined": mk(undefined),
    "zero total": mk({ price: { ...good, labor: 0, materials: 0, overhead: 0, profit: 0, total: 0 }, range: null }), "negative part": mk({ price: { ...good, profit: -1, total: 164999 }, range: null }),
    "parts do not add up": mk({ price: { ...good, total: 999999 }, range: null }), "NaN total": mk({ price: { ...good, total: NaN }, range: null }), "fractional cents": mk({ price: { ...good, labor: 100000.5, total: 200000.5 }, range: null }),
    "no price object": mk({ range: { low: 1, high: 2 } }),
  };
  for (const [name, source] of Object.entries(badSources)) for (const mode of ["regional", "hybrid"]) {
    const r = X.quote(tile, 120, mode, co, { market: source });
    t(r.ok === false && (r.unavailable === "no-market-source" || r.unavailable === "no-market-price") && !("price" in r), `no price from a source that is ${name} (${mode})`);
  }
  // the contract for a future verified source: its figure is passed through unchanged and labelled with its name
  const src1 = mk({ price: good, range: { low: 170000, high: 250000 } });
  const r1 = X.quote(tile, 120, "regional", co, { market: src1 }), h1 = X.quote(tile, 120, "hybrid", co, { market: src1 }), c1 = X.quote(tile, 120, "company", co, { market: src1 });
  t(r1.ok && r1.price.total === 200000 && r1.range.low === 170000 && r1.market.name === "Test source" && r1.compare === null, "a verified source's price is passed through and named");
  t(h1.ok && h1.price.total === c1.price.total && h1.compare.regional.total === 200000 && h1.compare.difference === c1.price.total - 200000 && h1.price.total !== Math.round((200000 + c1.price.total) / 2), "hybrid: company price with the source's price beside it, never an average");
  t(c1.ok && c1.market === null && c1.range === null && c1.compare === null && JSON.stringify(c1.price) === JSON.stringify(X.companyPrice(tile, 120, co)), "company mode ignores the market source completely");
  t(X.quote(tile, 120, "regional", co, { market: mk({ price: good, range: { low: 250000, high: 170000 } }) }).range === null, "an inconsistent range from a source is dropped, not shown");
  // company mode is independent of the place
  const places = [{}, { zip: "60302", state: "IL" }, { zip: "94105", state: "CA" }, { zip: "10001", state: "NY" }].map(pl => X.quote(tile, 120, "company", co, pl).price.total);
  t(new Set(places).size === 1 && places[0] === 306120, "the company price does not depend on ZIP or state");
  // manual overrides of the work item's own values
  const ov = X.quote({ ...tile, laborHours: 0.2, materialCost: 5, equipmentCost: 0 }, 100, "company", { ...co, travel: 0, minCharge: 0 });
  t(ov.ok && ov.price.labor === 170000 && ov.price.materials === 57500 && ov.price.equipment === 0 && ov.price.laborHours === 20 && sumParts(ov.price) === ov.price.total, "values typed by hand are used: 0.2 h × 100 × $85; $5 × 100 × 1.15");
  const badItem = patch => { const r = X.quote({ ...tile, ...patch }, 120, "company", co); return r.ok ? [] : r.errors.map(e => e.field + ":" + e.code); };
  t(badItem({ laborHours: NaN }).includes("laborHours:not-a-number") && badItem({ materialCost: -1 }).includes("materialCost:negative") && badItem({ equipmentCost: 1e7 }).includes("equipmentCost:too-large") && badItem({ laborHours: 0, materialCost: 0, equipmentCost: 0 }).length === 0, "hand-typed item values are validated");
  t(X.quote({ ...tile, laborHours: NaN }, 120, "regional", co).errors?.length === 1, "invalid input is reported before availability");
  t(c1.listVersion === X.DEMO_COMPANY_LIST.version && c1.demo === true, "a company quote names the price list and says it is demo data");
  // the screen: explicit message, no fallback number, nothing to add to an estimate
  t(/data-testid="no-market-source"/.test(page) && page.includes('t("No market price source connected")') && page.includes('t("Regional and hybrid prices are shown only from a verified, licensed source. Nothing is estimated in its place.")'), "the screen has an explicit 'no market price source' state");
  t(/\{unavailable \? \(/.test(page) && page.indexOf("{unavailable ? (") < page.indexOf('className="qm2-fin"'), "the unavailable state is rendered instead of the price card");
  t(/className="qm2-primary" disabled=\{!p\}/.test(page), "'Add to Estimate' is disabled when there is no price");
  t(!/sample region|Typical Estimate|Regional \(sample\)/.test(page) && !/localStorage|fetch\s*\(/.test(page + src), "no 'typical' or 'sample regional' wording; nothing is stored or fetched");
  t(page.includes('t("Price History")') && page.includes('t("Company Price List")') && page.includes('t("Reset to the price list values")'), "company price list, price history and manual editing keep their place");
}
// address parsing only fills the header fields
t(X.regionFromAddress("1418 Maple Ave, Oak Park, IL 60302").zip === "60302" && X.regionFromAddress("nowhere").state === undefined, "address parsing still fills city / state / ZIP");
// validation
const bad = (q, patch = {}) => { const r = X.quote(tile, q, "company", { ...co, ...patch }); return r.ok ? [] : r.errors.map(e => e.field + ":" + e.code); };
t(bad(NaN).includes("qty:not-a-number") && bad(0).includes("qty:zero") && bad(-1).includes("qty:negative") && bad(Infinity).includes("qty:not-a-number") && bad(2e6).includes("qty:too-large"), "quantity is validated");
t(bad(1, { margin: 100 }).includes("margin:margin-too-high") && bad(1, { margin: 81 }).includes("margin:margin-too-high") && bad(1, { margin: -1 }).includes("margin:negative") && bad(1, { margin: 80 }).length === 0, "margin is limited (no division by zero)");
t(bad(1, { hourly: -5 }).includes("hourly:negative") && bad(1, { markup: NaN }).includes("markup:not-a-number") && bad(1, { laborAdj: -100 }).includes("laborAdj:below-minus-100") && bad(1, { overhead: 501 }).includes("overhead:too-large") && bad(1, { travel: 1e7 }).includes("travel:too-large"), "company settings are validated");
t(bad(NaN, { margin: 100, hourly: -1 }).length === 3, "all problems are reported together");
t(X.toCents(1.005) === 101 && X.toCents(2.675) === 268 && X.toCents(0.1 + 0.2) === 30 && X.toCents(19.999) === 2000, "money rounds half up to the cent");
t(JSON.stringify(X.companyPrice(tile, 120, co)) === JSON.stringify(X.companyPrice(tile, 120, co)), "same input → same result");
// Codex finding (PR #2): half-cent values must round up even when the double is a hair below .5
t(X.toCents(19.125) === 1913 && X.toCents(10.075) === 1008 && X.toCents(1.005) === 101 && X.toCents(0.145) === 15 && X.toCents(1234567.895) === 123456790, "half cents round up at any magnitude");
t(X.companyPrice(tile, 1.5, { ...co, minCharge: 0 }).labor === 1913, "0.15 h × 1.5 × $85 = $19.125 → 1913 cents");
for (let k = 0; k < 4000; k++) { const c = (k * 7919) % 5_000_000; assert.equal(X.toCents((c * 10 + 5) / 1000), c + 1, "half-up for " + c); assert.equal(X.toCents((c * 10 + 4) / 1000), c, "down for " + c); n += 2; }
t(X.toCents(0) === 0 && X.toCents(0.004) === 0 && X.toCents(0.005) === 1 && X.roundHalfUp(2.5) === 3 && X.roundHalfUp(2.4999999) === 2, "edges");

// ---------- 4. CSV ----------
const V = await import("../../lib/v2/csv.ts");
{
  const p = V.parseCsv('﻿Item,Unit,Qty,Unit Price,Total\r\n"Tile, porcelain 12x24",sq ft,120,$9.00,"$1,080.00"\r\n"Niche ""LED"" light",each,1,160,160\r\n"Two\nlines",job,1,50,50\r\n');
  t(p.header.join("|") === "Item|Unit|Qty|Unit Price|Total" && p.rows.length === 3 && p.issues.length === 0, "BOM, CRLF and quoted fields");
  t(p.rows[0][0] === "Tile, porcelain 12x24" && p.rows[1][0] === 'Niche "LED" light' && p.rows[2][0] === "Two\nlines", "comma, escaped quotes and a line break inside quotes");
  const m = V.suggestMapping(p.header);
  t(m.name === 0 && m.unit === 1 && m.quantity === 2 && m.unitPrice === 3 && m.total === 4, "columns are suggested from the header");
  const pre = V.mapRows(p, m);
  t(pre.valid === 3 && pre.problems.length === 0 && pre.rows[0].total === 1080 && pre.rows[0].unitPrice === 9 && pre.rows[0].row === 2, "rows are mapped and amounts parsed");
}
t(V.parseCsv("a;b;c\n1;2;3\n").delimiter === ";" && V.parseCsv("a\tb\n1\t2\n").delimiter === "\t" && V.parseCsv('"a;b",c\n1,2\n').delimiter === ",", "delimiter is detected outside quotes");
// Blank lines before the header must not decide the delimiter (Codex, PR #2: "\nItem;Qty;Unit Price\nTile;2;10\n" became one column).
for (const [name, text, d] of [
  ["LF + semicolon", "\nItem;Qty;Unit Price\nTile;2;10\n", ";"], ["CRLF + semicolon", "\r\nItem;Qty;Unit Price\r\nTile;2;10\r\n", ";"],
  ["several blank lines + semicolon", "\n\r\n\nItem;Qty;Unit Price\nTile;2;10\n", ";"], ["spaces-only line + semicolon", "   \nItem;Qty;Unit Price\nTile;2;10\n", ";"],
  ["BOM + blank line + semicolon", "\uFEFF\nItem;Qty;Unit Price\nTile;2;10\n", ";"], ["blank line + TAB", "\nItem\tQty\tUnit Price\nTile\t2\t10\n", "\t"],
  ["blank line + comma", "\nItem,Qty,Unit Price\nTile,2,10\n", ","], ["blank line + quoted header with a semicolon inside", '\n"Item;name",Qty,Unit Price\nTile,2,10\n', ","],
]) {
  const p2 = V.parseCsv(text);
  t(p2.delimiter === d && p2.header.length === 3 && p2.rows.length === 1 && p2.rows[0].join("|") === "Tile|2|10", `leading blank line: ${name}`);
  if (p2.header[0] !== "Item") continue;                       // the quoted-header case checks detection only
  const m2 = V.mapRows(p2, V.suggestMapping(p2.header));
  t(m2.rows.length === 1 && m2.rows[0].quantity === 2 && m2.rows[0].unitPrice === 10 && m2.problems.length === 0, `leading blank line: ${name} — the row maps with its quantity`);
}
t(V.detectDelimiter("") === "," && V.detectDelimiter("\n\n") === "," && V.detectDelimiter("  ") === ",", "delimiter detection on empty or blank-only text falls back to a comma");
t(V.parseCsv("a,b\r1,2\r3,4").rows.length === 2 && V.parseCsv("a,b\n1,2").rows.length === 1 && V.parseCsv("a,b\n\n1,2\n\n\n").rows.length === 1, "CR line ends, no final newline, blank lines");
t(V.parseCsv('a,b\n"open,2\n3,4').issues.some(i => i.code === "unterminated-quote"), "an unclosed quote is reported");
t(V.parseCsv("a,b,c\n1,2\n1,2,3,4\n").issues.filter(i => i.code === "column-count").map(i => i.row).join() === "2,3", "rows with a different column count are reported with their row number");
t(V.parseCsv("").issues.some(i => i.code === "empty") && V.parseCsv("﻿ \n").issues.some(i => i.code === "empty") && V.parseCsv(",,\n1,2,3").issues.some(i => i.code === "no-header"), "empty file / no header");
t(V.parseCsv("a,b\n1,�\n").issues.some(i => i.code === "not-utf8"), "wrong encoding is reported");
{
  const big = V.parseCsv("a\n" + "x\n".repeat(30), { ...V.CSV_LIMITS, rows: 10 });
  t(big.truncated && big.issues.some(i => i.code === "too-many-rows") && big.rows.length <= 11, "row limit");
  t(V.parseCsv("a\n" + "y".repeat(50), { ...V.CSV_LIMITS, cell: 10 }).rows[0][0].length === 10, "cell length limit");
  t(V.parseCsv(Array.from({ length: 70 }, (_, i) => "c" + i).join(",") + "\n1\n", V.CSV_LIMITS).header.length === 60, "column limit");
}
t(V.parseAmount("$1,234.50") === 1234.5 && V.parseAmount("1 234,50") === 1234.5 && V.parseAmount("1.234,50") === 1234.5 && V.parseAmount("(120)") === -120 && V.parseAmount("12abc") === null && V.parseAmount("") === null && V.parseAmount("=1+1") === null, "amount parsing");
// Codex finding (PR #2): a decimal comma with three decimals must not become thousands
{
  const num = (raw, f) => { const r = V.parseNumber(raw, f); return r.ok ? r.value : r.code; };
  t(num("0,125", "unknown") === 0.125 && num("0,125", "comma") === 0.125 && num("12,5", "unknown") === 12.5 && num("3.75", "unknown") === 3.75, "unambiguous decimals");
  t(num("1,125", "unknown") === "ambiguous-number" && num("1,125", "comma") === 1.125 && num("1,125", "dot") === 1125, "1,125 is decided by the file's convention, never guessed");
  t(num("1.125", "comma") === 1125 && num("1.125", "dot") === 1.125 && num("1,234,567", "unknown") === 1234567 && num("1.234.567,89", "unknown") === 1234567.89 && num("1,234.56", "unknown") === 1234.56, "grouping");
  t(num("1,234.56", "comma") === "not-a-number" && num("12,5", "dot") === "not-a-number" && num("1,23,4", "unknown") === "not-a-number" && num("1..2", "unknown") === "not-a-number" && num(",", "unknown") === "not-a-number" && num("", "dot") === "empty", "values that contradict the convention are rejected");
  t(V.detectNumberFormat(["0,125", "10", "1,125"], ";") === "comma" && V.detectNumberFormat(["9.00", "1,080.00"]) === "dot" && V.detectNumberFormat(["1,125", "10"]) === "unknown" && V.detectNumberFormat(["10", "5"], ";") === "comma" && V.detectNumberFormat(["0,5", "0.5"]) === "unknown", "convention is detected only from unambiguous values");
  const semi = V.parseCsv("Item;Qty;Unit Price\nTile;0,125;10\nGrout;1,125;8\n"), ps = V.mapRows(semi, V.suggestMapping(semi.header));
  t(ps.numberFormat === "comma" && ps.rows[0].quantity === 0.125 && ps.rows[1].quantity === 1.125 && ps.valid === 2, "semicolon file with decimal commas: 0,125 stays 0.125");
  const amb = V.parseCsv('Item,Qty\nTile,"1,125"\nGrout,3\n'), pa = V.mapRows(amb, V.suggestMapping(amb.header));
  t(pa.problems.some(x => x.row === 2 && x.code === "ambiguous-number") && pa.valid === 1 && pa.rows[0].quantity === null, "an undecidable value is a problem row, not an import");
  t(V.mapRows(amb, V.suggestMapping(amb.header), "dot").rows[0].quantity === 1125 && V.mapRows(amb, V.suggestMapping(amb.header), "comma").rows[0].quantity === 1.125, "the user's choice of number format decides it");
}
// Codex finding (PR #2): a total mismatch makes the row a problem row
{
  const mm = V.parseCsv("Item,Qty,Unit Price,Total\nTrim,10,2,25\nPaint,10,3,30\nCaulk,3,0.335,1.01\n"), pm = V.mapRows(mm, V.suggestMapping(mm.header));
  t(pm.problems.length === 1 && pm.problems[0].row === 2 && pm.problems[0].code === "total-mismatch" && pm.valid === 2 && pm.rows.length - pm.valid === 1, "10 × 2 ≠ 25 → not ready to import; a 1-cent rounding difference is tolerated");
}
t(/preview\.problems\.slice\(0, 8\)\.map/.test(read("app/v2/(owner)/tools/pricing/page.tsx")) && /ROW_PROBLEM\[x\.code\]/.test(read("app/v2/(owner)/tools/pricing/page.tsx")), "the import sheet lists the problems it counts");
{
  const p = V.parseCsv("Item,Unit,Qty,Unit Price,Total\nPaint,sq ft,abc,3,30\n,each,1,1,1\nPaint,sq ft,10,3,30\n paint ,SQ FT,5,3,15\nTrim,ln ft,10,2,25\nDemo,job,-1,5,5\n");
  const pre = V.mapRows(p, V.suggestMapping(p.header));
  t(pre.problems.some(x => x.row === 2 && x.field === "quantity" && x.code === "not-a-number") && pre.problems.some(x => x.row === 3 && x.field === "name" && x.code === "required") && pre.problems.some(x => x.row === 7 && x.code === "negative"), "bad rows are listed with row and field");
  t(pre.problems.some(x => x.row === 6 && x.code === "total-mismatch"), "quantity × unit price ≠ total is flagged");
  t(pre.duplicates.map(d => `${d.row}>${d.firstRow}`).join() === "4>2,5>2", "duplicates are found ignoring case and spaces");
  t(pre.valid === 2 && pre.rows.length === 6, "valid row count (the total-mismatch row is not valid)");
  t(V.mapRows(p, {}).valid === 0, "without a name column nothing is importable");
}
t(V.escapeCsvCell("=HYPERLINK(\"http://x\")") === "\"'=HYPERLINK(\"\"http://x\"\")\"" && V.escapeCsvCell("+1") === "'+1" && V.escapeCsvCell("-2+3") === "'-2+3" && V.escapeCsvCell("@SUM(A1)") === "'@SUM(A1)" && V.escapeCsvCell("\tcmd") === "\"'\tcmd\"", "formula injection is neutralised on export");
t(V.escapeCsvCell(-5) === "-5" && V.escapeCsvCell("a,b") === '"a,b"' && V.escapeCsvCell('say "hi"') === '"say ""hi"""' && V.escapeCsvCell(null) === "" && V.escapeCsvCell("plain") === "plain", "numbers and plain text are left alone; delimiters are quoted");
{
  const round = V.parseCsv(V.toCsv([["Item", "Total"], ["=1+1", 5], ['a "b", c', 2]]));
  t(round.rows[0][0] === "'=1+1" && round.rows[1][0] === 'a "b", c' && round.issues.length === 0, "export → import round trip");
}
const file = (name, text, size = text.length) => ({ name, size, text: async () => text });
t((await V.readCsvFile(file("a.csv", "x,y\n1,2"))).ok === true && (await V.readCsvFile(file("a.xlsx", "x"))).code === "not-csv" && (await V.readCsvFile(file("a.csv", "", 0))).code === "empty-file" && (await V.readCsvFile(file("a.csv", "x", 9e6))).code === "too-large" && (await V.readCsvFile(null)).code === "read-failed", "file checks");
t((await V.readCsvFile({ name: "a.csv", size: 5, text: async () => { throw new Error("disk"); } })).code === "read-failed" && (await V.readCsvFile(file("a.csv", "  \n", 3))).code === "empty-file", "a read error is caught, not thrown");
// Codex finding (PR #2, round 2): a row the parser had to cut, pad or could not read cleanly is never "ready"
{
  const lim = { ...V.CSV_LIMITS, cell: 10 };
  const cut = V.parseCsv("Item,Qty\nShort,1\n" + "x".repeat(40) + ",2\nAlso short,3\n", lim), pc = V.mapRows(cut, V.suggestMapping(cut.header));
  t(cut.issues.some(i => i.code === "cell-too-long" && i.row === 3) && cut.rows[1][0].length === 10, "the parser reports the cut cell with its row number");
  t(pc.problems.some(x => x.row === 3 && x.code === "cell-too-long" && x.field === "row") && pc.valid === 2 && pc.rows.length - pc.valid === 1, "the cut row is a problem row, the others stay ready");
  const cols = V.parseCsv("Item,Qty,Total\nA,1,1\nB,2\nC,3,3,9\n"), pcol = V.mapRows(cols, V.suggestMapping(cols.header));
  t(pcol.valid === 1 && pcol.problems.filter(x => x.code === "column-count").map(x => x.row).join() === "3,4", "rows with a wrong column count are problem rows");
  const sq = V.parseCsv('Item,Qty\nGood,1\nBa"d,2\n"Quoted" tail,3\n'), psq = V.mapRows(sq, V.suggestMapping(sq.header));
  t(psq.valid === 1 && psq.problems.filter(x => x.code === "stray-quote").map(x => x.row).join() === "3,4", "rows with a stray quote are problem rows");
  const blank = V.parseCsv("Item,Qty\n\nA,1\n\n" + "y".repeat(40) + ",2\n", lim), pb = V.mapRows(blank, V.suggestMapping(blank.header));
  t(blank.issues.find(i => i.code === "cell-too-long").row === 3 && pb.problems[0].row === 3 && pb.rows[1].row === 3, "issue and preview row numbers agree when the file has blank lines");
  t(V.mapRows(cut, V.suggestMapping(cut.header)).problems.filter(x => x.row === 3 && x.code === "cell-too-long").length === 1, "one problem per row and kind");
  const page = read("app/v2/(owner)/tools/pricing/page.tsx");
  t(/const ISSUE_TEXT: Record<CsvIssue\["code"\], string>/.test(page) && !/ISSUE_TEXT\[[^\]]+\]!/.test(page) && !/\.filter\(c => ISSUE_TEXT\[c\]\)/.test(page), "every parser issue has a message; none is filtered out");
  for (const code of ["unterminated-quote", "stray-quote", "column-count", "cell-too-long", "too-many-rows", "too-many-columns", "empty", "not-utf8", "no-header"]) t(page.includes(`"${code}": L(`) || page.includes(`${code}: L(`), "message for parser issue " + code);
  for (const code of ["required", "not-a-number", "ambiguous-number", "negative", "total-mismatch", "cell-too-long", "column-count", "stray-quote"]) t(new RegExp(`(?:"${code}"|\\b${code}): L\\(`).test(page.slice(page.indexOf("const ROW_PROBLEM"))), "message for row problem " + code);
}
t(!/\bfetch\s*\(|XMLHttpRequest|localStorage|indexedDB/.test(read("lib/v2/csv.ts")), "the CSV module neither uploads nor stores");

// ---------- 5. Colour contrast (WCAG AA, 4.5:1 for normal text) ----------
const css = read("app/v2/v2.css");
const block = (re) => Object.fromEntries([...(css.match(re)?.[1] || "").matchAll(/--([a-z0-9-]+):\s*(#[0-9A-Fa-f]{6})\b/g)].map(m => [m[1], m[2]]));
const light = block(/\.qm2\s*\{([^}]*)\}/), dark = { ...light, ...block(/\.qm2\[data-theme="dark"\]\s*\{([^}]*)\}/) };
const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const mix = (fg, bg, alpha) => "#" + [1, 3, 5].map(i => Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, "0")).join("");
for (const [name, T, tints] of [["light", light, { blue: ["#007AFF", 0.10], green: ["#34C759", 0.14], orange: ["#FF9500", 0.14], red: ["#FF3B30", 0.12] }], ["dark", dark, { blue: ["#0A84FF", 0.20], green: ["#30D158", 0.20], orange: ["#FF9F0A", 0.20], red: ["#FF453A", 0.20] }]]) {
  for (const bg of ["bg", "card", "card-2"]) for (const fg of ["text", "text-2", "text-3", "accent-text"]) t(ratio(T[fg], T[bg]) >= 4.5, `${name}: --${fg} on --${bg} = ${ratio(T[fg], T[bg]).toFixed(2)} (needs 4.5)`);
  t(ratio("#FFFFFF", T["accent-fill"]) >= 4.5, `${name}: white on the primary button = ${ratio("#FFFFFF", T["accent-fill"]).toFixed(2)}`);
  for (const [tone, [base, a]] of Object.entries(tints)) { const bg = mix(base, T.card, a), fg = tone === "blue" ? T["accent-text"] : T[tone + "-text"]; t(ratio(fg, bg) >= 4.5, `${name}: ${tone} badge text on its tint = ${ratio(fg, bg).toFixed(2)}`); }
}
t(!/font-size:\s*(?:[0-9]|10)(?:\.\d+)?px/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "no text smaller than 11px in the preview stylesheet");
t(/\.qm2-tab span \{[^}]*white-space: normal/.test(css) && !/\.qm2-tab span \{[^}]*text-overflow: ellipsis/.test(css), "tab labels wrap instead of being cut off");
// The button reset must not outrank single-class rules: as `.qm2 button` it removed the background of `.qm2-primary`
// (white text on the page background) and the padding of list rows.
t(/\.qm2 :where\(button\) \{[^}]*background: none/.test(css) && !/(^|\n)\.qm2 button \{/.test(css), "button reset has class-level weight, so .qm2-primary keeps its background");
const ui = read("components/v2/ui.tsx");
t(/e\.key === "Escape"/.test(ui) && /e\.key !== "Tab"/.test(ui) && /opener\.focus\(\)/.test(ui) && /aria-modal="true"/.test(ui) && /aria-labelledby/.test(ui), "Sheet: Escape, focus trap, focus restoration, labelled dialog");
t(/prev === null\) el\.removeAttribute\("lang"\); else el\.setAttribute\("lang", prev\)/.test(read("components/v2/Shell.tsx")), "document language is restored when the portal unmounts");

console.log(`v2 round 1: ${n} checks passed (DTO isolation + access, photo URLs, pricing engine, CSV import, contrast & a11y hooks)`);
