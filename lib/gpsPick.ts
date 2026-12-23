// ONE rule for "which project gets these GPS hours" at an address with several projects — used by the automatic close,
// the owner's manual close, a counted break and the owner's own trips (22.12.2026, GPT review of PR #93).
//   one project → it;
//   the projects the owner marked for that day: exactly one → it; two or more → the hours wait and he divides them (lib/gpsDay.ts);
//   the owner's active choice in force at that moment → it;
//   exactly one of them scheduled that day → it;
//   anything else (no choice, two or more scheduled, the choice/schedule could not be read) → the hours WAIT for the owner:
//   the entry carries payload.pick (the candidate projects) and is applied only after he picks.
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {activeAt,type Picks} from "@/lib/gpsGaps";
import {dayProjects} from "@/lib/gpsDay";

const n=(s:string)=>String(s||"").trim().toLowerCase().replace(/\s+/g," ");
const chicagoDay=(t:number)=>new Date(t).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
type Job={sid?:string;client?:string;start?:string;days?:number;sat?:boolean;worker?:string};
type St={id?:string;client?:string;address?:string;gpsPicks?:unknown;gpsDays?:unknown;own?:boolean};

/** working days of a schedule job, as in the schedule (no Sundays; Saturdays only when marked) */
function endOf(j:Job){const d=new Date(String(j.start)+"T12:00:00");let left=Math.max(1,Math.ceil(Number(j.days)||1));
  for(let g=0;g<400;g++){const w=d.getDay();if(w!==0&&(w!==6||j.sat)){left--;if(left<=0)break}d.setDate(d.getDate()+1)}return d.toLocaleDateString("sv-SE")}

export type OwnerData={statements:St[];clients:{name?:string;address?:string}[];jobs:Job[]};
/** The owner's statements, clients and schedule. Throws on a read error (never "nothing chosen" by mistake). */
export async function readOwnerData(userId:string):Promise<OwnerData>{
  const [{data:st,error:e1},{data:cl,error:e2},{data:set,error:e3}]=await Promise.all([
    supabaseAdmin.from("user_statements").select("statements").eq("user_id",userId).maybeSingle(),
    supabaseAdmin.from("user_clients").select("data").eq("user_id",userId),
    supabaseAdmin.from("user_settings").select("schedule").eq("user_id",userId).maybeSingle(),
  ]);
  if(e1||e2||e3)throw new Error("owner data read failed");
  const sch=(set as {schedule?:unknown}|null)?.schedule;
  const jobs=(Array.isArray(sch)?sch:Array.isArray((sch as {jobs?:unknown[]}|null)?.jobs)?(sch as {jobs:unknown[]}).jobs:[]) as Job[];
  return {statements:((st as {statements?:St[]}|null)?.statements||[]).filter(s=>s&&s.id),clients:((cl||[]) as {data:{name?:string;address?:string}}[]).map(c=>c.data||{}),jobs};
}
export function picksOf(d:OwnerData):Picks{
  const out:Picks={};
  for(const s of d.statements)if(s.id&&Array.isArray(s.gpsPicks))out[s.id]=(s.gpsPicks as unknown[]).filter(x=>typeof x==="string") as string[];
  return out;
}
const addressOf=(d:OwnerData,s:St)=>String(s.address||d.clients.find(c=>n(c.name||"")===n(s.client||""))?.address||"");
/** projects at the same address as `sid` (only those the person may work on, when `allowed` is given) */
export function addressSibs(d:OwnerData,sid:string,allowed?:string[]|null):string[]{
  const me=d.statements.find(s=>s.id===sid);if(!me)return [sid];
  const k=n(addressOf(d,me));if(k.length<5)return [sid];
  const sibs=d.statements.filter(s=>!s.own&&n(addressOf(d,s))===k).map(s=>String(s.id)).filter(s=>!allowed||allowed.includes(s));
  return sibs.includes(sid)?sibs:[sid,...sibs];
}
/** projects among `sids` scheduled on that Chicago day (for a helper: his jobs; for the owner: all jobs) — by project id only;
 *  a job given only by client name points to every project of that client, so it can not pick one of several */
export function scheduledOn(d:OwnerData,sids:string[],t:number,worker:string|null):string[]{
  const day=chicagoDay(t);const out=new Set<string>();
  for(const j of d.jobs){
    if(!j.start||String(j.start)>day||endOf(j)<day)continue;
    if(worker!=null&&n(j.worker||"")!==n(worker))continue;
    if(j.sid){if(sids.includes(String(j.sid)))out.add(String(j.sid))}
    else if(j.client){for(const s of d.statements)if(s.id&&sids.includes(s.id)&&n(s.client||"")===n(j.client))out.add(s.id)}
  }
  return [...out];
}
export type Decision={sid:string;pick:string[]|null;/** the hours wait because the owner marked several projects for the day */byDay?:boolean;sibs?:string[];readFailed?:boolean};
/** THE rule (pure): `holder` is the project kept on the shift row when the hours must wait. */
export function decide(sibs:string[],picks:Picks|null,scheduled:string[]|null,t:number,holder:string,marked:string[]=[]):Decision{
  if(sibs.length<2)return {sid:sibs[0]||holder,pick:null};
  if(picks==null||scheduled==null)return {sid:holder,pick:[...sibs]};      // could not read → wait, never "no choice"
  if(marked.length===1)return {sid:marked[0],pick:null};
  if(marked.length>1)return {sid:marked.includes(holder)?holder:marked[0],pick:[...marked],byDay:true};
  const a=activeAt(sibs,picks,t);if(a)return {sid:a,pick:null};
  if(scheduled.length===1)return {sid:scheduled[0],pick:null};
  return {sid:holder,pick:[...sibs]};                                        // none or several scheduled → wait
}
/** Read + decide. `sibs` given by the caller (the route knows the zone) or found by address. */
export async function decideFor(o:{userId:string;worker:string|null;sid:string;t:number;sibs?:string[];allowed?:string[]|null}):Promise<Decision>{
  let d:OwnerData|null=null;let readErr:unknown=null;try{d=await readOwnerData(o.userId)}catch(e){readErr=e}
  // the projects at the address are unknown too → nothing can be decided safely: the caller retries, nothing is written
  if(!d&&!(o.sibs&&o.sibs.length))throw readErr instanceof Error?readErr:new Error("owner data read failed");
  const sibs=o.sibs&&o.sibs.length?o.sibs:addressSibs(d as OwnerData,o.sid,o.allowed);
  if(sibs.length<2)return {sid:sibs[0]||o.sid,pick:null};
  const holder=sibs.includes(o.sid)?o.sid:sibs[0];
  return {...decide(sibs,d?picksOf(d):null,d?scheduledOn(d,sibs,o.t,o.worker):null,o.t,holder,d?dayProjects(d.statements,sibs,chicagoDay(o.t)):[]),sibs,readFailed:!d};
}
/** The read failed while several projects share the address: the caller must not decide now (retry later). */
export class RetryLater extends Error{constructor(m="owner data read failed, try again"){super(m);this.name="RetryLater"}}
/** Hours of a shift that was opened on `shiftSid`: the list the owner must choose from, or null when they belong to `shiftSid`.
 *  A decision for ANOTHER project than the one the shift holds never writes hours to the shift's project: they wait. */
export function pickForShift(dec:Decision,shiftSid:string):string[]|null{
  if(dec.pick&&dec.pick.length>1)return dec.pick;
  if(dec.sid!==shiftSid)return [...new Set([shiftSid,dec.sid,...(dec.sibs||[])])];
  return null;
}
