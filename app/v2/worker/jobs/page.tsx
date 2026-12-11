"use client";
import { Navigation, Phone, MapPin, CalendarDays, Square } from "lucide-react";
import { Badge, DemoBadge, fmtDate, maps, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { projectStatus, today } from "@/lib/v2/demo";
import { portal, workerJobs, workerTasks } from "@/lib/v2/demo2";

export default function WorkerJobs() {
  const { t, locale } = useShell();
  return (
    <div className="qm2-page">
      <div className="qm2-top"><span /><DemoBadge /></div>
      <h1 className="qm2-large">{t("Jobs")}</h1>
      <div className="qm2-sub">{t("Projects assigned to you")}</div>
      <div className="qm2-space" />
      {workerJobs.map(p => {
        const st = projectStatus[p.status], todayJob = today.jobs.find(j => j.projectId === p.id), tasks = workerTasks[p.id] || [];
        return (
          <div className="qm2-pcard" key={p.id}>
            <div className="qm2-pcard-top"><h3>{p.title}</h3><Badge tone={st.tone}>{t(st.label)}</Badge></div>
            <div className="qm2-row-sub" style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4, whiteSpace: "normal" }}><MapPin size={13} />{p.address}, {p.city}</div>
            <div className="qm2-row-sub" style={{ display: "flex", alignItems: "center", gap: 4, whiteSpace: "normal" }}><CalendarDays size={13} />{todayJob ? `${t("Today")} · ${todayJob.time}` : `${t("Start")}: ${fmtDate(p.start, locale)}`}</div>
            {tasks.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <div className="qm2-flabel">{t("Tasks")}</div>
                {tasks.map(x => <div key={x} className="qm2-task"><Square size={16} />{x}</div>)}
              </div>
            )}
            <div className="qm2-job-actions" style={{ paddingLeft: 0 }}>
              <a href={maps(`${p.address}, ${p.city}`)} target="_blank" rel="noreferrer"><Navigation size={15} />{t("Directions")}</a>
              <a href={tel(portal.company.phone)}><Phone size={15} />{t("Call")} {portal.company.person.split(" ")[0]}</a>
            </div>
          </div>
        );
      })}
      <p className="qm2-sub" style={{ textAlign: "center" }}>{t("Client contacts are shared by the office when needed.")}</p>
    </div>
  );
}
