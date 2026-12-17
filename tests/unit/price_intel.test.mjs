// tsx tests/unit/price_intel.test.mjs — Personal Price Intelligence: observations, history stats, price-list suggestions.
import assert from "node:assert/strict";
const { rateObservations, rateIntel, rateProposals, applyRate, loadDismissed, saveDismissed, belowUsual, checkRateChange, saveRate, copyProvenance, ENOUGH } = await import("../../lib/priceIntel.ts");
const { validPrice } = await import("../../lib/priceCatalog.ts");
const { computeCalcTotals } = await import("../../lib/calcEngine.ts");
const { PI_TEXT } = await import("../../components/PriceIntel.tsx");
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
tw = rateObservations([twinA, { ...twinB, project: "other job" }], { statements: [{ id: "s9", client: "twin", project: "other job", calcId: "tw-a", status: "done" }] });
t(tw.length === 2 && tw.find(x => x.estimateId === "tw-b").stage === "draft" && tw.find(x => x.estimateId === "tw-a").stage === "done", "a project linked to estimate A does not mark draft B, whatever its name says");
t(!rateObservations([twinA, twinB], { excludeId: "tw-b" }).length, "other versions of the open estimate are not «other estimates»");
tw = rateObservations([twinA, twinB], { statements: [{ id: "s9", client: "twin", project: "same job", status: "done" }] });
t(tw[0].stage === "draft", "an ambiguous name-only match marks nothing");

// the app's own «(copy)» duplicates are the same estimate
const cp = (id, project, d) => ({ ...saved[0], id, client: "dup", project, updatedAt: d });
t(rateObservations([cp("k1", "Kitchen", "2026-01-01"), cp("k2", "Kitchen (copy)", "2026-01-02"), cp("k3", "Kitchen (copy) (copy)", "2026-01-03")]).length === 1, "duplicates named «… (copy)» count once");
t(!rateProposals(rateObservations([cp("k1", "Kitchen", "2026-01-01"), cp("k2", "Kitchen (copy)", "2026-01-02"), cp("k3", "Kitchen (copy) (copy)", "2026-01-03")]), prices).length, "…so duplicating one estimate twice is not three observations");

// same client and project, no copy mark: separate jobs only when each became its own project
const rep1 = { ...saved[0], id: "r1", client: "repeat", project: "Bathroom", updatedAt: "2026-02-01" }, rep2 = { ...rep1, id: "r2", updatedAt: "2026-08-01" };
t(rateObservations([rep1, rep2]).length === 1, "same client and project, nothing else known: treated as versions of one job");
t(rateObservations([rep1, rep2], { statements: [{ id: "p1", client: "repeat", project: "Bathroom", calcId: "r1", status: "done" }, { id: "p2", client: "repeat", project: "Bathroom", calcId: "r2", status: "active" }] }).length === 2, "…but two that each became a project are two independent jobs");
// exact copy provenance (written by "duplicate" from now on)
const src = { ...saved[0], id: "o1", client: "prov", project: "Deck", updatedAt: "2026-02-01" };
t(rateObservations([src, { ...src, id: "o2", project: "Deck — second option", copyOf: "o1", updatedAt: "2026-02-02" }]).length === 1, "a renamed copy for the same client is still a copy");
t(rateObservations([src, { ...src, id: "o2", copyOf: "o1" }, { ...src, id: "o3", project: "Z", copyOf: "o2" }]).length === 1, "a copy of a copy leads back to the same job");
t(rateObservations([src, { ...src, id: "o2", client: "another client", copyOf: "o1" }]).length === 2, "a copy re-used for another client is a new deal");
t(rateObservations([{ ...src, id: "o2", copyOf: "o2" }, { ...src, id: "o4", project: "Q", copyOf: "gone" }]).length === 2, "a broken copy link is ignored safely");

// a job with both an automatic and a hand-typed line: only the hand-typed rate is evidence
const mixed = ["m1", "m2", "m3"].map(id => est(id, [li("tile", 10, 10), own("tile", 10, 20)]));
o = rateObservations(mixed)[0];
t(o.base === 15 && o.ownBase === 20 && o.own, "mixed job: history shows the blend, the hand-typed rate is kept apart");
pr = rateProposals(rateObservations(mixed), prices);
t(pr.length === 1 && pr[0].suggested === 20, "the suggestion is the rate he typed (20), never the blend (15)");
t(rateObservations([est("n", [li("tile", 10, 10)])])[0].ownBase === null, "no hand-typed line: no evidence");

