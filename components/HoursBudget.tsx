"use client";
import {hoursBudget,TARGET_HOUR,type Statement} from "@/lib/statement";

// ⏱ Бюджет годин: робота ÷ цільова ціна години = скільки годин бригади вміщається в ціну. Попереджає ще посеред роботи.
/** `compact`: the plan-vs-fact box above already shows used / plan / left and the warnings — keep only the current hour price and the edit button */
export default function HoursBudget({st,onPatch,estimatePlan,compact}:{st:Statement;onPatch:(p:Partial<Statement>)=>void;estimatePlan?:number|null;compact?:boolean}){
  const b=hoursBudget(st,estimatePlan);
  if(!b)return null;
  const color=b.level==="over"?"#b42318":b.level==="warn"?"#b54708":"#067647";
  const edit=()=>{
    const a=window.prompt(`Скільки годин закладаєш на цей проєкт (години всіх разом: 8 год удвох = 16)?\nПорожньо — рахувати автоматично ($${TARGET_HOUR}/год на двох).`,b.manual?String(b.plan):"");
    if(a===null)return;const n=Number(String(a).replace(",","."));
    // the date the budget was set: a plan counts as a plan only when it existed before the work (lib/laborPlan.ts)
    onPatch(n>0?{hoursPlan:Math.round(n*10)/10,hoursPlanAt:new Date().toISOString()}:{hoursPlan:undefined,hoursPlanAt:undefined});
  };
  const button=<button className="secondary" style={{marginTop:8,padding:"6px 10px",fontSize:13}} onClick={edit}>{b.manual?"Змінити бюджет годин":b.fromEstimate?"План з кошторису · змінити":`Рахується автоматично: $${TARGET_HOUR}/год на двох · змінити`}</button>;
  const perHour=b.perHour!==null&&<small className="muted" style={{display:"block",marginTop:4}}>Зараз година на двох виходить по <b>${b.perHour}</b> (ціль ${TARGET_HOUR}).</small>;
  if(compact)return <section className="panel">{perHour}{button}</section>;
  return <section className="panel" style={{borderLeft:`5px solid ${color}`}}>
    <div className="head"><h2>⏱ Бюджет годин</h2><b style={{color,fontSize:20}}>{b.pct}%</b></div>
    <div style={{height:12,borderRadius:8,background:"#eaecf0",overflow:"hidden"}}><div style={{height:"100%",width:`${Math.min(100,b.pct)}%`,background:color}}/></div>
    <div style={{display:"flex",justifyContent:"space-between",marginTop:8,fontSize:15}}><span>Використано <b>{b.used}</b> з <b>{b.plan}</b> год <small className="muted">(усі разом)</small></span><b style={{color}}>{b.left>=0?`лишилось ${b.left}`:`перевитрата ${-b.left}`} год</b></div>
    {perHour}
    {b.level==="warn"&&<p style={{margin:"8px 0 0",padding:10,borderRadius:10,background:"#fffaeb",color:"#b54708",fontSize:14}}>Години закінчуються. Якщо роботи ще багато — подивись, що додалось понад естімейт, і оформ доплату.</p>}
    {b.level==="over"&&<p style={{margin:"8px 0 0",padding:10,borderRadius:10,background:"#fef3f2",color:"#b42318",fontSize:14}}>⚠ Бюджет годин вичерпано — кожна наступна година зменшує твій заробіток. Усе, що понад естімейт, оформлюй доплатою.</p>}
    {button}
  </section>;
}
