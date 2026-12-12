// QuoteMaister 2.0 — a client's link (inventory C04), demo. Follows the current server exactly, without touching it:
// a link opens only while it is not switched off and not past its end date (app/q/[token], api/quote-view,
// api/quote-accept and api/pay all filter `revoked_at is null` and `expires_at is null or later than now`);
// api/share-link "revoke" switches a link off, "rotate" makes a new link with the same content for a year and
// switches the old one off at the same moment. Here links are samples held for this visit only: their tokens start
// with "demo-", the address is a placeholder that opens nothing, and nothing is sent to a server.

export const LINK_DAYS = 365;                         // api/share-link "rotate": a new link lasts a year
export const DEMO_LINK_BASE = "https://quotemaister.example/q/";
const DAY = 864e5;

export type ClientLink = {
  token: string; clientId: string;
  createdAt: string; expiresAt: string | null;        // ISO; null = no end date (older links)
  revokedAt: string | null;                           // when it was switched off
  replacedBy: string | null;                          // token of the link that replaced it
};
export type LinkStatus = "active" | "off" | "replaced" | "expired";

/** The server's rule, word for word: opens only when not switched off and not past its end date. */
export function canOpen(l: ClientLink | null | undefined, now: Date): boolean {
  if (!l) return false;
  if (l.revokedAt !== null) return false;
  return l.expiresAt === null || Date.parse(l.expiresAt) > now.getTime();
}

/** What the owner sees: a replaced link is a switched-off link that has a successor. */
export function linkStatus(l: ClientLink, now: Date): LinkStatus {
  if (l.revokedAt !== null) return l.replacedBy ? "replaced" : "off";
  return canOpen(l, now) ? "active" : "expired";
}

export const linkUrl = (l: ClientLink) => DEMO_LINK_BASE + encodeURIComponent(l.token);

/** A sample token: "demo-" and 12 lowercase letters or digits from the given random source. Never a real token. */
export function demoToken(random: () => string): string {
  const tail = random().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12);
  if (tail.length < 12) throw new Error("not enough randomness for a demo token");
  return `demo-${tail}`;
}

export function newLink(clientId: string, now: Date, random: () => string): ClientLink {
  return { token: demoToken(random), clientId, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + LINK_DAYS * DAY).toISOString(), revokedAt: null, replacedBy: null };
}

/** The client's links, newest first; the current one is the newest that can open. */
export function currentLink(links: ClientLink[], clientId: string, now: Date): ClientLink | null {
  return mine(links, clientId).find(l => canOpen(l, now)) ?? null;
}
const mine = (links: ClientLink[], clientId: string) => links.filter(l => l.clientId === clientId).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.token.localeCompare(a.token));
export const history = mine;

/** Create a link — only when the client has none that opens (one working link per client). */
export function create(links: ClientLink[], clientId: string, now: Date, random: () => string): ClientLink[] {
  if (currentLink(links, clientId, now)) return links;
  return [...links, newLink(clientId, now, random)];
}

/** Switch a link off. Only the owner's own client's link; already off stays as it was (first time kept). */
export function switchOff(links: ClientLink[], clientId: string, token: string, now: Date): ClientLink[] {
  return links.map(l => (l.token === token && l.clientId === clientId && l.revokedAt === null ? { ...l, revokedAt: now.toISOString() } : l));
}

/** Replace: a new link for the same client, and the old one switched off at the same moment. Any of the client's
 *  links can be replaced (as on the server); if it was already off, it keeps its first switch-off time. */
export function replace(links: ClientLink[], clientId: string, token: string, now: Date, random: () => string): { links: ClientLink[]; fresh: ClientLink | null } {
  const old = links.find(l => l.token === token && l.clientId === clientId);
  if (!old) return { links, fresh: null };
  const fresh = newLink(clientId, now, random);
  const at = now.toISOString();
  // every other link of this client that still opens is switched off too: only the new one works afterwards
  const next = links.map(l => (l.clientId !== clientId ? l : l.token === token ? { ...l, revokedAt: l.revokedAt ?? at, replacedBy: fresh.token } : canOpen(l, now) ? { ...l, revokedAt: at } : l));
  return { links: [...next, fresh], fresh };
}

/** What opening a link would do: the record if it opens, null otherwise (unknown, off, replaced or past its date). */
export function open(links: ClientLink[], token: string, now: Date): ClientLink | null {
  const l = links.find(x => x.token === token);
  return canOpen(l, now) ? l! : null;
}

/** Sample links: every demo client has one working link sent in November 2026; one client also shows an older,
 *  replaced link so every status can be seen. */
export function sampleLinks(clients: { id: string }[]): ClientLink[] {
  const out: ClientLink[] = [];
  clients.forEach((c, i) => {
    const sent = `2026-11-${String(2 + (i % 27)).padStart(2, "0")}`;
    const created = `${sent}T15:00:00.000Z`;
    const token = `demo-${c.id.replace(/[^a-z0-9]/g, "").slice(0, 8).padEnd(8, "0")}${String(i).padStart(4, "0")}`;
    if (i === 1) {
      const older = `demo-old${c.id.replace(/[^a-z0-9]/g, "").slice(0, 5).padEnd(5, "0")}${String(i).padStart(4, "0")}`;
      out.push({ token: older, clientId: c.id, createdAt: created, expiresAt: new Date(Date.parse(created) + LINK_DAYS * DAY).toISOString(), revokedAt: `${sent}T18:00:00.000Z`, replacedBy: token });
      out.push({ token, clientId: c.id, createdAt: `${sent}T18:00:00.000Z`, expiresAt: new Date(Date.parse(`${sent}T18:00:00.000Z`) + LINK_DAYS * DAY).toISOString(), revokedAt: null, replacedBy: null });
    } else out.push({ token, clientId: c.id, createdAt: created, expiresAt: new Date(Date.parse(created) + LINK_DAYS * DAY).toISOString(), revokedAt: null, replacedBy: null });
  });
  return out;
}

// ---- this visit's links (in memory; a reload starts again from the samples) ----
type Listener = () => void;
let state: ClientLink[] | null = null;
const listeners = new Set<Listener>();
export const linkStore = {
  get(seed: () => ClientLink[]): ClientLink[] { if (!state) state = seed(); return state; },
  set(next: ClientLink[]) { state = next; listeners.forEach(f => f()); },
  subscribe(f: Listener) { listeners.add(f); return () => { listeners.delete(f); }; },
  reset() { state = null; listeners.forEach(f => f()); },
};
