"use client";
import { FileText, FileCheck2, ReceiptText, FileSignature, BadgeCheck } from "lucide-react";
import PortalHeader from "@/components/v2/client/Header";
import { Badge, Row, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useApprovals, useClientData } from "@/components/v2/client/ClientShell";
import { docAmountLabel } from "@/lib/v2/clientDocs";
import { money } from "@/lib/v2/format";
import { docKind, docState, type DocKind } from "@/lib/v2/labels";

const ICON: Record<DocKind, { I: typeof FileText; bg: string }> = {
  estimate: { I: FileText, bg: "#007AFF" }, approved: { I: FileCheck2, bg: "#34C759" }, invoice: { I: ReceiptText, bg: "#5856D6" }, change: { I: FileSignature, bg: "#FF9500" }, receipt: { I: BadgeCheck, bg: "#30B0C7" },
};
export default function ClientDocuments() {
  const { t, locale } = useShell();
  const { docs: all } = useClientData();
  const { approved } = useApprovals();
  const kinds: DocKind[] = ["change", "estimate", "approved", "invoice", "receipt"];
  return (
    <div className="qm2-page">
      <PortalHeader />
      <h1 className="qm2-large">{t("Documents")}</h1>
      {kinds.map(k => {
        const docs = all.filter(d => d.kind === k);
        if (!docs.length) return null;
        const { I, bg } = ICON[k];
        return (
          <div key={k}>
            <div className="qm2-caption">{t(docKind[k])}</div>
            <div className="qm2-list">
              {docs.map(d => <Row key={d.id} wrap href={`/v2/client/doc?id=${d.id}`} icon={<I size={18} />} iconBg={bg} title={d.title}
                sub={<>{fmtDate(d.date, locale, { month: "short", day: "numeric", year: "numeric" })} · {docAmountLabel(d, approved[d.id], money)} <Badge tone={(approved[d.id] ? docState.approved : docState[d.state]).tone}>{t((approved[d.id] ? docState.approved : docState[d.state]).label)}</Badge></>} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}
