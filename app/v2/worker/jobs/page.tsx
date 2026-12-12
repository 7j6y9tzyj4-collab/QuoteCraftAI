"use client";
import { useState, useSyncExternalStore } from "react";
import { Navigation, Phone, MapPin, CalendarDays, Square, ShoppingCart } from "lucide-react";
import { Badge, DemoBadge, DemoNote, Sheet, fmtDate, maps, tel } from "@/components/v2/ui";
import ShopList from "@/components/v2/ShopList";
import { shopStore } from "@/lib/v2/shopStore";
import { useShell } from "@/components/v2/Shell";
import { useWorkerData } from "@/components/v2/worker/WorkerShell";
import { projectStatus } from "@/lib/v2/labels";

export default function WorkerJobs() {
  const { t, locale } = useShell();
  const { jobs, company, shopping, me } = useWorkerData();
  useSyncExternalStore(shopStore.subscribe, shopStore.version, shopStore.version);
  const [shop, setShop] = useState("");
  const listOf = (id: string) => shopping.find(s => s.projectId === id);
  const openShop = listOf(shop);
  return (
    <div className="qm2-page">
      <div className="qm2-top"><span /><DemoBadge /></div>
      <h1 className="qm2-large">{t("Jobs")}</h1>
      <div className="qm2-sub">{t("Projects assigned to you")}</div>
      <div className="qm2-space" />
      {jobs.map(p => {
        const st = projectStatus[p.status], tasks = p.tasks;
        return (
          <div className="qm2-pcard" key={p.id}>
            <div className="qm2-pcard-top"><h3>{p.title}</h3><Badge tone={st.tone}>{t(st.label)}</Badge></div>
            <div className="qm2-row-sub" style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4, whiteSpace: "normal" }}><MapPin size={13} />{p.address}, {p.city}</div>
            <div className="qm2-row-sub" style={{ display: "flex", alignItems: "center", gap: 4, whiteSpace: "normal" }}><CalendarDays size={13} />{p.todayTime ? `${t("Today")} · ${p.todayTime}` : `${t("Start")}: ${fmtDate(p.start, locale)}`}</div>
            {tasks.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <div className="qm2-flabel">{t("Tasks")}</div>
                {tasks.map(x => <div key={x} className="qm2-task"><Square size={16} />{x}</div>)}
              </div>
            )}
            {listOf(p.id) && <button className="qm2-row noicon" style={{ marginTop: 8, paddingLeft: 0 }} onClick={() => setShop(p.id)}>
              <ShoppingCart size={18} /><span className="qm2-row-main"><span className="qm2-row-title" style={{ display: "block" }}>{t("Shopping list")}</span></span>
              <span className="qm2-row-end">{shopStore.get(p.id, listOf(p.id)!.items).filter(i => !i.done).length}</span></button>}
            <div className="qm2-job-actions" style={{ paddingLeft: 0 }}>
              <a href={maps(`${p.address}, ${p.city}`)} target="_blank" rel="noreferrer"><Navigation size={15} />{t("Directions")}</a>
              <a href={tel(company.phone)}><Phone size={15} />{t("Call")} {company.contactFirstName}</a>
            </div>
          </div>
        );
      })}
      <p className="qm2-sub" style={{ textAlign: "center" }}>{t("Client contacts are shared by the office when needed.")}</p>
      <Sheet open={!!openShop} onClose={() => setShop("")} title={openShop ? `${t("Shopping list")} · ${openShop.projectTitle}` : ""}>
        {openShop && <ShopList projectId={openShop.projectId} initial={openShop.items} by={me.name.split(" ")[0] || me.name} receiptsHref="/v2/worker/receipts" />}
        <DemoNote>{t("Sample list. In the app the office gets a notification when you add items.")}</DemoNote>
      </Sheet>
    </div>
  );
}
