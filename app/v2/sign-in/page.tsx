"use client";
// Sign-in (inventory S01), demo: e-mail + password, Sign in with Apple, Google, an e-mail link, password reset and a new
// company account (which then opens the first-run set-up). Clear errors next to the field, a busy state on the button
// that is working. Nothing signs in for real: lib/v2/signInDemo.ts plays the answers; the app's sign-in (Supabase,
// PKCE in the iPhone app, tokens) is not used or changed. The Apple and Google buttons are plain text here; the real
// screen must use the providers' official button artwork and wording (ROADMAP › S01).
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2, Mail, MailCheck } from "lucide-react";
import { DemoNote } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { LANGS, isLang } from "@/lib/v2/i18n";
import { DEMO_ACCOUNT, DEMO_MIN_PASSWORD, sendLink, sendReset, signIn, signUp, waitLeft, type Mode, type Outcome } from "@/lib/v2/signInDemo";
import { backToSample, startNewAccount } from "@/lib/v2/setupStore";

const DELAY = 700;            // the demo's "network" time, so the busy state can be seen
type Busy = "" | "signin" | "apple" | "google" | "link" | "reset" | "signup";
type Done = null | { kind: "link-sent" | "reset-sent" | "confirm-email"; email: string };
const stores = () => { const g = (k: "localStorage" | "sessionStorage") => { try { return window[k]; } catch { return null; } }; return [g("localStorage"), g("sessionStorage")] as const; };

