"use client";
import Link from "next/link";
import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { Badge, DemoBadge, Row, Segmented, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { clientById, estimateStatus, estimates, money } from "@/lib/v2/demo";

type F = "all" | "open" | "accepted" | "draft";
export default function Estimates() {
  const { t, locale } = useShell();
  const [f, setF] = useState<F>("all");
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  const list = estimates
    .filter(e => f === "all" || (f === "open" ? e.status === "sent" || e.status === "viewed" : e.status === f))
    .filter(e => !s || [e.title, clientById(e.clientId)?.name || "", e.id].some(x => x.toLowerCase().includes(s)));
  return (
    <div className="qm2-page">
      <div className="qm2-top"><DemoBadge /><div className="qm2-top-actions"><Link className="qm2-icon-btn" aria-label={t("New Estimate")} href="/v2/estimates/new"><Plus size={26} /></Link></div></div>
      <h1 className="qm2-large">{t("Estimates")}</h1>
      <div className="qm2-toolbar"><label className="qm2-search"><Search size={18} /><input placeholder={t("Search estimates")} value={q} onChange={e => setQ(e.target.value)} aria-label={t("Search estimates")} /></label></div>
      <Segmented label={t("Status")} value={f} onChange={setF} options={[{ value: "all", label: t("All") }, { value: "open", label: t("Awaiting") }, { value: "accepted", label: t("Accepted") }, { value: "draft", label: t("Drafts") }]} />
      <div className="qm2-space" />
      <Link className="qm2-primary" href="/v2/estimates/new"><Plus size={22} strokeWidth={2.4} />{t("New Estimate")}</Link>
      <div className="qm2-space" />
      {list.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : (
        <div className="qm2-list">
          {list.map(e => {
            const st = estimateStatus[e.status];
            return <Row key={e.id} href="/v2/estimates/new?demo=result" title={e.title}
              sub={`${clientById(e.clientId)?.name} · #${e.id.slice(2)} · ${fmtDate(e.date, locale)}`}
              end={<span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}><span className="qm2-num" style={{ color: "var(--text)", fontWeight: 600 }}>{money(e.total)}</span><Badge tone={st.tone}>{t(st.label)}</Badge></span>} />;
          })}
        </div>
      )}
    </div>
  );
}
