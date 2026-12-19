"use client";
// Labor planning on screen (PR C): planned crew hours in an estimate, the forecast of helpers' pay and the owner's earnings,
// the owner's targets in settings, and plan vs fact on a project. Owner-only (noPrint; never in the client's link or PDF).
// Both interface languages are written here (data-notr).
import {useState} from "react";
import {makeHoursPlan,makeCrewPlan,planForecast,validPlan,teamOf,uniqueMemberIds,type HoursPlan,type LaborPrefs,type PlanVsFact,type PlanMember,type TeamMember} from "@/lib/laborPlan";

const usd=(n:number)=>{const v=Math.round((Number(n)||0)*100)/100;return "$"+v.toLocaleString("en-US",{minimumFractionDigits:v%1?2:0,maximumFractionDigits:2})};
/** hours to 2 decimals, like the rest of the app (77.75, not 77.8) */
const fmtN=(n:number)=>(Math.round((Number(n)||0)*100)/100).toLocaleString("en-US",{maximumFractionDigits:2});

export const LP_TEXT={
  uk:{title:"Години бригади (план)",add:"Додати план годин",remove:"Прибрати план",people:"Людей",days:"Днів",perDay:"Годин на день",
    manHours:"Людино-годин",revenue:"Виручка за людино-годину",target:"ціль",usual:"твоя медіана",helpers:"Зарплата помічників",
    mine:"Мій заробіток",project:"за проєкт",hour:"за годину",day:"за день",fit:(h:number,d:number)=>`За цільовою ставкою ціна вміщає ~${h} людино-год (~${d} дн.)`,
    note:"Прогноз до інших витрат і податків. Бачиш тільки ти — клієнт цього не бачить.",empty:"Впиши людей, дні й години на день — і побачиш, скільки заробиш.",
    settings:"Планування годин",sDay:"Робочий день, год",sCrew:"Бригада за замовчуванням, людей",sTarget:"Цільова виручка за людино-годину, $",
    sHelper:"Ставка помічника, $/год",sOwner:"Мій цільовий заробіток після зарплати помічника, $/год",sCrewRate:(r:string)=>`Цільова ставка бригади: ${r}/год`,sOwnerDay:(r:string)=>`Мій цільовий день: ${r}`,
    sNote:"Змінюються лише нові прогнози. Старі кошториси й ставки помічників у проєктах не змінюються.",
    pvf:"План і факт годин",fromEst:"план з кошторису",fromProj:"план проєкту",used:"Використано",of:"з",left:"лишилось",over:"понад план",
    after:"План задано вже після початку роботи — порівнюй обережно.",unknown:"Дата плану невідома.",
    warn:"Використано 80% планових годин.",full:"Планові години вичерпано.",overMsg:"Понад план — кожна наступна година зменшує твій заробіток.",
    planned:"За планом",actual:"Факт (проєкт завершено)",interim:"Проєкт ще триває: остаточний заробіток за годину буде після завершення.",
    perManHour:"за людино-годину",myHour:"мені за годину",
    simple:"Простий",perPerson:"По людях",me:"я",name:"Ім'я",rate:"$/год",addPerson:"Додати людину",fromTeam:"Бригада з налаштувань",fromLast:"Повторити з останнього проєкту",
    remainder:"Залишок бізнесу",perHelperHour:"за годину помічників",noOwner:"Тебе немає на об'єкті: показую залишок бізнесу (до інших витрат і податків). Ціль поки не задана.",
    team:"Моя бригада для планування",teamNote:"Кожна людина має свій ID — однакові імена не плутаються.",person:"Людина",notMatched:"не зіставлено з проєктом"},
  en:{title:"Crew hours (plan)",add:"Add an hours plan",remove:"Remove plan",people:"People",days:"Days",perDay:"Hours a day",
    manHours:"Man-hours",revenue:"Revenue per man-hour",target:"target",usual:"your median",helpers:"Helpers' pay",
    mine:"My earnings",project:"for the project",hour:"per hour",day:"per day",fit:(h:number,d:number)=>`At your target rate the price holds ~${h} man-hours (~${d} days)`,
    note:"Forecast before other costs and taxes. Only you see this — the client does not.",empty:"Enter people, days and hours a day to see what you will earn.",
    settings:"Hours planning",sDay:"Working day, hours",sCrew:"Default crew, people",sTarget:"Target revenue per man-hour, $",
    sHelper:"Helper rate, $/h",sOwner:"My target earnings after the helper's pay, $/h",sCrewRate:(r:string)=>`Target crew rate: ${r}/h`,sOwnerDay:(r:string)=>`My target day: ${r}`,
    sNote:"Only new forecasts change. Old estimates and helpers' rates in projects stay as they are.",
    pvf:"Hours: plan vs fact",fromEst:"plan from the estimate",fromProj:"project plan",used:"Used",of:"of",left:"left",over:"over plan",
    after:"The plan was set after the work started — compare with care.",unknown:"The plan's date is unknown.",
    warn:"80% of the planned hours are used.",full:"The planned hours are used up.",overMsg:"Over plan — every further hour lowers your earnings.",
    planned:"By the plan",actual:"Actual (project finished)",interim:"The project is still going: the final earnings per hour come when it is finished.",
    perManHour:"per man-hour",myHour:"to me per hour",
    simple:"Simple",perPerson:"Per person",me:"me",name:"Name",rate:"$/h",addPerson:"Add a person",fromTeam:"Crew from settings",fromLast:"Repeat the last project's crew",
    remainder:"Business remainder",perHelperHour:"per helper hour",noOwner:"You are not on this job: showing the business remainder (before other costs and taxes). No target set yet.",
    team:"My crew for planning",teamNote:"Each person has an ID — same names are not mixed up.",person:"Person",notMatched:"not matched to the project"},
};

