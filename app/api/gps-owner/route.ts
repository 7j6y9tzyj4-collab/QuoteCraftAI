import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {answerGap} from "@/lib/gpsGaps";
import {decideFor,pickForShift} from "@/lib/gpsPick";
import {REVIEW_SENT} from "@/lib/geoReview";
import {splitWaiting,waitingGroups} from "@/lib/gpsSplit";
import {casInbox,gapOf,reserved,unreserved} from "@/lib/inboxCas";

export const runtime="nodejs";
export const maxDuration=30;

// 📍 The owner's GPS decisions (owner only, signed in):
// GET  ?sid=…&sids=a,b                      → breaks of this project (last 14 days) with their answers + the owner-travel setting
//                                             + hours waiting for a project choice at this address (what "resolve" would move)
// POST {action:"gap",id,answer}             → the owner sets / corrects a break's answer ("count" | "skip")
// POST {action:"close",shift,at}            → close a shift whose departure came without a position, at the recorded time
// POST {action:"resolve",sid,sids}          → hours waiting for a project choice at this address go to `sid`
// GET  ?split=1                             → every person's hours waiting to be divided between projects, by day
// POST {action:"split",ids,parts}           → divide these waiting records: parts [{sid,hours}] must add up exactly
// POST {action:"travel",on}                 → count the owner's own trips between visits automatically
// Nothing here changes rounding, rates or finances; recorded hours of other projects are never moved.
const tm=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
const MIN_VISIT_MIN=10,MAX_SHIFT_H=16;
/** the signed-in owner (Supabase JWT in Authorization) */
async function userFromReq(req:NextRequest):Promise<string|null>{
  const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!jwt||jwt.length<20)return null;
  try{const {data}=await supabaseAdmin.auth.getUser(jwt);return data?.user?.id||null}catch{return null}
}

type Waiting={id:string;sid:string;worker?:string|null;payload:Record<string,unknown>|null};
/** not yet applied hours that wait for a choice among `sids` and may go to `sid` — the same list for showing and for moving */
async function waitingFor(uid:string,sid:string,sids:string[]):Promise<Waiting[]|null>{
  const {data,error}=await supabaseAdmin.from("worker_inbox").select("id,sid,worker,payload").eq("user_id",uid).eq("kind","hours").is("applied_at",null).limit(500);
  if(error)return null;
  return ((data||[]) as Waiting[]).filter(r=>{
    const pick=Array.isArray(r.payload?.pick)?(r.payload!.pick as unknown[]).map(String):null;
    if(r.payload?.byDay===true)return false;                               // the day is divided by the owner, never moved as a whole
    return !!pick&&pick.includes(sid)&&pick.every(x=>sids.includes(x));   // only this address's waiting hours
  });
}

