// Labor planning (PR C): planned crew hours on an estimate, the owner's targets, and what the plan means in money.
// Pure functions: nothing here saves or changes data. Owner-only figures — never part of the client's link or PDF.
//
// Terms (kept apart on purpose):
//   man-hours            — hours of every person added up (2 people × 10 h = 20)
//   revenue per man-hour — labor (after discounts) ÷ man-hours
//   helper cost          — helper man-hours × helper rate
//   owner earnings       — labor − helper cost (before other costs and taxes; not "net profit")
import {statementTotals,crewSummary,type Statement} from "./statement";

export type LaborPrefs={
  /** working hours in a day */ dayHours:number;
  /** people on the crew by default, the owner included */ crew:number;
  /** target revenue per man-hour ($95/h for two = $47.50) */ targetPersonHour:number;
  /** helper pay per hour */ helperRate:number;
  /** owner's target earnings per own hour, after helpers' pay, before other costs and taxes */ ownerTargetHour:number;
};
export const DEFAULT_LABOR:LaborPrefs={dayHours:10,crew:2,targetPersonHour:47.5,helperRate:35,ownerTargetHour:60};
const num=(v:unknown,lo:number,hi:number,d:number)=>{const n=Number(v);return Number.isFinite(n)&&n>=lo&&n<=hi?n:d};
export function cleanLabor(x:unknown):LaborPrefs{
  const o=(x&&typeof x==="object"?x:{}) as Record<string,unknown>;
  return {dayHours:num(o.dayHours,1,24,DEFAULT_LABOR.dayHours),crew:Math.round(num(o.crew,1,20,DEFAULT_LABOR.crew)),
    targetPersonHour:num(o.targetPersonHour,1,1000,DEFAULT_LABOR.targetPersonHour),helperRate:num(o.helperRate,0,1000,DEFAULT_LABOR.helperRate),
    ownerTargetHour:num(o.ownerTargetHour,0,2000,DEFAULT_LABOR.ownerTargetHour)};
}

/** planned hours on an estimate: people × days × hours a day = man-hours; `at` — when the plan was set (ISO) */
export type HoursPlan={workers:number;days:number;hoursPerDay:number;manHours:number;at:string};
const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
export function makeHoursPlan(workers:number,days:number,hoursPerDay:number,at=new Date().toISOString()):HoursPlan|null{
  const w=Math.round(Number(workers)||0),d=Number(days)||0,h=Number(hoursPerDay)||0;
  if(!(w>=1&&w<=20&&d>0&&d<=365&&h>0&&h<=24))return null;
  return {workers:w,days:r2(d),hoursPerDay:r2(h),manHours:r2(w*d*h),at};
}
export const validPlan=(p:HoursPlan|undefined|null):p is HoursPlan=>!!p&&Number(p.manHours)>0&&Number(p.workers)>=1;

/** what a plan means in money. The owner is one of the workers: his hours = man-hours ÷ workers; the rest are helpers. */
export type PlanForecast={labor:number;manHours:number;workers:number;days:number;hoursPerDay:number;
  revenuePerManHour:number;helperHours:number;helperCost:number;ownerHours:number;ownerEarnings:number;ownerPerHour:number;ownerPerDay:number;
  /** at the target revenue per man-hour, how many man-hours / days the price holds */ fitManHours:number;fitDays:number};
export function planForecast(labor:number,plan:HoursPlan,prefs:LaborPrefs):PlanForecast{
  const H=plan.manHours,W=Math.max(1,plan.workers);
  const ownerHours=r2(H/W),helperHours=r2(H-H/W),helperCost=r2(helperHours*prefs.helperRate);
  const ownerEarnings=r2(labor-helperCost);const ownerPerHour=ownerHours>0?r2(ownerEarnings/ownerHours):0;
  const fit=prefs.targetPersonHour>0?labor/prefs.targetPersonHour:0;
  return {labor:r2(labor),manHours:H,workers:W,days:plan.days,hoursPerDay:plan.hoursPerDay,revenuePerManHour:H>0?r2(labor/H):0,
    helperHours,helperCost,ownerHours,ownerEarnings,ownerPerHour,ownerPerDay:r2(ownerPerHour*plan.hoursPerDay),
    fitManHours:Math.round(fit),fitDays:Math.round(fit/(W*plan.hoursPerDay)*10)/10};
}

