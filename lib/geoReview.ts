import {HOLD_MS,REVIEW_DECISIONS} from "@/lib/geo-core";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {sendPush,statementTitle} from "@/lib/push";

const tm=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
const dt=(iso:string)=>new Date(iso).toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric"});

// A missing arrival may have no shift, or a later short visit may already be closed.
// Read transport decisions, never shadow predictions. No new columns required in off mode.
export const REVIEW_SENT="[review sent] ";
const SENT=REVIEW_SENT;
const LEASE=/^\[review (\d+)\] /;
type Unresolved={token:string;eid:string;event:string;at:string|null;created_at:string;decision:string;reason:string|null};
async function exitMatchesShift(token:string,row:Unresolved):Promise<boolean>{
  const {data:er,error:e1}=await supabaseAdmin.from("worker_geo_events").select("assignment_ref").eq("token",token).eq("eid",row.eid).maybeSingle();
  if(e1)return true;                                    // cannot tell (old schema) → keep the previous behaviour
  const ref=String((er as {assignment_ref?:string|null}|null)?.assignment_ref||"");
  if(!ref)return false;                                 // no site recorded → not attributable to any shift
  const at=row.at||row.created_at;
  const {data:sh,error:e2}=await supabaseAdmin.from("worker_shifts").select("start_at,end_at").eq("token",token).in("sid",ref.split(",")).lte("start_at",at).limit(50);
  if(e2)throw e2;
  const t=Date.parse(at);
  return ((sh||[]) as {end_at?:string|null}[]).some(s=>!s.end_at||Date.parse(s.end_at)>=t);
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
      if(row.event==="exit"&&!(await exitMatchesShift(token,row))){
        const q=supabaseAdmin.from("worker_geo_events").update({reason:SENT+"no matching shift · "+(row.reason||"")})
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

