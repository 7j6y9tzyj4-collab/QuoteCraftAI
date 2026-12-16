"use client";
// Personal Price Intelligence, on screen: the labor-rate history sheet and the "update my price list?" card.
// Everything shown comes from the owner's own saved estimates (lib/priceIntel.ts). Nothing here changes a price
// by itself: the price list is updated only by the owner's tap on «Оновити прайс».
import {useEffect,useState} from "react";
import {X} from "lucide-react";
import type {RateIntel,RateObs,RateProposal,RateStage} from "@/lib/priceIntel";
import {ENOUGH} from "@/lib/priceIntel";

const unitLabel=(u:string)=>({each:"each",sqft:"sq ft",hour:"hour",linear_ft:"linear ft",room:"room"} as Record<string,string>)[u]||u;
const usd=(n:number)=>"$"+(Math.round(n*100)/100).toLocaleString("en-US",{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2});
const day=(d:string)=>{const t=new Date(d);return isNaN(t.getTime())?"":t.toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"})};
const STAGE:Record<RateStage,string>={draft:"чернетка",sent:"надіслано клієнту",project:"став проєктом",done:"проєкт завершено"};
const STAGES:[RateStage,string][]=[["draft","Чернетки"],["sent","Надіслані"],["project","Стали проєктом"],["done","Завершені"]];

/** "Update my price list?" — accept (optionally with an edited number) or reject. */
export function RateProposalCard({p,busy,onAccept,onReject}:{p:RateProposal;busy?:boolean;onAccept:(rate:number)=>void;onReject:()=>void}){
  const [val,setVal]=useState(String(p.suggested));
  useEffect(()=>{setVal(String(p.suggested))},[p.sig,p.suggested]);
  const rate=Number(val);const ok=isFinite(rate)&&rate>0;
  const rs=p.basis.map(o=>o.ownBase??o.base);const lo=Math.min(...rs),hi=Math.max(...rs);
  return <div className="qmPI-card noPrint">
    <b>Оновити прайс?</b>
    <p>«{p.name}»: у {p.basis.length} різних естімейтах ти вручну ставив {lo===hi?usd(lo):`${usd(lo)}–${usd(hi)}`} за {unitLabel(p.unit)}, а в прайсі {usd(p.current)}.</p>
    <label className="qmPI-rate">Нова ставка праці, $ за {unitLabel(p.unit)}
      <input type="number" inputMode="decimal" min="0" step="0.01" value={val} onChange={e=>setVal(e.target.value)} aria-label="Нова ставка праці"/></label>
    <div className="qmPI-btns">
      <button type="button" className="qmPI-yes" disabled={!ok||busy} onClick={()=>onAccept(rate)}>{busy?"Зберігаю…":"Оновити прайс"}</button>
      <button type="button" className="qmPI-no" disabled={busy} onClick={onReject}>Відхилити</button>
    </div>
    <small>Зміниться лише ставка праці цієї роботи в прайсі — для нових естімейтів. Збережені естімейти не змінюються. Це твої минулі ціни, а не гарантія, що ставка правильна чи прибуткова.</small>
  </div>;
}

function ObsRow({o}:{o:RateObs}){
  const tags=[o.own?"своя ставка":"",o.charged!==o.base&&!o.minTopUp?`у рядку ${usd(o.charged)}`:"",o.minTopUp?"мінімальна ціна":"",o.discount>0?`знижка ${Math.round(o.discount*100)}%`:"",STAGE[o.stage]].filter(Boolean);
  return <li><span><b>{[o.client,o.project].filter(Boolean).join(" — ")||"Без назви"}</b><small>{day(o.date)} · {tags.join(" · ")}</small></span><em>{usd(o.base)}</em></li>;
}

/** Bottom sheet: current price-list rate against the owner's own history for one job. */
export function RateHistorySheet({name,unit,intel,proposal,busy,onClose,onAccept,onReject}:{name:string;unit:string;intel?:RateIntel;proposal?:RateProposal;busy?:boolean;onClose:()=>void;onAccept:(p:RateProposal,rate:number)=>void;onReject:(p:RateProposal)=>void}){
  useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key==="Escape")onClose()};document.addEventListener("keydown",k);return()=>document.removeEventListener("keydown",k)},[onClose]);
  const n=intel?.count||0;const u=unitLabel(unit);
  return <div className="qmPI-back noPrint" role="presentation" onClick={onClose}>
    <div className="qmPI-sheet" role="dialog" aria-modal="true" aria-label="Історія ставки праці" onClick={e=>e.stopPropagation()}>
      <div className="qmPI-head"><div><b>Історія ставки праці</b><small>{name} · за {u}</small></div><button type="button" aria-label="Закрити" onClick={onClose}><X size={20}/></button></div>
      {n===0?<p className="qmPI-note">Історії ще немає: цієї роботи не було в інших збережених естімейтах. Порівнювати поки ні з чим.</p>:<>
        <div className="qmPI-grid">
          <div><small>У прайсі зараз</small><b>{intel!.current===null?"—":usd(intel!.current)}</b></div>
          <div><small>Твоя медіана</small><b>{intel!.median===null?"—":usd(intel!.median)}</b></div>
          <div><small>Діапазон</small><b>{intel!.min===null?"—":intel!.min===intel!.max?usd(intel!.min):`${usd(intel!.min)}–${usd(intel!.max!)}`}</b></div>
          <div><small>Естімейтів</small><b>{n}</b></div>
        </div>
        <p className="qmPI-line">Востаннє: {day(intel!.last)||"—"} · {STAGES.filter(([k])=>intel!.byStage[k]>0).map(([k,l])=>`${l}: ${intel!.byStage[k]}`).join(" · ")}</p>
        {!intel!.enough&&<p className="qmPI-note">Недостатньо даних: для надійного орієнтира потрібно щонайменше {ENOUGH} різні естімейти з цією роботою, а є {n-intel!.minTopUps}{intel!.minTopUps?` (ще ${intel!.minTopUps} — з мінімальною ціною, їх не рахую)`:""}. Не покладайся на ці цифри.</p>}
        {intel!.current===null&&<p className="qmPI-note">У прайсі ця робота в іншій одиниці або її немає, тому з прайсом не порівнюю.</p>}
        {proposal&&<RateProposalCard p={proposal} busy={busy} onAccept={r=>onAccept(proposal,r)} onReject={()=>onReject(proposal)}/>}
        <ul className="qmPI-list">{intel!.obs.slice(0,8).map(o=><ObsRow key={o.estimateId} o={o}/>)}</ul>
        {n>8&&<p className="qmPI-line">Показано 8 останніх із {n}.</p>}
        <p className="qmPI-foot">Ставка — лише праця за одиницю, до складності та регіону; матеріали й загальна сума сюди не входять. Це те, що ти ставив раніше, а не гарантія правильної чи прибуткової ціни.</p>
      </>}
    </div>
  </div>;
}
