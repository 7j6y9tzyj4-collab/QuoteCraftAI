// Sign in with Apple / Google inside the iOS app (WebView + ASWebAuthenticationSession) — page side.
// Authorization Code Flow + PKCE (S256): the system browser hands back only a one-time `code`
// (quotecraft://auth-callback?code=…); the page exchanges it with the PKCE verifier that lives only in the memory
// of a client created for this one attempt. Tokens never travel through a URL or the native bridge.
// Each attempt: random nonce (bridge binding) + its own PKCE client and flow id, single use, 10-minute timeout.
// Any cancel (sign-out, timeout, navigation, unmount, new attempt) invalidates it — a late exchange never sets a session.
// Provider `state` / Apple `nonce` are created and verified by Supabase Auth itself — not touched here.
// Nothing from the flow (code, tokens, verifier, callback URL) is ever logged.
import { NONCE_RE, OAUTH_RETURN, authorizeProvider, parseCallbackUrl, strictQuery } from "../mobile/oauthRules";

export const OAUTH_CALLBACK = OAUTH_RETURN;
export const OAUTH_ATTEMPT_TTL_MS = 10 * 60 * 1000;
export { strictQuery };

const FLOW_RE = /^[A-Za-z0-9_-]{8,128}$/;
export const isFlowId = (s: unknown): s is string => typeof s === "string" && FLOW_RE.test(s);
export const isNonce = (s: unknown): s is string => typeof s === "string" && NONCE_RE.test(s);

export function newNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
}

export type CallbackFail = { ok: false; reason: "cancel" | "bad-url" | "provider-error"; message?: string };
export type CallbackResult = { ok: true; code: string } | CallbackFail;

// Same rules as the native shell (shared module): exactly quotecraft://auth-callback?code=<code>.
export function parseCallback(url: unknown): CallbackResult {
  if (typeof url !== "string" || !url) return { ok: false, reason: "cancel" };
  const p = parseCallbackUrl(url);
  if (!p) return { ok: false, reason: "bad-url" };
  if (p.kind === "error") return { ok: false, reason: "provider-error", message: p.message };
  return { ok: true, code: p.code };
}

// The authorize URL the page may hand to the native shell (same rules as the shell).
export function isPkceAuthorizeUrl(url: string): boolean { return authorizeProvider(url) !== null; }

// ---- attempt lifecycle (pure, testable; the component only wires it to React state and window events) ----
type Session = { access_token: string; refresh_token: string };
export type PkceClient = { auth: {
  signInWithOAuth(a: { provider: "google" | "apple"; options: { redirectTo: string; skipBrowserRedirect: boolean } }): Promise<{ data: { url?: string | null; flowId?: string | null } | null; error: { message: string } | null }>;
  exchangeCodeForSession(code: string, o: { flowId: string }): Promise<{ data: { session: Session | null } | null; error: { message: string } | null }>;
  signOut(o: { scope: "local" }): Promise<unknown>;
} };
export type OAuthDeps = {
  makeClient(nonce: string): PkceClient;
  post(message: string): void;                                   // to the native shell
  setSession(s: Session): Promise<{ error: { message: string } | null }>;
  currentAccessToken(): Promise<string | null>;                 // main client's current session (to roll back only OUR session)
  signOutMainLocal(): Promise<unknown>;                          // main client: sign out this device's current session only
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(t: unknown): void;
};
export type OAuthUi = { loading: boolean; message?: string };
type Attempt = { nonce: string; flowId: string; client: PkceClient; createdAt: number; used: boolean; timer: unknown };

export class NativeOAuthController {
  private attempt: Attempt | null = null;
  private starting = false;
  private committing = false;      // setSession in flight: everything stays locked until it fully resolves
  private gen = 0;                 // bumped by every cancel: anything awaited under an older gen is discarded
  constructor(private d: OAuthDeps, private ui: (s: OAuthUi) => void) {}

  get busy() { return this.starting || this.committing || this.attempt !== null; }

