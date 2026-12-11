"use client";
import Link from "next/link";
import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { Badge, DemoBadge, Row, Segmented } from "@/components/v2/ui";
import { clientById, estimateStatus, estimates, money } from "@/lib/v2/demo";

type F = "all" | "open" | "accepted" | "draft";
export default function Estimates() {
  const [f, setF] = useState<F>("all");
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  const list = estimates
    .filter(e => f === "all" || (f === "open" ? e.status === "sent" || e.status === "viewed" : e.status === f))
    .filter(e => !s || [e.title, clientById(e.clientId)?.name || "", e.id].some(x => x.toLowerCase().includes(s)));
  return (
    <div className="qm2-page">
      <div className="qm2-top"><DemoBadge /><div className="qm2-top-actions"><Link className="qm2-icon-btn" aria-label="New estimate" href="/v2/estimates/new"><Plus size={26} /></Link></div></div>
      <h1 className="qm2-large">Estimates</h1>
      <div className="qm2-toolbar"><label className="qm2-search"><Search size={18} /><input placeholder="Search estimates" value={q} onChange={e => setQ(e.target.value)} aria-label="Search estimates" /></label></div>
      <Segmented label="Estimate filter" value={f} onChange={setF} options={[{ value: "all", label: "All" }, { value: "open", label: "Awaiting" }, { value: "accepted", label: "Accepted" }, { value: "draft", label: "Drafts" }]} />
      <div className="qm2-space" />
      <Link className="qm2-primary" href="/v2/estimates/new"><Plus size={22} strokeWidth={2.4} />New Estimate</Link>
      <div className="qm2-space" />
      {list.length === 0 ? <div className="qm2-empty">No estimates.</div> : (
        <div className="qm2-list">
          {list.map(e => {
            const st = estimateStatus[e.status];
            return <Row key={e.id} href="/v2/estimates/new?demo=result" title={e.title}
              sub={`${clientById(e.clientId)?.name} · #${e.id.slice(2)} · ${new Date(e.date + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
              end={<span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}><span className="qm2-num" style={{ color: "var(--text)", fontWeight: 600 }}>{money(e.total)}</span><Badge tone={st.tone}>{st.label}</Badge></span>} />;
          })}
        </div>
      )}
    </div>
  );
}