export default function SignIn() {
  const { t, lang, setLang } = useShell();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<Busy>("");
  const [err, setErr] = useState<{ field?: "email" | "password"; message: string } | null>(null);
  const [done, setDone] = useState<Done>(null);
  const [lastLink, setLastLink] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  useEffect(() => { if (lastLink === null) return; const i = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(i); }, [lastLink]);
  const left = waitLeft(now, lastLink);

  const go = (m: Mode) => { if (busy) return; setMode(m); setErr(null); setDone(null); setShow(false); };
  const run = (b: Exclude<Busy, "">, act: () => Outcome, after: (o: Extract<Outcome, { ok: true }>) => void) => {
    if (busy) return;                                   // one action at a time: no double submit
    setErr(null); setBusy(b);
    timer.current = window.setTimeout(() => {
      const o = act(); setBusy("");
      if (!o.ok) { setErr({ field: o.field, message: t(o.message, { min: DEMO_MIN_PASSWORD }) }); return; }
      after(o);
    }, DELAY);
  };
  const toApp = () => { const [l, s] = stores(); backToSample(l, s); router.push("/v2"); };
  const onSignIn = () => run("signin", () => signIn(email, password), () => { setPassword(""); toApp(); });
  const onProvider = (p: "apple" | "google") => run(p, () => ({ ok: true, kind: "signed-in" }), () => toApp());
  const onLink = () => run("link", () => { const o = sendLink(email, Date.now(), lastLink); return o; }, () => { const at = Date.now(); setLastLink(at); setNow(at); setDone({ kind: "link-sent", email: email.trim() }); });
  const onReset = () => run("reset", () => sendReset(email), () => setDone({ kind: "reset-sent", email: email.trim() }));
  const onSignUp = () => run("signup", () => signUp(email, password), () => { setPassword(""); setDone({ kind: "confirm-email", email: email.trim() }); });
  const confirmed = () => { const [l, s] = stores(); startNewAccount(l, s, () => crypto.randomUUID()); router.push("/v2"); };

  const title = mode === "signin" ? t("Sign in to QuoteMaister") : mode === "link" ? t("Sign in with an e-mail link") : mode === "reset" ? t("Reset your password") : t("Create a company account");
  const sub = mode === "signin" ? t("Use the same account on iPhone, iPad and Mac.") : mode === "link" ? t("We'll e-mail you a link. Open it on this device to sign in — no password needed.") : mode === "reset" ? t("We'll e-mail you a link to set a new password.") : t("Start with your e-mail. Then we'll set up your company in two minutes.");
  const emailErr = err?.field === "email", passErr = err?.field === "password";
  const Spin = ({ on }: { on: boolean }) => (on ? <Loader2 size={18} className="qm2-spin" aria-hidden /> : null);
  const Err = () => (err ? <p id="si-err" className="qm2-err" role="alert" style={{ margin: "10px 2px 0" }}>{err.message}</p> : null);

  const emailField = (
    <label className="qm2-field"><span className="qm2-flabel">{t("E-mail")}</span>
      <input type="email" name="username" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={email}
        onChange={e => setEmail(e.target.value)} aria-invalid={emailErr || undefined} aria-describedby={emailErr ? "si-err" : undefined} placeholder="you@company.com" /></label>
  );
  const passField = (label: string, auto: "current-password" | "new-password") => (
    <label className="qm2-field"><span className="qm2-flabel">{label}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <input style={{ flex: 1, minWidth: 0 }} type={show ? "text" : "password"} name="password" autoComplete={auto} value={password}
          onChange={e => setPassword(e.target.value)} aria-invalid={passErr || undefined} aria-describedby={passErr ? "si-err" : auto === "new-password" ? "si-hint" : undefined} />
        <button type="button" className="qm2-icon-btn" onClick={() => setShow(v => !v)} aria-label={show ? t("Hide password") : t("Show password")} aria-pressed={show}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
      </span></label>
  );

  return (
    <div className="qm2-page" style={{ maxWidth: 420, margin: "0 auto", paddingTop: "max(24px, env(safe-area-inset-top))" }}>
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <label className="qm2-sr" htmlFor="si-lang">{t("Language")}</label>
        <select id="si-lang" className="qm2-select" value={lang} onChange={e => { if (isLang(e.target.value)) setLang(e.target.value); }}>
          {LANGS.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
      </div>
      <div style={{ textAlign: "center", margin: "18px 0 22px" }}>
        <div aria-hidden style={{ width: 64, height: 64, borderRadius: 16, margin: "0 auto 14px", display: "grid", placeItems: "center", background: "var(--accent-fill)", color: "#fff", fontSize: 30, fontWeight: 700 }}>Q</div>
        <h1 className="qm2-large" style={{ fontSize: 26, margin: 0 }}>{title}</h1>
        <p className="qm2-sub" style={{ marginTop: 6 }}>{sub}</p>
      </div>

      {done ? (
        <div className="qm2-card qm2-pad" role="status" style={{ textAlign: "center" }}>
          <MailCheck size={36} style={{ color: "var(--accent-text)" }} aria-hidden />
          <h2 style={{ fontSize: 20, margin: "8px 0 4px" }}>{done.kind === "confirm-email" ? t("Confirm your e-mail") : t("Check your e-mail")}</h2>
          <p className="qm2-sub" style={{ margin: 0 }}>{done.kind === "link-sent" ? t("We sent a sign-in link to {email}. Look in Spam too.", { email: done.email })
            : done.kind === "reset-sent" ? t("If {email} has an account, a link to set a new password is on its way.", { email: done.email })
            : t("We sent a link to {email}. Open it to confirm, then set up your company.", { email: done.email })}</p>
          {done.kind === "link-sent" && <button className="qm2-secondary" style={{ marginTop: 14, width: "100%" }} disabled={left > 0 || !!busy} onClick={onLink} aria-busy={busy === "link"}>
            <Spin on={busy === "link"} />{left > 0 ? t("Send again in {s} s", { s: left }) : t("Send the link again")}</button>}
          {done.kind === "confirm-email" && <button className="qm2-primary" style={{ marginTop: 14 }} onClick={confirmed}>{t("Continue — e-mail confirmed (demo)")}</button>}
          <Err />
          <button className="qm2-ghost" style={{ marginTop: 6 }} onClick={() => go("signin")}>{t("Back to sign in")}</button>
        </div>
      ) : (
        <form noValidate onSubmit={e => { e.preventDefault(); if (mode === "signin") onSignIn(); else if (mode === "link") onLink(); else if (mode === "reset") onReset(); else onSignUp(); }} aria-busy={!!busy}>
          <div className="qm2-list">
            {emailField}
            {mode === "signin" && passField(t("Password"), "current-password")}
            {mode === "signup" && passField(t("New password"), "new-password")}
          </div>
          {mode === "signup" && <p id="si-hint" className="qm2-sub" style={{ margin: "6px 4px 0" }}>{t("At least {min} characters.", { min: DEMO_MIN_PASSWORD })}</p>}
          <Err />
          <button type="submit" className="qm2-primary" style={{ marginTop: 14 }} disabled={!!busy} aria-busy={busy === mode || (mode === "signin" && busy === "signin")}>
            <Spin on={busy === mode} />
            {mode === "signin" ? (busy === "signin" ? t("Signing in…") : t("Sign in")) : mode === "link" ? (busy === "link" ? t("Sending…") : t("Send link")) : mode === "reset" ? (busy === "reset" ? t("Sending…") : t("Send reset link")) : (busy === "signup" ? t("Creating…") : t("Create account"))}
          </button>
          {mode === "signin" && <button type="button" className="qm2-ghost" onClick={() => go("reset")} disabled={!!busy}>{t("Forgot password?")}</button>}
          {mode !== "signin" && <button type="button" className="qm2-ghost" onClick={() => go("signin")} disabled={!!busy}>{t("Back to sign in")}</button>}
        </form>
      )}

      {mode === "signin" && !done && <>
        <div className="qm2-or" role="separator"><span>{t("or")}</span></div>
        <div style={{ display: "grid", gap: 10 }}>
          <button className="qm2-btn-apple" onClick={() => onProvider("apple")} disabled={!!busy} aria-busy={busy === "apple"}>
            {busy === "apple" && <Spin on />}{busy === "apple" ? t("Opening Apple…") : t("Sign in with Apple")}</button>
          <button className="qm2-btn-google" onClick={() => onProvider("google")} disabled={!!busy} aria-busy={busy === "google"}>
            {busy === "google" && <Spin on />}{busy === "google" ? t("Opening Google…") : t("Continue with Google")}</button>
          <button className="qm2-secondary" onClick={() => go("link")} disabled={!!busy}><Mail size={18} aria-hidden /> {t("Sign in with an e-mail link")}</button>
        </div>
        <p style={{ textAlign: "center", marginTop: 22 }}>
          <span className="qm2-sub">{t("New to QuoteMaister?")} </span>
          <button className="qm2-link-btn" style={{ padding: "6px 2px" }} onClick={() => go("signup")} disabled={!!busy}>{t("Create a company account")}</button>
        </p>
      </>}

      <DemoNote>{t("Demo — nothing signs in for real. Try {email} with the password {password}; blocked@example.com shows a closed account. In the app this screen uses the existing sign-in unchanged.", { email: DEMO_ACCOUNT.email, password: DEMO_ACCOUNT.password })}</DemoNote>
    </div>
  );
}