  async start(provider: "google" | "apple"): Promise<"started" | "busy" | "failed" | "cancelled"> {
    if (this.busy) return "busy";
    this.starting = true;                       // taken before the first await — no parallel attempts
    this.clear();
    const g = ++this.gen;
    this.ui({ loading: true });
    const nonce = newNonce();
    let client: PkceClient;
    try {
      client = this.d.makeClient(nonce);
      const { data, error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: OAUTH_CALLBACK, skipBrowserRedirect: true } });
      if (g !== this.gen) return "cancelled";
      const flowId = data?.flowId;
      if (error || !data?.url || !isFlowId(flowId) || !isPkceAuthorizeUrl(data.url)) { this.starting = false; this.ui({ loading: false, message: "Не вдалося почати вхід." }); return "failed"; }
      const timer = this.d.setTimer(() => { if (this.attempt?.nonce === nonce) this.cancel("Час входу минув. Спробуй ще раз."); }, OAUTH_ATTEMPT_TTL_MS);
      this.attempt = { nonce, flowId, client, createdAt: this.d.now(), used: false, timer };
      this.starting = false;
      this.d.post("qc:oauth:" + nonce + ":" + data.url);
      return "started";
    } catch {
      if (g === this.gen) { this.starting = false; this.ui({ loading: false, message: "Не вдалося почати вхід." }); }
      return "failed";
    }
  }

  // Result from the native shell. Accepted only for the active, unused, unexpired attempt with the same nonce — once.
  async onCallback(detail: { nonce?: unknown; url?: unknown; type?: unknown } | null | undefined): Promise<"ignored" | "cancelled" | "error" | "signed-in" | "discarded"> {
    const a = this.attempt;
    const d = detail || {};
    if (!a || !isNonce(d.nonce) || d.nonce !== a.nonce || a.used) return "ignored";   // unsolicited / foreign / replay
    a.used = true;
    if (this.d.now() - a.createdAt > OAUTH_ATTEMPT_TTL_MS) { this.cancel("Час входу минув. Спробуй ще раз."); return "cancelled"; }
    const res = parseCallback(d.url);
    if (!res.ok) {
      const msg = res.reason === "cancel" && d.type !== "rejected" ? undefined : (res.message || "Вхід не завершено. Спробуй ще раз.");
      this.cancel(msg);
      return res.reason === "cancel" && d.type !== "rejected" ? "cancelled" : "error";
    }
    const g = this.gen;
    let session: Session | null = null, failed = false;
    try {
      const { data, error } = await a.client.auth.exchangeCodeForSession(res.code, { flowId: a.flowId });
      session = error ? null : data?.session || null;
      failed = !session;
    } catch { failed = true; }
    // cancelled (sign-out / timeout / navigation / unmount / new attempt) while exchanging → never set the session
    if (g !== this.gen || this.attempt !== a) {
      if (session) { try { await a.client.auth.signOut({ scope: "local" }); } catch { /* best effort revoke */ } }
      return "discarded";
    }
    if (failed || !session) { this.clear(); this.ui({ loading: false, message: "Вхід не завершено. Спробуй ще раз." }); return "error"; }
    // Commit: the lock is held until setSession fully resolves. If a cancel (sign-out / timeout / navigation / unmount)
    // lands meanwhile, the session we just installed is rolled back — only ours, never a newer one.
    this.committing = true;
    let installed = false, errMsg = "";
    try {
      const { error } = await this.d.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
      installed = !error; errMsg = error ? error.message : "";
    } catch { errMsg = "Вхід не завершено. Спробуй ще раз."; }
    const cancelled = g !== this.gen;
    if (cancelled) {
      if (installed) await this.rollback(a, session.access_token);
      else { try { await a.client.auth.signOut({ scope: "local" }); } catch { /* best effort revoke */ } }
      this.committing = false;
      this.ui({ loading: false });
      return "discarded";
    }
    this.committing = false;
    this.clear();
    this.ui(installed ? { loading: false } : { loading: false, message: errMsg || "Вхід не завершено. Спробуй ще раз." });
    return installed ? "signed-in" : "error";
  }

  // Undo a session installed by a cancelled attempt. If the main client still holds exactly our session, sign it out
  // on this device; if something newer is current, leave it alone and revoke ours through the attempt's own client.
  private async rollback(a: Attempt, ourToken: string) {
    let current: string | null = null;
    try { current = await this.d.currentAccessToken(); } catch { current = null; }
    try {
      if (current === ourToken) await this.d.signOutMainLocal();
      else await a.client.auth.signOut({ scope: "local" });
    } catch { /* best effort */ }
  }

  // Sign-out, timeout, navigation, unmount, user cancel.
  cancel(message?: string) {
    const had = this.starting || this.attempt !== null;
    this.gen++;
    this.starting = false;
    this.clear();
    // while committing, the lock and the spinner stay until setSession resolves and the rollback is done
    if (had && !this.committing) this.ui(message ? { loading: false, message } : { loading: false });
  }

  private clear() {
    const a = this.attempt;
    if (a) { this.d.clearTimer(a.timer); this.attempt = null; }
  }
}
