// QuoteMaister 2.0 — the owner's project money for the length of a visit (sample data, in memory only).
// One store so that a receipt imported, moved or dictated on one screen shows up in the project on another.
// It holds only the projects getProjectMoney() gives the owner of the demo company; nothing is saved or sent.
import type { Statement } from "../statement";
import { projects } from "./demo";
import { DEMO_OWNER_CTX, getProjectMoney } from "./projectMoney";

export type Projects = Record<string, Statement>;
let state: Projects | null = null;
const subs = new Set<() => void>();
const init = (): Projects => {
  if (!state) {
    const s: Projects = {};
    for (const p of projects) { const m = getProjectMoney(DEMO_OWNER_CTX, p.id); if (m) s[p.id] = m; }
    state = s;
  }
  return state;
};
export const moneyStore = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  snapshot: (): Projects => init(),
  get: (id: string): Statement | null => init()[id] || null,
  /** replace the whole set (after an import, a move or a voice entry) */
  setAll(next: Projects) { state = next; subs.forEach(f => f()); },
  set(id: string, s: Statement) { state = { ...init(), [id]: s }; subs.forEach(f => f()); },
  /** tests only */
  reset() { state = null; },
};