export async function GET(req:NextRequest){
  const uid=await userFromReq(req);if(!uid)return NextResponse.json({error:"auth"},{status:401});
  if(req.nextUrl.searchParams.get("split")==="1"){
    const groups=await waitingGroups(uid);
    return groups?NextResponse.json({groups}):NextResponse.json({error:"read failed"},{status:500});
  }
  const sid=String(req.nextUrl.searchParams.get("sid")||"");
  const since=new Date(Date.now()-14*864e5).toISOString();
  let q=supabaseAdmin.from("worker_gaps").select("id,token,sid,worker,from_at,to_at,answer").eq("user_id",uid).gte("from_at",since).order("from_at",{ascending:false}).limit(100);
  if(sid)q=q.eq("sid",sid);
  const {data,error}=await q;if(error)return NextResponse.json({error:"read failed"},{status:500});
  const {data:inb}=await supabaseAdmin.from("worker_inbox").select("payload,applied_at").eq("user_id",uid).eq("kind","hours").gte("created_at",since).limit(1000);
  const byGap=new Map<string,{hours:number;applied:boolean}>();
  for(const r of (inb||[]) as {payload?:{gap?:string;splitGap?:string;hours?:number}|null;applied_at?:string|null}[])if(gapOf(r.payload||null)){
    const id=gapOf(r.payload!),b=byGap.get(id);   // one break may be divided between projects
    byGap.set(id,{hours:Math.round(((b?.hours||0)+(Number(r.payload!.hours)||0))*100)/100,applied:!!b?.applied||!!r.applied_at});
  }
  const gaps=((data||[]) as {id:string;sid:string;worker:string|null;from_at:string;to_at:string;answer:string|null}[]).map(g=>({id:g.id,sid:g.sid,worker:g.worker||"",from:g.from_at,to:g.to_at,
    min:Math.round((Date.parse(g.to_at)-Date.parse(g.from_at))/60e3),answer:g.answer,hours:byGap.get(g.id)?.hours??null,applied:byGap.get(g.id)?.applied??false}));
  let travel:boolean|null=null;
  try{const {data:gs,error:ge}=await supabaseAdmin.from("geo_settings").select("owner_travel,person,domain").eq("user_id",uid);
    if(!ge)travel=((gs||[]) as {owner_travel?:unknown;person?:unknown;domain?:unknown}[]).some(r=>r.domain==="renovation"&&(r.person==null||r.person==="")&&r.owner_travel===true);}catch{}
  const sids=String(req.nextUrl.searchParams.get("sids")||"").split(",").filter(Boolean);
  const wait=sid&&sids.includes(sid)?await waitingFor(uid,sid,sids):[];
  const waiting=(wait||[]).map(r=>({id:r.id,worker:r.worker||"",date:String(r.payload?.date||""),hours:Number(r.payload?.hours)||0}));
  return NextResponse.json({gaps,travel,waiting});   // travel null → the setting is not available yet (migration not applied)
}

