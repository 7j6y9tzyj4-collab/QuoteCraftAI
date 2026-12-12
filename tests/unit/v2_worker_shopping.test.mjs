// tsx tests/unit/v2_worker_shopping.test.mjs — QuoteMaister 2.0 helper's shopping list (W08): the helper gets the lists
// of his own projects only, without office fields; ticks, additions and clearing are shared with the owner for the
// visit; duplicates and empty input are refused; dictated text is split the way AI will replace later.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const keys = o => Object.keys(o).sort().join();

const D = await import("../../lib/v2/dto.ts");
const P = await import("../../lib/v2/portalData.ts");
const SD = await import("../../lib/v2/shopDemo.ts");
const SS = await import("../../lib/v2/shopStore.ts");
const PM = await import("../../lib/v2/projectMoney.ts");
const demo = await import("../../lib/v2/demo.ts");

// ---------- 1. the helper's DTO: own projects, allow-listed fields, nothing from the office ----------
const data = P.getWorkerPortalData(P.DEMO_WORKER_CTX);
const ids = data.shopping.map(s => s.projectId).sort().join();
t(ids === data.jobs.map(j => j.id).sort().join() && ids === "p-kitchen,p-master,p-stairs", "one list per job of the helper (Mark: master bath, kitchen, stairway)");
for (const l of data.shopping) {
  t(keys(l) === [...D.WORKER_SHOP_LIST_FIELDS].sort().join(), "list has exactly the allow-listed fields: " + l.projectId);
  for (const i of l.items) t(keys(i) === [...D.WORKER_SHOP_ITEM_FIELDS].sort().join(), "item has exactly id, text, done, by: " + i.id);
}
const json = JSON.stringify(data.shopping);
t(!/estCost|supplierNote|contractor price|Floor & Decor|\b96\b|Shower niche|Another company/.test(json), "no cost, supplier note, unassigned project or other company in the helper's lists");
t(data.shopping.find(l => l.projectId === "p-master").items.map(i => i.id).join() === "sh1,sh2,sh3", "the master bath list holds this company's items only");
const luis = P.getWorkerPortalData({ role: "worker", tenantId: demo.DEMO_TENANT, workerId: "w-luis" });
t(luis.shopping.map(s => s.projectId).sort().join() === "p-kitchen,p-master", "another helper gets the lists of his own projects");
t(D.toWorkerShopLists({ role: "client", tenantId: demo.DEMO_TENANT, clientId: "c-reyes" }, data.jobs, SD.shopItems).length === 0 && D.toWorkerShopLists({ role: "worker", tenantId: "", workerId: "w-mark" }, data.jobs, SD.shopItems).length === 0, "a client or an empty company gets no lists");
t(D.toWorkerShopLists({ role: "worker", tenantId: "t-other", workerId: "w-mark" }, [{ id: "p-master", title: "x" }], SD.shopItems)[0].items.every(i => i.id === "sh7"), "items are filtered by the session's company");
t(P.getWorkerPortalData({ role: "worker", tenantId: "t-other", workerId: "w-mark" }) === null, "a helper of another company gets no portal at all");
t(P.getClientPortalData(P.DEMO_CLIENT_CTX).shopping === undefined && !/shopping/.test(JSON.stringify(Object.keys(P.getClientPortalData(P.DEMO_CLIENT_CTX)))), "the client portal has no shopping lists");
// the helper's portal still carries no finances
const all = JSON.stringify(data);
t(!/contract|expenses|profit|"payments"|laborRate|rate"/.test(all), "the helper's portal payload has no company finances");

// ---------- 2. owner view: same company only ----------
t(SD.ownerShopItems(PM.DEMO_OWNER_CTX, "p-shower").length === 1 && SD.ownerShopItems({ role: "owner", tenantId: "t-other" }, "p-master") === null && SD.ownerShopItems(P.DEMO_WORKER_CTX, "p-master") === null, "the owner sees every list of his company; nobody else gets the owner view");
t(!SD.ownerShopItems(PM.DEMO_OWNER_CTX, "p-master").some(i => i.id === "sh7"), "another company's item is not in the owner's list");

// ---------- 3. splitting dictated or typed text (the AI stand-in) ----------
const sp = SS.splitShopText;
t(sp("Grout, silicone; spacers\nthinset").join("|") === "Grout|silicone|spacers|thinset", "lines, commas and semicolons separate items");
t(sp("Затирка 2,5 кг, силікон").join("|") === "Затирка 2,5 кг|силікон" && sp("Fuga 2,5 kg; silikon").join("|") === "Fuga 2,5 kg|silikon", "a decimal comma inside a number is kept");
t(sp("  ,, ;\n ").length === 0 && sp("x".repeat(300))[0].length === 120, "empty pieces are dropped; an item is at most 120 characters");
t(/export function splitShopText\(text: string\): string\[\]/.test(read("lib/v2/shopStore.ts")), "the split keeps the shape the server's AI split will have (text in, items out)");

// ---------- 4. the shared list: add, duplicates, tick, clear ----------
{
  SS.shopStore.reset();
  const init = data.shopping.find(l => l.projectId === "p-master").items;
  const r1 = SS.shopStore.add("p-master", init, ["Grout, warm grey, 25 lb", "silicone, CLEAR ×2", "Plastic sheeting", "plastic  sheeting"], "Mark");
  t(r1.added === 2 && r1.skipped === 2, "an item already bought can be added again; open ones and repeats in the same input are not");
  // "Grout, warm grey, 25 lb" is bought (done) → added again; silicone open → skipped; sheeting twice → once
  const cur = SS.shopStore.get("p-master", init);
  t(cur.length === 5 && cur.at(-1).text === "Plastic sheeting" && cur.at(-1).by === "Mark" && /^shop-/.test(cur.at(-1).id), "new item keeps its text, who added it and a random id");
  const r2 = SS.shopStore.add("p-master", init, ["Grout, warm grey, 25 lb"], "Mark");
  t(r2.added === 0, "the re-added item is now open, so adding it once more is refused");
  SS.shopStore.toggle("p-master", init, "sh1"); t(SS.shopStore.get("p-master", init).find(i => i.id === "sh1").done, "ticking marks an item bought");
  SS.shopStore.toggle("p-kitchen", data.shopping.find(l => l.projectId === "p-kitchen").items, "sh1");
  t(SS.shopStore.get("p-kitchen", data.shopping.find(l => l.projectId === "p-kitchen").items).every(i => i.id !== "sh1"), "an id from another project changes nothing there");
  const removed = SS.shopStore.clearDone("p-master", init);
  t(removed === 2 && SS.shopStore.get("p-master", init).every(i => !i.done), "clearing removes the bought items only");
  t(SS.shopStore.clearDone("p-master", init) === 0, "clearing again removes nothing");
  // the owner's screen reads the same store with its own initial items → same list in the visit
  t(JSON.stringify(SS.shopStore.get("p-master", SD.ownerShopItems(PM.DEMO_OWNER_CTX, "p-master"))) === JSON.stringify(SS.shopStore.get("p-master", init)), "what the helper did, the owner sees (shared for the visit)");
  t(!/estCost|amount|price|rate/.test(read("lib/v2/shopStore.ts").replace(/\/\/[^\n]*/g, "")), "the shared store holds no money fields");
}

// ---------- 5. where the code runs ----------
const jobs = read("app/v2/worker/jobs/page.tsx"), list = read("components/v2/ShopList.tsx");
t(!/shopDemo|lib\/v2\/demo|projectMoney|moneyStore/.test(jobs + list), "the helper's screens and the shared list import no owner data");
t(/receiptsHref="\/v2\/worker\/receipts"/.test(jobs), "the helper can go from the list to adding a receipt");
t(/disabled=\{parts\.length === 0\}/.test(list), "empty input cannot be added");
t(/shopping: toWorkerShopLists\(ctx, jobs, shopItems\)/.test(read("lib/v2/portalData.ts")), "the server builds the lists from the helper's own jobs");

console.log(`v2 worker shopping: ${n} checks passed (own projects only, no office fields, shared ticks, duplicates, decimal commas)`);
