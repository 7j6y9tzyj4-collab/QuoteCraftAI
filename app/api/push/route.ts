import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {vapidKeys,sendPush} from "@/lib/push";
import {rateOk} from "@/lib/rateLimit";
import {deviceHash} from "@/lib/geoCheck";
import {expoClaim,type ExpoRow} from "@/lib/pushClaim";

export const runtime="nodejs";

// GET — публічний ключ для підписки. POST {sub} — зберегти підписку цього телефону. POST {test:true} — тест. DELETE {endpoint} — вимкнути.
async function owner(req:NextRequest){
  const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!jwt)return null;
  const {data}=await supabaseAdmin.auth.getUser(jwt);
  return data?.user?.id||null;
}
export async function GET(){
  try{return NextResponse.json({publicKey:(await vapidKeys()).publicKey})}
  catch(e){return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500})}
}
export async function POST(req:NextRequest){
  try{
    const uid=await owner(req);if(!uid)return NextResponse.json({error:"Увійди в QuoteMaister"},{status:401});
    const b=await req.json();
    if(b?.test){const n=await sendPush(uid,{title:"🔔 QuoteMaister",body:"Сповіщення працюють. Так прийде, коли Андрій щось додасть.",url:"/",tag:"test"});return NextResponse.json({ok:n>0,sent:n})}
    // застосунок на iPhone: токен Expo замість веб-підписки
    if(b?.expoToken){
      const tok=String(b.expoToken);
      if(!/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,80}\]$/.test(tok))return NextResponse.json({error:"Bad token"},{status:400});
      if(!(await rateOk(`push-reg:${uid}`,20,3600)))return NextResponse.json({error:"too many"},{status:429});
      // захист від переприв'язки: чужий токен (інший акаунт) переписати можна лише з того самого телефона
      const dev=deviceHash(b.device);
      const endpoint="expo:"+tok;
      const {data:ex}=await supabaseAdmin.from("push_subs").select("user_id,sub").eq("endpoint",endpoint).maybeSingle();
      const decision=expoClaim(ex as ExpoRow,uid,dev);
      if(decision==="conflict")return NextResponse.json({error:"This phone is linked to another account"},{status:409});
      // токен помічника (посилання іншого власника) власник собі не забирає
      const {data:wl}=await supabaseAdmin.from("worker_links").select("user_id").eq("expo_token",tok).neq("user_id",uid).limit(1);
      if((wl||[]).length)return NextResponse.json({error:"This phone is linked to a helper of another account"},{status:409});
      const sub={expo:tok,...((dev||(ex as ExpoRow)?.sub?.device)?{device:dev||(ex as ExpoRow)!.sub!.device}:{})};
      const row={endpoint,user_id:uid,sub,ua:String(req.headers.get("user-agent")||"").slice(0,200),created_at:new Date().toISOString()};
      // insert — лише якщо запису ще немає; інакше умовне оновлення того самого власника (без «гонки» upsert)
      const q=decision==="insert"
        ?supabaseAdmin.from("push_subs").insert(row)
        :supabaseAdmin.from("push_subs").update(row).eq("endpoint",endpoint).eq("user_id",(ex as ExpoRow)!.user_id);
      const {error}=await q;
      if(error&&(error as {code?:string}).code==="23505")return NextResponse.json({error:"Try again"},{status:409});
      if(error)throw error;
      return NextResponse.json({ok:true});
    }
    const sub=b?.sub;const endpoint=String(sub?.endpoint||"");
    if(!/^https:\/\//.test(endpoint)||!sub?.keys?.p256dh||!sub?.keys?.auth)return NextResponse.json({error:"Bad subscription"},{status:400});
    // захист від переприв'язки: підписку іншого акаунта можна перезаписати, лише маючи ті самі ключі пристрою (той самий браузер)
    const {data:ex}=await supabaseAdmin.from("push_subs").select("user_id,sub").eq("endpoint",endpoint).maybeSingle();
    if(ex&&(ex as any).user_id!==uid){const k=(ex as any).sub?.keys||{};if(k.p256dh!==sub.keys.p256dh||k.auth!==sub.keys.auth)return NextResponse.json({error:"Subscription belongs to another account"},{status:409})}
    const {error}=await supabaseAdmin.from("push_subs").upsert({endpoint,user_id:uid,sub,ua:String(req.headers.get("user-agent")||"").slice(0,200),created_at:new Date().toISOString()},{onConflict:"endpoint"});
    if(error)throw error;
    return NextResponse.json({ok:true});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500})}
}
export async function DELETE(req:NextRequest){
  const uid=await owner(req);if(!uid)return NextResponse.json({error:"auth"},{status:401});
  const b=await req.json().catch(()=>({}));
  await supabaseAdmin.from("push_subs").delete().eq("user_id",uid).eq("endpoint",String(b?.endpoint||""));
  return NextResponse.json({ok:true});
}