// "done" follows the app's effective status: a fully paid project with no manual status is finished too
const paid = { id: "sp", client: "client a", project: "job a", calcId: "a", labor: [{ id: "l1", name: "x", amount: 1000 }], payments: [{ id: "p1", date: "12/01/2026", amount: 1000 }] };
t(rateObservations([saved[0]], { statements: [paid] })[0].stage === "done", "fully paid project without a manual status: done");
t(rateObservations([saved[0]], { statements: [{ ...paid, payments: [{ id: "p1", date: "12/01/2026", amount: 400 }] }] })[0].stage === "project", "partly paid project: still a project");
t(rateObservations([saved[0]], { statements: [{ ...paid, status: "active" }] })[0].stage === "project", "an explicit status wins over the automatic one");
const pv1 = { ...saved[0], id: "pv1", client: "ver", project: "Same", updatedAt: "2026-03-01" }, pv2 = { ...pv1, id: "pv2", shareToken: "tok", updatedAt: "2026-09-01" };
t(rateObservations([pv1, pv2], { statements: [{ ...paid, id: "sv", client: "ver", project: "Same", calcId: "pv1" }] })[0].estimateId === "pv1", "of two versions the one whose project is finished and paid is the one kept");

// what the status changes downstream: only WHICH version of a job is counted — never the numbers of other jobs
const mk = (id, client, project, rate, d, x = {}) => ({ id, client, project, items: [own("tile", 10, rate)], updatedAt: d, locationMultiplier: 1, ...x });
const base3 = [mk("m1", "c1", "p1", 13, "2026-01-01"), mk("m2", "c2", "p2", 14, "2026-02-01")];
const vOld = mk("v-old", "c3", "p3", 13.5, "2026-03-01"), vNew = mk("v-new", "c3", "p3", 30, "2026-09-01");   // same job: the agreed version and a later draft
const paidFor = id => ({ ...paid, id: "s-" + id, client: "c3", project: "p3", calcId: id });
const noSt = rateIntel(rateObservations([...base3, vOld, vNew]), prices).get("tile|sqft");
const withSt = rateIntel(rateObservations([...base3, vOld, vNew], { statements: [paidFor("v-old")] }), prices).get("tile|sqft");
t(noSt.count === 3 && withSt.count === 3, "the status never changes how many jobs are counted");
t(noSt.max === 30 && withSt.max === 14 && withSt.median === 13.5 && withSt.byStage.done === 1, "the finished, paid version supplies the rate: median and range come from what was really charged");
t(!rateProposals(rateObservations([...base3, vOld, vNew]), prices).length && rateProposals(rateObservations([...base3, vOld, vNew], { statements: [paidFor("v-old")] }), prices)[0].suggested === 13.5, "…and the suggestion follows: the later unpaid draft at 30 no longer blocks or distorts it");
const single = [...base3, vOld];
t(JSON.stringify(rateProposals(rateObservations(single), prices).map(x => x.suggested)) === JSON.stringify(rateProposals(rateObservations(single, { statements: [paidFor("v-old")] }), prices).map(x => x.suggested)) && rateIntel(rateObservations(single), prices).get("tile|sqft").median === rateIntel(rateObservations(single, { statements: [paidFor("v-old")] }), prices).get("tile|sqft").median, "with one version per job the status changes only the label, not the median or the suggestion");

// history and suggestions read the same evidence: a job with one line priced by its rate and one decided by a minimum price
const mixMin = ["x1", "x2", "x3"].map(id => est(id, [own("tile", 10, 13), li("tile", 1, 10, { minPrice: 900 })]));
const mmObs = rateObservations(mixMin), mmIntel = rateIntel(mmObs, prices).get("tile|sqft"), mmProp = rateProposals(mmObs, prices);
t(mmObs.every(x => x.base === 13 && x.ownBase === 13 && !x.minTopUp && x.minPartial), "the line decided by a minimum price is left out of the rate; the other line still counts");
t(mmIntel.enough && mmIntel.median === 13 && mmIntel.minTopUps === 0 && mmProp.length === 1 && mmProp[0].suggested === 13, "history shows a median of 13 from three estimates and the suggestion says 13: no contradiction");
const allMin = ["y1", "y2", "y3"].map(id => est(id, [own("tile", 1, 13, { minPrice: 900 }), li("tile", 1, 10, { minPrice: 900 })]));
t(rateObservations(allMin).every(x => x.minTopUp && !x.minPartial) && !rateIntel(rateObservations(allMin), prices).get("tile|sqft").enough && !rateProposals(rateObservations(allMin), prices).length, "when every line was decided by a minimum price: no median and no suggestion — again the same answer in both places");
for (const set of [mixMin, allMin, mixed, saved]) { const ob = rateObservations(set), it = rateIntel(ob, prices).get("tile|sqft"); t(!rateProposals(ob, prices).length || (it.enough && it.median !== null), "a suggestion never appears where the history says there is not enough data"); }

