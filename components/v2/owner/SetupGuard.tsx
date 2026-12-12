"use client";
// Opens the first-run set-up (S02) by itself for a new demo account — once per browser session, never on the set-up
// page, never after it was finished or skipped (lib/v2/setupStore.ts). Renders nothing.
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { currentAccount, readState, redirectKey, shouldAutoOpen } from "@/lib/v2/setupStore";

const store = (k: "localStorage" | "sessionStorage") => { try { return window[k]; } catch { return null; } };

export default function SetupGuard() {
  const path = usePathname() || "/v2";
  const router = useRouter();
  useEffect(() => {
    const local = store("localStorage"), session = store("sessionStorage");
    const acct = currentAccount(local);
    let opened = false;
    try { opened = session?.getItem(redirectKey(acct)) === "1"; } catch { opened = true; }   // no session storage: never redirect
    if (!session) opened = true;
    if (!shouldAutoOpen(path, acct, readState(local, acct), opened)) return;
    try { session?.setItem(redirectKey(acct), "1"); } catch { return; }
    router.replace("/v2/welcome");
  }, [path, router]);
  return null;
}
