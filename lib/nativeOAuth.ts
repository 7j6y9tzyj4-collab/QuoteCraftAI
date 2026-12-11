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
export const REVOKE_RETRY_MS = [5_000, 30_000, 120_000, 600_000];

// session_id claim of a Supabase access token (no verification needed: only compared with our own token's claim)
export function jwtSessionId(token: string): string | null {
  try {
    const p = token.split(".")[1];
    if (!p) return null;
    const json = typeof atob === "function" ? atob(p.replace(/-/g, "+").replace(/_/g, "/")) : Buffer.from(p, "base64url").toString("utf8");
    const sid = (JSON.parse(json) as { session_id?: unknown }).session_id;
    return typeof sid === "string" && sid ? sid : null;
  } catch { return null; }
}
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
  currentSessionId(): Promise<string | null>;                   // session_id of the main client's current session (null if none)
  signOutMainLocal(): Promise<{ error: { message: string } | null }>; // main client: end this device's current session
  revokeSession(accessToken: string): Promise<boolean>;          // server-side logout of exactly this session; true = done/already invalid, false = retry later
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
      if (session) await this.revokeWithRetry(session.access_token);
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
      const state = installed ? await this.rollback(session.access_token) : (await this.revokeWithRetry(session.access_token), "clean" as const);
      this.committing = false;
      this.ui(state === "clean" ? { loading: false }
        : state === "left" ? { loading: false, message: "Вхід скасовано, але сесію не вдалося прибрати — натисни «Вийти»." }
        : { loading: false, message: "Вхід скасовано, але не вдалося перевірити, чи сесію прибрано — натисни «Вийти» або перезапусти застосунок." });
      return "discarded";
    }
    this.committing = false;
    this.clear();
    this.ui(installed ? { loading: false } : { loading: false, message: errMsg || "Вхід не завершено. Спробуй ще раз." });
    return installed ? "signed-in" : "error";
  }

  // Undo a session installed by a cancelled attempt (runs while the lock is still held, so no other sign-in in this page
  // can install a newer session meanwhile). 1) revoke OUR session on the server by its own token — never via whatever
  // session is current, so a newer session can never be ended by mistake; retried with backoff on network errors.
  // 2) clear it locally only if the main client's current session is still ours (compared by session_id, so a refreshed
  // token of our session still counts); the result is verified, one retry.
  // Returns "clean" (ours is gone / a different session is current), "left" (ours is still local) or "unknown"
  // (the current session could not be read — never treated as "no session").
  // Residual window: between reading the current session_id and signOut({scope:"local"}) another sign-in could only come
  // from this same page, which is locked (native start refused, form buttons disabled while loading); a background token
  // refresh keeps the same session_id. See docs/OAUTH-NATIVE.md.
  private async rollback(ourToken: string): Promise<"clean" | "left" | "unknown"> {
    await this.revokeWithRetry(ourToken);
    const ours = jwtSessionId(ourToken);
    if (!ours) return "unknown";
    const read = async (): Promise<{ ok: boolean; sid: string | null }> => {
      try { return { ok: true, sid: await this.d.currentSessionId() }; } catch { return { ok: false, sid: null }; }
    };
    for (let i = 0; i < 2; i++) {
      const cur = await read();
      if (!cur.ok) return "unknown";
      if (cur.sid !== ours) return "clean";
      try { await this.d.signOutMainLocal(); } catch { /* verified below */ }
    }
    const cur = await read();
    if (!cur.ok) return "unknown";
    return cur.sid === ours ? "left" : "clean";
  }

  private async revokeWithRetry(token: string, attempt = 0): Promise<void> {
    let ok = false;
    try { ok = await this.d.revokeSession(token); } catch { ok = false; }
    if (ok || attempt >= REVOKE_RETRY_MS.length) return;
    this.d.setTimer(() => { void this.revokeWithRetry(token, attempt + 1); }, REVOKE_RETRY_MS[attempt]);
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
