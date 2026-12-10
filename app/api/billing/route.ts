import {NextRequest,NextResponse} from "next/server";
import {userFromReq} from "@/lib/aiGuard";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {stripeReq,stripeOn} from "@/lib/stripe";
import {accessOf} from "@/lib/billing";

export const runtime="nodejs";
const origin=(req:NextRequest)=>{const o=req.headers.get("origin")||"";return /^https:\/\/(quotemaister\.com|quotecraftai-app\.vercel\.app)$/.test(o)?o:"https://quotemaister.com"};

// GET — стан підписки; POST {action:"checkout"|"portal"} — посилання на Stripe
export async function GET(req:NextRequest){
  const uid=await userFromReq(req);if(!uid)return NextResponse.json({error:"Увійди в акаунт."},{status:401});
  const a=await accessOf(uid);
  return NextResponse.json({...a,price:process.env.SUB_PRICE_LABEL||"$49/міс",ready:stripeOn()&&!!process.env.STRIPE_SUB_PRICE_ID});
}
export async function POST(req:NextRequest){
  const uid=await userFromReq(req);if(!uid)return NextResponse.json({error:"Увійди в акаунт."},{status:401});
  if(!stripeOn()||!process.env.STRIPE_SUB_PRICE_ID)return NextResponse.json({error:"Оплата підписки ще не налаштована."},{status:503});
  const b=await req.json().catch(()=>({}));const o=origin(req);
  const {data:s}=await supabaseAdmin.from("user_settings").select("sub_customer").eq("user_id",uid).maybeSingle();
  const customer=(s as any)?.sub_customer||"";
  try{
    if(b?.action==="portal"){
      if(!customer)return NextResponse.json({error:"Підписки ще немає."},{status:400});
      const p=await stripeReq("POST","billing_portal/sessions",{customer,return_url:`${o}/?screen=prices`});
      return NextResponse.json({url:p.url});
    }
    const {data:u}=await supabaseAdmin.auth.admin.getUserById(uid);
    const ses=await stripeReq("POST","checkout/sessions",{
      mode:"subscription",
      line_items:{0:{price:process.env.STRIPE_SUB_PRICE_ID,quantity:1}},
      client_reference_id:uid,
      ...(customer?{customer}:{customer_email:u?.user?.email||undefined}),
      subscription_data:{metadata:{qm_uid:uid}},
      metadata:{qm_uid:uid,kind:"subscription"},
      allow_promotion_codes:"true",
      success_url:`${o}/?screen=prices&sub=ok`,
      cancel_url:`${o}/?screen=prices`,
    });
    return NextResponse.json({url:ses.url});
  }catch(e){return NextResponse.json({error:e instanceof Error?e.message:"Stripe error"},{status:500})}
}
