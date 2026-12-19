import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {statementStatus,type Statement} from "@/lib/statement";

// The owner's sites: projects "In progress" and those in today's schedule (Chicago), one per address — the one in today's
// schedule, else the first "In progress". Used by the owner reminders (/api/owner-geo) and, from GPS-7a, by the owner's
// GPS zones (self link). Addresses only — coordinates are looked up by the caller.
// `sid` is the one the reminders use (unchanged); `sids` lists EVERY project at that address that is in progress or scheduled
// today — the owner's GPS uses all of them, and a visit at an address with several projects waits for the owner to pick one.
// A read error throws (never "no sites"): the GPS route then answers 5xx and the phone keeps and retries its event.
export type OwnerSite={sid:string;sids:string[];title:string;address:string;today:boolean};
const n=(s:string)=>String(s||"").trim().toLowerCase();
export async function ownerSites(uid:string):Promise<OwnerSite[]>{
  const [{data:st,error:e1},{data:cl,error:e2},{data:set,error:e3}]=await Promise.all([
    supabaseAdmin.from("user_statements").select("statements").eq("user_id",uid).maybeSingle(),
    supabaseAdmin.from("user_clients").select("data").eq("user_id",uid),
    supabaseAdmin.from("user_settings").select("schedule").eq("user_id",uid).maybeSingle(),
  ]);
  if(e1||e2||e3)throw new Error("owner sites read failed");
  const clients=((cl||[]) as {data:{name?:string;address?:string}}[]).map(c=>c.data||{});
  const list=((st?.statements||[]) as Statement[]).filter(s=>s&&s.id&&!(s as {own?:boolean}).own);
  // сьогодні в графіку (за Чикаго)
  const today=new Date().toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
  type J={sid?:string;client?:string;start?:string;days?:number;sat?:boolean};
  const sch=set?.schedule as unknown;
  const jobs=(Array.isArray(sch)?sch:Array.isArray((sch as {jobs?:unknown[]}|null)?.jobs)?(sch as {jobs:unknown[]}).jobs:[]) as J[];
  // кінець роботи: робочі дні без неділі (і без суботи, якщо не позначено) — як у графіку
  const endOf=(j:J)=>{const d=new Date(String(j.start)+"T12:00:00");let left=Math.max(1,Math.ceil(Number(j.days)||1));for(let g=0;g<400;g++){const w=d.getDay();if(w!==0&&(w!==6||j.sat)){left--;if(left<=0)break}d.setDate(d.getDate()+1)}return d.toLocaleDateString("sv-SE")};
  const todaySids=new Set<string>(),todayClients=new Set<string>();
  for(const j of jobs)if(j.start&&String(j.start)<=today&&endOf(j)>=today){if(j.sid)todaySids.add(String(j.sid));if(j.client)todayClients.add(n(String(j.client)))}
  // одна зона на адресу: id = проєкт (той, що сьогодні в графіку, інакше перший «В роботі»)
  const byAddr=new Map<string,{address:string;sid:string;title:string;today:boolean;sids:string[]}>();
  for(const s of list){
    const inToday=todaySids.has(s.id)||todayClients.has(n(s.client));
    if(!inToday&&statementStatus(s)!=="active")continue;
    const address=String((s as {address?:string}).address||clients.find(c=>n(c.name||"")===n(s.client))?.address||"");
    const k=n(address);if(k.length<5)continue;
    const cur=byAddr.get(k);const sids=[...(cur?.sids||[]),s.id];
    if(!cur||(inToday&&!cur.today))byAddr.set(k,{address,sid:s.id,title:String(s.client||s.project||"клієнт"),today:inToday,sids});
    else cur.sids=sids;
  }
  return [...byAddr.values()].sort((a,b)=>Number(b.today)-Number(a.today)).slice(0,15).map(g=>({sid:g.sid,sids:g.sids,title:g.title,address:g.address,today:g.today}));
}

/** every project at an address → the GPS groups them into one zone whose id lists them all (a visit there then waits for the
 *  owner to pick the project); pure */
export function ownerZoneProjects(sites:OwnerSite[]){
  return {projects:sites.flatMap(s=>s.sids.map(sid=>({sid,client:s.title,project:"",address:s.address,days:[] as {date:string}[]}))),
    today:sites.filter(s=>s.today).flatMap(s=>s.sids.map(sid=>({sid,client:s.title,title:"",address:s.address,phone:""})))};
}
