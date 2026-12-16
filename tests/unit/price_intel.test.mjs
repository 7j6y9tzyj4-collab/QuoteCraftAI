// tsx tests/unit/price_intel.test.mjs — Personal Price Intelligence: observations, history stats, price-list suggestions.
import assert from "node:assert/strict";
const { rateObservations, rateIntel, rateProposals, applyRate, loadDismissed, saveDismissed } = await import("../../lib/priceIntel.ts");
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const li = (taskId, quantity, laborRate, extra = {}) => ({ id: taskId + quantity + laborRate, taskId, name: taskId, unit: "sqft", quantity, laborRate, materialRate: 2, difficulty: "standard", difficultyMultipliers: { basic: 0.9, standard: 1, difficult: 1.2 }, ...extra });
const own = (taskId, q, r, extra = {}) => li(taskId, q, r, { laborOwn: true, ...extra });
let seq = 0;
const est = (id, items, extra = {}) => ({ id, client: "client " + id, project: "job " + id, items, updatedAt: `2026-0${1 + (seq++ % 9)}-10T00:00:00Z`, locationMultiplier: 1, ...extra });
const prices = [{ id: "tile", name: "Tile floor", aliases: [], unit: "sqft", rate: 10, rateMin: 8, rateMax: 12, materialRate: 3 }, { id: "paint", name: "Paint", aliases: [], unit: "sqft", rate: 2 }];

// --- observations
const saved = [est("a", [own("tile", 100, 13)]), est("b", [own("tile", 50, 14)]), est("c", [own("tile", 10, 13.5)])];
const obs = rateObservations(saved);
t(obs.length === 3 && obs.every(o => o.own && o.base > 0), "one observation per estimate");
t(rateObservations([...saved, { ...saved[0] }]).length === 3, "the same estimate saved again is not a new observation");
t(rateObservations([...saved, { ...saved[0], id: "a-copy", updatedAt: "2026-12-01T00:00:00Z" }]).filter(o => o.client === "client a").length === 1, "a copy for the same client and project counts once");
t(rateObservations([...saved, { ...saved[0], id: "a-copy", updatedAt: "2026-12-01T00:00:00Z" }]).find(o => o.client === "client a").estimateId === "a-copy", "…and the latest copy is the one kept");
t(rateObservations(saved, { excludeId: "b" }).length === 2, "the estimate being edited is left out");
t(!rateObservations([est("x", [li("CUSTOM", 1, 100), li("tile", 5, 10, { optional: true })])]).length, "custom and optional lines are left out");
let pr; let o = rateObservations([est("x", [li("tile", 10, 10, { difficulty: "difficult" })], { locationMultiplier: 1.1 })])[0];
t(o.base === 10 && o.charged === 13.2, "base rate is before difficulty and region, charged is after");
o = rateObservations([est("x", [li("tile", 2, 10, { minPrice: 500 })])])[0];
t(o.minTopUp && o.base === 10, "a minimum-price top-up is flagged and does not change the base rate");
o = rateObservations([est("x", [li("tile", 10, 10)], { discountType: "percent", discountValue: 10 })])[0];
t(o.discount === 0.1 && o.base === 10, "an estimate discount is recorded, the rate is not lowered");
o = rateObservations([est("x", [li("tile", 10, 10, { materialRate: 999, finishRate: 50 })])])[0];
t(o.base === 10 && o.charged === 10, "materials and finish never enter a labor rate");
t(rateObservations([est("x", [li("tile", 10, 10), { ...li("tile", 10, 10), unit: "each" }])]).length === 2, "different units are separate jobs");

// --- stage
const stm = (extra) => ({ id: "s1", client: "client a", project: "job a", ...extra });
t(rateObservations(saved)[0].stage === "draft", "no link and no project: draft");
t(rateObservations([{ ...saved[0], shareToken: "tok" }])[0].stage === "sent", "a client link: sent");
t(rateObservations([saved[0]], { statements: [stm({ calcId: "a", status: "active" })] })[0].stage === "project", "a project made from it: project");
t(rateObservations([saved[0]], { statements: [stm({ calcId: "a", status: "done" })] })[0].stage === "done", "a finished project: done");

