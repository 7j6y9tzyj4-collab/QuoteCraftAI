"use client";
// Hours calendar (inventory W13): every project by day, week or month — helpers' hours, payouts and planned jobs.
// Figures come from lib/v2/hoursCalendar.ts; hours and payouts added here go into the project's statement, so the
// Team section, the project's labor cost and the finance views show them at once. In memory for the visit.
import { useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, DollarSign, HardHat, MapPin } from "lucide-react";
import { BackBar, Badge, DemoNote, Row, Segmented, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useMoney } from "@/components/v2/owner/useMoney";
import { moneyStore } from "@/lib/v2/moneyStore";
import { money, projectById, today } from "@/lib/v2/demo";
import { gpsLabel, shiftLabel, workers } from "@/lib/v2/demo2";
import { addDays, addHours, addMonths, addPayout, calendarEntries, duplicateHours, duplicatePayout, entrySource, monthDays, periodTotals, weekDays, type CalEntry } from "@/lib/v2/hoursCalendar";
import { paymentDraft } from "@/lib/v2/projectMoney";
import type { GpsState, ShiftStatus } from "@/lib/v2/labels";

type Mode = "week" | "month";
const WD = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]; // a Monday–Sunday, for weekday names

export default function HoursCalendarPage() {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  const [mode, setMode] = useState<Mode>("week");
  const [anchor, setAnchor] = useState(today.date);
  const [day, setDay] = useState(today.date);
  const [who, setWho] = useState("");
  const entries = useMemo(() => calendarEntries(all), [all]);
  const days = mode === "week" ? weekDays(anchor) : monthDays(anchor);
  const tot = periodTotals(entries, days, who);
  const onDay = (d: string) => entries.filter(e => e.date === d && (!who || e.kind === "job" || e.workerId === who));
  const dayHours = (d: string) => periodTotals(entries, [d], who).hours;
  const name = (id: string) => workers.find(w => w.id === id)?.name || "";
  const projectsList = Object.values(all).filter(s => !s.own);
  // add hours / payout for the selected day
  const [form, setForm] = useState<"" | "hours" | "payout">("");
  const [pid, setPid] = useState(projectsList[0]?.id || "");
  const [wid, setWid] = useState(workers[0]?.id || "");
  const [num, setNum] = useState("");
  const [dupOk, setDupOk] = useState(false);
  const value = paymentDraft(num);                     // positive, to the cent; null when empty or invalid
  const hoursOk = value !== null && value <= 24;
  const dup = form === "hours" ? hoursOk && duplicateHours(entries, pid, wid, day, value!) : form === "payout" ? value !== null && duplicatePayout(entries, wid, day, value) : false;
  const save = () => {
    if (form === "hours" ? !hoursOk : value === null) return;
    if (dup && !dupOk) { setDupOk(true); return; }
    const next = form === "hours" ? addHours(all, pid, wid, day, value!) : addPayout(all, pid, wid, day, value!);
    if (!next) return;
    moneyStore.setAll(next); setForm(""); setNum(""); setDupOk(false);
    toast(form === "hours" ? t("Hours added") : t("Payout recorded"));
  };
  const step = (n: number) => { const a = mode === "week" ? addDays(anchor, 7 * n) : addMonths(anchor, n); setAnchor(a); setDay(mode === "week" ? weekDays(a)[0]! : monthDays(a)[0]!); };
  const label = mode === "week" ? `${fmtDate(days[0]!, locale)} – ${fmtDate(days[6]!, locale)}` : fmtDate(anchor.slice(0, 7), locale, { month: "long", year: "numeric" });
  const row = (e: CalEntry) => {
    const proj = "projectId" in e && e.projectId ? projectById(e.projectId)?.title || "" : "";
    if (e.kind === "job") return <Row key={e.id} chevron={false} icon={<CalendarClock size={18} />} iconBg="#007AFF" wrap title={e.title} sub={[e.time, proj !== e.title ? proj : ""].filter(Boolean).join(" · ") || t("Planned")} />;
    if (e.kind === "payout") return <Row key={e.id} chevron={false} wrap icon={<DollarSign size={18} />} iconBg="#34C759" title={`${name(e.workerId)} · ${t("Payout")}`} sub={[e.method, proj].filter(Boolean).join(" · ")} end={money(e.amount, true)} />;
    if (e.kind === "shift") return <Row key={e.id} chevron={false} wrap icon={<MapPin size={18} />} iconBg={e.gps === "verified" ? "#34C759" : e.gps === "unverified" ? "#FF9500" : "#8E8E93"} title={`${name(e.workerId)} · ${e.hours} h`}
      sub={<>{proj}<br /><Badge tone={gpsLabel[e.gps as GpsState].tone}>{t(gpsLabel[e.gps as GpsState].label)}</Badge> <Badge tone={shiftLabel[e.status as ShiftStatus].tone}>{t(shiftLabel[e.status as ShiftStatus].label)}</Badge></>} />;
    return <Row key={e.id} chevron={false} wrap icon={<HardHat size={18} />} iconBg="#FF2D55" title={`${name(e.workerId)} · ${e.hours} h`} sub={<>{proj}<br /><Badge tone="gray">{t(entrySource(e.id) === "calendar" ? "Hours calendar" : "voice log")}</Badge></>} />;
  };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/finances" label={t("Payments & Finances")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Hours calendar")}</h1>
      <div className="qm2-space" />
      <Segmented label={t("Period")} value={mode} onChange={m => { setMode(m); setAnchor(day); }} options={[{ value: "week", label: t("Week") }, { value: "month", label: t("Month") }]} />
      <div className="qm2-row-flex" style={{ justifyContent: "space-between", margin: "10px 0" }}>
        <button className="qm2-icon-btn" aria-label={t("Previous")} onClick={() => step(-1)}><ChevronLeft size={22} /></button>
        <b aria-live="polite">{label}</b>
        <button className="qm2-icon-btn" aria-label={t("Next")} onClick={() => step(1)}><ChevronRight size={22} /></button>
      </div>
      <div className="qm2-list"><label className="qm2-field"><span className="qm2-flabel">{t("Worker")}</span>
        <select value={who} onChange={e => setWho(e.target.value)}><option value="">{t("All")}</option>{workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label></div>
      <div className="qm2-space" />
      <div role="grid" aria-label={label} style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4 }}>
        {WD.map(d => <div key={d} role="columnheader" className="qm2-muted" style={{ fontSize: 12, textAlign: "center" }}>{fmtDate(d, locale, { weekday: "narrow" })}</div>)}
        {mode === "month" && Array.from({ length: (new Date(days[0] + "T12:00:00Z").getUTCDay() + 6) % 7 }, (_, i) => <div key={"pad" + i} />)}
        {days.map(d => {
          const h = dayHours(d), jobs = onDay(d).some(e => e.kind === "job"), pay = onDay(d).some(e => e.kind === "payout"), sel = d === day;
          return <button key={d} role="gridcell" aria-selected={sel} aria-label={`${fmtDate(d, locale, { weekday: "long", month: "long", day: "numeric" })}${h ? `, ${h} h` : ""}`} onClick={() => setDay(d)}
            style={{ minHeight: 52, borderRadius: 12, padding: "6px 2px", background: sel ? "var(--accent)" : "var(--card)", color: sel ? "#fff" : "var(--text)", boxShadow: "var(--shadow)", display: "flex", flexDirection: "column", alignItems: "center", gap: 2, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ fontSize: 15, fontWeight: d === today.date ? 700 : 500 }}>{Number(d.slice(8))}</span>
            <span style={{ fontSize: 11, opacity: h ? 1 : 0.4 }}>{h ? `${h} h` : "·"}</span>
            <span style={{ fontSize: 9, lineHeight: 1 }}>{jobs ? "●" : ""}{pay ? " $" : ""}</span>
          </button>;
        })}
      </div>

      <div className="qm2-caption">{mode === "week" ? t("This week") : t("This month")}</div>
      <div className="qm2-stats">
        <div className="qm2-stat"><span>{t("Hours")}</span><b>{tot.hours}</b></div>
        <div className="qm2-stat"><span>{t("Accrued")}</span><b>{money(tot.cost)}</b></div>
        <div className="qm2-stat"><span>{t("Paid out")}</span><b>{money(tot.paid)}</b></div>
      </div>
      {tot.rows.length > 0 && <div className="qm2-list" style={{ marginTop: 8 }}>{tot.rows.map(r => <Row key={r.workerId} chevron={false} wrap title={name(r.workerId)} sub={`${r.hours} h · ${t("Accrued")} ${money(r.cost, true)}`} end={r.paid ? `${t("Paid out")} ${money(r.paid, true)}` : undefined} />)}</div>}

      <div className="qm2-caption">{fmtDate(day, locale, { weekday: "long", month: "long", day: "numeric" })}</div>
      <div className="qm2-list">{onDay(day).length === 0 ? <div className="qm2-empty">{t("Nothing here yet.")}</div> : onDay(day).map(row)}</div>
      <div className="qm2-space" />
      {!form && <div className="qm2-row-flex" style={{ gap: 8 }}>
        <button className="qm2-secondary" style={{ flex: 1 }} onClick={() => { setForm("hours"); setNum(""); setDupOk(false); }}><HardHat size={18} /> {t("Add hours")}</button>
        <button className="qm2-secondary" style={{ flex: 1 }} onClick={() => { setForm("payout"); setNum(""); setDupOk(false); }}><DollarSign size={18} /> {t("Record payout")}</button>
      </div>}
      {form && <>
        <div className="qm2-list">
          <label className="qm2-field"><span className="qm2-flabel">{t("Project")}</span><select value={pid} onChange={e => { setPid(e.target.value); setDupOk(false); }}>{projectsList.map(s => <option key={s.id} value={s.id}>{s.project} · {s.client}</option>)}</select></label>
          <label className="qm2-field"><span className="qm2-flabel">{t("Worker")}</span><select value={wid} onChange={e => { setWid(e.target.value); setDupOk(false); }}>{workers.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label className="qm2-field"><span className="qm2-flabel">{form === "hours" ? t("Hours") : `${t("Amount")}, $`}</span>
            <input inputMode="decimal" value={num} placeholder={form === "hours" ? "8" : "0.00"} aria-invalid={num.trim() !== "" && (form === "hours" ? !hoursOk : value === null)} onChange={e => { setNum(e.target.value); setDupOk(false); }} /></label>
        </div>
        {dup && <p className="qm2-warn" role="status"><AlertTriangle size={16} /><span>{t("Looks like a duplicate of an existing entry")}{dupOk ? " " + t("Tap Save again to record it anyway.") : ""}</span></p>}
        <div className="qm2-space" />
        <button className="qm2-primary" disabled={form === "hours" ? !hoursOk : value === null} onClick={save}>{dup && dupOk ? t("Save anyway") : t("Save")}</button>
        <button className="qm2-ghost" onClick={() => setForm("")}>{t("Cancel")}</button>
      </>}
      <DemoNote>{t("Sample hours. In the app the calendar also shows the jobs from your Google Calendar.")}</DemoNote>
    </div>
  );
}
