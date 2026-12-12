"use client";
// More › Help & Support (inventory S11): send a problem, an idea or anything else to the QuoteMaister team.
// Same limits as the current /api/feedback; in the preview nothing is sent.
import { useState, useSyncExternalStore } from "react";
import { Bug, Lightbulb, MessageCircle, Send } from "lucide-react";
import { BackBar, DemoNote, Row, Segmented, fmtDate } from "@/components/v2/ui";
import { useShell } from "@/components/v2/Shell";
import { FEEDBACK_KINDS, TEXT_MAX, TEXT_MIN, composeFeedback, feedbackStore, textLeft, type FeedbackKind } from "@/lib/v2/feedback";

const ICON: Record<FeedbackKind, typeof Bug> = { problem: Bug, idea: Lightbulb, other: MessageCircle };
const TODAY = "2026-12-10";

export default function HelpSupport() {
  const { t, locale, toast } = useShell();
  const sent = useSyncExternalStore(feedbackStore.subscribe, feedbackStore.version, feedbackStore.version);
  const [kind, setKind] = useState<FeedbackKind>("problem");
  const [text, setText] = useState("");
  const [screen, setScreen] = useState(true);
  const ok = composeFeedback(kind, text, "") !== null && textLeft(text) >= 0;
  const send = () => {
    const r = feedbackStore.send(kind, text, screen ? "help" : "", TODAY);
    if (r === "duplicate") { toast(t("This message was already sent")); return; }
    if (r === "ok") { setText(""); toast(t("Thank you! Your message was sent.")); }
  };
  return (
    <div className="qm2-page">
      <BackBar href="/v2/more" label={t("More")} />
      <h1 className="qm2-large" style={{ fontSize: 30 }}>{t("Help & Support")}</h1>
      <p className="qm2-sub">{t("Tell us what is not working or what would make the app better. We read every message.")}</p>
      <div className="qm2-caption">{t("Send feedback")}</div>
      <Segmented wrap label={t("Kind of message")} value={kind} onChange={setKind} options={FEEDBACK_KINDS.map(k => ({ value: k.value, label: t(k.label) }))} />
      <div className="qm2-list" style={{ marginTop: 10 }}>
        <label className="qm2-field"><span className="qm2-flabel">{kind === "problem" ? t("What happened, and what did you expect?") : kind === "idea" ? t("What would you like the app to do?") : t("Your message")}</span>
          <textarea rows={5} value={text} maxLength={TEXT_MAX + 50} onChange={e => setText(e.target.value)} aria-describedby="fb-left" /></label>
        <label className="qm2-field qm2-row-flex" style={{ justifyContent: "space-between", gap: 12 }}><span>{t("Include the screen I was on")}</span>
          <input type="checkbox" className="qm2-switch" checked={screen} onChange={e => setScreen(e.target.checked)} /></label>
      </div>
      <p id="fb-left" className={textLeft(text) < 0 ? "qm2-err" : "qm2-sub"} style={{ margin: "6px 4px 0" }}>
        {text.trim().length < TEXT_MIN ? t("At least {min} characters", { min: TEXT_MIN }) : t("Characters left: {count}", { count: textLeft(text) })}</p>
      <div className="qm2-space" />
      <button className="qm2-primary" disabled={!ok} onClick={send}><Send size={20} />{t("Send")}</button>
      {sent.length > 0 && <>
        <div className="qm2-caption">{t("Sent")}</div>
        <div className="qm2-list">{sent.map(s => { const I = ICON[s.kind]; return <Row key={s.id} chevron={false} wrap icon={<I size={18} />} iconBg={s.kind === "problem" ? "#FF3B30" : s.kind === "idea" ? "#FFCC00" : "#8E8E93"} title={s.text.replace(/^\[[A-Za-z]+\] /, "")} sub={`${fmtDate(s.at, locale)} · ${t("Received")}`} />; })}</div>
      </>}
      <DemoNote>{t("Demo — nothing is sent. In the app the message goes to the QuoteMaister team with your e-mail and company name.")}</DemoNote>
    </div>
  );
}
