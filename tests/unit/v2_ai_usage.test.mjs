// tsx tests/unit/v2_ai_usage.test.mjs — QuoteMaister 2.0 AI usage (S05): the business-independent credits core,
// QuoteMaister's catalog kept in step with every feature the current server meters, warnings at 80 / 95 %, only new
// paid AI requests stop at 100 %, preliminary plans, users see credits only, and nothing is wired to the server.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const K = await import("../../lib/aiCredits/core.ts");
const Q = await import("../../lib/v2/aiUsage.ts");
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");

// ---- the core is independent of any business ----
const core = read("lib/aiCredits/core.ts");
t(!/^\s*import\b/m.test(core) && !/\brequire\(/.test(core), "core has no imports");
t(!/quotemaister|estimate|contractor|renovation|cleaning|receipt|invoice|helper|worker|\$\s*\d|usd|dollar|price|stripe|supabase|fetch\(|localStorage/i.test(code(core)), "core names no business, money, server or storage");

// ---- meter: boundaries ----
const M = (u, x = 0) => K.meter(250, u, x, [80, 95]);
t(M(0).level === "ok" && M(0).remaining === 250 && M(0).percent === 0, "start of month");
t(M(199).level === "ok" && M(199).percent === 79, "79 % is fine");
t(M(200).level === "warn" && M(200).percent === 80, "80 % warns");
t(M(237).level === "warn" && M(238).level === "high" && M(238).percent === 95, "95 % is the second warning");
t(M(249).level === "high" && M(249).remaining === 1, "one credit left still works");
t(M(250).level === "blocked" && M(250).remaining === 0 && M(250).percent === 100, "100 % blocks");
t(M(400).used === 400 && M(400).remaining === 0 && M(400).percent === 100 && M(400).allowanceLeft === 0, "over-use never shows negative credits");
t(M(250, 20).level === "high" && M(250, 20).remaining === 20, "bought credits keep AI working after the monthly allowance");
t(K.meter(NaN, -5, Infinity).remaining === 0 && K.meter(-1, 0).level === "blocked" && K.meter(10.9, 2.7).allowance === 10 && K.meter(10.9, 2.7).used === 2, "bad numbers become whole, non-negative");
t(K.meter(0, 0, 0).level === "blocked" && K.meter(0, 0, 3).level === "ok", "no allowance and no bought credits = nothing to spend");

// ---- canStart / spend ----
const f1 = { id: "a", credits: 1 }, f5 = { id: "r", credits: 5, dailyMax: 2 };
t(K.canStart(M(249), f1).ok && !K.canStart(M(250), f1).ok && K.canStart(M(250), f1).why === "no-credits", "a 1-credit request needs one credit");
t(!K.canStart(M(246), f5).ok && K.canStart(M(245), f5).ok, "a 5-credit request needs all 5");
t(K.canStart(M(0), f5, 2).why === "daily-max" && K.canStart(M(0), f5, 1).ok, "daily maximum of an expensive feature");
t(K.canStart(M(0), undefined).why === "unknown" && K.canStart(M(0), { id: "z", credits: 0 }).why === "unknown", "unknown or free-of-credits features never start as paid AI");
let m = M(248, 3); m = K.spend(m, 1); t(m.used === 249 && m.extra === 3, "allowance first");
m = K.spend(m, 3); t(m.used === 250 && m.extra === 1, "then bought credits");
m = K.spend(m, 9); t(m.extra === 0 && m.remaining === 0 && m.level === "blocked", "never below zero");
t(K.spend(M(10), -4).used === 10 && K.spend(M(10), 2.9).used === 12, "spend takes whole, positive credits");

// ---- breakdown, reset ----
const b = K.breakdown([{ feature: "x", credits: 2, by: "owner", at: "" }, { feature: "y", credits: 1, by: "team", at: "" }, { feature: "x", credits: 1, by: "team", at: "" }, { feature: "q", credits: -3, by: "owner", at: "" }]);
t(b.total === 4 && b.owner === 2 && b.team === 2 && b.features[0].feature === "x" && b.features[0].credits === 3 && b.features[0].count === 2, "breakdown by feature and by who");
t(b.features.some(r => r.feature === "q" && r.credits === 0), "unknown or broken rows are kept, never counted as credit");
t(K.nextReset(new Date(Date.UTC(2026, 11, 31, 23, 59))).toISOString() === "2027-01-01T00:00:00.000Z" && K.nextReset(new Date(Date.UTC(2026, 0, 31))).toISOString() === "2026-02-01T00:00:00.000Z", "credits start again on the 1st (UTC)");

// ---- catalog checks ----
t(K.checkCatalog(Q.AI_CATALOG).length === 0, "QuoteMaister catalog is valid");
t(K.checkCatalog({ version: "", features: [{ id: "a", credits: 1 }, { id: "a", credits: 0.5 }, { id: "B", credits: 1, dailyMax: 0 }], plans: [{ id: "p", monthlyCredits: -1 }], warnAt: [95, 80] }).length >= 6, "a broken catalog is reported");

// ---- the catalog follows every feature the current server meters (aiGuard in app/api) ----
const metered = new Set();
const walk = d => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".ts")) {
  for (const mm of read(p).matchAll(/aiGuard\(\s*\w+\s*,([^)]*)\)/g)) for (const s of mm[1].split(/,\s*[\d.]/)[0].matchAll(/"([a-z0-9-]+)"/g)) metered.add(s[1]); } } };