// stage is resolved against the whole saved list; a look-alike is never marked by another estimate's project
const twinA = { ...saved[0], id: "tw-a", client: "twin", project: "same job", updatedAt: "2026-03-01T00:00:00Z" }, twinB = { ...twinA, id: "tw-b", updatedAt: "2026-06-01T00:00:00Z" };
let tw = rateObservations([twinA, twinB], { statements: [{ id: "s9", client: "twin", project: "same job", calcId: "tw-a", status: "done" }] });
t(tw.length === 1 && tw[0].estimateId === "tw-a" && tw[0].stage === "done", "of two versions of one job the one that became the project is kept, with its own stage");
tw = rateObservations([twinA, twinB], { excludeId: "tw-a", statements: [{ id: "s9", client: "twin", project: "same job", calcId: "tw-a", status: "done" }] });
t(tw.length === 1 && tw[0].stage === "draft", "a project linked to estimate A does not mark draft B");
tw = rateObservations([twinA, twinB], { statements: [{ id: "s9", client: "twin", project: "same job", status: "done" }] });
t(tw[0].stage === "draft", "an ambiguous name-only match marks nothing");

// the app's own «(copy)» duplicates are the same estimate
const cp = (id, project, d) => ({ ...saved[0], id, client: "dup", project, updatedAt: d });
t(rateObservations([cp("k1", "Kitchen", "2026-01-01"), cp("k2", "Kitchen (copy)", "2026-01-02"), cp("k3", "Kitchen (copy) (copy)", "2026-01-03")]).length === 1, "duplicates named «… (copy)» count once");
t(!rateProposals(rateObservations([cp("k1", "Kitchen", "2026-01-01"), cp("k2", "Kitchen (copy)", "2026-01-02"), cp("k3", "Kitchen (copy) (copy)", "2026-01-03")]), prices).length, "…so duplicating one estimate twice is not three observations");

// a job with both an automatic and a hand-typed line: only the hand-typed rate is evidence
const mixed = ["m1", "m2", "m3"].map(id => est(id, [li("tile", 10, 10), own("tile", 10, 20)]));
o = rateObservations(mixed)[0];
t(o.base === 15 && o.ownBase === 20 && o.own, "mixed job: history shows the blend, the hand-typed rate is kept apart");
pr = rateProposals(rateObservations(mixed), prices);
t(pr.length === 1 && pr[0].suggested === 20, "the suggestion is the rate he typed (20), never the blend (15)");
t(rateObservations([est("n", [li("tile", 10, 10)])])[0].ownBase === null, "no hand-typed line: no evidence");

// --- history stats
let intel = rateIntel(obs, prices).get("tile|sqft");
t(intel.current === 10 && intel.count === 3 && intel.median === 13.5 && intel.min === 13 && intel.max === 14 && intel.enough, "current, median, range, count");
t(intel.byStage.draft === 3 && intel.last.startsWith("2026-"), "stage split and last date");
intel = rateIntel(rateObservations(saved.slice(0, 2)), prices).get("tile|sqft");
t(intel.count === 2 && !intel.enough, "two estimates: shown but marked as not enough");
t(!rateIntel(rateObservations(saved), prices).has("paint|sqft"), "no history: no entry at all");
intel = rateIntel(rateObservations([est("m1", [li("tile", 1, 10, { minPrice: 900 })]), est("m2", [li("tile", 50, 11)])]), prices).get("tile|sqft");
t(intel.count === 2 && intel.minTopUps === 1 && intel.median === 11, "minimum-price lines are counted but kept out of the median");
t(rateIntel(rateObservations([est("u", [{ ...li("tile", 5, 40), unit: "each" }])]), prices).get("tile|each").current === null, "price list in another unit: no current rate to compare");

