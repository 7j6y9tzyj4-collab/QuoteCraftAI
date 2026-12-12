// QuoteMaister 2.0 — shopping lists per project (inventory W08), sample source records. Read on the server (portalData)
// and on the owner's screens. A record carries office-only fields (estimated cost, supplier note) that are never part
// of the helper's DTO. In the current application the list lives in the shop_items table (lib/shop.ts), and dictated
// text is split into separate items by AI on the server; the preview keeps a plain split as the stand-in.
import { DEMO_TENANT, projects } from "./demo";

export type SourceShopItem = { id: string; tenantId: string; projectId: string; text: string; done: boolean; by: string; estCost?: number; supplierNote?: string };
export const shopItems: SourceShopItem[] = [
  { id: "sh1", tenantId: DEMO_TENANT, projectId: "p-master", text: "Schluter edge trim, brushed nickel ×4", done: false, by: "Office", estCost: 96, supplierNote: "Floor & Decor contractor price" },
  { id: "sh2", tenantId: DEMO_TENANT, projectId: "p-master", text: "Grout, warm grey, 25 lb", done: true, by: "Mark", estCost: 28 },
  { id: "sh3", tenantId: DEMO_TENANT, projectId: "p-master", text: "Silicone, clear ×2", done: false, by: "Mark", estCost: 18 },
  { id: "sh4", tenantId: DEMO_TENANT, projectId: "p-kitchen", text: "Tile spacers 1/8 in", done: false, by: "Office", estCost: 9 },
  { id: "sh5", tenantId: DEMO_TENANT, projectId: "p-kitchen", text: "Thinset, 50 lb ×2", done: false, by: "Luis", estCost: 56 },
  { id: "sh6", tenantId: DEMO_TENANT, projectId: "p-shower", text: "Shower niche kit 12×24", done: false, by: "Office", estCost: 140, supplierNote: "Chen shower — not assigned to Mark" },
  { id: "sh7", tenantId: "t-other", projectId: "p-master", text: "Another company's item", done: false, by: "Other", estCost: 1 },
];

/** The owner's view of a project's list (same company only). Office fields stay on the owner's side. */
export function ownerShopItems(ctx: { role: string; tenantId: string }, projectId: string) {
  const p = projects.find(x => x.id === projectId);
  if (!p || ctx.role !== "owner" || !ctx.tenantId || ctx.tenantId !== p.tenantId) return null;
  return shopItems.filter(i => i.tenantId === ctx.tenantId && i.projectId === projectId).map(i => ({ id: i.id, text: i.text, done: i.done, by: i.by }));
}
