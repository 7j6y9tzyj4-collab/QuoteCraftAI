"use client";
import {useCallback,useEffect,useState} from "react";
import type {Statement} from "@/lib/statement";
import {qmAlert} from "@/components/qm2/dialog";
import {evenly,gpsDay} from "@/lib/gpsDay";
import type {WaitGroup} from "@/lib/gpsSplit";

// 📍 Several projects on one day (owner): mark the projects of today, and in the evening divide everybody's GPS hours.
const h2=(x:number)=>Math.round((Number(x)||0)*100)/100;
const num=(v:string|undefined)=>Number(String(v??"").replace(",","."))||0;
const mdy=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d)?`${Number(d.slice(5,7))}/${Number(d.slice(8,10))}`:d;
const nameOf=(s?:Statement)=>s?.project||s?.client||"Проєкт";

/** the projects marked for today at one client's address */
export function GpsDayPick({sibs,onDay}:{sibs:Statement[];onDay:(sid:string,on:boolean)=>void}){
  const day=gpsDay();const on=sibs.filter(s=>(s.gpsDays||[]).includes(day));
  return <div>
    {sibs.map(s=>{const v=(s.gpsDays||[]).includes(day);return <label key={s.id} style={{display:"flex",gap:12,alignItems:"center",minHeight:44,margin:0,fontSize:16,fontWeight:400}}>
      <input type="checkbox" checked={v} onChange={e=>onDay(s.id,e.target.checked)} style={{width:22,height:22,flex:"none",margin:0}}/><span>{nameOf(s)}</span></label>})}
    <small className="muted qm2-sub" style={{display:"block",fontSize:13,marginTop:4}}>{on.length>1?"Сьогоднішні GPS-години почекають, і ввечері ти їх розподілиш. Уже записані години не змінюються."
      :on.length===1?"Сьогоднішні GPS-години підуть у цей проєкт.":"Не вибрано — як завжди: активний проєкт або графік."}</small>
  </div>;
}

export function SplitGroup({g,all,busy,onSave}:{g:WaitGroup;all:Statement[];busy:boolean;onSave:(parts:{sid:string;hours:number}[])=>void}){
  const [v,setV]=useState<Record<string,string>>({});
  const sum=h2(g.sids.reduce((a,s)=>a+num(v[s]),0)),left=h2(g.hours-sum);
  const put=(r:Record<string,number>)=>setV(Object.fromEntries(g.sids.map(s=>[s,r[s]?String(r[s]):""])));
  const parts=g.sids.map(sid=>({sid,hours:h2(num(v[sid]))})).filter(p=>p.hours>0);
  const project=(sid:string)=>nameOf(all.find(s=>s.id===sid));
  return <div style={{marginTop:12,paddingTop:12,borderTop:"1px solid var(--sep)"}}>
    <b>{g.worker} · {mdy(g.date)}{g.hours>0?` · ${g.hours} год`:""}</b>
    {g.check.map((t,i)=><div key={i} className="qm2-row-sub" style={{whiteSpace:"normal"}}>{t}</div>)}
    {g.sids.map(sid=><div key={sid} style={{display:"flex",gap:8,alignItems:"center",marginTop:8}}>
      <span style={{flex:1,minWidth:0}}>{project(sid)}</span>
      {g.hours>0&&<input className="qm2-numbox" type="text" inputMode="decimal" placeholder="0" aria-label={`Години: ${project(sid)}`} value={v[sid]||""} disabled={busy} onChange={e=>setV({...v,[sid]:e.target.value})}/>}
      <button className="qm2-secondary" disabled={busy} onClick={()=>g.hours>0?put({[sid]:g.hours}):onSave([{sid,hours:0}])}>{g.hours>0?"Все сюди":"Сюди"}</button>
    </div>)}
    {g.hours>0&&<div style={{display:"flex",gap:8,alignItems:"center",marginTop:10,flexWrap:"wrap"}}>
      <button className="qm2-secondary" disabled={busy} onClick={()=>put(evenly(g.hours,g.sids))}>Порівну</button>
      <span className="qm2-row-sub" style={{flex:1,minWidth:120,color:left===0?"var(--green-text)":"var(--red-text)"}}>{left===0?"Усе розподілено":left>0?`Лишилось ${left} год`:`Забагато на ${-left} год`}</span>
      <button className="qm2-primary" style={{width:"auto",minHeight:44,fontSize:15,borderRadius:12}} disabled={busy||left!==0||!parts.length} onClick={()=>onSave(parts)}>Записати</button>
    </div>}
  </div>;
}

export default function GpsDaySplit({all,active}:{all:Statement[];active:boolean}){
  const [groups,setGroups]=useState<WaitGroup[]>([]);const [busy,setBusy]=useState("");
  const load=useCallback(async()=>{try{const r=await fetch("/api/gps-owner?split=1");if(r.ok)setGroups((await r.json()).groups||[])}catch{/* no connection: shown next time */}},[]);
  useEffect(()=>{if(!active)return;void load();
    const on=()=>{if(document.visibilityState==="visible")void load()};
    document.addEventListener("visibilitychange",on);window.addEventListener("qc-inbox-applied",on);
    return()=>{document.removeEventListener("visibilitychange",on);window.removeEventListener("qc-inbox-applied",on)}},[active,load]);
  async function save(g:WaitGroup,parts:{sid:string;hours:number}[]){
    if(busy)return;setBusy(g.key);
    try{
      const r=await fetch("/api/gps-owner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"split",ids:g.ids,parts})});
      const j=await r.json().catch(()=>({}));
      if(r.ok)window.dispatchEvent(new Event("qc-inbox-new"));
      else await qmAlert(r.status===409?"Години щойно змінилися — перевір ще раз.":"Не збереглося, години далі чекають: "+(j.error||r.status));
    }catch{await qmAlert("Немає зв'язку. Години далі чекають — спробуй ще раз.")}
    finally{await load();setBusy("")}
  }
  if(!groups.length)return null;
  return <><div className="qm2-space"/><div className="qm2-card qm2-pad">
    <b>📍 Розподіли години по проєктах</b>
    <div className="qm2-sub" style={{fontSize:14}}>GPS знає, хто скільки був на адресі, але не в якому приміщенні.</div>
    {groups.map(g=><SplitGroup key={g.key+g.hours} g={g} all={all} busy={busy===g.key} onSave={p=>void save(g,p)}/>)}
  </div></>;
}