walk("app/api");
const mine = new Set(Q.AI_FEATURES.map(f => f.id));
t(metered.size >= 20, `found the metered features (${metered.size})`);
for (const id of metered) t(mine.has(id), `metered feature "${id}" has credits in the catalog`);
for (const id of mine) t(metered.has(id), `catalog feature "${id}" is metered by the server`);
t(Q.AI_FEATURES.find(f => f.id === "render").expensive && Q.AI_FEATURES.find(f => f.id === "translator").expensive && Q.AI_FEATURES.find(f => f.id === "translator").dailyMax > 0, "the expensive features have a daily maximum");

// ---- preliminary plans (owner, 12 Dec 2026) ----
t(Q.AI_PLANS.map(p => `${p.name}:${p.priceMonth}:${p.monthlyCredits}:${p.aiBudgetUsd}`).join() === "Starter:19.99:100:2.5,Professional:39.99:250:5,Business:69.99:500:10", "the owner's preliminary plans");
t(Q.AI_CATALOG.warnAt.join() === "80,95" && /preliminary/.test(Q.AI_CATALOG.version), "warnings at 80 and 95 %; catalog version says preliminary");

// ---- demo states ----
const st = Object.fromEntries(["normal", "warn", "high", "blocked"].map(s => [s, Q.demoMeter(s).meter]));
t(st.normal.level === "ok" && st.warn.level === "warn" && st.high.level === "high" && st.blocked.level === "blocked", "four sample states");
t(Q.demoMeter("normal").parts.team > 0 && Q.demoMeter("blocked").parts.total === 250, "helpers counted to the company; blocked = all 250 used");

// ---- the page: credits only, preliminary, payment off, rest of the app unaffected ----
const page = read("app/v2/(owner)/tools/ai-usage/page.tsx");
t(!/aiBudgetUsd/.test(page), "users never see the AI budget in dollars");
t((code(page).match(/\$\{?p\.priceMonth|\$\$\{/g) || []).length === 1 && !/toFixed|usd|cost/i.test(code(page)), "the only money on the page is the plan price");
t(page.includes('t("Prices, credits per plan and credits per feature are preliminary, not final.")') && page.includes('t("Preliminary")'), "marked preliminary");
t((page.match(/<button className="qm2-row noicon" disabled/g) || []).length === 2, "buy credits and bigger plan are off");
t(page.includes("Everything else in the app keeps working") && page.includes('t("Projects, estimates, payments and hours work without credits.")'), "at 100 % only new AI requests stop");
t(page.includes("disabled={!can.ok}"), "the sample AI action stops when no credits are left");
// the breakdown, the totals and the meter all come from one list of uses, sample actions included (Codex, PR #24)
// the feature rows always add up to the total: the top rows plus one "Other features" row (Codex, PR #24 round 2)
t(page.includes("parts.features.slice(0, SHOWN)") && page.includes("const rest = parts.features.slice(SHOWN);") && page.includes('t("Other features")') && page.includes("rest.reduce((a, r) => a + r.credits, 0)"), "no feature usage is hidden");
for (const stName of ["normal", "warn", "high", "blocked"]) { const pp = Q.demoMeter(stName).parts; const shown = pp.features.slice(0, 8).reduce((a, r) => a + r.credits, 0), other = pp.features.slice(8).reduce((a, r) => a + r.credits, 0);
  t(shown + other === pp.total && pp.features.length > 8, `${stName}: shown rows + Other = total (${shown} + ${other} = ${pp.total})`); }
t(!/base\.parts\./.test(page) && page.includes("const parts = useMemo(() => breakdown([...base.uses, ...Array.from({ length: triedN }") && /parts\.features\.slice/.test(page), "breakdown includes the sample actions");
{ const d = Q.demoMeter("normal"); const extra = Array.from({ length: 3 }, () => ({ feature: "calc-review", credits: 1, by: "owner", at: "" }));
  const b2 = K.breakdown([...d.uses, ...extra]); let m2 = d.meter; for (let i = 0; i < 3; i++) m2 = K.spend(m2, 1);
  t(b2.total === m2.used && b2.features.find(r => r.feature === "calc-review").credits === d.parts.features.find(r => r.feature === "calc-review").credits + 3, "after 3 sample checks: breakdown total = meter used, the feature row grows by 3"); }
for (const f of ["lib/aiCredits/core.ts", "lib/v2/aiUsage.ts", "app/v2/(owner)/tools/ai-usage/page.tsx"]) t(!/fetch\(|supabase|localStorage|sessionStorage|XMLHttpRequest|sendBeacon|\/api\//.test(code(read(f))), `${f}: no network or storage`);
t(!read("lib/aiGuard.ts").includes("aiCredits") && !read("app/api/ai-usage/route.ts").includes("aiCredits"), "the current server is not wired to the demo");
t(!fs.existsSync(path.join(root, "app/v2/worker/tools")) && !fs.existsSync(path.join(root, "app/v2/client/tools")), "owner portal only");
t(read("app/v2/(owner)/more/page.tsx").includes('href="/v2/tools/ai-usage"'), "reachable from More");

console.log(`v2 ai usage: ${n} checks passed (credits core, catalog = metered features, 80/95/100 %, preliminary plans, credits only)`);
