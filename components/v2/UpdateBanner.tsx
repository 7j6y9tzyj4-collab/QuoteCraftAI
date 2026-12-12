"use client";
// "New version" banner (inventory S12) for every portal. Shown only when a newer version is out; Reload restarts
// the app on the new version, as the current Update button does.
import { useSyncExternalStore } from "react";
import { RefreshCw } from "lucide-react";
import { useShell } from "@/components/v2/Shell";
import { isFresh, versionStore } from "@/lib/v2/appVersion";

export default function UpdateBanner() {
  const { t } = useShell();
  const s = useSyncExternalStore(versionStore.subscribe, versionStore.version, versionStore.version);
  if (!isFresh(s)) return null;
  return (
    <div className="qm2-page" style={{ paddingBottom: 0, minHeight: 0 }}><div role="status" className="qm2-card qm2-pad" style={{ display: "flex", alignItems: "center", gap: 12, margin: "8px 0 0" }}>
      <span className="qm2-row-ico" style={{ background: "#34C759", flex: "none" }}><RefreshCw size={18} /></span>
      <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block" }}>{t("New version available")}</b><span className="qm2-row-sub" style={{ display: "block", whiteSpace: "normal" }}>{t("Reload to start using it. Your data stays as it is.")}</span></span>
      <button className="qm2-primary" style={{ flex: "none", width: "auto", padding: "0 16px", minHeight: 44 }} onClick={() => window.location.reload()}>{t("Reload")}</button>
    </div></div>
  );
}
