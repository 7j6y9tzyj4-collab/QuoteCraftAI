// QuoteMaister 2.0 — job sign-off on sample data (inventory P16). The client signs with a finger on a link.
// In the current application the link is a row of shared_quotes with a token (lib/signoffLink.ts, which talks to the
// database, so the preview does not import it). Here the "link" is only a state in memory; nothing is created or sent.
// Access: the owner of the same company, or the client whose project it is. Nothing about money is in it.
// The client gets this through a Server Component, so other projects never reach the client's browser.
import type { AccessCtx } from "./dto";
import { projects } from "./demo";
import { portal } from "./demo2";
import { DEMO_CLIENT_CTX } from "./portalData";
import type { OwnerCtx } from "./projectMoney";
import type { SignoffState } from "./signoffStore";

export type SignoffItem = { text: string; done: boolean };
export type SignoffView = { projectId: string; project: string; items: SignoffItem[]; initial: SignoffState; clientPreview: boolean };

const ITEMS: Record<string, SignoffItem[]> = {
  "p-master": [
    { text: "Caulk the tub and the niche", done: true },
    { text: "Install towel bars and the robe hook", done: true },
    { text: "Touch up paint by the door", done: false },
  ],
  "p-kitchen": [
    { text: "Grout and seal the floor", done: false },
    { text: "Reinstall the toe-kick", done: false },
  ],
  "p-fire": [{ text: "Final coat on the accent wall", done: true }],
};
const INITIAL: Record<string, SignoffState> = { "p-master": { status: "sent" }, "p-fire": { status: "signed", name: "Michael Turner", at: "2026-10-30", open: 0 } };

function view(projectId: string, title: string): SignoffView {
  // the preview's client portal shows one client's project; only that project can be opened "as the client"
  return { projectId, project: title, items: (ITEMS[projectId] || []).map(i => ({ ...i })), initial: { ...(INITIAL[projectId] || { status: "none" }) }, clientPreview: projectId === portal.projectId };
}
export function getOwnerSignoff(ctx: OwnerCtx | AccessCtx, projectId: string): SignoffView | null {
  const p = projects.find(x => x.id === projectId);
  return p && ctx.role === "owner" && !!ctx.tenantId && ctx.tenantId === p.tenantId ? view(p.id, p.title) : null;
}
export function getClientSignoff(ctx: OwnerCtx | AccessCtx, projectId: string): SignoffView | null {
  const p = projects.find(x => x.id === projectId);
  return p && ctx.role === "client" && !!ctx.tenantId && !!ctx.clientId && ctx.tenantId === p.tenantId && ctx.clientId === p.clientId ? view(p.id, p.title) : null;
}

/** The sign-off the demo client's portal shows, built on the server with the portal's own session (the same
 *  DEMO_CLIENT_CTX and project as app/v2/client/layout.tsx). */
export function clientPortalSignoff(): SignoffView | null {
  return getClientSignoff(DEMO_CLIENT_CTX, portal.projectId);
}
