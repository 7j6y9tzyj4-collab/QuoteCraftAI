import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error("Supabase environment variables are missing.");
}

export const supabase = createClient(supabaseUrl, supabaseKey);

// One-off client for a single native (iOS app) Apple/Google sign-in: Authorization Code + PKCE (S256).
// The PKCE verifier lives only in this client's memory (never localStorage, never the native bridge);
// a new client per attempt means a leftover verifier can never be reused. The resulting session is
// handed to the main client with setSession — tokens never travel through a URL.
export function createPkceOAuthClient(attemptKey: string) {
  return createClient(supabaseUrl!, supabaseKey!, {
    auth: { flowType: "pkce", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `qm-oauth-${attemptKey}` },
  });
}
export const SUPABASE_ORIGIN = new URL(supabaseUrl).origin;
