"use client";
// More › About QuoteMaister (inventory S12): the running version and "Check for updates". In the app the check asks
// /api/version; in the preview the sample server can publish the next version so the banner can be seen.
import { useSyncExternalStore } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { DemoNote, Row } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { NEXT_RELEASE, RUNNING, isFresh, versionStore } from "@/lib/v2/appVersion";

export default function AboutCard() {
  const { t, toast } = useShell();
  const s = useSyncExternalStore(versionStore.subscribe, versionStore.version, versionStore.version);
  const fresh = isFresh(s);
  return (
    <>
      <div className="qm2-list">
        <Row chevron={false} title={t("Version")} end={RUNNING.version} />
        <Row chevron={false} title={t("Build")} end={RUNNING.build} />
        {fresh && <Row chevron={false} title={t("Available")} end={NEXT_RELEASE.version} />}
      </div>
      {fresh && <><div className="qm2-caption">{t("What's new")}</div>
        <div className="qm2-list">{NEXT_RELEASE.notes.map(n => <Row key={n} chevron={false} icon={<Sparkles size={18} />} iconBg="#AF52DE" title={t(n)} />)}</div></>}
      <div className="qm2-space" />
      {fresh ? <button className="qm2-primary" onClick={() => window.location.reload()}><RefreshCw size={20} />{t("Reload")}</button>
        : <button className="qm2-secondary" onClick={() => toast(versionStore.check() ? t("New version available") : t("You have the latest version"))}><RefreshCw size={18} /> {t("Check for updates")}</button>}
      {!fresh && <button className="qm2-ghost" onClick={() => versionStore.release()}>{t("Demo: publish a new version")}</button>}
      <DemoNote>{t("Sample versions. In the app the check runs every 5 minutes and when you open the app.")}</DemoNote>
    </>
  );
}
