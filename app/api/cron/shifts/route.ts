import {remindUnresolved} from "@/lib/geoReview";
import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {sendPush,sendWorkerPush,statementTitle} from "@/lib/push";
import {backupProblem} from "@/lib/backup";
import {ADMIN_IDS} from "@/lib/aiGuard";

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
  // 💾 чи зробилась нічна копія — перевіряє не саме резервування, а це вечірнє завдання
  let backup:string|null=null;
  try{backup=await backupProblem(supabaseAdmin)}catch{backup="Не вдалося перевірити резервну копію."}
  if(backup)for(const a of ADMIN_IDS)try{await sendPush(a,{title:"💾 Резервна копія: є проблема",body:backup,url:"/?screen=prices",tag:"backup"})}catch{/* tomorrow */}
  const {data}=await supabaseAdmin.from("worker_shifts").select("id,token,user_id,sid,worker,start_at").is("end_at",null).limit(500);
  let reminded=0,closed=0;
  for(const s of (data||[]) as any[]){
    try{
      const {data:link}=await supabaseAdmin.from("worker_links").select("*").eq("token",s.token).maybeSingle();
      if((link as {self?:boolean;self_live_since?:string|null}|null)?.self&&!(link as {self_live_since?:string|null}).self_live_since)continue;   // owner GPS in test mode: never closed/credited here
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
  return NextResponse.json({ok:true,reminded,closed,reviews,backupOk:!backup});
}