export async function POST(req:NextRequest){
  const uid=await userFromReq(req);if(!uid)return NextResponse.json({error:"auth"},{status:401});
  const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
  const action=String(b?.action||"");

  if(action==="gap"){
    const answer=String(b?.answer||"");if(answer!=="count"&&answer!=="skip")return NextResponse.json({error:"bad answer"},{status:400});
    const {data:g}=await supabaseAdmin.from("worker_gaps").select("id,token,answer,user_id").eq("id",String(b?.id||"")).maybeSingle();
    if(!g||(g as {user_id:string}).user_id!==uid)return NextResponse.json({error:"not found"},{status:404});
    const cur=(g as {answer:string|null}).answer;
    if(cur===answer)return NextResponse.json({ok:true});
    const r=await answerGap({token:(g as {token:string}).token,gapId:(g as {id:string}).id,count:answer==="count",by:"owner",from:cur});
    if(!r.ok)return NextResponse.json({error:"not saved"},{status:500});
    if(r.ignored)return NextResponse.json({error:"changed meanwhile — refresh"},{status:409});
    return NextResponse.json({ok:true,hours:r.hours??null,applied:r.applied??false});
  }

  if(action==="close"){
    // the departure came without a position; the owner confirms (or corrects) the time — never written without him
    const at=Date.parse(String(b?.at||""));
    const {data:s}=await supabaseAdmin.from("worker_shifts").select("id,token,user_id,sid,start_at,end_at").eq("id",String(b?.shift||"")).maybeSingle();
    const sh=s as {id:string;token:string;user_id:string;sid:string;start_at:string;end_at:string|null}|null;
    if(!sh||sh.user_id!==uid)return NextResponse.json({error:"not found"},{status:404});
    if(sh.end_at)return NextResponse.json({ok:true,already:true});
    const start=Date.parse(sh.start_at);
    if(!Number.isFinite(at)||at<=start||at>Date.now()+60e3)return NextResponse.json({error:"bad time"},{status:400});
    const hrsRaw=(at-start)/3600e3;
    const hours=hrsRaw*60<MIN_VISIT_MIN?0:Math.min(MAX_SHIFT_H,Math.round(hrsRaw*4)/4);   // the same rule as an automatic close
    const {data:link,error:le}=await supabaseAdmin.from("worker_links").select("self,worker,projects").eq("token",sh.token).maybeSingle();
    if(le)return NextResponse.json({error:"read failed"},{status:500});
    const l=(link||{}) as {self?:boolean;worker?:string;projects?:unknown};
    // the SAME project rule as an automatic close: several projects and no choice at the start → the hours wait (pick)
    let dec;try{dec=await decideFor({userId:uid,worker:l.self?null:String(l.worker||""),sid:sh.sid,t:start,allowed:l.self?null:Array.isArray(l.projects)?(l.projects as unknown[]).map(String):null})}
    catch{return NextResponse.json({error:"read failed, try again"},{status:503})}   // never guess the project
    const endIso=new Date(at).toISOString();
    const date=new Date(start).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
    const pick=pickForShift(dec,sh.sid);   // a decision for another project than the shift holds → waits, never the shift's project
    const inbox=hours>0?{...(l.self?{self:true}:{}),...(pick?{pick,...(dec.byDay?{byDay:true}:{})}:{}),date,hours,note:`✍️ закрито власником: ${tm(sh.start_at)}–${tm(endIso)} (виїзд без підтвердженої позиції)`}:null;
    const {data:ok,error}=await supabaseAdmin.rpc("close_shift",{p_shift:sh.id,p_end:endIso,p_hours:hours,p_inbox:inbox});
    if(error)return NextResponse.json({error:"not saved"},{status:500});
    // the doubtful departures of this shift are settled — not announced again
    try{const {data:ev}=await supabaseAdmin.from("worker_geo_events").select("eid,decision,reason,assignment_ref").eq("token",sh.token).eq("event","exit").gte("at",sh.start_at).lte("at",endIso).limit(50);
      for(const e of (ev||[]) as {eid:string;decision:string;reason:string|null;assignment_ref?:string|null}[])
        if(String(e.assignment_ref||"").split(",").includes(sh.sid)&&!String(e.reason||"").startsWith(REVIEW_SENT))
          await supabaseAdmin.from("worker_geo_events").update({reason:REVIEW_SENT+"closed by the owner · "+(e.reason||"")}).eq("token",sh.token).eq("eid",e.eid);
    }catch{}
    return NextResponse.json({ok:ok===true,hours});
  }

  if(action==="resolve"){
    const sid=String(b?.sid||"");const sids=Array.isArray(b?.sids)?(b!.sids as unknown[]).map(String):[];
    if(!sid||!sids.includes(sid))return NextResponse.json({error:"bad project"},{status:400});
    const rows=await waitingFor(uid,sid,sids);
    if(!rows)return NextResponse.json({error:"read failed"},{status:500});
    let moved=0;
    for(const r of rows){
      if(reserved(r.payload as Record<string,unknown>))continue;              // being divided right now
      const {pick:_drop,...rest}=unreserved(r.payload as Record<string,unknown>);void _drop;
      try{if(await casInbox(r,{sid,payload:rest}))moved++}                    // only if it is still exactly as read
      catch{return NextResponse.json({error:"not saved",moved},{status:500})}   // the rest still waits; safe to repeat
    }
    return NextResponse.json({ok:true,moved});
  }

  if(action==="split"){
    const ids=Array.isArray(b?.ids)?(b!.ids as unknown[]).map(String):[];
    const parts=(Array.isArray(b?.parts)?(b!.parts as {sid?:unknown;hours?:unknown}[]):[]).map(p=>({sid:String(p?.sid||""),hours:Number(p?.hours)}));
    const r=await splitWaiting(uid,ids,parts);
    return r.ok?NextResponse.json({ok:true,records:r.records}):NextResponse.json({error:r.error},{status:r.status});
  }

  if(action==="travel"){
    const on=b?.on===true;
    const {data:rows,error:re}=await supabaseAdmin.from("geo_settings").select("id,owner_travel,person,domain").eq("user_id",uid);
    if(re)return NextResponse.json({error:"migration needed"},{status:409});
    const row=((rows||[]) as {id?:string;person?:unknown;domain?:unknown}[]).find(r=>r.domain==="renovation"&&(r.person==null||r.person===""));
    const {error}=row?.id?await supabaseAdmin.from("geo_settings").update({owner_travel:on}).eq("id",row.id)
      :await supabaseAdmin.from("geo_settings").insert({user_id:uid,domain:"renovation",person:null,owner_travel:on});
    if(error)return NextResponse.json({error:"migration needed"},{status:409});
    return NextResponse.json({ok:true,on});
  }
  return NextResponse.json({error:"bad action"},{status:400});
}
