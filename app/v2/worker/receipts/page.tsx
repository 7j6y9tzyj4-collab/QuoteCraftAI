"use client";
import { useEffect, useState } from "react";
import { Camera, Upload, Receipt } from "lucide-react";
import { Badge, DemoBadge, DemoNote, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { money, projectById } from "@/lib/v2/demo";
import { receiptLabel, workerReceipts } from "@/lib/v2/demo2";

export default function WorkerReceipts() {
  const { toast, t, locale } = useShell();
  const [pics, setPics] = useState<string[]>([]);
  useEffect(() => () => pics.forEach(u => URL.revokeObjectURL(u)), [pics]);
  const onFiles = (fs: FileList | null) => { const list = Array.from(fs || []).slice(0, 6); if (!list.length) return; setPics(p => [...p, ...list.map(f => URL.createObjectURL(f))]); toast(t("Demo — the photo stays on this device")); };
  return (
    <div className="qm2-page">
      <div className="qm2-top"><span /><DemoBadge /></div>
      <h1 className="qm2-large">{t("Receipts")}</h1>
      <div className="qm2-space" />
      <div className="qm2-row-flex" style={{ alignItems: "stretch" }}>
        <label className="qm2-primary" style={{ cursor: "pointer", flex: 1 }}><Camera size={20} />{t("Take Photo")}<input type="file" accept="image/*" capture="environment" hidden onChange={e => { onFiles(e.target.files); e.target.value = ""; }} /></label>
        <label className="qm2-secondary" style={{ cursor: "pointer", flex: 1, minHeight: 54, borderRadius: 16 }}><Upload size={20} />{t("Upload")}<input type="file" accept="image/*,application/pdf" multiple hidden onChange={e => { onFiles(e.target.files); e.target.value = ""; }} /></label>
      </div>
      {pics.length > 0 && <div className="qm2-thumbs" style={{ marginTop: 12 }}>{pics.map((u, i) => <img key={u} src={u} alt={`${i + 1}`} />)}</div>}

      <div className="qm2-caption">{t("Sent receipts")}</div>
      <div className="qm2-list">
        {workerReceipts.map(r => (
          <Row key={r.id} wrap icon={<Receipt size={18} />} iconBg="#FF9500" title={`${r.vendor} · ${money(r.amount, true)}`} sub={`${fmtDate(r.date, locale)} · ${projectById(r.projectId)?.title}`}
            end={<Badge tone={receiptLabel[r.status].tone}>{t(receiptLabel[r.status].label)}</Badge>} chevron={false} />
        ))}
      </div>
      <DemoNote>{t("Sample content. In the app this opens the existing screen with your data.")}</DemoNote>
    </div>
  );
}
