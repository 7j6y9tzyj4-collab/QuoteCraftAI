// Native side of Sign in with Apple / Google (ASWebAuthenticationSession).
// The gate allows one attempt at a time, only in owner mode, only from our exact site origin,
// and before handing the callback back it re-checks: same attempt, still owner mode, still our origin,
// same page load (epoch — bumped on navigation / reload / sign-out / mode change / unmount).
import { parseCallbackUrl, parseOAuthRequest } from "./oauthRules";
export { OAUTH_RETURN, parseOAuthRequest, parseCallbackUrl, authorizeProvider, strictQuery } from "./oauthRules";

export type ShellCtx = { mode: "owner" | "worker" | null; origin: string; epoch: number };
export type Delivery = { nonce: string; url: string; type: string };

export class NativeOAuthGate {
  private pending: { nonce: string; epoch: number } | null = null;
  constructor(private trusted: readonly string[]) {}
  get active() { return this.pending !== null; }
  private ok(ctx: ShellCtx) { return ctx.mode === "owner" && this.trusted.includes(ctx.origin); }

  // Synchronous: the slot is taken before any await, so a second request cannot start in parallel.
  begin(msg: string, ctx: ShellCtx): { nonce: string; url: string } | null {
    if (this.pending || !this.ok(ctx)) return null;
    const r = parseOAuthRequest(msg);
    if (!r) return null;
    this.pending = { nonce: r.nonce, epoch: ctx.epoch };
    return { nonce: r.nonce, url: r.url };
  }

  // After the system sheet closes. Returns what may be dispatched to the page, or null (drop silently).
  finish(nonce: string, type: string, resultUrl: string | undefined, ctx: ShellCtx): Delivery | null {
    const p = this.pending;
    if (!p || p.nonce !== nonce) return null;
    this.pending = null;
    if (!this.ok(ctx) || ctx.epoch !== p.epoch) return null;
    const url = type === "success" && resultUrl && parseCallbackUrl(resultUrl) ? resultUrl : "";
    return { nonce, url, type: url ? "success" : type === "success" ? "rejected" : type };
  }

  cancel(): boolean { const had = this.pending !== null; this.pending = null; return had; }
}

// Kept for callers/tests: the exact callback string, or "".
export function exactCallback(url: string): string { return parseCallbackUrl(url) ? url : ""; }
