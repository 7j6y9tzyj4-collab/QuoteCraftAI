"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Plus, Search, SlidersHorizontal, MapPin } from "lucide-react";
import { Badge, DemoBadge, Segmented } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { balance, clientById, money, projectStatus, projects, received, type Status } from "@/lib/v2/demo";

export default function Projects() {
  const { toast } = useShell();
  const [tab, setTab] = useState<Status>("active");
  const [q, setQ] = useState("");
  const counts = { active: 0, upcoming: 0, completed: 0 } as Record<Status, number>;
  projects.forEach(p => { counts[p.status]++; });
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return projects.filter(p => p.status === tab).filter(p => !s || [p.title, p.city, p.address, clientById(p.clientId)?.name || ""].some(x => x.toLowerCase().includes(s)));
  }, [tab, q]);
  return (
    <div className="qm2-page">
      <div className="qm2-top"><DemoBadge /><div className="qm2-top-actions"><button className="qm2-icon-btn" aria-label="Add project" onClick={() => toast("New project opens here")}><Plus size={26} /></button></div></div>
      <h1 className="qm2-large">Projects</h1>
      <div className="qm2-toolbar">
        <label className="qm2-search"><Search size={18} /><input placeholder="Search projects" value={q} onChange={e => setQ(e.target.value)} aria-label="Search projects" /></label>
        <button className="qm2-icon-btn" aria-label="Filters" onClick={() => toast("Filters: client, city, date")}><SlidersHorizontal size={22} /></button>
      </div>
      <div className="qm2-stats" style={{ marginBottom: 14 }}>
        <div className="qm2-stat"><b>{counts.active}</b><span>Active</span></div>
        <div className="qm2-stat"><b>{counts.upcoming}</b><span>Upcoming</span></div>
        <div className="qm2-stat"><b>{counts.completed}</b><span>Completed</span></div>
      </div>
      <Segmented label="Project status" value={tab} onChange={setTab} options={[{ value: "active", label: "Active" }, { value: "upcoming", label: "Upcoming" }, { value: "completed", label: "Completed" }]} />
      <div className="qm2-space" />
      {list.length === 0 && <div className="qm2-empty">No projects here{q ? ` for “${q}”` : ""}.</div>}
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
              <Badge tone={st.tone}>{st.label}</Badge>
            </div>
            <div className="qm2-money3">
              <div><span>Contract</span><b>{money(p.contract)}</b></div>
              <div><span>Received</span><b>{money(received(p))}</b></div>
              <div><span>Balance</span><b>{money(balance(p))}</b></div>
            </div>
            {pct !== null && (
              <div style={{ marginTop: 12 }}>
                <div className="qm2-row-sub" style={{ display: "flex", justifyContent: "space-between" }}><span>Work progress · {p.tasks!.done}/{p.tasks!.total} tasks</span><span className="qm2-num">{pct}%</span></div>
                <div className="qm2-progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${pct}%` }} /></div>
              </div>
            )}
          </Link>
        );
      })}
    </div>
  );
}
