"use client";
import {PAYOUT_METHODS,type Statement,type CrewMember,type WorkEntry,type Payout} from "@/lib/statement";
import {crewSummary,isFresh,currentRate} from "@/lib/statement";
import FoldTitle from "@/components/FoldTitle";
import {useFold} from "@/lib/useFold";
import DateInput from "@/components/DateInput";
import {useState} from "react";
import {Clock,Banknote,CirclePlus,UserPlus,ChevronRight} from "lucide-react";
import {Row,Badge,Avatar,Segmented} from "@/components/qm2/ui";
import {teamLink} from "@/lib/laborPlan";
import RateChange from "@/components/RateChange";

const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const today=()=>new Date().toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"});
const uid=()=>crypto.randomUUID();

// Команда проєкту: я і помічники, години по днях, нараховано / виплачено / винен.
export default function CrewPanel({st,all,onPatch,forceOpen=false,apple=false,team=[]}:{st:Statement;all:Statement[];onPatch:(p:Partial<Statement>)=>void;forceOpen?:boolean;apple?:boolean;/** planning crew from settings (unique ids) */team?:{id:string;name:string;self:boolean;rate:number}[]}){
  const crew=st.crew||[];const log=st.workLog||[];const pay=st.payouts||[];
  const [open,toggle]=useFold("crew",false);
  const [openId,setOpenId]=useState("");const [teamMsg,setTeamMsg]=useState("");const [who,setWho]=useState<string>("all");
  const sm=crewSummary(st);
  // ставка: беремо з інших проєктів, де вже є людина з таким ім'ям
  const knownRate=(name:string)=>{
    const n=name.trim().toLowerCase();if(!n)return 0;
    for(const s of all){for(const c of s.crew||[]){const r=currentRate(c);if(c.name.trim().toLowerCase()===n&&r>0)return r}}
    return 0;
  };
  const knownNames=Array.from(new Set(all.flatMap(s=>(s.crew||[]).map(c=>c.name.trim()).filter(Boolean))));
  const addPerson=(name:string,self=false)=>{
    if(crew.some(c=>c.name.trim().toLowerCase()===name.trim().toLowerCase()))return;
    onPatch({crew:[...crew,{id:uid(),name,rate:self?0:knownRate(name),self}]});
  };
  // a person from the planning crew: linked by its id (teamId), so plan vs fact can match him even when names repeat
  const addFromTeam=(m:{id:string;name:string;self:boolean;rate:number})=>{
    const r=teamLink(crew,m);
    // two or more unlinked people match: never guess — the owner links the right one in that person's card
    if(r.kind==="ambiguous"){setTeamMsg(`Кілька людей з ім'ям «${m.name}». Відкрий потрібну людину і вибери «Бригада».`);return}
    setTeamMsg("");
    if(r.kind==="link")onPatch({crew:crew.map(c=>c.id===r.id?{...c,teamId:m.id}:c)});
    else if(r.kind==="add")onPatch({crew:[...crew,{id:uid(),name:m.name,rate:r.rate,self:m.self,teamId:m.id}]});
  };
  const teamToAdd=team.filter(m=>m.name.trim()&&!crew.some(c=>c.teamId===m.id));
  const setCrew=(id:string,p:Partial<CrewMember>)=>onPatch({crew:crew.map(c=>c.id===id?{...c,...p}:c)});
  const delCrew=(id:string)=>onPatch({crew:crew.filter(c=>c.id!==id)});
  const setLog=(id:string,p:Partial<WorkEntry>)=>onPatch({workLog:log.map(w=>w.id===id?{...w,...p}:w)});
  const setPay=(id:string,p:Partial<Payout>)=>onPatch({payouts:pay.map(x=>x.id===id?{...x,...p}:x)});
  const names=(id:string)=>crew.find(c=>c.id===id)?.name||"?";
  const suggest=knownNames.filter(n=>!crew.some(c=>c.name.trim().toLowerCase()===n.toLowerCase()));
  const usedIds=new Set([...log.map(w=>w.workerId),...pay.map(p=>p.workerId)]);

  const totalH=Math.round(sm.rows.reduce((a,r)=>a+r.hours,0)*10)/10;const owedAll=sm.rows.filter(r=>!r.self).reduce((a,r)=>a+r.owed,0);
  const fresh=log.some(isFresh);
  // ---- Apple theme: same data and handlers, QuoteMaister 2.0 layout (money card, quick actions, compact lists, tap to edit) ----
  if(apple){
    const key=(d:string)=>{const m=String(d||"").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);return m?`${m[3]}-${m[1].padStart(2,"0")}-${m[2].padStart(2,"0")}`:String(d||"")};
    const hoursLog=log.filter(w=>w.amount===undefined&&(who==="all"||w.workerId===who));
    const extras=log.filter(w=>w.amount!==undefined);
    const days=Array.from(new Set(hoursLog.map(w=>w.date))).sort((a,b)=>key(b).localeCompare(key(a)));
    const add=(e:WorkEntry)=>{onPatch({workLog:[...log,e]});setOpenId(e.id)};
    const addHours=()=>{if(!crew.length)return;add({id:uid(),date:today(),workerId:(who!=="all"&&crew.some(c=>c.id===who)?who:crew[0].id),hours:0})};
    const addExtra=()=>{if(!crew.length)return;add({id:uid(),date:today(),workerId:(crew.find(c=>!c.self)||crew[0]).id,hours:0,amount:0})};
    const addPayout=()=>{if(!crew.length)return;const id=uid();onPatch({payouts:[...pay,{id,date:today(),workerId:(crew.find(c=>!c.self)||crew[0]).id,amount:0,method:"Zelle"}]});setOpenId(id)};
    const chev=(on:boolean)=><ChevronRight size={18} className="qm2-chev" style={on?{transform:"rotate(90deg)"}:undefined}/>;
    const whoSel=(v:string,on:(id:string)=>void)=><select value={v} onChange={e=>on(e.target.value)}>{crew.map(c=><option key={c.id} value={c.id}>{c.name||"Без імені"}</option>)}</select>;
    const entry=(w:WorkEntry)=>{const on=openId===w.id;const isX=w.amount!==undefined;return <div key={w.id} data-rid={w.id} className="qmPay">
      <button className="qm2-row noicon" onClick={()=>setOpenId(on?"":w.id)} aria-expanded={on}>
        <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{names(w.workerId)}{isX?<span className="qm2-row-sub"> · {w.date}</span>:null}</span>
          <span className="qm2-row-sub" style={{display:"block",whiteSpace:"normal"}}>{w.note?w.note+" · ":""}{w.by?`записав ${w.by}`:"записав ти"}</span></span>
        {isFresh(w)&&<Badge tone="orange">НОВЕ</Badge>}
        <span className="qm2-row-end">{isX?money(Number(w.amount)||0):`${Number(w.hours)||0} год`}</span>{chev(on)}
      </button>
      {on&&<div className="qmPayForm qmh-legacy">
        <DateInput value={w.date} onChange={v=>setLog(w.id,{date:v})}/>
        {whoSel(w.workerId,id=>setLog(w.id,{workerId:id}))}
        {isX?<input type="number" inputMode="decimal" min="0" step="5" value={w.amount||""} placeholder="$" onChange={e=>setLog(w.id,{amount:Math.max(0,Number(e.target.value)||0)})}/>
          :<input type="number" inputMode="decimal" min="0" step="0.5" value={w.hours||""} placeholder="год" onChange={e=>setLog(w.id,{hours:Math.max(0,Number(e.target.value)||0)})}/>}
        <button className="remove" aria-label="Видалити запис" onClick={()=>onPatch({workLog:log.filter(x=>x.id!==w.id)})}>×</button>
        <input style={{gridColumn:"1 / -1"}} placeholder={isX?"За що доплата (трак, бензин…)":"Що робили (необов'язково)"} value={w.note||""} onChange={e=>setLog(w.id,{note:e.target.value})}/>
      </div>}
    </div>};
    return <div className="qmh">
      <section className="qm2-fin" aria-label="Команда: гроші">
        <div className="qm2-fin-label">Винен помічникам</div>
        <div className="qm2-fin-big" style={sm.helperOwed>0.5?{color:"#FFB340"}:undefined}>{money(sm.helperOwed)}</div>
        <div className="qm2-fin-grid" style={{gridTemplateColumns:"repeat(3,minmax(0,1fr))"}}>
          <div><span className="qm2-fin-label">Години</span><b>{sm.hours}</b></div>
          <div><span className="qm2-fin-label">Зароблено</span><b>{money(sm.cost)}</b></div>
          <div><span className="qm2-fin-label">Виплачено</span><b>{money(sm.paid)}</b></div>
        </div>
      </section>
      {crew.length>0&&<div className="qm2-actions4" style={{gridTemplateColumns:"repeat(3,1fr)"}}>
        <button onClick={addHours}><Clock size={20}/><span>Години</span></button>
        <button onClick={addPayout}><Banknote size={20}/><span>Виплата</span></button>
        <button onClick={addExtra}><CirclePlus size={20}/><span>Доплата</span></button>
      </div>}

      <div className="qm2-caption">Працівники</div>
      <div className="qm2-list">
        {sm.rows.map(r=>{const c=crew.find(x=>x.id===r.id)!;const on=openId===r.id;return <div key={r.id} className="qmPay">
          <button className="qm2-row" onClick={()=>setOpenId(on?"":r.id)} aria-expanded={on}>
            <Avatar name={r.name||"?"}/>
            <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{r.name||"Без імені"}{r.self?" (я)":""}</span>
              <span className="qm2-row-sub" style={{display:"block"}}>{r.rate>0?`$${r.rate}/год · `:""}{r.hours} год</span></span>
            {!r.self&&<span className="qm2-row-end" style={{color:r.owed>0.005?"var(--red-text)":r.owed<-0.005?"#C93400":undefined}}>{Math.abs(r.owed)>0.005?money(r.owed):"сплачено"}</span>}{chev(on)}
          </button>
          {on&&<div className="qmPayForm qmh-legacy">
            <input placeholder={c.self?"Я":"Ім'я помічника"} value={c.name} onChange={e=>setCrew(c.id,{name:e.target.value})}/>
            {team.length>0&&<label style={{gridColumn:"1 / -1",display:"grid",gap:4,fontSize:13,color:"#636366"}}>Бригада (для плану й факту)
              <select value={c.teamId||""} onChange={e=>{const v=e.target.value;if(v&&crew.some(x=>x.id!==c.id&&x.teamId===v))return;setCrew(c.id,{teamId:v||undefined});setTeamMsg("")}}>
                <option value="">— не пов'язано —</option>
                {team.filter(m=>!!m.self===!!c.self).map(m=><option key={m.id} value={m.id} disabled={crew.some(x=>x.id!==c.id&&x.teamId===m.id)}>{m.name||"?"}{m.self?" (я)":m.rate?` · $${m.rate}/год`:""}</option>)}
              </select></label>}
            {/* once hours are recorded, the rate changes from a day on (history kept), never silently for the past */}
            {(log.some(w=>w.workerId===c.id&&Number(w.hours)>0)||(c.rateHistory||[]).length>0)?<RateChange st={st} member={c} onApply={m=>onPatch({crew:crew.map(x=>x.id===m.id?m:x)})}/>
            :<input type="number" inputMode="decimal" min="0" step="0.5" placeholder="$/год" value={c.rate||""} onChange={e=>setCrew(c.id,{rate:Math.max(0,Number(e.target.value)||0)})}/>}
            {!r.self&&<small style={{gridColumn:"1 / -1",color:"#636366",fontSize:14,lineHeight:1.4}}>За роботу {money(r.accrued)}{r.reimb>0?` + за чеки з його картки ${money(r.reimb)}`:""}{r.paid>0?` − виплачено ${money(r.paid)}`:""} = {r.owed<-0.005?"переплачено":"винен"} {money(Math.abs(r.owed))}</small>}
            {usedIds.has(c.id)?<small style={{gridColumn:"1 / -1",color:"#8E8E93",fontSize:13}}>Є записи годин або виплат — спершу видали їх, тоді можна прибрати людину.</small>
              :<button className="remove" style={{gridColumn:"1 / -1",justifySelf:"end"}} aria-label="Прибрати з команди" onClick={()=>delCrew(c.id)}>×</button>}
          </div>}
        </div>})}
        {crew.length===0&&<Row icon={<UserPlus size={18}/>} iconBg="#007AFF" title="Додати себе" onClick={()=>addPerson("Я",true)} chevron={false}/>}
        <Row icon={<UserPlus size={18}/>} iconBg="#34C759" title="Додати людину" onClick={()=>{const id=uid();onPatch({crew:[...crew,{id,name:"",rate:0}]});setOpenId(id)}} chevron={false}/>
        {teamMsg&&<small style={{display:"block",color:"#9A5700",padding:"4px 16px"}}>{teamMsg}</small>}
        {teamToAdd.map(m=><Row key={"t"+m.id} icon={<UserPlus size={18}/>} iconBg="#34C759" title={`З бригади: ${m.name}`} sub={m.self?"це я":m.rate?`$${m.rate}/год`:undefined} onClick={()=>addFromTeam(m)} chevron={false}/>)}
        {suggest.map(n=><Row key={n} icon={<UserPlus size={18}/>} iconBg="#8E8E93" title={`Додати: ${n}`} sub={knownRate(n)?`$${knownRate(n)}/год, як на інших проєктах`:undefined} onClick={()=>addPerson(n)} chevron={false}/>)}
      </div>

      {crew.length>0&&<>
        <div className="qm2-caption">Години</div>
        {crew.length>1&&<><Segmented label="Працівник" wrap value={who} onChange={setWho} options={[{value:"all",label:"Усі"},...crew.map(c=>({value:c.id,label:c.name||"Без імені"}))]}/><div className="qm2-space"/></>}
        {days.length===0&&<div className="qm2-list"><div className="qm2-row noicon"><span className="qm2-row-sub">Годин ще не записано.</span></div></div>}
        {days.map(d=>{const rows=hoursLog.filter(w=>w.date===d);return <div key={d}>
          <div className="qmDay"><span>{d}</span><span>{Math.round(rows.reduce((a,w)=>a+(Number(w.hours)||0),0)*10)/10} год</span></div>
          <div className="qm2-list">{rows.map(entry)}</div>
        </div>})}

        {extras.length>0&&<><div className="qm2-caption">Доплати помічникам</div><div className="qm2-list">{extras.map(entry)}</div></>}

        <div className="qm2-caption">Виплати</div>
        <div className="qm2-list">
          {pay.length===0&&<div className="qm2-row noicon"><span className="qm2-row-sub">Виплат ще не було.</span></div>}
          {pay.map(x=>{const on=openId===x.id;return <div key={x.id} className="qmPay">
            <button className="qm2-row noicon" onClick={()=>setOpenId(on?"":x.id)} aria-expanded={on}>
              <span className="qm2-row-main"><span className="qm2-row-title" style={{display:"block"}}>{names(x.workerId)}</span>
                <span className="qm2-row-sub" style={{display:"block"}}>{x.date} · {x.method||<span style={{color:"#C93400"}}>як виплатив?</span>}</span></span>
              <span className="qm2-row-end">{money(Number(x.amount)||0)}</span>{chev(on)}
            </button>
            {on&&<div className="qmPayForm qmh-legacy">
              <DateInput value={x.date} onChange={v=>setPay(x.id,{date:v})}/>
              {whoSel(x.workerId,id=>setPay(x.id,{workerId:id}))}
              <input type="number" inputMode="decimal" min="0" step="0.01" value={x.amount||""} placeholder="$" onChange={e=>setPay(x.id,{amount:Math.max(0,Number(e.target.value)||0)})}/>
              <button className="remove" aria-label="Видалити виплату" onClick={()=>onPatch({payouts:pay.filter(y=>y.id!==x.id)})}>×</button>
              <select style={{gridColumn:"1 / -1"}} value={x.method||""} onChange={e=>setPay(x.id,{method:e.target.value||undefined})}><option value="">Як виплатив?</option>{PAYOUT_METHODS.map(m=><option key={m} value={m}>{m}</option>)}</select>
            </div>}
          </div>})}
        </div>
      </>}
    </div>;
  }
  return <section className="panel">
    <div className="head"><FoldTitle open={open||fresh||forceOpen} onToggle={toggle} title="👷 Команда й години" summary={`${totalH} год${owedAll>0.5?` · винен помічникам $${Math.round(owedAll)}`:""}`}/></div>
    {(open||fresh||forceOpen)&&<>
    <small className="muted">Записуй години по людях. Помічнику вказуєш ставку $/год, а додаток рахує, скільки він заробив, скільки вже виплачено і скільки ти винен.</small>
    <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:10}}>
      {crew.length===0&&<button className="add" onClick={()=>addPerson("Я",true)}>＋ Я</button>}
      <button className="add" onClick={()=>onPatch({crew:[...crew,{id:uid(),name:"",rate:0}]})}>＋ Людина</button>
      {teamMsg&&<small style={{display:"block",width:"100%",color:"#9A5700"}}>{teamMsg}</small>}
      {teamToAdd.map(m=><button key={"t"+m.id} className="secondary" style={{padding:"8px 12px",fontSize:13}} onClick={()=>addFromTeam(m)}>＋ {m.name} (бригада)</button>)}
      {suggest.map(n=><button key={n} className="secondary" style={{padding:"8px 12px",fontSize:13}} onClick={()=>addPerson(n)}>＋ {n}</button>)}
    </div>

    {crew.map(c=><div key={c.id} style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 100px 42px",gap:8,marginTop:8}}>
      <input placeholder={c.self?"Я":"Ім'я помічника"} value={c.name} onChange={e=>setCrew(c.id,{name:e.target.value})}/>
      {(log.some(w=>w.workerId===c.id&&Number(w.hours)>0)||(c.rateHistory||[]).length>0)?<span style={{alignSelf:"center",fontSize:14}}>${currentRate(c)}/год</span>
      :<input type="number" inputMode="decimal" min="0" step="0.5" placeholder="$/год" value={c.rate||""} onChange={e=>setCrew(c.id,{rate:Math.max(0,Number(e.target.value)||0)})} title={c.self?"Моя ставка (необов'язково). Не вважається витратою":"Ставка помічника, $/год"}/>}
      {(log.some(w=>w.workerId===c.id&&Number(w.hours)>0)||(c.rateHistory||[]).length>0)&&<div style={{gridColumn:"1 / -1"}}><RateChange st={st} member={c} onApply={m=>onPatch({crew:crew.map(x=>x.id===m.id?m:x)})}/></div>}
      <button className="remove" disabled={usedIds.has(c.id)} title={usedIds.has(c.id)?"Є записи — спершу видали їх":"Видалити"} onClick={()=>delCrew(c.id)} style={usedIds.has(c.id)?{opacity:0.4}:undefined}>×</button>
      {team.length>0&&<select style={{gridColumn:"1 / -1"}} aria-label="Бригада (для плану й факту)" value={c.teamId||""} onChange={e=>{const v=e.target.value;if(v&&crew.some(x=>x.id!==c.id&&x.teamId===v))return;setCrew(c.id,{teamId:v||undefined});setTeamMsg("")}}>
        <option value="">Бригада: — не пов'язано —</option>
        {team.filter(m=>!!m.self===!!c.self).map(m=><option key={m.id} value={m.id} disabled={crew.some(x=>x.id!==c.id&&x.teamId===m.id)}>Бригада: {m.name||"?"}{m.self?" (я)":m.rate?` · $${m.rate}/год`:""}</option>)}
      </select>}
    </div>)}

    {crew.length>0&&<>
      <div className="head" style={{marginTop:16}}><h3 style={{margin:0,fontSize:16}}>Години</h3>
        <span style={{display:"flex",gap:6}}>
        <button className="add" onClick={()=>onPatch({workLog:[...log,{id:uid(),date:today(),workerId:(crew.find(c=>!c.self)||crew[0]).id,hours:0,amount:0}]})} title="Фіксована сума помічникові: трак, бензин, премія">＋ Доплата $</button>
        <button className="add" onClick={()=>onPatch({workLog:[...log,{id:uid(),date:today(),workerId:crew[0].id,hours:0}]})}>＋ Години</button></span></div>
      {log.map(w=><div key={w.id} data-rid={w.id} style={{...(isFresh(w)?{background:"#fffaeb",borderRadius:10,padding:6}:{}),display:"grid",gridTemplateColumns:"minmax(0,125px) minmax(0,1fr) 64px 42px",gap:6,marginTop:8}}>
        <DateInput value={w.date} onChange={v=>setLog(w.id,{date:v})}/>
        <select value={w.workerId} onChange={e=>setLog(w.id,{workerId:e.target.value})}>{crew.map(c=><option key={c.id} value={c.id}>{c.name||"Без імені"}</option>)}</select>
        {w.amount!==undefined
          ?<input type="number" inputMode="decimal" min="0" step="5" value={w.amount||""} placeholder="$" title="Фіксована доплата в доларах (не години)" style={{background:"#f0f9ff"}} onChange={e=>setLog(w.id,{amount:Math.max(0,Number(e.target.value)||0)})}/>
          :<input type="number" inputMode="decimal" min="0" step="0.5" value={w.hours||""} placeholder="год" onChange={e=>setLog(w.id,{hours:Math.max(0,Number(e.target.value)||0)})}/>}
        <button className="remove" onClick={()=>onPatch({workLog:log.filter(x=>x.id!==w.id)})}>×</button>
        <input style={{gridColumn:"1/4"}} placeholder={w.amount!==undefined?"За що доплата (трак, бензин…)":"Що робили (необов'язково)"} value={w.note||""} onChange={e=>setLog(w.id,{note:e.target.value})}/>
        <small style={{gridColumn:"1/5",marginTop:-2,color:w.by?"#7a5af8":"#98a2b3",fontWeight:w.by?700:400}}>{w.by?<>👷 записав {w.by}{isFresh(w)&&<b style={{marginLeft:6,background:"#fdb022",color:"#fff",borderRadius:6,padding:"0 5px",fontSize:10}}>НОВЕ</b>}</>:"✍️ записав ти"}</small>
      </div>)}

      <div className="head" style={{marginTop:16}}><h3 style={{margin:0,fontSize:16}}>Виплати помічникам</h3>
        <button className="add" onClick={()=>onPatch({payouts:[...pay,{id:uid(),date:today(),workerId:(crew.find(c=>!c.self)||crew[0]).id,amount:0,method:"Zelle"}]})}>＋ Виплата</button></div>
      {pay.map(x=><div key={x.id} style={{display:"grid",gridTemplateColumns:"minmax(0,125px) minmax(0,1fr) 84px 42px",gap:6,marginTop:8}}>
        <DateInput value={x.date} onChange={v=>setPay(x.id,{date:v})}/>
        <select value={x.workerId} onChange={e=>setPay(x.id,{workerId:e.target.value})}>{crew.map(c=><option key={c.id} value={c.id}>{c.name||"Без імені"}</option>)}</select>
        <input type="number" inputMode="decimal" min="0" step="0.01" value={x.amount||""} placeholder="$" onChange={e=>setPay(x.id,{amount:Math.max(0,Number(e.target.value)||0)})}/>
        <button className="remove" onClick={()=>onPatch({payouts:pay.filter(y=>y.id!==x.id)})}>×</button>
        <div style={{gridColumn:"1/5",display:"flex",gap:6,flexWrap:"wrap",marginTop:-2}}>{PAYOUT_METHODS.map(m=><button key={m} type="button" onClick={()=>setPay(x.id,{method:m})} style={{padding:"4px 10px",borderRadius:999,fontSize:12,fontWeight:700,border:"1px solid "+((x.method||"")===m?"#175cd3":"#d0d5dd"),background:(x.method||"")===m?"#eff8ff":"#fff",color:(x.method||"")===m?"#175cd3":"#667085"}}>{m==="Cash"?"💵 Cash":m==="Check"?"🧾 Check":m==="Zelle"?"⚡ Zelle":m==="Card"?"💳 Card":"Other"}</button>)}{!x.method&&<small style={{color:"#b54708",alignSelf:"center"}}>як виплатив?</small>}</div>
      </div>)}

      <div style={{marginTop:16,background:"#f8fafc",border:"1px solid #e4e7ec",borderRadius:14,padding:"10px 12px"}}>
        <div style={{display:"grid",gridTemplateColumns:"54px repeat(3,minmax(0,1fr))",gap:6,fontSize:11,color:"#667085",paddingBottom:4}}>
          <span style={{textAlign:"right"}}>год</span><span style={{textAlign:"right"}}>зароб.</span><span style={{textAlign:"right"}}>виплач.</span><span style={{textAlign:"right"}}>винен</span></div>
        {sm.rows.map(r=><div key={r.id} style={{display:"grid",gridTemplateColumns:"54px repeat(3,minmax(0,1fr))",gap:6,fontSize:14,padding:"5px 0",borderTop:"1px solid #eaecf0"}}>
          <b style={{gridColumn:"1/-1",overflow:"hidden",textOverflow:"ellipsis"}}>{r.name||"Без імені"}{r.self?" (я)":""}</b>
          <span style={{textAlign:"right"}}>{r.hours}</span>
          <span style={{textAlign:"right"}}>{r.rate>0||r.accrued>0?money(r.accrued):"—"}{r.reimb>0&&<small style={{display:"block",color:"#7a5af8"}}>+ чеки {money(r.reimb)}</small>}</span>
          <span style={{textAlign:"right"}}>{r.self?"—":money(r.paid)}</span>
          <b style={{textAlign:"right",color:r.owed>0.005?"#b42318":r.owed<-0.005?"#b54708":"#067647"}}>{r.self?"—":money(r.owed)}</b>
        </div>)}
        <div style={{display:"grid",gridTemplateColumns:"54px repeat(3,minmax(0,1fr))",gap:6,fontSize:14,padding:"7px 0 0",borderTop:"2px solid #d0d5dd",marginTop:4,fontWeight:800}}>
          <span style={{gridColumn:"1/-1"}}>Разом</span><span style={{textAlign:"right"}}>{sm.hours}</span><span style={{textAlign:"right"}}>{money(sm.cost)}</span><span style={{textAlign:"right"}}>{money(sm.paid)}</span><span style={{textAlign:"right"}}>{money(sm.helperOwed)}</span></div>
        <small className="muted" style={{display:"block",marginTop:4}}>«Разом» по грошах — тільки помічники (без тебе).</small>
        {sm.rows.filter(r=>!r.self&&(r.reimb>0||Math.abs(r.owed)>0.5)).map(r=><div key={"o"+r.id} style={{marginTop:8,padding:"8px 10px",borderRadius:10,background:"#f4f3ff",fontSize:14}}>
          <b>{r.name}:</b> за роботу {money(r.accrued)}{r.reimb>0?<> + 💳 за чеки з його картки {money(r.reimb)}</>:null}{r.paid>0?<> − виплачено {money(r.paid)}</>:null} = <b style={{color:r.owed>0.5?"#b42318":"#067647"}}>винен {money(r.owed)}</b>
        </div>)}
        {sm.rows.some(r=>r.owed<-0.005)&&<small style={{display:"block",marginTop:6,color:"#b54708"}}>Виплачено більше, ніж зароблено (помаранчевий мінус).</small>}
      </div>
    </>}
    </>}
  </section>;
}
