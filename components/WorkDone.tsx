"use client";
import {useState} from "react";
import {Check,ChevronRight} from "lucide-react";
import {doneItems,doneSummary,markDone,type DoneItem} from "@/lib/workDone";
import type {Statement} from "@/lib/statement";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
/** short line for the project screen; empty while nothing is ticked */
export function doneSub(st:Statement){if(st.own)return "";const m=doneSummary(doneItems(st));return m.done>0||m.waiting>0?`Зроблено ${money(m.done)} · ${m.pct}%`:""}

const Box=({on,part,label,onClick}:{on:boolean;part?:boolean;label:string;onClick:()=>void})=>
  <button type="button" role="checkbox" aria-checked={on?true:part?"mixed":false} aria-label={label} onClick={onClick}
    style={{width:44,height:44,flex:"0 0 44px",display:"grid",placeItems:"center",background:"none",border:0,padding:0,cursor:"pointer"}}>
    <span style={{width:26,height:26,borderRadius:13,display:"grid",placeItems:"center",border:on||part?"0":"2px solid #8E8E93",background:on?"#248A3D":part?"#8E8E93":"transparent",color:"#fff"}}>
      {on?<Check size={17} strokeWidth={3}/>:part?<span style={{width:12,height:3,background:"#fff",borderRadius:2}}/>:null}</span>
  </button>;

// What is finished, stage by stage: one tap ticks a whole stage, a tap on the stage opens its lines. Prices and balance do not change.
export default function WorkDone({st,onPatch}:{st:Statement;onPatch:(p:Partial<Statement>)=>void}){
  const [open,setOpen]=useState("");
  const items=doneItems(st);if(!items.length)return null;
  const m=doneSummary(items);const extra=items.filter(i=>!i.agreed);
  const set=(l:DoneItem[],on:boolean)=>onPatch(markDone(st,l.map(i=>i.id),on?new Date().toISOString():undefined));
  const group=(key:string,name:string,note:string,lines:DoneItem[])=>{
    const n=lines.filter(i=>i.done).length,all=n===lines.length,on=open===key;const sum=lines.filter(i=>i.done).reduce((a,i)=>a+i.amount,0);
    return <div key={key} style={{borderTop:"0.5px solid var(--line,rgba(128,128,128,.25))"}}>
      <div style={{display:"flex",alignItems:"center"}}>
        <Box on={all} part={n>0} label={`${name}: зроблено все`} onClick={()=>set(lines,!all)}/>
        <button type="button" className="qm2-row noicon" style={{flex:1,minWidth:0,border:0}} onClick={()=>setOpen(on?"":key)} aria-expanded={on}>
          <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block",whiteSpace:"normal"}}>{name}</span><span className="qm2-row-sub" style={{display:"block"}}>{note||`${n} з ${lines.length} рядк.`}</span></span>
          <span className="qm2-row-end">{money(sum)}</span>
          <ChevronRight size={18} className="qm2-chev" style={on?{transform:"rotate(90deg)"}:undefined}/>
        </button>
      </div>
      {on&&<div style={{paddingBottom:8}}>{lines.map(i=><div key={i.id} style={{display:"flex",alignItems:"center",gap:4,padding:"0 16px 0 20px"}}>
        <Box on={!!i.done} label={i.description} onClick={()=>set([i],!i.done)}/>
        <span style={{flex:1,minWidth:0,fontSize:15,lineHeight:1.35,padding:"6px 0"}}>{i.description}{!i.agreed&&<small style={{display:"block",color:"var(--muted)"}}>доплата #{i.coNo}{i.draft?" · чернетка, клієнт не бачить":""}</small>}</span>
        <span style={{fontSize:15,whiteSpace:"nowrap"}}>{money(i.amount)}</span>
      </div>)}</div>}
    </div>;
  };
  return <>
    <div className="qm2-caption">Що вже зроблено</div>
    <div className="qm2-list">
      <div style={{padding:"14px 16px"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",gap:12}}><b style={{fontSize:22}}>{money(m.done)}</b><span style={{color:"var(--muted)"}}>з {money(m.all)} · {m.pct}%</span></div>
        <div role="progressbar" aria-label="Зроблено" aria-valuenow={m.pct} aria-valuemin={0} aria-valuemax={100} style={{height:8,borderRadius:4,background:"rgba(128,128,128,.22)",marginTop:10,overflow:"hidden"}}><i style={{display:"block",height:"100%",width:`${m.pct}%`,background:"#34C759"}}/></div>
        {m.waiting>0&&<p style={{margin:"10px 0 0",fontSize:14}}>Плюс доплати, зроблені без підтвердження клієнта: <b>{money(m.waiting)}</b></p>}
      </div>
      {m.stages.map(s=>group(s.key,s.uk,"",s.lines))}
      {extra.length>0&&group("extra","Доплати, ще не підтверджені","не входять у суму вище",extra)}
      <label style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"12px 16px",borderTop:"0.5px solid var(--line,rgba(128,128,128,.25))",margin:0}}>
        <span><span style={{display:"block"}}>Показувати клієнту</span><small style={{color:"var(--muted)"}}>Етапи, суми і чеки. Чернетки доплат не показуються.</small></span>
        <input type="checkbox" role="switch" checked={!!st.doneShown} onChange={e=>onPatch({doneShown:e.target.checked||undefined})} style={{width:24,height:24,flex:"0 0 24px"}}/>
      </label>
    </div>
  </>;
}
