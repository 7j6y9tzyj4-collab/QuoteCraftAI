import {HOLD_MS,REVIEW_DECISIONS} from "@/lib/geo-core";
import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {sendPush,sendWorkerPush,statementTitle} from "@/lib/push";

export const runtime="nodejs";
export const maxDuration=60;

// ⏰ Незакриті зміни помічників (Vercel Cron щовечора о 19:00 Chicago, див. vercel.json):
// • зміна ще йде → нагадування помічнику (push у застосунок) і власнику;
// • зміна відкрита понад STALE_H → закриваємо з 0 год і просимо власника вписати реальні години.
const STALE_H=14;
const tm=(iso:string)=>new Date(iso).toLocaleTimeString("en-US",{timeZone:"America/Chicago",hour:"numeric",minute:"2-digit"});
const dt=(iso:string)=>new Date(iso).toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"numeric",day:"numeric"});

// A missing arrival may have no shift, or a later short visit may already be closed.
// Read transport decisions, never shadow predictions. No new columns required in off mode.
const SENT="[review sent] ";
const LEASE=/^\[review (\d+)\] /;
type Unresolved={token:string;eid:string;event:string;at:string|null;created_at:string;decision:string;reason:string|null};
async function remindUnresolved(){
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
    const {data:link}=await supabaseAdmin.from("worker_links").select("user_id,worker").eq("token",token).maybeSingle();
    if(!link?.user_id)continue;
    // A short claim prevents overlapping cron runs from notifying twice. Only
    // the diagnostic reason is leased; a delayed measurement can still resolve the event.
    const rows:Unresolved[]=[];
    const lease="[review "+Date.now()+"] ";
    for(const row of candidates){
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
    const sent=await sendPush(link.user_id,{title:"📍 "+link.worker+" · перевір години",
      body:"Непідтверджені GPS-події — "+items.slice(0,3).join(", ")+(items.length>3?" та ще "+(items.length-3):"")+". Звір із записаними годинами.",
      url:"/?screen=pay",tag:"geo-review-"+rows[0].eid});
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

export async function GET(req:NextRequest){
  const secret=process.env.CRON_SECRET||"";
  if(secret.length<16||req.headers.get("authorization")!==`Bearer ${secret}`)return NextResponse.json({error:"unauthorized"},{status:401});
  const {data}=await supabaseAdmin.from("worker_shifts").select("id,token,user_id,sid,worker,start_at").is("end_at",null).limit(500);
  let reminded=0,closed=0;
  for(const s of (data||[]) as any[]){
    try{
      const {data:link}=await supabaseAdmin.from("worker_links").select("token,expo_token").eq("token",s.token).maybeSingle();
      const title=await statementTitle(s.user_id,s.sid);
      const h=(Date.now()-new Date(s.start_at).getTime())/3600e3;
      const url=`/?screen=pay&sid=${encodeURIComponent(s.sid)}`;
      if(h>STALE_H){
        await supabaseAdmin.from("worker_shifts").update({end_at:new Date().toISOString(),hours:0}).eq("id",s.id).is("end_at",null);
        await sendPush(s.user_id,{title:`👷 ${s.worker}${title?` · ${title}`:""}`,body:`⚠️ Не закрив зміну від ${dt(s.start_at)} ${tm(s.start_at)} — закрив автоматично з 0 год. Впиши, скільки він реально працював.`,url,tag:`stale-${s.id}`});
        await sendWorkerPush((link as any)?.expo_token,{title:"⚠️ Зміну закрито автоматично",body:`Ти не натиснув «Закінчив» (почав ${tm(s.start_at)}). Скажи Василю, скільки годин працював.`,url:`/w/${s.token}`});
        closed++;
      }else{
        await sendWorkerPush((link as any)?.expo_token,{title:"⏰ Зміна ще йде",body:`Почав о ${tm(s.start_at)}${title?` · ${title}`:""}. Якщо вже не на роботі — натисни «Закінчив роботу».`,url:`/w/${s.token}`});
        await sendPush(s.user_id,{title:`👷 ${s.worker}${title?` · ${title}`:""}`,body:`⏰ Зміна ще йде з ${tm(s.start_at)} (${Math.round(h*10)/10} год). Нагадав йому закрити.`,url,tag:`open-${s.id}`});
        reminded++;
      }
    }catch{/* одна зміна не ламає решту */}
  }
  const reviews=await remindUnresolved();
  return NextResponse.json({ok:true,reminded,closed,reviews});
}