function Num({label,value,onChange,step="1"}:{label:string;value:number|"";onChange:(v:number|"")=>void;step?:string}){
  return <label className="qmLP-field">{label}<input type="number" inputMode="decimal" step={step} min="0" value={value} onChange={e=>onChange(e.target.value===""?"":Number(e.target.value))}/></label>;
}
const Cmp=({v,goal,label}:{v:number;goal:number|null;label:string})=>goal==null?null:<small data-low={v<goal-0.005||undefined}>{label} {usd(goal)}</small>;

const pid=()=>typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():Math.random().toString(36).slice(2);
const fromTeamMember=(m:TeamMember,days:number|"",hpd:number):PlanMember=>({id:m.id,name:m.name,self:m.self,rate:m.rate,days:Number(days)||0,hoursPerDay:hpd});

export function LaborPlanBox({plan,prefs,labor,median,en,onChange,lastCrew}:{plan:HoursPlan|undefined;prefs:LaborPrefs;labor:number;median:number|null;en:boolean;
  onChange:(p:HoursPlan|undefined)=>void;/** the crew of the most recent project (team ids), for «repeat» */lastCrew?:TeamMember[]}){
  const T=LP_TEXT[en?"en":"uk"];
  const [w,setW]=useState<number|"">(plan?.workers??prefs.crew);const [d,setD]=useState<number|"">(plan?.crew?.length?"":plan?.days??"");const [h,setH]=useState<number|"">(plan?.crew?.length?prefs.dayHours:plan?.hoursPerDay??prefs.dayHours);
  const [open,setOpen]=useState(!!plan);const [mode,setMode]=useState<"simple"|"crew">(plan?.crew?.length?"crew":"simple");
  const [crew,setCrew]=useState<PlanMember[]>(plan?.crew?.length?uniqueMemberIds(plan.crew):teamOf(prefs).map(m=>fromTeamMember(m,"",prefs.dayHours)));
  const cw=Number(w)>=1?Number(w):prefs.crew,ch=Number(h)>0?Number(h):prefs.dayHours;
  const fitDays=prefs.targetPersonHour>0?Math.round(labor/prefs.targetPersonHour/(cw*ch)*10)/10:0;
  const fitH=prefs.targetPersonHour>0?Math.round(labor/prefs.targetPersonHour):0;
  const set=(nw:number|"",nd:number|"",nh:number|"")=>{setW(nw);setD(nd);setH(nh);const p=makeHoursPlan(Number(nw),Number(nd),Number(nh));onChange(p||undefined)};
  const setPeople=(raw:PlanMember[])=>{const next=uniqueMemberIds(raw);setCrew(next);onChange(makeCrewPlan(next)||undefined)};
  const edit=(id:string,p:Partial<PlanMember>)=>setPeople(crew.map(m=>m.id===id?{...m,...p}:m));
  const switchMode=(m:"simple"|"crew")=>{setMode(m);if(m==="simple")set(w,d,h);else setPeople(crew)};
  const f=validPlan(plan)?planForecast(labor,plan,prefs):null;
  const nf=(v:string)=>v===""?0:Number(v);
  return <section className="qmLP noPrint" data-notr aria-label={T.title}>
    <div className="qmLP-top"><b>{T.title}</b>{open&&<button type="button" className="qmLP-link" onClick={()=>{setOpen(false);setD("");onChange(undefined)}}>{T.remove}</button>}</div>
    {!open?<button type="button" className="secondary qmLP-add" onClick={()=>setOpen(true)}>⏱ {T.add}</button>:<>
      <div className="qmLP-mode" role="radiogroup">{(["simple","crew"] as const).map(m=><button key={m} type="button" role="radio" aria-checked={mode===m} data-on={mode===m||undefined} onClick={()=>switchMode(m)}>{m==="simple"?T.simple:T.perPerson}</button>)}</div>
      {mode==="simple"?<div className="qmLP-grid">
        <Num label={T.people} value={w} onChange={v=>set(v,d,h)}/>
        <Num label={T.days} value={d} step="0.5" onChange={v=>set(w,v,h)}/>
        <Num label={T.perDay} value={h} step="0.5" onChange={v=>set(w,d,v)}/>
      </div>:<div className="qmLP-crew">
        {crew.map(m=><div key={m.id} className="qmLP-person">
          <label className="qmLP-field">{T.name}{m.self?<b className="qmLP-me">{m.name&&m.name!=="Я"?`${m.name} (${T.me})`:(en?"Me":"Я")}</b>:<input value={m.name} onChange={e=>edit(m.id,{name:e.target.value})}/>}</label>
          {m.self?<span aria-hidden="true"/>:<label className="qmLP-field">{T.rate}<input type="number" inputMode="decimal" min="0" step="0.5" value={m.rate||""} onChange={e=>edit(m.id,{rate:nf(e.target.value)})}/></label>}
          <label className="qmLP-field">{T.days}<input type="number" inputMode="decimal" min="0" step="0.5" value={m.days||""} onChange={e=>edit(m.id,{days:nf(e.target.value)})}/></label>
          <label className="qmLP-field">{T.perDay}<input type="number" inputMode="decimal" min="0" step="0.5" value={m.hoursPerDay||""} onChange={e=>edit(m.id,{hoursPerDay:nf(e.target.value)})}/></label>
          <button type="button" className="qmLP-x" aria-label="×" onClick={()=>setPeople(crew.filter(x=>x.id!==m.id))}>×</button>
        </div>)}
        <div className="qmLP-crewBtns">
          <button type="button" className="secondary" onClick={()=>setPeople([...crew,{id:pid(),name:"",self:false,rate:prefs.helperRate,days:0,hoursPerDay:prefs.dayHours}])}>＋ {T.addPerson}</button>
          <button type="button" className="secondary" onClick={()=>setPeople(teamOf(prefs).map(m=>fromTeamMember(m,"",prefs.dayHours)))}>{T.fromTeam}</button>
          {lastCrew&&lastCrew.length>0&&<button type="button" className="secondary" onClick={()=>setPeople(lastCrew.map(m=>fromTeamMember(m,"",prefs.dayHours)))}>{T.fromLast}</button>}
        </div>
      </div>}
      {labor>0&&mode==="simple"&&<small className="qmLP-hint">{T.fit(fitH,fitDays)}</small>}
      {!f?<p className="qmLP-empty">{T.empty}</p>:<div className="qmLP-out">
        <div className="qmLP-row"><span>{T.manHours}</span><b>{fmtN(f.manHours)}</b></div>
        <div className="qmLP-row"><span>{T.revenue}</span><span><b>{usd(f.revenuePerManHour)}</b><Cmp v={f.revenuePerManHour} goal={prefs.targetPersonHour} label={T.target}/><Cmp v={f.revenuePerManHour} goal={median} label={T.usual}/></span></div>
        {f.people.length>0?f.people.filter(p=>!p.self).map(p=><div key={p.id} className="qmLP-row"><span>{p.name||T.person} <small>{fmtN(p.hours)} × {usd(p.rate)}</small></span><b>−{usd(p.pay)}</b></div>)
          :f.helperHours>0&&<div className="qmLP-row"><span>{T.helpers} <small>{fmtN(f.helperHours)} × {usd(prefs.helperRate)}</small></span><b>−{usd(f.helperCost)}</b></div>}
        {f.ownerPresent?<div className="qmLP-mine">
          <span>{T.mine}</span>
          <div><b>{usd(f.ownerEarnings)}</b><small>{T.project}</small></div>
          <div><b>{usd(f.ownerPerHour)}</b><small>{T.hour}</small><Cmp v={f.ownerPerHour} goal={prefs.ownerTargetHour} label={T.target}/></div>
          <div><b>{usd(f.ownerPerDay)}</b><small>{T.day}</small>{f.ownerPerDay>0&&<Cmp v={f.ownerPerDay} goal={prefs.ownerTargetHour*(f.ownerPerHour>0?f.ownerPerDay/f.ownerPerHour:f.hoursPerDay)} label={T.target}/>}</div>
        </div>:<><div className="qmLP-mine biz">
          <span>{T.remainder}</span>
          <div><b>{usd(f.remainder)}</b><small>{T.project}</small></div>
          <div><b>{usd(f.remainderPerHelperHour)}</b><small>{T.perHelperHour}</small></div>
        </div><small className="qmLP-hint">{T.noOwner}</small></>}
      </div>}
      <small className="qmLP-note">{T.note}</small>
    </>}
  </section>;
}

