"use client";
// "On site" card on the owner's Home (inventory W15). Sample GPS sessions; no GPS, geofence or iOS code is used.
// Recording asks for confirmation, refuses a session recorded before and warns about a possible duplicate.
import { useState, useSyncExternalStore } from "react";
import { AlertTriangle, MapPin, Timer, TimerOff } from "lucide-react";
import { Badge, DemoNote } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { useMoney } from "@/components/v2/owner/useMoney";
import { moneyStore } from "@/lib/v2/moneyStore";
import { gpsLabel } from "@/lib/v2/labels";
import { DEMO_NOW, SESSIONS, editedHours, onSiteStore, recordSession, visibleSessions } from "@/lib/v2/onSite";

const timeOf = (iso: string, locale: string) => new Date(iso).toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });

export default function OnSiteCard() {
  const { t, locale, toast } = useShell();
  const all = useMoney();
  const logged = useSyncExternalStore(onSiteStore.subscribe, onSiteStore.version, onSiteStore.version);
  const rows = visibleSessions(SESSIONS, DEMO_NOW, logged);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState<{ id: string; dup: boolean } | null>(null);
  if (!rows.length) return null;
  const dur = (m: number) => t("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 });
  const confirm = (id: string, again: boolean) => {
    const s = rows.find(r => r.id === id); if (!s) return;
    const h = editedHours(edit[id] ?? String(s.hours)); if (h === null) return;
    const r = recordSession(all, s, h, logged, again);
    if (r.status === "duplicate") { setAsk({ id, dup: true }); return; }
    if (r.status !== "ok") { setAsk(null); if (r.status === "already") toast(t("These hours were already recorded")); return; }
    moneyStore.setAll(r.list); onSiteStore.mark(id); setAsk(null);
    toast(t("{hours} h recorded for {name}", { hours: h, name: s.name }));
  };
  return (
    <>
      <div className="qm2-caption">{t("On site")}</div>
      <div className="qm2-list">{rows.map(s => {
        const text = edit[s.id] ?? String(s.hours), h = editedHours(text), asking = ask?.id === s.id;
        return (
          <div key={s.id} className="qm2-pad" style={{ borderTop: "1px solid var(--sep)" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start", minWidth: 0 }}>
              <span className="qm2-row-ico" style={{ background: s.here ? "#007AFF" : "#8E8E93", flex: "none" }}>{s.here ? <Timer size={18} /> : <TimerOff size={18} />}</span>
              <span style={{ minWidth: 0, flex: 1 }}><b style={{ display: "block" }}>{s.name} · {s.title}</b>
                <span className="qm2-row-sub" style={{ display: "block", whiteSpace: "normal" }}>{s.here
                  ? t("On site since {time} · {duration}", { time: timeOf(s.first, locale), duration: dur(s.minutes) })
                  : t("Was there {from} – {to} · {duration}", { from: timeOf(s.first, locale), to: timeOf(s.out!, locale), duration: dur(s.minutes) })}</span>
                <span style={{ display: "inline-block", marginTop: 4 }}><Badge tone={gpsLabel[s.gps].tone}><MapPin size={11} /> {t(gpsLabel[s.gps].label)}</Badge></span></span>
            </div>
            {!asking ? <div className="qm2-row-flex" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6 }}><input className="qm2-numbox" inputMode="decimal" value={text} aria-label={`${t("Hours")}: ${s.name}`} aria-invalid={h === null}
                onChange={e => setEdit({ ...edit, [s.id]: e.target.value })} style={{ width: 72 }} /><span>{t("h")}</span></label>
              <button className="qm2-primary" style={{ flex: 1, minWidth: 140, minHeight: 44 }} disabled={h === null} onClick={() => setAsk({ id: s.id, dup: false })}>{t("Record {hours} h", { hours: h ?? 0 })}</button>
              <button className="qm2-ghost" onClick={() => onSiteStore.mark(s.id)}>{t("Hide")}</button>
            </div> : <div role="alertdialog" aria-label={t("Confirm hours")} style={{ marginTop: 10 }}>
              {ask!.dup && <p className="qm2-warn"><AlertTriangle size={16} /><span>{t("Looks like a duplicate of an existing entry")}</span></p>}
              <p className="qm2-sub">{t("Add {hours} h for {name} to {project}?", { hours: h ?? 0, name: s.name, project: s.title })}</p>
              <div className="qm2-row-flex" style={{ gap: 8 }}>
                <button className="qm2-primary" style={{ flex: 1, minHeight: 44 }} disabled={h === null} onClick={() => confirm(s.id, ask!.dup)}>{ask!.dup ? t("Save anyway") : t("Confirm")}</button>
                <button className="qm2-secondary" style={{ flex: 1, minHeight: 44 }} onClick={() => setAsk(null)}>{t("Cancel")}</button>
              </div>
            </div>}
          </div>);
      })}</div>
      <DemoNote>{t("Sample GPS sessions. In the iPhone app arrival and departure come from the geofences.")}</DemoNote>
    </>
  );
}
