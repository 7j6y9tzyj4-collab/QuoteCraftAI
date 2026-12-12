// tsx tests/unit/v2_client_links.test.mjs — QuoteMaister 2.0 client link (C04), demo: the same opening rule as the
// current server, switch off and replace (the old link stops at once), a confirmation before both, sample tokens only.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");
const C = await import("../../lib/v2/clientLinks.ts");
const D = await import("../../lib/v2/demo.ts");

// ---- the current server's rule, read from the server files (unchanged) ----
for (const f of ["app/q/[token]/page.tsx", "app/api/quote-view/route.ts", "app/api/quote-accept/route.ts", "app/api/pay/route.ts"]) {
  const s = read(f); t(/\.is\("revoked_at",null\)\.or\(`expires_at\.is\.null,expires_at\.gt\./.test(s), `${f}: opens only when not switched off and not past its date`);
}
const share = read("app/api/share-link/route.ts");
t(share.includes('action==="revoke"') && share.includes('action==="rotate"') && /expires_at:new Date\(Date\.now\(\)\+365\*864e5\)/.test(share) && C.LINK_DAYS === 365, "switch off and replace as api/share-link; a new link lasts 365 days");
t(/update\(\{revoked_at:now\}\)\.eq\("token",token\)/.test(share.split('action==="rotate"')[1]), "server: replacing switches the old link off");

// ---- canOpen = the server rule ----
const now = new Date(Date.UTC(2026, 11, 12, 15));
const L = (x = {}) => ({ token: "demo-aaaaaaaaaaaa", clientId: "c-a", createdAt: "2026-01-01T00:00:00.000Z", expiresAt: null, revokedAt: null, replacedBy: null, ...x });
t(C.canOpen(L(), now) && C.canOpen(L({ expiresAt: "2026-12-12T15:00:01.000Z" }), now), "no end date, or a later one: opens");
t(!C.canOpen(L({ expiresAt: "2026-12-12T15:00:00.000Z" }), now) && !C.canOpen(L({ expiresAt: "2026-01-01T00:00:00.000Z" }), now), "end date now or earlier: does not open (strictly later, like expires_at.gt)");
t(!C.canOpen(L({ revokedAt: "2026-12-01T00:00:00.000Z" }), now) && !C.canOpen(L({ revokedAt: "2026-12-01T00:00:00.000Z", expiresAt: "2027-12-01T00:00:00.000Z" }), now), "switched off: never opens, whatever the date");
t(!C.canOpen(null, now) && !C.canOpen(undefined, now), "no link: does not open");
t(C.linkStatus(L(), now) === "active" && C.linkStatus(L({ revokedAt: "x" }), now) === "off" && C.linkStatus(L({ revokedAt: "x", replacedBy: "demo-b" }), now) === "replaced" && C.linkStatus(L({ expiresAt: "2026-01-02T00:00:00.000Z" }), now) === "expired", "four clear statuses");

// ---- sample tokens only ----
let k = 0; const rnd = () => `${(++k).toString(16).padStart(4, "0")}aaaa-bbbb-cccc-dddd`;
t(/^demo-[a-z0-9]{12}$/.test(C.demoToken(rnd)), "a sample token starts with demo-");
assert.throws(() => C.demoToken(() => "ab")); n++;
const samples = C.sampleLinks(D.clients);
t(samples.every(l => /^demo-[a-z0-9]{12}$/.test(l.token)) && new Set(samples.map(l => l.token)).size === samples.length, "sample tokens are demo tokens and unique");
t(D.clients.every(c => C.currentLink(samples, c.id, now)) && samples.some(l => C.linkStatus(l, now) === "replaced"), "every sample client has a working link; one shows a replaced link");
t(C.linkUrl(samples[0]).startsWith("https://quotemaister.example/q/demo-") && !/quotemaister\.com/.test(read("lib/v2/clientLinks.ts")), "the address is a placeholder that opens nothing");

// ---- create, switch off, replace ----
const links = [L({ token: "demo-a00000000001", expiresAt: "2027-01-01T00:00:00.000Z" }), L({ token: "demo-b00000000001", clientId: "c-b", expiresAt: "2027-01-01T00:00:00.000Z" })];
t(C.create(links, "c-a", now, rnd) === links, "no second link while one works");
const offA = C.switchOff(links, "c-a", "demo-a00000000001", now);
t(!C.canOpen(offA[0], now) && offA[0].revokedAt === now.toISOString() && C.canOpen(offA[1], now), "switch off: that link stops; another client's link is untouched");
t(C.switchOff(offA, "c-a", "demo-a00000000001", new Date(now.getTime() + 6e4))[0].revokedAt === now.toISOString(), "switching off again keeps the first time");
t(C.canOpen(C.switchOff(links, "c-a", "demo-b00000000001", now)[1], now), "a client's view cannot switch off another client's link");
const made = C.create(offA, "c-a", new Date(now.getTime() + 6e4), rnd);
t(made.length === 3 && C.currentLink(made, "c-a", new Date(now.getTime() + 6e4)).token !== "demo-a00000000001", "after switching off, a new link can be made");

const later = new Date(now.getTime() + 12e4);
const r = C.replace(links, "c-a", "demo-a00000000001", later, rnd);
const oldA = r.links.find(l => l.token === "demo-a00000000001");
t(r.fresh && C.canOpen(r.fresh, later) && r.fresh.clientId === "c-a" && /^demo-/.test(r.fresh.token), "replace: a new working link for the same client");
t(!C.canOpen(oldA, later) && oldA.replacedBy === r.fresh.token && C.linkStatus(oldA, later) === "replaced", "replace: the old link stops at once and shows Replaced");
t(C.open(r.links, "demo-a00000000001", later) === null && C.open(r.links, r.fresh.token, later)?.token === r.fresh.token, "opening the old address: no access; the new one opens");
t(Date.parse(r.fresh.expiresAt) - later.getTime() === 365 * 864e5, "the new link lasts 365 days");
t(C.canOpen(r.links.find(l => l.token === "demo-b00000000001"), later), "replace leaves other clients' links alone");
t(C.replace(links, "c-a", "demo-b00000000001", later, rnd).fresh === null && C.replace(links, "c-a", "demo-zzzzzzzzzzzz", later, rnd).fresh === null, "cannot replace another client's or an unknown link");
const two = [...links, L({ token: "demo-a00000000002", createdAt: "2026-06-01T00:00:00.000Z" })];
const r2 = C.replace(two, "c-a", "demo-a00000000002", later, rnd);
t(r2.links.filter(l => l.clientId === "c-a" && C.canOpen(l, later)).length === 1, "after replacing, only the new link of that client opens");
const offFirst = C.switchOff(links, "c-a", "demo-a00000000001", now), r3 = C.replace(offFirst, "c-a", "demo-a00000000001", later, rnd);
t(r3.links.find(l => l.token === "demo-a00000000001").revokedAt === now.toISOString() && C.canOpen(r3.fresh, later), "replacing a switched-off link keeps its first switch-off time");
t(C.history(r.links, "c-a")[0].token === r.fresh.token, "newest link first");

// ---- the card: confirmation, no server, owner only ----
const card = read("components/v2/owner/ClientLinkCard.tsx");
t(/onClick=\{\(\) => setAsk\("off"\)\}/.test(card) && /onClick=\{\(\) => setAsk\("new"\)\}/.test(card) && card.includes('data-confirm="off" onClick={doOff}') && card.includes('data-confirm="new" onClick={doNew}'), "switch off and new link only after a confirmation");
t(card.includes('<Sheet open={ask === "off"}') && card.includes('t("Cancel")'), "each confirmation can be cancelled");
for (const f of ["lib/v2/clientLinks.ts", "components/v2/owner/ClientLinkCard.tsx"]) t(!/fetch\(|supabase|share-link|\/api\/|localStorage|sessionStorage|XMLHttpRequest|sendBeacon/.test(code(read(f))), `${f}: no server, no storage`);
t(read("components/v2/owner/ClientProfile.tsx").includes("<ClientLinkCard clientId={c.id}"), "on the client profile, by client id");
for (const d of ["app/v2/client", "app/v2/worker", "components/v2/client"]) { const walk = p => fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap(x => walk(path.join(p, x))) : [p];
  t(walk(path.join(root, d)).every(f => !fs.readFileSync(f, "utf8").includes("clientLinks")), `${d}: the client and helper portals cannot manage links`); }

console.log(`v2 client links: ${n} checks passed (server opening rule, switch off, replace — old link stops at once, confirmation, sample tokens)`);
