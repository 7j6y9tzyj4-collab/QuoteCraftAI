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

// nothing sent; storage only through setupStore; owner only; no copy of the price-list rescale formula
t(!/localStorage|sessionStorage/.test(read("lib/v2/onboarding.ts")), "onboarding rules: no storage");
for (const f of ["lib/v2/onboarding.ts", "lib/v2/setupStore.ts", "app/v2/(owner)/welcome/page.tsx", "components/v2/owner/SetupGuard.tsx"]) {
  const s = read(f);
  t(!/fetch\(|supabase|navigator\.sendBeacon|XMLHttpRequest|WebSocket|\/api\//.test(s), `${f}: no network`);
  t(!/\/\s*95\b|hourly\s*\/|rescale|scaleLabor/.test(s.replace(/\/\/.*$/gm, "")), `${f}: the labor price-list rescale is not copied`);
}
t(fs.existsSync(path.join(root, "app/v2/(owner)/welcome/page.tsx")) && !fs.existsSync(path.join(root, "app/v2/worker/welcome")) && !fs.existsSync(path.join(root, "app/v2/client/welcome")), "owner portal only");
t(read("app/v2/(owner)/more/page.tsx").includes('href="/v2/welcome"'), "reachable from More");

// ---- draft in the browser, demo accounts, opening by itself (owner's variant B, 12 Dec 2026) ----
const S = await import("../../lib/v2/setupStore.ts");
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, _m: m }; };
const NOW = Date.UTC(2026, 11, 12, 14, 0, 0);

// account ids
t(S.isAccountId("sample") && S.isAccountId("new-abc12345") && !S.isAccountId("new-ABC") && !S.isAccountId("new-x") && !S.isAccountId("../x") && !S.isAccountId(5), "account ids are strict");
const L1 = mem(), SS = mem();
t(S.currentAccount(L1) === "sample" && S.currentAccount(null) === "sample", "default is the sample company");
L1.setItem("qm2-demo-account", "hacked"); t(S.currentAccount(L1) === "sample", "unknown account value falls back to the sample");

// draft round trip
const a = S.startNewAccount(L1, SS, () => "0f3c-9A1b-77de-42");
t(S.isAccountId(a) && S.currentAccount(L1) === a, "new demo account is current");
t(S.readDraft(L1, a, NOW) === null, "a new account has no draft");
const d = { ...S.newDraft(NOW), step: 2, company: { ...C.EMPTY_COMPANY, name: "Acme Remodeling", owner: "Alex" }, zelle: "pay@acme.test", hourly: "87,5", minPrice: "250", plan: "professional" };
S.saveDraft(L1, a, d);
const back = S.readDraft(L1, a, NOW + 1000);
t(back && back.step === 2 && back.company.name === "Acme Remodeling" && back.hourly === "87,5" && back.plan === "professional", "draft restored after a reload");

// isolation between demo accounts
t(S.readDraft(L1, "sample", NOW) === null, "the sample account does not see the new account's draft");
const L2 = mem(); S.saveDraft(L2, "new-bbbbbbbb", { ...d, company: { ...d.company, name: "Other Co" } });
t(S.readDraft(L2, a, NOW) === null && S.readDraft(L2, "new-bbbbbbbb", NOW).company.name === "Other Co", "each account reads only its own key");
const b = S.startNewAccount(L1, SS, () => "1111aaaa2222");
t(b !== a && S.readDraft(L1, b, NOW) === null && L1.getItem(S.draftKey(a)) === null, "a new demo account starts empty and the old one's draft is gone");
t(S.readState(L1, a) === null && L1.getItem(S.stateKey(a)) === null, "the old account's marks are gone too");

// broken, foreign or old drafts are dropped, not restored
const bad = [null, "", "{", "[]", "null", JSON.stringify({ ...d, v: 2 }), JSON.stringify({ ...d, step: 4 }), JSON.stringify({ ...d, step: -1 }), JSON.stringify({ ...d, step: 1.5 }),
  JSON.stringify({ ...d, plan: "enterprise" }), JSON.stringify({ ...d, hourly: 95 }), JSON.stringify({ ...d, company: "x" }), JSON.stringify({ ...d, savedAt: NOW - S.DRAFT_TTL_MS - 1 }),
  JSON.stringify({ ...d, savedAt: NOW + 10 * 60_000 }), "x".repeat(20001)];
for (const [i, raw] of bad.entries()) t(S.parseDraft(raw, NOW) === null, `bad draft #${i} is not restored`);
const big = S.parseDraft(JSON.stringify({ ...d, zelle: "z".repeat(900), company: { ...d.company, name: "n".repeat(500), evil: "<script>", logo: 7 } }), NOW);
t(big.zelle.length === 200 && !("evil" in big.company) && big.company.logo === "" && JSON.stringify(big.company) === JSON.stringify(C.cleanCompany({ ...d.company, name: "n".repeat(500), evil: "<script>", logo: 7 })), "restored values capped and cleaned by cleanCompany");
const L3 = mem(); L3.setItem(S.draftKey("new-cccccccc"), "{broken"); t(S.readDraft(L3, "new-cccccccc", NOW) === null && L3.getItem(S.draftKey("new-cccccccc")) === null, "a broken draft is removed");

// finishing or skipping clears the draft and stops opening by itself
for (const how of ["done", "skipped"]) {
  const L = mem(), id = "new-dddddddd"; S.saveDraft(L, id, d); S.finish(L, id, how);
  t(L.getItem(S.draftKey(id)) === null && S.readState(L, id) === how, `${how}: draft cleared, mark kept`);
  t(S.shouldAutoOpen("/v2", id, S.readState(L, id), false) === false, `${how}: never opens by itself again`);
}
t(S.readState(mem(), "sample") === "done", "the sample company counts as set up");
S.finish(L1, "sample", "skipped"); t(L1.getItem(S.stateKey("sample")) === null, "no mark is written for the sample");

