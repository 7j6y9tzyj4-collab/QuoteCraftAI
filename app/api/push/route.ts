import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {vapidKeys,sendPush} from "@/lib/push";
import {recentPushes} from "@/lib/pushLog";
import {rateOk} from "@/lib/rateLimit";
import {deviceHash} from "@/lib/geoCheck";

export const runtime="nodejs";

// GET — публічний ключ для підписки. POST {sub} — зберегти підписку цього телефону. POST {test:true} — тест. DELETE {endpoint} — вимкнути.
async function owner(req:NextRequest){
  const jwt=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
  if(!jwt)return null;
  const {data}=await supabaseAdmin.auth.getUser(jwt);
  return data?.user?.id||null;
}
export async function GET(req:NextRequest){
  // ?log=1 — останні сповіщення цього користувача і чи їх прийнято
  if(req.nextUrl.searchParams.get("log")){
    const uid=await owner(req);if(!uid)return NextResponse.json({error:"auth"},{status:401});
    const log=await recentPushes(supabaseAdmin,fetch,uid).catch(()=>null);
    return log?NextResponse.json({log}):NextResponse.json({error:"try again"},{status:503});
  }
  try{return NextResponse.json({publicKey:(await vapidKeys()).publicKey})}
  catch(e){return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500})}
}
export async function POST(req:NextRequest){
  try{
    const uid=await owner(req);if(!uid)return NextResponse.json({error:"Увійди в QuoteMaister"},{status:401});
    const b=await req.json();
    if(b?.test){const n=await sendPush(uid,{title:"🔔 QuoteMaister",body:"Сповіщення працюють. Так прийде, коли Андрій щось додасть.",url:"/",tag:"test"});return NextResponse.json({ok:n>0,sent:n})}
    const ua=String(req.headers.get("user-agent")||"").slice(0,200);
    if(!(await rateOk(`push-reg:${uid}`,20,3600)))return NextResponse.json({error:"too many"},{status:429});
    // власність токена перевіряється і записується в базі атомарно (одне блокування на токен/підписку),
    // разом з токенами помічників (worker_links) — див. claim_push_endpoint
    let endpoint:string,sub:Record<string,unknown>;
    if(b?.expoToken){ // застосунок на iPhone: токен Expo замість веб-підписки
      const tok=String(b.expoToken);
      if(!/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{10,80}\]$/.test(tok))return NextResponse.json({error:"Bad token"},{status:400});
      endpoint="expo:"+tok;sub={expo:tok};
    }else{
      const s0=b?.sub;endpoint=String(s0?.endpoint||"");
      if(!/^https:\/\//.test(endpoint)||typeof s0?.keys?.p256dh!=="string"||typeof s0?.keys?.auth!=="string")return NextResponse.json({error:"Bad subscription"},{status:400});
      sub={endpoint,expirationTime:s0.expirationTime??null,keys:{p256dh:s0.keys.p256dh,auth:s0.keys.auth}};
    }
    const {data:res,error}=await supabaseAdmin.rpc("claim_push_endpoint",{p_uid:uid,p_endpoint:endpoint,p_sub:sub,p_device_hash:deviceHash(b?.device),p_ua:ua});
    if(error)return NextResponse.json({error:"try again"},{status:503});
    const r=String(res||"");
    if(r==="conflict"||r==="conflict_helper")return NextResponse.json({error:r==="conflict"?"This device is linked to another account":"This phone is linked to a helper of another account"},{status:409});
    if(!["insert","refresh","rebind"].includes(r))return NextResponse.json({error:"not saved"},{status:500});
    return NextResponse.json({ok:true});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500})}
}
export async function DELETE(req:NextRequest){
  const uid=await owner(req);if(!uid)return NextResponse.json({error:"auth"},{status:401});
  const b=await req.json().catch(()=>({}));
  await supabaseAdmin.from("push_subs").delete().eq("user_id",uid).eq("endpoint",String(b?.endpoint||""));
  return NextResponse.json({ok:true});
}
