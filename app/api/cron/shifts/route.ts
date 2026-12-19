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
      // GPS 2.0 (new app): a departure signal that is still waiting for its position, or was left for a check
      let held="";
      try{const {data:ev}=await supabaseAdmin.from("worker_geo_events").select("at,decision,assignment_ref").eq("token",s.token).in("decision",["exit_awaiting_fix","exit_needs_review"]).gte("at",s.start_at).order("at",{ascending:false}).limit(20);
        const e=(ev||[]).find((row:{assignment_ref?:string|null})=>row.assignment_ref?.split(",").includes(s.sid));if(e?.at)held=` Телефон надіслав «пішов» о ${tm(e.at)} без підтвердженої позиції — перевір.`}catch{}
      const url=`/?screen=pay&sid=${encodeURIComponent(s.sid)}`;
      if(h>STALE_H){
        await supabaseAdmin.from("worker_shifts").update({end_at:new Date().toISOString(),hours:0}).eq("id",s.id).is("end_at",null);
        await sendPush(s.user_id,{title:`👷 ${s.worker}${title?` · ${title}`:""}`,body:`⚠️ Не закрив зміну від ${dt(s.start_at)} ${tm(s.start_at)} — закрив автоматично з 0 год. Впиши, скільки він реально працював.`,url,tag:`stale-${s.id}`});
        await sendWorkerPush((link as any)?.expo_token,{title:"⚠️ Зміну закрито автоматично",body:`Ти не натиснув «Закінчив» (почав ${tm(s.start_at)}). Скажи Василю, скільки годин працював.`,url:`/w/${s.token}`});
        closed++;
      }else{
        await sendWorkerPush((link as any)?.expo_token,{title:"⏰ Зміна ще йде",body:`Почав о ${tm(s.start_at)}${title?` · ${title}`:""}. Якщо вже не на роботі — натисни «Закінчив роботу».`,url:`/w/${s.token}`});
        await sendPush(s.user_id,{title:`👷 ${s.worker}${title?` · ${title}`:""}`,body:`⏰ Зміна ще йде з ${tm(s.start_at)} (${Math.round(h*10)/10} год). Нагадав йому закрити.${held}`,url,tag:`open-${s.id}`});
        reminded++;
      }
    }catch{/* одна зміна не ламає решту */}
  }
  return NextResponse.json({ok:true,reminded,closed});
}
