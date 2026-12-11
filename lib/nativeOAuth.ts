// Sign in with Apple / Google inside the iOS app (WebView + ASWebAuthenticationSession).
// Authorization Code Flow + PKCE (S256): the system browser hands back only a one-time `code`
// (quotecraft://auth-callback?code=…); the page exchanges it with the PKCE verifier
// that never leaves this page. Tokens never travel through a URL or the native bridge.
// Each sign-in is one attempt: random nonce (bridge binding) + its own in-memory PKCE client and Supabase flow id
// (carried in the attempt, not through the redirect — the redirect stays exactly the allow-listed URL), used once, with a timeout.
// Provider `state` / Apple `nonce` are created and verified by Supabase Auth itself — not touched here.

export const OAUTH_CALLBACK = "quotecraft://auth-callback";
export const OAUTH_ATTEMPT_TTL_MS = 10 * 60 * 1000;

export type OAuthAttempt = { nonce: string; flowId: string; createdAt: number; used: boolean };

const NONCE_RE = /^[a-f0-9]{32}$/;
const FLOW_RE = /^[A-Za-z0-9_-]{8,128}$/;
const CODE_RE = /^[A-Za-z0-9._~-]{8,512}$/;
const ALLOWED = new Set(["code", "error", "error_code", "error_description"]);

export function newNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
}
export const isNonce = (s: unknown): s is string => typeof s === "string" && NONCE_RE.test(s);

export type CallbackFail = { ok: false; reason: "no-attempt" | "wrong-attempt" | "used" | "expired" | "cancel" | "bad-url" | "provider-error"; message?: string };
export type CallbackResult = { ok: true; code: string } | CallbackFail;

// Accept the bridge event only for the active, unused, unexpired attempt (marks it used — one shot).
export function claimAttempt(a: OAuthAttempt | null, nonce: unknown, now: number): CallbackFail | null {
  if (!a) return { ok: false, reason: "no-attempt" };
  if (!isNonce(nonce) || nonce !== a.nonce) return { ok: false, reason: "wrong-attempt" };
  if (a.used) return { ok: false, reason: "used" };
  a.used = true;
  if (now - a.createdAt > OAUTH_ATTEMPT_TTL_MS) return { ok: false, reason: "expired" };
  return null;
}

// Exact structure: quotecraft://auth-callback?code=<code>; no fragment (no tokens), no other params.
export function parseCallback(url: unknown): CallbackResult {
  if (typeof url !== "string" || !url || url.length > 4000) return { ok: false, reason: "cancel" };
  let u: URL;
  try { u = new URL(url); } catch { return { ok: false, reason: "bad-url" }; }
  if (u.protocol !== "quotecraft:" || u.host !== "auth-callback" || (u.pathname !== "" && u.pathname !== "/") || u.hash || u.username || u.password || u.port)
    return { ok: false, reason: "bad-url" };
  const keys = [...u.searchParams.keys()];
  if (!keys.length || keys.some(k => !ALLOWED.has(k)) || new Set(keys).size !== keys.length) return { ok: false, reason: "bad-url" };
  const p = u.searchParams;
  if (p.get("error") || p.get("error_code") || p.get("error_description"))
    return { ok: false, reason: "provider-error", message: (p.get("error_description") || p.get("error") || "").slice(0, 200) };
  const code = p.get("code") || "";
  if (keys.length !== 1 || !CODE_RE.test(code)) return { ok: false, reason: "bad-url" };
  return { ok: true, code };
}

// The authorize URL the page may hand to the native shell: our Supabase project, PKCE S256, our callback.
export function isPkceAuthorizeUrl(url: string, supabaseOrigin: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.origin !== supabaseOrigin || u.pathname !== "/auth/v1/authorize" || u.hash) return false;
  const p = u.searchParams;
  if (!["apple", "google"].includes(p.get("provider") || "")) return false;
  if ((p.get("code_challenge_method") || "").toLowerCase() !== "s256" || !(p.get("code_challenge") || "")) return false;
  return p.get("redirect_to") === OAUTH_CALLBACK;
}
export const isFlowId = (s: unknown): s is string => typeof s === "string" && FLOW_RE.test(s);
