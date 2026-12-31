import {HOLD_MS,REVIEW_DECISIONS,shiftCovers,enterReviewSkip,type ShiftSpan} from "@/lib/geo-core";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {sendPush,sendWorkerPush,statementTitle} from "@/lib/push";

const tm=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
const dt=(iso:string)=>new Date(iso).toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric"});

// A missing arrival may have no shift, or a later short visit may already be closed.
// Read transport decisions, never shadow predictions. No new columns required in off mode.
export const REVIEW_SENT="[review sent] ";
const SENT=REVIEW_SENT;
const LEASE=/^\[review (\d+)\] /;
type Unresolved={token:string;eid:string;event:string;at:string|null;created_at:string;decision:string;reason:string|null};
async function refOf(token:string,eid:string):Promise<string[]|null>{
  const {data:er,error:e1}=await supabaseAdmin.from("worker_geo_events").select("assignment_ref").eq("token",token).eq("eid",eid).maybeSingle();
  if(e1)return null;                                    // cannot tell (old schema)
  const ref=String((er as {assignment_ref?:string|null}|null)?.assignment_ref||"");
  return ref?ref.split(","):[];
}
async function shiftsBefore(token:string,at:string,sids?:string[]):Promise<ShiftSpan[]>{
  let q=supabaseAdmin.from("worker_shifts").select("id,sid,start_at,end_at,start_verified").eq("token",token);
  if(sids)q=q.in("sid",sids);
  const {data,error}=await q.lte("start_at",at).order("start_at",{ascending:false}).limit(50);
  if(error)throw error;
  return (data||[]) as ShiftSpan[];
}
type Covering=ShiftSpan&{id?:string};
/** true / the covering shift — the exit belongs to a shift of THAT site on at that moment; false — it does not */
async function exitMatchesShift(token:string,row:Unresolved):Promise<boolean|Covering>{
  const ref=await refOf(token,row.eid);
  if(ref==null)return true;                             // cannot tell (old schema) → keep the previous behaviour
  if(!ref.length)return false;                          // no site recorded → not attributable to any shift
  const at=row.at||row.created_at;
  const list=await shiftsBefore(token,at,ref);
  if(!shiftCovers(Date.parse(at),list,ref))return false;
  const t=Date.parse(at);
  return (list as Covering[]).find(s=>ref.includes(s.sid)&&Date.parse(s.start_at)<=t&&(!s.end_at||Date.parse(s.end_at)>=t))||true;
}
/** One proposal to the owner for a departure without a position while its shift is still open. Nothing is written to the shift.
 *  Leased, so the quick notice and a review run never send it twice; not delivered → the lease is released for the next run. */
async function proposeClose(link:{user_id:string;worker:string},row:Unresolved,shift:{id:string;sid:string;start_at:string},quick:boolean):Promise<boolean>{
  const stamp=row.reason?.match(LEASE);
  if(stamp&&Date.now()-Number(stamp[1])<120_000)return false;
  const reason=(row.reason||"").replace(LEASE,"");const lease="[review "+Date.now()+"] ";
  const set=(to:string|null,from:string|null)=>{const q=supabaseAdmin.from("worker_geo_events").update({reason:to}).eq("token",row.token).eq("eid",row.eid).eq("decision",row.decision);
    return (from==null?q.is("reason",null):q.eq("reason",from)).select("eid")};
  const {data:won}=await set(lease+reason,row.reason);
  if(!won?.length)return false;
  const t=row.at||row.created_at;const title=await statementTitle(link.user_id,shift.sid);const at=title?" · "+title:"";
  const url="/?screen=pay&sid="+encodeURIComponent(shift.sid)+"&tab=crew&gpsclose="+encodeURIComponent(shift.id)+"&at="+encodeURIComponent(t);
  let sent=0;try{sent=await sendPush(link.user_id,quick
    ?{title:"📍 "+link.worker+at+" · схоже, виїхав",body:`Близько ${tm(t)}, без точної позиції. Зміна від ${tm(shift.start_at)} ще йде (${hm(Date.parse(t)-Date.parse(shift.start_at))}). Закінчив — відкрий і закрий. Поїхав по матеріал — нічого не роби.`,url,tag:"geo-close-"+shift.id}
    :{title:"📍 "+link.worker+at+" · закрити зміну?",
      body:`Виїзд без підтвердженої позиції. Почав ${dt(shift.start_at)} ${tm(shift.start_at)}, ймовірно закінчив ${tm(t)} — ${hm(Date.parse(t)-Date.parse(shift.start_at))}. Відкрий, щоб закрити цим часом або виправити.`,url,tag:"geo-close-"+shift.id})}catch{/* retried next run */}
  await set(sent?SENT+"close proposed · "+reason:row.reason==null?null:reason,lease+reason);
  return sent>0;
}
/** How long the phone gets to send its position before the owner is told about an unconfirmed departure */
export const EXIT_NOTICE_MS=150_000;
/** A few minutes after a departure without a position: still unconfirmed, the shift still open, nobody came back → tell the owner now.
 *  Anything else (or an error) stays for the evening/morning review. Helpers only; never touches a shift or hours. */
