// Strict checks for the native Sign in with Apple / Google bridge (no URL class: Hermes' URL is partial).
// The page sends: qc:oauth:<32-hex nonce>:<Supabase PKCE authorize URL>.
// The shell opens only our project's authorize URL with PKCE S256 and our callback,
// and returns to the page only an exact quotecraft://auth-callback?code=… URL, tagged with the same nonce.

export const OAUTH_RETURN = "quotecraft://auth-callback";
const AUTHORIZE = "https://uqzhhoknbfqzkqqmwmhc.supabase.co/auth/v1/authorize?";

function query(qs: string): Map<string, string> | null {
  const m = new Map<string, string>();
  for (const part of qs.split("&")) {
    if (!part) return null;
    const i = part.indexOf("=");
    if (i <= 0) return null;
    const k = part.slice(0, i);
    let v: string;
    try { v = decodeURIComponent(part.slice(i + 1).replace(/\+/g, " ")); } catch { return null; }
    if (m.has(k)) return null;            // duplicate keys are not accepted
    m.set(k, v);
  }
  return m;
}

export function parseOAuthRequest(msg: string): { nonce: string; url: string } | null {
  if (!msg.startsWith("qc:oauth:") || msg.length > 4000) return null;
  const rest = msg.slice(9);
  const nonce = rest.slice(0, 32), url = rest.slice(33);
  if (!/^[a-f0-9]{32}$/.test(nonce) || rest[32] !== ":") return null;
  if (!url.startsWith(AUTHORIZE) || url.includes("#")) return null;
  const q = query(url.slice(AUTHORIZE.length));
  if (!q) return null;
  if (!["apple", "google"].includes(q.get("provider") || "")) return null;
  if ((q.get("code_challenge_method") || "").toLowerCase() !== "s256" || !q.get("code_challenge")) return null;
  const r = q.get("redirect_to") || "";
  if (r !== OAUTH_RETURN) return null;
  return { nonce, url };
}

// Exact callback structure; anything else (fragment with tokens, other host/path, extra params) → "".
export function exactCallback(url: string): string {
  const prefix = OAUTH_RETURN + "?";
  if (typeof url !== "string" || !url.startsWith(prefix) || url.length > 4000 || url.includes("#")) return "";
  const q = query(url.slice(prefix.length));
  if (!q) return "";
  const allowed = new Set(["code", "error", "error_code", "error_description"]);
  for (const k of q.keys()) if (!allowed.has(k)) return "";
  const isError = q.has("error") || q.has("error_code") || q.has("error_description");
  if (!isError && !(q.size === 1 && /^[A-Za-z0-9._~-]{8,512}$/.test(q.get("code") || ""))) return "";
  return url;
}