/** revenue per man-hour of the owner's FINISHED projects — marked finished by hand (labor after discounts ÷ all logged man-hours, ≥ 8 h logged) */
export const MIN_LOGGED=8;
export function finishedRates(list:Statement[]):{rates:{id:string;name:string;rate:number;hours:number;last:string}[];median:number|null;from:string;to:string}{
  const rates:{id:string;name:string;rate:number;hours:number;last:string}[]=[];
  for(const s of list||[]){
    if(!s||s.own)continue;
    // only projects the owner marked finished himself: a fully paid job can still be under way (paid in advance)
    if(s.status!=="done")continue;
    const log=s.workLog||[];const hours=log.reduce((a,w)=>a+(Number(w.hours)||0),0);
    if(hours<MIN_LOGGED)continue;
    const t=statementTotals({...s,labor:s.labor||[],receipts:s.receipts||[],payments:s.payments||[]} as Statement);
    if(!(t.labor>0))continue;
    const dates=log.map(w=>normDate(w.date)).filter(Boolean).sort();
    rates.push({id:s.id,name:`${s.client||""}${s.project?` — ${s.project}`:""}`,rate:r2(t.labor/hours),hours:r2(hours),last:dates[dates.length-1]||""});
  }
  const a=rates.map(x=>x.rate).sort((x,y)=>x-y);const m=a.length>>1;
  const all=rates.map(x=>x.last).filter(Boolean).sort();
  return {rates,median:a.length>=3?r2(a.length%2?a[m]:(a[m-1]+a[m])/2):null,from:all[0]||"",to:all[all.length-1]||""};
}
/** ISO moment → its calendar day in Chicago (where the work log is kept); "" when missing */
export function localDay(iso:string|undefined|null):string{
  const t=new Date(String(iso||""));if(!iso||isNaN(t.getTime()))return "";
  return t.toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
}
/** "12/16/2026" or "2026-12-16" → "2026-12-16" */
export function normDate(d:string):string{
  const s=String(d||"").trim();const m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if(m)return `${m[3]}-${m[1].padStart(2,"0")}-${m[2].padStart(2,"0")}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s)?s.slice(0,10):"";
}

/** plan vs fact on a project. Plan source: the project's own budget (`hoursPlan`, its date `hoursPlanAt`), else the plan of
 *  the estimate it came from. `beforeWork` — the plan existed before the first logged hour (null = unknown, e.g. no date). */
export type PlanVsFact={plan:number;source:"project"|"estimate";beforeWork:boolean|null;used:number;pct:number;left:number;
  level:"ok"|"warn"|"full"|"over";workers:number;hoursPerDay:number;
  finished:boolean;
  /** forecast from the plan */ forecast:PlanForecast|null;
  /** only for a finished project: real earnings per own hour */ actualOwnerPerHour:number|null;actualRevenuePerManHour:number|null};
export function planVsFact(s:Statement,estimatePlan:HoursPlan|null|undefined,prefs:LaborPrefs):PlanVsFact|null{
  if(!s||s.own)return null;
  const own=Number(s.hoursPlan)>0;
  const est=validPlan(estimatePlan)?estimatePlan:null;
  if(!own&&!est)return null;
  const plan=own?r2(Number(s.hoursPlan)):est!.manHours;
  const log=s.workLog||[];
  const used=r2(log.reduce((a,w)=>a+(Number(w.hours)||0),0));
  const first=log.map(w=>normDate(w.date)).filter(Boolean).sort()[0]||"";
  // the plan's moment as a calendar day in the business's time zone — the same convention as the work log dates
  const setAt=localDay(own?s.hoursPlanAt:est!.at);
  const beforeWork=!first?true:setAt?setAt<=first:null;
  const pct=plan>0?Math.round(used/plan*100):0;
  const level=pct>100?"over":pct>=100?"full":pct>=80?"warn":"ok";
  const t=statementTotals(s);
  // final figures only when the owner marked the project finished (being paid in full is not the same as finished)
  const finished=s.status==="done";
  const workers=est?est.workers:prefs.crew;const hoursPerDay=est?est.hoursPerDay:prefs.dayHours;
  const p:HoursPlan={workers,days:r2(plan/(workers*hoursPerDay)),hoursPerDay,manHours:plan,at:setAt};
  const forecast=planForecast(t.labor,p,prefs);
  let actualOwnerPerHour:number|null=null,actualRevenuePerManHour:number|null=null;
  if(finished&&used>0){
    const crew=crewSummary(s);const my=crew.rows.filter(r=>r.self).reduce((a,r)=>a+r.hours,0);
    const helperCost=r2(crew.rows.filter(r=>!r.self).reduce((a,r)=>a+r.accrued,0));
    actualRevenuePerManHour=r2(t.labor/used);
    actualOwnerPerHour=my>0?r2((t.labor+t.matKeep-helperCost)/my):null;
  }
  return {plan,source:own?"project":"estimate",beforeWork,used,pct,left:r2(plan-used),level,workers,hoursPerDay,finished,forecast,actualOwnerPerHour,actualRevenuePerManHour};
}
