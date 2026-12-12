"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Info, Wallet, CalendarDays, HardHat, Receipt, FileBarChart, Sparkles, Mic, Languages, Calculator, Tags, Box, ScanLine, FileSignature, ShoppingCart, Ruler, Inbox, Star, DatabaseBackup,
  Building2, CreditCard, Bell, ShieldCheck, RefreshCw, SunMoon, LifeBuoy, FileLock2, ScrollText, LogOut, ChevronRight, Smartphone, Users, Brain, Wand2, UserPlus, Undo2, LogIn } from "lucide-react";
import { AppearanceCard, Avatar, DemoBadge, LanguageList, Row, Sheet } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { LANGS } from "@/lib/v2/i18n";
import AboutCard from "@/components/v2/AboutCard";
import { RUNNING } from "@/lib/v2/appVersion";
import { SAMPLE_ACCOUNT, backToSample, currentAccount, startNewAccount } from "@/lib/v2/setupStore";

const stores = () => { const g = (k: "localStorage" | "sessionStorage") => { try { return window[k]; } catch { return null; } }; return [g("localStorage"), g("sessionStorage")] as const; };

export default function More() {
  const { toast, t, lang, appearance } = useShell();
  const [sheet, setSheet] = useState<"" | "lang" | "look" | "about">("");
  const open = (name: string) => () => toast(`${name} — ${t("opens the existing screen")}`);
  const appLabel = appearance === "light" ? t("Light") : appearance === "dark" ? t("Dark") : t("System");
  const router = useRouter();
  const [acct, setAcct] = useState(SAMPLE_ACCOUNT);
  useEffect(() => { setAcct(currentAccount(stores()[0])); }, []);
  const newAccount = () => { const [l, ss] = stores(); setAcct(startNewAccount(l, ss, () => crypto.randomUUID())); router.push("/v2"); };
  const sample = () => { const [l, ss] = stores(); backToSample(l, ss); setAcct(SAMPLE_ACCOUNT); toast(t("Back to the sample company")); };
  return (
    <div className="qm2-page">
      <div className="qm2-top"><DemoBadge /></div>
      <h1 className="qm2-large">{t("More")}</h1>
      <div className="qm2-space" />
      <div className="qm2-list">
        <button className="qm2-row" style={{ minHeight: 72 }} onClick={open(t("Company Profile"))}>
          <Avatar name="Alex Morgan" />
          <span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block", fontWeight: 600 }}>Alex Morgan</span><span className="qm2-row-sub" style={{ display: "block" }}>Lakeview Home Renovation · {t("Owner")}</span></span>
          <ChevronRight size={18} className="qm2-chev" />
        </button>
      </div>

      <div className="qm2-twocol">
        <div>
          <div className="qm2-caption">{t("Business")}</div>
          <div className="qm2-list">
            <Row href="/v2/finances" icon={<Wallet size={18} />} iconBg="#34C759" title={t("Payments & Finances")} />
            <Row href="/v2/tools/calendar" icon={<CalendarDays size={18} />} iconBg="#FF3B30" title={t("Schedule")} sub={t("Hours calendar")} />
            <Row href="/v2/finances" icon={<HardHat size={18} />} iconBg="#5856D6" title={t("Team & Workers")} sub={t("Hours, GPS shifts, payouts")} />
            <Row href="/v2/tools/receipts" icon={<Receipt size={18} />} iconBg="#FF9500" title={t("Receipts & Expenses")} sub={t("Import, e-mail, voice, where did I buy this")} />
            <Row onClick={open(t("Reports & Export"))} icon={<FileBarChart size={18} />} iconBg="#007AFF" title={t("Reports & Export")} />
          </div>

          <div className="qm2-caption">{t("Tools")}</div>
          <div className="qm2-list">
            <Row href="/v2/estimates/new" icon={<Sparkles size={18} />} iconBg="#AF52DE" title={t("AI Assistant")} />
            <Row href="/v2/tools/remembered" icon={<Brain size={18} />} iconBg="#AF52DE" title={t("What the app remembers")} sub={t("Your habits applied to new estimates")} />
            <Row onClick={open(t("Meeting Recorder"))} icon={<Mic size={18} />} iconBg="#FF2D55" title={t("Meeting Recorder")} />
            <Row onClick={open(t("Translator"))} icon={<Languages size={18} />} iconBg="#32ADE6" title={t("Translator")} />
            <Row href="/v2/tools/pricing" icon={<Calculator size={18} />} iconBg="#34C759" title={t("Price Calculator")} sub={t("Your company prices")} />
            <Row onClick={open(t("Templates & Price List"))} icon={<Tags size={18} />} iconBg="#FF9500" title={t("Templates & Price List")} />
          </div>

          <div className="qm2-caption">{t("Other tools")}</div>
          <div className="qm2-list">
            <Row href="/v2/tools/scans" icon={<Box size={18} />} iconBg="#5856D6" title={t("3D Scans & Room Plans")} sub={t("Site survey")} />
            <Row onClick={open(t("Document Scanner"))} icon={<ScanLine size={18} />} iconBg="#30B0C7" title={t("Document Scanner")} />
            <Row onClick={open(t("Photo Measurements"))} icon={<Ruler size={18} />} iconBg="#8E8E93" title={t("Photo Measurements")} />
            <Row onClick={open(t("Change Orders"))} icon={<FileSignature size={18} />} iconBg="#007AFF" title={t("Change Orders")} />
            <Row onClick={open(t("Shopping List & Materials"))} icon={<ShoppingCart size={18} />} iconBg="#FF9500" title={t("Shopping List & Materials")} />
            <Row onClick={open(t("Website Leads"))} icon={<Inbox size={18} />} iconBg="#34C759" title={t("Website Leads")} />
            <Row onClick={open(t("Review Requests"))} icon={<Star size={18} />} iconBg="#FFCC00" title={t("Review Requests")} />
            <Row onClick={open(t("Backups"))} icon={<DatabaseBackup size={18} />} iconBg="#8E8E93" title={t("Backups")} />
          </div>
        </div>

        <div>
          <div className="qm2-caption">{t("Settings")}</div>
          <div className="qm2-list">
            <Row onClick={open(t("Company Profile"))} icon={<Building2 size={18} />} iconBg="#8E8E93" title={t("Company Profile")} />
            <Row onClick={open(t("Subscription & Billing"))} icon={<CreditCard size={18} />} iconBg="#34C759" title={t("Subscription & Billing")} />
            <Row href="/v2/tools/ai-usage" icon={<Sparkles size={18} />} iconBg="#AF52DE" title={t("AI usage")} sub={t("Credits this month")} />
            <Row onClick={open(t("Notifications"))} icon={<Bell size={18} />} iconBg="#FF3B30" title={t("Notifications")} />
            <Row onClick={open(t("Security & Account"))} icon={<ShieldCheck size={18} />} iconBg="#007AFF" title={t("Security & Account")} />
            <Row onClick={open(t("Integrations & Sync"))} icon={<RefreshCw size={18} />} iconBg="#5856D6" title={t("Integrations & Sync")} />
            <Row onClick={() => setSheet("lang")} icon={<Languages size={18} />} iconBg="#32ADE6" title={t("Language")} end={LANGS.find(l => l.code === lang)?.label} />
            <Row onClick={() => setSheet("look")} icon={<SunMoon size={18} />} iconBg="#1C1C1E" title={t("Appearance")} end={appLabel} />
            <Row href="/v2/welcome" icon={<Wand2 size={18} />} iconBg="#5856D6" title={t("Set-up assistant")} sub={t("Company, prices and plan")} />
            <Row href="/v2/tools/help" icon={<LifeBuoy size={18} />} iconBg="#FF9500" title={t("Help & Support")} sub={t("Send feedback")} />
            <Row onClick={open(t("Privacy Policy"))} icon={<FileLock2 size={18} />} iconBg="#8E8E93" title={t("Privacy Policy")} />
            <Row onClick={open(t("Terms of Service"))} icon={<ScrollText size={18} />} iconBg="#8E8E93" title={t("Terms of Service")} />
            <Row onClick={() => setSheet("about")} icon={<Info size={18} />} iconBg="#8E8E93" title={t("About QuoteMaister")} end={RUNNING.version} />
          </div>

          <div className="qm2-caption">{t("Demo portals")}</div>
          <div className="qm2-list">
            <Row href="/v2/worker" icon={<Smartphone size={18} />} iconBg="#5856D6" title={t("Worker Portal")} sub={t("What a helper sees")} />
            <Row href="/v2/client" icon={<Users size={18} />} iconBg="#30B0C7" title={t("Client Portal")} sub={t("What the client sees")} />
            <Row href="/v2/sign-in" icon={<LogIn size={18} />} iconBg="#007AFF" title={t("Sign-in screen")} sub={t("E-mail, Apple, Google, e-mail link, new account")} />
            {acct === SAMPLE_ACCOUNT
              ? <Row onClick={newAccount} icon={<UserPlus size={18} />} iconBg="#34C759" title={t("New demo account")} sub={t("Starts empty; the set-up opens by itself")} />
              : <Row onClick={sample} icon={<Undo2 size={18} />} iconBg="#8E8E93" title={t("Back to the sample company")} sub={t("Clears the new demo account in this browser")} />}
          </div>

          <div className="qm2-space" />
          <div className="qm2-list"><Row onClick={() => toast(t("Sign out is turned off in the demo"))} icon={<LogOut size={18} />} iconBg="#FF3B30" title={<span style={{ color: "var(--red-text)" }}>{t("Sign Out")}</span>} chevron={false} /></div>
        </div>
      </div>
      <p className="qm2-sub" style={{ textAlign: "center", marginTop: 16 }}>QuoteMaister 2.0 · {t("Preview with sample data")}</p>

      <Sheet open={sheet === "lang"} onClose={() => setSheet("")} title={t("Language")}><LanguageList />
        <p className="qm2-sub" style={{ margin: "8px 4px 0", fontSize: 13 }}>{t("Documents (PDF), AI answers and push notifications are not translated yet — they stay in the language they were created in.")}</p></Sheet>
      <Sheet open={sheet === "look"} onClose={() => setSheet("")} title={t("Appearance")}><AppearanceCard /></Sheet>
      <Sheet open={sheet === "about"} onClose={() => setSheet("")} title={t("About QuoteMaister")}><AboutCard /></Sheet>
    </div>
  );
}
