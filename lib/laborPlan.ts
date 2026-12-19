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
  /** the usual crew for planning, each with a unique id (names can repeat) */ team?:TeamMember[];
};
export type TeamMember={id:string;name:string;self:boolean;rate:number};
export const DEFAULT_TEAM:TeamMember[]=[{id:"me",name:"Я",self:true,rate:0},{id:"andriy",name:"Андрій",self:false,rate:35}];
export const DEFAULT_LABOR:LaborPrefs={dayHours:10,crew:2,targetPersonHour:47.5,helperRate:35,ownerTargetHour:60};
const num=(v:unknown,lo:number,hi:number,d:number)=>{const n=Number(v);return Number.isFinite(n)&&n>=lo&&n<=hi?n:d};
export function cleanLabor(x:unknown):LaborPrefs{
  const o=(x&&typeof x==="object"?x:{}) as Record<string,unknown>;
  return {dayHours:num(o.dayHours,1,24,DEFAULT_LABOR.dayHours),crew:Math.round(num(o.crew,1,20,DEFAULT_LABOR.crew)),
    targetPersonHour:num(o.targetPersonHour,1,1000,DEFAULT_LABOR.targetPersonHour),helperRate:num(o.helperRate,0,1000,DEFAULT_LABOR.helperRate),
    ownerTargetHour:num(o.ownerTargetHour,0,2000,DEFAULT_LABOR.ownerTargetHour),
    ...(Array.isArray(o.team)?{team:cleanTeam(o.team)}:{})};
}
export function cleanTeam(x:unknown):TeamMember[]{
  const seen=new Set<string>();const out:TeamMember[]=[];
  for(const m of Array.isArray(x)?x:[]){
    const o=(m&&typeof m==="object"?m:{}) as Record<string,unknown>;const id=String(o.id||"").slice(0,64);
    if(!id||seen.has(id))continue;seen.add(id);
    out.push({id,name:String(o.name||"").slice(0,60),self:!!o.self,rate:num(o.rate,0,1000,0)});
  }
  return out.slice(0,20);
}
export const teamOf=(p:LaborPrefs)=>p.team&&p.team.length?p.team:DEFAULT_TEAM;
/** the team plus people added only to this project's estimate plan, so they can be linked on the project too */
export function teamWithPlan(team:TeamMember[],plan?:{crew?:PlanMember[]}|null):TeamMember[]{
  const out=[...team];
  for(const m of normPlan(plan)?.crew||[])if(!m.self&&m.id&&!out.some(t=>t.id===m.id))out.push({id:m.id,name:m.name,self:false,rate:Number(m.rate)||0});
  return out;
}

/** planned hours on an estimate: people × days × hours a day = man-hours; `at` — when the plan was set (ISO) */
export type HoursPlan={workers:number;days:number;hoursPerDay:number;manHours:number;at:string;
  /** per-person mode (PR C2): each person with own rate, days and hours a day; absent = simple mode */ crew?:PlanMember[]};
/** a person in a per-person plan; id = the team member's id (unique), self = the owner */
export type PlanMember={id:string;name:string;self:boolean;rate:number;days:number;hoursPerDay:number};
const r2=(n:number)=>Math.round((Number(n)||0)*100)/100;
export function makeHoursPlan(workers:number,days:number,hoursPerDay:number,at=new Date().toISOString()):HoursPlan|null{
  const w=Math.round(Number(workers)||0),d=Number(days)||0,h=Number(hoursPerDay)||0;
  if(!(w>=1&&w<=20&&d>0&&d<=365&&h>0&&h<=24))return null;
  return {workers:w,days:r2(d),hoursPerDay:r2(h),manHours:r2(w*d*h),at};
}
export const validPlan=(p:HoursPlan|undefined|null):p is HoursPlan=>!!p&&Number(p.manHours)>0&&Number(p.workers)>=1;
const memberHours=(m:PlanMember)=>r2((Number(m.days)||0)*(Number(m.hoursPerDay)||0));
/** plan people always have unique ids: the first keeps its id, a later duplicate gets "<id>~2", "<id>~3"… (old saved plans too).
 *  Editing or removing one person can never touch another, and each person is a separate line in plan vs fact. */
