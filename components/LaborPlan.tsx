"use client";
// Labor planning on screen (PR C): planned crew hours in an estimate, the forecast of helpers' pay and the owner's earnings,
// the owner's targets in settings, and plan vs fact on a project. Owner-only (noPrint; never in the client's link or PDF).
// Both interface languages are written here (data-notr).
import {useState} from "react";
import {makeHoursPlan,planForecast,validPlan,type HoursPlan,type LaborPrefs,type PlanVsFact} from "@/lib/laborPlan";

const usd=(n:number)=>{const v=Math.round((Number(n)||0)*100)/100;return "$"+v.toLocaleString("en-US",{minimumFractionDigits:v%1?2:0,maximumFractionDigits:2})};
const fmtN=(n:number)=>(Math.round((Number(n)||0)*10)/10).toLocaleString("en-US");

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
    perManHour:"за людино-годину",myHour:"мені за годину"},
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
    perManHour:"per man-hour",myHour:"to me per hour"},
};

function Num({label,value,onChange,step="1"}:{label:string;value:number|"";onChange:(v:number|"")=>void;step?:string}){
  return <label className="qmLP-field">{label}<input type="number" inputMode="decimal" step={step} min="0" value={value} onChange={e=>onChange(e.target.value===""?"":Number(e.target.value))}/></label>;
}
const Cmp=({v,goal,label}:{v:number;goal:number|null;label:string})=>goal==null?null:<small data-low={v<goal-0.005||undefined}>{label} {usd(goal)}</small>;

export function LaborPlanBox({plan,prefs,labor,median,en,onChange}:{plan:HoursPlan|undefined;prefs:LaborPrefs;labor:number;median:number|null;en:boolean;onChange:(p:HoursPlan|undefined)=>void}){
  const T=LP_TEXT[en?"en":"uk"];
  const [w,setW]=useState<number|"">(plan?.workers??prefs.crew);const [d,setD]=useState<number|"">(plan?.days??"");const [h,setH]=useState<number|"">(plan?.hoursPerDay??prefs.dayHours);
  const [open,setOpen]=useState(!!plan);
  // days the price holds at the target, for the crew being planned (people and hours a day as typed, else the defaults)
  const cw=Number(w)>=1?Number(w):prefs.crew,ch=Number(h)>0?Number(h):prefs.dayHours;
  const fitDays=prefs.targetPersonHour>0?Math.round(labor/prefs.targetPersonHour/(cw*ch)*10)/10:0;
  const fitH=prefs.targetPersonHour>0?Math.round(labor/prefs.targetPersonHour):0;
  const set=(nw:number|"",nd:number|"",nh:number|"")=>{setW(nw);setD(nd);setH(nh);const p=makeHoursPlan(Number(nw),Number(nd),Number(nh));onChange(p||undefined)};
  const f=validPlan(plan)?planForecast(labor,plan,prefs):null;
  return <section className="qmLP noPrint" data-notr aria-label={T.title}>
    <div className="qmLP-top"><b>{T.title}</b>{open&&<button type="button" className="qmLP-link" onClick={()=>{setOpen(false);setD("");onChange(undefined)}}>{T.remove}</button>}</div>
    {!open?<button type="button" className="secondary qmLP-add" onClick={()=>setOpen(true)}>⏱ {T.add}</button>:<>
      <div className="qmLP-grid">
        <Num label={T.people} value={w} onChange={v=>set(v,d,h)}/>
        <Num label={T.days} value={d} step="0.5" onChange={v=>set(w,v,h)}/>
        <Num label={T.perDay} value={h} step="0.5" onChange={v=>set(w,d,v)}/>
      </div>
      {labor>0&&<small className="qmLP-hint">{T.fit(fitH,fitDays)}</small>}
      {!f?<p className="qmLP-empty">{T.empty}</p>:<div className="qmLP-out">
        <div className="qmLP-row"><span>{T.manHours}</span><b>{fmtN(f.manHours)}</b></div>
        <div className="qmLP-row"><span>{T.revenue}</span><span><b>{usd(f.revenuePerManHour)}</b><Cmp v={f.revenuePerManHour} goal={prefs.targetPersonHour} label={T.target}/><Cmp v={f.revenuePerManHour} goal={median} label={T.usual}/></span></div>
        {f.helperHours>0&&<div className="qmLP-row"><span>{T.helpers} <small>{fmtN(f.helperHours)} × {usd(prefs.helperRate)}</small></span><b>−{usd(f.helperCost)}</b></div>}
        <div className="qmLP-mine">
          <span>{T.mine}</span>
          <div><b>{usd(f.ownerEarnings)}</b><small>{T.project}</small></div>
          <div><b>{usd(f.ownerPerHour)}</b><small>{T.hour}</small><Cmp v={f.ownerPerHour} goal={prefs.ownerTargetHour} label={T.target}/></div>
          <div><b>{usd(f.ownerPerDay)}</b><small>{T.day}</small><Cmp v={f.ownerPerDay} goal={prefs.ownerTargetHour*f.hoursPerDay} label={T.target}/></div>
        </div>
      </div>}
      <small className="qmLP-note">{T.note}</small>
    </>}
  </section>;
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
    {pvf.beforeWork===false&&<small className="qmLP-hint">{T.after}</small>}
    {pvf.beforeWork===null&&<small className="qmLP-hint">{T.unknown}</small>}
    {f&&<div className="qmLP-out">
      <div className="qmLP-row"><span>{T.planned}: {T.revenue.toLowerCase()}</span><span><b>{usd(f.revenuePerManHour)}</b><Cmp v={f.revenuePerManHour} goal={prefs.targetPersonHour} label={T.target}/></span></div>
      <div className="qmLP-row"><span>{T.planned}: {T.mine.toLowerCase()}</span><span><b>{usd(f.ownerEarnings)}</b> · {usd(f.ownerPerHour)}/{en?"h":"год"} · {usd(f.ownerPerDay)}/{en?"day":"день"}</span></div>
    </div>}
    {pvf.finished&&pvf.actualRevenuePerManHour!=null?<div className="qmLP-out">
      <div className="qmLP-row"><span>{T.actual}: {T.perManHour}</span><b>{usd(pvf.actualRevenuePerManHour)}</b></div>
      {pvf.actualOwnerPerHour!=null&&<div className="qmLP-row"><span>{T.actual}: {T.myHour}</span><b>{usd(pvf.actualOwnerPerHour)}</b></div>}
    </div>:<small className="qmLP-note">{T.interim}</small>}
  </section>;
}
