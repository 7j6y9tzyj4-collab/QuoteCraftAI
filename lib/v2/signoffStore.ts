// QuoteMaister 2.0 — sign-off state for the length of a visit (inventory P16). Holds no project, client or money data,
// so both the owner's screens and the client's page can use it: only "sent / signed by whom, when" per project id.
export type SignoffState = { status: "none" | "sent" | "signed"; name?: string; at?: string; open?: number };

let state: Record<string, SignoffState> = {};
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());

export const signoffStore = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  version: () => state,
  /** the state now: what happened during this visit, else the state the page was given */
  get: (projectId: string, initial: SignoffState): SignoffState => state[projectId] || initial,
  /** owner: "send" the sign-off link (sample — no link is created) */
  send(projectId: string, initial: SignoffState) {
    if (signoffStore.get(projectId, initial).status !== "none") return false;
    state = { ...state, [projectId]: { status: "sent" } }; emit(); return true;
  },
  /** client: only a sent, unsigned sign-off can be signed, with a name; the open items at that moment are kept */
  sign(projectId: string, initial: SignoffState, name: string, today: string, open: number) {
    if (signoffStore.get(projectId, initial).status !== "sent" || !name.trim()) return false;
    state = { ...state, [projectId]: { status: "signed", name: name.trim(), at: today, open } }; emit(); return true;
  },
  reset() { state = {}; },
};