// --- Good / Better / Best: only the variant the client chose is evidence
const T = (chosen) => ({ enabled: true, names: ["Good", "Better", "Best"], mult: [1, 1.4, 2], ...(chosen === undefined ? {} : { chosen }) });
const tiered = (id, chosen) => est(id, [own("tile", 10, 10, { tiers: [0] }), own("tile", 10, 15, { tiers: [1] }), own("tile", 10, 20, { tiers: [2] }), own("paint", 100, 3)], { tiers: T(chosen) });
const pricesT = [{ id: "tile", name: "Tile floor", aliases: [], unit: "sqft", rate: 12 }, { id: "paint", name: "Paint", aliases: [], unit: "sqft", rate: 2 }];
for (const [c, rate] of [[0, 10], [1, 15], [2, 20]]) {
  const ob = rateObservations(["t1", "t2", "t3"].map(id => tiered(id + c, c)));
  const it = rateIntel(ob, pricesT).get("tile|sqft"), pp = rateProposals(ob, pricesT).find(x => x.taskId === "tile");
  t(it.count === 3 && it.median === rate && it.min === rate && it.max === rate, `variant ${c} chosen: history shows only its rate (${rate}), not a blend`);
  t(pp && pp.suggested === rate, `variant ${c} chosen: the suggestion is ${rate}`);
}
const noPick = rateObservations(["n1", "n2", "n3"].map(id => tiered(id, undefined)));
t(!noPick.some(x => x.taskId === "tile") && !rateProposals(noPick, pricesT).some(x => x.taskId === "tile"), "no variant chosen: mutually exclusive rates are not used at all — no history entry, no suggestion");
t(noPick.filter(x => x.taskId === "paint").length === 3 && rateProposals(noPick, pricesT).find(x => x.taskId === "paint").suggested === 3, "…while a line present in all three variants still counts");
const offT = rateObservations(["o1", "o2", "o3"].map(id => ({ ...tiered(id, 1), tiers: { ...T(1), enabled: false } })));
t(rateIntel(offT, pricesT).get("tile|sqft").median === 15 && rateIntel(offT, pricesT).get("tile|sqft").count === 3, "variants switched off: the estimate is read as an ordinary one (all lines)");
t(rateObservations([{ ...tiered("bad", 7) }]).every(x => x.taskId !== "tile"), "an invalid chosen index is treated as «not chosen»");
const disc = rateObservations([est("d1", [own("tile", 10, 10, { tiers: [0] }), own("tile", 10, 30, { tiers: [2] })], { tiers: T(0), discountType: "amount", discountValue: 50 })])[0];
t(disc.base === 10 && disc.discount === 0.5, "the discount share is taken against the chosen variant's labor, not all variants together");
const matOnly = rateObservations([est("mm", [own("tile", 10, 10, { materialRate: 5 })], { tiers: T(2) })])[0];
t(matOnly.base === 10 && matOnly.charged === 10, "the variant multiplier touches materials only; the labor rate is unchanged");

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

// --- "below my usual": one rule, base rates, the same threshold as everything else
const three = rateIntel(rateObservations([est("u1", [li("tile", 10, 20)]), est("u2", [li("tile", 10, 20)]), est("u3", [li("tile", 10, 22)])]), prices).get("tile|sqft");
t(ENOUGH === 3 && belowUsual(three, 16) === 20 && belowUsual(three, 18) === 0 && belowUsual(three, 20) === 0, "flags a base rate more than 15% under the median of 3+ estimates");
const two = rateIntel(rateObservations([est("u1", [li("tile", 10, 20)]), est("u2", [li("tile", 10, 20)])]), prices).get("tile|sqft");
t(belowUsual(two, 5) === 0 && belowUsual(undefined, 5) === 0, "two estimates are not enough for a warning either");
const hard = rateIntel(rateObservations([est("h1", [li("tile", 10, 20, { difficulty: "difficult" })], { locationMultiplier: 1.5 }), est("h2", [li("tile", 10, 20, { difficulty: "difficult" })], { locationMultiplier: 1.5 }), est("h3", [li("tile", 10, 20, { difficulty: "difficult" })], { locationMultiplier: 1.5 })]), prices).get("tile|sqft");
t(hard.median === 20 && belowUsual(hard, 20) === 0, "difficulty and region in past estimates do not raise the bar: same base rate, no warning");
const mins = rateIntel(rateObservations([est("n1", [li("tile", 1, 20, { minPrice: 900 })]), est("n2", [li("tile", 1, 20, { minPrice: 900 })]), est("n3", [li("tile", 1, 20, { minPrice: 900 })])]), prices).get("tile|sqft");
t(!mins.enough && belowUsual(mins, 1) === 0, "estimates decided by a minimum price give no warning");