export async function noticeUnconfirmedExit(token:string,eid:string):Promise<boolean>{
  const {data:r,error}=await supabaseAdmin.from("worker_geo_events").select("token,eid,event,at,created_at,decision,reason").eq("token",token).eq("eid",eid).eq("status","processed").maybeSingle();
  const row=r as Unresolved|null;
  if(error||!row||row.event!=="exit"||row.decision!=="exit_awaiting_fix"||row.reason?.startsWith(SENT))return false;
  const {data:l}=await supabaseAdmin.from("worker_links").select("*").eq("token",token).maybeSingle();
  const link=l as {user_id?:string;worker:string;self?:boolean;revoked?:boolean}|null;
  if(!link?.user_id||link.self||link.revoked)return false;
  const match=await exitMatchesShift(token,row);
  if(!match||typeof match!=="object"||match.end_at||!match.id)return false;
  const {data:back,error:be}=await supabaseAdmin.from("worker_geo_events").select("eid,assignment_ref").eq("token",token).eq("event","enter").gt("at",row.at||row.created_at).limit(50);
  if(be||((back||[]) as {assignment_ref?:string|null}[]).some(e=>String(e.assignment_ref||"").split(",").includes(match.sid)))return false;
  return proposeClose({user_id:link.user_id,worker:link.worker},row,{id:match.id,sid:match.sid,start_at:match.start_at},true);
}
const hm=(ms:number)=>{const m=Math.max(0,Math.round(ms/60e3));return `${Math.floor(m/60)} год ${m%60} хв`};
/** An unconfirmed arrival already explained by the shifts at that moment (see enterReviewSkip) — diagnostics, not a reminder. */
async function enterExplained(token:string,row:Unresolved):Promise<"recorded"|"elsewhere"|null>{
  const ref=await refOf(token,row.eid);
  if(!ref?.length)return null;                          // unknown site → still reported (never hide a real missed arrival)
  const at=row.at||row.created_at;
  return enterReviewSkip(Date.parse(at),ref,await shiftsBefore(token,at));
}
export async function remindUnresolved(){
  const cutoff=new Date(Date.now()-HOLD_MS).toISOString();
  const {data,error}=await supabaseAdmin.from("worker_geo_events")
    .select("token,eid,event,at,created_at,decision,reason").eq("status","processed")
    .in("decision",REVIEW_DECISIONS).lte("created_at",cutoff).order("created_at",{ascending:false}).limit(1000);
  if(error)throw error;
  const groups=new Map<string,Unresolved[]>();
  for(const row of (data||[]) as Unresolved[]){
    if(row.reason?.startsWith(SENT))continue;
    const group=groups.get(row.token)||[];
    group.push(row);
    groups.set(row.token,group);
  }
  let reviews=0;
  for(const [token,candidates] of groups){
    const {data:link}=await supabaseAdmin.from("worker_links").select("*").eq("token",token).maybeSingle();
    if(!link?.user_id||((link as {self?:boolean}).self&&!(link as {self_live_since?:string|null}).self_live_since))continue;   // owner GPS in test mode: never reviewed as hours
    // A short claim prevents overlapping cron runs from notifying twice. Only
    // the diagnostic reason is leased; a delayed measurement can still resolve the event.
    const rows:Unresolved[]=[];
    const lease="[review "+Date.now()+"] ";
    for(const row of candidates){
      // a departure is the owner's business only if it belongs to a shift of THAT site that was open at that moment;
      // an exit from another site, or with no shift at all, is diagnostics only — marked once, never announced
      const match=row.event==="exit"?await exitMatchesShift(token,row):null;
      // a departure without a position while its shift is still open: ONE proposal to the owner — close at the recorded time
      // (or correct it). Nothing is written until he confirms.
      if(match&&typeof match==="object"&&!match.end_at&&match.id&&/^exit_awaiting_fix/.test(row.decision)){
        if(await proposeClose(link,row,{id:match.id,sid:match.sid,start_at:match.start_at},false))reviews++;
        continue;
      }
      if(row.event==="exit"&&!match){
        const q=supabaseAdmin.from("worker_geo_events").update({reason:SENT+"no matching shift · "+(row.reason||"")})
          .eq("token",token).eq("eid",row.eid).eq("decision",row.decision);
        await (row.reason==null?q.is("reason",null):q.eq("reason",row.reason));
        continue;
      }
      // an unconfirmed arrival while the person was already counted — here, or on a confirmed shift at another site that
      // went on after it — is diagnostics only. With nothing explaining it, it is still reported (a real missed arrival).
      const why=row.event==="enter"?await enterExplained(token,row):null;
      if(why){
        const q=supabaseAdmin.from("worker_geo_events").update({reason:SENT+(why==="recorded"?"arrival already recorded · ":"on a shift at another site · ")+(row.reason||"")})
          .eq("token",token).eq("eid",row.eid).eq("decision",row.decision);
        await (row.reason==null?q.is("reason",null):q.eq("reason",row.reason));
        continue;
      }
      const stamp=row.reason?.match(LEASE);
      if(stamp&&Date.now()-Number(stamp[1])<120_000)continue;
      const reason=(row.reason||"").replace(LEASE,"");
      const q=supabaseAdmin.from("worker_geo_events").update({reason:lease+reason})
        .eq("token",token).eq("eid",row.eid).eq("decision",row.decision);
      const {data:claimed}=await (row.reason==null?q.is("reason",null):q.eq("reason",row.reason)).select("eid");
      if(claimed?.length)rows.push({...row,reason});
    }
    if(!rows.length)continue;
    const items=rows.reverse().map(r=>{
      const t=r.at||r.created_at;
      return (r.event==="enter"?"приїзд":"виїзд")+" "+dt(t)+" "+tm(t);
    });
    // A summary can cover multiple addresses. Link to a project only when every
    // claimed event refers to the same unambiguous assignment. Older schemas
    // have no assignment_ref; a lookup failure must never prevent the alert.
    let sid="",title="";
    try{
      const {data:refs}=await supabaseAdmin.from("worker_geo_events").select("assignment_ref")
        .eq("token",token).in("eid",rows.map(r=>r.eid));
      const ref=refs?.[0]?.assignment_ref;
      if(ref&&!ref.includes(",")&&refs?.length===rows.length&&refs.every((r:{assignment_ref?:string|null})=>r.assignment_ref===ref)){
        const label=await statementTitle(link.user_id,ref);
        if(label){sid=ref;title=" · "+label}
      }
    }catch{/* use the general payments screen */}
    let sent=0;try{sent=await sendPush(link.user_id,{title:"📍 "+link.worker+title+" · перевір години",
      body:"Непідтверджені GPS-події — "+items.slice(0,3).join(", ")+(items.length>3?" та ще "+(items.length-3):"")+". Звір із записаними годинами.",
      url:sid?"/?screen=pay&sid="+encodeURIComponent(sid):"/?screen=pay",tag:"geo-review-"+rows[0].eid})}catch{/* retried on the next run */}
    if(!sent)continue; // no subscription or delivery failed: retry on the next run
    reviews++;
    // Preserve the original decision for late, timely measurements. Never replay a
    // crashed claim: the shift may already have been written before the interruption.
    for(const row of rows){
      await supabaseAdmin.from("worker_geo_events").update({reason:SENT+(row.reason||"")})
        .eq("token",token).eq("eid",row.eid).eq("decision",row.decision).eq("reason",lease+row.reason);
    }
  }
  return reviews;
}


