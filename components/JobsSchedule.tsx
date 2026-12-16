"use client";
import {qmConfirm} from "@/components/qm2/dialog";
import {useEffect,useMemo,useRef,useState} from "react";
import type {User} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase";
import type {Statement} from "@/lib/statement";
import {normDate} from "@/lib/receiptBatch";
import {merge3} from "@/lib/merge3";
import {ChevronLeft,ChevronRight,Plus} from "lucide-react";
import {Segmented,Badge} from "@/components/qm2/ui";

// 📅 Графік робіт: заплановані роботи (клієнт, з якого дня, скільки робочих днів) + де вже працював (години) + вільні дні.
export type Job={id:string;client:string;title:string;start:string;days:number;sat:boolean;sid?:string;
  /** хто робить: «Я» (за замовчуванням) або помічник — роботи помічника не займають мої дні */ worker?:string;
  /** час (необов'язково): «18:00», «ввечері» */ time?:string;
  /** завдаток, якого чекаємо перед початком */ depAmount?:number;depDue?:string;depGot?:boolean};
const isMe=(w?:string)=>!w||/^\s*(я|me)\s*$/i.test(w);
const pad=(n:number)=>String(n).padStart(2,"0");
const iso=(d:Date)=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parse=(s:string)=>{const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d)};
const COLORS=["#2563eb","#d92d20","#079455","#b54708","#7a5af8","#0e9384","#c11574","#475467"];
/** робочі дні роботи: без неділь (і без субот, якщо sat=false) */
export function jobDays(j:Job):string[]{
  const out:string[]=[];const d=parse(j.start);let guard=0;
  while(out.length<Math.max(1,j.days)&&guard++<200){const w=d.getDay();if(w!==0&&(j.sat||w!==6))out.push(iso(d));d.setDate(d.getDate()+1)}
  return out;
}

