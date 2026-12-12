"use client";
// Client profile › Client link (inventory C04): the client's link with a clear status, copy, a new link (the old one
// stops at once) and switch off — both after a confirmation. Older links are listed with a "Try" check that shows
// whether that address would still open. Demo: sample links for this visit only; the address is a placeholder.
import { useState, useSyncExternalStore } from "react";
import { Copy, Link2, Link2Off, RefreshCw } from "lucide-react";
import { Badge, DemoNote, Sheet, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { clients } from "@/lib/v2/demo";
import { create, currentLink, history, linkStatus, linkStore, linkUrl, open, replace, sampleLinks, switchOff, type ClientLink, type LinkStatus } from "@/lib/v2/clientLinks";

// the demo's clock: 12 Dec 2026, one minute later for every change, so the order of links is always clear
const START = Date.UTC(2026, 11, 12, 15, 0, 0);
let ticks = 0;
const now = () => new Date(START + ticks * 60_000);
const tick = () => { ticks += 1; return now(); };
const rnd = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
const seed = () => sampleLinks(clients);

const TONE: Record<LinkStatus, "green" | "red" | "gray" | "orange"> = { active: "green", off: "red", replaced: "gray", expired: "orange" };

export default function ClientLinkCard({ clientId, clientName }: { clientId: string; clientName: string }) {
  const { t, locale, toast } = useShell();
  const links = useSyncExternalStore(linkStore.subscribe, () => linkStore.get(seed), () => linkStore.get(seed));
  const [ask, setAsk] = useState<null | "off" | "new">(null);
  const [tried, setTried] = useState<Record<string, boolean>>({});
  const cur = currentLink(links, clientId, now());
  const all = history(links, clientId);
  const older = all.filter(l => l !== cur);
  const label: Record<LinkStatus, string> = { active: t("Link works"), off: t("Switched off"), replaced: t("Replaced"), expired: t("Expired") };
  const day = (iso: string) => fmtDate(iso.slice(0, 10), locale, { month: "short", day: "numeric", year: "numeric" });
  const set = (next: ClientLink[]) => { linkStore.set(next); setTried({}); };

  const copy = async (l: ClientLink) => {
    try { await navigator.clipboard.writeText(linkUrl(l)); toast(t("Link copied")); }
    catch { toast(t("Copy failed — select the link and copy it.")); }
  };
  const doCreate = () => { set(create(links, clientId, tick(), rnd)); toast(t("New link ready")); };
  const doOff = () => { if (cur) set(switchOff(links, clientId, cur.token, tick())); setAsk(null); toast(t("Link switched off")); };
  const doNew = () => {
    const base = cur ?? all[0];
    if (!base) { doCreate(); setAsk(null); return; }
    const r = replace(links, clientId, base.token, tick(), rnd);
    set(r.links); setAsk(null); toast(t("New link ready. The old link no longer opens."));
  };

  return (
    <div className="qm2-card qm2-pad" aria-labelledby={`cl-${clientId}`} role="group" data-client-link>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <span id={`cl-${clientId}`} className="qm2-row-title" style={{ fontWeight: 600 }}>{t("Client link")}</span>
        {cur ? <Badge tone="green">{label.active}</Badge> : all[0] ? <Badge tone={TONE[linkStatus(all[0], now())]}>{label[linkStatus(all[0], now())]}</Badge> : <Badge tone="gray">{t("No link")}</Badge>}
      </div>
      {cur ? <>
        <p className="qm2-sub" style={{ margin: "6px 0 0" }}>{t("Until {date}, anyone with this link can see {name}'s estimates, invoices and payments.", { name: clientName, date: day(cur.expiresAt ?? cur.createdAt) })}</p>
        <div className="qm2-linkbox" aria-label={t("Client link")} style={{ marginTop: 8, padding: "8px 10px", borderRadius: 10, background: "var(--card-2)", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13, overflowWrap: "anywhere" }}>{linkUrl(cur)}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 10 }}>
          <button className="qm2-secondary" onClick={() => copy(cur)}><Copy size={16} aria-hidden /> {t("Copy link")}</button>
          <button className="qm2-secondary" onClick={() => setAsk("new")}><RefreshCw size={16} aria-hidden /> {t("New link")}</button>
        </div>
        <button className="qm2-ghost qm2-danger-text" style={{ marginTop: 4 }} onClick={() => setAsk("off")}><Link2Off size={16} aria-hidden /> {t("Switch off link")}</button>
      </> : <>
        <p className="qm2-sub" style={{ margin: "6px 0 0" }}>{all.length ? t("{name} has no working link. Old links no longer open.", { name: clientName }) : t("{name} has no link yet.", { name: clientName })}</p>
        <button className="qm2-primary" style={{ marginTop: 10 }} onClick={doCreate}><Link2 size={16} aria-hidden /> {t("Create link")}</button>
      </>}

      {older.length > 0 && <>
        <div className="qm2-caption" style={{ marginTop: 14 }}>{t("Earlier links")}</div>
        <div className="qm2-list">
          {older.map(l => { const st = linkStatus(l, now()); const r = tried[l.token]; return (
            <div key={l.token} className="qm2-row noicon" data-token={l.token}>
              <span className="qm2-row-main wrap"><span className="qm2-row-title" style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13 }}>…{l.token.slice(-6)}</span>
                <span className="qm2-row-sub" style={{ display: "block" }}>{t("Made {date}", { date: day(l.createdAt) })}{l.revokedAt ? " · " + t("off since {date}", { date: day(l.revokedAt) }) : ""}</span>
                {r !== undefined && <span className="qm2-row-sub" role="status" style={{ display: "block", color: r ? "var(--green-text)" : "var(--red-text)" }}>{r ? t("Opens") : t("Does not open — no access")}</span>}</span>
              <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                <Badge tone={TONE[st]}>{label[st]}</Badge>
                <button className="qm2-link-btn" onClick={() => setTried(v => ({ ...v, [l.token]: open(links, l.token, now()) !== null }))}>{t("Try")}</button>
              </span>
            </div>); })}
        </div>
      </>}

      <DemoNote>{t("Demo — sample links that open nothing. In the app the server switches links off and replaces them; an old link stops at once.")}</DemoNote>

      <Sheet open={ask === "off"} onClose={() => setAsk(null)} title={t("Switch off this link?")}>
        <p style={{ margin: "4px 0 14px" }}>{t("{name} will no longer be able to open estimates, invoices and payments with this link. You can make a new link later.", { name: clientName })}</p>
        <div style={{ display: "grid", gap: 8 }}>
          <button className="qm2-secondary qm2-danger" data-confirm="off" onClick={doOff}>{t("Switch off")}</button>
          <button className="qm2-ghost" onClick={() => setAsk(null)}>{t("Cancel")}</button>
        </div>
      </Sheet>
      <Sheet open={ask === "new"} onClose={() => setAsk(null)} title={t("Make a new link?")}>
        <p style={{ margin: "4px 0 14px" }}>{t("The current link stops working at once. Send {name} the new link.", { name: clientName })}</p>
        <div style={{ display: "grid", gap: 8 }}>
          <button className="qm2-primary" data-confirm="new" onClick={doNew}>{t("Make new link")}</button>
          <button className="qm2-ghost" onClick={() => setAsk(null)}>{t("Cancel")}</button>
        </div>
      </Sheet>
    </div>
  );
}
