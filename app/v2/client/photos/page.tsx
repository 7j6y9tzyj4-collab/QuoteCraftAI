"use client";
import { Image as ImageIcon } from "lucide-react";
import PortalHeader from "@/components/v2/client/Header";
import { useShell } from "@/components/v2/Shell";
import { useClientData } from "@/components/v2/client/ClientShell";

export default function ClientPhotos() {
  const { t } = useShell();
  const { photos: portalPhotos } = useClientData();
  return (
    <div className="qm2-page">
      <PortalHeader />
      <h1 className="qm2-large">{t("Photos")}</h1>
      <div className="qm2-sub">{t("Only photos your contractor shared with you are shown.")}</div>
      {portalPhotos.map(s => (
        <div key={s.stage}>
          <div className="qm2-caption">{t(s.label)} · {s.count}</div>
          {s.count === 0 ? <div className="qm2-card qm2-empty">{t("Nothing here yet.")}</div> : (
            <div className="qm2-photos">{Array.from({ length: s.count }, (_, i) => <div key={i} className="qm2-ph" style={{ ["--h" as string]: s.hue + i * 5 }}><ImageIcon size={22} /></div>)}</div>
          )}
        </div>
      ))}
    </div>
  );
}
