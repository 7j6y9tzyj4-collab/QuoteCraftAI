"use client";
// Project discount (Payments): a separate record, not a negative labor line. Reduces labor only; the client's invoice
// shows one "Discount" line (the reason stays with the owner). Both interface languages are written here (data-notr).
import {useRef,useState} from "react";
import {statementTotals,discountAmount,type Discount,type Statement} from "@/lib/statement";

const usd=(n:number)=>"$"+(Math.round(n*100)/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
const uid=()=>typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():Math.random().toString(36).slice(2);
const todayUS=()=>new Date().toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"});

export const DISC_TEXT={
  uk:{title:"Знижка",add:"Знижка",save:"Додати знижку",cancel:"Скасувати",remove:"Прибрати знижку",
    kinds:{balance:"Закрити залишок",amount:"Сума",percent:"% від роботи"} as Record<Discount["kind"],string>,
    value:{amount:"Сума, $",percent:"Відсоток від роботи"},reason:"Причина (бачиш тільки ти)",
    preview:(a:string)=>`Знижка ${a}`,none:"Залишку немає — закривати нічого.",full:"Знижка вже дорівнює всій роботі.",
    after:(b:string)=>`Залишок після знижки: ${b}`,
    note:"Зменшує лише роботу. Матеріали за чеками й плата за закупівлю не змінюються, оплата помічникам теж. Клієнт бачить рядок «Discount»."},
  en:{title:"Discount",add:"Discount",save:"Add discount",cancel:"Cancel",remove:"Remove discount",
    kinds:{balance:"Close the balance",amount:"Amount",percent:"% of labor"} as Record<Discount["kind"],string>,
    value:{amount:"Amount, $",percent:"Percent of labor"},reason:"Reason (only you see it)",
    preview:(a:string)=>`Discount ${a}`,none:"Nothing is owed — nothing to close.",full:"Discounts already equal all the labor.",
    after:(b:string)=>`Balance after the discount: ${b}`,
    note:"Reduces labor only. Store-receipt materials, the purchasing fee and helpers' pay stay the same. The client sees a \"Discount\" line."},
};

export default function ProjectDiscount({st,en,onPatch}:{st:Statement;en:boolean;onPatch:(p:Partial<Statement>)=>void}){
  const T=DISC_TEXT[en?"en":"uk"];
  const [open,setOpen]=useState(false);const [kind,setKind]=useState<Discount["kind"]>("balance");
  const [val,setVal]=useState("");const [reason,setReason]=useState("");
  const list=st.discounts||[];const t=statementTotals(st);
  const amount=discountAmount(st,kind,Number(val)||0);
  const reset=()=>{setOpen(false);setKind("balance");setVal("");setReason("")};
  // one tap adds one discount: a quick second tap before the screen updates is ignored
  const adding=useRef(false);
  const add=()=>{if(!(amount>0)||adding.current)return;adding.current=true;setTimeout(()=>{adding.current=false},800);
    const d:Discount={id:uid(),date:todayUS(),amount,kind,...(kind==="percent"?{pct:Number(val)||0}:{}),...(reason.trim()?{reason:reason.trim()}:{})};
    onPatch({discounts:[...list,d]});reset()};
  return <div className="qmDisc" data-notr>
    {list.map(d=><div key={d.id} className="qmDisc-row">
      <span><b>−{usd(d.amount)}</b><small>{d.date} · {T.kinds[d.kind]}{d.kind==="percent"&&d.pct?` ${d.pct}%`:""}{d.reason?` · ${d.reason}`:""}</small></span>
      <button type="button" className="remove" aria-label={T.remove} onClick={()=>onPatch({discounts:list.filter(x=>x.id!==d.id)})}>×</button>
    </div>)}
    {!open?<button type="button" className="secondary qmDisc-open" onClick={()=>setOpen(true)}>％ {T.add}</button>
    :<div className="qmDisc-form">
      <div className="qmDisc-kinds" role="radiogroup" aria-label={T.title}>
        {(["balance","amount","percent"] as const).map(k=><button key={k} type="button" role="radio" aria-checked={kind===k} data-on={kind===k||undefined} onClick={()=>{setKind(k);setVal("")}}>{T.kinds[k]}</button>)}
      </div>
      {kind!=="balance"&&<label>{T.value[kind]}<input type="number" inputMode="decimal" step="0.01" min="0" value={val} onChange={e=>setVal(e.target.value)}/></label>}
      <label>{T.reason}<input value={reason} onChange={e=>setReason(e.target.value)} maxLength={120}/></label>
      <p className="qmDisc-preview">{amount>0?<><b>{T.preview(usd(amount))}</b><br/>{T.after(usd(Math.max(0,t.balance-amount)))}</>:kind==="balance"&&!(t.balance>0.005)?T.none:!(t.labor>0)?T.full:"—"}</p>
      <small className="qmDisc-note">{T.note}</small>
      <div className="qmDisc-actions"><button type="button" className="primary" disabled={!(amount>0)} onClick={add}>{T.save}</button><button type="button" className="secondary" onClick={reset}>{T.cancel}</button></div>
    </div>}
  </div>;
}