export function TeamEditor({prefs,en,onChange}:{prefs:LaborPrefs;en:boolean;onChange:(p:LaborPrefs)=>void}){
  const T=LP_TEXT[en?"en":"uk"];const team=teamOf(prefs);
  const put=(next:TeamMember[])=>onChange({...prefs,team:next});
  return <div className="qmLP-team">
    <b>{T.team}</b>
    {team.map(m=><div key={m.id} className="qmLP-person">
      <label className="qmLP-field">{T.name}<input value={m.name} onChange={e=>put(team.map(x=>x.id===m.id?{...x,name:e.target.value}:x))}/></label>
      {m.self?<b className="qmLP-me">{T.me}</b>:<label className="qmLP-field">{T.rate}<input type="number" inputMode="decimal" min="0" step="0.5" value={m.rate||""} onChange={e=>put(team.map(x=>x.id===m.id?{...x,rate:Math.max(0,Number(e.target.value)||0)}:x))}/></label>}
      {!m.self&&<button type="button" className="qmLP-x" aria-label="×" onClick={()=>put(team.filter(x=>x.id!==m.id))}>×</button>}
    </div>)}
    <button type="button" className="secondary" onClick={()=>put([...team,{id:pid(),name:"",self:false,rate:prefs.helperRate}])}>＋ {T.addPerson}</button>
    <small className="qmLP-note">{T.teamNote}</small>
  </div>;
}

