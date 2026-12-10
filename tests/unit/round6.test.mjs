// Round 6 regression: clientId is never assigned from a client NAME automatically.
// Only an explicit pick (picker onChange / onAdd / opening from a client card) may set it.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const pay = readFileSync(new URL("../../components/PaymentsScreen.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../../components/QuoteCraftApp.tsx", import.meta.url), "utf8");
const geo = readFileSync(new URL("../../app/api/worker-geo/route.ts", import.meta.url), "utf8");
// 1. persist() no longer maps every statement through findClient(clientBook, s.client)
ok(!/next\s*=\s*next\.map\([^)]*findClient\(clientBook,\s*s\.client\)/.test(pay), "persist() must not auto-pin by name");
ok(!/findClient\(clientBook,\s*s\.client\)/.test(pay), "no findClient(clientBook, s.client) anywhere in PaymentsScreen");
// 2. statement from a quote takes the estimate's clientId only
ok(/st\.clientId\s*=\s*\(q as \{clientId\?:string\}\)\.clientId\|\|undefined/.test(pay), "statementFromQuote uses the estimate's clientId");
// 3. estimates: clientId comes from calcClientId (explicit pick), never findClient(clients, calcClient)
ok(!/findClient\(clients,\s*calcClient\)/.test(app), "estimate must not pin by calcClient name");
ok(/clientId:calcClientId\|\|undefined/.test(app), "saved estimate carries the explicit calcClientId");
ok(/setCalcClientId\(c\.id\)/.test(app), "opening from a client card pins that card's id");
// 4. GPS: an unconfirmed finish is not acknowledged; worker_gaps is idempotent; read errors are not swallowed
ok(/finish_geo_event[\s\S]{0,400}503/.test(geo), "finish_geo_event failure returns 503, not success");
ok(/onConflict:"token,from_at",ignoreDuplicates:true/.test(geo), "worker_gaps insert is idempotent");
ok((geo.match(/must\(/g) || []).length >= 5, "worker_shifts reads go through must() and throw on error");
ok(/event older than the open shift/.test(geo), "an offline event older than the open shift cannot close it");
console.log(`round6: ${n} checks passed (no name-based clientId pinning in statements/estimates; GPS ack only after confirmed finish; idempotent gaps; read errors not swallowed)`);
