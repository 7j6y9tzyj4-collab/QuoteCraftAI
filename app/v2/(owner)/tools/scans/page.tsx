"use client";
// More › 3D Scans & Room Plans: the site-survey tools in one place, sharing one survey. Site survey (C05) and room plan
// (C06) are here; the 3D view (C07) and iPhone scan (C08) follow in their own pull requests and are shown as "coming next".
import { Box, ClipboardList, PencilRuler, ScanLine } from "lucide-react";
import { BackBar, Badge, Row } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";

export default function Scans() {
  const { t } = useShell();
  const next = [
    { icon: <Box size={18} />, bg: "#AF52DE", title: t("3D view"), sub: t("3D room, fixtures, picture of the finished room") },
    { icon: <ScanLine size={18} />, bg: "#30B0C7", title: t("Scan with iPhone"), sub: t("LiDAR scan with the QuoteMaister Scan app") },
  ];
  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("3D Scans & Room Plans")}</h1>
      <div className="qm2-list" style={{ marginTop: 12 }}>
        <Row href="/v2/tools/survey" icon={<ClipboardList size={18} />} iconBg="#007AFF" title={t("Site survey")} sub={t("Rooms, sizes, photos, notes, work plan")} />
        <Row href="/v2/tools/plan" icon={<PencilRuler size={18} />} iconBg="#FF9500" title={t("Room plan")} sub={t("Draw by finger, sketch from sizes, floor plan")} />
      </div>
      <div className="qm2-caption">{t("Coming next")}</div>
      <div className="qm2-list">
        {next.map(n => (
          <div key={n.title} className="qm2-row" aria-disabled="true">
            <span className="qm2-row-ico" style={{ background: n.bg, opacity: 0.6 }}>{n.icon}</span>
            <span className="qm2-row-main wrap"><span className="qm2-row-title">{n.title}</span><span className="qm2-row-sub" style={{ display: "block" }}>{n.sub}</span></span>
            <Badge tone="gray">{t("Later")}</Badge>
          </div>))}
      </div>
    </div>
  );
}
