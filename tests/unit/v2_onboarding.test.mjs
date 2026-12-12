// tsx tests/unit/v2_onboarding.test.mjs — QuoteMaister 2.0 first-run set-up (S02): the current Onboarding's rules
// (name and first name required, minimum price never below 0, labor rate 20–300), the current cleanCompany reused,
// plans shown as a proposal, and nothing saved or sent from the preview.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const O = await import("../../lib/v2/onboarding.ts");
const C = await import("../../lib/company.ts");

// the current application's rules this screen follows
const cur = read("components/Onboarding.tsx");
t(cur.includes("if(!c.name.trim()||!c.owner.trim())"), "current rule: company name and first name required");
t(cur.includes("min_job_price:Math.max(0,Number(minPrice)||0)"), "current rule: minimum price never below 0");
t(cur.includes("min={20} max={300}"), "current rule: labor rate input 20–300");
t(cur.includes("useState(300)") && cur.includes("useState(95)"), "current defaults: minimum 300, rate 95");
t(O.START.minPrice === 300 && O.START.hourly === 95 && O.START.zelle === "" && O.START.plan === "", "same defaults, no plan chosen");

// step 1 — company
const blank = { ...C.EMPTY_COMPANY };
t(O.checkCompany(blank).ok === false, "empty company is refused");
t(O.checkCompany({ ...blank, name: "  ", owner: "Alex" }).ok === false, "blank name is refused");
t(O.checkCompany({ ...blank, name: "Acme Remodeling", owner: "   " }).ok === false, "blank first name is refused");
const r = O.checkCompany({ ...blank, name: "Acme Remodeling", owner: "Alex Reed", phone: "555-0100", extra: "x", logo: 5 });
t(r.ok === true && r.company.name === "Acme Remodeling" && r.company.phone === "555-0100", "valid company passes");
t(JSON.stringify(r.company) === JSON.stringify(C.cleanCompany({ ...blank, name: "Acme Remodeling", owner: "Alex Reed", phone: "555-0100", extra: "x", logo: 5 })), "cleaned by the current cleanCompany, nothing of its own");
t(!("extra" in r.company) && r.company.logo === "", "unknown fields and non-text values dropped");

// step 2 — payments and prices
t(O.checkPay("", "95", "300")?.hourly === 95, "defaults pass; Zelle optional");
t(O.checkPay("", "19.99", "300") === null && O.checkPay("", "300.01", "300") === null, "labor rate below 20 or above 300 refused");
t(O.checkPay("", "20", "0")?.hourly === 20 && O.checkPay("", "300", "0")?.hourly === 300, "bounds 20 and 300 accepted");
t(O.checkPay("", "", "300") === null && O.checkPay("", "abc", "300") === null, "empty or non-number rate refused");
t(O.checkPay("", "95", "") === null && O.checkPay("", "95", "x") === null, "empty or non-number minimum refused");
t(O.checkPay("", "95", "-50")?.minPrice === 0, "negative minimum becomes 0, as in the current app");
t(O.checkPay("", "87,5", "250,25")?.hourly === 87.5 && O.checkPay("", "87,5", "250,25")?.minPrice === 250.25, "decimal comma accepted");
t(O.checkPay("  pay@acme.test  ", "95", "300").zelle === "pay@acme.test", "Zelle trimmed");
t(O.checkPay("z".repeat(500), "95", "300").zelle.length === 200, "Zelle capped");

// plans — the owner's proposal, labelled as such
t(O.PLANS.map(p => `${p.name}:${p.month}/${p.year}`).join() === "Starter:19.99/199.99,Professional:39.99/399.99,Business:69.99/699.99", "the proposed plans from ROADMAP");
const roadmap = read("ROADMAP.md");
t(/Starter[^\n]*19\.99/.test(roadmap) && /Business[^\n]*69\.99/.test(roadmap), "ROADMAP carries the same proposal");
const page = read("app/v2/(owner)/welcome/page.tsx");
t(page.includes('t("Proposed prices, not final. No payment is taken in the preview.")'), "plan step says the prices are a proposal");
t(page.includes("t(\"Decide later\")"), "plan can be left unchosen");

// nothing saved or sent; owner only; no copy of the price-list rescale formula
for (const f of ["lib/v2/onboarding.ts", "app/v2/(owner)/welcome/page.tsx"]) {
  const s = read(f);
  t(!/fetch\(|supabase|localStorage|sessionStorage|navigator\.sendBeacon|XMLHttpRequest/.test(s), `${f}: no network or storage`);
  t(!/\/\s*95\b|hourly\s*\/|rescale|scaleLabor/.test(s.replace(/\/\/.*$/gm, "")), `${f}: the labor price-list rescale is not copied`);
}
t(fs.existsSync(path.join(root, "app/v2/(owner)/welcome/page.tsx")) && !fs.existsSync(path.join(root, "app/v2/worker/welcome")) && !fs.existsSync(path.join(root, "app/v2/client/welcome")), "owner portal only");
t(read("app/v2/(owner)/more/page.tsx").includes('href="/v2/welcome"'), "reachable from More");

console.log(`v2 onboarding: ${n} checks passed (current rules, cleanCompany reuse, proposed plans, nothing saved)`);