// back to the sample company
S.saveDraft(L1, b, d); S.backToSample(L1, SS);
t(S.currentAccount(L1) === "sample" && L1.getItem(S.draftKey(b)) === null, "back to sample clears the new account");

// opening by itself: once, never on the set-up page, never a loop
const id = "new-eeeeeeee";
t(S.shouldAutoOpen("/v2", id, null, false) === true && S.shouldAutoOpen("/v2/", id, null, false) === true && S.shouldAutoOpen("/v2/projects/", id, null, false) === true, "a new account is sent to the set-up from any owner page");
t(S.shouldAutoOpen("/v2/welcome", id, null, false) === false && S.shouldAutoOpen("/v2/welcome/", id, null, false) === false, "never redirects from the set-up page itself");
t(S.shouldAutoOpen("/v2", id, null, true) === false, "at most once per browser session: leaving it with a tab does not bounce back");
t(S.shouldAutoOpen("/v2", "sample", null, false) === false, "the sample company is never redirected");
t(S.shouldAutoOpen("/elsewhere", id, null, false) === false, "only inside /v2");
// a loop would need a redirect from /v2/welcome or a second one in the same session: both are refused above
const guard = read("components/v2/owner/SetupGuard.tsx");
t(guard.indexOf("setItem(redirectKey(acct)") < guard.indexOf("router.replace(\"/v2/welcome\")") && guard.includes("if (!session) opened = true;"), "guard marks the session before redirecting; no session storage = no redirect");
t(read("app/v2/(owner)/layout.tsx").includes("<SetupGuard />") && !read("app/v2/worker/layout.tsx").includes("SetupGuard") && !read("app/v2/client/layout.tsx").includes("SetupGuard"), "guard only in the owner portal");

// the page: draft read before anything is saved; rate marked as not used yet
t(page.includes('if (!acct || step > LAST_DRAFT_STEP) return;') && page.includes('const [acct, setAcct] = useState("")'), "nothing is saved before the draft has been read");
t(page.includes('t("Demo: the rate you enter here is not used by the price calculator or estimates yet.")'), "the rate is marked as not used yet");
t(page.includes('done("skipped")') && page.includes('done("done")'), "finish and skip both mark the account");


// FEATURE_INVENTORY readiness table matches its rows (owner, 12 Dec 2026: real progress, not screen counts)
{
  const inv = read("FEATURE_INVENTORY.md");
  const rows = [...inv.matchAll(/^\| ([A-Z]\d\d) \|[^|\n]*\|[^|\n]*\| `(\w+)` \|/gm)].map(m => [m[1], m[2]]);
  t(rows.length === 97, "97 functions");
  const demoLine = inv.match(/^\| Demo Ready \((\d+)\) \| (.+) \|$/m);
  const demo = new Set(demoLine[2].match(/[A-Z]\d\d/g));
  t(demo.size === Number(demoLine[1]), "Demo Ready list matches its count");
  t(demo.has("S02") && demo.has("S11") && demo.has("S12"), "S02 is Demo Ready with S11 and S12");
  const areas = { E: "Estimates", P: "Payments and project money", W: "Team and helpers", C: "Clients, site survey, tools", S: "Account, settings, platform" };
  for (const [k, name] of Object.entries(areas)) {
    const mine = rows.filter(([id]) => id[0] === k), build = mine.filter(([, st]) => st !== "server");
    const ui = build.filter(([, st]) => st === "screen" || st === "changed").length, dr = build.filter(([id]) => demo.has(id));
    t(dr.every(([, st]) => st === "screen" || st === "changed"), `${name}: every Demo Ready row is UI Ready`);
    const line = inv.match(new RegExp(`^\\| ${name.replace(/[,]/g, "\\$&")} \\| (\\d+) \\| (\\d+) \\| (\\d+) \\| (\\d+) \\| (\\d+) \\|$`, "m"));
    t(line && +line[1] === build.length && +line[2] === ui && +line[3] === dr.length && +line[4] === 0 && +line[5] === 0, `${name}: readiness counts match the rows`);
  }
  { const all = inv.match(/^\| \*\*All\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \|$/m);
    const b = rows.filter(([, st]) => st !== "server");
    t(all && +all[1] === b.length && +all[2] === b.filter(([, st]) => st === "screen" || st === "changed").length && +all[3] === demo.size && +all[4] === 0 && +all[5] === 0, "readiness totals match the rows"); }
  t(/S02 \| First-run flow after sign-in \|[^\n]*saved on the server[^\n]*one source[^\n]*after the user confirms[^\n]*shared module[^\n]*set by hand[^\n]*historical prices[^\n]*after a real user signs up/.test(inv), "S02 plan row carries the eight production-ready conditions");
  t(/S02 first-run set-up — production-ready conditions/.test(read("ROADMAP.md")), "ROADMAP carries them too");
  const { buildStatus } = await import("../../scripts/v2-status.mjs");
  t(read("docs/QM2-STATUS.md") === buildStatus(inv), "docs/QM2-STATUS.md is up to date with FEATURE_INVENTORY (node scripts/v2-status.mjs --write)");
}
console.log(`v2 onboarding: ${n} checks passed (current rules, cleanCompany reuse, proposed plans, draft per demo account, opens once, no loop)`);
