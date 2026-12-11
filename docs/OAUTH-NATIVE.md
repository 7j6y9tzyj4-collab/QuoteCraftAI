# Sign in with Apple / Google in the iOS app — design notes and known limits

Code: `mobile/oauthRules.ts` (shared rules), `mobile/oauthCallback.ts` (shell gate), `mobile/App.tsx` (bridge),
`lib/nativeOAuth.ts` (page controller), `lib/supabase.ts` (`createPkceOAuthClient`, `revokeSupabaseSession`).
Tests: `tests/unit/round8.test.mjs`.

## Flow
1. Page: fresh PKCE client (verifier in memory only) → `signInWithOAuth({skipBrowserRedirect, redirectTo: quotecraft://auth-callback})`.
2. Page → shell: `qc:oauth:<nonce>:<authorize URL>` (owner mode, exact origin, strict URL rules, one attempt at a time).
3. Shell: `ASWebAuthenticationSession` → only `quotecraft://auth-callback?code=…` comes back; re-checks attempt, owner mode,
   current WebView origin and page epoch before handing it to the page.
4. Page: one-shot nonce match → `exchangeCodeForSession(code, {flowId})` → `setSession` on the main client.
   The lock is held until `setSession` resolves.

## Cancellation (sign-out, timeout, pagehide, unmount, navigation, user cancel)
- Before `setSession`: the session is never installed; it is revoked server-side by its own access token.
- During `setSession`: after it resolves, the installed session is rolled back:
  1. server revoke of exactly that session (`POST /auth/v1/logout?scope=local` with its own token), retried 5 s / 30 s / 2 min / 10 min;
  2. local clear only if the main client's current `session_id` is ours; verified, one retry.
  Outcome shown to the user: clean (nothing), "still present — press «Вийти»", or "could not verify" (a failed read of the current
  session is never treated as "no session").

## Known limits (accepted)
1. **Window between reading the current session and `signOut({scope:"local"})`.** `supabase-js` has no public atomic
   "sign out if session_id = X". The window is two awaits long and is guarded by the controller lock: in this page no other
   sign-in can start (native start refused, login/magic-link/reset buttons disabled while loading). A background token refresh keeps
   the same `session_id`. Another sign-in could only come from a different tab/WebView of the same origin sharing storage — the iOS
   app has a single WebView. On the web (desktop browser) this controller is not used.
   Because our session has already been revoked on the server before the local clear, the worst case of the remaining window is a
   *newer* session being signed out locally (user signs in again) — never a stale session being kept.
2. **Server revoke retries live in memory.** If the app is fully closed (or the WebView process is killed) while a retry is pending,
   the retry is lost. Consequences are bounded: the session's tokens existed only in memory and in the main client's storage, and the
   local copy is already cleared (auth-js clears it even when the network call fails), so nobody holds the refresh token; the access
   token expires on its own (Supabase JWT expiry, 1 h by default). Not persisted on purpose — storing tokens to retry later would
   widen exposure more than it reduces it.
3. **Provider `state` / Apple `nonce`** are created and verified by Supabase Auth; the app does not touch them.

## Production redirect allow-list (Supabase → Auth → URL Configuration)
`https://quotecraftai-app.vercel.app`, `https://quotemaister.com`, `quotecraft://auth-callback`. Site URL: `https://quotecraftai-app.vercel.app`.
Every redirect in the code is `window.location.origin` (magic link, password reset, web OAuth) or the app callback.
