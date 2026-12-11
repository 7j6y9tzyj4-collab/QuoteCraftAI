"use client";
import Link from "next/link";
import { Sun, Moon, Monitor, Wallet, CalendarDays, HardHat, Receipt, FileSignature, Globe, Box, Tags, Building2, CreditCard, Bell, ShieldCheck, LogOut, ScanLine, ChevronRight, Languages } from "lucide-react";
import { Avatar, DemoBadge, Row, Segmented } from "@/components/v2/ui";
import { useShell, type Appearance } from "@/components/v2/Shell";

export default function More() {
  const { appearance, setAppearance, toast } = useShell();
  const t = (m: string) => () => toast(`${m} — opens the existing screen`);
  return (
    <div className="qm2-page">
      <div className="qm2-top"><DemoBadge /></div>
      <h1 className="qm2-large">More</h1>
      <div className="qm2-space" />
      <div className="qm2-list">
        <div className="qm2-row" style={{ minHeight: 72 }}>
          <Avatar name="Vasyl Koiat" />
          <span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block", fontWeight: 600 }}>Vasyl Koiat</span><span className="qm2-row-sub" style={{ display: "block" }}>K&V House Renovation · Owner</span></span>
          <ChevronRight size={18} className="qm2-chev" />
        </div>
      </div>

      <div className="qm2-caption">Appearance</div>
      <div className="qm2-card qm2-pad">
        <Segmented<Appearance> label="Appearance" value={appearance} onChange={setAppearance}
          options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "System" }]} />
        <div className="qm2-row-sub" style={{ display: "flex", gap: 14, marginTop: 10, justifyContent: "center" }}><span><Sun size={14} /> Light</span><span><Moon size={14} /> Dark</span><span><Monitor size={14} /> Follows iPhone</span></div>
      </div>

      <div className="qm2-caption">Business</div>
      <div className="qm2-list">
        <Link className="qm2-row" href="/v2/finances"><span className="qm2-row-ico" style={{ background: "#34C759" }}><Wallet size={18} /></span><span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block" }}>Payments & Finances</span></span><ChevronRight size={18} className="qm2-chev" /></Link>
        <Row onClick={t("Schedule")} icon={<CalendarDays size={18} />} iconBg="#FF3B30" title="Schedule" />
        <Row onClick={t("Helpers & hours")} icon={<HardHat size={18} />} iconBg="#5856D6" title="Helpers & Hours" sub="GPS time tracking, helper links, payouts" />
        <Row onClick={t("Receipts")} icon={<Receipt size={18} />} iconBg="#FF9500" title="Receipts" sub="Scans and receipts from email" />
        <Row onClick={t("Change orders")} icon={<FileSignature size={18} />} iconBg="#007AFF" title="Change Orders" />
        <Row onClick={t("Client portals")} icon={<Globe size={18} />} iconBg="#30B0C7" title="Client Portals & Links" />
      </div>

      <div className="qm2-caption">Tools</div>
      <div className="qm2-list">
        <Row onClick={t("3D room scans")} icon={<Box size={18} />} iconBg="#AF52DE" title="3D Scans & Plans" />
        <Row onClick={t("Document scanner")} icon={<ScanLine size={18} />} iconBg="#32ADE6" title="Document Scanner" />
        <Row onClick={t("Price list")} icon={<Tags size={18} />} iconBg="#FF2D55" title="Price List & Rates" />
      </div>

      <div className="qm2-caption">Settings</div>
      <div className="qm2-list">
        <Row onClick={t("Company")} icon={<Building2 size={18} />} iconBg="#8E8E93" title="Company & Branding" />
        <Row onClick={t("Subscription")} icon={<CreditCard size={18} />} iconBg="#34C759" title="Subscription" />
        <Row onClick={t("Notifications")} icon={<Bell size={18} />} iconBg="#FF3B30" title="Notifications" />
        <Row onClick={t("Language")} icon={<Languages size={18} />} iconBg="#007AFF" title="Language" end="English" />
        <Row onClick={t("Privacy & security")} icon={<ShieldCheck size={18} />} iconBg="#8E8E93" title="Privacy & Security" />
      </div>
      <div className="qm2-space" />
      <div className="qm2-list"><Row onClick={() => toast("Sign out is disabled in the demo")} icon={<LogOut size={18} />} iconBg="#FF3B30" title={<span style={{ color: "var(--red)" }}>Sign Out</span>} chevron={false} /></div>
      <p className="qm2-sub" style={{ textAlign: "center", marginTop: 16 }}>QuoteMaister 2.0 preview · sample data only</p>
    </div>
  );
}