export function uniqueMemberIds<T extends {id:string}>(list:T[]):T[]{
  const used=new Set<string>();
  return (list||[]).map(m=>{let id=String(m.id||"p");if(used.has(id)){let k=2;while(used.has(`${id}~${k}`))k++;id=`${id}~${k}`}used.add(id);return id===m.id?m:{...m,id}});
}
/** a saved plan read back: per-person ids made unique (plans saved before this rule may hold duplicates) */
export function normPlan<P extends {crew?:PlanMember[]}|null|undefined>(p:P):P{
  return p&&p.crew&&p.crew.length?{...p,crew:uniqueMemberIds(p.crew)}:p;
}
/** «repeat the last project's crew»: a manual team link wins (its team id), others keep their project id; no one is lost */
export function repeatCrew(crew:{id:string;name:string;self?:boolean;teamId?:string}[],rateOf:(c:any)=>number):TeamMember[]{
  const taken=new Set(crew.filter(c=>c.teamId).map(c=>c.teamId as string));
  const first=new Set<string>();
  const out=crew.map(c=>{
    let id=c.teamId&&!first.has(c.teamId)?c.teamId:c.id;
    if(c.teamId&&id===c.teamId)first.add(c.teamId);
    else if(taken.has(id))id=`${id}~m`;                 // an unlinked member's own id equal to someone's link → kept apart
    return {id,name:c.name,self:!!c.self,rate:rateOf(c)};
  });
  return uniqueMemberIds(out);
}
/** a per-person plan: people with their own days, hours and rates; null when nobody has hours */
export function makeCrewPlan(crew:PlanMember[],at=new Date().toISOString()):HoursPlan|null{
  const people=uniqueMemberIds((crew||[]).filter(m=>m&&m.id)).map(m=>({id:String(m.id),name:String(m.name||""),self:!!m.self,rate:Math.max(0,Number(m.rate)||0),
    days:Math.max(0,Number(m.days)||0),hoursPerDay:Math.max(0,Math.min(24,Number(m.hoursPerDay)||0))}));
  const working=people.filter(m=>memberHours(m)>0);
  if(!working.length)return null;
  const manHours=r2(working.reduce((a,m)=>a+memberHours(m),0));
  const days=Math.max(...working.map(m=>m.days));
  return {workers:working.length,days:r2(days),hoursPerDay:r2(manHours/(working.length*days)),manHours,at,crew:people};
}

/** what a plan means in money. The owner is one of the workers: his hours = man-hours ÷ workers; the rest are helpers. */
export type PlanForecast={labor:number;manHours:number;workers:number;days:number;hoursPerDay:number;
  /** the owner works on this job (always in the simple mode) */ ownerPresent:boolean;
  /** labor − helpers' pay: what stays with the business (before other costs and taxes) */ remainder:number;
  /** remainder ÷ helper man-hours (shown when the owner is not on the job) */ remainderPerHelperHour:number;
  /** the owner's planned hours a day (0 when he is not on the job) */ ownerHoursPerDay:number;
  /** per person (per-person mode) */ people:{id:string;name:string;self:boolean;hours:number;rate:number;pay:number}[];
  revenuePerManHour:number;helperHours:number;helperCost:number;ownerHours:number;ownerEarnings:number;ownerPerHour:number;ownerPerDay:number;
  /** at the target revenue per man-hour, how many man-hours / days the price holds */ fitManHours:number;fitDays:number};
