"use client";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { initials } from "@/lib/v2/demo";

export function DemoBadge() { return <span className="qm2-demo" title="Sample data — not connected to your account">Demo</span>; }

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

export function Row({ href, onClick, icon, iconBg, title, sub, end, chevron = true }: {
  href?: string; onClick?: () => void; icon?: ReactNode; iconBg?: string; title: ReactNode; sub?: ReactNode; end?: ReactNode; chevron?: boolean;
}) {
  const inner = (
    <>
      {icon && <span className="qm2-row-ico" style={iconBg ? { background: iconBg } : undefined}>{icon}</span>}
      <span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block" }}>{title}</span>{sub && <span className="qm2-row-sub" style={{ display: "block" }}>{sub}</span>}</span>
      {end && <span className="qm2-row-end">{end}</span>}
      {chevron && (href || onClick) && <ChevronRight size={18} className="qm2-chev" />}
    </>
  );
  const cls = "qm2-row" + (icon ? "" : " noicon");
  if (href) return <Link className={cls} href={href as Route}>{inner}</Link>;
  if (onClick) return <button className={cls} onClick={onClick}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

export function Avatar({ name, lg }: { name: string; lg?: boolean }) {
  // stable soft color per name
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
  if (!open) return null;
  return (
    <div className="qm2-scrim" onClick={onClose} role="presentation">
      <div className="qm2-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="qm2-grab" />
        <div className="qm2-top"><strong style={{ fontSize: 17 }}>{title}</strong><button className="qm2-icon-btn" onClick={onClose} aria-label="Close"><X size={22} /></button></div>
        {children}
      </div>
    </div>
  );
}

export const tel = (phone: string) => `tel:${phone}`;
export const sms = (phone: string) => `sms:${phone}`;
export const maps = (addr: string) => `https://maps.apple.com/?q=${encodeURIComponent(addr)}`;