// --- suggestions
pr = rateProposals(obs, prices);
t(pr.length === 1 && pr[0].taskId === "tile" && pr[0].suggested === 13.5 && pr[0].current === 10 && pr[0].direction === "up" && pr[0].basis.length === 3, "three similar hand-typed rates: one suggestion at their median");
t(!rateProposals(rateObservations(saved.slice(0, 2)), prices).length, "two estimates are not enough");
t(!rateProposals(rateObservations([...saved.slice(0, 2), { ...saved[0], id: "a2", updatedAt: "2026-12-05T00:00:00Z" }]), prices).length, "re-saving or copying one estimate does not make a third observation");
t(!rateProposals(rateObservations([est("a", [li("tile", 100, 13)]), est("b", [li("tile", 50, 14)]), est("c", [li("tile", 10, 13.5)])]), prices).length, "rates not typed by hand are not a correction");
t(!rateProposals(rateObservations([est("a", [own("tile", 1, 13)]), est("b", [own("tile", 1, 20)]), est("c", [own("tile", 1, 30)])]), prices).length, "rates too far apart are not one habit");
t(!rateProposals(rateObservations([est("a", [own("tile", 1, 10.2)]), est("b", [own("tile", 1, 10.3)]), est("c", [own("tile", 1, 9.9)])]), prices).length, "rates close to the price list need no update");
t(!rateProposals(rateObservations([est("a", [own("tile", 1, 13, { minPrice: 900 })]), est("b", [own("tile", 1, 14, { minPrice: 900 })]), est("c", [own("tile", 1, 13.5, { minPrice: 900 })])]), prices).length, "minimum-price lines are not evidence");
t(rateProposals(rateObservations([est("a", [own("tile", 1, 13, { difficulty: "difficult" })], { locationMultiplier: 1.3, discountType: "percent", discountValue: 20 }), est("b", [own("tile", 1, 14)]), est("c", [own("tile", 1, 13.5)])]), prices)[0].suggested === 13.5, "difficulty, region and discount do not distort the suggested rate");
t(!rateProposals(rateObservations([est("a", [{ ...own("tile", 1, 40), unit: "each" }]), est("b", [{ ...own("tile", 1, 42), unit: "each" }]), est("c", [{ ...own("tile", 1, 41), unit: "each" }])]), prices).length, "another unit than the price list: no suggestion");
seq = 0;
const dropped = [est("a", [own("tile", 1, 13)]), est("b", [own("tile", 1, 14)]), est("c", [own("tile", 1, 13.5)]), est("d", [own("tile", 1, 7)])];
t(!rateProposals(rateObservations(dropped), prices).length, "the newest hand-typed rate goes the other way: no suggestion");
pr = rateProposals(rateObservations([est("a", [own("paint", 1, 1.5)]), est("b", [own("paint", 1, 1.6)]), est("c", [own("paint", 1, 1.55)])]), prices);
t(pr.length === 1 && pr[0].direction === "down" && pr[0].suggested === 1.55, "works downwards too");
pr = rateProposals(obs, prices);
t(!rateProposals(obs, prices, { [pr[0].sig]: "2026-12-15" }).length, "a rejected suggestion stays hidden");
const more = rateObservations([...saved, est("z", [own("tile", 5, 13.5)])]);
t(rateProposals(more, prices, { [pr[0].sig]: "2026-12-15" }).length === 1, "…until new evidence appears");
t(!rateProposals(obs, []).length && !rateProposals(obs, [{ ...prices[0], rate: 0 }]).length, "job not in the price list (or priced 0): nothing to update");

// --- accepting
const before = JSON.stringify(prices), savedBefore = JSON.stringify(saved);
const next = applyRate(prices, "tile", 13.5);
t(next !== prices && next[0].rate === 13.5 && next[0].rateMin === 8 && next[0].rateMax === 13.5 && next[0].materialRate === 3, "accept changes only that labor rate and widens its range");
t(next[1] === prices[1] && JSON.stringify(prices) === before, "other jobs untouched, the original list is not mutated");
t(JSON.stringify(saved) === savedBefore, "saved estimates are not touched");
t(applyRate(prices, "nope", 5) === prices && applyRate(prices, "tile", 0) === prices && applyRate(prices, "tile", NaN) === prices && applyRate(prices, "tile", -3) === prices, "unknown job or a bad number changes nothing");
t(!rateProposals(rateObservations(saved), next).length, "after accepting, the suggestion is gone");

// --- rejected suggestions are kept per account
const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
saveDismissed("user-1", { x: "2026-12-15" });
t(loadDismissed("user-1").x === "2026-12-15" && !loadDismissed("user-2").x && !Object.keys(loadDismissed(null)).length, "rejections of one account are invisible to another");
store["qc-price-intel:user-3"] = "[1,2]"; t(!Object.keys(loadDismissed("user-3")).length, "broken stored data is ignored");
console.log(`price intelligence: ${n} checks passed`);