export function planForecast(labor:number,plan:HoursPlan,prefs:LaborPrefs):PlanForecast{
  if(plan.crew&&plan.crew.length)return crewForecast(labor,plan,prefs);
  const H=plan.manHours,W=Math.max(1,plan.workers);
  const ownerHours=r2(H/W),helperHours=r2(H-H/W),helperCost=r2(helperHours*prefs.helperRate);
  const ownerEarnings=r2(labor-helperCost);const ownerPerHour=ownerHours>0?r2(ownerEarnings/ownerHours):0;
  const fit=prefs.targetPersonHour>0?labor/prefs.targetPersonHour:0;
  return {labor:r2(labor),manHours:H,workers:W,days:plan.days,hoursPerDay:plan.hoursPerDay,revenuePerManHour:H>0?r2(labor/H):0,
    helperHours,helperCost,ownerHours,ownerEarnings,ownerPerHour,ownerPerDay:r2(ownerPerHour*plan.hoursPerDay),
    fitManHours:Math.round(fit),fitDays:Math.round(fit/(W*plan.hoursPerDay)*10)/10,
    ownerHoursPerDay:plan.hoursPerDay,ownerPresent:true,remainder:ownerEarnings,remainderPerHelperHour:helperHours>0?r2(ownerEarnings/helperHours):0,people:[]};
}
/** per-person forecast: each helper at his own rate and hours; the owner's own hours count only if he is on the job */
function crewForecast(labor:number,plan:HoursPlan,prefs:LaborPrefs):PlanForecast{
  const people=(plan.crew||[]).map(m=>{const hours=memberHours(m);return {id:m.id,name:m.name,self:m.self,hours,rate:m.self?0:Math.max(0,Number(m.rate)||0),pay:m.self?0:r2(hours*Math.max(0,Number(m.rate)||0))}}).filter(p=>p.hours>0);
  const H=r2(people.reduce((a,p)=>a+p.hours,0));
  const ownerHours=r2(people.filter(p=>p.self).reduce((a,p)=>a+p.hours,0));
  const helperHours=r2(H-ownerHours);const helperCost=r2(people.reduce((a,p)=>a+p.pay,0));
  const remainder=r2(labor-helperCost);const ownerPresent=ownerHours>0;
  const ownerPerHour=ownerPresent?r2(remainder/ownerHours):0;
  const selfDay=(plan.crew||[]).find(m=>m.self&&memberHours(m)>0)?.hoursPerDay||0;
  const fit=prefs.targetPersonHour>0?labor/prefs.targetPersonHour:0;
  const dayCap=people.reduce((a,p)=>a+(Number((plan.crew||[]).find(m=>m.id===p.id)?.hoursPerDay)||0),0);
  return {labor:r2(labor),manHours:H,workers:people.length,days:plan.days,hoursPerDay:plan.hoursPerDay,revenuePerManHour:H>0?r2(labor/H):0,
    helperHours,helperCost,ownerHours,ownerEarnings:ownerPresent?remainder:0,ownerPerHour,ownerPerDay:r2(ownerPerHour*selfDay),
    fitManHours:Math.round(fit),fitDays:dayCap>0?Math.round(fit/dayCap*10)/10:0,
    ownerHoursPerDay:ownerPresent?selfDay:0,ownerPresent,remainder,remainderPerHelperHour:helperHours>0?r2(remainder/helperHours):0,people};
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
  /** only for a finished project: real earnings per own hour */ actualOwnerPerHour:number|null;actualRevenuePerManHour:number|null;
  /** per person (per-person estimate plan); used = null when the person cannot be matched by id */
  people:{id:string;name:string;self:boolean;plan:number;used:number|null;pct:number|null}[]};
