"use client";
import { useState } from "react";
import { MapPin, Plus } from "lucide-react";
import { Badge, DemoBadge, DemoNote, Row, Sheet, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useWorkerData } from "@/components/v2/worker/WorkerShell";
import { money } from "@/lib/v2/format";
import { gpsLabel, shiftLabel } from "@/lib/v2/labels";

export default function WorkerHours() {
  const { toast, t, locale } = useShell();
  const [add, setAdd] = useState(false);
  const { totals: tot, activeShift, shifts, jobs } = useWorkerData();
  return (
    <div className="qm2-page">
      <div className="qm2-top"><span /><div className="qm2-top-actions"><DemoBadge /><button className="qm2-icon-btn" aria-label={t("Add Hours")} onClick={() => setAdd(true)}><Plus size={26} /></button></div></div>
      <h1 className="qm2-large">{t("Hours")}</h1>
      <div className="qm2-space" />
      <div className="qm2-stats">
        <div className="qm2-stat"><b>{tot.week} h</b><span>{t("This week")}</span></div>
        <div className="qm2-stat"><b>{tot.month} h</b><span>{t("This month")}</span></div>
        <div className="qm2-stat"><b>{money(tot.owed)}</b><span>{t("Owed to you")}</span></div>
      </div>

      {activeShift && <>
      <div className="qm2-caption">{t("Current shift")}</div>
      <div className="qm2-list">
        <Row wrap icon={<MapPin size={18} />} iconBg="#34C759" title={activeShift.projectTitle} sub={<>{t("Started at")} {activeShift.startedAt}<br /><Badge tone={gpsLabel[activeShift.gps].tone}>{t(gpsLabel[activeShift.gps].label)}</Badge></>} chevron={false} />
      </div>
      </>}

      <div className="qm2-caption">{t("History")}</div>
      <div className="qm2-list">
        {[...shifts].sort((a, b) => b.date.localeCompare(a.date)).map(s => (
          <Row key={s.id} wrap title={`${fmtDate(s.date, locale, { weekday: "short", month: "short", day: "numeric" })} · ${s.hours} h`}
            sub={<>{s.projectTitle} · {s.start} – {s.end}<br /><Badge tone={gpsLabel[s.gps].tone}>{t(gpsLabel[s.gps].label)}</Badge> <Badge tone={shiftLabel[s.status].tone}>{t(shiftLabel[s.status].label)}</Badge></>} chevron={false} />
        ))}
      </div>

      <Sheet open={add} onClose={() => setAdd(false)} title={t("Add Hours")}>
        <div className="qm2-list">
          <div className="qm2-field"><label htmlFor="wj">{t("Project")}</label><select id="wj">{jobs.map(j => <option key={j.id}>{j.title}</option>)}</select></div>
          <div className="qm2-field"><label htmlFor="wd">{t("Date")}</label><input id="wd" type="date" defaultValue="2026-12-10" /></div>
          <div className="qm2-field"><label htmlFor="wh">{t("Hours")}</label><input id="wh" inputMode="decimal" defaultValue="8" /></div>
        </div>
        <div className="qm2-space" />
        <button className="qm2-primary" onClick={() => { setAdd(false); toast(t("Demo — nothing was sent")); }}>{t("Send for approval")}</button>
        <DemoNote>{t("Hours tracking, GPS and offline sync work exactly as in the current app — only the look changes.")}</DemoNote>
      </Sheet>
    </div>
  );
}
