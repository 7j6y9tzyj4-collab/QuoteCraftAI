"use client";
import { useState } from "react";
import { Search, UserPlus } from "lucide-react";
import { Avatar, DemoBadge, Row } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { clients, money, projectsOf, sum } from "@/lib/v2/demo";

export default function Clients() {
  const { toast, t } = useShell();
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  const rows = clients.map(c => { const ps = projectsOf(c.id); return { c, n: ps.length, value: sum(ps.map(p => p.contract)), active: ps.some(p => p.status !== "completed") }; });
  const list = rows.filter(r => !s || [r.c.name, r.c.city, r.c.phone, r.c.email].some(x => x.toLowerCase().includes(s))).sort((a, b) => a.c.name.localeCompare(b.c.name));
  return (
    <div className="qm2-page">
      <div className="qm2-top"><DemoBadge /><div className="qm2-top-actions"><button className="qm2-icon-btn" aria-label={t("Add Client")} onClick={() => toast(t("Opens the new client form"))}><UserPlus size={24} /></button></div></div>
      <h1 className="qm2-large">{t("Clients")}</h1>
      <div className="qm2-toolbar"><label className="qm2-search"><Search size={18} /><input placeholder={t("Search clients")} value={q} onChange={e => setQ(e.target.value)} aria-label={t("Search clients")} /></label></div>
      <div className="qm2-stats two" style={{ marginBottom: 14 }}>
        <div className="qm2-stat"><b>{clients.length}</b><span>{t("Total Clients")}</span></div>
        <div className="qm2-stat"><b>{rows.filter(r => r.active).length}</b><span>{t("Active Clients")}</span></div>
      </div>
      {list.length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : (
        <div className="qm2-list">
          {list.map(({ c, n, value }) => (
            <Row key={c.id} href={`/v2/clients/${c.id}`} icon={<Avatar name={c.name} />} iconBg="transparent" title={c.name}
              sub={`${t("Projects")}: ${n} · ${c.city}`} end={<span className="qm2-num">{money(value)}</span>} />
          ))}
        </div>
      )}
    </div>
  );
}
