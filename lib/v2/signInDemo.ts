// QuoteMaister 2.0 — sign-in (inventory S01), demo. Nothing here signs anyone in: no Supabase, no OAuth, no tokens,
// no network. It mirrors what the current sign-in in components/QuoteCraftApp.tsx asks for and answers, so the new
// screen can be judged before it is connected to that same logic (which stays unchanged — a protected area):
//   e-mail + password required ("Введи email і пароль."); a banned account gets its own message; the e-mail link is
//   only for existing accounts (shouldCreateUser: false) and a quick second request is told to wait; password reset
//   needs only the e-mail; a new account may need to confirm its e-mail; Apple and Google start the provider's page.
// The outcomes below are a fixed demo script, not a copy of server rules.
import { L } from "./i18n";

/** The one demo account (fictional). */
export const DEMO_ACCOUNT = { email: "owner@example.com", password: "demo-pass-2026" } as const;
/** A fictional account that shows the "access closed" answer. */
export const DEMO_BLOCKED = "blocked@example.com";
/** Seconds before a second e-mail link may be sent (demo). */
export const LINK_WAIT_S = 60;
/** Demo minimum for a new password; in the app the sign-in service's own password rules decide. */
export const DEMO_MIN_PASSWORD = 8;

export type Mode = "signin" | "link" | "reset" | "signup";
export type Outcome =
  | { ok: true; kind: "signed-in" | "link-sent" | "reset-sent" | "confirm-email" }
  | { ok: false; field?: "email" | "password"; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normEmail = (s: string) => s.trim().toLowerCase();
export const validEmail = (s: string) => s.length <= 254 && EMAIL.test(normEmail(s));

export const MSG = {
  needBoth: L("Enter your e-mail and password."),
  needEmail: L("Enter your e-mail."),
  badEmail: L("Enter a valid e-mail address."),
  wrong: L("The e-mail or password is not right."),
  blocked: L("Access to the app is closed. Contact the administrator."),
  wait: L("A link was already sent — wait a minute and check your e-mail (and Spam)."),
  noAccount: L("We could not send a link to this e-mail. Check it, or create a company account."),
  short: L("Use at least {min} characters for the password."),
} as const;

export function signIn(email: string, password: string): Outcome {
  if (!email.trim() || !password) return { ok: false, field: !email.trim() ? "email" : "password", message: MSG.needBoth };
  if (!validEmail(email)) return { ok: false, field: "email", message: MSG.badEmail };
  const e = normEmail(email);
  if (e === DEMO_BLOCKED) return { ok: false, message: MSG.blocked };
  if (e === DEMO_ACCOUNT.email && password === DEMO_ACCOUNT.password) return { ok: true, kind: "signed-in" };
  return { ok: false, field: "password", message: MSG.wrong };
}

/** E-mail link: only for an existing account; a second request within LINK_WAIT_S seconds is asked to wait. */
export function sendLink(email: string, nowMs: number, lastSentMs: number | null): Outcome {
  if (!email.trim()) return { ok: false, field: "email", message: MSG.needEmail };
  if (!validEmail(email)) return { ok: false, field: "email", message: MSG.badEmail };
  if (lastSentMs !== null && nowMs - lastSentMs < LINK_WAIT_S * 1000) return { ok: false, message: MSG.wait };
  if (normEmail(email) !== DEMO_ACCOUNT.email) return { ok: false, field: "email", message: MSG.noAccount };
  return { ok: true, kind: "link-sent" };
}

/** Password reset: the same answer whether or not the e-mail has an account (never tells which e-mails exist). */
export function sendReset(email: string): Outcome {
  if (!email.trim()) return { ok: false, field: "email", message: MSG.needEmail };
  if (!validEmail(email)) return { ok: false, field: "email", message: MSG.badEmail };
  return { ok: true, kind: "reset-sent" };
}

/** New company account: e-mail and password; then the e-mail is confirmed and the first-run set-up opens. The same
 *  answer for an e-mail that already has an account, so the screen never tells which e-mails exist. */
export function signUp(email: string, password: string): Outcome {
  if (!email.trim() || !password) return { ok: false, field: !email.trim() ? "email" : "password", message: MSG.needBoth };
  if (!validEmail(email)) return { ok: false, field: "email", message: MSG.badEmail };
  if (password.length < DEMO_MIN_PASSWORD) return { ok: false, field: "password", message: MSG.short };
  return { ok: true, kind: "confirm-email" };
}

/** Seconds left before another e-mail link (0 = may send). */
export const waitLeft = (nowMs: number, lastSentMs: number | null) => (lastSentMs === null ? 0 : Math.max(0, Math.ceil((LINK_WAIT_S * 1000 - (nowMs - lastSentMs)) / 1000)));