export function planVsFact(s:Statement,estimatePlan:HoursPlan|null|undefined,prefs:LaborPrefs):PlanVsFact|null{
  if(!s||s.own)return null;
  const own=Number(s.hoursPlan)>0;
  const est=validPlan(estimatePlan)?normPlan(estimatePlan):null;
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
  // a per-person estimate plan is used as it is (each person's hours and rate); otherwise the simple split
  const p:HoursPlan=!own&&est?.crew?.length?est:{workers,days:r2(plan/(workers*hoursPerDay)),hoursPerDay,manHours:plan,at:setAt};
  const forecast=planForecast(t.labor,p,prefs);
  // plan vs fact per person: the owner by «self»; a helper by his team id on the project crew, or — with exactly one
  // helper on each side — that one; names are never used to match
  const people:PlanVsFact["people"]=[];
  if(!own&&est?.crew?.length){
    const crew=s.crew||[];const helpersPlan=est.crew.filter(m=>!m.self&&(Number(m.days)||0)*(Number(m.hoursPerDay)||0)>0);
    // the «only helper on each side» fallback never overrides a known identity: a helper linked to someone else stays unmatched
    // fallback only when the project has exactly one helper in all and he is not linked to anyone
    const allHelpers=crew.filter(c=>!c.self);const helpersReal=allHelpers.length===1&&!allHelpers[0].teamId?allHelpers:[];
    // each worker goes to at most one planned person: an explicit link first; his own id only if he is unlinked
    // and nobody is linked to that id — one entry of actual hours is never counted twice
    const planIds=new Set(est.crew.map(m=>m.id));const selfPlan=est.crew.find(m=>m.self)?.id;
    const target=(c:{id:string;self?:boolean;teamId?:string})=>c.self?selfPlan
      :c.teamId?(planIds.has(c.teamId)?c.teamId:undefined)
      :planIds.has(c.id)&&!crew.some(o=>o.teamId===c.id)?c.id:undefined;
    for(const m of est.crew){
      const h=r2((Number(m.days)||0)*(Number(m.hoursPerDay)||0));if(!(h>0))continue;
      // a helper: his team id, or — for a crew repeated from a project — that project member's own id
      // an explicit link wins: if anyone is linked to this planned person, only they count; a member's own id is used only
      // when nobody is linked and he himself is unlinked — so one worker's hours are never counted twice
      const match=crew.filter(c=>target(c)===m.id);
      // the single-helper fallback only for a helper who has no planned person of his own (no double use of his hours)
      const pick=match.length?match:(!m.self&&helpersPlan.length===1&&helpersReal.length===1&&target(helpersReal[0])===undefined?helpersReal:[]);
      const ids=new Set(pick.map(c=>c.id));
      const u=pick.length?r2(log.filter(w=>ids.has(w.workerId)).reduce((a,w)=>a+(Number(w.hours)||0),0)):null;
      people.push({id:m.id,name:m.name,self:m.self,plan:h,used:u,pct:u==null?null:Math.round(u/h*100)});
    }
  }
  let actualOwnerPerHour:number|null=null,actualRevenuePerManHour:number|null=null;
  if(finished&&used>0){
    const crew=crewSummary(s);const my=crew.rows.filter(r=>r.self).reduce((a,r)=>a+r.hours,0);
    const helperCost=r2(crew.rows.filter(r=>!r.self).reduce((a,r)=>a+r.accrued,0));
    actualRevenuePerManHour=r2(t.labor/used);
    actualOwnerPerHour=my>0?r2((t.labor+t.matKeep-helperCost)/my):null;
  }
  return {plan,source:own?"project":"estimate",beforeWork,used,pct,left:r2(plan-used),level,workers,hoursPerDay,finished,forecast,actualOwnerPerHour,actualRevenuePerManHour,people};
}

/** adding a planning-crew person to a project crew: already linked / link an existing unlinked person (exactly one match by
 *  owner flag or name) / ambiguous (two or more — the owner chooses) / add a new person with the planning rate as set */
export function teamLink(crew:{id:string;name:string;self?:boolean;teamId?:string}[],m:TeamMember):
  {kind:"exists"}|{kind:"ambiguous"}|{kind:"link";id:string}|{kind:"add";rate:number}{
  if(crew.some(c=>c.teamId===m.id))return {kind:"exists"};
  const same=crew.filter(c=>!c.teamId&&(m.self?!!c.self:!c.self&&c.name.trim().toLowerCase()===m.name.trim().toLowerCase()));
  if(same.length>1)return {kind:"ambiguous"};
  if(same.length===1)return {kind:"link",id:same[0].id};
  return {kind:"add",rate:m.self?0:Math.max(0,Number(m.rate)||0)};
}