export function LaborPrefsEditor({prefs,en,onChange}:{prefs:LaborPrefs;en:boolean;onChange:(p:LaborPrefs)=>void}){
  const T=LP_TEXT[en?"en":"uk"];
  const put=(k:keyof LaborPrefs)=>(v:number|"")=>{if(v===""||!Number.isFinite(Number(v)))return;onChange({...prefs,[k]:Number(v)})};
  return <section className="qmLP qmLP-prefs" data-notr aria-label={T.settings}>
    <div className="qmLP-top"><b>{T.settings}</b></div>
    <div className="qmLP-grid two">
      <Num label={T.sDay} value={prefs.dayHours} step="0.5" onChange={put("dayHours")}/>
      <Num label={T.sCrew} value={prefs.crew} onChange={put("crew")}/>
      <Num label={T.sTarget} value={prefs.targetPersonHour} step="0.5" onChange={put("targetPersonHour")}/>
      <Num label={T.sHelper} value={prefs.helperRate} step="0.5" onChange={put("helperRate")}/>
      <Num label={T.sOwner} value={prefs.ownerTargetHour} step="1" onChange={put("ownerTargetHour")}/>
    </div>
    <small className="qmLP-hint">{T.sCrewRate(usd(prefs.targetPersonHour*prefs.crew))} · {T.sOwnerDay(usd(prefs.ownerTargetHour*prefs.dayHours))}</small>
    <TeamEditor prefs={prefs} en={en} onChange={onChange}/>
    <small className="qmLP-note">{T.sNote}</small>
  </section>;
}

