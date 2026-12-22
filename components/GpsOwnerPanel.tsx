"use client";
import {useCallback,useEffect,useMemo,useState} from "react";
import type {Statement} from "@/lib/statement";
import {qmConfirm,qmAlert} from "@/components/qm2/dialog";

// 📍 GPS on a project (owner): the active project at this address, breaks with the helpers' answers (the owner can change
// any), the owner's own trips setting, and closing a shift whose departure came without a position (from a notification).
type Gap={id:string;sid:string;worker:string;from:string;to:string;min:number;answer:string|null;hours:number|null;applied:boolean};
const tm=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
const dt=(iso:string)=>new Date(iso).toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric"});
const n=(s?:string)=>String(s||"").trim().toLowerCase();

/** the latest choice among the projects of one client (one address) */
export function activeOf(sibs:Statement[]):string|null{
  let best:string|null=null,at="";
  for(const s of sibs)for(const x of s.gpsPicks||[])if(x>at){at=x;best=s.id}
  return best;
}

export default function GpsOwnerPanel({st,all,onPatch}:{st:Statement;all:Statement[];onPatch:(p:Partial<Statement>)=>void}){
  const sibs=useMemo(()=>all.filter(s=>(st.clientId?s.clientId===st.clientId:n(s.client)===n(st.client))),[all,st.clientId,st.client]);
  const active=activeOf(sibs);
  const [gaps,setGaps]=useState<Gap[]>([]);const [travel,setTravel]=useState<boolean|null>(null);const [busy,setBusy]=useState("");
  const load=useCallback(async()=>{
    try{const r=await fetch(`/api/gps-owner?sid=${encodeURIComponent(st.id)}`);if(!r.ok)return;const j=await r.json();setGaps(j.gaps||[]);setTravel(j.travel??null)}catch{}
  },[st.id]);
  useEffect(()=>{void load()},[load]);

  // a notification "close the shift?" opened this project
  useEffect(()=>{
    let p:{sid:string;shift:string;at:string}|null=null;
    try{p=JSON.parse(sessionStorage.getItem("qc_gpsclose")||"null")}catch{}
    if(!p||p.sid!==st.id)return;
    try{sessionStorage.removeItem("qc_gpsclose")}catch{}
    void (async()=>{
      if(!(await qmConfirm(`Закрити зміну часом виїзду ${dt(p!.at)} ${tm(p!.at)}? Позиція при виїзді не підтвердилась. Якщо час інший — натисни «Скасувати» і впиши години вручну.`)))return;
      const r=await fetch("/api/gps-owner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"close",shift:p!.shift,at:p!.at})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok)await qmAlert("Не вдалося закрити: "+(j.error||r.status));
      else{await qmAlert(j.already?"Цю зміну вже закрито.":`Зміну закрито: ${j.hours} год. Години з'являться в розрахунку.`);window.dispatchEvent(new Event("qc-inbox-new"))}
    })();
  },[st.id]);

  async function makeActive(){
    if(busy)return;setBusy("active");
    try{
      onPatch({gpsPicks:[...(st.gpsPicks||[]),new Date().toISOString()]});
      const r=await fetch("/api/gps-owner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"resolve",sid:st.id,sids:sibs.map(s=>s.id)})});
      const j=await r.json().catch(()=>({}));
      if(r.ok&&j.moved)window.dispatchEvent(new Event("qc-inbox-new"));
    }finally{setBusy("")}
  }
  async function setAnswer(g:Gap,answer:"count"|"skip"){
    if(busy)return;setBusy(g.id);
    try{
      const r=await fetch("/api/gps-owner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"gap",id:g.id,answer})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok)await qmAlert("Не збереглося: "+(j.error||r.status));
      else if(j.applied)await qmAlert("Ці години вже додано в проєкт — прибери рядок 🛒 у годинах вручну.");
      if(r.ok&&answer==="count")window.dispatchEvent(new Event("qc-inbox-new"));
      await load();
    }finally{setBusy("")}
  }
  async function setTravelOn(on:boolean){
    if(busy)return;setBusy("travel");
    try{const r=await fetch("/api/gps-owner",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"travel",on})});
      if(r.status===409)await qmAlert("Це налаштування ще не ввімкнене в базі (потрібне оновлення бази).");else if(r.ok)setTravel(on)}
    finally{setBusy("")}
  }

  const label=(a:string|null)=>a==="count"?"🛒 по роботі":a==="skip"?"🍽 особисте":"❔ без відповіді";
  return <section className="panel" style={{marginTop:12}}>
    <div className="head"><h2>📍 GPS</h2></div>
    {sibs.length>1&&<div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",margin:"4px 0 10px"}}>
      {active===st.id
        ?<span style={{fontWeight:700,color:"#067647"}}>✓ Активний проєкт для GPS за цією адресою</span>
        :<button type="button" className="secondary" disabled={busy==="active"} onClick={()=>void makeActive()}>📍 Активний проєкт для GPS</button>}
      <small className="muted" style={{flexBasis:"100%"}}>{active&&active!==st.id?`Зараз GPS-години йдуть у «${sibs.find(s=>s.id===active)?.project||sibs.find(s=>s.id===active)?.client||"інший проєкт"}». `:active?"":"Проєкт не вибрано — GPS-години цієї адреси чекають вибору. "}Вибір діє з цієї хвилини; вже записані години не переносяться.</small>
    </div>}
    {travel!==null&&<label style={{display:"flex",gap:8,alignItems:"center",margin:"4px 0 10px",fontSize:14}}>
      <input type="checkbox" checked={travel} disabled={busy==="travel"} onChange={e=>void setTravelOn(e.target.checked)}/>
      Мої поїздки між візитами (магазин) рахувати автоматично
    </label>}
    {gaps.length>0?<div style={{display:"grid",gap:8}}>
      <b style={{fontSize:14}}>⏸ Перерви (14 днів)</b>
      {gaps.map(g=><div key={g.id} style={{border:"1px solid #e4e7ec",borderRadius:12,padding:10,display:"grid",gap:6}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}>
          <span><b>{g.worker||"Помічник"}</b> · {dt(g.from)} {tm(g.from)}–{tm(g.to)} ({g.min} хв)</span>
          <span style={{color:g.answer==="count"?"#067647":g.answer==="skip"?"#475467":"#b54708"}}>{label(g.answer)}{g.hours?` · +${g.hours} год`:""}</span>
        </div>
        <div style={{display:"flex",gap:6}}>
          <button type="button" className={g.answer==="count"?"primary":"secondary"} disabled={busy===g.id||g.answer==="count"} onClick={()=>void setAnswer(g,"count")} style={{padding:"6px 10px",fontSize:13}}>Рахувати</button>
          <button type="button" className={g.answer==="skip"?"primary":"secondary"} disabled={busy===g.id||g.answer==="skip"} onClick={()=>void setAnswer(g,"skip")} style={{padding:"6px 10px",fontSize:13}}>Не рахувати</button>
        </div>
      </div>)}
    </div>:<small className="muted">Перерв за 14 днів немає.</small>}
  </section>;
}
