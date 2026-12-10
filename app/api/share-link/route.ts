import {NextRequest,NextResponse} from "next/server";
import {userFromReq} from "@/lib/aiGuard";
import {supabaseAdmin} from "@/lib/supabaseAdmin";

export const runtime="nodejs";
// 🔗 Власник посилання клієнту: revoke — вимкнути посилання; rotate — нове посилання з тим самим змістом, старе вимкнути;
// extend — продовжити термін дії (днів). Клієнтські сторінки не відкривають вимкнені й прострочені посилання.
export async function POST(req:NextRequest){
  const uid=await userFromReq(req);if(!uid)return NextResponse.json({error:"Увійди в акаунт."},{status:401});
  const b=await req.json().catch(()=>({}));const token=String(b?.token||"");const action=String(b?.action||"");
  if(!/^[0-9a-f-]{36}$/i.test(token))return NextResponse.json({error:"bad token"},{status:400});
  const {data:row}=await supabaseAdmin.from("shared_quotes").select("*").eq("token",token).maybeSingle();
  if(!row||(row as any).user_id!==uid)return NextResponse.json({error:"not found"},{status:404});
  const now=new Date().toISOString();
  if(action==="revoke"){await supabaseAdmin.from("shared_quotes").update({revoked_at:now}).eq("token",token);return NextResponse.json({ok:true})}
  if(action==="extend"){const days=Math.min(730,Math.max(1,Number(b?.days)||180));await supabaseAdmin.from("shared_quotes").update({expires_at:new Date(Date.now()+days*864e5).toISOString(),revoked_at:null}).eq("token",token);return NextResponse.json({ok:true})}
  if(action==="rotate"){
    const fresh=crypto.randomUUID();const r:any={...row,token:fresh,created_at:now,updated_at:now,revoked_at:null,expires_at:new Date(Date.now()+365*864e5).toISOString()};
    const {error}=await supabaseAdmin.from("shared_quotes").insert(r);if(error)return NextResponse.json({error:error.message},{status:500});
    await supabaseAdmin.from("shared_quotes").update({revoked_at:now}).eq("token",token);
    return NextResponse.json({ok:true,token:fresh});
  }
  return NextResponse.json({error:"bad action"},{status:400});
}