// --- re-check before saving
const chg = { taskId: "tile", unit: "sqft", expected: 10, rate: 13.5 };
let ck = checkRateChange(prices, chg);
t(ck.ok && ck.next[0].rate === 13.5 && ck.next.every(validPrice), "a valid change passes and the result satisfies validPrice");
t(validPrice(applyRate(prices, "tile", 20)[0]) && !validPrice({ ...prices[0], rate: 20 }), "the range has to widen with the rate: validPrice refuses a rate outside its own range");
t(applyRate(prices, "tile", 9)[0].rateMin === 8 && applyRate(prices, "tile", 9)[0].rateMax === 12, "a rate inside the range leaves the range alone");
t(checkRateChange(prices, { ...chg, taskId: "gone" }).reason === "missing", "job no longer in the price list");
t(checkRateChange(prices, { ...chg, unit: "each" }).reason === "unit", "unit changed since the suggestion");
t(checkRateChange(prices, { ...chg, expected: 9 }).reason === "stale", "price-list rate changed since the suggestion");
for (const bad of [0, -1, NaN, Infinity, 1e9, "abc"]) t(checkRateChange(prices, { ...chg, rate: bad }).reason === "bad", "bad number refused: " + bad);

// --- saving: fresh list, compare-and-swap, success only when the server confirmed
const port = (list, o = {}) => { const st = { list, version: "v1", writes: [] }; return { st, read: async () => { if (o.readFails) throw new Error("offline"); return { list: st.list, version: st.version }; }, write: async (next, version) => { if (o.writeFails) throw new Error("timeout"); if (o.conflict || version !== st.version) return false; if (o.silent) return undefined; st.writes.push(next); st.list = next; st.version = "v2"; return true; } }; };
let pt = port(prices); let sr = await saveRate(pt, chg);
t(sr.ok && pt.st.writes.length === 1 && pt.st.list[0].rate === 13.5, "success: one write, confirmed");
// another device changed a different job meanwhile: the fresh list is the base, that change survives
const other = prices.map(p => p.id === "paint" ? { ...p, rate: 2.75 } : p);
pt = port(other); sr = await saveRate(pt, chg);
t(sr.ok && sr.list.find(p => p.id === "paint").rate === 2.75 && sr.list[0].rate === 13.5, "a parallel change of another price is not overwritten");
pt = port(prices.map(p => p.id === "tile" ? { ...p, rate: 11 } : p)); sr = await saveRate(pt, chg);
t(!sr.ok && sr.reason === "stale" && !pt.st.writes.length && sr.list[0].rate === 11, "the same rate was changed elsewhere: nothing written, fresh list returned");
pt = port(prices, { conflict: true }); sr = await saveRate(pt, chg);
t(!sr.ok && sr.reason === "conflict" && !pt.st.writes.length, "saved by someone else between read and write: refused");
pt = port(prices, { readFails: true }); sr = await saveRate(pt, chg); t(!sr.ok && sr.reason === "error" && sr.detail === "offline", "read failure is not a success");
pt = port(prices, { writeFails: true }); sr = await saveRate(pt, chg); t(!sr.ok && sr.reason === "error" && !pt.st.writes.length, "write failure is not a success");
pt = port(prices, { silent: true }); sr = await saveRate(pt, chg); t(!sr.ok && sr.reason === "conflict", "no confirmation from the server is not a success");
pt = port(prices); sr = await saveRate(pt, { ...chg, rate: -5 }); t(!sr.ok && sr.reason === "bad" && !pt.st.writes.length, "a bad number never reaches the server");

