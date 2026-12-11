"use client";
import { Camera, Upload, Receipt, X } from "lucide-react";
import { Badge, DemoBadge, DemoNote, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { usePhotoUrls } from "@/components/v2/usePhotoUrls";
import { useWorkerData } from "@/components/v2/worker/WorkerShell";
import { money } from "@/lib/v2/format";
import { receiptLabel } from "@/lib/v2/labels";

export default function WorkerReceipts() {
  const { toast, t, locale } = useShell();
  const { receipts } = useWorkerData();
  const { photos, add, remove } = usePhotoUrls(6);
  const onFiles = (fs: FileList | null) => { if (add(fs) > 0) toast(t("Demo — the photo stays on this device")); };
  return (
    <div className="qm2-page">
      <div className="qm2-top"><span /><DemoBadge /></div>
      <h1 className="qm2-large">{t("Receipts")}</h1>
      <div className="qm2-space" />
      <div className="qm2-row-flex" style={{ alignItems: "stretch" }}>
        <label className="qm2-primary" style={{ cursor: "pointer", flex: 1 }}><Camera size={20} />{t("Take Photo")}<input type="file" accept="image/*" capture="environment" hidden onChange={e => { onFiles(e.target.files); e.target.value = ""; }} /></label>
        <label className="qm2-secondary" style={{ cursor: "pointer", flex: 1, minHeight: 54, borderRadius: 16 }}><Upload size={20} />{t("Upload")}<input type="file" accept="image/*,application/pdf" multiple hidden onChange={e => { onFiles(e.target.files); e.target.value = ""; }} /></label>
      </div>
      {photos.length > 0 && (
        <div className="qm2-thumbs" style={{ marginTop: 12 }}>
          {photos.map((ph, i) => (
            <span className="qm2-thumb" key={ph.id}>
              <img src={ph.url} alt={t("Photo {n}", { n: i + 1 })} />
              <button type="button" aria-label={`${t("Remove")}: ${t("Photo {n}", { n: i + 1 })}`} onClick={() => remove(ph.id)}><X size={14} /></button>
            </span>
          ))}
        </div>
      )}

      <div className="qm2-caption">{t("Sent receipts")}</div>
      <div className="qm2-list">
        {receipts.map(r => (
          <Row key={r.id} wrap icon={<Receipt size={18} />} iconBg="#FF9500" title={`${r.vendor} · ${money(r.amount, true)}`} sub={`${fmtDate(r.date, locale)} · ${r.projectTitle}`}
            end={<Badge tone={receiptLabel[r.status].tone}>{t(receiptLabel[r.status].label)}</Badge>} chevron={false} />
        ))}
      </div>
      <DemoNote>{t("Sample content. In the app this opens the existing screen with your data.")}</DemoNote>
    </div>
  );
}
