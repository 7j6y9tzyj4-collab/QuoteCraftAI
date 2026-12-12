"use client";
// Shopping list of one project (inventory W08), shared by the helper's and the owner's screens. Items come in as
// props (each portal builds its own allowed data on the server); ticks and new items live in shopStore for the visit.
import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import type { Route } from "next";
import { CheckSquare, Mic, Receipt, Square, Trash2 } from "lucide-react";
import { useShell } from "@/components/v2/Shell";
import { shopStore, splitShopText, type ShopItem } from "@/lib/v2/shopStore";

export default function ShopList({ projectId, initial, by, receiptsHref }: { projectId: string; initial: ShopItem[]; by: string; receiptsHref?: string }) {
  const { t, toast } = useShell();
  useSyncExternalStore(shopStore.subscribe, shopStore.version, shopStore.version);
  const items = shopStore.get(projectId, initial);
  const [text, setText] = useState("");
  const parts = splitShopText(text);
  const open = items.filter(i => !i.done), done = items.filter(i => i.done);
  const add = () => {
    if (!parts.length) return;
    const r = shopStore.add(projectId, initial, parts, by);
    setText("");
    toast(r.skipped ? t("Added: {added}. Already on the list: {skipped}", { added: r.added, skipped: r.skipped }) : t("Added: {added}", { added: r.added }));
  };
  const row = (i: ShopItem) => (
    <button key={i.id} type="button" role="checkbox" aria-checked={i.done} className="qm2-row noicon" onClick={() => shopStore.toggle(projectId, initial, i.id)}>
      <span style={{ color: i.done ? "var(--green)" : "var(--text-2)", display: "flex" }}>{i.done ? <CheckSquare size={20} /> : <Square size={20} />}</span>
      <span className="qm2-row-main wrap"><span className="qm2-row-title" style={{ display: "block", textDecoration: i.done ? "line-through" : undefined, opacity: i.done ? 0.6 : 1 }}>{i.text}</span>
        <span className="qm2-row-sub" style={{ display: "block" }}>{i.by}</span></span>
    </button>
  );
  return (
    <>
      <div className="qm2-caption">{t("To buy")} · {open.length}</div>
      <div className="qm2-list">{open.length === 0 ? <div className="qm2-empty">{t("Nothing to buy.")}</div> : open.map(row)}</div>
      {done.length > 0 && <>
        <div className="qm2-caption">{t("Bought")} · {done.length}</div>
        <div className="qm2-list">{done.map(row)}</div>
        <div className="qm2-space" />
        <button className="qm2-secondary" onClick={() => { const n = shopStore.clearDone(projectId, initial); toast(t("Removed: {count}", { count: n })); }}><Trash2 size={18} /> {t("Clear bought items")}</button>
      </>}
      <div className="qm2-caption">{t("Add items")}</div>
      <div className="qm2-list"><label className="qm2-field"><span className="qm2-flabel">{t("One per line or separated by commas")}</span>
        <textarea rows={2} value={text} onChange={e => setText(e.target.value)} placeholder={t("Grout, silicone, spacers")} /></label></div>
      <div className="qm2-space" />
      <div className="qm2-row-flex" style={{ gap: 8 }}>
        <button className="qm2-secondary" style={{ flex: "0 0 auto" }} aria-label={t("Dictate")} onClick={() => toast(t("Demo — in the app the dictated text is split into items by AI"))}><Mic size={18} /></button>
        <button className="qm2-primary" style={{ flex: 1 }} disabled={parts.length === 0} onClick={add}>{parts.length > 1 ? t("Add items: {count}", { count: parts.length }) : t("Add item")}</button>
      </div>
      {receiptsHref && <><div className="qm2-space" /><Link className="qm2-secondary" href={receiptsHref as Route} style={{ display: "flex", justifyContent: "center", gap: 8 }}><Receipt size={18} />{t("Add a receipt for this purchase")}</Link></>}
    </>
  );
}
