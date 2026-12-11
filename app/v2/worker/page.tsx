"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Receipt, Camera, Clock, StickyNote, Navigation, Phone, MapPin, ChevronRight, CircleCheck } from "lucide-react";
import { Badge, DemoBadge, Row, fmtDate, maps, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { projectById } from "@/lib/v2/demo";
import { ME, activeShift, gpsLabel, portal, shiftLabel, workerActivity, workerById, workerTotals } from "@/lib/v2/demo2";

const pad = (n: number) => String(n).padStart(2, "0");

export default function WorkerHome() {
  const { toast, t, locale } = useShell();
  const me = workerById(ME)!, tot = workerTotals(ME), p = projectById(activeShift.projectId)!;
  const [sec, setSec] = useState(activeShift.startedMinutesAgo * 60);
  useEffect(() => { const i = window.setInterval(() => setSec(s => s + 1), 1000); return () => window.clearInterval(i); }, []);
  const timer = `${Math.floor(sec / 3600)}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
  return (
    <div className="qm2-page">
      <div className="qm2-top"><div><div className="qm2-sub">{portal.company.name}</div></div><DemoBadge /></div>
      <h1 className="qm2-large">{me.name}</h1>

      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Current shift")}>
        <div className="qm2-row-flex" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <span className="qm2-pill on"><CircleCheck size={14} />{t("On shift")}</span>
          <span className="qm2-pill"><MapPin size={14} />{t(gpsLabel[activeShift.gps].label)}</span>
        </div>
        <div className="qm2-fin-big" style={{ fontSize: 44, marginTop: 10 }} aria-live="off">{timer}</div>
        <div className="qm2-fin-label">{t("Started at")} {activeShift.startedAt} · {p.title}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">{t("This week")}</span><b>{tot.week} h</b></div>
          <div><span className="qm2-fin-label">{t("This month")}</span><b>{tot.month} h</b></div>
        </div>
        <button className="qm2-fin-link" onClick={() => toast(t("Demo — the shift keeps running"))}>{t("Finish work")} <ChevronRight size={18} /></button>
      </section>

      <div className="qm2-quick">
        <Link href="/v2/worker/receipts"><Receipt size={22} /><span>{t("Add Receipt")}</span></Link>
        <button onClick={() => toast(t("Opens the camera"))}><Camera size={22} /><span>{t("Upload Photos")}</span></button>
        <Link href="/v2/worker/hours"><Clock size={22} /><span>{t("Add Hours")}</span></Link>
        <button onClick={() => toast(t("Opens notes"))}><StickyNote size={22} /><span>{t("Add Note")}</span></button>
      </div>

      <h2 className="qm2-h2">{t("Today's Project")}</h2>
      <div className="qm2-list">
        <div className="qm2-job">
          <Link href="/v2/worker/jobs" className="qm2-job-head">
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", fontWeight: 600 }}>{p.title}</span>
              <span className="qm2-row-sub" style={{ display: "block" }}>{p.address}, {p.city}</span>
            </span>
            <ChevronRight size={18} className="qm2-chev" />
          </Link>
          <div className="qm2-job-actions" style={{ paddingLeft: 0 }}>
            <a href={maps(`${p.address}, ${p.city}`)} target="_blank" rel="noreferrer"><Navigation size={15} />{t("Directions")}</a>
            <a href={tel(portal.company.phone)}><Phone size={15} />{t("Call")} {portal.company.person.split(" ")[0]}</a>
          </div>
        </div>
      </div>

      <h2 className="qm2-h2">{t("Recent Activity")}</h2>
      <div className="qm2-list">
        {workerActivity.map(a => (
          <Row key={a.id} wrap title={t(a.text)} sub={`${fmtDate(a.date, locale)} · ${a.detail}`} end={<Badge tone={shiftLabel[a.status].tone}>{t(shiftLabel[a.status].label)}</Badge>} chevron={false} />
        ))}
      </div>
    </div>
  );
}
