import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {sendPush} from "@/lib/push";
import {acceptedAmounts} from "@/lib/sharedQuote";

export const runtime="nodejs";

// Клієнт натискає «Accept estimate» на сторінці /q/<token>.
export async function POST(req:NextRequest){
  try{
    const body=await req.json();
    const token=String(body?.token||"");
    const name=String(body?.name||"").trim().slice(0,120);
    if(!/^[0-9a-f-]{36}$/i.test(token)||!name)return NextResponse.json({error:"Invalid request"},{status:400});
    // старі посилання з AI-кошторису (/e/<token>): лише статус «accepted»
    if(body?.kind==="e"){
      const {data:e}=await supabaseAdmin.from("estimates").select("status").eq("share_token",token).maybeSingle();
      if(!e)return NextResponse.json({error:"Estimate not found"},{status:404});
      if(e.status!=="accepted"){const {error}=await supabaseAdmin.from("estimates").update({status:"accepted"}).eq("share_token",token);if(error)throw error}
      return NextResponse.json({accepted_at:new Date().toISOString()});
    }
    const {data}=await supabaseAdmin.from("shared_quotes").select("status,accepted_at,data,user_id").eq("token",token).is("revoked_at",null).or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`).maybeSingle();
    if(!data)return NextResponse.json({error:"Estimate not found"},{status:404});
    if(data.status==="accepted")return NextResponse.json({accepted_at:data.accepted_at});
    const accepted_at=new Date().toISOString();
    const upd:Record<string,unknown>={status:"accepted",accepted_at,accepted_name:name};
    // Good / Better / Best — запам'ятовуємо, який варіант обрав клієнт
    const tiers=(data.data as any)?.tiers;
    if(Array.isArray(tiers)&&tiers.length){
      const tier=Number(body?.tier);
      if(!Number.isInteger(tier)||tier<0||tier>=tiers.length)return NextResponse.json({error:"Please choose an option."},{status:400});
      upd.data={...(data.data as object),chosenTier:tier};
    }
    // опційні позиції, які клієнт додав галочками
    const optional=(data.data as any)?.optional;
    if(!upd.data&&Array.isArray(optional)&&Array.isArray(body?.options)){
      const opts=[...new Set((body.options as unknown[]).map(Number).filter(i=>Number.isInteger(i)&&i>=0&&i<optional.length))].sort((a,b)=>a-b);
      upd.data={...(data.data as object),chosenOptions:opts};
    }
    // ✍️ підпис пальцем (PNG), якщо клієнт підписав
    const sig=String(body?.sig||"");
    if(sig){
      if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig)||sig.length>300000)return NextResponse.json({error:"Invalid signature"},{status:400});
      upd.data={...((upd.data as object)||(data.data as object)),sig,signedAt:accepted_at};
    }
    const {error}=await supabaseAdmin.from("shared_quotes").update(upd).eq("token",token);
    if(error)throw error;
    try{
      const q={...(data.data as any),...((upd.data as object)||{})};
      if(q.kind==="change"){await sendPush((data as any).user_id,{title:`✍️ ${name} погодив(ла) доплату #${q.no}`,body:`${q.project?q.project+" · ":""}+$${Math.round(Number(q.total)||0).toLocaleString("en-US")}${q.title?" · "+q.title:""}`,url:"/?screen=pay"});return NextResponse.json({accepted_at})}
      const a=acceptedAmounts(q);
      const money=(n:number)=>"$"+Math.round(n).toLocaleString("en-US");
      await sendPush((data as any).user_id,{title:`✅ ${q.client||name} прийняв(ла) естімейт`,body:`${q.project?q.project+" · ":""}${money(a.total)}${a.label?` (${a.label})`:""}${a.deposit?` · завдаток ${money(a.deposit)}`:""}`,url:"/?screen=pay"});
    }catch{/* сповіщення не головне */}
    return NextResponse.json({accepted_at});
  }catch(e){
    return NextResponse.json({error:e instanceof Error?e.message:"Server error"},{status:500});
  }
}
