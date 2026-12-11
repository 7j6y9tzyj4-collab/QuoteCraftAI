"use client";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, X, FlaskConical } from "lucide-react";
import { initials } from "@/lib/v2/demo";
import { LANGS, type Lang } from "@/lib/v2/i18n";
import { useShell, type Appearance } from "./Shell";

export function DemoBadge() {
  const { t } = useShell();
  return <span className="qm2-demo" title={t("Sample data — not connected to your account")}>{t("Demo")}</span>;
}
// Marks a function that is shown in the preview but not wired to real business logic yet.
export function DemoNote({ children }: { children: ReactNode }) {
  return <p className="qm2-demonote"><FlaskConical size={14} />{children}</p>;
}

export function BackBar({ href, label, right, onBack }: { href?: string; label: string; right?: ReactNode; onBack?: () => void }) {
  const router = useRouter();
  return (
    <div className="qm2-top">
      {href ? <Link className="qm2-back" href={href as Route}><ChevronLeft size={24} />{label}</Link>
        : <button className="qm2-back" onClick={() => (onBack ? onBack() : router.back())}><ChevronLeft size={24} />{label}</button>}
      <div className="qm2-top-actions">{right}</div>
    </div>
  );
}

export function Row({ href, onClick, icon, iconBg, title, sub, end, chevron = true, wrap }: {
  href?: string; onClick?: () => void; icon?: ReactNode; iconBg?: string; title: ReactNode; sub?: ReactNode; end?: ReactNode; chevron?: boolean; wrap?: boolean;
}) {
  const inner = (
    <>
      {icon && <span className="qm2-row-ico" style={iconBg ? { background: iconBg } : undefined}>{icon}</span>}
      <span className={"qm2-row-main" + (wrap ? " wrap" : "")}><span className="qm2-row-title" style={{ display: "block" }}>{title}</span>{sub && <span className="qm2-row-sub" style={{ display: "block" }}>{sub}</span>}</span>
      {end !== undefined && end !== null && <span className="qm2-row-end">{end}</span>}
      {chevron && (href || onClick) && <ChevronRight size={18} className="qm2-chev" />}
    </>
  );
  const cls = "qm2-row" + (icon ? "" : " noicon");
  if (href) return <Link className={cls} href={href as Route}>{inner}</Link>;
  if (onClick) return <button className={cls} onClick={onClick}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

export function Avatar({ name, lg }: { name: string; lg?: boolean }) {
  const hues = [211, 262, 152, 28, 340, 190];
  const h = hues[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % hues.length];
  return <span className={"qm2-avatar" + (lg ? " lg" : "")} style={{ background: `linear-gradient(160deg, hsl(${h} 70% 62%), hsl(${h} 60% 48%))` }} aria-hidden>{initials(name)}</span>;
}

export function Badge({ tone, children }: { tone: "blue" | "green" | "orange" | "red" | "gray"; children: ReactNode }) {
  return <span className={"qm2-badge " + tone}>{children}</span>;
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="qm2-seg" role="group" aria-label={label}>
      {options.map(o => <button key={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const { t } = useShell();
  if (!open) return null;
  return (
    <div className="qm2-scrim" onClick={onClose} role="presentation">
      <div className="qm2-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="qm2-grab" />
        <div className="qm2-top"><strong style={{ fontSize: 17 }}>{title}</strong><button className="qm2-icon-btn" onClick={onClose} aria-label={t("Close")}><X size={22} /></button></div>
        {children}
      </div>
    </div>
  );
}

// Settings blocks shared by the three portals (each portal keeps its own language).
export function AppearanceCard() {
  const { appearance, setAppearance, t } = useShell();
  return (
    <div className="qm2-card qm2-pad">
      <Segmented<Appearance> label={t("Appearance")} value={appearance} onChange={setAppearance}
        options={[{ value: "light", label: t("Light") }, { value: "dark", label: t("Dark") }, { value: "system", label: t("System") }]} />
    </div>
  );
}
export function LanguageList() {
  const { lang, setLang } = useShell();
  return (
    <div className="qm2-list">
      {LANGS.map(l => (
        <button key={l.code} className="qm2-row noicon" onClick={() => setLang(l.code as Lang)} aria-pressed={lang === l.code}>
          <span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block" }}>{l.label}</span></span>
          {lang === l.code && <span className="qm2-row-end" style={{ color: "var(--accent)", fontWeight: 600 }}>✓</span>}
        </button>
      ))}
    </div>
  );
}

export const tel = (phone: string) => `tel:${phone}`;
export const sms = (phone: string) => `sms:${phone}`;
export const maps = (addr: string) => `https://maps.apple.com/?q=${encodeURIComponent(addr)}`;
export const fmtDate = (d: string, locale: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) =>
  new Date(d.length === 7 ? d + "-15T12:00:00" : d + "T12:00:00").toLocaleDateString(locale, opts);
