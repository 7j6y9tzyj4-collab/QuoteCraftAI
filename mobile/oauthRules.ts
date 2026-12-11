// Sign in with Apple / Google bridge rules, used by BOTH the iOS shell (mobile/App.tsx) and the web page (lib/nativeOAuth.ts).
// Two byte-identical copies: mobile/oauthRules.ts and lib/oauthRules.ts (Vercel does not upload mobile/, Metro does not
// bundle lib/). tests/unit/round8.test.mjs fails if the copies differ — edit both together.
// No URL class on purpose (Hermes' URL is partial): a strict hand parser instead.
//  - parameter names must be plain [a-z_] (an encoded name like c%6Fde is ambiguous → rejected),
//  - no duplicate, unknown, empty or valueless parameters, no fragment, no '+' or raw '=' inside values,
//  - PKCE: code_challenge_method exactly "s256", code_challenge = 43 base64url chars (SHA-256).

export const OAUTH_RETURN = "quotecraft://auth-callback";
export const SUPABASE_AUTHORIZE = "https://uqzhhoknbfqzkqqmwmhc.supabase.co/auth/v1/authorize";

const KEY_RE = /^[a-z_]{1,32}$/;
const CODE_RE = /^[A-Za-z0-9._~-]{8,512}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
export const NONCE_RE = /^[a-f0-9]{32}$/;

const AUTHORIZE_KEYS = new Set(["provider", "redirect_to", "code_challenge", "code_challenge_method", "skip_http_redirect"]);
const CALLBACK_KEYS = new Set(["code", "error", "error_code", "error_description"]);
const ERROR_KEYS = ["error", "error_code", "error_description"];

export function strictQuery(qs: string, allowed: Set<string>): Map<string, string> | null {
  if (!qs || qs.length > 4000) return null;
  const m = new Map<string, string>();
  for (const part of qs.split("&")) {
    const i = part.indexOf("=");
    if (i <= 0) return null;
    const key = part.slice(0, i), raw = part.slice(i + 1);
    if (!KEY_RE.test(key) || !allowed.has(key) || m.has(key)) return null;
    if (!raw || raw.includes("=") || raw.includes("+")) return null;
    let v: string;
    try { v = decodeURIComponent(raw); } catch { return null; }
    m.set(key, v);
  }
  return m;
}

// qc:oauth:<nonce>:<authorize url> → {nonce,url,provider} or null
export function parseOAuthRequest(msg: string): { nonce: string; url: string; provider: "apple" | "google" } | null {
  if (typeof msg !== "string" || !msg.startsWith("qc:oauth:") || msg.length > 4000) return null;
  const rest = msg.slice(9);
  const nonce = rest.slice(0, 32), url = rest.slice(33);
  if (!NONCE_RE.test(nonce) || rest[32] !== ":") return null;
  const provider = authorizeProvider(url);
  return provider ? { nonce, url, provider } : null;
}

export function authorizeProvider(url: string): "apple" | "google" | null {
  const prefix = SUPABASE_AUTHORIZE + "?";
  if (typeof url !== "string" || !url.startsWith(prefix) || url.includes("#")) return null;
  const q = strictQuery(url.slice(prefix.length), AUTHORIZE_KEYS);
  if (!q) return null;
  const p = q.get("provider");
  if (p !== "apple" && p !== "google") return null;
  if (q.get("code_challenge_method") !== "s256" || !CHALLENGE_RE.test(q.get("code_challenge") || "")) return null;
  if (q.get("redirect_to") !== OAUTH_RETURN) return null;
  if (q.has("skip_http_redirect") && q.get("skip_http_redirect") !== "true") return null;
  return p;
}

export type ParsedCallback = { kind: "code"; code: string } | { kind: "error"; message: string };

// Exactly quotecraft://auth-callback?code=<code> (optionally with one empty trailing "#"), or a provider error; anything else → null.
export function parseCallbackUrl(url: string): ParsedCallback | null {
  const prefix = OAUTH_RETURN + "?";
  if (typeof url !== "string" || url.length > 4000) return null;
  // Google ends its redirect with a bare "#"; the browser carries that empty fragment over to our callback.
  // An empty fragment holds no data, so exactly one trailing "#" is dropped; any other "#" is still rejected.
  if (url.endsWith("#")) url = url.slice(0, -1);
  if (!url.startsWith(prefix) || url.includes("#")) return null;
  const q = strictQuery(url.slice(prefix.length), CALLBACK_KEYS);
  if (!q) return null;
  if (ERROR_KEYS.some(k => q.has(k))) {
    if (q.has("code")) return null;                       // code + error together is ambiguous
    return { kind: "error", message: String(q.get("error_description") || q.get("error") || q.get("error_code") || "").slice(0, 200) };
  }
  const code = q.get("code") || "";
  return q.size === 1 && CODE_RE.test(code) ? { kind: "code", code } : null;
}