/** Morning: ONE reminder per helper for yesterday's unanswered breaks (the cron runs once a morning, so a break is reminded
 *  once). The owner's own breaks are never asked about (he sees them in Payments). */
export async function remindGaps(now=Date.now()){
  const day=(t:number|string)=>new Date(t).toLocaleDateString("sv-SE",{timeZone:"America/Chicago"});
  const yesterday=day(now-864e5);
  const {data,error}=await supabaseAdmin.from("worker_gaps").select("token,from_at,to_at").is("answer",null)
    .gte("from_at",new Date(now-3*864e5).toISOString()).limit(500);
  if(error)throw error;
  const per=new Map<string,number>();
  for(const g of (data||[]) as {token:string;from_at:string}[])if(day(g.from_at)===yesterday)per.set(g.token,(per.get(g.token)||0)+1);
  let sent=0;
  for(const [token,count] of per){
    const {data:link}=await supabaseAdmin.from("worker_links").select("expo_token,self,revoked").eq("token",token).maybeSingle();
    const l=link as {expo_token?:string|null;self?:boolean;revoked?:boolean}|null;
    if(!l||l.self||l.revoked||!l.expo_token)continue;
    try{await sendWorkerPush(l.expo_token,{title:"⏸ Перерви за вчора",body:`${count===1?"Одна перерва":count+" перерви"} без відповіді. Відкрий і скажи: по роботі чи особисте?`,url:`/w/${token}`});sent++}catch{}
  }
  return sent;
}
