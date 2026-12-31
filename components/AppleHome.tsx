"use client";
import {freshRows} from "@/components/HelperFresh";
import {Row} from "@/components/qm2/ui";
import FindPurchase from "@/components/FindPurchase";
import {useEffect,useMemo,useRef,useState} from "react";
import type {User} from "@supabase/supabase-js";
import {supabase} from "@/lib/supabase";
import {statementTotals,statementStatus,OWN_ID,type Statement} from "@/lib/statement";
import MonthEarnings,{workEarnings} from "@/components/MonthEarnings";
import {useScheduleJobs,upcomingStart,todayISO,nextFreeDay} from "@/lib/scheduleStarts";
import {scheduleStatus} from "@/components/PaymentSchedule";
import {ownerFirst,companyName,cardList} from "@/lib/company";
import {findClient,type Client} from "@/lib/clients";
import CrewOwed,{crewOwedAll} from "@/components/CrewOwed";
import {deviceStore,recordPayout,type PayPart,type PayoutDb,type PayoutStore} from "@/lib/payoutSave";
import {Bell,CircleUserRound,Plus,Receipt,Clock,DollarSign,CalendarPlus,Navigation,Phone,MessageCircle,ChevronRight,UserRoundCheck,FileClock,BellRing,AlertTriangle,Wallet,HardHat,TrendingUp,FilePen,Camera} from "lucide-react";

// 🍏 Home (Apple style v2): finance card, one primary button, 4 quick tiles, today, needs attention, projects.
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(n||0);
type Job={client?:string;title?:string;start?:string;days?:number;sid?:string;address?:string;sat?:boolean;auto?:boolean;time?:string;worker?:string;depAmount?:number;depDue?:string;depGot?:boolean};
type PTab="over"|"rec"|"pay"|"crew"|"photo";
const Chevron=()=><svg width="8" height="14" viewBox="0 0 8 14" fill="none" aria-hidden><path d="M1 1l6 6-6 6" stroke="#c7c7cc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>;

/** the account's projects: a fresh read and the compare-and-swap save */
const payoutDb=(userId:string):PayoutDb=>({
  async read(){try{const {data,error}=await supabase.from("user_statements").select("statements").eq("user_id",userId).maybeSingle();return !error&&Array.isArray(data?.statements)?data.statements as Statement[]:null}catch{return null}},
  async cas(changed){try{const {data,error}=await supabase.rpc("save_statements_cas",{p_changed:changed,p_deleted:[]});
    return error?{error:error.message}:data&&typeof data==="object"?{conflicts:(data.conflicts||[]) as string[],revs:(data.revs||{}) as Record<string,number>}:{error:"no answer"}}catch(e){return {error:e instanceof Error?e.message:"no answer"}}},
});

