// Hours that wait for the owner at an address with several projects: list them by person and day, divide them, remind him.
// Money rule: the parts always add up to the recorded hours; a repeated or simultaneous request never writes hours twice.
import {createHash,randomUUID} from "crypto";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {sendPush} from "@/lib/push";
import {gpsDay,pour,type Part} from "@/lib/gpsDay";
import {RESERVE_MS,casInbox,reserved,unreserved} from "@/lib/inboxCas";

type Row={id:string;token:string;user_id:string;worker:string|null;sid:string;kind:string;payload:Record<string,unknown>|null;created_at:string;applied_at:string|null};
const pickOf=(r:Row)=>Array.isArray(r.payload?.pick)&&(r.payload!.pick as unknown[]).length>1?(r.payload!.pick as unknown[]).map(String):null;
const h2=(x:number)=>Math.round(x*100)/100;

async function waitingRows(uid?:string,sinceIso?:string):Promise<Row[]|null>{
  let q=supabaseAdmin.from("worker_inbox").select("*").eq("kind","hours").is("applied_at",null);
  if(uid)q=q.eq("user_id",uid);
  if(sinceIso)q=q.gte("created_at",sinceIso);
  const {data,error}=await q.order("created_at",{ascending:true}).limit(1000);
  if(error)return null;
  return ((data||[]) as Row[]).filter(r=>pickOf(r));
}
export type WaitGroup={key:string;worker:string;self:boolean;date:string;hours:number;ids:string[];sids:string[];/** records without hours the owner has to check */check:string[]};
export async function waitingGroups(uid:string):Promise<WaitGroup[]|null>{
  const rows=await waitingRows(uid);if(!rows)return null;
  const m=new Map<string,WaitGroup>();
  for(const r of rows){
    const p=r.payload||{};const date=String(p.date||"").slice(0,10)||gpsDay(Date.parse(r.created_at));
    const pick=pickOf(r)!;const key=[r.token,date,[...pick].sort().join(",")].join("|");   // another address the same day is another group
    const g=m.get(key)||{key:"",worker:p.self===true?"Я":String(r.worker||"Помічник"),self:p.self===true,date,hours:0,ids:[],sids:pick,check:[]};
    g.ids.push(r.id);g.hours=h2(g.hours+(Number(p.hours)||0));
    if(!(Number(p.hours)>0)&&p.note)g.check.push(String(p.note).slice(0,300));
    m.set(key,g);
  }
  return [...m.values()].map(g=>({...g,key:g.ids[0]})).sort((a,b)=>b.date.localeCompare(a.date)||Number(b.self)-Number(a.self));
}

/** a stable id per record and project: a repeated write lands on the same record */
const partId=(row:string,sid:string)=>{const x=createHash("sha256").update(row+"|"+sid).digest("hex");
  return `${x.slice(0,8)}-${x.slice(8,12)}-4${x.slice(13,16)}-a${x.slice(17,20)}-${x.slice(20,32)}`};

export type SplitResult={ok:true;records:number}|{ok:false;status:number;error:string};
export async function splitWaiting(uid:string,ids:string[],parts:Part[]):Promise<SplitResult>{
  const uniq=[...new Set(ids)];
  if(!uniq.length||uniq.length>100||!parts.length||parts.length>20||parts.some(p=>!Number.isFinite(p.hours)||p.hours<0))return {ok:false,status:400,error:"bad request"};
  const all=await waitingRows(uid);if(!all)return {ok:false,status:503,error:"read failed, try again"};
  const rows=all.filter(r=>uniq.includes(r.id));
  if(rows.length!==uniq.length)return {ok:false,status:409,error:"changed meanwhile — refresh"};
  // one person, one day, and only the projects these hours may go to
  const p0=rows[0];
  if(rows.some(r=>r.token!==p0.token||String(r.payload?.date||"")!==String(p0.payload?.date||"")))return {ok:false,status:400,error:"different people or days"};
  if(parts.some(p=>rows.some(r=>!pickOf(r)!.includes(p.sid))))return {ok:false,status:400,error:"bad project"};
  const pieces=pour(rows.map(r=>({id:r.id,hours:Number(r.payload?.hours)||0})),parts);
  if(!pieces)return {ok:false,status:400,error:"the parts do not add up"};

  // 1) reserve every record, only in exactly the state that was read above: a request that read before somebody else's division
  //    finds a changed record and stops. The lease columns keep the owner's app and a reopened shift away meanwhile.
  const me=randomUUID(),t0=Date.now(),at=new Date(t0).toISOString();const mine:Row[]=[];
  const mark=(r:Row)=>({...unreserved(r.payload),splitBy:me,splitAt:at});
  const release=async()=>{for(const r of mine)try{await casInbox({...r,payload:mark(r)},{payload:unreserved(r.payload),claimed_at:null,claim_id:null})}catch{/* expires by itself */}};
  try{
    for(const r of rows){
      if(reserved(r.payload,t0)){await release();return {ok:false,status:409,error:"already being saved"}}
      if(!(await casInbox(r,{payload:mark(r),claimed_at:at,claim_id:me}))){await release();return {ok:false,status:409,error:"changed meanwhile — refresh"}}
      mine.push(r);
    }
  }catch{await release();return {ok:false,status:500,error:"not saved"}}
  // 2) the reservation must still be ours: a request that stood still too long never writes over a newer division
  const still=await waitingRows(uid);
  const held=!!still&&Date.now()-t0<30e3&&mine.every(r=>still.some(x=>x.id===r.id&&x.payload?.splitBy===me));
  if(!held){await release();return {ok:false,status:409,error:"changed meanwhile — refresh"}}
  // 3) all pieces in ONE statement: either every project gets its hours or nothing changes
  const byId=new Map(mine.map(r=>[r.id,r]));
  const out=pieces.map(x=>{
    const r=byId.get(x.row)!;const {pick:_p,byDay:_d,shift,splitShift,gap,splitGap,...rest}=unreserved(r.payload);void _p;void _d;
    const divided=pieces.filter(y=>y.row===x.row).length>1;
    // one record per shift and per break in the database: the first piece keeps the key, the others only point to it
    const keys=x.first?{...(shift?{shift}:{}),...(splitShift?{splitShift}:{}),...(gap?{gap}:{}),...(splitGap?{splitGap}:{})}
      :{...(shift||splitShift?{splitShift:shift||splitShift}:{}),...(gap||splitGap?{splitGap:gap||splitGap}:{})};
    return {...r,id:x.first?r.id:partId(r.id,x.sid),sid:x.sid,claimed_at:null,claim_id:null,applied_at:null,
      payload:{...rest,...keys,hours:x.hours,...(divided&&(gap||splitGap)?{gapHours:Number(rest.gapHours)||Number(r.payload?.hours)||0}:{}),
        ...(divided?{note:`${String(rest.note||"").slice(0,400)} · частина зміни, розподілив власник`.trim()}:{})}};
  });
  const {error}=await supabaseAdmin.from("worker_inbox").upsert(out,{onConflict:"id"}).abortSignal(AbortSignal.timeout(10e3));
  if(error){await release();return {ok:false,status:500,error:"not saved"}}
  return {ok:true,records:out.length};
}

