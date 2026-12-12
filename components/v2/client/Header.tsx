"use client";
import { useState } from "react";
import { Globe } from "lucide-react";
import { AppearanceCard, DemoBadge, LanguageList, Sheet } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useClientData } from "./ClientShell";

export default function PortalHeader() {
  const { t } = useShell();
  const { company } = useClientData();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="qm2-top">
        <div className="qm2-row-flex" style={{ minWidth: 0 }}>
          <span className="qm2-logo" aria-hidden>{company.mark}</span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: "block", fontWeight: 700, fontSize: 17, letterSpacing: "-0.01em", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{company.name}</span>
            <span className="qm2-sub" style={{ display: "block", fontSize: 13 }}>{t("Your Project Portal")}</span>
          </span>
        </div>
        <div className="qm2-top-actions"><DemoBadge /><button className="qm2-icon-btn" aria-label={t("Language")} onClick={() => setOpen(true)}><Globe size={22} /></button></div>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={t("Language")}>
        <LanguageList />
        <p className="qm2-sub" style={{ margin: "8px 4px 0", fontSize: 13 }}>{t("Documents (PDF), AI answers and push notifications are not translated yet — they stay in the language they were created in.")}</p>
        <div className="qm2-caption">{t("Appearance")}</div>
        <AppearanceCard />
      </Sheet>
    </>
  );
}
