"use client";
import { useState } from "react";
import { Bell, LifeBuoy } from "lucide-react";
import { AppearanceCard, Avatar, DemoBadge, LanguageList, Row } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { ME, portal, workerById } from "@/lib/v2/demo2";

export default function WorkerMore() {
  const { toast, t } = useShell();
  const [push, setPush] = useState(true);
  const me = workerById(ME)!;
  return (
    <div className="qm2-page">
      <div className="qm2-top"><span /><DemoBadge /></div>
      <h1 className="qm2-large">{t("More")}</h1>
      <div className="qm2-space" />
      <div className="qm2-list">
        <div className="qm2-row" style={{ minHeight: 72 }}>
          <Avatar name={me.name} />
          <span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block", fontWeight: 600 }}>{me.name}</span><span className="qm2-row-sub" style={{ display: "block" }}>{t(me.role)} · {portal.company.name}</span></span>
        </div>
      </div>
      <div className="qm2-caption">{t("Language")}</div>
      <LanguageList />
      <div className="qm2-caption">{t("Appearance")}</div>
      <AppearanceCard />
      <div className="qm2-caption">{t("Settings")}</div>
      <div className="qm2-list">
        <label className="qm2-row" style={{ cursor: "pointer" }}>
          <span className="qm2-row-ico" style={{ background: "#FF3B30" }}><Bell size={18} /></span>
          <span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block" }}>{t("Notifications")}</span></span>
          <input type="checkbox" className="qm2-switch" checked={push} onChange={e => setPush(e.target.checked)} aria-label={t("Notifications")} />
        </label>
        <Row onClick={() => toast(t("Opens help"))} icon={<LifeBuoy size={18} />} iconBg="#FF9500" title={t("Help")} />
      </div>
      <p className="qm2-sub" style={{ textAlign: "center", marginTop: 16 }}>{t("Your personal link stays the same.")}</p>
    </div>
  );
}