export default function JobsSchedule({user,list,onClose,apple=false}:{user:User|null;list:Statement[];onClose:()=>void;apple?:boolean}){
  // Apple layout only: who is shown, the selected day, the opened card
  const [who,setWho]=useState<"all"|"me"|"crew">("all");
  const [day,setDay]=useState<string|null>(null);
  const [openJob,setOpenJob]=useState<string|null>(null);
  const [jobs,setJobs]=useState<Job[]>([]);
  const jobsNow=useRef(jobs);jobsNow.current=jobs; // after an in-app question, save from the current list
  const [month,setMonth]=useState(()=>{const d=new Date();return new Date(d.getFullYear(),d.getMonth(),1)});
  const [edit,setEdit]=useState<Job|null>(null);
  const [msg,setMsg]=useState("");
  const base=useRef<Job[]>([]); // графік, яким він був в акаунті, коли я його востаннє бачив
  useEffect(()=>{
    if(!user)return;
    supabase.from("user_settings").select("schedule").eq("user_id",user.id).maybeSingle().then(({data}:{data:any})=>{const j=Array.isArray(data?.schedule)?data.schedule:[];base.current=j;setJobs(j)});
  },[user]);
  // повернувся в програму — підтягнути свіжий графік (якщо зараз нічого не редагую)
  useEffect(()=>{if(!user)return;const f=()=>{if(edit)return;supabase.from("user_settings").select("schedule").eq("user_id",user.id).maybeSingle().then(({data}:{data:any})=>{if(Array.isArray(data?.schedule)){base.current=data.schedule;setJobs(data.schedule)}})};window.addEventListener("qc-sync",f);return()=>window.removeEventListener("qc-sync",f)},[user,edit]);
  async function save(next:Job[]){
    setJobs(next);
    if(!user)return;
    // compare-and-swap: читаємо графік і його версію (schedule_rev), зливаємо по роботах і записуємо,
    // лише якщо версія не змінилась; інакше — ще раз від свіжої версії (до 3 разів)
    let error:any=null;let merged=next;let saved=false;
    for(let attempt=0;attempt<3&&!saved;attempt++){
      const {data:fresh,error:fe}=await supabase.from("user_settings").select("schedule,schedule_rev").eq("user_id",user.id).maybeSingle() as {data:any;error:any};
      if(fe){error=fe;break}
      if(!fresh){
        const r=await supabase.from("user_settings").insert({user_id:user.id,schedule:next,updated_at:new Date().toISOString()});
        if(r.error&&r.error.code==="23505")continue;error=r.error;saved=!r.error;break;
      }
      const cloud:Job[]=Array.isArray(fresh.schedule)?fresh.schedule:[];
      merged=merge3(base.current,next,cloud);
      const r=await supabase.from("user_settings").update({schedule:merged,updated_at:new Date().toISOString()}).eq("user_id",user.id).eq("schedule_rev",fresh.schedule_rev).select("schedule_rev");
      if(r.error){error=r.error;break}
      if(r.data&&r.data.length){saved=true;base.current=merged} // інакше: base лишається тим, від якого ми редагували
    }
    if(!saved&&!error)error={message:"Графік щойно змінили на іншому пристрої — онови й перевір."};
    if(JSON.stringify(merged)!==JSON.stringify(next))setJobs(merged);
    if(!error)window.dispatchEvent(new Event("qc-schedule-changed"));
    setMsg(error?"Не вдалося зберегти: "+error.message:"");
  }
  const colorOf=(c:string)=>{let h=0;for(const ch of c)h=(h*31+ch.charCodeAt(0))>>>0;return COLORS[h%COLORS.length]};
  // заплановано по днях
  const planned=useMemo(()=>{const m=new Map<string,Job[]>();for(const j of jobs)for(const d of jobDays(j))(m.get(d)||m.set(d,[]).get(d)!).push(j);return m},[jobs]);
  const mine=useMemo(()=>{const m=new Set<string>();for(const j of jobs)if(isMe(j.worker))for(const d of jobDays(j))m.add(d);return m},[jobs]);
  // де вже працював (облік годин в Оплатах)
  const worked=useMemo(()=>{const m=new Map<string,{client:string;hours:number}[]>();
    for(const s of list){if(s.own)continue;for(const w of s.workLog||[]){const d=normDate(w.date);if(!d)continue;const a=m.get(d)||[];const x=a.find(y=>y.client===s.client);if(x)x.hours+=Number(w.hours)||0;else a.push({client:s.client,hours:Number(w.hours)||0});m.set(d,a)}}
    return m},[list]);
  // Apple layout: the same hours, limited to the chosen people (me = the crew member marked as self)
  const workedShown=useMemo(()=>{if(who==="all")return worked;const m=new Map<string,{client:string;hours:number}[]>();
    for(const s of list){if(s.own)continue;const self=new Set((s.crew||[]).filter(c=>c.self).map(c=>c.id));
      for(const w of s.workLog||[]){if((who==="me")!==self.has(w.workerId))continue;const d=normDate(w.date);if(!d)continue;const a=m.get(d)||[];const x=a.find(y=>y.client===s.client);if(x)x.hours+=Number(w.hours)||0;else a.push({client:s.client,hours:Number(w.hours)||0});m.set(d,a)}}
    return m},[list,who,worked]);
  const todayIso=iso(new Date());
  const nextFree=useMemo(()=>{const d=new Date();for(let i=0;i<120;i++){const k=iso(d);if(d.getDay()!==0&&d.getDay()!==6&&!mine.has(k)&&k>=todayIso)return d;d.setDate(d.getDate()+1)}return null},[mine,todayIso]);
  const upcoming=jobs.filter(j=>{const ds=jobDays(j);return ds[ds.length-1]>=todayIso}).sort((a,b)=>a.start.localeCompare(b.start));
  // сітка місяця
  const first=new Date(month);const lead=(first.getDay()+6)%7;const dim=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const cells:(string|null)[]=[...Array(lead).fill(null),...Array.from({length:dim},(_,i)=>iso(new Date(month.getFullYear(),month.getMonth(),i+1)))];
  const clients=Array.from(new Set(list.filter(s=>!s.own).map(s=>s.client).filter(Boolean)));
  const workers=Array.from(new Set(["Я","Андрій",...list.flatMap(s=>(s.crew||[]).filter(c=>!c.self).map(c=>c.name.trim())).filter(Boolean),...jobs.map(j=>j.worker||"").filter(Boolean)]));
  const fmt=(s:string)=>parse(s).toLocaleDateString("uk-UA",{weekday:"short",day:"numeric",month:"short"});
  const formEl=edit&&<div className={apple?"qmSchedForm":undefined} style={apple?{display:"grid",gap:8}:{marginTop:10,padding:12,borderRadius:12,border:"2px solid #2563eb",display:"grid",gap:8}}>
      <label>Клієнт<input list="qc-sched-clients" value={edit.client} onChange={e=>setEdit({...edit,client:e.target.value})} placeholder="Ім'я клієнта"/></label>
      <datalist id="qc-sched-clients">{clients.map(c=><option key={c} value={c}/>)}</datalist>
      <label>Хто робить<input list="qc-sched-workers" value={edit.worker||"Я"} onChange={e=>setEdit({...edit,worker:e.target.value})} placeholder="Я"/></label>
      <datalist id="qc-sched-workers">{workers.map(w=><option key={w} value={w}/>)}</datalist>
      <label>Що робимо<input value={edit.title} onChange={e=>setEdit({...edit,title:e.target.value})} placeholder="Ванна, плитка на кухні…"/></label>
      <div style={{display:"grid",gridTemplateColumns:"1fr 110px",gap:8}}>
        <label>З якого дня<input type="date" value={edit.start} onChange={e=>setEdit({...edit,start:e.target.value})}/></label>
        <label>Робочих днів<input type="number" inputMode="decimal" min={1} max={60} value={edit.days} onChange={e=>setEdit({...edit,days:Math.max(1,Number(e.target.value)||1)})}/></label>
      </div>
      <label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" style={{width:"auto"}} checked={edit.sat} onChange={e=>setEdit({...edit,sat:e.target.checked})}/>працюю і в суботу</label>
      <label>Час (необов'язково)<input value={edit.time||""} onChange={e=>setEdit({...edit,time:e.target.value})} placeholder="18:00 або «ввечері»"/></label>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
        <label>Завдаток, $<input type="number" inputMode="decimal" min={0} value={edit.depAmount||""} onChange={e=>setEdit({...edit,depAmount:Number(e.target.value)||0})} placeholder="0"/></label>
        <label>Чекаємо до<input type="date" value={edit.depDue||""} onChange={e=>setEdit({...edit,depDue:e.target.value})}/></label>
      </div>
      {(edit.depAmount||0)>0&&<label style={{display:"flex",gap:8,alignItems:"center"}}><input type="checkbox" style={{width:"auto"}} checked={!!edit.depGot} onChange={e=>setEdit({...edit,depGot:e.target.checked})}/>завдаток отримано</label>}
      {edit.start&&<small className="muted">До {fmt(jobDays(edit)[jobDays(edit).length-1])} включно (неділі не рахуються)</small>}
      <div className="actions">
        <button className="primary" disabled={!edit.client.trim()||!edit.start} onClick={()=>{const j={...edit,client:edit.client.trim(),time:(edit.time||"").trim()||undefined,depAmount:edit.depAmount||undefined,depDue:edit.depAmount?edit.depDue||undefined:undefined,depGot:edit.depAmount?!!edit.depGot:undefined,worker:isMe(edit.worker)?undefined:edit.worker!.trim(),sid:list.find(s=>s.client.trim().toLowerCase()===edit.client.trim().toLowerCase())?.id};void save(jobs.some(x=>x.id===j.id)?jobs.map(x=>x.id===j.id?j:x):[...jobs,j]);setEdit(null)}}>Зберегти</button>
        {jobs.some(x=>x.id===edit.id)&&<button className="secondary" style={{color:"#b42318"}} onClick={async ()=>{if(await qmConfirm("Видалити цю роботу з графіка?")){void save(jobsNow.current.filter(x=>x.id!==edit.id));setEdit(null)}}}>Видалити</button>}
        <button className="secondary" onClick={()=>setEdit(null)}>Скасувати</button>
      </div>
    </div>;
  if(apple){
    const show=(j:Job)=>who==="all"||(who==="me")===isMe(j.worker);
    const dm=(x:string)=>parse(x).toLocaleDateString("uk-UA",{day:"numeric",month:"short"});
    const range=(ds:string[])=>{const a=ds[0],b=ds[ds.length-1];if(a===b)return dm(a);return a.slice(0,7)===b.slice(0,7)?`${Number(a.slice(8))}–${dm(b)}`:`${dm(a)} – ${dm(b)}`};
    const isFree=(d:string)=>{const wd=parse(d).getDay();return !mine.has(d)&&wd!==0&&wd!==6&&d>=todayIso};
    const newJob=(start:string)=>{setEdit({id:crypto.randomUUID(),client:"",title:"",start,days:3,sat:false});try{document.querySelector(".shell.app>main")?.scrollTo(0,0)}catch{}};
    const openEdit=(j:Job)=>{setEdit(j);try{document.querySelector(".shell.app>main")?.scrollTo(0,0)}catch{}};
    const dayJobs=day?(planned.get(day)||[]).filter(show):[];const dayWorked=day?workedShown.get(day)||[]:[];
    const up=upcoming.filter(show);
    const jobRow=(j:Job,scope:string)=>{const ds=jobDays(j);const k=scope+j.id;const open=openJob===k;return <div key={j.id} className="qmSchedJob">
      <button className="qm2-row noicon" aria-expanded={open} onClick={()=>setOpenJob(open?null:k)}>
        <span className="qmSchedDot" style={{background:colorOf(j.client)}}/>
        <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{j.client}</span>
          <span className="qm2-row-sub" style={{display:"block"}}>{isMe(j.worker)?"Я":j.worker} · {range(ds)}{j.time?` · ${j.time}`:""}</span></span>
        <span className="qm2-row-end" style={{whiteSpace:"nowrap"}}>{ds.length} дн.</span>
        <ChevronRight size={18} className="qm2-chev" style={{transform:open?"rotate(90deg)":undefined}}/>
      </button>
      {open&&<div className="qmSchedMore">
        <p>{j.title||"Робота без опису"}</p>
        <p className="qm2-sub">{fmt(ds[0])} — {fmt(ds[ds.length-1])}{j.sat?" · із суботами":""}</p>
        {(j.depAmount||0)>0&&<p><Badge tone={j.depGot?"green":"orange"}>{j.depGot?"Завдаток отримано":`Чекаємо завдаток $${j.depAmount}${j.depDue?` до ${dm(j.depDue)}`:""}`}</Badge></p>}
        <button className="qm2-ghost" onClick={()=>openEdit(j)}>Редагувати</button>
      </div>}
    </div>};
    return <>
      <div className="screenbar noPrint"><button onClick={onClose}>← Список</button><b>Графік робіт</b><button aria-label="Додати роботу" onClick={()=>newJob(nextFree?iso(nextFree):todayIso)}><Plus size={22}/></button></div>
      <div className="qmh"><div className="qmSched">
        {edit&&<div className="qm2-card qmh-legacy qmSchedEdit">{formEl}</div>}
        {msg&&<p className="qm2-sub" style={{color:"#C93400",margin:"0 0 10px"}}>{msg}</p>}
        <Segmented label="Кого показувати" value={who} onChange={setWho} options={[{value:"all",label:"Усі"},{value:"me",label:"Я"},{value:"crew",label:"Працівники"}]}/>
        {nextFree&&who!=="crew"&&<p className="qm2-sub qmSchedFree"><span className="qmSchedDot" style={{background:"var(--green)"}}/>Найближчий вільний день: {fmt(iso(nextFree))}</p>}
        <div className="qm2-card qmSchedCal">
          <div className="qmSchedNav">
            <button aria-label="Попередній місяць" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft size={22}/></button>
            <b>{month.toLocaleDateString("uk-UA",{month:"long"}).replace(/^./,c=>c.toUpperCase())} {month.getFullYear()}</b>
            <button aria-label="Наступний місяць" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight size={22}/></button>
          </div>
          <div className="qmSchedGrid">
            {["Пн","Вт","Ср","Чт","Пт","Сб","Нд"].map(d=><div key={d} className="qmSchedWd">{d}</div>)}
            {cells.map((d,i)=>{if(!d)return <div key={i}/>;
              const p=(planned.get(d)||[]).filter(show);const w=workedShown.get(d)||[];const free=who!=="crew"&&isFree(d);
              return <button key={d} className={"qmSchedCell"+(d===todayIso?" today":"")+(d===day?" sel":"")+(parse(d).getDay()===0?" off":"")} aria-pressed={d===day} onClick={()=>setDay(d===day?null:d)}>
                <span className="n">{Number(d.slice(8))}</span>
                <span className="dots">
                  {p.slice(0,3).map(j=><i key={j.id} style={isMe(j.worker)?{background:colorOf(j.client)}:{background:"transparent",boxShadow:`inset 0 0 0 1.5px ${colorOf(j.client)}`}}/>)}
                  {!p.length&&w.length>0&&<i style={{background:"var(--text-3)"}}/>}
                  {!p.length&&!w.length&&free&&<i style={{background:"var(--green)",opacity:.55}}/>}
                </span>
              </button>})}
          </div>
          <div className="qmSchedLegend"><span><i style={{background:"var(--accent-text)"}}/>моя робота</span><span><i style={{boxShadow:"inset 0 0 0 1.5px var(--accent-text)"}}/>працівник</span><span><i style={{background:"var(--text-3)"}}/>відпрацьовано</span><span><i style={{background:"var(--green)",opacity:.55}}/>вільний</span></div>
        </div>
        {day&&<>
          <h2 className="qm2-h2">{fmt(day)}<button onClick={()=>newJob(day)}>Додати</button></h2>
          <div className="qm2-list">
            {dayJobs.map(j=>jobRow(j,"d"))}
            {dayWorked.map(x=><div key={x.client} className="qm2-row noicon"><span className="qmSchedDot" style={{background:"var(--text-3)"}}/><span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{x.client}</span><span className="qm2-row-sub" style={{display:"block"}}>Відпрацьовано</span></span><span className="qm2-row-end">{x.hours} год</span></div>)}
            {!dayJobs.length&&!dayWorked.length&&<div className="qm2-row noicon"><span className="qm2-row-main"><span className="qm2-row-sub" style={{display:"block"}}>{who!=="crew"&&isFree(day)?"Нічого не заплановано — я вільний.":"Нічого не заплановано."}</span></span></div>}
          </div>
        </>}
        <h2 className="qm2-h2">Попереду</h2>
        {!up.length?<p className="qm2-sub">Ще нічого не заплановано. Натисни «+» угорі, щоб додати роботу.</p>:<div className="qm2-list">{up.map(j=>jobRow(j,"u"))}</div>}
      </div></div>
    </>;
  }
  return <>
    <div className="screenbar noPrint"><button onClick={onClose}>← Список</button><b>📅 Графік робіт</b><button onClick={()=>setEdit({id:crypto.randomUUID(),client:"",title:"",start:nextFree?iso(nextFree):todayIso,days:3,sat:false})}>＋ Робота</button></div>
    <section className="panel">
    {nextFree&&<div style={{padding:10,borderRadius:12,background:"#ecfdf3",color:"#067647",fontWeight:700}}>Я найближче вільний: {fmt(iso(nextFree))}</div>}
    {formEl}
    <div style={{display:"flex",alignItems:"center",gap:8,marginTop:12}}>
      <button className="secondary" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}>‹</button>
      <b style={{flex:1,textAlign:"center"}}>{month.toLocaleDateString("uk-UA",{month:"long",year:"numeric"})}</b>
      <button className="secondary" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}>›</button>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(7,1fr)",gap:4,marginTop:8,fontSize:11}}>
      {["Пн","Вт","Ср","Чт","Пт","Сб","Нд"].map(d=><div key={d} style={{textAlign:"center",color:"#667085"}}>{d}</div>)}
      {cells.map((d,i)=>{if(!d)return <div key={i}/>;
        const p=planned.get(d)||[];const w=worked.get(d)||[];const wd=parse(d).getDay();const free=!mine.has(d)&&wd!==0&&wd!==6&&d>=todayIso;
        return <div key={d} style={{minHeight:58,padding:3,borderRadius:8,border:d===todayIso?"2px solid #2563eb":"1px solid #e4e7ec",background:free?"#f6fef9":wd===0?"#f9fafb":"#fff",overflow:"hidden"}}>
          <div style={{fontWeight:700}}>{Number(d.slice(8))}</div>
          {p.map(j=>{const me=isMe(j.worker);return <button key={j.id} onClick={()=>setEdit(j)} title={me?"":`робить ${j.worker}`} style={{all:"unset",display:"block",cursor:"pointer",background:me?colorOf(j.client):"#fff",color:me?"#fff":colorOf(j.client),border:me?undefined:`1px dashed ${colorOf(j.client)}`,borderRadius:4,padding:"0 3px",marginTop:2,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",maxWidth:"100%"}}>{me?"":"👷"}{j.client}</button>})}
          {!p.length&&w.map(x=><div key={x.client} style={{color:"#475467",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{x.client} {x.hours}г</div>)}
          {free&&<div style={{color:"#079455"}}>я вільний</div>}
        </div>})}
    </div>
    <h3 style={{marginTop:16}}>Попереду</h3>
    {!upcoming.length&&<p className="muted">Ще нічого не заплановано. «＋ Робота» — клієнт, з якого дня, скільки днів.</p>}
    {upcoming.map(j=>{const ds=jobDays(j);return <button key={j.id} className="estimate" onClick={()=>setEdit(j)} style={{borderLeft:`6px solid ${colorOf(j.client)}`}}>
      <span><b>{j.client}</b><small>{isMe(j.worker)?"":`👷 ${j.worker} · `}{j.title||"Робота"} · {ds.length} дн.{j.time?` · ${j.time}`:""}</small>{(j.depAmount||0)>0&&<small style={{display:"block",color:j.depGot?"#067647":"#b54708"}}>{j.depGot?"✓ завдаток отримано":`⏳ завдаток $${j.depAmount}${j.depDue?` до ${fmt(j.depDue)}`:""}`}</small>}</span>
      <span style={{textAlign:"right"}}><small>{fmt(ds[0])}</small><small className="muted">до {fmt(ds[ds.length-1])}</small></span>
    </button>})}
    {msg&&<p className="muted">{msg}</p>}
  </section></>;
}