// stored rows are written back as they are: a field another device saved is never normalised away
const catalog = [{ id: "tile", name: "Tile floor", aliases: [], unit: "sqft", rate: 10, category: "Плитка" }, { id: "bench", name: "Bench", aliases: [], unit: "each", rate: 300, category: "Ванна: обладнання" }, { id: "paint", name: "Paint", aliases: [], unit: "sqft", rate: 2, category: "Фарбування" }];
const viewFn = stored => catalog.map(d => { const own = stored.find(x => x.id === d.id); return own ? { ...d, rate: own.rate, rateMin: own.rateMin, rateMax: own.rateMax } : d; });   // drops category on purpose, like the app's presentation merge
const storedRows = [{ id: "tile", name: "Tile floor", aliases: ["floor tile"], unit: "sqft", rate: 10, rateMin: 8, rateMax: 12, note: "mine" }, { id: "bench", name: "Bench", aliases: [], unit: "each", rate: 300, category: "Інші роботи", extra: { a: 1 } }];
const benchBefore = JSON.stringify(storedRows[1]);
pt = port(storedRows); sr = await saveRate(pt, chg, viewFn);
t(sr.ok && JSON.stringify(pt.st.list[1]) === benchBefore && pt.st.list[1].category === "Інші роботи", "another job's saved category and extra fields go back untouched");
t(pt.st.list[0].rate === 13.5 && pt.st.list[0].note === "mine" && pt.st.list[0].aliases[0] === "floor tile" && pt.st.list[0].rateMax === 13.5 && pt.st.list.length === 2, "the changed row keeps its own fields; no rows are added or dropped");
t(sr.list.length === 3 && sr.list[0].rate === 13.5 && sr.stored === pt.st.list, "the screen gets the presentation list, the server got the stored rows");
pt = port(storedRows); sr = await saveRate(pt, { taskId: "paint", unit: "sqft", expected: 2, rate: 2.5 }, viewFn);
t(sr.ok && pt.st.list.length === 3 && pt.st.list[2].id === "paint" && pt.st.list[2].rate === 2.5 && JSON.stringify(pt.st.list.slice(0, 2)) === JSON.stringify(storedRows), "a job that was only a catalog default gets its own row; the rest is untouched");
pt = port(storedRows); sr = await saveRate(pt, { ...chg, expected: 9 }, viewFn);
t(!sr.ok && sr.reason === "stale" && !pt.st.writes.length, "the re-check runs on what the owner sees");
pt = port(null); sr = await saveRate(pt, { taskId: "paint", unit: "sqft", expected: 2, rate: 2.5 }, viewFn);
t(sr.ok && pt.st.list.length === 1, "an empty or missing stored list is handled");

// copy provenance survives editing and re-saving
t(copyProvenance({ copyOf: "o1", project: "x" }).copyOf === "o1" && !("copyOf" in copyProvenance({})) && !("copyOf" in copyProvenance(undefined)) && !("copyOf" in copyProvenance({ copyOf: "" })), "copyOf is carried from the stored estimate, and only when it exists");
const resave = (prev, edit) => ({ ...copyProvenance(prev), id: prev.id, client: prev.client, items: prev.items, updatedAt: "2026-12-16", ...edit });   // what currentCalc does
const c1 = { ...src, id: "c1", project: "Deck (copy)", copyOf: "o1" }, c2 = { ...src, id: "c2", project: "Deck (copy)", copyOf: "o1" };
const renamed = [src, resave(c1, { project: "Front porch" }), resave(c2, { project: "Back stairs" })];
t(renamed[1].copyOf === "o1" && rateObservations(renamed).length === 1 && !rateProposals(rateObservations(renamed), prices).length, "two copies renamed and re-saved are still one observation, no suggestion");