// ---------- reminders ----------
const mdy=(d:string)=>`${Number(d.slice(5,7))}/${Number(d.slice(8,10))}`;
async function ask(uid:string,rows:Row[],title:string):Promise<number>{
  const by=new Map<string,number>();
  for(const r of rows){const w=r.payload?.self===true?"Ти":String(r.worker||"Помічник");by.set(w,h2((by.get(w)||0)+(Number(r.payload?.hours)||0)))}
  return await sendPush(uid,{title,body:[...by].map(([w,h])=>h>0?`${w} ${h} год`:`${w}: перевір години`).join(", ")+". Відкрий «Проєкти» і скажи, куди записати.",url:"/?screen=pay",tag:`split-${String(rows[0].payload?.date||"")}`});
}
/** At most ONE evening and ONE morning message per owner and day, whoever comes first (a repeated cron run, or the last person
 *  leaving after it). The mark is an atomic insert (begin_geo_event, primary key token + eid, token = the owner's id) made
 *  BEFORE sending and never taken back: a lost push is not repeated, the card on the Projects screen stays. */
async function once(uid:string,when:"evening"|"morning",day:string):Promise<boolean>{
  const eid=`split-${when}-${day}`;
  const {data,error}=await supabaseAdmin.rpc("begin_geo_event",{p_token:uid,p_eid:eid,p_event:"reminder",p_at:new Date().toISOString()});
  if(error||data!=="new")return false;
  try{await supabaseAdmin.rpc("finish_geo_event",{p_token:uid,p_eid:eid,p_ok:true})}catch{/* the mark stays either way */}
  return true;
}
/** someone at this owner is still on a shift */
async function anyoneOnSite(uid:string):Promise<boolean>{
  const {data,error}=await supabaseAdmin.from("worker_shifts").select("id").eq("user_id",uid).is("end_at",null).limit(1);
  if(error)throw error;return !!(data||[]).length;
}
/** evening (19:00 Chicago): today's hours, once everybody has left; morning: yesterday's hours still not divided, one reminder */
export async function remindSplit(when:"evening"|"morning",now=Date.now()):Promise<number>{
  const day=gpsDay(when==="evening"?now:now-864e5);
  const rows=await waitingRows(undefined,new Date(now-4*864e5).toISOString());if(!rows)return 0;
  const per=new Map<string,Row[]>();
  for(const r of rows)if(String(r.payload?.date||"").slice(0,10)===day)per.set(r.user_id,[...(per.get(r.user_id)||[]),r]);
  let sent=0;
  for(const [uid,list] of per)try{
    if(when==="evening"&&await anyoneOnSite(uid))continue;      // asked when the last one leaves (askSplitAfterClose)
    if(!(await once(uid,when,day)))continue;
    if(await ask(uid,list,when==="evening"?"📍 Розподіли сьогоднішні години":`📍 Години за ${mdy(day)} ще не розподілено`))sent++;
  }catch{/* one owner never stops the others */}
  return sent;
}
/** the last person left after the evening reminder has already run */
export async function askSplitAfterClose(uid:string,now=Date.now()):Promise<void>{
  const hour=Number(new Date(now).toLocaleString("en-US",{timeZone:"UTC",hour:"2-digit",hourCycle:"h23"}));
  if(hour<1||hour>9)return;                                       // before the 01:00 UTC cron (19:00 Chicago): the cron asks
  if(await anyoneOnSite(uid))return;
  const day=gpsDay(now);const rows=(await waitingRows(uid,new Date(now-2*864e5).toISOString()))?.filter(r=>String(r.payload?.date||"").slice(0,10)===day)||[];
  if(rows.length&&await once(uid,"evening",day))await ask(uid,rows,"📍 Розподіли сьогоднішні години");
}
