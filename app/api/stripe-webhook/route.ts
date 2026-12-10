import {NextRequest,NextResponse} from "next/server";
import {supabaseAdmin} from "@/lib/supabaseAdmin";
import {verifyStripe,stripeReq,unpackAlloc} from "@/lib/stripe";
import {sendPush} from "@/lib/push";
import {saveSub} from "@/lib/billing";
import {ADMIN_IDS} from "@/lib/aiGuard";

export const runtime="nodejs";
const money=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n||0);
const usDate=()=>new Date().toLocaleDateString("en-US",{timeZone:"America/Chicago",month:"2-digit",day:"2-digit",year:"numeric"});

// 💳 Stripe повідомляє про оплату → записуємо її в проєкт(и) клієнта + сповіщення власнику.
// Картка: checkout.session.completed (paid). Банк (ACH): спершу completed (unpaid — гроші в дорозі), потім async_payment_succeeded.
export async function POST(req:NextRequest){
  const secret=process.env.STRIPE_WEBHOOK_SECRET;
  const raw=await req.text();
  if(!secret||!verifyStripe(raw,req.headers.get("stripe-signature"),secret))return NextResponse.json({error:"bad signature"},{status:400});
  const ev=JSON.parse(raw);
  // кожну подію Stripe обробляємо лише раз (Stripe повторює доставку)
  if(ev?.id){const {error:dup}=await supabaseAdmin.from("stripe_events").insert({id:String(ev.id),type:String(ev.type||"")});if(dup&&(dup as any).code==="23505")return NextResponse.json({ok:true,duplicate:true})}
  const forget=async()=>{if(ev?.id)await supabaseAdmin.from("stripe_events").delete().eq("id",String(ev.id))}; // помилка обробки → Stripe повторить
  const ses=ev?.data?.object||{};const m=ses.metadata||{};
  // 💳 підписка QuoteMaister
  try{
    if(ev.type==="checkout.session.completed"&&ses.mode==="subscription"&&m.qm_uid){
      const sub=await stripeReq("GET",`subscriptions/${ses.subscription}`);await saveSub(String(m.qm_uid),sub);
      for(const a of ADMIN_IDS)await sendPush(a,{title:"💳 Нова підписка QuoteMaister",body:String(ses.customer_details?.email||ses.customer_email||""),url:"/?screen=prices"});
      return NextResponse.json({ok:true,sub:true});
    }
    if(/^customer\.subscription\.(created|updated|deleted)$/.test(String(ev.type))&&ses?.metadata?.qm_uid){
      await saveSub(String(ses.metadata.qm_uid),ev.type==="customer.subscription.deleted"?{...ses,status:"canceled"}:ses);
      return NextResponse.json({ok:true,sub:true});
    }
  }catch(e){await forget();return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500})}
  if(!m.uid||!m.alloc)return NextResponse.json({ok:true,skipped:true});
  const alloc=unpackAlloc(m.alloc);const total=alloc.reduce((a,x)=>a+x.amount,0);const who=String(m.client||"Клієнт");
  try{
    if(ev.type==="checkout.session.completed"&&ses.payment_status!=="paid"){
      await sendPush(m.uid,{title:`🏦 ${who}: оплата з банку в дорозі`,body:`${money(total)} — зарахується за кілька днів, тоді запишу в проєкт.`,url:"/?screen=pay",tag:`stripe-${ses.id}`});
      return NextResponse.json({ok:true,pending:true});
    }
    if(ev.type==="checkout.session.async_payment_failed"){
      await sendPush(m.uid,{title:`⚠️ ${who}: оплата з банку не пройшла`,body:money(total),url:"/?screen=pay",tag:`stripe-${ses.id}`});
      return NextResponse.json({ok:true});
    }
    if(ev.type!=="checkout.session.completed"&&ev.type!=="checkout.session.async_payment_succeeded")return NextResponse.json({ok:true,ignored:ev.type});
    let method="Card (online)";
    try{if(ses.payment_intent){const pi=await stripeReq("GET",`payment_intents/${ses.payment_intent}`,{expand:{0:"payment_method"}});if(pi?.payment_method?.type==="us_bank_account")method="Bank transfer (online)"}}catch{}
    const date=usDate();
    // сума в розподілі має збігатися з тим, що Stripe реально списав
    const paid=Number(ses.amount_total)/100;
    if(!Number.isFinite(paid)||Math.abs(paid-total)>0.01){
      await sendPush(m.uid,{title:`⚠️ ${who}: сума оплати не збігається`,body:`Stripe: ${money(paid)}, очікували ${money(total)} — перевір і впиши вручну.`,url:"/?screen=pay",tag:`stripe-${ses.id}`});
      return NextResponse.json({ok:true,mismatch:true});
    }
    // усі проєкти цієї оплати — однією транзакцією і лише раз
    const {error:re}=await supabaseAdmin.rpc("record_stripe_payment",{p_user:m.uid,p_session:ses.id,p_allocs:alloc,p_method:method,p_date:date});
    if(re)throw re;
    await sendPush(m.uid,{title:`💳 ${who} оплатив(ла) ${money(total)}`,body:`${method==="Card (online)"?"Карткою":"З банку"} — уже записано в проєкт.`,url:alloc.length===1?`/?screen=pay&sid=${encodeURIComponent(alloc[0].sid)}`:"/?screen=pay",tag:`stripe-${ses.id}`});
    return NextResponse.json({ok:true});
  }catch(e){await forget();return NextResponse.json({error:e instanceof Error?e.message:"error"},{status:500})}
}