// --- copy groups (round 4): a stable group id that survives deletion, renaming and copy-of-copy
const dup = (from, id, x = {}) => ({ ...from, id, project: (from.project || "Estimate") + " (copy)", shareToken: undefined, copyOf: from.copyOf || from.id, updatedAt: "2026-12-16", ...x });   // what duplicateCalc does
const g0 = { ...saved[0], id: "g0", client: "grp", project: "Hall bath", updatedAt: "2026-05-01" };
const g1 = { ...dup(g0, "g1"), project: "Upstairs" }, g2 = { ...dup(g0, "g2"), project: "Powder room" }, g3 = { ...dup(g0, "g3"), project: "Basement" };
t(rateObservations([g0, g1, g2, g3]).length === 1, "three renamed copies and the original: one observation");
t(rateObservations([g1, g2, g3]).length === 1 && !rateProposals(rateObservations([g1, g2, g3]), prices).length, "1. original deleted, three renamed copies: still one observation, no suggestion");
const gg = dup(g1, "gg", { project: "Attic" }), ggg = dup(gg, "ggg", { project: "Garage" });
t(gg.copyOf === "g0" && ggg.copyOf === "g0", "a copy of a copy inherits the group of the first original");
t(rateObservations([g0, g1, gg, ggg]).length === 1 && rateObservations([gg, ggg]).length === 1 && rateObservations([g1, ggg]).length === 1, "2. copy of a copy: one observation, with or without the links in between");
t(rateObservations([{ ...g1, copyOf: "g0" }, { ...g2, id: "h2", copyOf: "g1" }, { ...g3, id: "h3", copyOf: "h2" }]).length === 1, "older parent-to-parent links are followed as far as they exist");
const ind = [est("i1", [own("tile", 10, 13)]), est("i2", [own("tile", 10, 13.5)]), est("i3", [own("tile", 10, 14)])];
t(rateObservations(ind).length === 3 && rateProposals(rateObservations(ind), prices).length === 1, "3. three truly independent estimates: three observations");
const sameClient = ["Kitchen", "Deck", "Garage"].map((pr, i) => ({ ...saved[0], id: "sc" + i, client: "one client", project: pr, updatedAt: "2026-0" + (i + 1) + "-01" }));
t(rateObservations(sameClient).length === 3, "independent jobs of one client are not merged");
t(rateObservations([g0, dup(g0, "gx", { client: "someone else" })]).length === 2, "a copy made for another client is its own job");
const again = [...ind, { ...ind[0], updatedAt: "2026-12-16" }, { ...ind[0], updatedAt: "2026-12-17", project: "renamed later" }];
t(rateObservations(again).filter(x => x.client === ind[0].client).length === 1 && rateObservations(again).length === 3, "4. saving the same estimate again (even renamed) does not add an observation");
const legacy = [{ ...saved[0], id: "l1", client: "old", project: "Tub" }, { ...saved[0], id: "l2", client: "old", project: "Tub (copy)" }, { ...saved[0], id: "l3", client: "old", project: "Shower" }, { ...saved[0], id: "l4", client: "", project: "" }];
t(rateObservations(legacy).length === 3 && legacy.every(e => !("copyOf" in e)), "5. old estimates without a group id still work: suffix copies merge, the rest stay separate");
t(rateObservations([...legacy, dup(legacy[0], "l5", { project: "Tub v2" })]).length === 3, "old and new copy marks of one job land in one group");

// --- old estimates after a price-list update
const frozen = JSON.stringify(saved), totals = saved.map(e => JSON.stringify(computeCalcTotals(e.items, 1, true)));
pt = port(prices); await saveRate(pt, chg);
t(JSON.stringify(saved) === frozen && saved.every((e, i) => JSON.stringify(computeCalcTotals(e.items, 1, true)) === totals[i]), "saved estimates and their totals are identical after the price list changed");

// --- both interface languages are complete
const flat = (o, pre = "") => Object.entries(o).flatMap(([k, v]) => v && typeof v === "object" ? flat(v, pre + k + ".") : [pre + k]);
t(JSON.stringify(flat(PI_TEXT.uk).sort()) === JSON.stringify(flat(PI_TEXT.en).sort()), "Ukrainian and English have the same set of texts");
t(flat(PI_TEXT.en).every(k => { const v = k.split(".").reduce((o, x) => o[x], PI_TEXT.en); const txt = typeof v === "function" ? v("x", 3, "y", "z", "w") : v; return txt && !/[А-Яа-яІіЇїЄєҐґ]/.test(txt); }), "no Ukrainian left in the English texts");
t(flat(PI_TEXT.uk).every(k => { const v = k.split(".").reduce((o, x) => o[x], PI_TEXT.uk); return typeof v === "function" ? !!v("x", 3, "y", "z", "w") : !!v; }), "no empty Ukrainian text");

// --- rejected suggestions are kept per account
const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
saveDismissed("user-1", { x: "2026-12-15" });
t(loadDismissed("user-1").x === "2026-12-15" && !loadDismissed("user-2").x && !Object.keys(loadDismissed(null)).length, "rejections of one account are invisible to another");
store["qc-price-intel:user-3"] = "[1,2]"; t(!Object.keys(loadDismissed("user-3")).length, "broken stored data is ignored");
console.log(`price intelligence: ${n} checks passed`);