export function PlanVsFactBox({pvf,prefs,en}:{pvf:PlanVsFact;prefs:LaborPrefs;en:boolean}){
  const T=LP_TEXT[en?"en":"uk"];const f=pvf.forecast;
  const msg=pvf.level==="over"?T.overMsg:pvf.level==="full"?T.full:pvf.level==="warn"?T.warn:"";
  return <section className="qmLP noPrint" data-notr data-level={pvf.level} aria-label={T.pvf}>
    <div className="qmLP-top"><b>{T.pvf}</b><small>{pvf.source==="estimate"?T.fromEst:T.fromProj}</small></div>
    <div className="qmLP-bar"><i style={{width:`${Math.min(100,pvf.pct)}%`}}/></div>
    <div className="qmLP-row"><span>{T.used} <b>{fmtN(pvf.used)}</b> {T.of} <b>{fmtN(pvf.plan)}</b></span><b>{pvf.pct}% · {pvf.left>=0?`${fmtN(pvf.left)} ${T.left}`:`${fmtN(-pvf.left)} ${T.over}`}</b></div>
    {msg&&<p className="qmLP-warn">{msg}</p>}
    {pvf.people.length>0&&<div className="qmLP-out">{pvf.people.map(p=><div key={p.id} className="qmLP-row"><span>{p.name||T.person}{p.self?` · ${T.me}`:""}</span>
      <span>{p.used==null?<small>{fmtN(p.plan)} · {T.notMatched}</small>:<b>{fmtN(p.used)} / {fmtN(p.plan)} · {p.pct}%</b>}</span></div>)}</div>}
    {pvf.beforeWork===false&&<small className="qmLP-hint">{T.after}</small>}
    {pvf.beforeWork===null&&<small className="qmLP-hint">{T.unknown}</small>}
    {f&&<div className="qmLP-out">
      <div className="qmLP-row"><span>{T.planned}: {T.revenue.toLowerCase()}</span><span><b>{usd(f.revenuePerManHour)}</b><Cmp v={f.revenuePerManHour} goal={prefs.targetPersonHour} label={T.target}/></span></div>
      {f.ownerPresent?<div className="qmLP-row"><span>{T.planned}: {T.mine.toLowerCase()}</span><span><b>{usd(f.ownerEarnings)}</b> · {usd(f.ownerPerHour)}/{en?"h":"год"} · {usd(f.ownerPerDay)}/{en?"day":"день"}</span></div>
      :<div className="qmLP-row"><span>{T.planned}: {T.remainder.toLowerCase()}</span><span><b>{usd(f.remainder)}</b> · {usd(f.remainderPerHelperHour)} {T.perHelperHour}</span></div>}
    </div>}
    {pvf.finished&&pvf.actualRevenuePerManHour!=null?<div className="qmLP-out">
      <div className="qmLP-row"><span>{T.actual}: {T.perManHour}</span><b>{usd(pvf.actualRevenuePerManHour)}</b></div>
      {pvf.actualOwnerPerHour!=null&&<div className="qmLP-row"><span>{T.actual}: {T.myHour}</span><b>{usd(pvf.actualOwnerPerHour)}</b></div>}
    </div>:<small className="qmLP-note">{T.interim}</small>}
  </section>;
}
