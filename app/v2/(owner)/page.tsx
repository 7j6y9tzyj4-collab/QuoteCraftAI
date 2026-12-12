"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Bell, CircleUserRound, Plus, Receipt, Clock, DollarSign, CalendarPlus, Navigation, Phone, MessageCircle, ChevronRight, UserRoundCheck, FileClock, BellRing } from "lucide-react";
import { DemoBadge, Row, fmtDate, maps, sms, tel } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { clientById, homeFinance, money, projectById, today } from "@/lib/v2/demo";
import { liveProjects } from "@/lib/v2/projectMoney";
import OnSiteCard from "@/components/v2/owner/OnSiteCard";
import { useMoney } from "@/components/v2/owner/useMoney";

const ATT_ICON = { helper: { I: UserRoundCheck, bg: "#34C759" }, estimate: { I: FileClock, bg: "#FF9500" }, payment: { I: BellRing, bg: "#FF3B30" } } as const;

export default function Home() {
  const { toast, t, locale } = useShell();
  const [greet, setGreet] = useState("Hello");
  useEffect(() => { const h = new Date().getHours(); setGreet(h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"); }, []);
  const f = homeFinance(liveProjects(useMoney()));
  const greeting = greet === "Good morning" ? t("Good morning") : greet === "Good afternoon" ? t("Good afternoon") : greet === "Good evening" ? t("Good evening") : t("Hello");
  return (
    <div className="qm2-page">
      <div className="qm2-top">
        <div className="qm2-brand">QuoteMaister <DemoBadge /></div>
        <div className="qm2-top-actions">
          <button className="qm2-icon-btn" aria-label={t("Notifications")} onClick={() => toast(t("{n} new notifications", { n: 3 }))}><Bell size={22} /><span className="qm2-dot" /></button>
          <Link className="qm2-icon-btn" aria-label={t("Profile")} href="/v2/more"><CircleUserRound size={24} /></Link>
        </div>
      </div>
      <div className="qm2-sub qm2-cap">{fmtDate(today.date, locale, { weekday: "long", month: "long", day: "numeric" })}</div>
      <h1 className="qm2-large">{greeting}, Alex</h1>

      <div className="qm2-space" />
      <section className="qm2-fin" aria-label={t("Received this month")}>
        <div className="qm2-fin-label">{t("Received this month")}</div>
        <div className="qm2-fin-big">{money(f.receivedMonth)}</div>
        <div className="qm2-fin-grid">
          <div><span className="qm2-fin-label">{t("Outstanding")}</span><b>{money(f.outstanding)}</b></div>
          <div><span className="qm2-fin-label">{t("Due now")}</span><b style={{ color: "#FFB340" }}>{money(f.dueNow)}</b></div>
        </div>
        <Link className="qm2-fin-link" href="/v2/finances">{t("View finances")} <ChevronRight size={18} /></Link>
      </section>

      <OnSiteCard />

      <div className="qm2-space" />
      <Link className="qm2-primary" href="/v2/estimates/new"><Plus size={22} strokeWidth={2.4} />{t("New Estimate")}</Link>
      <div className="qm2-quick">
        <button onClick={() => toast(t("Opens the receipt scanner"))}><Receipt size={22} /><span>{t("Receipt")}</span></button>
        <button onClick={() => toast(t("Opens hours entry"))}><Clock size={22} /><span>{t("Hours")}</span></button>
        <button onClick={() => toast(t("Opens payment entry"))}><DollarSign size={22} /><span>{t("Payment")}</span></button>
        <button onClick={() => toast(t("Opens the meeting recorder"))}><CalendarPlus size={22} /><span>{t("Meeting")}</span></button>
      </div>

      <h2 className="qm2-h2">{t("Today")} <Link href="/v2/projects">{t("Schedule")}</Link></h2>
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
                <a href={maps(`${p.address}, ${p.city}`)} target="_blank" rel="noreferrer"><Navigation size={15} />{t("Directions")}</a>
                <a href={tel(c.phone)}><Phone size={15} />{t("Call")}</a>
                <a href={sms(c.phone)}><MessageCircle size={15} />{t("Message")}</a>
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="qm2-h2">{t("Needs Attention")}</h2>
      <div className="qm2-list">
        {today.attention.map(a => {
          const { I, bg } = ATT_ICON[a.kind as keyof typeof ATT_ICON];
          return <Row key={a.id} href={a.href} icon={<I size={18} />} iconBg={bg} title={t(a.title)} sub={a.sub} />;
        })}
      </div>
    </div>
  );
}