export default function AppleHome({user,statements,clients=[],draftLabel,inbox,onNew,onContinue,onOpenProject,onGo,onMore,onSiteSlot,topExtra,awaitingSlot,dueSlot,onStatements}:{
  onMore?:()=>void;/** «?» help and the new-version button */topExtra?:React.ReactNode;/** «На об'єкті» (OnSiteCard) — під фінансовою карткою, як у демо */onSiteSlot?:React.ReactNode;
  awaitingSlot?:React.ReactNode;/** «Пора нагадати» з кнопками SMS (PaymentsDue) — всередині плитки «Клієнти винні» */dueSlot?:React.ReactNode;onStatements?:(next:Statement[])=>void;
  user:User|null;statements:Statement[];clients?:Client[];draftLabel:string;inbox:{total:number;text:string;detail?:{text:string;sid:string;id:string;tab:"crew"|"rec"|"photo"}[]};
  onNew:()=>void;onContinue:()=>void;onOpenProject:(id:string,tab?:PTab,flash?:string)=>void;onGo:(s:"pay"|"saved"|"clients"|"cal")=>void}){
  const jobs=useScheduleJobs(user) as Job[];
  const [awaiting,setAwaiting]=useState<{n:number;sum:number;viewed:number}>({n:0,sum:0,viewed:0});
  useEffect(()=>{if(!user)return;
    const since=new Date(Date.now()-60*864e5).toISOString();
    supabase.from("shared_quotes").select("status,viewed_at,data").eq("user_id",user.id).in("status",["sent","viewed"]).gte("created_at",since).limit(200)
      .then(({data}:{data:any[]|null})=>{const q=(data||[]).filter(r=>!r.data?.kind);setAwaiting({n:q.length,sum:q.reduce((a,r)=>a+(Number(r.data?.total??r.data?.totals?.total)||0),0),viewed:q.filter(r=>r.viewed_at).length})});
  },[user]);
  const v=useMemo(()=>{
    const list=statements.filter(s=>!s.own);
    const rows=list.map(s=>{const t=statementTotals(s);const st=statementStatus(s,upcomingStart(s,jobs as any,list));return {s,t,st}});
    const active=rows.filter(r=>r.st==="active"||r.st==="waiting").sort((a,b)=>b.t.balance-a.t.balance);
    // ще не початі (у графіку на майбутнє, або нічого не зроблено й не заплачено) — це не борг, а майбутній контракт
    const notStarted=(r:typeof rows[number])=>r.st==="planned"||((!r.s.status||r.st==="approval")&&r.t.paid<0.005&&r.t.receipts<0.005&&!(r.s.workLog||[]).length);
    const future=rows.filter(r=>r.t.balance>0.5&&notStarted(r)).sort((a,b)=>b.t.total-a.t.total);
    const owed=rows.filter(r=>!notStarted(r)).reduce((a,r)=>a+Math.max(0,r.t.balance),0);
    const ym=new Date().toISOString().slice(0,7);
    const received=list.reduce((a,s)=>a+s.payments.filter(p=>{const m=String(p.date).match(/^(\d{2})\/\d{2}\/(\d{4})/);return m?`${m[2]}-${m[1]}`===ym:String(p.date).slice(0,7)===ym}).reduce((x,p)=>x+(Number(p.amount)||0),0),0);
    const inMonth=(d:any)=>{const m=String(d).match(/^(\d{2})\/\d{2}\/(\d{4})/);return m?`${m[2]}-${m[1]}`===ym:String(d).slice(0,7)===ym};
    const recvList=list.flatMap(s=>s.payments.filter(p=>inMonth(p.date)).map(p=>({id:p.id,sid:s.id,client:s.client||"Без імені",project:s.project||"",date:String(p.date),method:(p as any).method||"",amount:Number(p.amount)||0}))).sort((a,b)=>b.date.localeCompare(a.date));
    const owedList=rows.filter(r=>r.t.balance>0.5&&!notStarted(r)).sort((a,b)=>b.t.balance-a.t.balance);
    const helpers=crewOwedAll(list);const helpOwed=helpers.reduce((a,r)=>a+Math.max(0,r.owed),0);
    const biz=cardList();
    const warns:{id:string;sid:string;tab:PTab;text:string;sub:string}[]=[];
    for(const {s,t} of rows){const nm=`${s.client||"Без імені"}${s.project?` — ${s.project}`:""}`;
      const unk=s.receipts.filter(r=>r.paidBy===""||(r.paidBy===undefined&&!!r.card&&!biz.includes(r.card)));
      if(unk.length)warns.push({id:"u"+s.id,sid:s.id,tab:"rec",text:`Чек без платника · ${unk.length}`,sub:`${nm} — познач, хто платив (${money(unk.reduce((a,r)=>a+(Number(r.amount)||0),0))})`});
      if(t.matOver>0.5)warns.push({id:"m"+s.id,sid:s.id,tab:"rec",text:`Матеріали понад естімейт на ${money(t.matOver)}`,sub:`${nm} — чеки ${money(t.receipts)} при плані ${money(t.matPlan)}`});
    }
    // ⏳ депозити (оренда траку, тара), що ще не повернулись — нагадати через 3 дні
    for(const s of list)for(const r of (s.receipts||[]).filter(x=>x.kind==="deposit"&&!x.back)){
      const m=String(r.date).match(/^(\d{2})\/(\d{2})\/(\d{4})/);const d=m?new Date(`${m[3]}-${m[1]}-${m[2]}T12:00:00`):new Date(String(r.date));
      if(!isNaN(d.getTime())&&Date.now()-d.getTime()>3*864e5)warns.push({id:"d"+r.id,sid:s.id,tab:"rec",text:`Депозит ${money(Number(r.amount)||0)} ще не повернувся`,sub:`${s.own?"Мої витрати":`${s.client||"Без імені"}${s.project?` — ${s.project}`:""}`} — ${r.store||"магазин"}, ${r.date}. Перевір банк і познач «✓ Гроші повернулись»`});
    }
    const rest=rows.filter(r=>!active.includes(r));
    // 💵 «До сплати зараз»: закінчені роботи з залишком + етапи оплати, в яких уже настав строк
    const tdy=todayISO();const dueNow:{id:string;sid:string;client:string;what:string;amount:number}[]=[];
    for(const {s,t,st} of rows){if(t.balance<=0.5)continue;
      if(st==="waiting"){dueNow.push({id:"w"+s.id,sid:s.id,client:s.client||"Без імені",what:`${s.project||"Проєкт"} — роботу закінчено`,amount:t.balance});continue}
      for(const step of scheduleStatus(s)){const due=String(step.due||"");const m=due.match(/^(\d{2})\/(\d{2})\/(\d{4})/);const d=m?`${m[3]}-${m[1]}-${m[2]}`:due.slice(0,10);
        if(!step.done&&d&&d<=tdy)dueNow.push({id:"s"+s.id+step.id,sid:s.id,client:s.client||"Без імені",what:`${step.label||"Етап оплати"} · строк ${d.slice(8)}.${d.slice(5,7)}`,amount:Math.max(0,(Number(step.amount)||0)-step.got)})}
    }
    const dueSum=dueNow.reduce((a,x)=>a+x.amount,0);
    return {future,active,rest,dueNow,dueSum,owed,received,recvList,owedList,helpers,helpOwed,warns};
  },[statements,jobs]);
  const [open,setOpen]=useState<""|"owed"|"recv"|"earn"|"help"|"await"|"due">("");
  const free=useMemo(()=>nextFreeDay(jobs as any),[jobs]);
  const deposits=(jobs||[]).filter(j=>(j.depAmount||0)>0&&!j.depGot).sort((a,b)=>String(a.depDue||"9").localeCompare(String(b.depDue||"9")));
  // 💵 одна виплата помічнику → сама розкидається по проєктах; запис поверх свіжої версії і рівно один раз (lib/payoutSave.ts)
  const paying=useRef(false);const payStore=useRef<{uid:string;store:PayoutStore}|null>(null);
  async function payHelper(parts:PayPart[],helper:string,amount:number,op:string){
    if(!user)return "Увійди в акаунт.";
    if(paying.current)return "Попередня виплата ще записується.";
    paying.current=true;
    try{
      let ls:Storage|null=null;try{ls=window.localStorage}catch{}
      if(payStore.current?.uid!==user.id)payStore.current={uid:user.id,store:deviceStore(user.id,ls)};
      const r=await recordPayout({db:payoutDb(user.id),store:payStore.current.store,screen:statements,attempt:{op,helper,amount,parts},
        newId:()=>crypto.randomUUID(),today:()=>new Date().toLocaleDateString("en-US",{month:"2-digit",day:"2-digit",year:"numeric"})});
      if(r.list){try{localStorage.setItem("qc_statements",JSON.stringify(r.list))}catch{}onStatements?.(r.list)}
      return r.ok?undefined:r.message||"Не вдалося зберегти.";
    }finally{paying.current=false}
  }
  const [quick,setQuick]=useState<""|PTab>("");const [moreP,setMoreP]=useState(false);
  const earn=useMemo(()=>{const d=new Date();return workEarnings(statements,`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`)},[statements]);
  const t=todayISO();const week=new Date(Date.now()+7*864e5).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
  const addDays=(iso:string,n:number)=>{const d=new Date(iso+"T12:00:00");d.setDate(d.getDate()+n);return d.toLocaleDateString("sv-SE")};
  // кінець роботи за робочими днями (неділя — вихідний, субота — якщо позначено)
  const endOf=(j:Job)=>{let d=new Date(String(j.start)+"T12:00:00");let left=Math.max(1,Math.ceil(Number(j.days)||1));for(let g=0;g<400;g++){const wd=d.getDay();if(wd!==0&&(wd!==6||j.sat)){left--;if(left<=0)break}d.setDate(d.getDate()+1)}return d.toLocaleDateString("sv-SE")};
  const planned:Job[]=(jobs||[]).filter(j=>j.start&&j.start<=t&&endOf(j)>=t);
  // проєкти в роботі, яких нема в графіку: години записані за останні 3 дні
  const iso=(d:string)=>{const m=String(d).match(/^(\d{2})\/(\d{2})\/(\d{4})/);return m?`${m[3]}-${m[1]}-${m[2]}`:String(d).slice(0,10)};
  const from3=addDays(t,-3);
  const live:Job[]=v.active.filter(({s})=>(s.workLog||[]).some(w=>{const d=iso(w.date);return d>=from3&&d<=t})&&!planned.some(j=>j.sid?j.sid===s.id:String(j.client||"").trim().toLowerCase()===String(s.client||"").trim().toLowerCase())).map(({s})=>({client:s.client,title:s.project,sid:s.id,auto:true}));
  const todayJobs=[...planned,...live];
  const stFor=(j:Job)=>statements.find(s=>!s.own&&(j.sid?s.id===j.sid:String(s.client||"").trim().toLowerCase()===String(j.client||"").trim().toLowerCase()));
  const now=new Date();const h=now.getHours();
  const hello=h<12?"Доброго ранку":h<18?"Добрий день":"Добрий вечір";
  const date=now.toLocaleDateString("uk-UA",{weekday:"long",day:"numeric",month:"long"});
  const name=ownerFirst();
  const month=now.toLocaleDateString("uk-UA",{month:"long"});
  const dayLabel=(iso:string)=>iso===t?"Сьогодні":new Date(iso+"T12:00:00").toLocaleDateString("uk-UA",{weekday:"short",day:"numeric",month:"short"});
  const attention=(inbox.detail?.length||(inbox.total>0?1:0))+v.dueNow.length+deposits.length+v.warns.length+(awaiting.n>0?1:0);
  const [finOpen,setFinOpen]=useState(false);
  const fresh=useMemo(()=>freshRows(statements),[statements]);
  const toggle=(k:typeof open)=>setOpen(open===k?"":k);
  const scrollTo=(id:string)=>document.getElementById(id)?.scrollIntoView({behavior:"smooth",block:"start"});
  const brand=companyName()!=="Your Company"?companyName():"QuoteMaister";
  // Layout, classes and icons are the approved demo home (redesign-v2, app/v2/(owner)/page.tsx) 1:1; data and actions are the app's own.
  return <div className="qmh"><div className="qmh-page">
    <div className="qm2-top">
      <div className="qm2-brand">{brand}</div>
      <div className="qm2-top-actions">
        {topExtra}
        <button className="qm2-icon-btn" aria-label="Сповіщення" onClick={()=>scrollTo("qmh-attention")}><Bell size={22}/>{attention>0&&<span className="qm2-dot"/>}</button>
        {onMore&&<button className="qm2-icon-btn" aria-label="Профіль" onClick={onMore}><CircleUserRound size={24}/></button>}
      </div>
    </div>
    <div className="qm2-sub qm2-cap">{date}</div>
    <h1 className="qm2-large">{hello}{name?`, ${name}`:""}</h1>

    <div className="qm2-space"/>
    <section className="qm2-fin" id="qmh-fin" aria-label={`Отримано за ${month}`}>
      <div className="qm2-fin-label">Отримано за {month}</div>
      <div className="qm2-fin-big">{money(v.received)}</div>
      <div className="qm2-fin-grid">
        <div><span className="qm2-fin-label">Клієнти винні</span><b>{money(v.owed)}</b></div>
        <div><span className="qm2-fin-label">До сплати зараз</span><b style={{color:"#FFB340"}}>{money(v.dueSum)}</b></div>
      </div>
      <button className="qm2-fin-link" onClick={()=>setFinOpen(!finOpen)} aria-expanded={finOpen}>Фінанси <ChevronRight size={18} style={{transform:finOpen?"rotate(90deg)":undefined}}/></button>
    </section>
    {finOpen&&<>
      <div className="qm2-space"/>
      <div className="qm2-list">
        <Row icon={<DollarSign size={18}/>} iconBg="#34C759" title={`Оплати за ${month}`} sub={`${v.recvList.length} оплат(и) · робота + матеріали`} end={money(v.received)} onClick={()=>toggle("recv")}/>
        <Row icon={<Wallet size={18}/>} iconBg="#FF9500" title="Клієнти винні" sub={`${v.owedList.length} проєкт(ів)${v.dueNow.length?` · пора нагадати: ${v.dueNow.length}`:""}`} end={money(v.owed)} onClick={()=>toggle("owed")}/>
        <Row icon={<HardHat size={18}/>} iconBg="#5856D6" title="Винен помічникам" sub={v.helpers.length?v.helpers.map(r=>`${r.name}: ${money(r.owed)}`).join(" · "):"нічого не винен"} end={money(v.helpOwed)} onClick={()=>toggle("help")}/>
        <Row icon={<TrendingUp size={18}/>} iconBg="#007AFF" title={`Мій заробіток за ${month}`} sub={earn.myHours>0?`${earn.myHours} год · ${money(earn.perHour)}/год`:"робота, без матеріалів"} end={money(earn.net)} onClick={()=>toggle("earn")}/>
        <Row icon={<FileClock size={18}/>} iconBg="#FF9500" title="Чекають відповіді" sub={awaiting.n>0?`${awaiting.viewed} відкрили`:"немає"} end={String(awaiting.n)} onClick={()=>awaitingSlot?toggle("await"):onGo("saved")}/>
      </div>
    </>}
    {open==="await"&&<div className="qmh-legacy" style={{marginTop:10}}>{awaitingSlot}</div>}
    {open==="help"&&<div className="qmh-legacy">{v.helpers.length?<CrewOwed list={statements} onPay={onStatements?payHelper:undefined}/>:<div className="apCard apEmpty" style={{marginTop:10}}>Помічникам нічого не винен.</div>}</div>}
    {open==="earn"&&<div className="qmh-legacy"><MonthEarnings list={statements}/></div>}
    {open==="owed"&&<div className="apCard qmh-legacy" style={{marginTop:10}}>
      {dueSlot}
      {v.dueNow.filter(x=>x.id.startsWith("s")).map(x=><button key={x.id} className="apRow" onClick={()=>onOpenProject(x.sid,"pay")}><span style={{flex:1,minWidth:0}}><b>{x.client}</b><small>{x.what}</small></span><span className="apAmt"><b className="apWarn">{money(x.amount)}</b></span><Chevron/></button>)}
      <div className="apRow" style={{display:"block",borderTop:"6px solid #f2f2f7"}}><b>Усі залишки по проєктах</b><small style={{display:"block"}}>Вся сума (робота + матеріали) мінус те, що клієнт уже заплатив.</small></div>
      {v.future.length>0&&<div className="apRow" style={{display:"block",background:"#f9fafb"}}><small style={{display:"block"}}>Не рахуються — роботу ще не почали: {v.future.map(({s,t})=>`${s.client||"Без імені"} ${money(t.total)}`).join(" · ")}</small></div>}
      {v.owedList.map(({s,t})=><button key={s.id} className="apRow" onClick={()=>onOpenProject(s.id)}><span style={{flex:1,minWidth:0}}><b>{s.client||"Без імені"}</b><small>{s.project||""}</small><small style={{display:"block"}}>всього {money(t.total)} · заплатили {money(t.paid)}</small></span><span className="apAmt"><b className="apWarn">{money(t.balance)}</b><small>залишок</small></span><Chevron/></button>)}
    </div>}
    {open==="recv"&&<div className="apCard qmh-legacy" style={{marginTop:10}}>
      <div className="apRow" style={{display:"block"}}><b>Оплати від клієнтів за {month}</b><small style={{display:"block"}}>Усі гроші, що прийшли цього місяця (за роботу і за матеріали разом). Це не твій заробіток — чеки і помічник звідси не відняті.</small></div>
      {v.recvList.length===0&&<div className="apRow"><small>Цього місяця оплат ще не внесено.</small></div>}
      {v.recvList.map(p=><button key={p.id} className="apRow" onClick={()=>onOpenProject(p.sid)}><span style={{flex:1,minWidth:0}}><b>{p.client}</b><small>{p.project}</small><small style={{display:"block"}}>{p.date}{p.method?` · ${p.method}`:""}</small></span><span className="apAmt"><b className="apGood">{money(p.amount)}</b></span><Chevron/></button>)}
    </div>}

    {onSiteSlot&&<div className="qmh-legacy">{onSiteSlot}</div>}

    <div className="qm2-space"/>
    <button className="qm2-primary" onClick={onNew}><Plus size={22} strokeWidth={2.4}/>Новий естімейт</button>
    {draftLabel&&<><div className="qm2-space"/><div className="qm2-list"><Row icon={<FilePen size={18}/>} title="Продовжити чернетку" sub={draftLabel} onClick={onContinue}/></div></>}
    <div className="qm2-quick">
      {([["rec",Receipt,"Чек"],["crew",Clock,"Години"],["pay",DollarSign,"Оплата"]] as [PTab,typeof Receipt,string][]).map(([k,I,l])=><button key={k} className={quick===k?"on":""} onClick={()=>{setMoreP(false);if(k!=="rec"&&v.active.length===1&&!v.rest.length){onOpenProject(v.active[0].s.id,k);return}setQuick(quick===k?"":k)}}><I size={22}/><span>{l}</span></button>)}
      <button onClick={()=>onGo("clients")}><CalendarPlus size={22}/><span>Зустріч</span></button>
    </div>
    {quick&&<><div className="qm2-space"/><div className="qm2-list">
      <div className="qm2-row noicon"><span className="qm2-row-sub">{quick==="rec"?"До якого проєкту чек?":quick==="crew"?"На якому проєкті години?":"Від кого оплата?"}</span></div>
      {v.active.length===0&&<div className="qm2-row noicon"><span className="qm2-row-sub">Немає активних проєктів.</span></div>}
      {v.active.map(({s})=><Row key={s.id} title={s.client||"Без імені"} sub={s.project||""} onClick={()=>onOpenProject(s.id,quick as PTab)}/>)}
      {quick==="rec"&&<Row title="Мої витрати" sub="Інструменти, бензин, матеріали для себе — не для клієнта" onClick={()=>onOpenProject(OWN_ID,"rec")}/>}
      {v.rest.length>0&&!moreP&&<Row title={<span style={{color:"var(--accent-text)"}}>Інший проєкт…</span>} sub={`заплановані, на паузі, завершені · ${v.rest.length}`} onClick={()=>setMoreP(true)} chevron={false}/>}
      {moreP&&v.rest.map(({s})=><Row key={s.id} title={s.client||"Без імені"} sub={s.project||""} onClick={()=>onOpenProject(s.id,quick as PTab)}/>)}
    </div></>}

    <h2 className="qm2-h2">Сьогодні <button onClick={()=>onGo("cal")}>Графік</button></h2>
    <div className="qm2-list">
      {todayJobs.length===0&&<Row title="Сьогодні робіт у графіку немає" sub={free?`Найближчий вільний день: ${dayLabel(free)}`:"Календар: зайняті й вільні дні"} onClick={()=>onGo("cal")} wrap/>}
      {todayJobs.map((j,i)=>{const c=findClient(clients,String(j.client||""),(j as any).clientId);const addr=j.address||c?.address||"";const st=stFor(j);
        return <div className="qm2-job" key={i}>
          <button className="qm2-job-head" onClick={()=>st&&onOpenProject(st.id)} disabled={!st}>
            <span className="qm2-time">{j.time||""}</span>
            <span style={{flex:1,minWidth:0}}>
              <span style={{display:"block",fontWeight:600}}>{j.title||j.client||"Робота"}</span>
              <span className="qm2-row-sub" style={{display:"block"}}>{[j.title?j.client:"",addr].filter(Boolean).join(" · ")}</span>
              {j.auto&&<span className="qm2-row-sub" style={{display:"block"}}>в роботі · години записані за останні дні</span>}
            </span>
            {st&&<ChevronRight size={18} className="qm2-chev"/>}
          </button>
          <div className="qm2-job-actions">
            {addr&&<a href={`https://maps.apple.com/?daddr=${encodeURIComponent(addr)}`} target="_blank" rel="noreferrer"><Navigation size={15}/>Маршрут</a>}
            {c?.phone&&<a href={`tel:${c.phone}`}><Phone size={15}/>Дзвінок</a>}
            {c?.phone&&<a href={`sms:${c.phone}`}><MessageCircle size={15}/>SMS</a>}
            {st&&<button onClick={()=>onOpenProject(st.id,"crew")}><Clock size={15}/>Години</button>}
            {st&&<button onClick={()=>onOpenProject(st.id,"rec")}><Receipt size={15}/>Чек</button>}
          </div>
        </div>})}
    </div>

    <h2 className="qm2-h2" id="qmh-attention">Потребує уваги</h2>
    <div className="qm2-list">
      {attention===0&&<div className="qm2-row noicon"><span className="qm2-row-sub">Усе гаразд — нічого не чекає.</span></div>}
      {inbox.detail?.length?inbox.detail.map((d,i)=>{const st=statements.find(x=>x.id===d.sid);const where=st?(st.own?"Мої витрати":`${st.client||"Без імені"}${st.project?` — ${st.project}`:""}`):"проєкт";
        return <Row key={"i"+i} icon={<UserRoundCheck size={18}/>} iconBg="#34C759" title={d.text} sub={where} onClick={()=>onOpenProject(d.sid,d.tab,d.id)} wrap/>})
        :inbox.total>0?<Row icon={<UserRoundCheck size={18}/>} iconBg="#34C759" title={`Нове від помічника · ${inbox.total}`} sub={inbox.text} onClick={()=>onGo("pay")}/>:null}
      {v.dueNow.map(x=><Row key={x.id} icon={<BellRing size={18}/>} iconBg="#FF3B30" title={`${x.client} — пора нагадати`} sub={x.what} end={money(x.amount)} onClick={()=>onOpenProject(x.sid,"pay")}/>)}
      {deposits.map((j,i)=>{const late=!!j.depDue&&j.depDue<t;return <Row key={"d"+i} icon={<DollarSign size={18}/>} iconBg={late?"#FF3B30":"#FF9500"} title={`Завдаток — ${j.client||""}`} sub={`${j.depDue?(late?`строк минув ${dayLabel(j.depDue)}`:`до ${dayLabel(j.depDue)}`):"без дати"} · початок ${dayLabel(String(j.start))}`} end={money(j.depAmount||0)} onClick={()=>onGo("cal")}/>})}
      {awaiting.n>0&&<Row icon={<FileClock size={18}/>} iconBg="#FF9500" title={`Естімейти чекають відповіді · ${awaiting.n}`} sub={`${awaiting.viewed} відкрили`} onClick={()=>awaitingSlot?(setFinOpen(true),toggle("await"),scrollTo("qmh-fin")):onGo("saved")}/>}
      {v.warns.map(w=><Row key={w.id} icon={<AlertTriangle size={18}/>} iconBg="#FF9500" title={w.text} sub={w.sub} onClick={()=>onOpenProject(w.sid,w.tab)} wrap/>)}
    </div>
    {fresh.length>0&&<>
      <h2 className="qm2-h2">Записали помічники <span className="qm2-sub" style={{fontWeight:400}}>{fresh.length}</span></h2>
      <div className="qm2-list">{fresh.map(r=>{const raw=r.text.replace(/^\S+\s/,"");const cut=raw.indexOf(" — ");const head=cut>0?raw.slice(0,cut):raw;const note=cut>0?raw.slice(cut+3):"";
        const check=/перевір/i.test(raw);const I=r.tab==="rec"?Receipt:r.tab==="photo"?Camera:Clock;
        return <Row key={r.tab+r.id} icon={<I size={18}/>} iconBg={check?"#FF9500":"#007AFF"} wrap onClick={()=>onOpenProject(r.sid,r.tab,r.id)}
          title={<span data-notr>{head}</span>}
          sub={<>{note&&<span data-notr style={{display:"block",color:check?"var(--orange-text)":undefined}}>{note}</span>}<span data-notr>{r.where}</span>{freshWhen(r.at)?` · ${freshWhen(r.at)}`:""}</>}/>})}
      </div>
      <div className="qm2-sub" style={{fontSize:13,margin:"8px 4px 0"}}>Тримається 36 годин. У проєкті новий запис підсвічений.</div>
    </>}
    <div className="qmh-legacy" style={{marginTop:10}}><FindPurchase onOpenProject={sid=>onOpenProject(sid,"rec")}/></div>
  </div></div>;
}


/** Same wording as HelperFresh: how long ago a helper recorded it. */
function freshWhen(at:string){const d=new Date(at);if(isNaN(d.getTime()))return "";const h=Math.round((Date.now()-d.getTime())/3600e3);return h<1?"щойно":h<24?`${h} год тому`:"вчора"}
