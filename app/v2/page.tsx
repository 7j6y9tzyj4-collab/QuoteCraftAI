"use client";
import Link from "next/link";
import { Bell, CircleUserRound, Plus, Receipt, Clock, DollarSign, CalendarPlus, Navigation, Phone, MessageCircle, ChevronRight, UserRoundCheck, FileClock, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { DemoBadge, Row, maps, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { clientById, homeFinance, money, projectById, today } from "@/lib/v2/demo";

const ATT_ICON = { helper: { I: UserRoundCheck, bg: "#34C759" }, estimate: { I: FileClock, bg: "#FF9500" }, payment: { I: BellRing, bg: "#FF3B30" } } as const;

export default function Home() {
  const { toast } = useShell();
  const [greet, setGreet] = useState("Hello");
  useEffect(() => { const h = new Date().getHours(); setGreet(h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"); }, []);
  const f = homeFinance();
  const d = new Date(today.date + "T12:00:00");
  const dateStr = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  return (
    <div className="qm2-page">
      <div className="qm2-top">
        <div className="qm2-brand">QuoteMaister <DemoBadge /></div>
        <div className="qm2-top-actions">
          <button className="qm2-icon-btn" aria-label="Notifications" onClick={() => toast("3 new notifications")}><Bell size={22} /><span className="qm2-dot" /></button>
          <Link className="qm2-icon-btn" aria-label="Profile" href="/v2/more"><CircleUserRound size={24} /></Link>
        </div>
      </div>
      <div className="qm2-sub">{dateStr}</div>
      <h1 className="qm2-large">{greet}, Vasyl</h1>

      <div className="qm2-space" />
      <section className="qm2-fin" aria-label="This month">
        <div className="qm2-fin-label">Received this month</div>
        <div className="qm2-fin-big">{money(f.receivedMonth)}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">Outstanding</span><b>{money(f.outstanding)}</b></div>
          <div><span className="qm2-fin-label">Due now</span><b style={{ color: "#FFB340" }}>{money(f.dueNow)}</b></div>
        </div>
        <Link className="qm2-fin-link" href="/v2/finances">View finances <ChevronRight size={18} /></Link>
      </section>

      <div className="qm2-space" />
      <Link className="qm2-primary" href="/v2/estimates/new"><Plus size={22} strokeWidth={2.4} />New Estimate</Link>
      <div className="qm2-quick">
        <button onClick={() => toast("Receipt scanner opens here")}><Receipt size={22} />Receipt</button>
        <button onClick={() => toast("Log hours opens here")}><Clock size={22} />Hours</button>
        <button onClick={() => toast("Record payment opens here")}><DollarSign size={22} />Payment</button>
        <button onClick={() => toast("Schedule a meeting opens here")}><CalendarPlus size={22} />Meeting</button>
      </div>

      <h2 className="qm2-h2">Today <Link href="/v2/projects">Schedule</Link></h2>
      <div className="qm2-list">
        {today.jobs.map(j => {
          const p = projectById(j.projectId)!, c = clientById(p.clientId)!;
          return (
            <div className="qm2-job" key={j.id}>
              <Link href={`/v2/projects/${p.id}`} className="qm2-job-head">
                <span className="qm2-time">{j.time}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 600 }}>{p.title}</span>
                  <span className="qm2-row-sub" style={{ display: "block" }}>{c.name} · {p.city}</span>
                  <span className="qm2-row-sub" style={{ display: "block" }}>{j.what}</span>
                </span>
                <ChevronRight size={18} className="qm2-chev" />
              </Link>
              <div className="qm2-job-actions">
                <a href={maps(`${p.address}, ${p.city}`)} target="_blank" rel="noreferrer"><Navigation size={15} />Directions</a>
                <a href={tel(c.phone)}><Phone size={15} />Call</a>
                <a href={sms(c.phone)}><MessageCircle size={15} />Message</a>
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="qm2-h2">Needs Attention</h2>
      <div className="qm2-list">
        {today.attention.map(a => {
          const { I, bg } = ATT_ICON[a.kind as keyof typeof ATT_ICON];
          return <Row key={a.id} href={a.href} icon={<I size={18} />} iconBg={bg} title={a.title} sub={a.sub} />;
        })}
      </div>
    </div>
  );
}
