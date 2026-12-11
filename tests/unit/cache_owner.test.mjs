// tsx tests/unit/cache_owner.test.mjs — one account's local cache must not appear under another account on the same device.
import assert from "node:assert/strict";
const { switchCacheOwner, OWNER_KEY, STASH } = await import("../../lib/cacheOwner.ts");
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const A = "239d3941-68b8-4f7d-b058-f1a87f861143", B = "00000000-0000-4000-8000-00000000000b";
function store(init = {}, { failOn } = {}) {
  const m = new Map(Object.entries(init));
  return { m, get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.has(k) ? m.get(k) : null,
    setItem: (k, v) => { if (failOn && failOn(k)) throw new Error("QuotaExceededError"); m.set(k, String(v)); }, removeItem: k => { m.delete(k); } };
}
const dataA = { "qc_clients": "[A-clients]", "qc_statements": "[A-statements]", "qc-estimates-v1": "[A-est]", "qc-prices-v1": "{A}", "qc_ui": "{}", "qc-room-7": "r",
  "sb-uqzh-auth-token": "session", "qc_w_lang": "uk", "qm2-appearance": "dark" };

let ls = store({ ...dataA });
t(switchCacheOwner(ls, A) === "claimed" && ls.getItem(OWNER_KEY) === A, "first run: the existing cache is claimed by the signed-in user");
t(ls.getItem("qc_clients") === "[A-clients]", "claiming moves nothing");
t(switchCacheOwner(ls, A) === "same", "same user again: nothing happens");

t(switchCacheOwner(ls, B) === "switched", "another user signs in → switched");
for (const k of ["qc_clients", "qc_statements", "qc-estimates-v1", "qc-prices-v1", "qc_ui", "qc-room-7"]) {
  t(ls.getItem(k) === null, `B does not see A's ${k}`);
  t(ls.getItem(`${STASH}${A}:${k}`) === dataA[k], `A's ${k} is parked, not lost`);
}
t(ls.getItem("sb-uqzh-auth-token") === "session" && ls.getItem("qc_w_lang") === "uk" && ls.getItem("qm2-appearance") === "dark", "auth session, worker-portal and preview keys stay in place");
t(ls.getItem(OWNER_KEY) === B, "marker now names B");

ls.setItem("qc_clients", "[B-clients]");                       // B works a little
t(switchCacheOwner(ls, A) === "switched", "A signs back in → switched");
t(ls.getItem("qc_clients") === "[A-clients]" && ls.getItem("qc_statements") === "[A-statements]", "A gets exactly their own cache back (incl. unsynced data)");
t(ls.getItem(`${STASH}${B}:qc_clients`) === "[B-clients]", "B's data is parked in turn");
t(![...ls.m.keys()].some(k => k.startsWith(`${STASH}${A}:`)), "A's parked copies are gone after restore");
t(switchCacheOwner(ls, B) === "switched" && ls.getItem("qc_clients") === "[B-clients]" && ls.getItem("qc_statements") === null, "and back to B: only B's data");

// storage full while parking: nothing is lost, result is 'partial', marker unchanged so the next load retries
ls = store({ ...dataA, [OWNER_KEY]: A }, { failOn: k => k === `${STASH}${A}:qc_statements` });
t(switchCacheOwner(ls, B) === "partial", "quota error → partial");
t(ls.getItem("qc_statements") === "[A-statements]" && ls.getItem(OWNER_KEY) === A, "the value that could not be parked stays put; marker still A");
t(switchCacheOwner(store({}), "not-a-uuid") === "unavailable", "bad user id is ignored");
t(switchCacheOwner({ getItem() { throw new Error("blocked"); }, setItem() {}, removeItem() {}, key() { return null; }, length: 0 }, A) === "unavailable", "storage blocked → unavailable, no throw");
console.log(`cache owner: ${n} checks passed (claim, switch A→B→A→B, parked data restored, auth/worker keys kept, quota, blocked storage)`);
