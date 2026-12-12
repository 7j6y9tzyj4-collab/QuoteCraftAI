// tsx tests/unit/v2_sign_in.test.mjs — QuoteMaister 2.0 sign-in (S01), demo: the same asks and answers as the current
// sign-in (e-mail + password, e-mail link for existing accounts only, a wait between links, password reset, new
// account, Apple and Google), clear errors and a busy state, and none of the real sign-in code is used or changed.
import assert from "node:assert/strict";
import fs from "node:fs"; import path from "node:path";
let n = 0; const t = (c, m) => { assert.ok(c, m); n++; };
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const code = s => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/.*$/gm, "");
const S = await import("../../lib/v2/signInDemo.ts");

// ---- what the current sign-in asks and answers (components/QuoteCraftApp.tsx, unchanged) ----
const app = read("components/QuoteCraftApp.tsx");
t(app.includes('setMessage("Введи email і пароль.")') && app.includes("supabase.auth.signInWithPassword("), "current: e-mail + password required");
t(/\/banned\/i\.test\(error\.message\)\?"Доступ до програми закрито/.test(app), "current: a closed account has its own message");
t(/signInWithOtp\(\{\s*email:email\.trim\(\),\s*options:\{emailRedirectTo:window\.location\.origin,shouldCreateUser:false\}/.test(app), "current: the e-mail link is only for existing accounts");
t(/\/rate\|seconds\/i\.test\(error\.message\)\?"Лист уже надіслано — зачекай хвилину/.test(app), "current: a quick second link is asked to wait");
t(app.includes("supabase.auth.resetPasswordForEmail(") && app.includes("supabase.auth.signUp({"), "current: password reset and new account");
t(app.includes('oauthSignIn("apple")') && app.includes('oauthSignIn("google")') && app.includes("__QC_NATIVE_OAUTH===2"), "current: Apple and Google, iPhone app only with the PKCE build");

// ---- demo answers ----
const A = S.DEMO_ACCOUNT;
const e = (o, msg) => !o.ok && o.message === msg;
t(e(S.signIn("", ""), S.MSG.needBoth) && S.signIn("", "x").field === "email" && S.signIn("a@b.co", "").field === "password", "sign in: both needed, the empty field is marked");
t(e(S.signIn("not-an-email", "x"), S.MSG.badEmail) && e(S.signIn("a@b", "x"), S.MSG.badEmail), "sign in: a wrong e-mail address is named");
t(e(S.signIn(S.DEMO_BLOCKED, "anything"), S.MSG.blocked), "sign in: closed account");
t(e(S.signIn(A.email, "wrong"), S.MSG.wrong) && e(S.signIn("someone@example.com", A.password), S.MSG.wrong), "sign in: one message for a wrong e-mail or password (never says which e-mails exist)");
t(S.signIn("  OWNER@Example.com ", A.password).ok, "sign in: e-mail case and spaces do not matter");
const T0 = 1_000_000;
t(e(S.sendLink("", T0, null), S.MSG.needEmail) && e(S.sendLink("x@", T0, null), S.MSG.badEmail), "e-mail link: e-mail needed and checked");
t(S.sendLink(A.email, T0, null).ok && e(S.sendLink("new@example.com", T0, null), S.MSG.noAccount), "e-mail link: only for an existing account (as shouldCreateUser: false)");
t(e(S.sendLink(A.email, T0 + 59_000, T0), S.MSG.wait) && S.sendLink(A.email, T0 + 60_000, T0).ok, "e-mail link: wait a minute between links");
t(S.waitLeft(T0 + 1_000, T0) === 59 && S.waitLeft(T0 + 60_000, T0) === 0 && S.waitLeft(T0, null) === 0, "seconds left before another link");
t(S.sendReset(A.email).ok && S.sendReset("nobody@example.com").ok && S.sendReset("nobody@example.com").kind === S.sendReset(A.email).kind, "reset: the same answer whether or not the e-mail has an account");
t(e(S.sendReset(""), S.MSG.needEmail) && e(S.sendReset("bad"), S.MSG.badEmail), "reset: e-mail needed and checked");
t(e(S.signUp("new@example.com", "short"), S.MSG.short) && S.signUp("new@example.com", "short").field === "password", "new account: password length");
t(S.signUp("new@example.com", "long-enough").kind === "confirm-email" && S.signUp(A.email, "long-enough").kind === "confirm-email", "new account: confirm e-mail; the same answer for an e-mail that has an account");
t(e(S.signUp("", ""), S.MSG.needBoth) && e(S.signUp("bad", "long-enough"), S.MSG.badEmail), "new account: both needed, e-mail checked");
t(S.validEmail("a@b.co") && !S.validEmail("a b@c.co") && !S.validEmail("x".repeat(250) + "@b.co"), "e-mail check");
t(/@example\.com$/.test(A.email) && /^demo-/.test(A.password), "the demo account is fictional");

// ---- the page ----
const page = read("app/v2/sign-in/page.tsx"), lib = read("lib/v2/signInDemo.ts");
for (const [f, s] of [["page", page], ["lib", lib], ["layout", read("app/v2/sign-in/layout.tsx")]]) t(!/supabase|nativeOAuth|signInWith|fetch\(|\/api\/|access_token|refresh_token|XMLHttpRequest|sendBeacon/.test(code(s)), `${f}: no real sign-in, tokens or network`);
t(!/localStorage|sessionStorage/.test(code(page).replace(/const stores = [^\n]*\n/, "")), "page keeps nothing in storage itself (demo account switch goes through setupStore)");
t(/if \(busy\) return;\s+\/\/ one action at a time/.test(page) && (page.match(/disabled=\{!!busy\}/g) || []).length >= 6, "one action at a time; buttons are off while one works");
t((page.match(/aria-busy=/g) || []).length >= 5 && page.includes('className="qm2-err" role="alert"') && page.includes('aria-invalid={emailErr || undefined}') && page.includes('aria-invalid={passErr || undefined}'), "busy state, errors announced and tied to the field");
t(page.includes('autoComplete="username"') && page.includes('"current-password"') && page.includes('"new-password"'), "password managers and Face ID can fill the fields");
t(page.includes('t("Sign in with Apple")') && page.includes('t("Continue with Google")') && page.includes('t("Sign in with an e-mail link")') && page.includes('t("Forgot password?")') && page.includes('t("Create a company account")'), "every way in is on the screen");
t(page.includes("startNewAccount(l, s, () => crypto.randomUUID()); router.push(\"/v2\")"), "a new company account goes on to the first-run set-up (S02 opens by itself)");
t(read("app/v2/sign-in/layout.tsx").includes("bare") && read("components/v2/Shell.tsx").includes("{!bare && <nav className=\"qm2-tabbar\""), "full screen: no tab bar before signing in");
t(read("app/v2/(owner)/more/page.tsx").includes('href="/v2/sign-in"'), "reachable from More");
for (const d of ["app/v2", "components/v2", "lib/v2"]) { const walk = p => fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap(x => walk(path.join(p, x))) : [p];
  t(walk(path.join(root, d)).every(f => !/from ["'][^"']*(nativeOAuth|supabaseClient|lib\/supabase)["']/.test(fs.readFileSync(f, "utf8"))), `${d}: the real sign-in code is not imported`); }

console.log(`v2 sign in: ${n} checks passed (current asks and answers, no account enumeration, wait between links, busy state, no real sign-in)`);
