// QuoteMaister 2.0 — shopping-list state for the length of a visit (inventory W08). It holds only list items
// (text, ticked, who added) per project id — no cost or office field — so the helper's pages and the owner's pages
// can share it: what the helper ticks, the owner sees, and the other way round. Nothing is saved or sent.
export type ShopItem = { id: string; text: string; done: boolean; by: string };

let state: Record<string, ShopItem[]> = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Splits typed or dictated text into items: one per line, comma or semicolon. In the app the dictated text is split
 *  by AI on the server (lib/shop.ts); this is the preview's stand-in with the same input and output. */
export function splitShopText(text: string): string[] {
  // a comma between two digits is a decimal comma ("2,5 kg"), not a separator
  return text.split(/[\n;]+|(?<!\d),|,(?!\d)/).map(x => x.replace(/\s+/g, " ").trim()).filter(x => x.length > 0).map(x => x.slice(0, 120));
}

export const shopStore = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  version: () => state,
  get: (projectId: string, initial: ShopItem[]) => state[projectId] || initial,
  /** adds items; an item already on the list and not bought yet (same words, any case) is not added again */
  add(projectId: string, initial: ShopItem[], texts: string[], by: string) {
    const cur = shopStore.get(projectId, initial);
    const open = new Set(cur.filter(i => !i.done).map(i => norm(i.text)));
    const fresh: ShopItem[] = [];
    for (const t of texts) { const k = norm(t); if (!k || open.has(k)) continue; open.add(k); fresh.push({ id: "shop-" + crypto.randomUUID(), text: t, done: false, by }); }
    if (fresh.length) { state = { ...state, [projectId]: [...cur, ...fresh] }; emit(); }
    return { added: fresh.length, skipped: texts.length - fresh.length };
  },
  toggle(projectId: string, initial: ShopItem[], id: string) {
    const cur = shopStore.get(projectId, initial);
    if (!cur.some(i => i.id === id)) return;
    state = { ...state, [projectId]: cur.map(i => (i.id === id ? { ...i, done: !i.done } : i)) }; emit();
  },
  /** removes the bought items */
  clearDone(projectId: string, initial: ShopItem[]) {
    const cur = shopStore.get(projectId, initial);
    if (!cur.some(i => i.done)) return 0;
    state = { ...state, [projectId]: cur.filter(i => !i.done) }; emit();
    return cur.filter(i => i.done).length;
  },
  reset() { state = {}; },
};
