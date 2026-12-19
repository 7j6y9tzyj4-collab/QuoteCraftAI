"use client";
// Change a worker's rate from a day on (PR C1). Hours before that day keep the rate in force then; before anything that
// would reprice already recorded hours (a date in the past), the affected entries and amounts are shown and confirmed.
import {useEffect,useState} from "react";
import {supabase} from "@/lib/supabase";
import {rateChange,rateOn,isoDay,type Statement,type CrewMember} from "@/lib/statement";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const todayISO=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
const us=(d:string)=>d?`${d.slice(5,7)}/${d.slice(8,10)}/${d.slice(0,4)}`:"";

export default function RateChange({st,member,onApply}:{st:Statement;member:CrewMember;onApply:(m:CrewMember)=>void}){
  const [open,setOpen]=useState(false);const [rate,setRate]=useState<number|"">("");const [from,setFrom]=useState(todayISO());
  // a worker with no project rate and no history has been paid at his link's rate (helper portal): keep it for earlier days
  const [linkRate,setLinkRate]=useState(0);const [look,setLook]=useState<"idle"|"loading"|"ok"|"error">("idle");
  // the owner never has a helper link: no lookup for him (works offline too), his unset rate stays the baseline
  const legacy=!member.self&&!(Number(member.rate)>0)&&!(member.rateHistory||[]).length;
  // the change can be saved only once that rate is known (a failed lookup blocks it rather than seeding $0)
  useEffect(()=>{if(!legacy||!open)return;let live=true;setLook("loading");
    // only a live link that covers THIS project priced his hours here (the helper portal shows only those projects)
    supabase.from("worker_links").select("*").then(({data:all,error}:{data:{worker:string;rate:number;projects:string[]|null;revoked:boolean|null;self?:boolean}[]|null;error:unknown})=>{if(!live)return;const data=all?all.filter(l=>!l.self):all;
      if(error){setLook("error");return}
      const l=(data||[]).find(x=>!x.revoked&&(x.projects||[]).includes(st.id)&&String(x.worker||"").trim().toLowerCase()===String(member.name||"").trim().toLowerCase());setLinkRate(Number(l?.rate)||0);setLook("ok")},()=>{if(live)setLook("error")});
    return()=>{live=false}},[legacy,open,member.name,st.id]);
  const ready=!legacy||look==="ok";
  const now=rateOn(member,todayISO());
  const ch=rate===""?null:rateChange(st,member.id,Number(rate),from,legacy?linkRate:undefined);
  const steps=(member.rateHistory||[]).slice().sort((a,b)=>String(a.from).localeCompare(String(b.from)));
  const reset=()=>{setOpen(false);setRate("");setFrom(todayISO())};
  return <div className="qmRate" style={{gridColumn:"1 / -1"}}>
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}>
      <span>Ставка зараз: <b>{money(now)}/год</b></span>
      {!open&&<button type="button" className="secondary" onClick={()=>setOpen(true)}>Змінити ставку</button>}
    </div>
    {steps.length>1&&<small style={{display:"block",color:"#636366",marginTop:4}}>Історія: {steps.map(s=>`${s.from?`з ${us(s.from)}`:"спочатку"} — ${money(s.rate)}`).join(" · ")}</small>}
    {open&&<div style={{display:"grid",gap:8,marginTop:8}}>
      <label style={{display:"grid",gap:4,fontSize:13,color:"#636366"}}>Нова ставка, $/год<input type="number" inputMode="decimal" min="0" step="0.5" value={rate} onChange={e=>setRate(e.target.value===""?"":Math.max(0,Number(e.target.value)||0))}/></label>
      <label style={{display:"grid",gap:4,fontSize:13,color:"#636366"}}>Діє з дати<input type="date" value={from} onChange={e=>setFrom(isoDay(e.target.value)||todayISO())}/></label>
      {ch&&(ch.rows.length?<div style={{padding:10,borderRadius:10,background:"#FFF4E5",color:"#7A4A00",fontSize:14}}>
        <b>Зміняться вже записані години: {ch.rows.length}</b>
        {ch.rows.slice(0,6).map(r=><div key={r.id}>{us(r.date)} · {r.hours} год: {money(r.from)} → {money(r.to)} ({r.diff>0?"+":""}{money(r.diff)})</div>)}
        {ch.rows.length>6&&<div>… ще {ch.rows.length-6}</div>}
        <div style={{marginTop:4}}>Разом: {ch.diff>0?"+":""}{money(ch.diff)}. Виплати не змінюються.</div>
      </div>:<small style={{color:"#636366"}}>Уже записані години не зміняться — нова ставка для годин з {us(isoDay(from))}.</small>)}
      <div style={{display:"flex",gap:8}}>
        {legacy&&look==="error"&&<small style={{color:"#B42318"}}>Не вдалося перевірити ставку з посилання помічника — спробуй ще раз.</small>}
        <button type="button" className="primary" disabled={!ch||!ready} onClick={()=>{if(!ch||!ready)return;onApply(ch.member);reset()}}>{ch&&ch.rows.length?"Підтвердити зміну":"Зберегти"}</button>
        <button type="button" className="secondary" onClick={reset}>Скасувати</button>
      </div>
    </div>}
  </div>;
}
