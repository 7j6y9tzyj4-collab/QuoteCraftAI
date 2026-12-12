// QuoteMaister 2.0 — feedback (inventory S11), the user's side. The current application posts { text, screen } to
// /api/feedback, which keeps 3–3000 characters of text and 30 of screen name, stores it with the user's e-mail and
// company, and notifies the admin. The preview keeps the same rules and does not send anything: the message is shown
// under "Sent" for the visit. The admin's list (Super Admin) is a later phase (ROADMAP).
import { L } from "./i18n";

export type FeedbackKind = "problem" | "idea" | "other";
export const FEEDBACK_KINDS: { value: FeedbackKind; label: string; tag: string }[] = [
  { value: "problem", label: L("Something is not working"), tag: "[Problem]" },
  { value: "idea", label: L("An idea to improve the app"), tag: "[Idea]" },
  { value: "other", label: L("Something else"), tag: "[Other]" },
];
export const TEXT_MIN = 3, TEXT_MAX = 3000, SCREEN_MAX = 30;

const tagOf = (kind: FeedbackKind) => FEEDBACK_KINDS.find(k => k.value === kind)?.tag || "[Other]";
/** How many characters the user may write: the endpoint's limit minus the kind's tag and its space, so an accepted
 *  message always reaches the endpoint whole. */
export const bodyMax = (kind: FeedbackKind) => TEXT_MAX - tagOf(kind).length - 1;
/** The payload the current endpoint accepts. The kind travels as a tag at the start of the text, so the endpoint and
 *  the admin's list need no change; the screen name is cut to its limit. Null when the text is too short or too long —
 *  the user's text is never cut. */
export function composeFeedback(kind: FeedbackKind, text: string, screen: string): { text: string; screen: string } | null {
  const body = text.trim();
  if (body.length < TEXT_MIN || body.length > bodyMax(kind)) return null;
  return { text: `${tagOf(kind)} ${body}`, screen: screen.slice(0, SCREEN_MAX) };
}
export const textLeft = (text: string, kind: FeedbackKind) => bodyMax(kind) - text.trim().length;

// ---------- what was sent in this visit ----------
export type SentFeedback = { id: string; kind: FeedbackKind; text: string; screen: string; at: string };
let sent: SentFeedback[] = [];
const subs = new Set<() => void>();
const norm = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
export const feedbackStore = {
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
  version: () => sent,
  /** sends (in the preview: keeps) a message; the same text sent again in the visit is refused, so a double tap does
   *  not send it twice */
  send(kind: FeedbackKind, text: string, screen: string, at: string): "ok" | "short" | "duplicate" {
    const p = composeFeedback(kind, text, screen);
    if (!p) return "short";
    if (sent.some(x => norm(x.text) === norm(p.text))) return "duplicate";
    sent = [{ id: "fb-" + crypto.randomUUID(), kind, text: p.text, screen: p.screen, at }, ...sent];
    subs.forEach(f => f());
    return "ok";
  },
  reset() { sent = []; },
};
