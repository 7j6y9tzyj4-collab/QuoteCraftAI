"use client";
// Smart estimate checks on screen (PR B): the program's own findings (lib/estimateChecks.ts) above the AI review.
// Owner-only: this block is never part of the client's PDF, link or print (noPrint; the PDF and link are built from data).
// Both interface languages are written here (data-notr): the on-the-fly dictionary is not used for these texts.
import {useState} from "react";
import {checkText,CHECK_LABELS,type Finding,type CheckLevel} from "@/lib/estimateChecks";

const usd=(n:number)=>{const a=Math.abs(n);return (n<0?"−":"")+"$"+a.toLocaleString("en-US",{minimumFractionDigits:a%1?2:0,maximumFractionDigits:2})};

export const EC_TEXT={
  uk:{title:"Перевірка кошторису",empty:"Програма не знайшла зауважень у цьому кошторисі.",more:(n:number)=>`Ще ${n}`,less:"Згорнути",show:"Показати",hide:"Сховати",
    rejected:(n:number)=>`Відхилені · ${n}`,restore:"Повернути",goto:"До рядка",undo:"Скасувати",accepted:"Прийнято",
    setRate:(r:string)=>`Поставити ${r}`,addLine:"Додати рядок",removeLine:"Прибрати повтор",setDiscount:(v:string)=>`Знижка ${v}`,
    estimates:(n:number)=>n===1?"1 кошторис":n<5?`${n} кошториси`:`${n} кошторисів`,projects:(n:number)=>n===1?"1 проєкт":n<5?`${n} проєкти`:`${n} проєктів`,period:"Період",formula:"Як пораховано",
    foot:"Це висновки з твоїх власних кошторисів і прайсу, не гарантія правильної ціни. Нічого не змінюється без твого натискання. Клієнт цього не бачить.",
    group:{important:"Важливо",check:"Перевір",info:"До відома"} as Record<CheckLevel,string>},
  en:{title:"Estimate check",empty:"No findings in this estimate.",more:(n:number)=>`${n} more`,less:"Show less",show:"Show",hide:"Hide",
    rejected:(n:number)=>`Dismissed · ${n}`,restore:"Bring back",goto:"Go to line",undo:"Undo",accepted:"Accepted",
    setRate:(r:string)=>`Set ${r}`,addLine:"Add line",removeLine:"Remove duplicate",setDiscount:(v:string)=>`Discount ${v}`,
    estimates:(n:number)=>n===1?"1 estimate":`${n} estimates`,projects:(n:number)=>n===1?"1 project":`${n} projects`,period:"Period",formula:"How it is worked out",
    foot:"These come from your own estimates and price list, not a guarantee of the right price. Nothing changes until you tap. The client does not see this.",
    group:{important:"Important",check:"Check",info:"For information"} as Record<CheckLevel,string>},
};
const CHECK_SHOWN=3;

export function acceptLabel(f:Finding,en:boolean):string|null{
  const T=EC_TEXT[en?"en":"uk"];const a=f.action;
  switch(a.type){
    case "set-rate":return T.setRate(usd(a.rate));
    case "add-line":return T.addLine;
    case "remove-line":return T.removeLine;
    case "set-discount":return T.setDiscount(a.discountType==="percent"?`${a.value}%`:usd(a.value));
    default:return null;
  }
}

function Card({f,en,onAccept,onDismiss,onGoto}:{f:Finding;en:boolean;onAccept:(f:Finding)=>void;onDismiss:(f:Finding)=>void;onGoto:(lineId:string)=>void}){
  const [open,setOpen]=useState(false);
  const T=EC_TEXT[en?"en":"uk"];const L=CHECK_LABELS[en?"en":"uk"];const t=checkText(f,en);const acc=acceptLabel(f,en);
  return <div className="qmEC-card" data-level={f.level} data-id={f.id}>
    <button type="button" className="qmEC-head" aria-expanded={open} onClick={()=>setOpen(!open)}>
      <b>{t.title}</b><span>{t.detail}</span>
    </button>
    <div className="qmEC-meta">
      <span className="qmEC-tag">{L[f.kind]}{f.n>0?` · ${f.code==="plan-below-usual"?T.projects(f.n):T.estimates(f.n)}`:""}</span>
      {f.lineId&&<button type="button" className="qmEC-link" onClick={()=>onGoto(f.lineId)}>{T.goto} ›</button>}
      {f.delta!=null&&<span className="qmEC-delta" data-up={f.delta>0||undefined}>{f.delta>0?"+":""}{usd(f.delta)}</span>}
    </div>
    {open&&<div className="qmEC-more">
      <div><small>{T.formula}</small>{t.formula}</div>
      {f.period&&<div><small>{T.period}</small>{f.period.from} – {f.period.to}</div>}
    </div>}
    <div className="qmEC-actions">
      {acc&&<button type="button" className="primary" onClick={()=>onAccept(f)}>{acc}</button>}
      <button type="button" className="secondary" onClick={()=>onDismiss(f)}>{L.dismiss}</button>
    </div>
  </div>;
}

