"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, Search, SlidersHorizontal, MapPin } from "lucide-react";
import { Badge, DemoBadge, Segmented } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, clientById, money, projectStatus, received, type Status } from "@/lib/v2/demo";
import { liveProjects } from "@/lib/v2/projectMoney";
import { useMoney } from "@/components/v2/owner/useMoney";

export default function Projects() {
  const { toast, t } = useShell();
  const [tab, setTab] = useState<Status>("active");
  const [q, setQ] = useState("");
  const all = useMoney();
  const projects = useMemo(() => liveProjects(all), [all]);   // received / balance follow the visit's changes
  const counts = { active: 0, upcoming: 0, completed: 0 } as Record<Status, number>;
  projects.forEach(p => { counts[p.status]++; });
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return projects.filter(p => p.status === tab).filter(p => !s || [p.title, p.city, p.address, clientById(p.clientId)?.name || ""].some(x => x.toLowerCase().includes(s)));
  }, [tab, q, projects]);
  return (
    <div className="qm2-page">
      <div className="qm2-top"><DemoBadge /><div className="qm2-top-actions"><button className="qm2-icon-btn" aria-label={t("Add project")} onClick={() => toast(t("Opens the new project form"))}><Plus size={26} /></button></div></div>
      <h1 className="qm2-large">{t("Projects")}</h1>
      <div className="qm2-toolbar">
        <label className="qm2-search"><Search size={18} /><input placeholder={t("Search projects")} value={q} onChange={e => setQ(e.target.value)} aria-label={t("Search projects")} /></label>
        <button className="qm2-icon-btn" aria-label={t("Filters")} onClick={() => toast(t("Filters: client, city, date"))}><SlidersHorizontal size={22} /></button>
      </div>
      <div className="qm2-stats" style={{ marginBottom: 14 }}>
        <div className="qm2-stat"><b>{counts.active}</b><span>{t("Active")}</span></div>
        <div className="qm2-stat"><b>{counts.upcoming}</b><span>{t("Upcoming")}</span></div>
        <div className="qm2-stat"><b>{counts.completed}</b><span>{t("Completed")}</span></div>
      </div>
      <Segmented label={t("Status")} value={tab} onChange={setTab} options={[{ value: "active", label: t("Active") }, { value: "upcoming", label: t("Upcoming") }, { value: "completed", label: t("Completed") }]} />
      <div className="qm2-space" />
      {list.length === 0 && <div className="qm2-empty">{t("Nothing here yet.")}</div>}
      {list.map(p => {
        const c = clientById(p.clientId)!, st = projectStatus[p.status];
        const pct = p.tasks ? Math.round((p.tasks.done / p.tasks.total) * 100) : null;
        return (
          <Link key={p.id} href={`/v2/projects/${p.id}`} className="qm2-pcard">
            <div className="qm2-pcard-top">
              <div style={{ minWidth: 0 }}>
                <h3>{p.title}</h3>
                <div className="qm2-row-sub">{c.name}</div>
                <div className="qm2-row-sub" style={{ display: "flex", alignItems: "center", gap: 4 }}><MapPin size={13} />{p.city}</div>
              </div>
              <Badge tone={st.tone}>{t(st.label)}</Badge>
            </div>
            <div className="qm2-money3">
              <div><span>{t("Contract")}</span><b>{money(p.contract)}</b></div>
              <div><span>{t("Received")}</span><b>{money(received(p))}</b></div>
              <div><span>{t("Balance")}</span><b>{money(balance(p))}</b></div>
            </div>
            {pct !== null && (
              <div style={{ marginTop: 12 }}>
                <div className="qm2-row-sub" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><span>{t("Work Progress")} · {t("{a} of {b} tasks", { a: p.tasks!.done, b: p.tasks!.total })}</span><span className="qm2-num">{pct}%</span></div>
                <div className="qm2-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
              </div>
            )}
          </Link>
        );
      })}
    </div>
  );
}
