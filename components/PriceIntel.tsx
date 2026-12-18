"use client";
// Personal Price Intelligence, on screen: the labor-rate history sheet and the "update my price list?" card.
// Everything shown comes from the owner's own saved estimates (lib/priceIntel.ts). Nothing here changes a price
// by itself: the price list is updated only by the owner's tap on «Оновити прайс».
// Both interface languages are written here (data-notr): the on-the-fly dictionary is not used for these texts.
import {useEffect,useState} from "react";
import {X} from "lucide-react";
import type {RateIntel,RateObs,RateProposal,RateStage} from "@/lib/priceIntel";
import {ENOUGH} from "../lib/priceIntel";

const unitLabel=(u:string)=>({each:"each",sqft:"sq ft",hour:"hour",linear_ft:"linear ft",room:"room"} as Record<string,string>)[u]||u;
const usd=(n:number)=>"$"+(Math.round(n*100)/100).toLocaleString("en-US",{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2});
const day=(d:string)=>{const t=new Date(d);return isNaN(t.getTime())?"":t.toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"})};
const range=(lo:number,hi:number)=>lo===hi?usd(lo):`${usd(lo)}–${usd(hi)}`;

export const PI_TEXT={
  uk:{
    update:"Оновити прайс?",
    why:(name:string,n:number,r:string,u:string,cur:string)=>`«${name}»: у ${n} різних естімейтах ти вручну ставив ${r} за ${u}, а в прайсі ${cur}.`,
    newRate:(u:string)=>`Нова ставка праці, $ за ${u}`,newRateAria:"Нова ставка праці",
    accept:"Оновити прайс",saving:"Зберігаю…",reject:"Відхилити",
    cardFoot:"Зміниться лише ставка праці цієї роботи в прайсі — для нових естімейтів. Збережені естімейти не змінюються. Це твої минулі ціни, а не гарантія, що ставка правильна чи прибуткова.",
    title:"Історія ставки праці",per:(u:string)=>`за ${u}`,close:"Закрити",
    none:"Історії ще немає: цієї роботи не було в інших збережених естімейтах. Порівнювати поки ні з чим.",
    now:"У прайсі зараз",median:"Твоя медіана",range:"Діапазон",count:"Естімейтів",last:"Востаннє",
    few:(need:number,have:number,min:number)=>`Недостатньо даних: для надійного орієнтира потрібно щонайменше ${need} різні естімейти з цією роботою, а є ${have}${min?` (ще ${min} — з мінімальною ціною, їх не рахую)`:""}. Не покладайся на ці цифри.`,
    noList:"У прайсі ця робота в іншій одиниці або її немає, тому з прайсом не порівнюю.",
    shown:(n:number)=>`Показано 8 останніх із ${n}.`,
    foot:"Ставка — лише праця за одиницю, до складності та регіону; матеріали й загальна сума сюди не входять. Це те, що ти ставив раніше, а не гарантія правильної чи прибуткової ціни.",
    untitled:"Без назви",own:"своя ставка",inLine:(v:string)=>`у рядку ${v}`,minPrice:"мінімальна ціна",discount:(p:number)=>`знижка ${p}%`,
    stage:{draft:"чернетка",sent:"надіслано клієнту",project:"став проєктом",done:"проєкт завершено"} as Record<RateStage,string>,
    stages:{draft:"Чернетки",sent:"Надіслані",project:"Стали проєктом",done:"Завершені"} as Record<RateStage,string>,
  },
  en:{
    update:"Update the price list?",
    why:(name:string,n:number,r:string,u:string,cur:string)=>`"${name}": in ${n} different estimates you typed ${r} per ${u} by hand, while the price list says ${cur}.`,
    newRate:(u:string)=>`New labor rate, $ per ${u}`,newRateAria:"New labor rate",
    accept:"Update price list",saving:"Saving…",reject:"Dismiss",
    cardFoot:"Only this job's labor rate in the price list changes — for new estimates. Saved estimates stay as they are. These are your past prices, not a guarantee that the rate is right or profitable.",
    title:"Labor rate history",per:(u:string)=>`per ${u}`,close:"Close",
    none:"No history yet: this job was not in any other saved estimate. Nothing to compare with.",
    now:"Price list now",median:"Your median",range:"Range",count:"Estimates",last:"Last used",
    few:(need:number,have:number,min:number)=>`Not enough data: a reliable reference needs at least ${need} different estimates with this job, and there are ${have}${min?` (${min} more were decided by a minimum price and are not counted)`:""}. Do not rely on these numbers.`,
    noList:"This job is in another unit in the price list, or not in it, so it is not compared with the price list.",
    shown:(n:number)=>`Showing the last 8 of ${n}.`,
    foot:"The rate is labor per unit only, before difficulty and region; materials and the total are not part of it. This is what you charged before, not a guarantee of a right or profitable price.",
    untitled:"Untitled",own:"own rate",inLine:(v:string)=>`${v} in the line`,minPrice:"minimum price",discount:(p:number)=>`${p}% discount`,
    stage:{draft:"draft",sent:"sent to client",project:"became a project",done:"project finished"} as Record<RateStage,string>,
    stages:{draft:"Drafts",sent:"Sent",project:"Became projects",done:"Finished"} as Record<RateStage,string>,
  },
};
const ORDER:RateStage[]=["draft","sent","project","done"];

/** "Update my price list?" — accept (optionally with an edited number) or reject. */
export function RateProposalCard({p,en,busy,onAccept,onReject}:{p:RateProposal;en?:boolean;busy?:boolean;onAccept:(rate:number)=>void;onReject:()=>void}){
  const T=PI_TEXT[en?"en":"uk"];
  const [val,setVal]=useState(String(p.suggested));
  useEffect(()=>{setVal(String(p.suggested))},[p.sig,p.suggested]);
  const rate=Number(val);const ok=isFinite(rate)&&rate>0;
  const rs=p.basis.map(o=>o.ownBase??o.base);
  return <div className="qmPI-card noPrint" data-notr>
    <b>{T.update}</b>
    <p>{T.why(p.name,p.basis.length,range(Math.min(...rs),Math.max(...rs)),unitLabel(p.unit),usd(p.current))}</p>
    <label className="qmPI-rate">{T.newRate(unitLabel(p.unit))}
      <input type="number" inputMode="decimal" min="0" step="0.01" value={val} onChange={e=>setVal(e.target.value)} aria-label={T.newRateAria}/></label>
    <div className="qmPI-btns">
      <button type="button" className="qmPI-yes" disabled={!ok||busy} onClick={()=>onAccept(rate)}>{busy?T.saving:T.accept}</button>
      <button type="button" className="qmPI-no" disabled={busy} onClick={onReject}>{T.reject}</button>
    </div>
    <small>{T.cardFoot}</small>
  </div>;
}

function ObsRow({o,en}:{o:RateObs;en?:boolean}){
  const T=PI_TEXT[en?"en":"uk"];
  const tags=[o.own?T.own:"",o.charged!==o.base&&!o.minTopUp&&!o.minPartial?T.inLine(usd(o.charged)):"",o.minTopUp||o.minPartial?T.minPrice:"",o.discount>0?T.discount(Math.round(o.discount*100)):"",T.stage[o.stage]].filter(Boolean);
  return <li><span><b>{[o.client,o.project].filter(Boolean).join(" — ")||T.untitled}</b><small>{day(o.date)} · {tags.join(" · ")}</small></span><em>{usd(o.base)}</em></li>;
}

/** Bottom sheet: current price-list rate against the owner's own history for one job. */
export function RateHistorySheet({name,unit,en,intel,proposal,busy,onClose,onAccept,onReject}:{name:string;unit:string;en?:boolean;intel?:RateIntel;proposal?:RateProposal;busy?:boolean;onClose:()=>void;onAccept:(p:RateProposal,rate:number)=>void;onReject:(p:RateProposal)=>void}){
  useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose()};document.addEventListener("keydown",k);return()=>document.removeEventListener("keydown",k)},[onClose]);
  const T=PI_TEXT[en?"en":"uk"];
  const n=intel?.count||0;const u=unitLabel(unit);
  return <div className="qmPI-back noPrint" role="presentation" onClick={onClose} data-notr>
    <div className="qmPI-sheet" role="dialog" aria-modal="true" aria-label={T.title} onClick={e=>e.stopPropagation()}>
      <div className="qmPI-head"><div><b>{T.title}</b><small>{name} · {T.per(u)}</small></div><button type="button" aria-label={T.close} onClick={onClose}><X size={20}/></button></div>
      {(!intel||n===0)&&<p className="qmPI-note">{T.none}</p>}
      {intel&&n>0&&<>
        <div className="qmPI-grid">
          <div><small>{T.now}</small><b>{intel.current===null?"—":usd(intel.current)}</b></div>
          <div><small>{T.median}</small><b>{intel.median===null?"—":usd(intel.median)}</b></div>
          <div><small>{T.range}</small><b>{intel.min===null||intel.max===null?"—":range(intel.min,intel.max)}</b></div>
          <div><small>{T.count}</small><b>{n}</b></div>
        </div>
        <p className="qmPI-line">{T.last}: {day(intel.last)||"—"} · {ORDER.filter(k=>intel.byStage[k]>0).map(k=>`${T.stages[k]}: ${intel.byStage[k]}`).join(" · ")}</p>
        {!intel.enough&&<p className="qmPI-note">{T.few(ENOUGH,n-intel.minTopUps,intel.minTopUps)}</p>}
        {intel.current===null&&<p className="qmPI-note">{T.noList}</p>}
      </>}
      {proposal&&<RateProposalCard p={proposal} en={en} busy={busy} onAccept={r=>onAccept(proposal,r)} onReject={()=>onReject(proposal)}/>}
      {intel&&n>0&&<>
        <ul className="qmPI-list">{intel.obs.slice(0,8).map(o=><ObsRow key={o.estimateId} o={o} en={en}/>)}</ul>
        {n>8&&<p className="qmPI-line">{T.shown(n)}</p>}
        <p className="qmPI-foot">{T.foot}</p>
      </>}
    </div>
  </div>;
}
