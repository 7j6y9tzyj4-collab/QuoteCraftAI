"use client";
// QuoteMaister 2.0 demo shell: appearance (Light / Dark / System), bottom tab bar on phones,
// sidebar on iPad / Mac, toast + sheet helpers. No data access here.
import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { House, FolderKanban, FileText, Users, Ellipsis, Check } from "lucide-react";

export type Appearance = "light" | "dark" | "system";
type Ctx = { appearance: Appearance; setAppearance: (a: Appearance) => void; toast: (m: string) => void };
const ShellCtx = createContext<Ctx>({ appearance: "system", setAppearance: () => {}, toast: () => {} });
export const useShell = () => useContext(ShellCtx);

const TABS: { href: Route; label: string; Icon: typeof House }[] = [
  { href: "/v2", label: "Home", Icon: House },
  { href: "/v2/projects", label: "Projects", Icon: FolderKanban },
  { href: "/v2/estimates", label: "Estimates", Icon: FileText },
  { href: "/v2/clients", label: "Clients", Icon: Users },
  { href: "/v2/more", label: "More", Icon: Ellipsis },
];
const KEY = "qm2-appearance";

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname() || "/v2";
  const [appearance, setA] = useState<Appearance>("system");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    try { const v = localStorage.getItem(KEY); if (v === "light" || v === "dark" || v === "system") setA(v); } catch { /* storage unavailable */ }
  }, []);
  const setAppearance = useCallback((a: Appearance) => { setA(a); try { localStorage.setItem(KEY, a); } catch { /* storage unavailable */ } }, []);
  const toast = useCallback((m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 2200); }, []);
  const active = (href: string) => href === "/v2" ? path === "/v2" : path.startsWith(href) || (href === "/v2/more" && path.startsWith("/v2/finances"));

  return (
    <ShellCtx.Provider value={{ appearance, setAppearance, toast }}>
      <div className="qm2" data-theme={appearance}>
        <nav className="qm2-side" aria-label="Main">
          <div className="qm2-brand">QuoteMaister</div>
          {TABS.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-current={active(href) ? "page" : undefined}><Icon size={20} strokeWidth={2} />{label}</Link>
          ))}
        </nav>
        <main className="qm2-scroll">{children}</main>
        <nav className="qm2-tabbar" aria-label="Main">
          {TABS.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className="qm2-tab" aria-current={active(href) ? "page" : undefined}>
              <Icon size={24} strokeWidth={active(href) ? 2.2 : 1.8} />{label}
            </Link>
          ))}
        </nav>
        {msg && <div className="qm2-toast" role="status"><Check size={16} />{msg}</div>}
      </div>
    </ShellCtx.Provider>
  );
}