export default function EstimateChecksPanel({findings,dismissed,en,onAccept,onDismiss,onRestore,onGoto,undo,onUndo}:{
  findings:Finding[];dismissed:Finding[];en:boolean;
  onAccept:(f:Finding)=>void;onDismiss:(f:Finding)=>void;onRestore:(f:Finding)=>void;onGoto:(lineId:string)=>void;
  undo:string|null;onUndo:()=>void;
}){
  const [moreCheck,setMoreCheck]=useState(false);const [showInfo,setShowInfo]=useState(false);const [showGone,setShowGone]=useState(false);
  const T=EC_TEXT[en?"en":"uk"];
  const total=findings.find(f=>f.code==="potential-total");
  const rest=findings.filter(f=>f.code!=="potential-total");
  const by=(l:CheckLevel)=>rest.filter(f=>f.level===l);
  const imp=by("important"),chk=by("check"),inf=by("info");
  const card=(f:Finding)=><Card key={f.id} f={f} en={en} onAccept={onAccept} onDismiss={onDismiss} onGoto={onGoto}/>;
  const tt=total?checkText(total,en):null;
  return <section className="qmEC noPrint" data-notr aria-label={T.title}>
    <div className="qmEC-top"><b>{T.title}</b></div>
    {undo&&<div className="qmEC-undo" role="status"><span>{T.accepted}: {undo}</span><button type="button" className="secondary" onClick={onUndo}>{T.undo}</button></div>}
    {total&&tt&&<div className="qmEC-total"><small>{tt.title}</small><b>{total.delta!>0?"+":""}{usd(total.delta||0)}</b><span>{usd(Number(total.v.from))} → {usd(Number(total.v.to))}</span></div>}
    {!rest.length&&!total&&<p className="qmEC-empty">{T.empty}</p>}
    {imp.length>0&&<><div className="qmEC-group" data-level="important">{T.group.important} · {imp.length}</div>{imp.map(card)}</>}
    {chk.length>0&&<><div className="qmEC-group" data-level="check">{T.group.check} · {chk.length}</div>
      {(moreCheck?chk:chk.slice(0,CHECK_SHOWN)).map(card)}
      {chk.length>CHECK_SHOWN&&<button type="button" className="qmEC-toggle" onClick={()=>setMoreCheck(!moreCheck)}>{moreCheck?T.less:T.more(chk.length-CHECK_SHOWN)}</button>}</>}
    {inf.length>0&&<><button type="button" className="qmEC-group qmEC-toggle" data-level="info" aria-expanded={showInfo} onClick={()=>setShowInfo(!showInfo)}>{T.group.info} · {inf.length} <span>{showInfo?T.hide:T.show}</span></button>
      {showInfo&&inf.map(card)}</>}
    {dismissed.length>0&&<><button type="button" className="qmEC-toggle qmEC-gone" aria-expanded={showGone} onClick={()=>setShowGone(!showGone)}>{T.rejected(dismissed.length)} <span>{showGone?T.hide:T.show}</span></button>
      {showGone&&dismissed.map(f=><div key={f.id} className="qmEC-goneRow"><span>{checkText(f,en).title}</span><button type="button" className="secondary" onClick={()=>onRestore(f)}>{T.restore}</button></div>)}</>}
    <p className="qmEC-foot">{T.foot}</p>
  </section>;
}
