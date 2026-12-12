"use client";
// QuoteMaister 2.0 demo shell, shared by the three portals (owner / worker / client):
// appearance (Light / Dark / System), language (independent per portal), bottom tab bar on phones,
// sidebar on iPad / Mac, toast. No data access here.
import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { Check } from "lucide-react";
import { LANGS, isLang, translate, type Lang } from "@/lib/v2/i18n";
import UpdateBanner from "@/components/v2/UpdateBanner";

export type Appearance = "light" | "dark" | "system";
export type Scope = "owner" | "worker" | "client";
export type TabDef = { href: Route; label: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }>; also?: string[] };
type Ctx = {
  scope: Scope; appearance: Appearance; setAppearance: (a: Appearance) => void; toast: (m: string) => void;
  lang: Lang; setLang: (l: Lang) => void; locale: string; t: (s: string, vars?: Record<string, string | number>) => string;
};
const ShellCtx = createContext<Ctx>({ scope: "owner", appearance: "system", setAppearance: () => {}, toast: () => {}, lang: "en", setLang: () => {}, locale: "en-US", t: s => s });
export const useShell = () => useContext(ShellCtx);

const A_KEY = "qm2-appearance";

// `bare`: a full-screen page with no tab bar or side bar (the sign-in screen).
export default function Shell({ scope, tabs, brand, footer, children, bare }: { scope: Scope; tabs: TabDef[]; brand: ReactNode; footer?: ReactNode; children: ReactNode; bare?: boolean }) {
  const path = (usePathname() || "/v2").replace(/(.)\/$/, "$1");   // static export uses trailing slashes
  const [appearance, setA] = useState<Appearance>("system");
  const [lang, setL] = useState<Lang>("en");
  const [msg, setMsg] = useState("");
  const L_KEY = `qm2-lang-${scope}`;       // each portal remembers its own language
  useEffect(() => {
    try {
      const a = localStorage.getItem(A_KEY); if (a === "light" || a === "dark" || a === "system") setA(a);
      const q = new URLSearchParams(window.location.search);
      const qa = q.get("theme"); if (qa === "light" || qa === "dark" || qa === "system") setA(qa);
      const ql = q.get("lang"), sl = localStorage.getItem(L_KEY), nl = (navigator.language || "en").slice(0, 2).toLowerCase();
      if (isLang(ql)) { setL(ql); localStorage.setItem(L_KEY, ql); } else if (isLang(sl)) setL(sl); else if (isLang(nl)) setL(nl);
    } catch { /* storage unavailable */ }
  }, [L_KEY]);
  // The preview shares <html> with the rest of the site: set its language while a portal is on screen and put the
  // previous value back when the portal unmounts (or the language changes), so /v2 never leaves the site mislabeled.
  useEffect(() => {
    const el = document.documentElement, prev = el.getAttribute("lang");
    el.lang = LANGS.find(l => l.code === lang)?.locale || "en-US";
    return () => { if (prev === null) el.removeAttribute("lang"); else el.setAttribute("lang", prev); };
  }, [lang]);
  const setAppearance = useCallback((a: Appearance) => { setA(a); try { localStorage.setItem(A_KEY, a); } catch { /* storage unavailable */ } }, []);
  const setLang = useCallback((l: Lang) => { setL(l); try { localStorage.setItem(L_KEY, l); } catch { /* storage unavailable */ } }, [L_KEY]);
  const toast = useCallback((m: string) => { setMsg(m); window.setTimeout(() => setMsg(""), 2200); }, []);
  const t = useCallback((s: string, vars?: Record<string, string | number>) => translate(lang, s, vars), [lang]);
  const locale = LANGS.find(l => l.code === lang)?.locale || "en-US";
  const root = tabs[0]?.href || "/v2";
  const active = (tab: TabDef) => tab.href === root ? path === root : path.startsWith(tab.href) || !!tab.also?.some(p => path.startsWith(p));
  const ctx = useMemo(() => ({ scope, appearance, setAppearance, toast, lang, setLang, locale, t }), [scope, appearance, setAppearance, toast, lang, setLang, locale, t]);

  return (
    <ShellCtx.Provider value={ctx}>
      <div className="qm2" data-theme={appearance} data-scope={scope} data-bare={bare ? "" : undefined} lang={locale}>
        {!bare && <nav className="qm2-side" aria-label={t("Main")}>
          <div className="qm2-brand">{brand}</div>
          {tabs.map(tab => (
            <Link key={tab.href} href={tab.href} aria-current={active(tab) ? "page" : undefined}><tab.Icon size={20} strokeWidth={2} />{t(tab.label)}</Link>
          ))}
          {footer && <div className="qm2-side-foot">{footer}</div>}
        </nav>}
        <main className="qm2-scroll"><UpdateBanner />{children}{footer && <div className="qm2-foot">{footer}</div>}</main>
        {!bare && <nav className="qm2-tabbar" aria-label={t("Main")}>
          {tabs.map(tab => (
            <Link key={tab.href} href={tab.href} className="qm2-tab" aria-current={active(tab) ? "page" : undefined}>
              <tab.Icon size={24} strokeWidth={active(tab) ? 2.2 : 1.8} /><span>{t(tab.label)}</span>
            </Link>
          ))}
        </nav>}
        {msg && <div className="qm2-toast" role="status"><Check size={16} />{msg}</div>}
      </div>
    </ShellCtx.Provider>
  );
}
